import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner, TEST_MODEL_PROVIDER, testModelProvider, testServer } from "@earendil-works/pi-roam/v1/testing";
import { LearningPreview } from "../preview-contract.ts";

const plan = { title: "退货客服走查", goal: "解释政策选择和订单处理", outcome: "系统设计图与面试讲解", milestones: ["适用政策问答", "订单分流", "故障降级"] };

test("项目试用按证据推进，原生画布归属里程碑会话，重开恢复且旧课程独立", { timeout: 60_000 }, async (t) => {
  const server = await testServer({ plugins: ["plugins/rui-learning", TEST_MODEL_PROVIDER] }, context);
  t.after(() => server.close(context));
  const user = await owner(server, context);
  const folder = await mkdtemp(join(tmpdir(), "rui-learning-preview-"));
  t.after(() => rm(folder, { force: true, recursive: true }));
  await mkdir(join(folder, "courses"));
  await writeFile(join(folder, "courses", "existing.md"), "旧课程");
  const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
  const provider = await testModelProvider(server, { workspace: pi, by: user, script: ["收到画布圈选"] }, context);
  const project = await server.host.root(async (ctx) => (await makeWorkspace(await ctx.get(Things, {}), Project, {
    workspace: pi, name: "学习", by: { kind: "person", person: user.person },
    input: { folder: ids.folder(folder), private: true, model: { provider, model: ids.model("faux-1"), thinking: "off" } },
  }, ctx)).workspace, context);
  const client = await server.client(user, context);
  const actions = { prediction: "官网条款字面更相似", tradeoff: "先核对渠道，增加一轮澄清以减少误答", kind: "design" as const };
  await client.root(async (ctx) => {
    const api = await ctx.get(LearningPreview, { project });
    assert.equal((await api.load({}, ctx)).active, undefined);
    await api.saveDraft(plan, ctx);
    assert.equal((await api.load({}, ctx)).draft?.title, plan.title);
    assert.equal((await api.load({}, ctx)).active, undefined);
    const first = (await api.confirm(plan, ctx)).active;
    assert.equal(first?.current, 0);
    assert.deepEqual((await api.confirm(plan, ctx)).active, first);
    await assert.rejects(api.advance({ stage: 0 }, ctx), /走查/);
    await assert.rejects(api.canvas({ stage: 1 }, ctx), /解锁/);
    const board = await api.canvas({ stage: 0 }, ctx);
    assert.deepEqual(await api.canvas({ stage: 0 }, ctx), board);
    const native = withTicks(await ctx.get(BoardKind.contract, { workspace: board.session, thing: board.board }), "read");
    assert.ok(native?.send);
    const drawing = await native.readItems({ first: 40 }, ctx);
    assert.ok(drawing.items.some((item) => item.body.kind === "text" && item.body.text.includes("适用政策")));
    await native.send({ region: { x: 0, y: 0, w: 300, h: 100 }, requestId: uuidv7(), note: "这一处如何判断渠道？" }, ctx);
    const evidence = await api.saveEvidence({ stage: 0, scenario: "channel", ...actions }, ctx);
    assert.equal(evidence.active?.records[0]?.canvas?.board, board.board);
    assert.match(evidence.active?.records[0]?.result ?? "", /第三方/);
    const second = await api.saveEvidence({ stage: 0, scenario: "channel", ...actions, tradeoff: "按渠道和生效日期过滤" }, ctx);
    assert.equal(second.active?.records.length, 2);
    await api.advance({ stage: 0 }, ctx);
    await api.savePrediction({ stage: 1, scenario: "multiple", prediction: "会拿到两笔候选，应当澄清" }, ctx);
    const loop = await api.canvas({ stage: 1 }, ctx);
    assert.notEqual(loop.session, board.session);
    assert.notEqual(loop.board, board.board);
    const answer = async () => server.host.root(async (root) => (await root.get(SessionControl, { session: sessionOf(board.session) })).answer({}, root), context);
    for (let attempt = 0; attempt < 80 && !(await answer()).answers.length; attempt++) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal((await answer()).answers.at(-1)?.text, "收到画布圈选");
  }, context);
  await (await server.client(user, context)).root(async (ctx) => {
    const api = await ctx.get(LearningPreview, { project });
    const reopened = (await api.load({}, ctx)).active;
    assert.equal(reopened?.current, 1);
    assert.equal(reopened?.walkthroughDraft?.prediction, "会拿到两笔候选，应当澄清");
    assert.equal(reopened?.records[0]?.tradeoff, actions.tradeoff);
    await api.saveEvidence({ stage: 1, scenario: "multiple", ...actions }, ctx);
    await api.advance({ stage: 1 }, ctx);
    await api.saveEvidence({ stage: 2, scenario: "timeout", ...actions }, ctx);
    await api.advance({ stage: 2 }, ctx);
    const practice = await api.practice({ talk: "检索适用性和订单歧义", reply: "用来源与生效时间核对，冲突时升级人工" }, ctx);
    assert.match(practice.active?.interview?.reply ?? "", /冲突/);
    assert.ok(practice.active?.interview?.variant);
    assert.ok(reopened?.folder.endsWith("/project"));
  }, context);
  assert.equal(await readFile(join(folder, "courses", "existing.md"), "utf8"), "旧课程");
});
