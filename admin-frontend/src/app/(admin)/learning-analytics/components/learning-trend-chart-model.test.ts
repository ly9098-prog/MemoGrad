import { describe, expect, it } from "vitest";
import {
  formatLearningLongDate,
  formatLearningShortDate,
  learningTrendPeakIndex,
  learningTrendTickIndices,
} from "./learning-trend-chart-model";

describe("learning trend chart model", () => {
  it("keeps the first point when several days share the peak", () => {
    const data = [
      { date: "2026-11-01", answered: 3 },
      { date: "2026-11-02", answered: 8 },
      { date: "2026-11-03", answered: 8 },
    ];
    expect(learningTrendPeakIndex(data)).toBe(1);
    expect(learningTrendPeakIndex([])).toBe(-1);
  });

  it("formats dates without introducing a timezone conversion", () => {
    expect(formatLearningShortDate("2026-11-08")).toBe("11/8");
    expect(formatLearningLongDate("2026-11-08")).toBe("11 月 8 日");
    expect(formatLearningLongDate("invalid")).toBe("invalid");
  });

  it("uses bounded, distinct x-axis ticks including both endpoints", () => {
    expect(learningTrendTickIndices(30)).toEqual([0, 7, 15, 22, 29]);
    expect(learningTrendTickIndices(3)).toEqual([0, 1, 2]);
    expect(learningTrendTickIndices(1)).toEqual([0]);
    expect(learningTrendTickIndices(0)).toEqual([]);
  });
});
