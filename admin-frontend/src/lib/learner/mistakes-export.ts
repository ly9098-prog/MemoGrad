import type {
  LearnerSubjectNode,
  WrongQuestionFilters,
} from "@/lib/api/learner-types";
import { chinaDateString } from "@/lib/time";
import { findSubjectNode } from "./subjects";

export const MISTAKES_EXPORT_MAX_SELECTED = 100;

export type MistakesExportRangeType = "filtered" | "selected";
export type MistakesExportFileFormat = "pdf" | "docx";
export type MistakesExportFilterValue = string | number;
export type MistakesExportStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed"
  | "expired";

export type MistakesExportCapabilities = {
  export_enabled: boolean;
  pdf_enabled: boolean;
  docx_enabled: boolean;
  websocket_enabled?: boolean;
  max_question_count: number;
  retention_days: number;
  reason_code?: string | null;
  message?: string | null;
};

export type MistakesExportConfigRequest = {
  range_type: MistakesExportRangeType;
  filters?: Record<string, MistakesExportFilterValue>;
  selected_ids?: number[];
  title: string;
  show_date: boolean;
  export_date: string;
  sort_by: "newest";
  group_by: "none";
  answer_position: "none";
  analysis_position: "none";
  space_style: "standard";
};

export type MistakesExportTaskRequest = MistakesExportConfigRequest & {
  file_format: MistakesExportFileFormat;
};

export type MistakesExportPreviewResponse = {
  count: number;
  range_type: string;
};

export type MistakesExportTaskResponse = {
  id: number;
  status: MistakesExportStatus | string;
  file_format: MistakesExportFileFormat | string;
  file_name: string;
  file_size?: number | null;
  title: string;
  range_type: string;
  total_count: number;
  success_count?: number | null;
  skip_count?: number | null;
  error_message?: string | null;
  status_reason?: string | null;
  status_message?: string | null;
  completed_at?: string | null;
  expires_at?: string | null;
  has_file?: boolean;
};

type SubjectSource =
  | LearnerSubjectNode
  | {
      node: LearnerSubjectNode;
      depth?: number;
    };

export function buildDefaultExportTitle(nowMs: number = Date.now()): string {
  return `错题本-${chinaDateString(0, nowMs)}`;
}

export function resolveExportSubjectCode(
  subjectId: number | undefined,
  subjects: readonly SubjectSource[] = [],
): string | number | undefined {
  if (subjectId == null || !Number.isInteger(subjectId) || subjectId <= 0) {
    return undefined;
  }
  const nodes = subjects.map((subject) =>
    "node" in subject ? subject.node : subject,
  );
  const code = findSubjectNode(nodes, subjectId)?.subject_code?.trim();
  // Backend resolves string values as subject codes and numbers as subject ids.
  // Falling back to a numeric string would be treated as a code and match nothing.
  return code || subjectId;
}

export function buildMistakesExportFilters(
  filters: WrongQuestionFilters,
  subjects: readonly SubjectSource[] = [],
): Record<string, MistakesExportFilterValue> {
  const payload: Record<string, MistakesExportFilterValue> = {};
  const subject = resolveExportSubjectCode(filters.subject_id, subjects);
  if (subject) payload.subject = subject;

  const errorType = filters.error_type?.trim();
  if (errorType) payload.error_type = errorType;

  const topic = filters.topic?.trim();
  if (topic) payload.topic = topic;

  const dateFrom = filters.date_from?.trim();
  if (dateFrom) payload.date_from = dateFrom;

  const dateTo = filters.date_to?.trim();
  if (dateTo) payload.date_to = dateTo;

  return payload;
}

export function normalizeSelectedIds(
  selectedIds: readonly number[] | undefined,
): number[] {
  const unique = new Set<number>();
  for (const id of selectedIds ?? []) {
    if (!Number.isInteger(id) || id <= 0) continue;
    unique.add(id);
    if (unique.size >= MISTAKES_EXPORT_MAX_SELECTED) break;
  }
  return Array.from(unique);
}

export function buildMistakesExportConfig({
  filters,
  subjects = [],
  selectedIds = [],
  rangeType,
  title,
  exportDate,
  nowMs = Date.now(),
}: {
  filters: WrongQuestionFilters;
  subjects?: readonly SubjectSource[];
  selectedIds?: readonly number[];
  rangeType?: MistakesExportRangeType;
  title?: string;
  exportDate?: string;
  nowMs?: number;
}): MistakesExportConfigRequest {
  const ids = normalizeSelectedIds(selectedIds);
  const resolvedRange =
    rangeType ?? (ids.length > 0 ? "selected" : "filtered");
  const resolvedTitle = title?.trim() || buildDefaultExportTitle(nowMs);

  return {
    range_type: resolvedRange,
    ...(resolvedRange === "filtered"
      ? { filters: buildMistakesExportFilters(filters, subjects) }
      : { selected_ids: ids }),
    title: resolvedTitle,
    show_date: true,
    export_date: exportDate?.trim() || chinaDateString(0, nowMs),
    sort_by: "newest",
    group_by: "none",
    answer_position: "none",
    analysis_position: "none",
    space_style: "standard",
  };
}

export function buildMistakesExportTaskRequest({
  fileFormat,
  ...config
}: Parameters<typeof buildMistakesExportConfig>[0] & {
  fileFormat: MistakesExportFileFormat;
}): MistakesExportTaskRequest {
  return {
    ...buildMistakesExportConfig(config),
    file_format: fileFormat,
  };
}

export function exportStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "pending":
      return "排队中";
    case "processing":
      return "生成中";
    case "completed":
      return "已生成";
    case "failed":
      return "生成失败";
    case "expired":
      return "已过期";
    default:
      return "处理中";
  }
}

export function isExportTerminal(status: string | null | undefined): boolean {
  return status === "completed" || status === "failed" || status === "expired";
}

export function exportFileFormatLabel(
  fileFormat: string | null | undefined,
): string {
  return fileFormat === "docx" ? "Word" : "PDF";
}

export function exportTaskResultMessage(
  task: MistakesExportTaskResponse | null,
): string {
  if (!task) return "";
  if (task.status === "completed") return "导出完成，文件已开始下载。";
  if (task.status === "failed") {
    return task.status_message || task.error_message || "导出失败，请稍后重试。";
  }
  if (task.status === "expired") return "导出文件已过期，请重新导出。";
  if (task.status === "processing") {
    return `正在生成 ${exportFileFormatLabel(task.file_format)}，共 ${task.total_count} 道题。`;
  }
  return "导出任务已提交，正在排队处理。";
}
