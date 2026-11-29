import { describe, expect, it } from "vitest";
import type { LearnerSubjectNode } from "@/lib/api/learner-types";
import {
  findSubjectNode,
  flattenSubjectTree,
  learnerSubjectLabel,
  topLevelSubjectId,
} from "./subjects";

function subject(
  subjectId: number,
  subjectName: string,
  children: LearnerSubjectNode[] = [],
  displayName = subjectName,
): LearnerSubjectNode {
  return {
    subject_id: subjectId,
    subject_code: String(subjectId),
    subject_name: subjectName,
    display_name: displayName,
    product_code: "postgraduate",
    parent_id: null,
    level: 0,
    path: String(subjectId),
    sort_order: subjectId,
    children,
  };
}

const tree = [
  subject(1, "计算机综合", [
    subject(101, "数据结构"),
    subject(102, "操作系统"),
  ]),
  subject(2, "数学"),
];

describe("learner subjects", () => {
  it("flattens the tree in pre-order with depth", () => {
    expect(
      flattenSubjectTree(tree).map(({ node, depth }) => [
        node.subject_id,
        depth,
      ]),
    ).toEqual([
      [1, 0],
      [101, 1],
      [102, 1],
      [2, 0],
    ]);
  });

  it("prefers the display name and falls back safely", () => {
    expect(learnerSubjectLabel(subject(3, "英语", [], "考研英语"))).toBe(
      "考研英语",
    );
    expect(learnerSubjectLabel(subject(4, "政治", [], ""))).toBe("政治");
  });

  it("resolves the top-level subject and finds nested nodes", () => {
    expect(topLevelSubjectId(tree, 101)).toBe(1);
    expect(topLevelSubjectId(tree, 2)).toBe(2);
    expect(topLevelSubjectId(tree, 999)).toBeNull();
    expect(findSubjectNode(tree, 101)?.subject_name).toBe("数据结构");
    expect(findSubjectNode(tree, 999)).toBeNull();
  });
});
