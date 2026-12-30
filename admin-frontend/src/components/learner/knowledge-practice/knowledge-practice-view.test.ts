import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { KnowledgePracticePoint } from "@/lib/learner/knowledge-practice";
import { KnowledgePracticeList } from "./knowledge-practice-list";
import { KnowledgeOverview } from "./knowledge-overview";

const point: KnowledgePracticePoint = {
  knowledge_point_id: 8, name: "单点练习", subject_id: 4, subject_name: "数据结构",
  parent_knowledge_point_id: null, has_children: false, question_count: null,
  answered_count: null, correct_count: null, wrong_count: null, recent_wrong_count: null,
};

describe("knowledge practice unavailable values", () => {
  it("distinguishes unknown question counts from a confirmed empty question set", () => {
    const unknown = renderToStaticMarkup(createElement(KnowledgePracticeList, {
      points: [point], count: 10, returnTo: "/practice/knowledge", filtered: false, onReset: vi.fn(),
    }));
    const empty = renderToStaticMarkup(createElement(KnowledgePracticeList, {
      points: [{ ...point, question_count: 0 }], count: 10, returnTo: "/practice/knowledge", filtered: false, onReset: vi.fn(),
    }));
    expect(unknown).toContain("题量暂不可用");
    expect(unknown).not.toContain("暂未收录题目");
    expect(empty).toContain("暂未收录题目");
  });

  it("keeps the primary practice action disabled when the count is unknown", () => {
    const html = renderToStaticMarkup(createElement(KnowledgeOverview, {
      counts: { question_count: null, answered_count: null, correct_count: null, wrong_count: null },
      name: "数据结构", pointCount: 1, count: 10, onCount: vi.fn(), href: "/practice?autostart=1",
    }));
    expect(html).toContain("练习范围暂不可用");
    expect(html).not.toContain("href=\"/practice?autostart=1\"");
    expect(html).toContain(">—</strong>");
  });

  it("requires a concrete knowledge point instead of launching the broader subject pool", () => {
    const html = renderToStaticMarkup(createElement(KnowledgeOverview, {
      counts: { question_count: 45, answered_count: 12, correct_count: 9, wrong_count: 3 },
      name: "全部知识点", pointCount: 3, count: 10, onCount: vi.fn(), href: null,
    }));
    expect(html).toContain("请选择具体知识点");
    expect(html).not.toContain("href=");
    expect(html).toContain("道目录关联题");
  });

  it("labels a subject without knowledge points as empty instead of asking for a selection", () => {
    const html = renderToStaticMarkup(createElement(KnowledgeOverview, {
      counts: { question_count: 0, answered_count: 0, correct_count: 0, wrong_count: 0 },
      name: "操作系统", pointCount: 0, count: 10, onCount: vi.fn(), href: null,
    }));
    expect(html).toContain("暂无知识点");
    expect(html).not.toContain("请选择具体知识点");
  });
});
