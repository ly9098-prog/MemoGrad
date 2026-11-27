import { describe, expect, it } from "vitest";
import {
  chartIndexFromPointer,
  chartKeyboardIndex,
  chartTickAnchor,
  clampTooltipLeft,
} from "./chart-line-model";

describe("chart interaction model", () => {
  it("moves the keyboard cursor from either end without leaving the series", () => {
    expect(chartKeyboardIndex("ArrowRight", null, 7)).toBe(0);
    expect(chartKeyboardIndex("ArrowLeft", null, 7)).toBe(6);
    expect(chartKeyboardIndex("ArrowRight", 6, 7)).toBe(6);
    expect(chartKeyboardIndex("ArrowLeft", 0, 7)).toBe(0);
    expect(chartKeyboardIndex("Home", 4, 7)).toBe(0);
    expect(chartKeyboardIndex("End", 1, 7)).toBe(6);
    expect(chartKeyboardIndex("Escape", 3, 7)).toBeNull();
    expect(chartKeyboardIndex("Enter", 3, 7)).toBeUndefined();
    expect(chartKeyboardIndex("ArrowRight", null, 0)).toBeNull();
  });

  it("recovers a stale out-of-range cursor after the window shrinks", () => {
    expect(chartKeyboardIndex("ArrowLeft", 24, 7)).toBe(6);
    expect(chartKeyboardIndex("ArrowRight", 24, 7)).toBe(6);
  });

  it("maps a pointer position to the nearest day and clamps outside the plot", () => {
    expect(chartIndexFromPointer(0, 40, 600, 7)).toBe(0);
    expect(chartIndexFromPointer(40, 40, 600, 7)).toBe(0);
    expect(chartIndexFromPointer(340, 40, 600, 7)).toBe(3);
    expect(chartIndexFromPointer(640, 40, 600, 7)).toBe(6);
    expect(chartIndexFromPointer(9999, 40, 600, 7)).toBe(6);
    expect(chartIndexFromPointer(-100, 40, 600, 7)).toBe(0);
    expect(chartIndexFromPointer(9999, 40, 600, 1)).toBe(0);
  });

  it("centers a single x label and pins window edges", () => {
    expect(chartTickAnchor(0, 1)).toBe("middle");
    expect(chartTickAnchor(0, 7)).toBe("start");
    expect(chartTickAnchor(6, 7)).toBe("end");
    expect(chartTickAnchor(3, 7)).toBe("middle");
  });

  it("keeps the tooltip inside narrow and normal chart widths", () => {
    expect(clampTooltipLeft(5, 300, 184)).toBe(100);
    expect(clampTooltipLeft(250, 300, 184)).toBe(200);
    expect(clampTooltipLeft(100, 100, 184)).toBe(50);
    expect(clampTooltipLeft(0, 100, 184)).toBe(50);
  });
});
