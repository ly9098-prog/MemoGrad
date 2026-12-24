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
