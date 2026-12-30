import type { Task } from "./policy.ts";

export type ProjectList<T> = { kind: "loading" | "error" } | { kind: "ready"; rows: readonly T[] };
export function projectChoices<T extends { workspace: string }>(
  list: ProjectList<T>,
  allowed: readonly string[],
) {
  const projects = list.kind === "ready" ? list.rows : [];
  const available = projects.filter((p) => allowed.includes(p.workspace));
  const notice = {
    loading: "项目加载中…",
    error: "项目加载失败，已保留原授权。请稍后重新打开。",
    ready: "",
  }[list.kind];
  return {
    projects,
    available,
    notice,
    canRemove: list.kind === "ready" && allowed.some((id) => !available.some((p) => p.workspace === id)),
  };
}

export function privateLink(
  info: { present: boolean; parent?: string | null; private?: boolean } | undefined,
  parent: string,
  canShare: boolean,
) {
  return !!(info?.present && info.private && info.parent === parent && canShare);
}

/** Match useSelection's default screen. Ending a list must also discard its action state. */
export function sessionPageKey(
  root: string,
  screen: string,
  list: { kind: "ready"; moreAfter: boolean } | { kind: "loading" | "failed" | "unavailable" },
) {
  return list.kind === "ready" && list.moreAfter ? JSON.stringify([root, screen]) : null;
}

/** The live selection deliberately omits archived, moved and inaccessible sessions. */
export function sessionNotice(state: "ready" | "failed" | "loading" | "unavailable", pageFailed: boolean) {
  if (state === "failed") return "failed";
  return state === "ready" && pageFailed ? "pageFailed" : null;
}

/** Preserve the caller's native activity order, without revealing moved tasks. */
export function taskRows<T extends { row: string; parent: string }>(
  tasks: Task[],
  rows: readonly T[],
  projects: readonly string[],
  root: string,
): T[] {
  const parents = new Map(
    tasks
      .filter((t) => !t.project || projects.includes(t.project))
      .map((t) => [t.session, t.project || root]),
  );
  return rows.filter((row) => parents.get(row.row) === row.parent);
}
