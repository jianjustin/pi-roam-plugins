import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** Learning 应用的地址 piece：v1 应用内导航（首页/定课/课堂）不进地址，piece 恒空。 */
export const learningRoute: RouteShape<undefined> = {
  parse: (segments) => (segments.length === 0 ? { value: undefined, inner: [] } : undefined),
  format: () => [],
};

export type Phase = "none" | "planning" | "active";

/** 状态判定：有进行中的课 → 有课；有目标或草稿 → 定课中；否则无目标。 */
export function phaseOf(snapshot: {
  draft?: unknown;
  goal?: unknown;
  outline?: unknown;
  archived?: unknown;
  plan?: unknown;
  pending?: unknown;
  active?: { progress: { archived: boolean } } | undefined;
}): Phase {
  if (snapshot.active && !snapshot.active.progress.archived) return "active";
  if (snapshot.goal || snapshot.draft) return "planning";
  return "none";
}
