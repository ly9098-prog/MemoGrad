import { describe, expect, it } from "vitest";
import { mapCanvasArea } from "./geometry";

describe("welcome hotspot geometry", () => {
  it("maps canvas-local areas through the scene 3 offset and scale", () => {
    // 1280×800 第四幕实测：画布局部 (100,200) 实际绘制在舞台坐标 (132,324)，
    // 即画布盒相对舞台偏移 (32,124)，缩放约 0.94（1203/1280、626/666）。
    const canvas = { left: 32, top: 124, width: 1203, height: 626 };
    const stage = { left: 0, top: 0, width: 1280, height: 800 };
    const mapped = mapCanvasArea(
      { left: 100, top: 200, width: 200, height: 100 },
      canvas, stage, { width: 1280, height: 666 },
    );
    expect(mapped.left).toBeCloseTo(32 + 100 * (1203 / 1280), 5);
    expect(mapped.top).toBeCloseTo(124 + 200 * (626 / 666), 5);
    expect(mapped.width).toBeCloseTo(200 * (1203 / 1280), 5);
    expect(mapped.height).toBeCloseTo(100 * (626 / 666), 5);
  });

  it("keeps the old raw-coordinate bug measurable", () => {
    const canvas = { left: 32, top: 124, width: 1203, height: 626 };
    const stage = { left: 0, top: 0, width: 1280, height: 800 };
    const area = { left: 100, top: 200, width: 200, height: 100 };
    const mapped = mapCanvasArea(area, canvas, stage, { width: 1280, height: 666 });
    // 修复前直接使用画布局部坐标，热点比画面高约 124px、左约 32px。
    expect(mapped.top - area.top).toBeGreaterThan(100);
    expect(mapped.left - area.left).toBeGreaterThan(25);
  });

  it("leaves areas untouched when the canvas exactly covers the stage", () => {
    const box = { left: 0, top: 0, width: 1280, height: 800 };
    const area = { left: 40, top: 60, width: 120, height: 90 };
    expect(mapCanvasArea(area, box, box, { width: 1280, height: 800 })).toEqual(area);
  });
});
