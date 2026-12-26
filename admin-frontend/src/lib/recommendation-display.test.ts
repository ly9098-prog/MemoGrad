import { describe, expect, it } from "vitest";
import type { RecommendationMetricsDaily } from "@/lib/api/types";
import {
  EXPERIMENT_STATUS_META,
  formatPercent,
  formatSigned,
  sceneLabel,
  strategyLabel,
  summarizeMetrics,
} from "./recommendation-display";

function metricRow(
  overrides: Partial<RecommendationMetricsDaily>,
): RecommendationMetricsDaily {
  return {
    date: "2026-10-01",
    subject_id: 1,
    subject_code: "408",
    subject_name: "计算机",
    scene: "practice_smart",
    strategy: "scored",
    variant_key: null,
    exposure_count: 10,
    click_count: 4,
    answer_count: 8,
    correct_count: 6,
    wrong_count: 2,
    avg_recommend_score: 0.8,
    avg_similarity: 0.7,
    avg_mastery_before: 50,
    avg_mastery_after: 54,
    avg_mastery_delta: 4,
    completion_rate: 0.8,
    accuracy: 0.75,
    ctr: 0.4,
    ...overrides,
  };
}

describe("recommendation display helpers", () => {
  it("maps known labels and preserves unknown values", () => {
    expect(sceneLabel("practice_smart")).toBe("智能刷题");
    expect(sceneLabel("custom_scene")).toBe("custom_scene");
    expect(sceneLabel(null)).toBe("—");
    expect(strategyLabel("weakness_vector")).toBe("薄弱向量");
    expect(strategyLabel("hybrid_graph")).toBe("图谱综合推荐");
    expect(strategyLabel("unknown_strategy")).toBe("unknown_strategy");
    expect(EXPERIMENT_STATUS_META.running).toEqual({
      label: "运行中",
      tone: "success",
    });
  });

  it("formats rates and signed deltas with empty fallbacks", () => {
    expect(formatPercent(0.756)).toBe("75.6%");
    expect(formatPercent(null)).toBe("—");
    expect(formatSigned(1.2)).toBe("+1.20");
    expect(formatSigned(-0.35)).toBe("-0.35");
    expect(formatSigned(undefined)).toBe("—");
  });

  it("summarizes unique days and aggregates weighted accuracy", () => {
    const summary = summarizeMetrics([
      metricRow({ date: "2026-10-01", exposure_count: 10, answer_count: 5, correct_count: 4 }),
      metricRow({ date: "2026-10-01", exposure_count: 5, answer_count: 5, correct_count: 2 }),
      metricRow({ date: "2026-10-02", exposure_count: 15, answer_count: 10, correct_count: 9 }),
    ]);

    expect(summary).toEqual({
      dayCount: 2,
      exposure: 30,
      answers: 20,
      correct: 15,
      accuracy: 0.75,
    });
  });

  it("returns a null accuracy when there are no answers", () => {
    expect(
      summarizeMetrics([metricRow({ answer_count: 0, correct_count: 0 })]).accuracy,
    ).toBeNull();
  });
});
