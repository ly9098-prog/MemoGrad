import type { KnowledgeOutline } from "@/lib/api/types";
import { buildPracticeHref, PRACTICE_COUNT_STOPS } from "./practice";

/** Counts describe unique questions in this node and all its descendants. */
export type KnowledgePracticeCounts = {
  question_count: number | null;
  answered_count: number | null;
  correct_count: number | null;
  wrong_count: number | null;
  recent_wrong_count?: number | null;
  coverage_ratio?: number | null;
};

export type KnowledgePracticePoint = KnowledgeOutline & KnowledgePracticeCounts & {
  knowledge_point_id: number;
  name: string;
  subject_id: number;
  subject_name: string;
  has_children: boolean;
  recent_wrong_count: number | null;
  answer_count_source?: "subtree" | "direct" | "unknown";
};

export type KnowledgePracticeCatalog = {
  subject_id: number;
  items: KnowledgePracticePoint[];
  overview: KnowledgePracticeCounts;
};

export type KnowledgeMapOverview = {
  scope_ready: boolean;
  subjects: Array<{
    subject_id: number; subject_code: string; subject_name: string;
    total_knowledge_points: number; trainable_question_count?: number;
    attempt_count?: number; correct_count?: number; coverage_ratio?: number;
  }>;
};

export function knowledgePracticeSubjects(overview: KnowledgeMapOverview | null | undefined) {
  if (!overview || overview.scope_ready !== true || !Array.isArray(overview.subjects)) return [];
  return overview.subjects;
}

export function resolveKnowledgePracticeSubject(
  subjects: KnowledgeMapOverview["subjects"],
  requestedId: number | null,
) {
  if (requestedId != null) return subjects.find(subject => subject.subject_id === requestedId) ?? null;
  return subjects.find(subject => (subject.trainable_question_count ?? 0) > 0) ?? subjects[0] ?? null;
}

export type KnowledgeMapSubjectResponse = {
  subject: KnowledgeMapOverview["subjects"][number];
  nodes: Array<{
    knowledge_point_id: number; name: string; parent_id: number | null;
    depth: number; descendant_count: number; has_children: boolean;
    trainable_question_count?: number; subtree_trainable_question_count?: number;
    subtree_total_knowledge_points: number; attempt_count?: number;
    correct_count?: number; wrong_count?: number;
    subtree_attempt_count?: number; subtree_correct_count?: number;
    subtree_wrong_count?: number;
    recent_wrong_count?: number; status: string;
    subtree_coverage_ratio?: number;
    mastery_score?: number | null; confidence?: number;
  }>;
};

export function mapKnowledgeMapCatalog(response: KnowledgeMapSubjectResponse): KnowledgePracticeCatalog {
  const nodes = response.nodes.map((node, index): KnowledgePracticePoint => {
    const answerCounts = resolveAnswerCounts(node);
    return {
      knowledge_point_id: node.knowledge_point_id, name: node.name,
      subject_id: response.subject.subject_id, subject_name: response.subject.subject_name,
      parent_knowledge_point_id: node.parent_id,
      has_children: node.has_children,
      outline_depth: node.depth, outline_order: index,
      question_count: nonNegativeCount(node.subtree_trainable_question_count),
      ...answerCounts,
      recent_wrong_count: nonNegativeCount(node.recent_wrong_count),
      coverage_ratio: validRatio(node.subtree_coverage_ratio),
    };
  });
  const byId = new Map(nodes.map(item => [item.knowledge_point_id, item]));
  const items = nodes.map(item => {
    const path: string[] = [];
    const visited = new Set<number>();
    let current: KnowledgePracticePoint | undefined = item;
    while (current && !visited.has(current.knowledge_point_id)) {
      visited.add(current.knowledge_point_id);
      path.push(current.name);
      current = current.parent_knowledge_point_id == null ? undefined : byId.get(current.parent_knowledge_point_id);
    }
    return { ...item, outline_path: path.reverse() };
  });
  const attemptCount = nonNegativeCount(response.subject.attempt_count);
  const correctCount = nonNegativeCount(response.subject.correct_count);
  return { subject_id: response.subject.subject_id, items, overview: {
    question_count: nonNegativeCount(response.subject.trainable_question_count),
    answered_count: attemptCount,
    correct_count: correctCount,
    wrong_count: attemptCount == null || correctCount == null ? null : Math.max(0, attemptCount - correctCount),
    coverage_ratio: validRatio(response.subject.coverage_ratio),
  } };
}

function nonNegativeCount(value: number | null | undefined): number | null {
  return Number.isSafeInteger(value) && value! >= 0 ? value! : null;
}

function validRatio(value: number | null | undefined): number | null {
  return Number.isFinite(value) && value! >= 0 && value! <= 1 ? value! : null;
}

function resolveAnswerCounts(node: KnowledgeMapSubjectResponse["nodes"][number]) {
  const subtree = completeAnswerCounts(
    node.subtree_attempt_count,
    node.subtree_correct_count,
    node.subtree_wrong_count,
  );
  if (subtree) return { ...subtree, answer_count_source: "subtree" as const };
  const direct = completeAnswerCounts(
    node.attempt_count,
    node.correct_count,
    node.wrong_count,
  );
  if (direct) return { ...direct, answer_count_source: "direct" as const };
  return {
    answered_count: null,
    correct_count: null,
    wrong_count: null,
    answer_count_source: "unknown" as const,
  };
}

function completeAnswerCounts(
  attemptCount: number | undefined,
  correctCount: number | undefined,
  wrongCount: number | undefined,
) {
  const answered = nonNegativeCount(attemptCount);
  const correct = nonNegativeCount(correctCount);
  const wrong = nonNegativeCount(wrongCount);
  if (answered == null || correct == null || wrong == null) return null;
  return { answered_count: answered, correct_count: correct, wrong_count: wrong };
}

export const KNOWLEDGE_PRACTICE_PATH = "/practice/knowledge";
export type KnowledgePracticeSort = "outline" | "questions";

export function knowledgeScopeIds(items: KnowledgePracticePoint[], rootId: number | null) {
  if (rootId == null) return new Set(items.map(item => item.knowledge_point_id));
  const children = new Map<number, number[]>();
  for (const item of items) {
    const parent = item.parent_knowledge_point_id;
    if (parent != null) children.set(parent, [...(children.get(parent) ?? []), item.knowledge_point_id]);
  }
  const ids = new Set<number>();
  const pending = [rootId];
  while (pending.length) {
    const id = pending.pop()!;
    if (ids.has(id)) continue;
    ids.add(id);
    pending.push(...(children.get(id) ?? []));
  }
  return ids;
}

/** Search traverses the current subtree; it never changes the overview denominator. */
export function filterKnowledgePracticePoints(
  items: KnowledgePracticePoint[],
  scopeId: number | null,
  keyword: string,
  onlyAvailable: boolean,
  sort: KnowledgePracticeSort,
) {
  const ids = knowledgeScopeIds(items, scopeId);
  const term = keyword.trim().toLocaleLowerCase();
  return items.filter(item => ids.has(item.knowledge_point_id) &&
    (!onlyAvailable || (item.question_count != null && item.question_count > 0)) &&
    (!term || `${item.name} ${item.chapter_name ?? ""} ${item.outline_path?.join(" ") ?? ""}`.toLocaleLowerCase().includes(term))
  ).sort((a, b) => {
    if (sort === "questions") {
      const difference = (b.question_count ?? -1) - (a.question_count ?? -1);
      if (difference !== 0) return difference;
    }
    return (a.outline_order ?? 0) - (b.outline_order ?? 0) || a.knowledge_point_id - b.knowledge_point_id;
  });
}

/** Read the server aggregate; summing nodes double-counts shared questions. */
export function knowledgeScopeCounts(catalog: KnowledgePracticeCatalog, scopeId: number | null) {
  if (scopeId == null) return catalog.overview;
  const root = catalog.items.find(item => item.knowledge_point_id === scopeId);
  if (!root) return null;
  const ids = knowledgeScopeIds(catalog.items, scopeId);
  const scoped = catalog.items.filter(item => ids.has(item.knowledge_point_id));
  const recentWrongCount = scoped.some(item => item.recent_wrong_count == null)
    ? null
    : scoped.reduce((total, item) => total + item.recent_wrong_count!, 0);
  if (root.answer_count_source === "subtree") {
    return {
      ...root,
      question_count: root.question_count,
      answered_count: root.answered_count,
      correct_count: root.correct_count,
      wrong_count: root.wrong_count,
      recent_wrong_count: recentWrongCount,
      coverage_ratio: root.coverage_ratio,
    };
  }
  const aggregate = (key: "answered_count" | "correct_count" | "wrong_count") =>
    scoped.some(item => item[key] == null) ? null : scoped.reduce((total, item) => total + item[key]!, 0);
  return { ...root, question_count: root.question_count,
    answered_count: aggregate("answered_count"),
    correct_count: aggregate("correct_count"),
    wrong_count: aggregate("wrong_count"),
    recent_wrong_count: recentWrongCount,
    coverage_ratio: root.coverage_ratio,
  };
}

export function knowledgePracticeLocation(params: { subjectId?: number; scopeId?: number | null; keyword?: string; sort?: KnowledgePracticeSort; count?: number; onlyAvailable?: boolean }) {
  const query = new URLSearchParams();
  if (params.subjectId != null) query.set("subject_id", String(params.subjectId));
  if (params.scopeId != null) query.set("knowledge_point_id", String(params.scopeId));
  if (params.keyword?.trim()) query.set("q", params.keyword.trim());
  if (params.sort === "questions") query.set("sort", params.sort);
  if (params.count != null && params.count !== 10) query.set("count", String(params.count));
  if (params.onlyAvailable) query.set("available", "1");
  return `${KNOWLEDGE_PRACTICE_PATH}${query.size ? `?${query}` : ""}`;
}

export function knowledgePracticeHref(subjectId: number, point: KnowledgePracticePoint | null, count: number, returnTo: string) {
  const href = buildPracticeHref({ subjectId, mode: "random", count,
    knowledgePointId: point?.knowledge_point_id, knowledgePointName: point?.name,
    includeDescendants: point?.has_children, autostart: true, returnTo });
  const url = new URL(href, "https://practice.invalid");
  if (point) url.searchParams.set("include_descendants", point.has_children ? "1" : "0");
  return `${url.pathname}${url.search}`;
}

export function knowledgePracticeCount(value: string | null) {
  return PRACTICE_COUNT_STOPS.find(count => count === Number(value)) ?? 10;
}
