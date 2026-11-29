import { canonicalizeQuestionType } from "@/lib/question-types";

export { imageUrlFromUnknown } from "@/lib/asset-url";
export {
  comparableAssetUrl,
  contentRenderedImageKeys,
  fallbackQuestionImageUrls,
} from "@/lib/question-images";

export function isMultiChoice(questionType: string): boolean {
  return canonicalizeQuestionType(questionType) === "multiple_choice";
}

export function isMultiBlankChoice(questionType: string): boolean {
  const code = canonicalizeQuestionType(questionType);
  return code === "multi_blank_choice" || code === "multi_blank_multiple_choice";
}

/** 多空（多选）选择题：每空可选多个选项 */
export function isMultiBlankMultipleChoice(questionType: string): boolean {
  return canonicalizeQuestionType(questionType) === "multi_blank_multiple_choice";
}

/** Split a choice answer string into unique, uppercased keys (comma/space separated). */
export function normalizedChoiceAnswerKeys(answer: string | null | undefined): string[] {
  const seen = new Set<string>();
  return String(answer ?? "")
    .split(/[,，\s]+/)
    .map((key) => key.trim().toUpperCase())
    .filter((key) => {
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
