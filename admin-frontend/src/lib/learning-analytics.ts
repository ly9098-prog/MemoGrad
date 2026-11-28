import { chinaDateString, chinaDateToUtcIso } from "@/lib/time";

export type LearningDateRange = {
  from: string;
  to: string;
};

export type LearningDatePreset = {
  label: string;
  from: string;
  to: string;
};

export function defaultLearningDateRange(nowMs = Date.now()): LearningDateRange {
  return {
    from: chinaDateString(-29, nowMs),
    to: chinaDateString(0, nowMs),
  };
}

export function learningDatePresets(nowMs = Date.now()): LearningDatePreset[] {
  const today = chinaDateString(0, nowMs);
  return [
    { label: "今日", from: today, to: today },
    {
      label: "近七日",
      from: chinaDateString(-6, nowMs),
      to: today,
    },
    {
      label: "近30日",
      from: chinaDateString(-29, nowMs),
      to: today,
    },
  ];
}

export function learningRangeQuery(range: LearningDateRange) {
  return {
    from: range.from ? chinaDateToUtcIso(range.from) : undefined,
    to: range.to ? chinaDateToUtcIso(range.to, 1) : undefined,
  };
}

export function learningDateRangeLabel(range: LearningDateRange) {
  if (range.from && range.to) return `${range.from} 至 ${range.to}`;
  if (range.from) return `${range.from} 起`;
  if (range.to) return `截至 ${range.to}`;
  return "最近 30 天（默认）";
}

export function positiveLearningId(value: string): number | undefined {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function learningPracticeQuery({
  page,
  pageSize,
  range,
  subjectId,
  mode,
  correctness,
}: {
  page: number;
  pageSize: number;
  range: LearningDateRange;
  subjectId: string;
  mode: string;
  correctness: string;
}) {
  return {
    page,
    page_size: pageSize,
    subject_id: positiveLearningId(subjectId),
    mode: mode || undefined,
    is_correct: correctness === "correct" ? true : correctness === "wrong" ? false : undefined,
    ...learningRangeQuery(range),
  };
}

export function learningPracticeGroupsQuery({
  page,
  pageSize,
  range,
  subjectId,
  mode,
  correctness,
}: {
  page: number;
  pageSize: number;
  range: LearningDateRange;
  subjectId: string;
  mode: string;
  correctness: string;
}) {
  return {
    ...learningPracticeQuery({
      page,
      pageSize,
      range,
      subjectId,
      mode,
      correctness,
    }),
  };
}

export function learningPracticeGroupRecordsQuery(groupKey: string) {
  return {
    page: 1,
    page_size: 100,
    group_key: groupKey,
  };
}

export function learningWrongQuery({
  page,
  pageSize,
  status,
  subjectId,
  range,
  frequency,
}: {
  page: number;
  pageSize: number;
  status: string;
  subjectId: string;
  range?: LearningDateRange;
  frequency?: string;
}) {
  return {
    page,
    page_size: pageSize,
    wrong_status: status,
    subject_id: positiveLearningId(subjectId),
    date_from: range?.from || undefined,
    date_to: range?.to || undefined,
    frequency: frequency && frequency !== "all" ? frequency : undefined,
  };
}

export function formatPercent(value: number, fractionDigits = 1) {
  if (!Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(fractionDigits)}%`;
}

export function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const rounded = Math.round(seconds);
  if (rounded < 60) return `${rounded} 秒`;
  const minutes = Math.floor(rounded / 60);
  if (minutes < 60) {
    const remainder = rounded % 60;
    return remainder ? `${minutes} 分 ${remainder} 秒` : `${minutes} 分钟`;
  }
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} 小时 ${remainder} 分` : `${hours} 小时`;
}

export function formatLearningTimestamp(value?: string | null) {
  if (!value) return "未记录";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "未记录";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

const PRACTICE_MODE_LABELS: Record<string, string> = {
  random: "随机练习",
  smart: "智能练习",
  similar: "相似题",
  sequential: "顺序练习",
  exam: "考试模式",
};

const ACTIVE_CLIENT_LABELS: Record<string, string> = {
  web: "网页",
  miniprogram: "小程序",
};

export function learningPracticeModeLabel(value?: string | null) {
  if (!value) return "模式未记录";
  return PRACTICE_MODE_LABELS[value] || "其他模式";
}

export function learningClientLabel(value?: string | null) {
  if (!value) return "来源未记录";
  return ACTIVE_CLIENT_LABELS[value] || "其他来源";
}

const PROJECTION_STATE_LABELS: Record<string, string> = {
  pending: "处理中",
  projected: "已同步",
  completed: "已完成",
  revision_only: "历史修订",
  archived: "已归档",
};

const ERROR_TYPE_LABELS: Record<string, string> = {
  knowledge_gap: "知识点不会",
  concept_confusion: "概念混淆",
  concept_mistake: "概念混淆",
  concept: "概念混淆",
  memory_error: "记忆错误",
  memory: "记忆错误",
  calculation_error: "计算错误",
  calculation: "计算错误",
  misread: "审题错误",
  reasoning_error: "推理或算法错误",
  method: "推理或算法错误",
  logic: "推理或算法错误",
  time_pressure: "时间不足",
  careless: "粗心",
  other: "未分类",
  unknown: "暂未分类",
};

export function learningProjectionStateLabel(value?: string | null) {
  if (!value) return "状态未知";
  return PROJECTION_STATE_LABELS[value] || "状态未知";
}

export function learningErrorTypeLabel(value?: string | null) {
  if (!value) return "暂未分类";
  if (/[\u3400-\u9fff]/u.test(value)) return value;
  return ERROR_TYPE_LABELS[value] || "其他原因";
}

export function learningQuestionVersionLabel(value?: number | null) {
  return Number.isInteger(value) && Number(value) > 0 ? `第 ${value} 版` : "版本未记录";
}
