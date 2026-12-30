import assert from "node:assert/strict";
import test from "node:test";
import {
  BACKGROUND_CONTEXT as context,
  sessionOf,
  type WorkspaceId,
  until,
  Workspace,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, person, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Store } from "../store.ts";
import { createSession } from "../session.ts";
import { Roster, Brain } from "../contract.ts";

test("原生私有会话及任务、用户隔离、并发编辑与归档", { timeout: 90000 }, async (t) => {
  const s = await testServer({ plugins: ["plugins/rui-bots"] }, context);
  t.after(() => s.close(context));
  const user = await owner(s, context);
  const me = await s.client(user, context);
  const project = await s.host.root(async (ctx) => {
    const things = await ctx.get(Things, {});
    return (
      await makeWorkspace(
        things,
        Project,
        {
          workspace: await things.pi({}, ctx),
          name: "研究",
          by: { kind: "person", person: user.person },
          input: { folder: ids.folder(process.cwd()), private: true },
        },
        ctx,
      )
    ).workspace;
  }, context);
  const prompt = async (workspace: WorkspaceId, conversation = "1") => {
    const worker = await s.client({ kind: "worker", session: sessionOf(workspace) }, context);
    return worker.root(
      async (c) => (await c.get(Brain, {})).render({ conversation: conversation as ConversationKey }, c),
      context,
    );
  };
  const other = await s.client(await person(s, { name: "Lin" }, context), context);
  await me.root(async (ctx) => {
    const api = await ctx.get(Roster, {});
    const main = await api.create({ name: "研究", role: "读源码", version: 0 }, ctx);
    const info = (await ctx.get(Workspace, { workspace: main })).info.value;
    assert.ok(info.present && info.private);
    await assert.rejects(api.create({ name: "重复", role: "", version: 0 }, ctx));
    const task = await api.start({ id: main, name: "调研", version: 1 }, ctx);
    assert.notEqual(task, main);
    await until(api.snapshot, (v) => v.version === 2, ctx);
    assert.equal(api.snapshot.value.bots[0]?.tasks[0]?.session, task);
    await assert.rejects(api.start({ id: main, name: "未授权", project, version: 2 }, ctx));
    const profile = {
      id: main,
      name: "研究员",
      role: "阅读",
      projects: [project],
      notes: [
        { text: "私人", projects: [] },
        { text: "已授权", projects: [project] },
        { text: "独立偏好", projects: [], independent: true },
      ],
      archived: false,
    };
    await api.edit({ ...profile, version: 2 }, ctx);
    const work = await api.start({ id: main, name: "项目任务", project, version: 3 }, ctx);
    const taskInfo = (await ctx.get(Workspace, { workspace: work })).info.value;
    assert.ok(taskInfo.present && taskInfo.private && taskInfo.parent === project);
    assert.equal(await prompt(main, "2"), "", "同一会话的子对话不应收到主对话记忆");
    assert.equal(await prompt(work, "3"), "", "项目任务中的子对话也不注入");
    assert.match(await prompt(main), /私人/);
    assert.match(await prompt(work), /已授权/);
    assert.doesNotMatch(await prompt(work), /私人|独立偏好/);
    assert.match(await prompt(task), /独立偏好/);
    assert.doesNotMatch(await prompt(task), /私人|已授权/);
    const share = withTicks(await ctx.get(Workspace, { workspace: work }), "share");
    assert.ok(share);
    await share.setPrivate({ private: false }, ctx);
    assert.equal(await prompt(work), "");
    await share.setPrivate({ private: true }, ctx);
    await api.edit(
      {
        ...profile,
        projects: [],
        notes: profile.notes.map((n) => ({ ...n, independent: false })),
        version: 4,
      },
      ctx,
    );
    assert.doesNotMatch(await prompt(task), /独立偏好/);
    assert.equal(await prompt(work), "");
    await until(api.snapshot, (v) => v.version === 5, ctx);
    assert.deepEqual(api.snapshot.value.bots[0]?.notes[1]?.projects, []);
    await api.edit({ ...profile, archived: true, version: 5 }, ctx);
    assert.equal(await prompt(main), "");
    await assert.rejects(api.start({ id: main, name: "已归档", version: 6 }, ctx));
    await assert.rejects(async () =>
      (await ctx.get(Brain, {})).render({ conversation: "1" as ConversationKey }, ctx),
    );
    await other.root(async (c) => {
      const stranger = await c.get(Roster, {});
      assert.deepEqual(stranger.snapshot.value.bots, []);
      await assert.rejects(stranger.start({ id: main, name: "越权", version: 0 }, c));
    }, context);
    const orphan = await s.host.root(async (server) => {
      const session = await createSession(user.person, "待恢复", undefined, null, server);
      const store = await server.get(Store, {});
      const next = await store.load({ person: user.person }, server);
      next.pending = [{ session, name: "待恢复", role: "恢复测试" }];
      await store.save({ person: user.person, next }, server);
      return session;
    }, context);
    await until(api.snapshot, (v) => v.version === 7, ctx);
    const control = withTicks(await ctx.get(Workspace, { workspace: orphan }), "share");
    assert.ok(control);
    await control.setPrivate({ private: false }, ctx);
    await assert.rejects(api.retryLink({ session: orphan, version: 7 }, ctx));
    await control.setPrivate({ private: true }, ctx);
    assert.equal(await api.retryLink({ session: orphan, version: 7 }, ctx), orphan);
    await until(api.snapshot, (v) => v.version === 8, ctx);
    assert.deepEqual(api.snapshot.value.pending, []);
    assert.match(await prompt(orphan), /恢复测试/);
    await assert.rejects(api.retryLink({ session: orphan, version: 8 }, ctx));
  }, context);
});
