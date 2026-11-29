import type { LearnerSubjectNode } from "@/lib/api/learner-types";

export type FlatLearnerSubject = {
  node: LearnerSubjectNode;
  depth: number;
};

export function flattenSubjectTree(
  nodes: LearnerSubjectNode[],
  depth = 0,
): FlatLearnerSubject[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...flattenSubjectTree(node.children ?? [], depth + 1),
  ]);
}

export function learnerSubjectLabel(node: LearnerSubjectNode): string {
  return node.display_name || node.subject_name || "科目";
}

function findSubjectPath(
  nodes: LearnerSubjectNode[],
  targetId: number,
  path: number[] = [],
): number[] | null {
  for (const node of nodes) {
    const nextPath = [...path, node.subject_id];
    if (node.subject_id === targetId) return nextPath;
    const childPath = findSubjectPath(node.children ?? [], targetId, nextPath);
    if (childPath) return childPath;
  }
  return null;
}
/** Top-level subject that owns the given subject id. */
export function topLevelSubjectId(
  nodes: LearnerSubjectNode[],
  subjectId: number,
): number | null {
  return findSubjectPath(nodes, subjectId)?.[0] ?? null;
}

export function findSubjectNode(
  nodes: LearnerSubjectNode[],
  subjectId: number,
): LearnerSubjectNode | null {
  for (const node of nodes) {
    if (node.subject_id === subjectId) return node;
    const child = findSubjectNode(node.children ?? [], subjectId);
    if (child) return child;
  }
  return null;
}
