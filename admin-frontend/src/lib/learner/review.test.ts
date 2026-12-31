import { describe, expect, it } from "vitest";
import type { ReviewQuestion } from "@/lib/api/learner-types";
import {
  buildReviewGradePayload,
  buildReviewDraftKey,
  buildReviewHref,
  buildReviewRequestId,
  buildReviewSessionRequestId,
  buildVariantPracticeHref,
  clampReviewBatchSize,
  formatReviewNextDate,
  normalizeReviewBatchSize,
  parseReviewDraft,
  reviewBudgetDisplay,
  resolveEmptyReviewBatch,
  reviewExamPhaseLabel,
  reviewGradeSummary,
  reviewStageLabel,
} from "./review";

function question(overrides: Partial<ReviewQuestion> = {}): ReviewQuestion {
  return {
    schedule_id: 7,
    question_id: 101,
    question_version_id: 501,
    occurrence_seq: 2,
    subject_id: 3,
    subject_code: "exam408",
    subject_name: "计算机 408",
    question_type: "single_choice",
    stem: "题干",
    options: { A: "甲", B: "乙" },
    content: { text: "题干" },
    knowledge_points: ["线性表"],
    image_url: [],
    interval: 2,
    repetitions: 2,
    ease_factor: 2.5,
    algorithm_version: "retention_v2",
    review_stage: "early_4_day",
    priority_reason: "逾期优先",
    ...overrides,
  };
}

describe("Web review helpers", () => {
  it("uses deterministic request ids for retry and idempotency", () => {
    expect(buildReviewRequestId(7, 2, 101)).toBe("web-review-7-2-101");
    expect(buildReviewSessionRequestId("review_20261231_1_batch_1", 1)).toBe(
      "web-review-session-review_20261231_1_batch_1-1",
    );
  });

  it("submits only answered tasks while preserving immutable task identity", () => {
    const payload = buildReviewGradePayload({
      questions: [question(), question({ question_id: 102, schedule_id: 8 })],
      answers: { 101: "A" },
      groupId: "review_20261231_1_batch_1",
      batchNo: 1,
      startedAtMs: 1000,
      finishedAtMs: 61_000,
    });
    expect(payload.reviews).toEqual([
      {
        schedule_id: 7,
        question_id: 101,
        question_version_id: 501,
        occurrence_seq: 2,
        request_id: "web-review-7-2-101",
        user_answer: "A",
      },
    ]);
    expect(payload.session.duration_sec).toBe(60);
  });

  it("summarizes partial failures and stale-task refresh requirements", () => {
    expect(
      reviewGradeSummary({
        total: 2,
        correct_count: 1,
        wrong_count: 0,
        results: [
          {
            schedule_id: 1,
            question_id: 1,
            question_version_id: 1,
            occurrence_seq: 0,
            request_id: "req-1",
            success: true,
            error: null,
            error_code: null,
            retryable: false,
            refresh_required: false,
            is_correct: true,
            correct_answer: "A",
            rating: 4,
            algorithm_version: "retention_v2",
            analysis: null,
            interval_after: 2,
            ease_factor_after: 2.5,
            next_review_at: null,
            mastery_percent: 45,
            mastered: false,
            wrong_question_id: null,
          },
          {
            schedule_id: 2,
            question_id: 2,
            question_version_id: 2,
            occurrence_seq: 0,
            request_id: "req-2",
            success: false,
            error: "版本已更新",
            error_code: "REVIEW_VERSION_STALE",
            retryable: false,
            refresh_required: true,
            is_correct: false,
            correct_answer: "",
            rating: 1,
            algorithm_version: "retention_v2",
            analysis: null,
            interval_after: 0,
            ease_factor_after: 0,
            next_review_at: null,
            mastery_percent: 20,
            mastered: false,
            wrong_question_id: null,
          },
        ],
      }),
    ).toMatchObject({ total: 2, correct: 1, failed: 1, stale: 1 });
  });

  it("labels strategy stages and builds safe variant navigation", () => {
    expect(reviewStageLabel("maintenance")).toBe("低频维护");
    expect(reviewExamPhaseLabel("sprint")).toBe("考前冲刺");
    expect(
      buildVariantPracticeHref({
        question_id: 44,
        question_version_id: 440,
        subject_id: 3,
        question_type: "single_choice",
        stem: "变式",
        knowledge_points: ["线性表"],
      }),
    ).toContain("question_ids=44");
    expect(
      buildVariantPracticeHref({
        question_id: 44,
        question_version_id: 440,
        subject_id: null,
        question_type: "single_choice",
        stem: "变式",
        knowledge_points: [],
      }),
    ).toBeNull();
  });

  it("restores only well-formed review drafts", () => {
    expect(buildReviewDraftKey(7, "review_20261231_7_batch_1")).toBe(
      "web_review_draft_v1:7:review_20261231_7_batch_1",
    );
    expect(
      parseReviewDraft(
        JSON.stringify({
          groupId: "review_20261231_7_batch_1",
          answers: { 101: " A ", bad: "B", 0: "C", 102: "" },
          currentIndex: 2,
          savedAtMs: 123,
        }),
      ),
    ).toEqual({
      groupId: "review_20261231_7_batch_1",
      answers: { 101: "A" },
      currentIndex: 2,
      savedAtMs: 123,
    });
    expect(parseReviewDraft("{")).toBeNull();
    expect(parseReviewDraft(JSON.stringify({ groupId: "", answers: {} }))).toBeNull();
  });

  it("formats the next review date without inventing a missing date", () => {
    expect(formatReviewNextDate(null)).toBe("—");
    expect(formatReviewNextDate("not-a-date")).toBe("—");
    expect(
      formatReviewNextDate("2026-12-31T12:00:00", new Date("2026-12-01T12:00:00")),
    ).toBe("12 月 31 日");
    expect(
      formatReviewNextDate(
        "2026-12-31T16:00:00Z",
        new Date("2026-12-31T12:00:00Z"),
      ),
    ).toBe("2027 年 1 月 1 日");
    expect(
      formatReviewNextDate(
        "2026-12-31T16:00:00Z",
        new Date("2027-01-01T00:00:00Z"),
      ),
    ).toBe("1 月 1 日");
  });

  it("keeps the web entry on the review route rather than ordinary practice", () => {
    expect(buildReviewHref({ batchSize: 20, autostart: true })).toBe(
      "/mistakes/review?batch_size=20&autostart=1",
    );
    expect(clampReviewBatchSize(50)).toBe(40);
    expect(clampReviewBatchSize(0)).toBe(1);
    expect(normalizeReviewBatchSize(40)).toBe(40);
    expect(normalizeReviewBatchSize(50)).toBe(10);
  });

  it("resolves empty batches without keeping stale overview counts", () => {
    expect(
      resolveEmptyReviewBatch({ today_due_count: 3, today_remaining_count: 0 }),
    ).toEqual({ action: "show_result", syncOverview: false });
    expect(
      resolveEmptyReviewBatch({ today_due_count: 0, today_remaining_count: 0 }),
    ).toEqual({ action: "show_overview", syncOverview: true });
    expect(
      resolveEmptyReviewBatch({ today_due_count: 2, today_remaining_count: 1 }),
    ).toEqual({ action: "retry", syncOverview: true });
  });

  it("shows zero recommendation and overflow after today's budget is used up", () => {
    expect(
      reviewBudgetDisplay({
        today_remaining_count: 5,
        recommended_today_count: 0,
        beyond_recommended_count: 5,
      }),
    ).toEqual({
      recommended: 0,
      beyond: 5,
      note: "今日建议先做 0 道，其余 5 道可以继续领取，不会硬截断。",
    });
    expect(
      reviewBudgetDisplay({
        today_remaining_count: 40,
        recommended_today_count: 35,
        beyond_recommended_count: 5,
      }),
    ).toEqual({
      recommended: 35,
      beyond: 5,
      note: "今日建议先做 35 道，其余 5 道可以继续领取，不会硬截断。",
    });
    expect(
      reviewBudgetDisplay({
        today_remaining_count: 0,
        recommended_today_count: 0,
        beyond_recommended_count: 0,
      }),
    ).toEqual({ recommended: 0, beyond: 0, note: null });
  });
});
