import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LearnerSubjectNode } from "@/lib/api/learner-types";

const harness = vi.hoisted(() => ({
  capabilities: null as
    | {
        export_enabled: boolean;
        pdf_enabled: boolean;
        docx_enabled: boolean;
        max_question_count: number;
        retention_days: number;
      }
    | null,
  capabilitiesLoading: false,
  capabilitiesError: null as string | null,
  previewCount: null as number | null,
  previewLoading: false,
  previewError: null as string | null,
  task: null as Record<string, unknown> | null,
  state: "idle",
  error: null as string | null,
  isBusy: false,
  loadCapabilities: vi.fn(),
  refreshPreview: vi.fn(),
  startExport: vi.fn(),
  redownload: vi.fn(),
  reset: vi.fn(),
}));

vi.mock("./use-mistakes-export", () => ({
  useMistakesExport: () => ({
    capabilities: harness.capabilities,
    capabilitiesError: harness.capabilitiesError,
    capabilitiesLoading: harness.capabilitiesLoading,
    previewCount: harness.previewCount,
    previewLoading: harness.previewLoading,
    previewError: harness.previewError,
    task: harness.task,
    state: harness.state,
    error: harness.error,
    loadCapabilities: harness.loadCapabilities,
    refreshPreview: harness.refreshPreview,
    startExport: harness.startExport,
    redownload: harness.redownload,
    reset: harness.reset,
    isBusy: harness.isBusy,
  }),
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: unknown }) =>
    createElement("div", { "data-testid": "dialog" }, children as never),
  DialogContent: ({ children }: { children: unknown }) =>
    createElement("div", null, children as never),
  DialogTitle: ({ children }: { children: unknown }) =>
    createElement("h2", null, children as never),
  DialogDescription: ({ children }: { children: unknown }) =>
    createElement("p", null, children as never),
}));

import { MistakesExportDialog } from "./mistakes-export-dialog";

const subject: LearnerSubjectNode = {
  subject_id: 2,
  subject_code: "math",
  subject_name: "数学",
  display_name: "数学",
  product_code: "postgraduate",
  parent_id: null,
  level: 0,
  sort_order: 1,
  children: [],
};

function render(
  overrides: Partial<Parameters<typeof MistakesExportDialog>[0]> = {},
) {
  return renderToStaticMarkup(
    createElement(MistakesExportDialog, {
      open: true,
      onOpenChange: vi.fn(),
      filters: {},
      subjects: [subject],
      selectedIds: [],
      ...overrides,
    }),
  );
}

function resetHarness() {
  harness.capabilities = null;
  harness.capabilitiesLoading = false;
  harness.capabilitiesError = null;
  harness.previewCount = null;
  harness.previewLoading = false;
  harness.previewError = null;
  harness.task = null;
  harness.state = "idle";
  harness.error = null;
  harness.isBusy = false;
  harness.loadCapabilities.mockClear();
  harness.refreshPreview.mockClear();
  harness.startExport.mockClear();
  harness.redownload.mockClear();
  harness.reset.mockClear();
}

describe("MistakesExportDialog", () => {
  it("disables export while capabilities are not ready", () => {
    resetHarness();
    const markup = render();
    expect(markup).toContain("导出错题");
    expect(markup).toContain("单次上限 100 题");
    const exportButton = markup.match(
      /<button[^>]*data-slot="button"[^>]*>[\s\S]*?导出<\/button>/,
    )?.[0];
    expect(exportButton).toContain('disabled=""');
    expect(markup).toContain("题数待确认");
  });

  it("renders the preview count and enables export when ready", () => {
    resetHarness();
    harness.capabilities = {
      export_enabled: true,
      pdf_enabled: true,
      docx_enabled: false,
      max_question_count: 100,
      retention_days: 7,
    };
    harness.previewCount = 12;
    const markup = render();
    expect(markup).toContain("12 道题");
    expect(markup).toContain("单次上限 100 题");
    expect(markup).toContain("保留 7 天");
    const exportButton = markup.match(
      /<button[^>]*data-slot="button"[^>]*>[\s\S]*?导出<\/button>/,
    )?.[0];
    expect(exportButton).toBeDefined();
    expect(exportButton).not.toContain('disabled=""');
  });

  it("disables the selected range and Word format when unavailable", () => {
    resetHarness();
    harness.capabilities = {
      export_enabled: true,
      pdf_enabled: true,
      docx_enabled: false,
      max_question_count: 100,
      retention_days: 7,
    };
    harness.previewCount = 3;
    const markup = render();
    expect(markup).toMatch(
      /<button[^>]*disabled=""[^>]*>[\s\S]*?已选 0 题/,
    );
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Word/);
    expect(markup).toContain("当前暂未开放");
  });

  it("shows completion status and a redownload action", () => {
    resetHarness();
    harness.capabilities = {
      export_enabled: true,
      pdf_enabled: true,
      docx_enabled: true,
      max_question_count: 100,
      retention_days: 7,
    };
    harness.previewCount = 3;
    harness.state = "completed";
    harness.task = {
      id: 9,
      status: "completed",
      file_format: "pdf",
      file_name: "错题本.pdf",
      title: "错题本",
      range_type: "filtered",
      total_count: 3,
    };
    const markup = render();
    expect(markup).toContain("已生成");
    expect(markup).toContain("导出完成，文件已开始下载。");
    expect(markup).toContain("重新下载");
    expect(markup).toMatch(/role="status"/);
  });

  it("defaults to selected questions and exposes mini-program layout controls", () => {
    resetHarness();
    const markup = render({ selectedIds: [1, 2], filters: { keyword: "树" } });
    const buttons = markup.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
    expect(buttons.find((button) => button.includes("已选 2 题"))).toContain('aria-pressed="true"');
    expect(buttons.find((button) => button.includes("当前筛选结果"))).toContain('aria-pressed="false"');
    for (const label of ["全部错题", "真题试卷", "逐题复盘", "空白练习", "排序方式", "分组方式", "答案", "解析", "答题空间"]) {
      expect(markup).toContain(label);
    }
  });

  it("blocks export while a new preview is loading or has failed", () => {
    resetHarness();
    harness.capabilities = {
      export_enabled: true, pdf_enabled: true, docx_enabled: true,
      max_question_count: 100, retention_days: 7,
    };
    harness.previewCount = 12;
    for (const state of ["loading", "error"]) {
      harness.previewLoading = state === "loading";
      harness.previewError = state === "error" ? "预估失败" : null;
      const buttons = render().match(/<button\b[\s\S]*?<\/button>/g) ?? [];
      expect(buttons.at(-1)).toContain('disabled=""');
    }
  });
});
