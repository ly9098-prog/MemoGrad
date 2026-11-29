export function knowledgePointNames(
  points: unknown[] | null | undefined,
  limit?: number,
): string[] {
  if (!Array.isArray(points)) return [];
  const names = points
    .map((point) => {
      if (typeof point === "string") return point;
      if (point && typeof point === "object") {
        const record = point as Record<string, unknown>;
        return String(record.name ?? record.knowledge_point ?? "");
      }
      return "";
    })
    .filter(Boolean);
  return limit == null ? names : names.slice(0, Math.max(0, limit));
}

/**
 * Question knowledge points arrive as either plain names or legacy objects.
 * Both the practice paper and the mistake list need the same defensive
 * projection, so keep the normalization in one place.
 */
export function formatKnowledgePointNames(
  points: unknown[] | null | undefined,
  limit = 2,
): string {
  return knowledgePointNames(points, limit).join(" · ");
}
