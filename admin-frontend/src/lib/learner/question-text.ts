type QuestionContent = Record<string, unknown> | null | undefined;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function segmentText(segment: unknown): string {
  const item = asRecord(segment);
  if (!item || item.option_key) return "";
  const type = String(item.type ?? "").trim().toLowerCase();
  if (type === "newline") return "\n";
  if (type === "code") {
    return String(item.code ?? item.text ?? "");
  }
  if (type === "table") {
    return String(item.markdown ?? item.text ?? "");
  }
  if (["image", "math_image", "table_image", "code_image"].includes(type)) {
    return String(item.alt ?? "");
  }
  return String(item.text ?? item.content ?? "");
}

/**
 * Canonical plain-text projection of question content.
 *
 * Mirrors the visible stem renderer: option-owned segments are skipped,
 * newlines survive, and code/table-only questions still expose meaningful
 * previews instead of collapsing to an empty placeholder.
 */
export function questionText(
  content: QuestionContent,
  maxLength?: number,
): string {
  if (!content) return "";
  const record = content;
  for (const key of ["stem", "text", "question", "title", "content_text"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) {
      return truncate(value.replace(/\r\n?/g, "\n").trim(), maxLength);
    }
  }
  if (!Array.isArray(record.segments)) return "";
  const text = record.segments
    .map(segmentText)
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return truncate(text, maxLength);
}

function truncate(value: string, maxLength?: number): string {
  if (!maxLength || value.length <= maxLength) return value;
  return `${value.slice(0, maxLength)}…`;
}

export function questionStemText(question: {
  content?: QuestionContent;
}): string {
  return questionText(question.content ?? undefined);
}

