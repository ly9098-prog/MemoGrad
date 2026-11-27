/**
 * Shared activity-skyline model.
 *
 * The admin dashboard renders a 3D annual activity relief (canvas) from daily
 * counts; the learner dashboard reuses the same visual language for daily
 * practice volume. Both feed the same cell/model builder so the geometry,
 * levels and totals stay identical.
 */
const DAY_MS = 86_400_000;

export type SkylinePoint = { date: string; count: number | null | undefined };

export type SkylineCell = {
  date: string;
  count: number | null;
  week: number;
  day: number;
  level: number;
  inRange: boolean;
};

export type SkylineModel = {
  cells: SkylineCell[];
  weeks: number;
  total: number;
  activeDays: number;
  coveredDays: number;
  peak: number;
  peakDate: string | null;
};

export const SKYLINE_PALETTE = ["#e7edf0", "#c5dce7", "#87b4cb", "#4e8eaf", "#246589"] as const;

export function parseSkylineDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value
    ? timestamp
    : NaN;
}

export function buildSkylineModel(
  points: SkylinePoint[],
  from: string,
  to: string,
): SkylineModel {
  const start = parseSkylineDate(from);
  const end = parseSkylineDate(to);
  const counts = new Map<string, number>();
  for (const point of points) {
    const date = parseSkylineDate(point.date);
    const count = point.count;
    if (date < start || date > end || !Number.isFinite(date)) continue;
    if (count == null || !Number.isFinite(count) || count < 0) continue;
    counts.set(point.date, (counts.get(point.date) ?? 0) + count);
  }
  const cells: SkylineCell[] = [];
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || end - start > 365 * DAY_MS) {
    return { cells, weeks: 0, total: 0, activeDays: 0, coveredDays: 0, peak: 0, peakDate: null };
  }
  const alignedStart = start - ((new Date(start).getUTCDay() + 6) % 7) * DAY_MS;
  const nonzero = [...counts.values()].filter((count) => count > 0).sort((first, second) => first - second);
  const busy = nonzero[Math.floor((nonzero.length - 1) * 0.95)] ?? 0;
  let total = 0;
  let activeDays = 0;
  let peak = 0;
  let peakDate: string | null = null;
  for (let timestamp = alignedStart, index = 0; timestamp <= end; timestamp += DAY_MS, index += 1) {
    const date = new Date(timestamp).toISOString().slice(0, 10);
    const count = counts.get(date) ?? null;
    const inRange = timestamp >= start;
    cells.push({
      date, count, inRange, week: Math.floor(index / 7), day: index % 7,
      level: count == null || count === 0 ? 0 : Math.min(4, 1 + Math.floor(count / Math.max(1, busy) * 4)),
    });
    if (count != null && inRange) {
      total += count;
      if (count > 0) activeDays += 1;
      if (count > peak) { peak = count; peakDate = date; }
    }
  }
  return { cells, weeks: Math.ceil(cells.length / 7), total, activeDays, coveredDays: counts.size, peak, peakDate };
}