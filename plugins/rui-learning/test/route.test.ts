import assert from "node:assert/strict";
import test from "node:test";
import { learningRoute, phaseOf } from "../route.ts";

test("路由：空 piece 可解析，任何片段拒绝（应用内导航不进地址）", () => {
  assert.deepEqual(learningRoute.parse([]), { value: undefined, inner: [] });
  assert.equal(learningRoute.parse(["class"]), undefined);
  assert.deepEqual(learningRoute.format(undefined), []);
});

test("phaseOf：三态判定（无目标/定课中/有课）", async () => {
  const { newCourse } = await import("../workflow.ts");
  const goal = { text: "g", criteria: "c" };
  assert.equal(phaseOf({ draft: undefined, goal: undefined, outline: undefined, active: undefined, archived: [], plan: undefined, pending: [] }), "none");
  assert.equal(
    phaseOf({ draft: { id: "d", turns: [], candidates: [goal] }, goal: undefined, outline: undefined, active: undefined, archived: [], plan: undefined, pending: [] }),
    "planning",
  );
  const state = newCourse("course-a", goal, { title: "t", outcome: "o", why: "w", chapters: [{ title: "C", lessons: ["L"] }] });
  assert.equal(
    phaseOf({ draft: undefined, goal: undefined, outline: undefined, active: state, archived: [], plan: undefined, pending: [] }),
    "active",
  );
  const archivedState = { ...state, progress: { ...state.progress, archived: true } };
  assert.equal(
    phaseOf({ draft: undefined, goal: undefined, outline: undefined, active: archivedState, archived: [], plan: undefined, pending: [] }),
    "none",
  );
});
