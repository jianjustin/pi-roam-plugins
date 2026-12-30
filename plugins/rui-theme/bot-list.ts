export function visibleSessions<T extends { workspace: string }>(
  sessions: readonly T[],
  shown: ReadonlySet<string>,
) {
  return sessions.filter((row) => !shown.has(row.workspace));
}
