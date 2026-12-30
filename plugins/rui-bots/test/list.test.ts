import { test } from "node:test";
import assert from "node:assert/strict";
import { taskRows, projectChoices, privateLink } from "../list.ts";

test("项目列表未就绪时不得移除授权，完整加载后才允许清理缺失项", () => {
  for (const kind of ["loading", "error"] as const) {
    const state = projectChoices({ kind }, ["a"]);
    assert.equal(state.canRemove, false);
    assert.ok(state.notice);
  }
  assert.equal(projectChoices({ kind: "ready", rows: [] }, ["a"]).canRemove, true);
  assert.equal(projectChoices({ kind: "ready", rows: [{ workspace: "a" }] }, ["a"]).canRemove, false);
});
test("只打开仍位于原处且私有、可管理的原生会话", () => {
  const info = { present: true, parent: "a", private: true };
  assert.equal(privateLink(info, "a", true), true);
  assert.equal(privateLink({ ...info, private: false }, "a", true), false);
  assert.equal(privateLink(info, "a", false), false);
  assert.equal(privateLink(info, "b", true), false);
  assert.equal(privateLink(undefined, "a", true), false);
});
test("跟随原生活动排序，隐藏移动、不可读及已撤权任务的详情", () => {
  const tasks = [
    { session: "1", project: "a" },
    { session: "2", project: "" },
    { session: "3", project: "b" },
    { session: "4", project: "a" },
    { session: "5", project: "a" },
  ];
  const rows = [
    { row: "2", parent: "root" },
    { row: "3", parent: "b" },
    { row: "5", parent: "b" },
    { row: "1", parent: "a" },
  ];
  assert.deepEqual(
    taskRows(tasks, rows, ["a"], "root").map((item) => item.row),
    ["2", "1"],
  );
});
