type Access = { owner: boolean; global: boolean; settings: boolean; more: boolean };

// Scope to this sidebar or kept drawer. A replaceable foot may omit either control.
export function archiveControls(scope: { querySelector(selector: string): object | null }) {
  const enabled = ":not(:disabled, [hidden], [aria-disabled=true])";
  return {
    settings: Boolean(scope.querySelector(`[data-coding-pi-settings]${enabled}`)),
    more: Boolean(scope.querySelector(`[data-rui-more]${enabled}`)),
  };
}

/** Only the global root has a matching owner-only settings group. */
export function archiveRoute({ owner, global, settings, more }: Access) {
  if (owner && global && settings) return "settings";
  return more ? "more" : "rail";
}

export function isNativeArchive(part: string) {
  return part === "pi.coding.archive-section";
}
