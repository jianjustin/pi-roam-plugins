export type WindowLayout = "native" | "foot" | "shared";

type Measurements = {
  form: "desktop" | "phone" | "row";
  expanded: boolean;
  items: number;
  left: number;
  rail: number;
  viewport: number;
  area: { x: number; y: number; width: number; height: number } | null;
};

/** Only an expanded, left-hand desktop rail can shelter the host's leading controls. */
export function windowLayout({ form, expanded, items, left, rail, viewport, area }: Measurements): WindowLayout {
  if (form === "phone" || !expanded || !Number.isFinite(rail) || rail < 240) return "native";
  if (form !== "desktop" || items || left !== 0 || !area) return "foot";
  const { x, y, width, height } = area;
  // Allow subpixel rounding at the right edge but never overlap trailing caption controls.
  return y === 0 &&
    height >= 36 &&
    height <= 72 &&
    x > 0 &&
    x + 8 <= rail &&
    width > 0 &&
    Math.abs(viewport - x - width) <= 1 &&
    viewport - rail >= 360
    ? "shared"
    : "foot";
}
