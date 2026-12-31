import type {
  ReviewGradeResponse,
  ReviewNextBatchResponse,
  ReviewOverview,
  ReviewQuestion,
  ReviewVariant,
} from "@/lib/api/learner-types";
import { buildPracticeHref } from "./practice";

const REVIEW_STAGE_LABELS: Record<string, string> = {
  early_1_day: "次日巩固",
  early_2_day: "2 日巩固",
  early_4_day: "4 日巩固",
  maintenance: "低频维护",
  sm2_initial: "SM-2 起步",
  sm2_interval: "SM-2 间隔",
};

export const REVIEW_BATCH_OPTIONS = [5, 10, 20, 30, 40] as const;
export const REVIEW_MAX_BATCH_SIZE = 40;
export const DEFAULT_REVIEW_BATCH_SIZE = 10;

export function normalizeReviewBatchSize(value: number | null | undefined): number {
  const parsed = Number(value);
  return REVIEW_BATCH_OPTIONS.includes(parsed as (typeof REVIEW_BATCH_OPTIONS)[number])
    ? parsed
    : DEFAULT_REVIEW_BATCH_SIZE;
}

export function clampReviewBatchSize(value: number): number {
  return Math.min(REVIEW_MAX_BATCH_SIZE, Math.max(1, Math.trunc(value)));
}

export function reviewStageLabel(stage: string | null | undefined): string {
  return REVIEW_STAGE_LABELS[String(stage || "")] ?? "复习阶段";
}

const REVIEW_EXAM_PHASE_LABELS: Record<string, string> = {
  unconfigured: "未设置考期",
  foundation: "基础阶段",
  steady: "稳态推进",
  sprint: "考前冲刺",
  expired: "考期已过",
};

export function reviewExamPhaseLabel(phase: string | null | undefined): string {
  return REVIEW_EXAM_PHASE_LABELS[String(phase || "")] ?? "复习计划";
}

export function formatReviewNextDate(
  value: string | null | undefined,
  now = new Date(),
): string {
  if (!value) return "—";
  const raw = String(value);
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : `${raw}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return "—";
  const target = shanghaiDateParts(date);
  const current = shanghaiDateParts(now);
  const sameYear = target.year === current.year;
  return sameYear
    ? `${target.month} 月 ${target.day} 日`
    : `${target.year} 年 ${target.month} 月 ${target.day} 日`;
}

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

function shanghaiDateParts(date: Date) {
  const shifted = new Date(date.getTime() + SHANGHAI_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

export function buildReviewRequestId(
  scheduleId: number,
  occurrenceSeq: number,
  questionId: number,
): string {
  return `web-review-${scheduleId}-${occurrenceSeq}-${questionId}`;
}

export function buildReviewSessionRequestId(
  groupId: string,
  batchNo: number,
): string {
  return `web-review-session-${groupId}-${batchNo}`;
}

export type ReviewGradePayload = {
  reviews: Array<{
    schedule_id: number;
    question_id: number;
    question_version_id: number;
    occurrence_seq: number;
    request_id: string;
    user_answer: string;
  }>;
  session: {
    request_id: string;
    started_at: string;
    finished_at: string;
    duration_sec: number;
  };
};

export function buildReviewGradePayload(params: {
  questions: ReviewQuestion[];
  answers: Record<number, string>;
  groupId: string;
  batchNo: number;
  startedAtMs: number;
  finishedAtMs: number;
}): ReviewGradePayload {
  const reviews = params.questions
    .map((question) => ({
      question,
      answer: String(params.answers[question.question_id] ?? "").trim(),
    }))
    .filter((item) => item.answer.length > 0)
    .map(({ question, answer }) => ({
      schedule_id: question.schedule_id,
      question_id: question.question_id,
      question_version_id: question.question_version_id,
      occurrence_seq: question.occurrence_seq,
      request_id: buildReviewRequestId(
        question.schedule_id,
        question.occurrence_seq,
        question.question_id,
      ),
      user_answer: answer,
    }));
  const durationSec = Math.max(
    0,
    Math.min(7200, Math.round((params.finishedAtMs - params.startedAtMs) / 1000)),
  );
  return {
    reviews,
    session: {
      request_id: buildReviewSessionRequestId(params.groupId, params.batchNo),
      started_at: new Date(params.startedAtMs).toISOString(),
      finished_at: new Date(params.finishedAtMs).toISOString(),
      duration_sec: durationSec,
    },
  };
}

export function reviewGradeSummary(result: ReviewGradeResponse) {
  const failed = result.results.filter((item) => !item.success);
  return {
    total: result.total,
    correct: result.correct_count,
    wrong: result.wrong_count,
    failed: failed.length,
    stale: failed.filter((item) => item.refresh_required).length,
    firstError: failed[0]?.error ?? null,
  };
}

export type EmptyReviewBatchResolution = {
  action: "show_result" | "show_overview" | "retry";
  syncOverview: boolean;
};

export function resolveEmptyReviewBatch(
  batch: Pick<ReviewNextBatchResponse, "today_due_count" | "today_remaining_count">,
): EmptyReviewBatchResolution {
  if (batch.today_remaining_count <= 0) {
    return batch.today_due_count > 0
      ? { action: "show_result", syncOverview: false }
      : { action: "show_overview", syncOverview: true };
  }
  return { action: "retry", syncOverview: true };
}

export type ReviewDraft = {
  groupId: string;
  answers: Record<number, string>;
  currentIndex: number;
  savedAtMs: number;
};

export function buildReviewDraftKey(userId: number, groupId: string): string {
  return `web_review_draft_v1:${userId}:${groupId}`;
}

export function parseReviewDraft(raw: string | null | undefined): ReviewDraft | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ReviewDraft>;
    if (
      !value ||
      typeof value.groupId !== "string" ||
      !value.groupId ||
      typeof value.answers !== "object" ||
      value.answers === null ||
      Array.isArray(value.answers)
    ) {
      return null;
    }
    const answers: Record<number, string> = {};
    for (const [key, answer] of Object.entries(value.answers)) {
      const questionId = Number(key);
      if (!Number.isInteger(questionId) || questionId <= 0) continue;
      if (typeof answer !== "string" || !answer.trim()) continue;
      answers[questionId] = answer.trim();
    }
    return {
      groupId: value.groupId,
      answers,
      currentIndex: Math.max(0, Number(value.currentIndex) || 0),
      savedAtMs: Math.max(0, Number(value.savedAtMs) || 0),
    };
  } catch {
    return null;
  }
}

export function buildVariantPracticeHref(
  variant: ReviewVariant,
  returnTo = "/mistakes/review",
): string | null {
  if (!Number.isInteger(variant.subject_id) || (variant.subject_id ?? 0) <= 0) {
    return null;
  }
  return buildPracticeHref({
    subjectId: variant.subject_id ?? undefined,
    mode: "random",
    count: 1,
    questionIds: [variant.question_id],
    autostart: true,
    returnTo,
  });
}

export function buildReviewHref(params?: {
  batchSize?: number;
  autostart?: boolean;
}): string {
  const query = new URLSearchParams();
  if (params?.batchSize) query.set("batch_size", String(params.batchSize));
  if (params?.autostart) query.set("autostart", "1");
  const text = query.toString();
  return text ? `/mistakes/review?${text}` : "/mistakes/review";
}

export type ReviewBudgetDisplay = {
  recommended: number;
  beyond: number;
  note: string | null;
};

export function reviewBudgetDisplay(
  overview: Pick<
    ReviewOverview,
    | "today_remaining_count"
    | "recommended_today_count"
    | "beyond_recommended_count"
  > | null | undefined,
): ReviewBudgetDisplay {
  const remaining = Math.max(0, Number(overview?.today_remaining_count ?? 0));
  const recommended = Math.min(
    remaining,
    Math.max(0, Number(overview?.recommended_today_count ?? 0)),
  );
  const beyond = Math.max(
    0,
    Number(overview?.beyond_recommended_count ?? remaining - recommended),
  );
  return {
    recommended,
    beyond,
    note:
      beyond > 0
        ? `今日建议先做 ${recommended} 道，其余 ${beyond} 道可以继续领取，不会硬截断。`
        : null,
  };
}
