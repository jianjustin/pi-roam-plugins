import assert from "node:assert/strict";
import test from "node:test";
import { HandoutEngine } from "../handout.ts";
import type { Course, Outline } from "../contract.ts";

const outline: Outline = {
  title: "课程", outcome: "结果", why: "理由",
  chapters: [{ title: "第一章", lessons: ["第一节", "第二节"], milestone: { task: "综合任务", criteria: "判据" } }],
};
const course: Course = { id: "course-a", goal: { text: "目标", criteria: "判据" }, outline };

function engine() {
  const sends: string[] = [];
  const good = [{ text: "<!-- learning:handout -->\n# 讲义\n\n## 例子\n\n写一个例子。" }];
  let answers: { text: string }[] = good;
  let polls = 0;
  const e = new HandoutEngine({
    send: async (text: string) => {
      sends.push(text);
    },
    answer: async () => {
      polls += 1;
      return { state: polls >= 2 ? "idle" : "working", answers };
    },
    wait: async () => {},
    attempts: 5,
  });
  return { e, sends, setAnswers: (v: { text: string }[]) => (answers = v) };
}

test("讲义生成：进入加载，取到 AI 答案后落讲义，只影响本节", async () => {
  const { e, sends } = engine();
  const result = await e.ensure(course, 0, 0, undefined);
  assert.equal(result.state, "ready");
  assert.match(result.handout ?? "", /# 讲义/);
  assert.equal(sends.length, 1);
  assert.match(sends[0] ?? "", /第一章/);
  assert.match(sends[0] ?? "", /第一节/);
});

test("讲义失败可重试：失败不改课程结构，重试同一节成功", async () => {
  const { e, setAnswers } = engine();
  setAnswers([]);
  const failed = await e.ensure(course, 0, 1, undefined);
  assert.equal(failed.state, "failed");
  const { e: retry, setAnswers: setRetry } = engine();
  setRetry([{ text: "<!-- learning:handout -->\n# 重试讲义" }]);
  const ok = await retry.ensure(course, 0, 1, failed);
  assert.equal(ok.state, "ready");
});

test("已有讲义直接返回，不再生成", async () => {
  const { e, sends } = engine();
  const result = await e.ensure(course, 0, 0, { handout: "# 已有讲义" });
  assert.equal(result.state, "ready");
  assert.equal(result.handout, "# 已有讲义");
  assert.equal(sends.length, 0);
});

test("综合任务上下文出现在里程碑节的生成提示里", async () => {
  const { e, sends } = engine();
  await e.ensure(course, 0, 1, undefined);
  assert.match(sends[0] ?? "", /综合任务/);
});
