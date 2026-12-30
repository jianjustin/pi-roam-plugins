import assert from "node:assert/strict";
import test from "node:test";
import {
  goalPrompt, parseGoals, parseOutline, parseReview, reviewPrompt, classPrompt, sidecarPrompt,
} from "../protocol.ts";
import { newCourse } from "../workflow.ts";
import type { Goal, Outline } from "../contract.ts";

const goal: Goal = { text: "成为实验高手", criteria: "能独立完成实验" };
const outline: Outline = {
  title: "实验课", outcome: goal.criteria, why: "由浅入深",
  chapters: [{ title: "入门", lessons: ["认识工具"], milestone: { task: "跑通流程", criteria: "有运行记录" } }],
};
const course = newCourse("course-a", goal, outline).course;

test("候选目标块解析：只认最后一块，行级 JSON，坏行忽略", () => {
  const text = [
    "根据你的情况，我想到几个方向：",
    "<!-- learning:goals {\"text\":\"方向A\",\"criteria\":\"cA\"}\n{\"text\":\"方向B\",\"criteria\":\"cB\"} -->",
    "也可以这样：",
    "<!-- learning:goals {\"text\":\"方向C\",\"criteria\":\"cC\"}\n这不是 JSON -->",
  ].join("\n");
  assert.deepEqual(parseGoals(text), [{ text: "方向C", criteria: "cC" }]);
  assert.deepEqual(parseGoals("没有块"), []);
});

test("大纲块解析：最后一块生效，无章的大纲拒绝", () => {
  const text = "<!-- learning:outline {\"title\":\"T\",\"outcome\":\"O\",\"why\":\"W\",\"chapters\":[{\"title\":\"C1\",\"lessons\":[\"L1\"]}]} -->";
  const outline2 = parseOutline(text);
  assert.equal(outline2?.chapters.length, 1);
  assert.equal(parseOutline("<!-- learning:outline {\"chapters\":[]} -->"), undefined);
  assert.equal(parseOutline("no"), undefined);
});

test("评定解析：只接受 passed/rework", () => {
  const good = parseReview(`意见……\n<!-- learning:review {"state":"passed","feedback":"达标"} -->`);
  assert.deepEqual(good, { state: "passed", feedback: "达标" });
  assert.equal(parseReview("<!-- learning:review {\"state\":\"other\"} -->"), undefined);
  assert.equal(parseReview("none"), undefined);
});

test("提示词包含协议块与里程碑判据", () => {
  assert.match(goalPrompt(undefined), /learning:goals/);
  assert.match(goalPrompt(goal), /成为实验高手/);
  assert.match(reviewPrompt(course, 0, "我跑通了", undefined), /跑通流程/);
  assert.match(reviewPrompt(course, 0, "提交", "/tmp/x"), /\/tmp\/x/);
  assert.match(classPrompt(course, 0, 0, "# 讲义"), /第 1 章/);
  assert.match(classPrompt(course, 0, 0, undefined), /尚未生成/);
  assert.match(sidecarPrompt(course, 0, 0, "# 讲义"), /支线/);
});
