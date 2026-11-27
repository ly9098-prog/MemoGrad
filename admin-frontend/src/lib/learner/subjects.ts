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
  return node.display_name || node.subject_name || node.subject_code || "科目";
}