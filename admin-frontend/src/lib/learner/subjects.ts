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

/**
 * Deepest subject that contains every given subject. Returns the subject
 * itself when only one id is supplied, and null when the ids span different
 * top-level trees.
 */
export function commonSubjectAncestor(
  nodes: LearnerSubjectNode[],
  subjectIds: Iterable<number>,
): number | null {
  const ids = Array.from(new Set(subjectIds)).filter(
    (id) => Number.isInteger(id) && id > 0,
  );
  if (ids.length === 0) return null;

  const paths = ids.map((id) => findSubjectPath(nodes, id));
  if (paths.some((path) => path == null)) return null;

  let prefix = paths[0] as number[];
  for (const path of paths.slice(1) as number[][]) {
    let index = 0;
    while (
      index < prefix.length &&
      index < path.length &&
      prefix[index] === path[index]
    ) {
      index += 1;
    }
    prefix = prefix.slice(0, index);
    if (prefix.length === 0) return null;
  }
  return prefix[prefix.length - 1] ?? null;
}
