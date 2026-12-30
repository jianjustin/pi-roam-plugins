import assert from "node:assert/strict";
import test from "node:test";
import {
  BACKGROUND_CONTEXT as context,
  idOf,
  sessionOf,
  ThingsList,
  until,
  uuidv7,
  withTicks,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
  ids,
  owner,
  TEST_MODEL_PROVIDER,
  testModelProvider,
  testServer,
  within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { Roster } from "../contract.ts";

test("脚本响应驱动真实 worker，主对话可用个人记忆，独立任务只带职责", { timeout: 60000 }, async (t) => {
  const s = await testServer({ plugins: ["plugins/rui-bots", TEST_MODEL_PROVIDER] }, context);
  t.after(() => s.close(context));
  const user = await owner(s, context);
  const pi = await s.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
  const provider = await testModelProvider(s, { workspace: pi, by: user, script: ["fixture-ok"] }, context);
  const page = await s.client(user, context);
  await page.root(async (ctx) => {
    const api = await ctx.get(Roster, {});
    const main = await api.create(
      {
        name: "测试助手",
        role: "fixture-role-X",
        version: 0,
        model: { provider, model: ids.model("faux-1"), thinking: "off" },
      },
      ctx,
    );
    await api.edit(
      {
        name: "测试助手",
        role: "fixture-role-X",
        id: main,
        version: 1,
        archived: false,
        projects: [],
        notes: [{ text: "fixture-memory-A", projects: [] }],
      },
      ctx,
    );
    const task = await api.start({ id: main, version: 2, name: "测试线程" }, ctx);
    async function run(workspace: WorkspaceId) {
      const list = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
      const [row] = (await until(list.list, (x) => !!x.rows.length, within("agent", ctx))).rows;
      const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, row!)! });
      const conversation = (await until(agent.main, (c) => c !== null, within("main", ctx)))!;
      const feed = await ctx.get(AgentConversation, { session: sessionOf(workspace), conversation });
      await withTicks(feed, "send")!.submit({ parts: ["ping"], whenBusy: "steer", requestId: uuidv7() }, ctx);
      const read = withTicks(feed, "read")!;
      await until(
        read.view,
        (v) => (v as ConversationView | null)?.entries.some((e) => e.kind === "pi.assistant") ?? false,
        within("scripted reply", ctx),
      );
      const entries = (await read.entries({ limit: 20, order: "descending" }, ctx)).items as EntryRecord[];
      assert.match(JSON.stringify(entries.find((e) => e.kind === "pi.assistant")?.model), /fixture-ok/);
      return JSON.stringify(entries.flatMap((e) => e.model ?? []).filter((m) => m.role === "system"));
    }
    assert.match(await run(main), /fixture-memory-A/);
    const prompt = await run(task);
    assert.match(prompt, /fixture-role-X/);
    assert.doesNotMatch(prompt, /fixture-memory-A/);
  }, context);
});
