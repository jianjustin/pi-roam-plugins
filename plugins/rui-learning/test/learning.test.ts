import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LearningFiles } from "../files.ts";
import { advance, isLocked, newCourse, recordReview } from "../workflow.ts";
import type { Outline } from "../contract.ts";

const goal = { text: "实现可验证的实验", criteria: "可以演示并解释结果" };
const outline: Outline = {
  title: "从零做实验", outcome: goal.criteria, why: "先搭建，再验证。",
  project: { name: "实验", description: "可运行的最小实验" },
  chapters: [
    { title: "搭建", lessons: ["搭建环境", "保留本章后续练习"], milestone: { task: "运行第一个实验", criteria: "给出运行结果" } },
    { title: "验证", lessons: ["检验结果"], milestone: { task: "复查结果", criteria: "记录对比" } },
  ],
};

test("两道确认门与文件恢复，重试确认只创建一门课", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "rui-learning-"));
  t.after(() => rm(folder, { force: true, recursive: true }));
  const files = new LearningFiles(folder);
  await files.saveDraft({ id: "course-a", turns: [], candidates: [goal] });
  await assert.rejects(files.confirmCourse(), /确认目标/);
  assert.deepEqual(await files.confirmGoal(0), { goal, backlog: [], draft: "course-a" });
  await assert.rejects(files.confirmCourse(), /大纲/);
  await files.saveOutline("course-a", outline);
  assert.deepEqual(await readdir(join(folder, "courses", "course-a")), ["draft.json"]);
  const course = await files.confirmCourse();
  assert.deepEqual(await files.confirmCourse(), course);
  assert.deepEqual(await readdir(join(folder, "courses")), ["course-a"]);
  assert.equal(JSON.parse(await readFile(join(folder, "courses/course-a/progress.json"), "utf8")).lesson, 0);
  assert.deepEqual((await new LearningFiles(folder).snapshot()).active?.course, course);
});

test("里程碑返工时锁住下一章，本章剩余节可学，通过和跳过分别记录", () => {
  const state = newCourse("course-a", goal, outline);
  assert.equal(isLocked(state, 1), true);
  assert.throws(() => advance(state, 0, 0, false), /讲义/);
  const second = advance(state, 0, 0, true);
  assert.equal(second.progress.lesson, 1);
  const rework = recordReview(second, 0, { state: "rework", feedback: "补运行记录", submitted: "初次" });
  assert.equal(isLocked(rework, 1), true);
  assert.throws(() => advance(rework, 0, 1, true), /综合任务/);
  const passed = recordReview(rework, 0, { state: "passed", feedback: "已验证", submitted: "补充结果" });
  assert.equal(passed.progress.lesson, 1);
  assert.equal(isLocked(passed, 1), false);
  const last = advance(passed, 0, 1, true);
  assert.equal(last.progress.chapter, 1);
  // 末章末节：读完但不标记完成（门槛只拦「下一章」与「完成宣告」）；跳过后同步完成。
  const readLast = advance(last, 1, 0, true);
  assert.equal(readLast.progress.completed, false);
  const skipped = recordReview(readLast, 1, { state: "skipped", feedback: "", submitted: "" });
  assert.equal(skipped.progress.completed, true);
  assert.equal(skipped.progress.reviews[1]?.at(-1)?.state, "skipped");
});

test("课时数据与支线登记：课堂引用就位、支线首条消息后才归入本章", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "rui-learning-"));
  t.after(() => rm(folder, { force: true, recursive: true }));
  const files = new LearningFiles(folder);
  await files.saveDraft({ id: "course-a", turns: [], candidates: [goal] });
  await files.confirmGoal(0);
  await files.saveOutline("course-a", outline);
  await files.confirmCourse();
  await files.trackClassroom("course-a", 0, 0, "session-1" as never);
  const lesson0 = await files.lessonData("course-a", 0, 0);
  assert.equal(lesson0.classroom, "session-1");
  assert.equal(lesson0.sidecars.length, 0);
  await files.saveHandout("course-a", 0, 0, "# 讲义一");
  assert.equal((await files.lessonData("course-a", 0, 0)).handout, "# 讲义一");
  // 未发消息的支线只进 pending，不进课时数据。
  await files.addPendingSidecar("course-a", { session: "side-1" as never, courseId: "course-a", chapter: 0, lesson: 0, at: 1 });
  assert.equal((await files.lessonData("course-a", 0, 0)).sidecars.length, 0);
  // 首条消息发出（registerSidecar）后归入本章。
  await files.registerSidecar("course-a", { session: "side-1" as never, title: "第 1 章 · 支线", chapter: 0, lesson: 0, registered: true, at: 1 });
  const registered = await files.lessonData("course-a", 0, 0);
  assert.equal(registered.sidecars.length, 1);
  assert.equal(registered.sidecars[0]?.session, "side-1");
  // registerSidecar 同时清掉 pending。
  assert.deepEqual(await files.pendingSidecars("course-a"), []);
});
