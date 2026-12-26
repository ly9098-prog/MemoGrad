import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { PracticeRecordItem } from "@/lib/api/learner-types";
import { PracticeHistory } from "./dashboard-panels";

function visibleText(html: string) {
  return html
    .replace(/<template[\s\S]*?<\/template\s*>/g, "")
    .replace(/<style[\s\S]*?<\/style\s*>/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

it("summarizes answer attempts and deduplicates questions for retry without inventing missing durations", () => {
  const record: PracticeRecordItem = {
    id: 1, question_id: 7, subject_id: 2, subject_code: "operating_system",
    subject_name: "操作系统", question_type: "single_choice", user_answer: "A",
    is_correct: false, used_time: null, answered_at: "2026-12-19T13:56:00Z",
  };
  const records = [
    record,
    { ...record, id: 2, used_time: 30 },
    { ...record, id: 3, question_id: 8, is_correct: true, used_time: 60 },
  ];
  const html = renderToStaticMarkup(createElement(PracticeHistory, {
    records, recordsLoading: false, mistakes: [], mistakesLoading: false,
  }));
  const text = visibleText(html);
  expect(text).toContain("练习回顾");
  expect(text).toContain("最近 3 次答题");
  expect(text).toContain("33.3%");
  expect(text).toContain("重练 1 道错题");
  expect(html).toContain("question_ids=7");
  expect(html).toContain("count=1");
  expect(text).toContain("已记录用时 1 分钟");
  expect(text).toContain("（2 次有记录）");
});

it("shows missing timing as unavailable when all answers have no duration", () => {
  const html = renderToStaticMarkup(createElement(PracticeHistory, {
    records: [{
      id: 1, question_id: 7, subject_id: 2, subject_code: "operating_system",
      subject_name: "操作系统", question_type: "single_choice", user_answer: "A",
      is_correct: true, used_time: null, answered_at: "2026-12-19T13:56:00Z",
    }],
    recordsLoading: false, mistakes: [], mistakesLoading: false,
  }));
  const text = visibleText(html);
  expect(text).toContain("暂无用时记录");
  expect(text).toContain("100%");
  expect(text).not.toContain("已记录用时");
});
