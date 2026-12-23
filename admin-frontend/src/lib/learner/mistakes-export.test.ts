import { describe, expect, it } from "vitest";
import type { LearnerSubjectNode } from "@/lib/api/learner-types";
import {
  buildDefaultExportTitle,
  buildMistakesExportConfig,
  buildMistakesExportFilters,
  buildMistakesExportTaskRequest,
  exportStatusLabel,
  exportTaskResultMessage,
  isExportTerminal,
  normalizeSelectedIds,
} from "./mistakes-export";

function subject(
  id: number,
  code: string,
  children: LearnerSubjectNode[] = [],
): LearnerSubjectNode {
  return {
    subject_id: id,
    subject_code: code,
    subject_name: code,
    display_name: code,
    product_code: "postgraduate",
    parent_id: null,
    level: 0,
    sort_order: 1,
    children,
  };
}

describe("learner mistakes export", () => {
  it("maps the active filters including subject code, error type, topic and dates", () => {
    const subjects = [
      subject(1, "cs", [subject(11, "ds")]),
      subject(2, "math"),
    ];
    expect(
      buildMistakesExportFilters(
        {
          keyword: "  二叉树  ",
          subject_id: 11,
          error_type: "careless",
          topic: " 树 ",
          date_from: "2026-11-01",
          date_to: "2026-11-30",
        },
        subjects,
      ),
    ).toEqual({
      keyword: "二叉树",
      subject: "ds",
      error_type: "careless",
      topic: "树",
      date_from: "2026-11-01",
      date_to: "2026-11-30",
    });
  });

  it("falls back to the numeric subject id and omits empty filters", () => {
    expect(
      buildMistakesExportFilters(
        {
          keyword: "   ",
          subject_id: 42,
          error_type: "",
          topic: "   ",
          date_from: "",
        },
        [subject(1, "cs")],
      ),
    ).toEqual({ subject: 42 });
  });

  it("prefers selected ids over filters and deduplicates at the API cap", () => {
    const config = buildMistakesExportConfig({
      filters: {
        subject_id: 2,
        error_type: "careless",
        date_from: "2026-11-01",
      },
      subjects: [subject(2, "math")],
      selectedIds: [3, 3, 4, 0, -1, 5],
      title: "  我的错题  ",
      exportDate: "2026-11-30",
    });
    expect(config).toMatchObject({
      range_type: "selected",
      selected_ids: [3, 4, 5],
      title: "我的错题",
      export_date: "2026-11-30",
    });
    expect(config).not.toHaveProperty("filters");
    expect(normalizeSelectedIds(Array.from({ length: 120 }, (_, i) => i + 1))).toHaveLength(
      100,
    );
  });

  it("builds the filtered export payload and task format", () => {
    expect(
      buildMistakesExportTaskRequest({
        filters: { keyword: "  进程  ", subject_id: 2, error_type: "careless" },
        subjects: [subject(2, "math")],
        fileFormat: "docx",
        title: "",
        exportDate: "2026-11-30",
        nowMs: new Date("2026-11-30T04:00:00Z").getTime(),
      }),
    ).toEqual({
      range_type: "filtered",
      filters: { keyword: "进程", subject: "math", error_type: "careless" },
      title: "错题巩固练习",
      show_date: false,
      export_date: "2026-11-30",
      sort_by: "question_type",
      group_by: "question_type",
      answer_position: "at_end",
      analysis_position: "at_end",
      space_style: "standard",
      file_format: "docx",
    });
  });

  it("uses the mini-program title and supports the Shanghai export date", () => {
    expect(buildDefaultExportTitle()).toBe("错题巩固练习");
    expect(
      buildMistakesExportConfig({
        filters: {},
        showDate: true,
        nowMs: new Date("2026-11-30T16:30:00Z").getTime(),
      }).export_date,
    ).toBe("2026-12-01");
  });

  it("exports all questions without applying the current filters or selection", () => {
    const config = buildMistakesExportConfig({
      filters: { keyword: "二叉树", subject_id: 2 },
      selectedIds: [1, 2],
      rangeType: "all",
    });
    expect(config.range_type).toBe("all");
    expect(config).not.toHaveProperty("filters");
    expect(config).not.toHaveProperty("selected_ids");
    expect(buildMistakesExportConfig({ filters: {} }).range_type).toBe("all");
    expect(config.export_date).toBe("");
  });

  it("passes every custom layout option to preview and task creation", () => {
    const config = {
      filters: { keyword: "二叉树" },
      layout: {
        sortBy: "oldest",
        groupBy: "chapter",
        answerPosition: "after_question",
        analysisPosition: "none",
        spaceStyle: "spacious",
      } as const,
    };
    expect(buildMistakesExportConfig(config)).toMatchObject({
      sort_by: "oldest",
      group_by: "chapter",
      answer_position: "after_question",
      analysis_position: "none",
      space_style: "spacious",
    });
    expect(buildMistakesExportTaskRequest({ ...config, fileFormat: "docx" })).toEqual({
      ...buildMistakesExportConfig(config),
      file_format: "docx",
    });
  });

  it("maps statuses, terminal states and result copy", () => {
    expect(exportStatusLabel("pending")).toBe("排队中");
    expect(exportStatusLabel("processing")).toBe("生成中");
    expect(exportStatusLabel("completed")).toBe("已生成");
    expect(exportStatusLabel("failed")).toBe("生成失败");
    expect(exportStatusLabel("expired")).toBe("已过期");
    expect(exportStatusLabel("unexpected")).toBe("处理中");

    expect(isExportTerminal("completed")).toBe(true);
    expect(isExportTerminal("failed")).toBe(true);
    expect(isExportTerminal("expired")).toBe(true);
    expect(isExportTerminal("pending")).toBe(false);
    expect(isExportTerminal("processing")).toBe(false);
    expect(isExportTerminal(null)).toBe(false);

    expect(
      exportTaskResultMessage({
        id: 1,
        status: "completed",
        file_format: "pdf",
        file_name: "错题本.pdf",
        title: "错题本",
        range_type: "filtered",
        total_count: 12,
      }),
    ).toBe("导出完成，文件已开始下载。");
    expect(
      exportTaskResultMessage({
        id: 1,
        status: "failed",
        file_format: "pdf",
        file_name: "错题本.pdf",
        title: "错题本",
        range_type: "filtered",
        total_count: 12,
        status_message: "生成超时",
      }),
    ).toBe("生成超时");
  });
});
