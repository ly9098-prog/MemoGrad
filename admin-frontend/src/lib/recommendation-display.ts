import type { RecommendationMetricsDaily } from "@/lib/api/types";

export const RECOMMENDATION_SCENE_LABELS: Record<string, string> = {
  practice_smart: "智能刷题",
  similar: "相似题",
  knowledge_path: "知识路径",
  wrong_variant: "错题变式",
};

export const RECOMMENDATION_STRATEGY_LABELS: Record<string, string> = {
  scored: "图谱综合推荐",
  hybrid_graph: "图谱综合推荐",
  weakness_vector: "薄弱向量",
  path: "知识路径",
  knowledge_path: "知识路径",
  similar_vector: "相似题向量",
  fallback_random: "随机兜底",
  fallback: "兜底",
  random: "随机兜底",
  default_scored: "图谱综合推荐",
  default_weakness_vector: "薄弱向量",
  default_knowledge_path: "知识路径",
  default_similar_vector: "相似题向量",
  default_random: "随机兜底",
  default_fallback: "兜底",
};

export type ExperimentStatusTone = "neutral" | "success" | "warning";

export const EXPERIMENT_STATUS_META: Record<string, { label: string; tone: ExperimentStatusTone }> = {
  draft: { label: "草稿", tone: "neutral" },
  running: { label: "运行中", tone: "success" },
  paused: { label: "已暂停", tone: "warning" },
  finished: { label: "已结束", tone: "neutral" },
};

export function sceneLabel(value: string | null | undefined): string {
  if (!value) return "—";
  return RECOMMENDATION_SCENE_LABELS[value] ?? value;
}

export function strategyLabel(value: string | null | undefined): string {
  if (!value) return "—";
  return RECOMMENDATION_STRATEGY_LABELS[value] ?? value;
}

export function formatPercent(
  value: number | null | undefined,
  digits = 1,
): string {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return `${(Number(value) * 100).toFixed(digits)}%`;
}

export function formatSigned(
  value: number | null | undefined,
  digits = 2,
): string {
  if (value == null || Number.isNaN(Number(value))) return "—";
  const numeric = Number(value);
  return `${numeric >= 0 ? "+" : ""}${numeric.toFixed(digits)}`;
}

export type MetricsSummary = {
  dayCount: number;
  exposure: number;
  answers: number;
  correct: number;
  accuracy: number | null;
};

export function summarizeMetrics(
  rows: RecommendationMetricsDaily[],
): MetricsSummary {
  let exposure = 0;
  let answers = 0;
  let correct = 0;
  const days = new Set<string>();

  for (const row of rows) {
    days.add(row.date);
    exposure += Number(row.exposure_count) || 0;
    answers += Number(row.answer_count) || 0;
    correct += Number(row.correct_count) || 0;
  }

  return {
    dayCount: days.size,
    exposure,
    answers,
    correct,
    accuracy: answers > 0 ? correct / answers : null,
  };
}
