export type WindowLayout = "native" | "foot" | { inset: number };

type Measurements = {
  form: "desktop" | "phone" | "row";
  expanded: boolean;
  items: number;
  left: number;
  rail: number;
  viewport: number;
  area: { x: number; y: number; width: number; height: number } | null;
};

/** A shared row insets only the tabs by the part of the leading controls the rail doesn't cover. */
export function windowLayout({ form, expanded, items, left, rail, viewport, area }: Measurements): WindowLayout {
  if (form === "phone" || !expanded || !Number.isFinite(rail) || rail < 240) return "native";
  if (form !== "desktop" || items || left !== 0 || !area) return "foot";
  const { x, y, width, height } = area;
  const start = Math.max(rail, x + 8);
  // Allow subpixel rounding at the right edge but never overlap trailing caption controls.
  return y === 0 &&
    height >= 36 &&
    height <= 72 &&
    x > 0 &&
    width > 0 &&
    Math.abs(viewport - x - width) <= 1 &&
    viewport - start >= 360
    ? { inset: start - rail }
    : "foot";
}
