import test from "node:test";
import assert from "node:assert/strict";
import { visibleSessions } from "../bot-list.ts";

test("按原生 ID 去重，保留同名普通会话与原生回退", () => {
  const rows = [
    { workspace: "main", name: "演示bot" },
    { workspace: "bot", name: "a" },
    { workspace: "plain", name: "a" },
  ];
  assert.deepEqual(visibleSessions(rows, new Set(["main", "bot"])), [rows[2]]);
  assert.deepEqual(visibleSessions(rows, new Set()), rows);
});
