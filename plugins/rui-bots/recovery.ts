import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Pending, Snapshot } from "./contract.ts";

export type Request = Omit<Pending, "session">;
type Actions = {
  create: () => Promise<WorkspaceId>;
  verify: (session: WorkspaceId) => Promise<void>;
  save: (next: Snapshot, session?: WorkspaceId) => Promise<unknown>;
};

/** The caller serializes writes per owner. Only a server-created ID can be retried. */
export async function linkSession(
  state: Snapshot,
  request: Request,
  memory: Map<string, Pending>,
  actions: Actions,
  resume?: WorkspaceId,
) {
  const { name, id, project, role } = request;
  const key = JSON.stringify([id, project, name, request.draftId]);
  const pending = state.pending ?? [];
  const prior =
    pending.find(
      (p) => p.draftId === request.draftId && p.name === name && p.id === id && p.project === project,
    ) ?? memory.get(key);
  const next: Snapshot = {
    ...state,
    bots: structuredClone(state.bots),
    pending: pending.filter((p) => p.session !== prior?.session),
  };
  const bot = next.bots.find((b) => b.id === id);
  if (id && (!bot || bot.archived || (project && !bot.projects.includes(project))))
    throw new Error("任务未获授权");
  // The recovery button or an earlier request may already have linked this draft.
  if (request.draftId) {
    const linked = bot?.tasks.find((t) => t.draftId === request.draftId && t.project === (project ?? ""));
    if (linked) {
      if (!resume || resume !== linked.session) throw new Error("请选择发送到已恢复的会话或另开新会话。");
      await actions.verify(resume);
      return resume;
    }
  }
  if (resume) throw new Error("原会话已不可用，请重新选择。");
  if (prior) await actions.verify(prior.session);
  const session = prior?.session ?? (await actions.create());
  if (bot)
    bot.tasks.unshift({
      session,
      project: project ?? "",
      ...(request.draftId ? { draftId: request.draftId } : {}),
    });
  else
    next.bots.push({
      id: session,
      main: session,
      name,
      role: role ?? "",
      archived: false,
      notes: [],
      projects: [],
      tasks: [],
    });
  try {
    await actions.save(next, session);
  } catch {
    const entry = { ...request, session };
    memory.set(key, entry);
    // Keep a durable retry record when possible, even if the association failed.
    if (!pending.some((p) => p.session === session)) {
      try {
        await actions.save({ ...state, pending: [...pending, entry] });
        memory.delete(key);
      } catch {
        /* Retain the in-process entry during a storage outage. */
      }
    }
    throw new Error("原生会话已创建，请在左栏重试关联");
  }
  memory.delete(key);
  return session;
}
