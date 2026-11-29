import { describe, expect, it } from "vitest";
import {
  defaultLearningDateRange,
  formatDuration,
  formatPercent,
  learningClientLabel,
  learningDatePresets,
  learningDateRangeLabel,
  learningErrorTypeLabel,
  learningPracticeGroupRecordsQuery,
  learningPracticeGroupsQuery,
  learningPracticeModeLabel,
  learningPracticeQuery,
  learningProjectionStateLabel,
  learningQuestionVersionLabel,
  learningRangeQuery,
  learningWrongQuery,
  positiveLearningId,
} from "./learning-analytics";

describe("learning analytics formatting", () => {
  it("uses an inclusive 30-day China calendar window", () => {
    const now = Date.parse("2026-11-28T04:00:00Z");
    const range = defaultLearningDateRange(now);
    expect(range).toEqual({ from: "2026-10-30", to: "2026-11-28" });
    expect(learningRangeQuery(range)).toEqual({
      from: "2026-10-29T16:00:00.000Z",
      to: "2026-11-28T16:00:00.000Z",
    });
    expect(learningDateRangeLabel(range)).toBe("2026-10-30 至 2026-11-28");
    expect(learningDateRangeLabel({ from: "", to: "" })).toBe("最近 30 天（默认）");
    expect(learningDatePresets(now)).toEqual([
      { label: "今日", from: "2026-11-28", to: "2026-11-28" },
      { label: "近七日", from: "2026-11-22", to: "2026-11-28" },
      { label: "近30日", from: "2026-10-30", to: "2026-11-28" },
    ]);
  });

  it("keeps missing percentages and valid zero durations distinct", () => {
    expect(formatPercent(Number.NaN)).toBe("—");
    expect(formatPercent(0)).toBe("0.0%");
    expect(formatDuration(0)).toBe("0 秒");
    expect(formatDuration(125)).toBe("2 分 5 秒");
  });

  it("uses readable labels for learning modes and client sources", () => {
    expect(learningPracticeModeLabel("smart")).toBe("智能练习");
    expect(learningPracticeModeLabel("legacy_mode")).toBe("其他模式");
    expect(learningPracticeModeLabel(null)).toBe("模式未记录");
    expect(learningClientLabel("web")).toBe("网页");
    expect(learningClientLabel("miniprogram")).toBe("小程序");
    expect(learningClientLabel("legacy_client")).toBe("其他来源");
    expect(learningClientLabel(null)).toBe("来源未记录");
  });

  it("keeps internal state values out of the admin interface", () => {
    expect(learningProjectionStateLabel("projected")).toBe("已同步");
    expect(learningProjectionStateLabel("pending")).toBe("处理中");
    expect(learningProjectionStateLabel("revision_only")).toBe("历史修订");
    expect(learningProjectionStateLabel("legacy_state")).toBe("状态未知");
    expect(learningErrorTypeLabel("concept_confusion")).toBe("概念混淆");
    expect(learningErrorTypeLabel("概念混淆")).toBe("概念混淆");
    expect(learningErrorTypeLabel("legacy_reason")).toBe("其他原因");
    expect(learningQuestionVersionLabel(7)).toBe("第 7 版");
    expect(learningQuestionVersionLabel(null)).toBe("版本未记录");
  });

  it("builds exact subject, mode and correctness queries for detail tabs", () => {
    const range = { from: "2026-11-01", to: "2026-11-28" };
    expect(positiveLearningId("12")).toBe(12);
    expect(positiveLearningId("0")).toBeUndefined();
    expect(positiveLearningId("1.5")).toBeUndefined();
    expect(learningPracticeQuery({
      page: 2,
      pageSize: 50,
      range,
      subjectId: "7",
      mode: "smart",
      correctness: "wrong",
    })).toMatchObject({
      page: 2,
      page_size: 50,
      subject_id: 7,
      mode: "smart",
      is_correct: false,
    });
    expect(learningWrongQuery({
      page: 1,
      pageSize: 20,
      status: "removed",
      subjectId: "9",
      range: { from: "2026-11-01", to: "2026-11-28" },
      frequency: "high",
    })).toEqual({
      page: 1,
      page_size: 20,
      wrong_status: "removed",
      subject_id: 9,
      date_from: "2026-11-01",
      date_to: "2026-11-28",
      frequency: "high",
    });
    expect(learningPracticeGroupsQuery({
      page: 1,
      pageSize: 20,
      range,
      subjectId: "7",
      mode: "random",
      correctness: "correct",
    })).toMatchObject({
      page: 1,
      page_size: 20,
      subject_id: 7,
      mode: "random",
      is_correct: true,
    });
    expect(learningPracticeGroupRecordsQuery("session:12")).toEqual({
      page: 1,
      page_size: 100,
      group_key: "session:12",
    });
  });
});
