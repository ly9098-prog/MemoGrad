import { describe, expect, it } from "vitest";
import {
  buildHeatmapWeeks,
  buildDashboardTrends,
  formatDurationLabel,
  formatPercent,
  greetingForHour,
  heatmapMonthLabels,
  ratioPercent,
  trendDelta,
} from "./dashboard";

describe("learner dashboard helpers", () => {
  it("formats percentages and durations", () => {
    expect(formatPercent(72.5)).toBe("72.5%");
    expect(formatPercent(72)).toBe("72%");
    expect(formatPercent(Number.NaN)).toBe("0%");
    expect(formatPercent(120)).toBe("100%");
    expect(formatDurationLabel(3_600)).toBe("1 小时 0 分");
    expect(formatDurationLabel(125)).toBe("2 分钟");
    expect(formatDurationLabel(9)).toBe("9 秒");
  });

  it("normalizes API ratios to percent", () => {
    expect(ratioPercent(0.625)).toBe(62.5);
    expect(ratioPercent(1)).toBe(100);
    expect(ratioPercent(75)).toBe(75);
    expect(ratioPercent(Number.NaN)).toBe(0);
    expect(ratioPercent(120)).toBe(100);
  });

  it("greets by hour", () => {
    expect(greetingForHour(8)).toBe("早上好");
    expect(greetingForHour(12)).toBe("中午好");
    expect(greetingForHour(16)).toBe("下午好");
    expect(greetingForHour(21)).toBe("晚上好");
    expect(greetingForHour(1)).toBe("夜深了");
  });

  it("computes trend deltas", () => {
    expect(trendDelta(10, 8)).toMatchObject({ direction: "up" });
    expect(trendDelta(8, 10)).toMatchObject({ direction: "down" });
    expect(trendDelta(10, 10).direction).toBe("flat");
    expect(trendDelta(0, 0)).toEqual({ value: 0, direction: "flat" });
    expect(trendDelta(2, 0)).toEqual({ value: 100, direction: "up" });
  });

  it("builds a 365-day Monday-first heatmap", () => {
    const points = [
      { date: "2026-11-26", questions: 10, correct: 8, accuracy: 80 },
      { date: "2026-11-27", questions: 20, correct: 15, accuracy: 75 },
    ];
    const weeks = buildHeatmapWeeks(points, new Date(2026, 10, 27));
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    const days = weeks.flat().filter(Boolean);
    expect(days).toHaveLength(365);
    const last = weeks.at(-1)?.find((day) => day?.date === "2026-11-27");
    expect(last).toMatchObject({ questions: 20, level: 4 });
    const zero = weeks
      .flat()
      .find((day) => day?.date === "2026-11-25");
    expect(zero).toMatchObject({ questions: 0, level: 0 });
  });

  it("labels month boundaries once", () => {
    const weeks = buildHeatmapWeeks([], new Date(2026, 10, 27));
    const labels = heatmapMonthLabels(weeks);
    expect(labels.length).toBeGreaterThan(10);
    expect(labels.at(-1)?.label).toBe("11月");
    const indices = labels.map((item) => item.index);
    expect(new Set(indices).size).toBe(indices.length);
  });
});
it("compares adjacent calendar periods with weighted accuracy and excludes future days", () => {
  const points = [
    { date: "2026-12-09", questions: 100, correct: 90, accuracy: .9 },
    { date: "2026-12-10", questions: 4, correct: 2, accuracy: .5 },
    { date: "2026-12-16", questions: 1, correct: 1, accuracy: 1 },
    { date: "2026-12-17", questions: 10, correct: 4, accuracy: .4 },
    { date: "2026-12-23", questions: 2, correct: 2, accuracy: 1 },
    { date: "2026-12-24", questions: 100, correct: 100, accuracy: 1 },
  ];
  const result = buildDashboardTrends(points, 7, "2026-12-23");
  expect(result.total_questions).toBe(12);
  expect(result.avg_accuracy).toBe(.5);
  expect(result.previous_total_questions).toBe(5);
  expect(result.previous_avg_accuracy).toBe(.6);
  expect(result.active_days).toBe(2);
  const empty = buildDashboardTrends([], 30, "2026-12-23");
  expect(empty.total_questions).toBe(0);
  expect(empty.avg_accuracy).toBe(0);
});
