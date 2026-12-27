import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSkylineModel } from "@/lib/skyline";
import { SkylineCanvas } from "./skyline-canvas";

const h = vi.hoisted(() => ({
  effects: [] as (() => void | (() => void))[],
  refs: [] as { current: unknown }[],
  canvas: null as unknown,
}));
vi.mock("react", async original => ({
  ...await original<typeof import("react")>(),
  useEffect: (effect: () => void | (() => void)) => { h.effects.push(effect); },
  useState: (initial: unknown) => [initial, vi.fn()],
  useRef: (current: unknown) => {
    const ref = { current: h.refs.length === 0 ? h.canvas : current };
    h.refs.push(ref);
    return ref;
  },
}));

function context() {
  return {
    setTransform: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(),
    beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(),
    fill: vi.fn(), stroke: vi.fn(), fillText: vi.fn(), measureText: () => ({ width: 20 }),
  };
}

describe("SkylineCanvas terrain cache", () => {
  let paint: ReturnType<typeof context>;
  let resize: () => void;
  let cleanup: void | (() => void);
  let canvas: { clientWidth: number; clientHeight: number; width: number; height: number };
  let frames: FrameRequestCallback[];

  beforeEach(() => {
    h.effects = []; h.refs = []; cleanup = undefined; frames = [];
    paint = context();
    canvas = Object.assign({ clientWidth: 640, clientHeight: 240, width: 0, height: 0 }, {
      getContext: () => paint, style: { opacity: "" },
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
    });
    h.canvas = canvas;
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context() }) });
    vi.stubGlobal("window", {
      devicePixelRatio: 1,
      matchMedia: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    });
    vi.stubGlobal("getComputedStyle", () => ({ fontFamily: "sans-serif" }));
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { resize = callback; }
      observe() { resize(); }
      disconnect() {}
    });
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() { this.callback([{ isIntersecting: true }]); }
      disconnect() {}
    });
    const model = buildSkylineModel([
      { date: "2026-01-01", count: 10 }, { date: "2026-01-02", count: 20 },
    ], "2026-01-01", "2026-01-02");
    SkylineCanvas({ cells: model.cells, weeks: model.weeks, peak: model.peak, ariaLabel: "test terrain" });
    cleanup = h.effects.at(-1)!();
  });

  afterEach(() => { cleanup?.(); vi.unstubAllGlobals(); });

  it("reuses terrain pixels when only the selected date changes", () => {
    const engine = h.refs[1].current as { redraw: () => void };
    expect(paint.fill).toHaveBeenCalled();
    paint.fill.mockClear(); paint.stroke.mockClear();
    h.refs[2].current = "2026-01-01";
    engine.redraw();
    h.refs[2].current = "2026-01-02";
    engine.redraw();
    expect(paint.fill).not.toHaveBeenCalled();
    expect(paint.drawImage).toHaveBeenCalledTimes(2);
    expect(paint.stroke).toHaveBeenCalledTimes(6);
  });

  it("rebuilds terrain after resize, then reuses it for another readout", () => {
    const engine = h.refs[1].current as { redraw: () => void };
    paint.fill.mockClear();
    canvas.clientWidth = 800;
    resize();
    expect(paint.fill).toHaveBeenCalled();
    expect(canvas.width).toBe(800);
    paint.fill.mockClear();
    engine.redraw();
    expect(paint.fill).not.toHaveBeenCalled();
  });

  it("invalidates projection when switching view even with reduced motion", () => {
    const engine = h.refs[1].current as { setView: (view: "2d" | "3d") => void; redraw: () => void };
    paint.fill.mockClear();
    engine.setView("2d");
    frames.shift()!(performance.now() + 40);
    expect(paint.fill).toHaveBeenCalled();
    const fills = paint.fill.mock.calls.length;
    engine.redraw();
    expect(paint.fill).toHaveBeenCalledTimes(fills);
  });
});
