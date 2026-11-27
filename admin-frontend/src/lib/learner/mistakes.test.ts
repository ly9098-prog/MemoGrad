import { describe, expect, it } from "vitest";
import type { WrongQuestionItem } from "@/lib/api/learner-types";
import {
  buildRedoHrefForItems,
  buildWrongQuestionQuery,
  countActiveFilters,
  errorTypeLabel,
  formatMasteryPercent,
  formatReviewDue,
  masteryPercentValue,
  masteryStatus,
  masteryStatusLabel,
  masteryTone,
  wrongQuestionExcerpt,
} from "./mistakes";

function wrong(overrides: Partial<WrongQuestionItem> = {}): WrongQuestionItem {
  return {
    id: 1,
    question_id: 100,
    wrong_answer: "B",
    error_type: "concept_mistake",
    review_count: 2,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-02T00:00:00Z",
    subject_id: 2,
    subject_code: "ds",
    subject_name: "数据结构",
    question_type: "single_choice",
    content: { stem: "下列说法正确的是？" },
    options: { A: "a", B: "b" },
    answer: "A",
    analysis: "解析",
    knowledge_points: [],
    image_url: [],
    ai_analysis: null,
    ai_analysis_status: null,
    ai_analysis_generated_at: null,
    wrong_count: 3,
    review_record_count: 2,
    mastery_percent: 0.4,
    is_mastered: false,
    next_review_at: null,
    last_reviewed_at: null,
    last_wrong_at: null,
    error_diagnosis: null,
    ...overrides,
  };
}

describe("learner mistakes helpers", () => {
  it("maps mastery ratios to percent states", () => {
    expect(masteryPercentValue(0.2)).toBe(20);
    expect(masteryPercentValue(70)).toBe(70);
    expect(masteryPercentValue(Number.NaN)).toBe(0);
    expect(masteryStatus({ is_mastered: true, mastery_percent: 0.1 })).toBe(
      "mastered",
    );
    expect(masteryStatus({ is_mastered: false, mastery_percent: 0.7 })).toBe(
      "reviewing",
    );
    expect(masteryStatus({ is_mastered: false, mastery_percent: 0.2 })).toBe(
      "unmastered",
    );
    expect(masteryStatusLabel("reviewing")).toBe("待巩固");
    expect(masteryTone("mastered")).toBe("success");
    expect(formatMasteryPercent(0.666)).toBe("67%");
  });

  it("formats due dates", () => {
    const now = new Date("2026-11-27T00:00:00Z").getTime();
    expect(formatReviewDue(null, now)).toBe("未排期");
    expect(formatReviewDue("2026-11-26T00:00:00Z", now)).toBe("今日到期");
    expect(formatReviewDue("2026-11-28T00:00:00Z", now)).toBe("明天");
    expect(formatReviewDue("2026-12-04T00:00:00Z", now)).toBe("7 天后");
  });

  it("builds filter queries and counts active filters", () => {
    expect(
      buildWrongQuestionQuery(
        {
          subject_id: 2,
          error_type: "careless",
          topic: "树",
          date_from: "2026-11-01",
          date_to: "",
        },
        3,
        20,
      ),
    ).toEqual({
      subject_id: 2,
      error_type: "careless",
      topic: "树",
      date_from: "2026-11-01",
      date_to: "",
      page: 3,
      page_size: 20,
    });
    expect(
      countActiveFilters({
        subject_id: 2,
        error_type: "",
        topic: "树",
      }),
    ).toBe(2);
  });

  it("builds same-subject redo links and refuses cross-subject redo", () => {
    const items = [
      wrong({ id: 1, question_id: 101, subject_id: 2 }),
      wrong({ id: 2, question_id: 102, subject_id: 2 }),
      wrong({ id: 3, question_id: 103, subject_id: 3 }),
    ];
    const sameSubject = buildRedoHrefForItems(items.slice(0, 2));
    expect(sameSubject).toEqual({
      href: "/practice?subject_id=2&mode=random&count=2&question_ids=101%2C102&autostart=1&return_to=%2Fmistakes",
    });

    expect(buildRedoHrefForItems([items[2]])).toEqual({
      href: "/practice?subject_id=3&mode=random&count=1&question_ids=103&autostart=1&return_to=%2Fmistakes",
    });
    expect(buildRedoHrefForItems(items)).toEqual({
      error: "跨科目错题需要按科目分批重练",
    });
  });

  it("extracts a readable excerpt", () => {
    expect(wrongQuestionExcerpt({ stem: "  下列   说法 " })).toBe("下列 说法");
    expect(wrongQuestionExcerpt(null)).toBe("题目内容暂不可用");
    expect(errorTypeLabel("careless")).toBe("粗心");
    expect(errorTypeLabel("unknown")).toBe("未分类");
  });
});