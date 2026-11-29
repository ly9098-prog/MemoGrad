import { describe, expect, it } from "vitest";
import { formatKnowledgePointNames } from "./knowledge-points";

describe("formatKnowledgePointNames", () => {
  it("normalizes strings and legacy objects", () => {
    expect(
      formatKnowledgePointNames(
        ["二叉树", { name: "遍历" }, { knowledge_point: "递归" }],
        3,
      ),
    ).toBe("二叉树 · 遍历 · 递归");
  });

  it("filters empty values and respects the limit", () => {
    expect(
      formatKnowledgePointNames([{ name: "" }, null, "树", "图"], 1),
    ).toBe("树");
    expect(formatKnowledgePointNames(null)).toBe("");
    expect(formatKnowledgePointNames([], 3)).toBe("");
  });
});
