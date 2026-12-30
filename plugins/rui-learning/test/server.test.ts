import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner, TEST_MODEL_PROVIDER, testModelProvider, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Learning } from "../contract.ts";

const goal = { text: "成为实验高手", criteria: "能独立完成实验" };
const outline = {
  title: "实验课",
  outcome: goal.criteria,
  why: "由浅入深",
  project: { name: "实验", description: "保存运行记录" },
  chapters: [
    { title: "入门", lessons: ["认识工具", "动手练习"], milestone: { task: "跑通流程", criteria: "有运行记录" } },
    { title: "进阶", lessons: ["验证结果"], milestone: { task: "复查", criteria: "有对比记录" } },
  ],
};
const goals = `<!-- learning:goals ${JSON.stringify(goal)}\n${JSON.stringify({ text: "备选", criteria: "有第二种方案" })} -->`;
const outlineReply = (title: string) => `<!-- learning:outline ${JSON.stringify({ ...outline, title })} -->`;
const handout = (title: string) => `<!-- learning:handout -->\n# ${title}\n## 讲解\n阅读步骤\n## 例子\n运行示例\n## 动手验证\n核对输出`;
const review = (state: string) => `<!-- learning:review ${JSON.stringify({ state, feedback: "核对运行记录" })} -->`;

async function waitFor<T>(read: () => Promise<T>, ready: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const value = await read();
    if (ready(value)) return value;
    if (Date.now() >= deadline) assert.fail(`会话未产生预期结果：${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

test("Learning 正向链路：真实会话定课、授课、支线、评定与归档后再定课", { timeout: 90_000 }, async (t) => {
  const s = await testServer({ plugins: ["plugins/rui-learning", TEST_MODEL_PROVIDER] }, context);
  t.after(() => s.close(context));
  const user = await owner(s, context);
  const folder = await mkdtemp(join(tmpdir(), "rui-learning-e2e-"));
  t.after(() => rm(folder, { force: true, recursive: true }));
  const pi = await s.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
  const provider = await testModelProvider(s, {
    workspace: pi, by: user,
    // Pi 的脚本模型按各会话已有的回复数取样，首轮同时供新定课、支线和讲义失败场景使用。
    script: [
      [goals, outlineReply("第二门课"), "支线回答"].join("\n"),
      [outlineReply("实验课草稿"), handout("课堂练习")].join("\n"),
      [outlineReply("实验课"), review("rework")].join("\n"),
      review("passed"),
    ],
  }, context);
  const project = await s.host.root(async (ctx) => (await makeWorkspace(await ctx.get(Things, {}), Project, {
    workspace: pi, name: "学习", by: { kind: "person", person: user.person },
    input: { folder: ids.folder(folder), private: true, model: { provider, model: ids.model("faux-1"), thinking: "off" } },
  }, ctx)).workspace, context);
  const me = await s.client(user, context);

  async function ask(session: WorkspaceId, text: string, expected: string) {
    await s.host.root(async (ctx) => {
      const control = await ctx.get(SessionControl, { session: sessionOf(session) });
      await control.send({ text, author: { kind: "person", person: user.person, name: "学习者" }, requestId: uuidv7() }, ctx);
      await waitFor(() => control.answer({}, ctx), (answer) => answer.state === "idle" && !!answer.answers.at(-1)?.text.includes(expected));
    }, context);
  }

  await me.root(async (ctx) => {
    const api = await ctx.get(Learning, { project });
    const draft = (await api.startPlan({}, ctx)).draft;
    assert.ok(draft?.session);
    assert.equal((await api.startPlan({}, ctx)).draft?.id, draft.id);
    await assert.rejects(api.confirmCourse({ draft: draft.id }, ctx), /确认目标/);
    await assert.rejects(api.confirmGoal({ draft: draft.id, index: 0 }, ctx), /候选目标/);
    await ask(draft.session, "我想学会做实验", "成为实验高手");
    const candidates = await api.syncPlan({ draft: draft.id }, ctx);
    assert.equal(candidates.draft?.candidates[0]?.text, goal.text);
    assert.equal(candidates.outline, undefined);
    assert.equal((await api.confirmGoal({ draft: draft.id, index: 0 }, ctx)).goal?.backlog.length, 1);
    await waitFor(() => api.syncPlan({ draft: draft.id }, ctx), (snapshot) => snapshot.outline?.title === "实验课草稿");
    await ask(draft.session, "简化大纲", '"title":"实验课"');
    assert.equal((await api.syncPlan({ draft: draft.id }, ctx)).outline?.title, "实验课");
    const course = (await api.confirmCourse({ draft: draft.id }, ctx)).active?.course.id;
    assert.ok(course);
    assert.equal((await api.confirmCourse({ draft: draft.id }, ctx)).active?.course.id, course);
    const first = { course, chapter: 0, lesson: 0 };
    const classroom = (await api.lesson(first, ctx)).classroom;
    assert.ok(classroom);
    assert.equal((await api.lesson(first, ctx)).classroom, classroom);
    assert.equal((await api.generate(first, ctx)).handout, undefined);
    await assert.rejects(api.advance(first, ctx), /讲义/);
    assert.match((await api.generate(first, ctx)).handout ?? "", /课堂练习/);
    assert.deepEqual(await readdir(join(folder, "courses")), [course]);

    const sidecar = await api.openSidecar(first, ctx);
    assert.ok(sidecar.openedSidecar);
    assert.equal((await api.checkSidecar(first, ctx)).sidecars.length, 0);
    await ask(sidecar.openedSidecar, "解释示例", "支线回答");
    assert.equal((await api.checkSidecar(first, ctx)).sidecars[0]?.session, sidecar.openedSidecar);
    assert.equal((await api.review({ ...first, text: "初次提交" }, ctx)).active?.progress.reviews[0]?.at(-1)?.state, "rework");
    assert.equal((await api.review({ ...first, text: "补上运行记录" }, ctx)).active?.progress.reviews[0]?.at(-1)?.state, "passed");
    assert.equal((await api.advance(first, ctx)).active?.progress.lesson, 1);
    const second = { ...first, lesson: 1 };
    assert.equal((await api.generate(second, ctx)).handout, undefined);
    assert.match((await api.generate(second, ctx)).handout ?? "", /课堂练习/);
    assert.equal((await api.advance(second, ctx)).active?.progress.chapter, 1);
    const last = { ...first, chapter: 1 };
    assert.equal((await api.generate(last, ctx)).handout, undefined);
    assert.match((await api.generate(last, ctx)).handout ?? "", /课堂练习/);
    assert.equal((await api.advance(last, ctx)).active?.progress.completed, false);
    await assert.rejects(api.nextCourse({ course }, ctx), /完成/);
    assert.equal((await api.skip(last, ctx)).active?.progress.completed, true);
    const next = await api.nextCourse({ course }, ctx);
    assert.equal(next.active, undefined);
    assert.equal(next.archived[0]?.progress.archived, true);
    assert.ok(next.draft?.session);
    assert.notEqual(next.draft.id, draft.id);
    assert.match((await api.lesson(first, ctx)).handout ?? "", /课堂练习/);
    await assert.rejects(api.advance(first, ctx), /归档|课程/);
    await assert.rejects(api.confirmCourse({ draft: draft.id }, ctx), /归档|目标/);
    const freshDraft = next.draft.id;
    await waitFor(() => api.syncPlan({ draft: freshDraft }, ctx), (snapshot) => snapshot.outline?.title === "第二门课");
    const fresh = await api.confirmCourse({ draft: next.draft.id }, ctx);
    assert.notEqual(fresh.active?.course.id, course);
    assert.equal(fresh.active?.course.outline.title, "第二门课");
    assert.equal(fresh.archived[0]?.course.id, course);
    assert.equal(JSON.parse(await readFile(join(folder, "goals", "active.json"), "utf8")).draft, next.draft.id);
  }, context);
});
