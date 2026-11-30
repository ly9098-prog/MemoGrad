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
          subject_id: 11,
          error_type: "careless",
          topic: " 树 ",
          date_from: "2026-11-01",
          date_to: "2026-11-30",
        },
        subjects,
      ),
    ).toEqual({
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
        filters: { subject_id: 2, error_type: "careless" },
        subjects: [subject(2, "math")],
        fileFormat: "docx",
        title: "",
        exportDate: "2026-11-30",
        nowMs: new Date("2026-11-30T04:00:00Z").getTime(),
      }),
    ).toEqual({
      range_type: "filtered",
      filters: { subject: "math", error_type: "careless" },
      title: "错题本-2026-11-30",
      show_date: true,
      export_date: "2026-11-30",
      sort_by: "newest",
      group_by: "none",
      answer_position: "none",
      analysis_position: "none",
      space_style: "standard",
      file_format: "docx",
    });
  });

  it("uses the Shanghai calendar day for the default title", () => {
    expect(
      buildDefaultExportTitle(new Date("2026-11-30T16:30:00Z").getTime()),
    ).toBe("错题本-2026-12-01");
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
