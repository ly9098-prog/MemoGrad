import { describe, expect, it } from "vitest";
import {
  areaPathFromPoints,
  clamp,
  formatCompactNumber,
  linePathFromPoints,
  niceScale,
  scaleFromBounds,
  toFiniteNumber,
} from "./geometry";

describe("chart geometry", () => {
  it("keeps smoothed values inside each adjacent pair, including flat segments and sharp reversals", () => {
    const points = [140, 140, 0, 140, 139, 60, 60].map((value, index) => ({ x: index * 60, y: value }));
    const curves = linePathFromPoints(points, "smooth").split(" C").slice(1);
    expect(curves).toHaveLength(points.length - 1);
    curves.forEach((curve, index) => {
      const coordinates = curve.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
      expect(coordinates.slice(4)).toEqual([points[index + 1].x, points[index + 1].y]);
      for (let step = 0; step <= 20; step += 1) {
        const progress = step / 20;
        const remaining = 1 - progress;
        const value = remaining ** 3 * points[index].y
          + 3 * remaining ** 2 * progress * coordinates[1]
          + 3 * remaining * progress ** 2 * coordinates[3]
          + progress ** 3 * points[index + 1].y;
        expect(value).toBeGreaterThanOrEqual(Math.min(points[index].y, points[index + 1].y) - 0.01);
        expect(value).toBeLessThanOrEqual(Math.max(points[index].y, points[index + 1].y) + 0.01);
      }
    });
  });

  it("draws straight segments when the caller asks for linear interpolation", () => {
    const path = linePathFromPoints(
      [{ x: 0, y: 10 }, { x: 10, y: 20 }, { x: 20, y: 5 }],
      "linear",
    );
    expect(path).toBe("M0,10 L10,20 L20,5");
    expect(path).not.toContain("C");
  });

  it("splits both the curve and fill at missing samples and never fills an isolated day", () => {
    const points = [
      { x: 0, y: 10 }, { x: 10, y: 20 }, { x: 20, y: null },
      { x: 30, y: 15 }, { x: 40, y: 25 }, { x: 50, y: null }, { x: 60, y: 12 },
    ];
    const line = linePathFromPoints(points);
    const area = areaPathFromPoints(points, 100);
    expect(line.match(/M/g)).toHaveLength(3);
    expect(area.match(/M/g)).toHaveLength(2);
    expect(area.match(/Z/g)).toHaveLength(2);
    expect(line).not.toMatch(/NaN|Infinity/);
    expect(areaPathFromPoints([{ x: 1, y: 0 }], 100)).toBe("");
    expect(linePathFromPoints([])).toBe("");
  });

  it("keeps zero series flat instead of inventing visible fluctuations", () => {
    const path = linePathFromPoints([0, 1, 2, 3].map((index) => ({ x: index * 30, y: 100 })));
    const verticalCoordinates = path.match(/,-?\d+(?:\.\d+)?/g)!.map((value) => Number(value.slice(1)));
    expect(verticalCoordinates.every((value) => value === 100)).toBe(true);
  });

  it.each([0, 1, 7, 8, 62, 88, 12345])("provides an integer zero-based count scale covering %s", (peak) => {
    const scale = niceScale(0, peak);
    expect(scale.max).toBeGreaterThan(peak === 0 ? 0 : peak);
    expect(scale.ticks[0]).toBe(0);
    expect(scale.ticks.at(-1)).toBe(scale.max);
    expect(scale.ticks.every(Number.isInteger)).toBe(true);
    expect(scale.ticks.length).toBeLessThanOrEqual(6);
  });

  it("preserves sub-second latency precision on its own zero-based scale", () => {
    const scale = niceScale(0, 0.035, 4, { integer: false });
    expect(scale.max).toBeGreaterThan(0.035);
    expect(scale.max).toBeLessThan(0.1);
    expect(scale.ticks[0]).toBe(0);
    expect(scale.ticks.some((value) => !Number.isInteger(value))).toBe(true);
  });

  it("keeps exact percentage bounds instead of widening the axis", () => {
    expect(scaleFromBounds(0, 100, 4)).toEqual({
      min: 0,
      max: 100,
      ticks: [0, 25, 50, 75, 100],
    });
  });

  it("keeps sub-cent scales distinct instead of rounding every tick to zero", () => {
    const scale = niceScale(0, 0.003, 4, { integer: false });
    expect(scale.max).toBeGreaterThan(0.003);
    expect(scale.ticks[1]).toBeGreaterThan(0);
    expect(new Set(scale.ticks).size).toBe(scale.ticks.length);

    const bounds = scaleFromBounds(0, 0.003, 4);
    expect(bounds.ticks.at(-1)).toBe(0.003);
    expect(new Set(bounds.ticks).size).toBe(bounds.ticks.length);
  });

  it("handles invalid samples and compact labels without emitting NaN", () => {
    expect(toFiniteNumber(Number.NaN)).toBeNull();
    expect(toFiniteNumber("12")).toBeNull();
    expect(toFiniteNumber(12)).toBe(12);
    expect(clamp(12, 0, 10)).toBe(10);
    expect(formatCompactNumber(Number.POSITIVE_INFINITY)).toBe("—");
    expect(formatCompactNumber(1234)).not.toBe("");
  });
});
