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
  assert.equal(subagentStatus("busy"), "busy");
  assert.equal(subagentStatus("failed"), "runFailed");
  assert.equal(subagentStatus("stopped"), "stopped");
  assert.equal(subagentStatus("idle"), "idle");
});
