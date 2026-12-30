import assert from "node:assert/strict";
import { test } from "node:test";
import { subagentDestination, subagentStatus } from "../subagent-view.ts";

test("打开子智能体时指向所属会话和子智能体标签", () => {
  assert.deepEqual(subagentDestination("session-a", "child-b"), [
    { kind: "workspace", workspace: "session-a" },
    { kind: "piece", piece: ["~side", "pi.subagents.pane", "child-b"] },
  ]);
});

test("区分正在运行、失败、已停止和空闲的子智能体", () => {
  assert.equal(subagentStatus("busy"), "正在运行");
  assert.equal(subagentStatus("failed"), "失败");
  assert.equal(subagentStatus("stopped"), "已停止");
  assert.equal(subagentStatus("idle"), "空闲");
});
