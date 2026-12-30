import type { RunState } from "@earendil-works/pi-roam/v1/sessions";

export function subagentDestination<Workspace extends string>(workspace: Workspace, conversation: string) {
  return [
    { kind: "workspace" as const, workspace },
    { kind: "piece" as const, piece: ["~side", "pi.subagents.pane", conversation] },
  ] as const;
}

export function subagentStatus(kind: RunState["kind"]) {
  return kind === "failed" ? "runFailed" : kind;
}
