import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { KnowledgePracticePoint } from "@/lib/learner/knowledge-practice";
import { buildKnowledgeTree } from "@/lib/knowledge-outline";
import { KnowledgeDirectory } from "./knowledge-directory";
import { KnowledgePracticeList } from "./knowledge-practice-list";
import { KnowledgeOverview } from "./knowledge-overview";
import { KnowledgeSearch } from "./knowledge-search";
import { KnowledgeSortButton } from "./knowledge-sort-button";

const stylesheet = readFileSync(new URL("./knowledge-practice.module.css", import.meta.url), "utf8");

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

describe("knowledge practice directory and controls", () => {
  const parent: KnowledgePracticePoint = {
    ...point,
    knowledge_point_id: 1,
    name: "线性表",
    has_children: true,
    question_count: 12,
    outline_order: 0,
  };
  const child: KnowledgePracticePoint = {
    ...point,
    knowledge_point_id: 2,
    name: "单链表",
    parent_knowledge_point_id: 1,
    has_children: false,
    question_count: 5,
    outline_order: 1,
  };

  it("renders directory rows as controlled buttons and collapses child branches by default", () => {
    const html = renderToStaticMarkup(createElement(KnowledgeDirectory, {
      tree: buildKnowledgeTree([parent, child]),
      selectedId: null,
      subjectName: "数据结构",
      onSelect: vi.fn(),
    }));

    expect(html).not.toContain("<details");
    expect(html).toContain("知识点目录");
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-label="展开线性表"');
    expect(html).toContain('data-expanded="false"');
    expect(html).toContain("inert");
    expect(html).not.toContain("目录关联题量含子知识点");
    expect(html).not.toContain("实际发题数以练习服务返回为准");
  });

  it("turns the scope question mark into a keyboard-accessible help button", () => {
    const html = renderToStaticMarkup(createElement(KnowledgeOverview, {
      counts: { question_count: 45, answered_count: 12, correct_count: 9, wrong_count: 3 },
      name: "数据结构",
      pointCount: 3,
      count: 10,
      onCount: vi.fn(),
      href: null,
    }));

    expect(html).toContain('aria-label="查看当前范围统计口径"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="knowledge-scope-help"');
    expect(html).not.toContain("题量是考纲目录关联统计");
    expect(html).not.toContain("按当前知识点范围随机抽题");
  });

  it("renders immediate search with a keyboard-accessible clear button", () => {
    const html = renderToStaticMarkup(createElement(KnowledgeSearch, {
      value: "树",
      onCommit: vi.fn(),
    }));

    expect(html).toContain('role="search"');
    expect(html).toContain('type="search"');
    expect(html).toContain('aria-label="清空搜索"');
    expect(html).not.toContain(">搜索</button>");
  });

  it("labels the sort toggle and exposes its current sort mode", () => {
    const outline = renderToStaticMarkup(createElement(KnowledgeSortButton, {
      sort: "outline",
      onSort: vi.fn(),
    }));
    const questions = renderToStaticMarkup(createElement(KnowledgeSortButton, {
      sort: "questions",
      onSort: vi.fn(),
    }));

    expect(outline).toContain('data-sort="outline"');
    expect(outline).toContain("按目录排序");
    expect(outline).toContain('aria-label="按目录排序，点击切换到题量由多到少"');
    expect(questions).toContain('data-sort="questions"');
    expect(questions).toContain("题量由多到少");
    expect(questions).toContain('aria-label="题量由多到少，点击切换到按目录排序"');
  });

  it("keeps keyed list rows available for FLIP ordering", () => {
    const html = renderToStaticMarkup(createElement(KnowledgePracticeList, {
      points: [parent, child],
      count: 10,
      returnTo: "/practice/knowledge",
      filtered: false,
      onReset: vi.fn(),
      resetKey: "4:all:false",
    }));

    expect(html).toContain('data-knowledge-point-id="1"');
    expect(html).toContain('data-knowledge-point-id="2"');
    expect(html).toContain("listViewport");
  });

  it("defines stable directory, sort, and reduced-motion motion contracts", () => {
    expect(stylesheet).toMatch(/@starting-style\s*\{[\s\S]*\.practiceRow/);
    expect(stylesheet).toMatch(/\.directoryPanel, \.branchPanel \{[^}]*grid-template-rows: 0fr/);
    expect(stylesheet).toMatch(/\.sortArrow \{[^}]*transition: transform 380ms cubic-bezier\(\.34, 1\.56, \.64, 1\)/);
    expect(stylesheet).toContain('@media (prefers-reduced-motion: reduce)');
    expect(stylesheet).toContain('.listViewport[data-animating="true"]');
  });
});
