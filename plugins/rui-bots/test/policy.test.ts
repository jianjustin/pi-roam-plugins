import test from "node:test";
import assert from "node:assert/strict";
import { contextFor, restrict, accept, sessionInput, type Bot, type Access } from "../policy.ts";

const bot: Bot = {
  id: "x",
  main: "main",
  name: "研究",
  role: "核对证据",
  archived: false,
  projects: ["a", "b"],
  notes: [
    { text: "个人", projects: [] },
    { text: "苹果", projects: ["a"] },
    { text: "梨子", projects: ["b"] },
  ],
  tasks: [
    { session: "s", project: "a" },
    { session: "t", project: "b" },
    { session: "u", project: "" },
  ],
};
const access: Access = { session: "s", project: "a", private: true, allowed: true };
test("仅主对话含全部记忆，独立任务只有身份，项目逐条筛选", () => {
  const main = contextFor(bot, { ...access, session: "main", project: "" });
  for (const note of bot.notes) assert.ok(main.includes(note.text));
  assert.match(contextFor(bot, access), /苹果/);
  assert.doesNotMatch(contextFor(bot, access), /梨子|个人/);
  assert.doesNotMatch(contextFor(bot, { ...access, session: "t", project: "b" }), /苹果|个人/);
  const scratch = contextFor(bot, { ...access, session: "u", project: "" });
  assert.match(scratch, /研究/);
  assert.doesNotMatch(scratch, /个人|苹果|梨子/);
});
test("独立授权只影响独立会话，旧记忆默认关闭，身份与职责明确", () => {
  const shared = { ...bot, notes: [...bot.notes, { text: "先给结论", independent: true, projects: [] }] };
  const prompt = contextFor(shared, { ...access, session: "u", project: "" });
  assert.match(prompt, /先给结论/);
  assert.match(prompt, /Your name is "研究"/);
  assert.match(prompt, /核对证据/);
  assert.doesNotMatch(prompt, /个人|苹果|梨子/);
  assert.doesNotMatch(contextFor(shared, access), /先给结论/);
  assert.match(contextFor(restrict(shared, []), { ...access, session: "u", project: "" }), /先给结论/);
});
test("归档、共享、移动、陌生会话和失去权限不返回内容", () => {
  for (const change of [
    { private: false },
    { allowed: false },
    { project: "b" },
    { session: "other" },
    { session: "main" },
  ])
    assert.equal(contextFor(bot, { ...access, ...change }), "");
  assert.equal(contextFor({ ...bot, archived: true }, access), "");
});
test("撤权保留任务但清除勾选，再授权不恢复旧勾选，删除后不新增引用", () => {
  const next = restrict(bot, ["b"]);
  assert.deepEqual(next.tasks, bot.tasks);
  assert.equal(contextFor(next, access), "");
  assert.doesNotMatch(contextFor(restrict(next, bot.projects), access), /苹果/);
  assert.doesNotMatch(contextFor({ ...bot, notes: [] }, access), /苹果/);
});
test("拒绝过期版本、重复会话及跨 Bot 绑定", () => {
  assert.throws(() => accept(1, 2, [bot]));
  assert.throws(() => accept(1, 1, [bot, { ...bot, id: "y" }]));
  assert.equal(accept(1, 1, [bot]), 2);
});
test("主对话与独立任务显式用空目录，项目任务保留原生默认值，全部私有", () => {
  assert.deepEqual(sessionInput(""), { shared: false, location: null });
  assert.deepEqual(sessionInput("a"), { shared: false });
});
