import type { DashboardTrendsV2, TrendPoint } from "@/lib/api/learner-types";

export function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 11) return "早上好";
  if (hour >= 11 && hour < 14) return "中午好";
  if (hour >= 14 && hour < 18) return "下午好";
  if (hour >= 18 && hour < 23) return "晚上好";
  return "夜深了";
}

export function formatPercent(value: number, digits = 1): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  const fixed = safe.toFixed(digits);
  return `${digits > 0 ? fixed.replace(/\.0+$/, "") : fixed}%`;
}

/**
 * 后端统计接口的 accuracy / mastery_rate 是 0–1 比例；
 * 统一归一为 0–100 后再格式化或绘制。兼容已经返回百分数的来源。
 */
export function ratioPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const percent = value <= 1 ? value * 100 : value;
  return Math.max(0, Math.min(100, percent));
}

export function formatCount(value: number): string {
  return Number.isFinite(value)
    ? Math.max(0, Math.round(value)).toLocaleString("zh-CN")
    : "0";
}

export function formatDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  if (minutes > 0) return `${minutes} 分钟`;
  return `${safe} 秒`;
}

export function formatMonthDay(value: string): string {
  const parts = value.split("-");
  if (parts.length !== 3) return value;
  return `${parts[1]}-${parts[2]}`;
}

export function trendDelta(
  current: number,
  previous: number,
): { value: number; direction: "up" | "down" | "flat" } {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) {
    return { value: 0, direction: "flat" };
  }
  if (previous <= 0) {
    return { value: current > 0 ? 100 : 0, direction: current > 0 ? "up" : "flat" };
  }
  const value = ((current - previous) / previous) * 100;
  return {
    value,
    direction: Math.abs(value) < 0.5 ? "flat" : value > 0 ? "up" : "down",
  };
}

export type HeatmapDay = {
  date: string;
  questions: number;
  correct: number;
  accuracy: number;
  level: 0 | 1 | 2 | 3 | 4;
};

export type HeatmapWeek = Array<HeatmapDay | null>;

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function heatLevel(questions: number, max: number): HeatmapDay["level"] {
  if (questions <= 0) return 0;
  if (max <= 1) return 4;
  const ratio = questions / max;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

/**
 * Build a Monday-first heatmap from the last 365 days.
 * Columns are weeks; `null` cells pad the first/last week.
 */
export function buildHeatmapWeeks(
  points: TrendPoint[],
  now: Date = new Date(),
  days = 365,
): HeatmapWeek[] {
  const byDate = new Map(points.map((point) => [point.date, point]));
  const max = points.reduce(
    (peak, point) =>
      Number.isFinite(point.questions) ? Math.max(peak, point.questions) : peak,
    0,
  );

  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));

  // Align the first real day to its weekday column.
  const leadingPad = (start.getDay() + 6) % 7;

  const cells: Array<HeatmapDay | null> = [];
  for (let index = 0; index < leadingPad; index += 1) cells.push(null);

  const cursor = new Date(start);
  while (cursor <= end) {
    const key = dateKey(cursor);
    const point = byDate.get(key);
    cells.push({
      date: key,
      questions: point?.questions ?? 0,
      correct: point?.correct ?? 0,
      accuracy: point?.accuracy ?? 0,
      level: heatLevel(point?.questions ?? 0, max),
    });
    cursor.setDate(cursor.getDate() + 1);
  }

  // Pad the tail so every column is a full week.
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: HeatmapWeek[] = [];
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7));
  }
  return weeks;
}

export function heatmapMonthLabels(weeks: HeatmapWeek[]): Array<{
  index: number;
  label: string;
}> {
  const labels: Array<{ index: number; label: string }> = [];
  let lastMonth = "";
  weeks.forEach((week, index) => {
    const first = week.find((day): day is HeatmapDay => Boolean(day));
    if (!first) return;
    const month = first.date.slice(5, 7);
    if (month !== lastMonth) {
      labels.push({ index, label: `${Number(month)}月` });
      lastMonth = month;
    }
  });
  return labels;
}
/** Compare adjacent periods using the already-loaded annual series. */
export function buildDashboardTrends(points: TrendPoint[], days: 7 | 30, today: string): DashboardTrendsV2 {
  const end = Date.parse(today + "T00:00:00Z");
  const key = (offset: number) => new Date(end - offset * 86_400_000).toISOString().slice(0, 10);
  const currentStart = key(days - 1);
  const previousStart = key(days * 2 - 1);
  const current = points.filter((point) => point.date >= currentStart && point.date <= today);
  const previous = points.filter((point) => point.date >= previousStart && point.date < currentStart);
  const total = (rows: TrendPoint[]) => rows.reduce((sum, point) => sum + point.questions, 0);
  const average = (rows: TrendPoint[]) => total(rows) ? rows.reduce((sum, point) => sum + point.correct, 0) / total(rows) : 0;
  return {
    days, points: current, previous_points: previous,
    total_questions: total(current), previous_total_questions: total(previous),
    active_days: current.filter((point) => point.questions > 0).length,
    previous_active_days: previous.filter((point) => point.questions > 0).length,
    avg_accuracy: average(current), previous_avg_accuracy: average(previous), summary: "",
  };
}
