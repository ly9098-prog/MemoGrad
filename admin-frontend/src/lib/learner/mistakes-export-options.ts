export const MISTAKES_EXPORT_SORT_OPTIONS = [
  { value: "newest", label: "加入时间最新优先" },
  { value: "oldest", label: "加入时间最早优先" },
  { value: "original", label: "原练习顺序" },
  { value: "random", label: "随机排序" },
  { value: "knowledge_point", label: "按知识点排序" },
  { value: "question_type", label: "按题型排序" },
] as const;

export const MISTAKES_EXPORT_GROUP_OPTIONS = [
  { value: "none", label: "连续排列" },
  { value: "subject", label: "按学科" },
  { value: "chapter", label: "按章节" },
  { value: "knowledge_point", label: "按知识点" },
  { value: "question_type", label: "按题型" },
] as const;

export const MISTAKES_EXPORT_POSITION_OPTIONS = [
  { value: "none", label: "不打印" },
  { value: "after_question", label: "紧跟每道题" },
  { value: "at_end", label: "集中在末尾" },
] as const;

export const MISTAKES_EXPORT_SPACE_OPTIONS = [
  { value: "compact", label: "紧凑" },
  { value: "standard", label: "标准" },
  { value: "spacious", label: "宽松" },
] as const;

export type MistakesExportLayout = {
  sortBy: (typeof MISTAKES_EXPORT_SORT_OPTIONS)[number]["value"];
  groupBy: (typeof MISTAKES_EXPORT_GROUP_OPTIONS)[number]["value"];
  answerPosition: (typeof MISTAKES_EXPORT_POSITION_OPTIONS)[number]["value"];
  analysisPosition: (typeof MISTAKES_EXPORT_POSITION_OPTIONS)[number]["value"];
  spaceStyle: (typeof MISTAKES_EXPORT_SPACE_OPTIONS)[number]["value"];
};

export const MISTAKES_EXPORT_LAYOUT_PRESETS = [
  {
    value: "paper",
    label: "真题试卷",
    caption: "题型分区，答案与解析集中在末尾",
    sortBy: "question_type",
    groupBy: "question_type",
    answerPosition: "at_end",
    analysisPosition: "at_end",
    spaceStyle: "standard",
  },
  {
    value: "review",
    label: "逐题复盘",
    caption: "每题紧跟答案解析，适合订正复习",
    sortBy: "newest",
    groupBy: "subject",
    answerPosition: "after_question",
    analysisPosition: "after_question",
    spaceStyle: "compact",
  },
  {
    value: "blank",
    label: "空白练习",
    caption: "隐藏答案解析，并预留更多书写空间",
    sortBy: "question_type",
    groupBy: "question_type",
    answerPosition: "none",
    analysisPosition: "none",
    spaceStyle: "spacious",
  },
] as const satisfies readonly (MistakesExportLayout & {
  value: string;
  label: string;
  caption: string;
})[];

export function exportLayoutForPreset(preset: MistakesExportLayout): MistakesExportLayout {
  return {
    sortBy: preset.sortBy,
    groupBy: preset.groupBy,
    answerPosition: preset.answerPosition,
    analysisPosition: preset.analysisPosition,
    spaceStyle: preset.spaceStyle,
  };
}

export const MISTAKES_EXPORT_DEFAULT_LAYOUT = exportLayoutForPreset(
  MISTAKES_EXPORT_LAYOUT_PRESETS[0],
);
