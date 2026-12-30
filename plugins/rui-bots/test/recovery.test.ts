import test from "node:test";
import assert from "node:assert/strict";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Snapshot } from "../contract.ts";
import { linkSession } from "../recovery.ts";

for (const task of [true, false]) {
  test(`${task ? "任务" : "主会话"}关联失败后从记录恢复，拒绝移动或共享的会话，不重复创建`, async () => {
    const request = task
      ? { name: "任务", id: "main", project: "p" as WorkspaceId }
      : { name: "助手", role: "职责" };
    const state: Snapshot = {
      version: 1,
      bots: [
        {
          id: "main",
          main: "main",
          name: "原助手",
          role: "",
          projects: ["p"],
          notes: [],
          tasks: [],
          archived: false,
        },
      ],
    };
    const session = "session" as WorkspaceId;
    let creates = 0;
    const create = async () => {
      creates++;
      return session;
    };
    const deny = async () => {
      throw new Error("unavailable");
    };
    const memory = new Map();
    const save = async (next: Snapshot, link?: WorkspaceId) => {
      if (link) throw new Error("write failed");
      Object.assign(state, structuredClone(next));
    };
    await assert.rejects(
      linkSession(state, request, memory, { create, verify: async () => {}, save }),
      /重试关联/,
    );
    assert.equal(state.bots.length, 1);
    assert.equal(state.bots[0]?.tasks.length, 0);
    assert.equal(state.pending?.[0]?.session, session);
    memory.clear();
    await assert.rejects(linkSession(state, request, memory, { create, verify: deny, save }), /unavailable/);
    const restored = await linkSession(state, request, memory, {
      create,
      verify: async (id) => assert.equal(id, session),
      save: async (next) => {
        Object.assign(state, next);
      },
    });
    assert.equal(restored, session);
    assert.equal(creates, 1);
    assert.equal(state.pending?.length, 0);
    assert.equal(task ? state.bots[0]?.tasks[0]?.session : state.bots[1]?.main, session);
  });
}
test("首发标题相同，不复用其他新会话的关联记录", async () => {
  const state: Snapshot = {
    version: 1,
    bots: [
      { id: "b", main: "b", archived: false, role: "", name: "助手", notes: [], tasks: [], projects: [] },
    ],
    pending: [{ name: "新会话", id: "b", session: "previous" as WorkspaceId }],
  };
  const request = { name: "新会话", id: "b", draftId: "other" };
  const session = await linkSession(state, request, new Map(), {
    create: async () => "next" as WorkspaceId,
    verify: async () => assert.fail("关联了其他草稿"),
    save: async (next) => assert.equal(next.pending?.length, 1),
  });
  assert.equal(session, "next");
});
test("左栏已恢复或首发响应丢失后，同一草稿重发前重新核验并复用原会话", async () => {
  const state: Snapshot = {
    version: 1,
    bots: [
      { id: "b", main: "b", archived: false, role: "", name: "助手", notes: [], tasks: [], projects: [] },
    ],
  };
  const request = { name: "新会话", id: "b", draftId: "same" };
  const original = "original" as WorkspaceId;
  const memory = new Map();
  const save = async (next: Snapshot) => {
    Object.assign(state, next);
  };
  const verify = async (id: WorkspaceId) => assert.equal(id, original);
  await linkSession(state, request, memory, { create: async () => original, verify, save });
  const create = async () => assert.fail("重复创建");
  await assert.rejects(linkSession(state, request, memory, { create, verify, save }), /请选择/);
  await assert.rejects(
    linkSession(state, request, memory, { create, verify, save }, "different" as WorkspaceId),
    /请选择/,
  );
  await assert.rejects(
    linkSession(
      state,
      request,
      memory,
      {
        create,
        verify: async () => {
          throw new Error("已失权");
        },
        save,
      },
      original,
    ),
    /已失权/,
  );
  assert.equal(await linkSession(state, request, memory, { create, verify, save }, original), original);
  assert.equal(state.bots[0]?.tasks.length, 1);
  const fresh = "fresh" as WorkspaceId;
  assert.equal(
    await linkSession(state, { ...request, draftId: "new" }, memory, {
      create: async () => fresh,
      verify,
      save,
    }),
    fresh,
  );
  assert.equal(state.bots[0]?.tasks.length, 2);
});
test("连续两次写入失败时，当前服务仍保留原会话供重试", async () => {
  const state = { version: 0, bots: [] };
  const request = { name: "助手", role: "职责" };
  const memory = new Map();
  const session = "original" as WorkspaceId;
  const verify = async () => {};
  await assert.rejects(
    linkSession(state, request, memory, {
      create: async () => session,
      verify,
      save: async () => {
        throw new Error("offline");
      },
    }),
    /重试关联/,
  );
  assert.equal(
    await linkSession(state, request, memory, {
      create: async () => assert.fail("duplicate"),
      verify,
      save: async () => {},
    }),
    session,
  );
  assert.equal(memory.size, 0);
});
