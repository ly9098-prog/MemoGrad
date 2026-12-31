import type { KnowledgePracticeSort } from "./knowledge-practice";

export const KNOWLEDGE_FLIP_DURATION_MS = 520;
export const KNOWLEDGE_FLIP_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
export const KNOWLEDGE_HEIGHT_DURATION_MS = 280;
export const KNOWLEDGE_HEIGHT_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

export type PositionedKnowledgeRow = {
  key: string;
  top: number;
};

export type KnowledgeRowFlip = {
  key: string;
  delta: number;
};

export function calculateKnowledgeRowFlips(
  previous: ReadonlyMap<string, number>,
  current: readonly PositionedKnowledgeRow[],
  reducedMotion: boolean,
): KnowledgeRowFlip[] {
  if (reducedMotion) return [];
  const flips: KnowledgeRowFlip[] = [];
  for (const row of current) {
    const previousTop = previous.get(row.key);
    if (previousTop === undefined) continue;
    const delta = previousTop - row.top;
    if (Math.abs(delta) < 0.5) continue;
    flips.push({ key: row.key, delta });
  }
  return flips;
}

export function shouldAnimateKnowledgeHeight(
  previousHeight: number | null,
  currentHeight: number,
  reducedMotion: boolean,
) {
  return !reducedMotion
    && previousHeight !== null
    && Math.abs(previousHeight - currentHeight) >= 0.5;
}

export function nextKnowledgePracticeSort(sort: KnowledgePracticeSort): KnowledgePracticeSort {
  return sort === "outline" ? "questions" : "outline";
}
