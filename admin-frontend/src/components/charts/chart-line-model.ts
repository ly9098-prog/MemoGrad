import { clamp } from "@/lib/charts/geometry";

/**
 * Pure interaction model for the shared line chart. Keeping index math out of
 * the component makes endpoint behavior and pointer rounding testable without
 * a DOM.
 */
export function chartKeyboardIndex(
  key: string,
  current: number | null,
  count: number,
): number | null | undefined {
  if (count <= 0) return current;
  if (key === "ArrowRight") return current === null ? 0 : Math.min(count - 1, current + 1);
  if (key === "ArrowLeft") {
    return current === null ? count - 1 : Math.min(count - 1, Math.max(0, current - 1));
  }
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "Escape") return null;
  return undefined;
}

export type ChartTickAnchor = "start" | "middle" | "end";

/** Keeps a lone x label centered and pins the window edges to the plot. */
export function chartTickAnchor(position: number, count: number): ChartTickAnchor {
  if (count <= 1) return "middle";
  if (position === 0) return "start";
  if (position === count - 1) return "end";
  return "middle";
}

/** Keeps the floating tooltip inside the measured chart width. */
export function clampTooltipLeft(activeX: number, width: number, tooltipWidth: number): number {
  const half = Math.min(tooltipWidth / 2, Math.max(0, (width - 16) / 2));
  return clamp(activeX, half + 8, Math.max(half + 8, width - half - 8));
}

export function chartIndexFromPointer(
  localX: number,
  padLeft: number,
  plotWidth: number,
  count: number,
): number {
  if (count <= 1) return 0;
  const ratio = clamp((localX - padLeft) / Math.max(plotWidth, 1), 0, 1);
  return Math.round(ratio * (count - 1));
}
