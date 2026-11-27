export type ChartCurve = "smooth" | "linear";

export type ChartPoint = { x: number; y: number | null };

export type ChartScale = { min: number; max: number; ticks: number[] };

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function toFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function decimalsForStep(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 2;
  const magnitude = Math.floor(Math.log10(step));
  return Math.min(15, Math.max(0, -magnitude + 1));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function coordinate(point: { x: number; y: number }): string {
  return `${round(point.x)},${round(point.y)}`;
}

function linearSegmentPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  let path = `M${coordinate(points[0])}`;
  for (let index = 1; index < points.length; index += 1) {
    path += ` L${coordinate(points[index])}`;
  }
  return path;
}

function smoothSegmentPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M${coordinate(points[0])}`;
  const slopes = points.slice(1).map((point, index) =>
    (point.y - points[index].y) / (point.x - points[index].x),
  );
  const tangents = points.map((_, index) => {
    if (index === 0) return slopes[0] ?? 0;
    if (index === points.length - 1) return slopes[index - 1];
    const previous = slopes[index - 1];
    const next = slopes[index];
    if (previous * next <= 0) return 0;
    return 2 / (1 / previous + 1 / next);
  });
  let path = `M${coordinate(points[0])}`;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const thirdWidth = (current.x - previous.x) / 3;
    const lower = Math.min(previous.y, current.y);
    const upper = Math.max(previous.y, current.y);
    const bound = (value: number) => Math.max(lower, Math.min(upper, value));
    path += ` C${coordinate({ x: previous.x + thirdWidth, y: bound(previous.y + tangents[index - 1] * thirdWidth) })}`;
    path += ` ${coordinate({ x: current.x - thirdWidth, y: bound(current.y - tangents[index] * thirdWidth) })} ${coordinate(current)}`;
  }
  return path;
}

function splitSegments(points: ChartPoint[]): Array<Array<{ x: number; y: number }>> {
  const segments: Array<Array<{ x: number; y: number }>> = [];
  let current: Array<{ x: number; y: number }> = [];
  for (const point of points) {
    if (point.y === null || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      if (current.length) segments.push(current);
      current = [];
    } else {
      current.push({ x: point.x, y: point.y });
    }
  }
  if (current.length) segments.push(current);
  return segments;
}

/**
 * Builds one SVG path for a series, splitting at missing samples so the line
 * never bridges a day with no data.
 */
export function linePathFromPoints(points: ChartPoint[], curve: ChartCurve = "smooth"): string {
  const pathFor = curve === "smooth" ? smoothSegmentPath : linearSegmentPath;
  return splitSegments(points).map(pathFor).filter(Boolean).join(" ");
}

/**
 * Builds fill paths down to the baseline. Isolated samples get no fill, since
 * a one-point area would invent a shape the data does not contain.
 */
export function areaPathFromPoints(
  points: ChartPoint[],
  baseline: number,
  curve: ChartCurve = "smooth",
): string {
  const pathFor = curve === "smooth" ? smoothSegmentPath : linearSegmentPath;
  return splitSegments(points)
    .filter((segment) => segment.length > 1)
    .map((segment) => {
      const first = segment[0];
      const last = segment[segment.length - 1];
      return `${pathFor(segment)} L${coordinate({ x: last.x, y: baseline })} L${coordinate({ x: first.x, y: baseline })} Z`;
    })
    .join(" ");
}

function niceStep(raw: number, integer: boolean): number {
  if (!Number.isFinite(raw) || raw <= 0) return integer ? 1 : 0.01;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const factor = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= raw) ?? 10;
  const step = factor * magnitude;
  return integer ? Math.max(1, Math.ceil(step)) : step;
}

/**
 * Zero-anchored scale with readable tick steps. Counts stay integral; latency
 * and other fractional measures keep sub-unit precision.
 */
export function niceScale(
  min: number,
  max: number,
  tickCount = 4,
  options: { integer?: boolean; minZero?: boolean } = {},
): ChartScale {
  const integer = options.integer ?? true;
  const minZero = options.minZero ?? true;
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) ? max : 1;
  const low = minZero ? Math.min(0, safeMin) : safeMin;
  let high = Math.max(low, safeMax);
  if (high === low) high = low + (integer ? 4 : 1);
  // Keep the peak off the top gridline, mirroring the reference chart's
  // breathing room without widening a genuinely empty series.
  if (safeMax > 0) high = low + (high - low) * 1.08;
  const step = niceStep((high - low) / Math.max(1, tickCount), integer);
  const decimals = decimalsForStep(step);
  const niceMin = roundTo(Math.floor(low / step) * step, decimals);
  const niceMax = roundTo(Math.ceil(high / step) * step, decimals);
  const intervals = Math.max(1, Math.round((niceMax - niceMin) / step));
  const ticks = Array.from({ length: intervals + 1 }, (_, index) =>
    roundTo(niceMin + index * step, decimals),
  );
  return { min: niceMin, max: niceMax, ticks };
}

/** Exact bounds for percentage axes such as 0–100. */
export function scaleFromBounds(min: number, max: number, tickCount = 4): ChartScale {
  const low = Number.isFinite(min) ? min : 0;
  const high = Number.isFinite(max) && max > low ? max : low + 1;
  const intervals = Math.max(1, tickCount);
  const step = (high - low) / intervals;
  const decimals = decimalsForStep(step);
  const ticks = Array.from({ length: intervals + 1 }, (_, index) =>
    roundTo(low + step * index, decimals),
  );
  return { min: low, max: high, ticks };
}

const compactFormatter = new Intl.NumberFormat("zh-CN", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatCompactNumber(value: number): string {
  return Number.isFinite(value) ? compactFormatter.format(value) : "—";
}
