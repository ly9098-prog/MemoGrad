import { describe, expect, it } from "vitest";
import type { WrongQuestionItem } from "@/lib/api/learner-types";
import {
  buildWrongQuestionListPlaceholder,
  buildRedoHrefForItems,
  buildWrongQuestionQuery,
  countActiveFilters,
  errorTypeLabel,
  formatMasteryPercent,
  formatReviewDue,
  groupWrongItemsBySubject,
  groupWrongItemsForReview,
  masteryPercentValue,
  masteryStatus,
  masteryStatusLabel,
  masteryTone,
  WRONG_QUESTION_ERROR_TYPES,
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
    expect(formatReviewDue("2026-11-27T12:00:00Z", now)).toBe("今日到期");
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
    expect(
      buildWrongQuestionQuery({}, 1, 100, { dueOnly: true }),
    ).toMatchObject({ due_only: 1, page: 1, page_size: 100 });
  });

  it("trims search keywords and combines them with the current filters", () => {
    expect(
      buildWrongQuestionQuery(
        { keyword: "  二叉树  ", subject_id: 2, error_type: "careless" },
        1,
        50,
      ),
    ).toMatchObject({
      keyword: "二叉树",
      subject_id: 2,
      error_type: "careless",
      page: 1,
      page_size: 50,
    });
    expect(countActiveFilters({ keyword: "二叉树", subject_id: 2 })).toBe(2);
    expect(buildWrongQuestionQuery({ keyword: "   " }, 1, 50).keyword).toBeUndefined();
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
    expect(buildRedoHrefForItems(items, { subjectId: 1 })).toEqual({
      href: "/practice?subject_id=1&mode=random&count=3&question_ids=101%2C102%2C103&autostart=1&return_to=%2Fmistakes",
    });
    expect(buildRedoHrefForItems([items[0]], { subjectId: 0 })).toEqual({
      error: "所选错题缺少科目信息，无法重练",
    });
  });

  it("groups the all-mistakes list by exact subject", () => {
    const groups = groupWrongItemsBySubject([
      wrong({ id: 1, subject_id: 2, subject_name: "数据结构" }),
      wrong({ id: 2, subject_id: 3, subject_name: "操作系统" }),
      wrong({ id: 3, subject_id: 2, subject_name: "数据结构" }),
      wrong({ id: 4, subject_id: null, subject_name: null }),
    ]);
    expect(groups.map((group) => [group.subjectId, group.items.length])).toEqual([
      [2, 2],
      [3, 1],
      [0, 1],
    ]);
    expect(groups[0]?.subjectName).toBe("数据结构");
    expect(groups[2]?.subjectName).toBe("未知科目");
  });

  it("groups due review items by top-level subject", () => {
    const tree = [
      {
        subject_id: 1,
        subject_code: "cs",
        subject_name: "计算机",
        display_name: "计算机",
        product_code: "postgraduate",
        parent_id: null,
        level: 0,
        sort_order: 1,
        children: [
          {
            subject_id: 11,
            subject_code: "ds",
            subject_name: "数据结构",
            display_name: "数据结构",
            product_code: "postgraduate",
            parent_id: 1,
            level: 1,
            sort_order: 1,
            children: [],
          },
          {
            subject_id: 12,
            subject_code: "os",
            subject_name: "操作系统",
            display_name: "操作系统",
            product_code: "postgraduate",
            parent_id: 1,
            level: 1,
            sort_order: 2,
            children: [],
          },
        ],
      },
      {
        subject_id: 2,
        subject_code: "math",
        subject_name: "数学",
        display_name: "数学",
        product_code: "postgraduate",
        parent_id: null,
        level: 0,
        sort_order: 2,
        children: [],
      },
    ];
    const groups = groupWrongItemsForReview(
      [
        wrong({ id: 1, subject_id: 11, subject_name: "数据结构" }),
        wrong({ id: 2, subject_id: 12, subject_name: "操作系统" }),
        wrong({ id: 3, subject_id: 2, subject_name: "数学" }),
      ],
      tree,
    );
    expect(groups.map((group) => [group.subjectId, group.items.length])).toEqual([
      [1, 2],
      [2, 1],
    ]);
    expect(groups[0]?.subjectName).toBe("计算机");
  });

  it("reuses task-flow previews as the all-list first paint", () => {
    const flow = {
      summary: {
        total_count: 6,
        mastered_count: 1,
        high_frequency_count: 2,
        today_due_count: 3,
      },
      groups: [
        {
          key: "today_due",
          title: "今日应复习",
          total: 3,
          items: [wrong({ id: 1 }), wrong({ id: 2 })],
        },
        {
          key: "high_frequency",
          title: "高频错题",
          total: 2,
          items: [wrong({ id: 2 }), wrong({ id: 3 })],
        },
      ],
    };
    const placeholder = buildWrongQuestionListPlaceholder(flow, 1, 20);
    expect(placeholder?.items.map((item) => item.id)).toEqual([1, 2, 3]);
    expect(placeholder?.total).toBe(6);
    expect(placeholder?.total_pages).toBe(1);
    expect(buildWrongQuestionListPlaceholder(null, 1, 20)).toBeUndefined();
    expect(
      buildWrongQuestionListPlaceholder(
        { ...flow, groups: [{ ...flow.groups[0], items: [] }] },
        1,
        20,
      ),
    ).toBeUndefined();
  });

  it("extracts a readable excerpt", () => {
    expect(wrongQuestionExcerpt({ stem: "  下列   说法 " })).toBe("下列 说法");
    expect(wrongQuestionExcerpt(null)).toBe("题目内容暂不可用");
    expect(errorTypeLabel("careless")).toBe("粗心");
    expect(errorTypeLabel("unknown")).toBe("未分类");
    expect(errorTypeLabel("knowledge_gap")).toBe("知识点不会");
    expect(errorTypeLabel("misread")).toBe("审题错误");
    expect(errorTypeLabel("calculation_error")).toBe("计算错误");
    expect(errorTypeLabel("unexpected_code")).toBe("未分类");
  });

  it("exposes the canonical backend error taxonomy in the filter", () => {
    expect(WRONG_QUESTION_ERROR_TYPES.map((item) => item.value)).toEqual([
      "knowledge_gap",
      "concept_confusion",
      "memory_error",
      "calculation_error",
      "misread",
      "reasoning_error",
      "time_pressure",
      "careless",
      "unknown",
    ]);
  });
});
