import type { LearnerQuery } from "@/lib/learner/api";
import {
  buildPracticeHref,
  PRACTICE_MAX_QUESTIONS,
} from "@/lib/learner/practice";
import type {
  LearnerSubjectNode,
  WrongQuestionFilters,
  WrongQuestionItem,
  WrongQuestionListResponse,
  WrongQuestionTaskFlow,
} from "@/lib/api/learner-types";
import { questionText } from "./question-text";
import {
  findSubjectNode,
  learnerSubjectLabel,
  topLevelSubjectId,
} from "./subjects";

export const WRONG_QUESTION_ERROR_TYPES = [
  { value: "knowledge_gap", label: "知识点不会" },
  { value: "concept_confusion", label: "概念混淆" },
  { value: "memory_error", label: "记忆错误" },
  { value: "calculation_error", label: "计算错误" },
  { value: "misread", label: "审题错误" },
  { value: "reasoning_error", label: "推理错误" },
  { value: "time_pressure", label: "时间不足" },
  { value: "careless", label: "粗心" },
  { value: "unknown", label: "未分类" },
] as const;

const ERROR_TYPE_LABELS: Record<string, string> = {
  concept_mistake: "概念错误",
  concept_confusion: "概念混淆",
  concept: "概念混淆",
  knowledge_gap: "知识点不会",
  memory_error: "记忆错误",
  calculation: "计算错误",
  calculation_error: "计算错误",
  careless: "粗心",
  method: "方法错误",
  reasoning_error: "推理或算法错误",
  misread: "审题错误",
  time_pressure: "时间不足",
  other: "其他",
  unknown: "未分类",
};

export const WRONG_QUESTION_GROUP_META: Record<
  string,
  { dot: string; description: string }
> = {
  today_due: { dot: "bg-warning", description: "先处理今天到期" },
  high_frequency: { dot: "bg-destructive", description: "反复出错的题" },
  recent_added: { dot: "bg-primary", description: "最近加入" },
  to_consolidate: { dot: "bg-warning", description: "需要继续巩固" },
  mastered: { dot: "bg-success", description: "保持复盘" },
};

export function errorTypeLabel(value: string | null | undefined): string {
  if (!value) return "其他";
  return ERROR_TYPE_LABELS[value] ?? "未分类";
}

export type MasteryStatus = "mastered" | "reviewing" | "unmastered";

/**
 * 后端 `mastery_percent` 是 0–1 比例（1.0 表示完全掌握）。
 * 统一归一为 0–100 后再展示；兼容历史上按百分数返回的来源。
 */
export function masteryPercentValue(value: number | null | undefined): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  const percent = numeric <= 1 ? numeric * 100 : numeric;
  return Math.max(0, Math.min(100, percent));
}

export function masteryStatus(item: {
  is_mastered?: boolean;
  mastery_percent?: number;
}): MasteryStatus {
  if (item.is_mastered) return "mastered";
  if (masteryPercentValue(item.mastery_percent) >= 40) return "reviewing";
  return "unmastered";
}

export function masteryStatusLabel(status: MasteryStatus): string {
  return {
    mastered: "已掌握",
    reviewing: "待巩固",
    unmastered: "未掌握",
  }[status];
}

export function masteryTone(
  status: MasteryStatus,
): "success" | "warning" | "danger" {
  const tones = {
    mastered: "success",
    reviewing: "warning",
    unmastered: "danger",
  } as const;
  return tones[status];
}

export function formatMasteryPercent(value: number): string {
  return `${Math.round(masteryPercentValue(value))}%`;
}

export function formatReviewDue(
  nextReviewAt: string | null | undefined,
  now: number = Date.now(),
): string {
  if (!nextReviewAt) return "未排期";
  const due = new Date(nextReviewAt).getTime();
  if (!Number.isFinite(due)) return "未排期";
  if (due <= now) return "今日到期";
  const days = shanghaiCalendarDayDiff(now, due);
  if (days <= 0) return "今日到期";
  if (days === 1) return "明天";
  return `${days} 天后`;
}

function shanghaiCalendarDayDiff(fromMs: number, toMs: number): number {
  const dayStart = (ms: number) => {
    const shanghai = new Date(ms + 8 * 60 * 60 * 1000);
    return Date.UTC(
      shanghai.getUTCFullYear(),
      shanghai.getUTCMonth(),
      shanghai.getUTCDate(),
    );
  };
  return Math.round((dayStart(toMs) - dayStart(fromMs)) / (24 * 60 * 60 * 1000));
}

export function countActiveFilters(filters: WrongQuestionFilters): number {
  return [
    filters.keyword?.trim(),
    filters.subject_id,
    filters.error_type,
    filters.topic,
    filters.date_from,
    filters.date_to,
  ].filter((value) => value !== undefined && value !== null && value !== "").length;
}

export function buildWrongQuestionQuery(
  filters: WrongQuestionFilters,
  page: number,
  pageSize: number,
  options: { dueOnly?: boolean } = {},
): LearnerQuery {
  return {
    keyword: filters.keyword?.trim() || undefined,
    subject_id: filters.subject_id,
    error_type: filters.error_type,
    topic: filters.topic,
    date_from: filters.date_from,
    date_to: filters.date_to,
    ...(options.dueOnly ? { due_only: 1 } : {}),
    page: Math.max(1, page),
    page_size: Math.max(1, pageSize),
  };
}

/**
 * Reuses the already-loaded task-flow previews as the first paint of the
 * “all mistakes” view. This avoids collapsing the list to a short skeleton
 * when the learner switches views for the first time.
 */
export function buildWrongQuestionListPlaceholder(
  taskFlow: WrongQuestionTaskFlow | null | undefined,
  page: number,
  pageSize: number,
): WrongQuestionListResponse | undefined {
  if (!taskFlow) return undefined;
  const seen = new Set<number>();
  const items: WrongQuestionItem[] = [];
  for (const group of taskFlow.groups) {
    for (const item of group.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
      if (items.length >= pageSize) break;
    }
    if (items.length >= pageSize) break;
  }
  if (items.length === 0) return undefined;
  const total = Math.max(items.length, taskFlow.summary.total_count);
  return {
    items,
    total,
    page: Math.max(1, page),
    page_size: Math.max(1, pageSize),
    total_pages: Math.max(1, Math.ceil(total / Math.max(1, pageSize))),
  };
}

export type RedoLinkResult =
  | { href: string }
  | { error: string };

type WrongQuestionSubjectGroup = {
  subjectId: number;
  subjectName: string;
  items: WrongQuestionItem[];
};

type SubjectGroupScope = { subjectId: number; subjectName: string } | null;

function groupWrongItems(
  items: WrongQuestionItem[],
  resolveScope: (item: WrongQuestionItem) => SubjectGroupScope,
): WrongQuestionSubjectGroup[] {
  const groups = new Map<number, WrongQuestionSubjectGroup>();
  for (const item of items) {
    const scope = resolveScope(item);
    if (!scope) continue;
    const group = groups.get(scope.subjectId);
    if (group) group.items.push(item);
    else {
      groups.set(scope.subjectId, { ...scope, items: [item] });
    }
  }
  return Array.from(groups.values());
}

function subjectIdOf(item: WrongQuestionItem): number {
  return typeof item.subject_id === "number" && item.subject_id > 0
    ? item.subject_id
    : 0;
}

/**
 * 练习批次只允许单科目，因此今日到期队列需要先按科目分组。
 * 数量多的科目优先，便于直接开始最大的到期批次。
 */
export function groupWrongItemsBySubject(
  items: WrongQuestionItem[],
): WrongQuestionSubjectGroup[] {
  return groupWrongItems(items, (item) => {
    const subjectId = subjectIdOf(item);
    return {
      subjectId,
      subjectName:
        item.subject_name?.trim() ||
        (subjectId > 0 ? `科目 #${subjectId}` : "未知科目"),
    };
  }).sort(
    (left, right) =>
      right.items.length - left.items.length ||
      left.subjectName.localeCompare(right.subjectName, "zh-CN"),
  );
}

/**
 * Review batches may span child subjects, so group due items by the
 * top-level subject first. Practice issuance accepts a parent scope and the
 * targeted question ids from its descendants.
 */
export function groupWrongItemsForReview(
  items: WrongQuestionItem[],
  subjectTrees: LearnerSubjectNode[] = [],
): WrongQuestionSubjectGroup[] {
  return groupWrongItems(items, (item) => {
    const rawSubjectId = subjectIdOf(item);
    if (rawSubjectId === 0) return null;
    const scopeId =
      topLevelSubjectId(subjectTrees, rawSubjectId) ?? rawSubjectId;
    const root = findSubjectNode(subjectTrees, scopeId);
    return {
      subjectId: scopeId,
      subjectName: root
        ? learnerSubjectLabel(root)
        : item.subject_name?.trim() || `科目 #${scopeId}`,
    };
  }).sort(
    (left, right) =>
      right.items.length - left.items.length ||
      left.subjectId - right.subjectId,
  );
}

/**
 * Flat list previews group by the exact (possibly child) subject; only the
 * review launcher needs to collapse to top-level subjects.
 */
export const WRONG_REVIEW_MAX_QUESTIONS = PRACTICE_MAX_QUESTIONS;

export function buildRedoHrefForItems(
  items: WrongQuestionItem[],
  options?: { subjectId?: number },
): RedoLinkResult {
  const usable = items.filter(
    (item) => Number.isInteger(item.question_id) && item.question_id > 0,
  );
  if (usable.length === 0) {
    return { error: "所选错题缺少有效题目，无法重练" };
  }
  if (usable.length > WRONG_REVIEW_MAX_QUESTIONS) {
    return {
      error: `一次最多重练 ${WRONG_REVIEW_MAX_QUESTIONS} 道题，请减少选择`,
    };
  }
  let subjectId = options?.subjectId;
  if (subjectId == null) {
    const subjectIds = new Set(
      usable
        .map((item) => item.subject_id)
        .filter((value): value is number => typeof value === "number"),
    );
    if (subjectIds.size === 0) {
      return { error: "所选错题缺少科目信息，无法重练" };
    }
    if (subjectIds.size > 1) {
      return { error: "跨科目错题需要按科目分批重练" };
    }
    subjectId = Array.from(subjectIds)[0];
  }
  if (!Number.isInteger(subjectId) || subjectId <= 0) {
    return { error: "所选错题缺少科目信息，无法重练" };
  }
  const questionIds = Array.from(
    new Set(usable.map((item) => item.question_id)),
  );
  return {
    href: buildPracticeHref({
      subjectId,
      mode: "random",
      count: questionIds.length,
      questionIds,
      autostart: true,
      returnTo: "/mistakes",
    }),
  };
}

export function wrongQuestionText(
  content: Record<string, unknown> | null | undefined,
  maxLength?: number,
): string {
  const text = questionText(content);
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return "题目内容暂不可用";
  return maxLength && normalized.length > maxLength
    ? `${normalized.slice(0, maxLength)}…`
    : normalized;
}

export function wrongQuestionExcerpt(
  content: Record<string, unknown> | null | undefined,
  maxLength = 120,
): string {
  return wrongQuestionText(content, maxLength);
}
