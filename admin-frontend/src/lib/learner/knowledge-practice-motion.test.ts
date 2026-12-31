import { describe, expect, it } from "vitest";
import {
  calculateKnowledgeRowFlips,
  nextKnowledgePracticeSort,
  shouldAnimateKnowledgeHeight,
} from "./knowledge-practice-motion";

describe("knowledge practice motion", () => {
  it("computes keyed FLIP offsets for moved rows and ignores new or stationary rows", () => {
    const previous = new Map([["1", 100], ["2", 200], ["3", 300]]);
    const current = [
      { key: "3", top: 100 },
      { key: "1", top: 200 },
      { key: "2", top: 300 },
      { key: "4", top: 400 },
    ];
    expect(calculateKnowledgeRowFlips(previous, current, false)).toEqual([
      { key: "3", delta: 200 },
      { key: "1", delta: -100 },
      { key: "2", delta: -100 },
    ]);
  });

  it("skips every FLIP animation when reduced motion is enabled", () => {
    const previous = new Map([["1", 100]]);
    expect(calculateKnowledgeRowFlips(previous, [{ key: "1", top: 220 }], true)).toEqual([]);
  });

  it("animates height only between meaningful, non-reduced-motion sizes", () => {
    expect(shouldAnimateKnowledgeHeight(200, 320, false)).toBe(true);
    expect(shouldAnimateKnowledgeHeight(200, 200.2, false)).toBe(false);
    expect(shouldAnimateKnowledgeHeight(null, 320, false)).toBe(false);
    expect(shouldAnimateKnowledgeHeight(200, 320, true)).toBe(false);
  });

  it("toggles between outline and question-count sorting", () => {
    expect(nextKnowledgePracticeSort("outline")).toBe("questions");
    expect(nextKnowledgePracticeSort("questions")).toBe("outline");
  });
});
