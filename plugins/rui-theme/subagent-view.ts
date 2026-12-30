import type { RunState } from "@earendil-works/pi-roam/v1/sessions";

export function subagentDestination<Workspace extends string>(workspace: Workspace, conversation: string) {
  return [
    { kind: "workspace" as const, workspace },
    { kind: "piece" as const, piece: ["~side", "pi.subagents.pane", conversation] },
  ] as const;
}

const statusLabels = {
  busy: "正在运行",
  failed: "失败",
  stopped: "已停止",
  idle: "空闲",
} satisfies Record<RunState["kind"], string>;

export function subagentStatus(kind: RunState["kind"]) {
  return statusLabels[kind];
}
