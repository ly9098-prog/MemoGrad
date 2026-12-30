import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { PracticeRecordItem } from "@/lib/api/learner-types";
import { PracticeHistory } from "./dashboard-panels";

function findClosingTagEnd(html: string, tagName: string, from: number): number {
  const closingPrefix = `</${tagName}`;
  let cursor = from;
  while (cursor < html.length) {
    const start = html.indexOf(closingPrefix, cursor);
    if (start === -1) return -1;
    const end = html.indexOf(">", start + closingPrefix.length);
    if (end === -1) return -1;
    if (html.slice(start + closingPrefix.length, end).trim() === "") return end + 1;
    cursor = start + closingPrefix.length;
  }
  return -1;
}

function stripElementBlocks(html: string, tagName: string): string {
  const openingToken = `<${tagName}`;
  let output = "";
  let cursor = 0;
  while (cursor < html.length) {
    const start = html.indexOf(openingToken, cursor);
    if (start === -1) return output + html.slice(cursor);
    const end = findClosingTagEnd(html, tagName, start + openingToken.length);
    if (end === -1) return output + html.slice(cursor);
    output += html.slice(cursor, start);
    cursor = end;
  }
  return output;
}

function stripHtmlTags(html: string): string {
  let output = "";
  let cursor = 0;
  while (cursor < html.length) {
    const start = html.indexOf("<", cursor);
    if (start === -1) return output + html.slice(cursor);
    const end = html.indexOf(">", start + 1);
    if (end === -1) return output + html.slice(cursor);
    output += html.slice(cursor, start);
    cursor = end + 1;
  }
  return output;
}

function visibleText(html: string) {
  return stripHtmlTags(stripElementBlocks(stripElementBlocks(html, "template"), "style"))
    .replaceAll("&amp;", "&")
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

it("normalizes visible text while handling malformed markup boundaries", () => {
  expect(visibleText(
    "<div> 可见 &amp; <template data-kind=\"hidden\"><span>模板</span></template>" +
    "<style> .hidden { display: none } </style>内容</div><p>正文 <span>段落</span></p>",
  )).toBe("可见 & 内容正文 段落");
  expect(visibleText("<div>保留</div><template>未闭合 <span>模板</span>")).toBe("保留未闭合 模板");
  expect(visibleText("<div>保留</div><style>未闭合")).toBe("保留未闭合");
  expect(visibleText("<div>保留</div><span class=\"tail\"")).toBe("保留<span class=\"tail\"");
});
