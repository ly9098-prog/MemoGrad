import { createRafDriver, getProject, types } from "@theatre/core";
import { describe, expect, it, vi } from "vitest";
import { handWeights, laughPose, stanceWeights } from "./frog";
import { bindPlayback, createRunPace } from "./playback";
import { bindReactions } from "./reactions";
import { bindScore } from "./score";
import {
  chapterTimes, endTime, nearestStop, nextStop, playbackRange, sceneDestination, screens, screenTimes, scrollPosition,
} from "./timeline";
import state from "./welcome.theatre.json";

describe("welcome timeline", () => {
  it("excludes hidden time, waits for the runner, and lets manual navigation interrupt a wait", async () => {
    const project = getProject("MemoGrad Resource Gates", { state });
    await project.ready;
    const score = bindScore(project, types);
    const controller = new AbortController();
    const stage = Object.assign(new EventTarget(), {
      offsetHeight: 5500, getBoundingClientRect: () => ({ top: 0 }),
    }) as HTMLElement;
    const page = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal("window", Object.assign(new EventTarget(), { scrollTo: vi.fn() }));
    vi.stubGlobal("document", page);
    vi.stubGlobal("navigator", { platform: "Linux", userAgent: "Chromium" });
    vi.stubGlobal("location", { hash: "" });
    vi.stubGlobal("scrollY", 0);
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    try {
      let runnerReady = false;
      const controls = bindPlayback(stage, { clientHeight: 1000 } as HTMLCanvasElement, score,
        createRafDriver({ name: "Resource test" }), {} as HTMLAudioElement, vi.fn(), controller.signal, vi.fn(),
        { state: "ready" }, time => time === chapterTimes[2] && runnerReady ? "ready" : "loading", chapterTimes[0]);
      controls.toggle();
      const tick = (now: number) => {
        clock.mockReturnValue(now);
        controls.tick(now, .1);
      };
      tick(2800);
      const before = score.sequence.position;
      page.hidden = true;
      page.dispatchEvent(new Event("visibilitychange"));
      tick(7000);
      page.hidden = false;
      page.dispatchEvent(new Event("visibilitychange"));
      tick(11600);
      expect(score.sequence.position).toBe(before);
      tick(14200);
      await vi.waitFor(() => expect(controls.destination()).toBe(chapterTimes[2]));
      page.hidden = true;
      page.dispatchEvent(new Event("visibilitychange"));
      page.hidden = false;
      page.dispatchEvent(new Event("visibilitychange"));
      tick(24200);
      tick(24500);
      expect(score.sequence.position).toBe(chapterTimes[1]);
      runnerReady = true;
      tick(24600);
      tick(24735);
      expect(score.sequence.position).toBeCloseTo(6.00025, 5);
      tick(30000);
      await vi.waitFor(() => expect(controls.destination()).toBe(chapterTimes[3]));
      tick(38100);
      tick(38600);
      expect(score.sequence.position).toBeGreaterThan(chapterTimes[2]);
      tick(43500);
      await vi.waitFor(() => expect(controls.destination()).toBe(screenTimes[1]));
      controls.goTo(chapterTimes[0]);
      expect(controls.destination()).toBe(chapterTimes[0]);
      tick(43600);
      expect(score.sequence.position).toBeLessThan(chapterTimes[3]);
    } finally {
      controller.abort();
      clock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it.each([[5.9933, 6, 10], [6.0067, 6, 10], [9.9933, 10, 14], [10.0067, 10, 14],
    [13.9933, 14, 16], [14.0067, 14, 16], [15.9933, 16, 18], [16.0067, 16, 18]])(
    "uses one wait budget near position %s and proceeds from %s to %s", async (position, settled, target) => {
    const project = getProject("MemoGrad Fractional " + String(position), { state });
    await project.ready;
    const score = bindScore(project, types);
    const controller = new AbortController();
    vi.stubGlobal("window", Object.assign(new EventTarget(), { scrollTo: vi.fn() }));
    vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
    vi.stubGlobal("navigator", { userAgent: "Chromium", platform: "Linux" });
    vi.stubGlobal("location", { hash: "" });
    vi.stubGlobal("scrollY", 0);
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    try {
      const controls = bindPlayback(Object.assign(new EventTarget(), {
        offsetHeight: 5500, getBoundingClientRect: () => ({ top: 0 }),
      }) as HTMLElement, { clientHeight: 1000 } as HTMLCanvasElement, score,
      createRafDriver(), {} as HTMLAudioElement, vi.fn(), controller.signal, vi.fn(), { state: "ready" }, () => "loading", position);
      controls.toggle();
      const tick = (now: number) => {
        clock.mockReturnValue(now);
        controls.tick(now, .1);
      };
      tick(2000);
      expect(score.sequence.position).toBe(settled);
      expect(controls.destination()).toBe(target);
      expect(controls.current()).toBe(settled);
      expect(controls.moving()).toBe(false);
      tick(8100);
      tick(8300);
      expect(score.sequence.position).toBeGreaterThan(settled);
      tick(13500);
      await vi.waitFor(() => expect(controls.current()).toBe(target));
      expect(score.read().scenery.caption).toBe(1);
    } finally {
      controller.abort();
      clock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it.each([[6.02, 10], [7.1, 10], [8, 10], [12, 14], [15, 16], [17, 18]])(
    "finishes a transition from %s before waiting at the complete frame %s", async (position, target) => {
      const project = getProject("MemoGrad Midflight " + String(position), { state });
      await project.ready;
      const score = bindScore(project, types);
      const controller = new AbortController();
      vi.stubGlobal("window", Object.assign(new EventTarget(), { scrollTo: vi.fn() }));
      vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
      vi.stubGlobal("navigator", { userAgent: "Chromium", platform: "Linux" });
      vi.stubGlobal("location", { hash: "" });
      vi.stubGlobal("scrollY", 0);
      try {
        const controls = bindPlayback(Object.assign(new EventTarget(), {
          offsetHeight: 5500, getBoundingClientRect: () => ({ top: 0 }),
        }) as HTMLElement, { clientHeight: 1000 } as HTMLCanvasElement, score,
        createRafDriver(), {} as HTMLAudioElement, vi.fn(), controller.signal, vi.fn(), { state: "ready" }, () => "loading", position);
        controls.toggle();
        expect(controls.moving()).toBe(true);
        expect(controls.destination()).toBe(target);
        controls.tick(performance.now() + 5400, .1);
        await vi.waitFor(() => expect(controls.current()).toBe(target));
        expect(score.sequence.position).toBe(target);
        expect(score.read().scenery.caption).toBe(1);
        expect(controls.moving()).toBe(false);
      } finally {
        controller.abort();
        vi.unstubAllGlobals();
      }
    });

  it("keeps small native scroll offsets on the desk until the first chapter midpoint", () => {
    for (const offset of [0, 8, 40, 399]) {
      expect(sceneDestination(scrollPosition(offset, 3600)!)).toBe("desk");
    }
    expect(sceneDestination(scrollPosition(400, 3600)!)).toBe("poses");
    expect(sceneDestination(chapterTimes[1])).toBe("poses");
  });

  it.each(["iPad", "Firefox Android"].flatMap(device =>
    ["stage", "link", "control"].map(origin => ({ device, origin })),
  ))("completes swipes from $origin despite delayed scroll events on $device", async ({ device, origin }) => {
    const project = getProject("Swipe " + device + origin, { state });
    await project.ready;
    const score = bindScore(project, types);
    const controller = new AbortController();
    const stage = Object.assign(new EventTarget(), {
      offsetHeight: 5500, getBoundingClientRect: () => ({ top: -scrollY }),
    }) as HTMLElement;
    const viewport = Object.assign(new EventTarget(), {
      scrollTo: vi.fn(), matchMedia: () => ({ matches: device === "Firefox Android" }),
    });
    vi.stubGlobal("window", viewport);
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("Element", class {});
    vi.stubGlobal("navigator", device === "iPad"
      ? { platform: "MacIntel", maxTouchPoints: 5, userAgent: "Macintosh" }
      : { platform: "Linux", maxTouchPoints: 0, userAgent: "Android Firefox" });
    vi.stubGlobal("location", { hash: "#subjects" });
    vi.stubGlobal("scrollY", 1000);
    try {
      const onPlaying = vi.fn();
      const controls = bindPlayback(stage, { clientHeight: 1000 } as HTMLCanvasElement, score,
        createRafDriver({ name: "Tablet" }), {} as HTMLAudioElement, onPlaying, controller.signal, vi.fn(), { state: "ready" });
      controls.toggle();
      expect(sceneDestination(controls.destination())).toBe("runner");
      vi.stubGlobal("scrollY", 1030);
      viewport.dispatchEvent(new Event("scroll"));
      expect(onPlaying).toHaveBeenLastCalledWith(true);
      controls.toggle();
      expect(onPlaying).toHaveBeenLastCalledWith(false);
      const touchTarget = origin === "stage" ? stage : Object.assign(new Element(), {
        closest: (selector: string) => selector.split(",").map(part => part.trim())
          .includes(origin === "link" ? "a" : "[data-controls] button") ? stage : null,
      });
      const touch = (type: string, clientY: number, clientX = 100) => {
        const event = Object.assign(new Event(type, { cancelable: true }), { touches: [{ clientX, clientY }] });
        Object.defineProperty(event, "target", { value: touchTarget });
        return stage.dispatchEvent(event);
      };
      touch("touchstart", 400);
      touch("touchmove", 390);
      touch("touchend", 390);
      expect(onPlaying).toHaveBeenCalledTimes(2);
      touch("touchstart", 400);
      touch("touchmove", 391, 118);
      expect(touch("touchmove", 360, 118)).toBe(false);
      touch("touchmove", 240, 118);
      touch("touchend", 240, 118);
      expect(sceneDestination(controls.destination())).toBe("runner");
      viewport.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerType: "touch" }));
      viewport.dispatchEvent(new Event("touchstart"));
      viewport.dispatchEvent(new Event("scroll"));
      expect(onPlaying).toHaveBeenLastCalledWith(true);
      controls.tick(performance.now() + 2300, .1);
      expect(score.sequence.position).toBe(chapterTimes[2]);
      touch("touchstart", 240);
      expect(touch("touchmove", 320)).toBe(false);
      touch("touchend", 320);
      viewport.dispatchEvent(new Event("scroll"));
      controls.tick(performance.now() + 4000, .1);
      expect(score.sequence.position).toBe(chapterTimes[1]);
      touch("touchstart", 400);
      touch("touchmove", 240);
      touch("touchend", 240);
      touch("touchstart", 400);
      touch("touchmove", 240);
      touch("touchend", 240);
      expect(controls.destination()).toBe(chapterTimes[3]);
      touch("touchstart", 240);
      touch("touchmove", 400);
      touch("touchend", 400);
      expect(controls.destination()).toBe(chapterTimes[2]);
      controls.goTo(chapterTimes[3]);
      expect(sceneDestination(controls.destination())).toBe("phone");
      controls.goTo(chapterTimes[0]);
      expect(sceneDestination(controls.destination())).toBe("desk");
    } finally {
      controller.abort();
      vi.unstubAllGlobals();
    }
  });

  it("bounds the touch tour's runway wait and keeps manual swipes immediate", async () => {
    const project = getProject("MemoGrad Touch Runway", { state });
    await project.ready;
    const score = bindScore(project, types);
    const controller = new AbortController();
    const stage = Object.assign(new EventTarget(), {
      offsetHeight: 5500, getBoundingClientRect: () => ({ top: -scrollY }),
    }) as HTMLElement;
    vi.stubGlobal("window", Object.assign(new EventTarget(), { scrollTo: vi.fn(), matchMedia: () => ({ matches: true }) }));
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("navigator", { platform: "Linux", maxTouchPoints: 5, userAgent: "Android Firefox" });
    vi.stubGlobal("location", { hash: "#subjects" });
    vi.stubGlobal("scrollY", 1000);
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    try {
      const controls = bindPlayback(stage, { clientHeight: 1000 } as HTMLCanvasElement, score,
        createRafDriver(), {} as HTMLAudioElement, vi.fn(), controller.signal, vi.fn(), { state: "loading" }, () => "loading");
      const tick = (now: number) => {
        clock.mockReturnValue(now);
        controls.tick(now, .1);
      };
      controls.toggle();
      expect(controls.touring()).toBe(true);
      tick(1100);
      Object.assign(document, { hidden: true });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.assign(document, { hidden: false });
      tick(6100);
      expect(controls.current()).toBe(chapterTimes[1]);
      tick(6200);
      tick(6470);
      expect(score.sequence.position).toBeCloseTo(6.002, 4);
      tick(7550);
      expect(score.sequence.position).toBeCloseTo(6.25);
      Object.assign(document, { hidden: true });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.assign(document, { hidden: false });
      tick(12550);
      expect(score.sequence.position).toBeCloseTo(6.25);
      tick(15250);
      expect(score.sequence.position).toBeCloseTo(9.75);
      controls.goTo(chapterTimes[1]);
      expect(controls.touring()).toBe(false);
      tick(17450);
      expect(score.sequence.position).toBe(chapterTimes[1]);
      controls.goTo(chapterTimes[2]);
      expect(controls.moving()).toBe(true);
      tick(19750);
      expect(score.sequence.position).toBe(chapterTimes[2]);
    } finally {
      controller.abort();
      clock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("ignores restored offsets until the stage expands and keeps the normal scroll range", () => {
    expect(scrollPosition(784, 0)).toBeNull();
    expect(scrollPosition(1600, -1)).toBeNull();
    expect(scrollPosition(0, 3600)).toBe(chapterTimes[0]);
    expect(scrollPosition(800, 3600)).toBe(chapterTimes[1]);
    expect(scrollPosition(3601, 3600)).toBe(endTime);
  });

  it("steps through scenes and phone screens in both directions despite subpixel scrolling", () => {
    const stops = [2, 6, 10, 14, 16, 18, 20];
    stops.forEach((time, index) => {
      expect(nextStop(time - .003, 1)).toBe(stops[index + 1]);
      expect(nextStop(time + .003, -1)).toBe(stops[index - 1]);
    });
  });

  it("finds the nearest stop regardless of distance", () => {
    expect(nearestStop(2.1)).toBe(2);
    expect(nearestStop(5.6)).toBe(6);
    expect(nearestStop(12.4)).toBe(14);
    expect(nearestStop(19.6)).toBe(20);
  });

  it("does not snap back when native scroll leaves the pinned journey range", async () => {
    const project = getProject("MemoGrad Unpinned Scroll", { state });
    await project.ready;
    const score = bindScore(project, types);
    const controller = new AbortController();
    const stage = Object.assign(new EventTarget(), {
      offsetHeight: 4400, getBoundingClientRect: () => ({ top: -scrollY }),
    }) as HTMLElement;
    const viewport = Object.assign(new EventTarget(), {
      scrollTo: vi.fn(), matchMedia: () => ({ matches: false }),
    });
    vi.useFakeTimers();
    vi.stubGlobal("window", viewport);
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("Element", class {});
    vi.stubGlobal("navigator", { platform: "Linux", maxTouchPoints: 0, userAgent: "Chrome" });
    vi.stubGlobal("location", { hash: "" });
    vi.stubGlobal("scrollY", 0);
    try {
      const surface = { clientHeight: 666, closest: () => ({ clientHeight: 800 }) };
      const controls = bindPlayback(stage, surface as unknown as HTMLCanvasElement, score,
        createRafDriver({ name: "Unpinned scroll" }), {} as HTMLAudioElement, vi.fn(), controller.signal, vi.fn(), { state: "ready" });
      for (let step = 0; step < 100; step++) controls.tick(step * 16, .016);
      // 旅程高 4400、舞台高 800，钉住区间到 3600 为止；滚到仍在视口内的 3700 不应被吸回。
      vi.stubGlobal("scrollY", 3700);
      viewport.dispatchEvent(new Event("scroll"));
      for (let step = 0; step < 240; step++) controls.tick(5000 + step * 16, .016);
      vi.advanceTimersByTime(1000);
      expect(viewport.scrollTo).not.toHaveBeenCalled();
      expect(score.sequence.position).toBeLessThan(endTime);
    } finally {
      controller.abort();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("keeps one scroll-to-time mapping when scene 3 shrinks the canvas", async () => {
    const project = getProject("MemoGrad Canvas Shrink", { state });
    await project.ready;
    const score = bindScore(project, types);
    const controller = new AbortController();
    const stage = Object.assign(new EventTarget(), {
      offsetHeight: 4400, getBoundingClientRect: () => ({ top: -scrollY }),
    }) as HTMLElement;
    const viewport = Object.assign(new EventTarget(), {
      scrollTo: vi.fn(), matchMedia: () => ({ matches: false }),
    });
    vi.useFakeTimers();
    vi.stubGlobal("window", viewport);
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("Element", class {});
    vi.stubGlobal("navigator", { platform: "Linux", maxTouchPoints: 0, userAgent: "Chrome" });
    vi.stubGlobal("location", { hash: "" });
    vi.stubGlobal("scrollY", 0);
    try {
      const surface = { clientHeight: 800, closest: () => ({ clientHeight: 800 }) };
      const controls = bindPlayback(stage, surface as unknown as HTMLCanvasElement, score,
        createRafDriver({ name: "Canvas shrink" }), {} as HTMLAudioElement, vi.fn(), controller.signal, vi.fn(), { state: "ready" });
      vi.stubGlobal("scrollY", 2000);
      viewport.dispatchEvent(new Event("scroll"));
      for (let step = 0; step < 240; step++) controls.tick(1000 + step * 16, .016);
      const before = score.sequence.position;
      expect(before).toBeCloseTo(scrollPosition(2000, 3600)!, 3);
      // 第四幕把画布缩到 800-134：若用画布高度换算，同一滚动位置会退回上一场并来回跳变。
      surface.clientHeight = 666;
      viewport.dispatchEvent(new Event("scroll"));
      for (let step = 0; step < 240; step++) controls.tick(6000 + step * 16, .016);
      expect(score.sequence.position).toBeCloseTo(before, 3);
    } finally {
      controller.abort();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("keeps continuous downward scrolling monotonic across the pin boundary", async () => {
    const project = getProject("MemoGrad Continuous Wheel", { state });
    await project.ready;
    const score = bindScore(project, types);
    const controller = new AbortController();
    const stage = Object.assign(new EventTarget(), {
      offsetHeight: 4400, getBoundingClientRect: () => ({ top: -scrollY }),
    }) as HTMLElement;
    const viewport = Object.assign(new EventTarget(), {
      scrollTo: vi.fn(), matchMedia: () => ({ matches: false }),
    });
    vi.useFakeTimers();
    vi.stubGlobal("window", viewport);
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("Element", class {});
    vi.stubGlobal("navigator", { platform: "Linux", maxTouchPoints: 0, userAgent: "Chrome" });
    vi.stubGlobal("location", { hash: "" });
    vi.stubGlobal("scrollY", 0);
    try {
      const surface = { clientHeight: 666, closest: () => ({ clientHeight: 800 }) };
      const controls = bindPlayback(stage, surface as unknown as HTMLCanvasElement, score,
        createRafDriver({ name: "Continuous wheel" }), {} as HTMLAudioElement, vi.fn(), controller.signal, vi.fn(), { state: "ready" });
      let now = 0;
      const positions: number[] = [];
      for (let offset = 3400; offset <= 4700; offset += 50) {
        vi.stubGlobal("scrollY", offset);
        viewport.dispatchEvent(new Event("scroll"));
        for (let step = 0; step < 30; step++) { now += 16; controls.tick(now, .016); }
        vi.advanceTimersByTime(400);
        positions.push(score.sequence.position);
      }
      for (let index = 1; index < positions.length; index++) {
        expect(positions[index]).toBeGreaterThanOrEqual(positions[index - 1] - 1e-6);
      }
      expect(viewport.scrollTo).not.toHaveBeenCalled();
    } finally {
      controller.abort();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("reads the pinned range from the annotated stage instead of the canvas height", async () => {
    const markedProject = getProject("MemoGrad Stage Marker On", { state });
    const fallbackProject = getProject("MemoGrad Stage Marker Off", { state });
    await Promise.all([markedProject.ready, fallbackProject.ready]);
    const markedScore = bindScore(markedProject, types);
    const fallbackScore = bindScore(fallbackProject, types);
    const stage = Object.assign(new EventTarget(), {
      offsetHeight: 4400, getBoundingClientRect: () => ({ top: -scrollY }),
    }) as HTMLElement;
    const viewport = Object.assign(new EventTarget(), {
      scrollTo: vi.fn(), matchMedia: () => ({ matches: false }),
    });
    vi.useFakeTimers();
    vi.stubGlobal("window", viewport);
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("Element", class {});
    vi.stubGlobal("navigator", { platform: "Linux", maxTouchPoints: 0, userAgent: "Chrome" });
    vi.stubGlobal("location", { hash: "" });
    vi.stubGlobal("scrollY", 0);
    try {
      // 同一画布高度 666，仅舞台标记不同：带标记 travel=3600（3700 在钉住区外），无标记回退 3734（3700 仍在区内）。
      const run = (score: ReturnType<typeof bindScore>, marker: boolean, name: string) => {
        const controller = new AbortController();
        const surface = {
          clientHeight: 666,
          closest: (selector: string) => marker && selector === "[data-welcome-stage]" ? { clientHeight: 800 } : null,
        };
        const controls = bindPlayback(stage, surface as unknown as HTMLCanvasElement, score,
          createRafDriver({ name }), {} as HTMLAudioElement, vi.fn(), controller.signal, vi.fn(), { state: "ready" });
        vi.stubGlobal("scrollY", 3700);
        viewport.dispatchEvent(new Event("scroll"));
        for (let step = 0; step < 90; step++) controls.tick(1000 + step * 16, .016);
        const position = score.sequence.position;
        controller.abort();
        return position;
      };
      const marked = run(markedScore, true, "Stage marker on");
      const fallback = run(fallbackScore, false, "Stage marker off");
      expect(fallback).toBeCloseTo(scrollPosition(3700, 3734)!, 1);
      expect(marked).toBeLessThan(fallback - 1);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("lets a scroll below the pinned range interrupt the running tour", async () => {
    const project = getProject("MemoGrad Scroll Interrupt", { state });
    await project.ready;
    const score = bindScore(project, types);
    const controller = new AbortController();
    const stage = Object.assign(new EventTarget(), {
      offsetHeight: 4400, getBoundingClientRect: () => ({ top: -scrollY }),
    }) as HTMLElement;
    const viewport = Object.assign(new EventTarget(), {
      scrollTo: vi.fn(), matchMedia: () => ({ matches: false }),
    });
    const onPlaying = vi.fn();
    vi.useFakeTimers();
    vi.stubGlobal("window", viewport);
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("Element", class {});
    vi.stubGlobal("navigator", { platform: "Linux", maxTouchPoints: 0, userAgent: "Chrome" });
    vi.stubGlobal("location", { hash: "" });
    vi.stubGlobal("scrollY", 0);
    try {
      const surface = { clientHeight: 666, closest: () => ({ clientHeight: 800 }) };
      const controls = bindPlayback(stage, surface as unknown as HTMLCanvasElement, score,
        createRafDriver({ name: "Scroll interrupt" }), {} as HTMLAudioElement, onPlaying, controller.signal, vi.fn(), { state: "ready" });
      for (let step = 0; step < 100; step++) controls.tick(step * 16, .016);
      controls.toggle();
      expect(controls.touring()).toBe(true);
      controls.tick(2000, .016);
      const frozen = score.sequence.position;
      // 钉住区间到 3600 结束，3700 已是未钉住尾部。
      viewport.scrollTo.mockClear();
      vi.stubGlobal("scrollY", 3700);
      viewport.dispatchEvent(new Event("scroll"));
      expect(controls.touring()).toBe(false);
      expect(onPlaying).toHaveBeenLastCalledWith(false);
      for (let step = 0; step < 120; step++) controls.tick(3000 + step * 16, .016);
      expect(score.sequence.position).toBeCloseTo(frozen, 3);
      expect(viewport.scrollTo).not.toHaveBeenCalled();
    } finally {
      controller.abort();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("uses the same timing for numbered scenes and swipe steps", () => {
    for (const [index, start] of chapterTimes.slice(0, -1).entries()) {
      const end = chapterTimes[index + 1];
      const forward = playbackRange(start, nextStop(start, 1)!, false);
      expect(forward).toEqual(playbackRange(start, end, false));
      expect(forward).toEqual({ range: [start, end], direction: "normal", rate: (end - start) / 1.7 });
      expect(playbackRange(end, start, false)).toEqual({ ...forward, direction: "reverse" });
    }
  });

  it("retargets from the current frame and caps long jumps without speeding up continuous play", () => {
    expect(playbackRange(8.27, 6, false)).toMatchObject({ range: [6, 8.27], direction: "reverse" });
    expect(playbackRange(6, 6, false)).toBeNull();
    expect(playbackRange(2, 20, false)?.rate).toBe(18 / 3.6);
    expect(playbackRange(2, 20, true)?.rate).toBe(1);
  });

  it("lands on readable captions and the corresponding Theatre.js phone screen", async () => {
    const project = getProject("MemoGrad Timeline Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    expect(screenTimes).toHaveLength(screens.length);
    expect(screenTimes.at(-1)).toBe(endTime);
    for (const time of [...chapterTimes, ...screenTimes]) {
      score.sequence.position = time;
      const { scenery, phone } = score.read();
      expect(scenery.caption).toBe(1);
      expect(scenery.chapter).toBe(chapterTimes.indexOf(Math.min(time, screenTimes[0])));
      if (time >= screenTimes[0]) {
        expect(phone).toMatchObject({ rise: 1, screen: screenTimes.indexOf(time) });
      }
    }
  });

  it("hands off an edge-on card to the phone without a blank frame in either direction", async () => {
    const project = getProject("MemoGrad Handoff Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    for (const time of [11.999, 12.001, 11.999]) {
      score.sequence.position = time;
      const { scenery, review, phone } = score.read();
      expect(Math.round(scenery.chapter)).toBe(time < 12 ? 2 : 3);
      expect(scenery).toMatchObject({ caption: 0, room: 0 });
      expect(review).toMatchObject({ release: 1, badge: 0 });
      expect(review.spin).toBeCloseTo(Math.PI / 2, 2);
      expect(phone.turn).toBeCloseTo(-Math.PI / 2, 2);
      expect(phone.rise).toBeCloseTo(1, 3);
    }
    score.sequence.position = 10;
    expect(score.read().review.flip).toBe(1);
    score.sequence.position = 8.5;
    expect(score.read().review.flip).toBe(0);
  });

  it("keeps the run and scenery on a seamless ambient loop while the review camera holds", async () => {
    const project = getProject("MemoGrad Run Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    score.sequence.position = chapterTimes[2];
    const { camera, run } = score.read();
    expect(run).toEqual({ stride: 0, bank: 0, dip: 0 });
    for (const time of [.125, .25, .5, 2.1, 2.82, 7.5, 8]) {
      score.ambient.position = time;
      const frame = score.read();
      expect(frame.run.stride).toBeCloseTo(time * 2.5, 3);
      if (time === 2.82) expect(frame.run.dip).toBeCloseTo(.96);
      expect(frame.camera).toEqual(camera);
    }
    expect(score.read().run).toEqual({ stride: 20, bank: 0, dip: 0 });
  });

  it("distinguishes preview from repeated taps and cancels both when leaving the run", async () => {
    const project = getProject("MemoGrad Trip Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    const driver = createRafDriver({ name: "Runner" });
    const actions = bindReactions(score, driver, {} as HTMLAudioElement);
    const preview = vi.fn();
    vi.useFakeTimers();
    try {
      expect(actions.tapRunner(preview)).toBe(false);
      vi.advanceTimersByTime(430);
      expect(preview).toHaveBeenCalledOnce();
      actions.tapRunner(preview);
      actions.stop();
      actions.tapRunner(preview);
      vi.advanceTimersByTime(210);
      expect(actions.busy()).toBe(false);
      expect(actions.tapRunner(preview)).toBe(true);
      expect(actions.busy()).toBe(true);
      score.trip.position = 1.17;
      expect(actions.tapRunner(preview)).toBe(false);
      vi.advanceTimersByTime(600);
      expect(preview).toHaveBeenCalledOnce();
      expect(score.read().tumble).toMatchObject({ pose: 2, squash: 1 });
      actions.stop();
      expect(score.read().tumble).toMatchObject({ pose: 0, pitch: 0, squash: 0 });
    } finally {
      actions.stop();
      vi.useRealTimers();
    }
  });

  it("braces, rolls once and rejoins the same track without moving the chapter playhead", async () => {
    const project = getProject("MemoGrad Roll Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    score.sequence.position = chapterTimes[2];
    const initial = score.read().camera;
    for (const [time, pose] of [[.9, 1], [1.17, 2], [2.3, 3], [3.16, 4], [3.55, 5], [4, 6]]) {
      score.trip.position = time;
      expect(score.read().tumble.pose).toBeCloseTo(pose);
      expect(score.read().camera).toEqual(initial);
    }
    const finish = score.read().tumble;
    expect(finish.roll).toBeCloseTo(-2 * Math.PI);
    expect(finish).toMatchObject({ lag: 4, pitch: 0, wobble: 0, follow: 0, lift: 0, slide: 0 });
  });

  it("loops the frog and clock independently of the main camera", async () => {
    const project = getProject("MemoGrad Idle Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    score.sequence.position = 6;
    const initial = score.read();
    score.ambient.position = 2.768;
    const mid = score.read();
    expect(mid.idle.blink).toBeLessThan(.1);
    expect(mid.idle.breath).toBeGreaterThan(0);
    expect(mid.frog).toEqual(initial.frog);
    expect(mid.camera).toEqual(initial.camera);
    score.ambient.position = state.sheetsById.Ambient.sequence.length;
    const { clock, ...rest } = score.read().idle;
    expect(initial.idle).toMatchObject(rest);
    expect(clock - initial.idle.clock).toBeCloseTo(-2 * Math.PI);
  });

  it("greets without moving the camera or the ambient clock, then returns to rest", async () => {
    const project = getProject("MemoGrad Greeting Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    score.sequence.position = chapterTimes[1];
    score.ambient.position = 1;
    const initial = score.read();
    score.reaction.position = .18;
    expect(score.read().greeting.blink).toBeLessThan(.1);
    expect(score.read().greeting.stretch).toBeLessThan(0);
    score.reaction.position = .43;
    const mid = score.read();
    expect(mid.greeting.shine).toBeGreaterThan(1);
    expect(mid.greeting.tilt).toBeLessThan(-.2);
    expect(mid.camera).toEqual(initial.camera);
    expect(mid.idle).toEqual(initial.idle);
    score.reaction.position = state.sheetsById.Reaction.sequence.length;
    expect(score.read().greeting).toEqual({ ...initial.greeting, lift: 1 });
    expect(score.sequence.position).toBe(chapterTimes[1]);
  });

  it("morphs both ways between holding the belly and resting the chin", async () => {
    const project = getProject("MemoGrad Pose Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    for (const [position, belly] of [[2, 1], [4.885, .5], [6, 0], [4.885, .5], [2, 1]]) {
      score.sequence.position = position;
      expect(score.read().frog.belly).toBeCloseTo(belly, 2);
    }
  });

  it("releases the chin before crossing the arms and yields both poses to laughter", async () => {
    const project = getProject("MemoGrad Stance Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    score.sequence.position = chapterTimes[1];
    for (const [time, key] of [[0, "ponder"], [3.87, "unlock"], [5, "crossed"], [8.94, "unlock"], [12, "ponder"]] as const) {
      score.showcase.position = time;
      const { arms } = score.read().stance;
      expect(stanceWeights(arms, 1)[key]).toBeCloseTo(1);
      expect(stanceWeights(arms, 0)).toEqual({ ponder: 0, unlock: 0, weave: 0, crossed: 0, chin: 0 });
    }
    for (const arms of [.3, .62, 1.36, 1.77]) {
      const { ponder, unlock, weave, crossed } = stanceWeights(arms, .64);
      expect(ponder + unlock + weave + crossed).toBeCloseTo(.64);
      expect(ponder * crossed).toBe(0);
    }
    expect(score.sequence.position).toBe(chapterTimes[1]);
  });

  it("ramps up and coasts down without resetting the track phase or speeding up the tumble", async () => {
    const project = getProject("MemoGrad Boost Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    const pace = createRunPace();
    pace.hold(true);
    for (let tick = 0; tick < 12; tick++) pace.advance(.1);
    expect(pace.level).toBeCloseTo(.5);
    expect(pace.offset).toBeCloseTo(.48);
    for (let tick = 0; tick < 15; tick++) pace.advance(.1);
    expect(pace.level).toBe(1);
    pace.hold(false);
    pace.advance(.4);
    expect(pace.level).toBeCloseTo(.5);
    pace.advance(.4);
    expect(pace.level).toBe(0);
    pace.hold(true);
    pace.advance(.1);
    const offset = pace.offset;
    pace.stop();
    pace.advance(.3);
    score.trip.position = 1.17;
    const frame = score.read(pace.offset, pace.level);
    expect(frame.run.stride).toBeCloseTo(offset);
    expect(frame.boost).toBe(0);
    expect(frame.tumble).toEqual(score.read().tumble);
  });

  it("raises both hands to the crown, releases them and settles on the final video frame", async () => {
    const project = getProject("MemoGrad Hands Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    const arms: number[] = [];
    expect(state.sheetsById.Laughter.sequence.length).toBe(15.4);
    for (const [time, pose] of [[6.6, 0], [6.954, 1], [7.4, 2], [8.35, 2], [8.583, 1], [8.9, 0]]) {
      score.laughter.position = time;
      const { chuckle } = score.read();
      handWeights(arms, chuckle.amount, chuckle.hands);
      expect(arms[pose]).toBeCloseTo(1);
      expect(arms[0] + arms[1] + arms[2]).toBeCloseTo(1);
      expect(chuckle.jaw).toBeGreaterThan(.5);
      expect(chuckle.open).toBe(0);
    }
    score.laughter.position = 9.32;
    expect(score.read().chuckle.open).toBe(1);
    score.laughter.position = 14.05;
    expect(score.read().chuckle.jaw).toBeGreaterThan(.9);
    score.laughter.position = 15.4;
    expect(score.read().chuckle).toMatchObject({ amount: 0, hands: 0, jaw: 0, turn: 0, bend: 0 });
  });

  it("compresses at the knees, rebounds through the spine and releases all laughter offsets", async () => {
    const project = getProject("MemoGrad Posture Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    const at = (time: number) => {
      score.laughter.position = time;
      return laughPose(score.read().chuckle);
    };
    const back = at(2.14);
    const forward = at(4.45);
    expect(back.spine).toBeLessThan(0);
    expect(forward.spine).toBeGreaterThan(0);
    expect(forward.sink).toBeGreaterThan(back.sink + .25);
    expect(forward.shrug).toBeGreaterThan(back.shrug);
    expect(at(7.2).crouch).toBeGreaterThan(at(7.48).crouch);
    expect(at(7.48).squint).toBe(1);
    expect(at(9.32).squint).toBe(0);
    expect(at(15.4)).toEqual(at(0));
    expect(Object.values(at(0)).every(value => value === 0)).toBe(true);
  });

  it("keeps belly corrections within the available hand weight and off the crown", async () => {
    const project = getProject("MemoGrad Cradle Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    const arms: number[] = [];
    for (let frame = 0; frame <= 462; frame++) {
      score.laughter.position = frame / 30;
      const { chuckle } = score.read();
      const { fold, arch } = laughPose(chuckle);
      handWeights(arms, chuckle.amount, chuckle.hands);
      expect(fold * arch).toBe(0);
      expect(fold + arch).toBeLessThanOrEqual(arms[0] + 1e-6);
      if (chuckle.hands >= 1) expect(fold + arch).toBe(0);
    }
    score.laughter.position = 2.18;
    expect(laughPose(score.read().chuckle).arch).toBeGreaterThan(.95);
    score.laughter.position = 4.52;
    expect(laughPose(score.read().chuckle).fold).toBeGreaterThan(.95);
  });

  it("presses the switch, slumps and tears up without leaving the first scene", async () => {
    const project = getProject("MemoGrad Power Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    score.sequence.position = chapterTimes[0];
    const initial = score.read();
    score.power.position = .1;
    expect(score.read().pout).toMatchObject({ press: 1, slump: 0, tear: 0 });
    score.power.position = 2.56;
    expect(score.read().pout).toMatchObject({ press: 0, closeup: 1, droop: 1, tear: 1 });
    expect(score.read().pout.slump).toBeGreaterThan(.95);
    expect(score.sequence.position).toBe(chapterTimes[0]);
    score.power.position = state.sheetsById.Power.sequence.length;
    expect(score.read()).toEqual(initial);
  });

  it("ignores repeated presses, keeps the mouse independent and clears both on navigation", async () => {
    const project = getProject("MemoGrad Switch Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    const driver = createRafDriver({ name: "Power" });
    const actions = bindReactions(score, driver, {} as HTMLAudioElement);
    actions.launch();
    score.desk.position = .4;
    actions.pressPower();
    score.power.position = 2.56;
    actions.pressPower();
    expect(score.desk.position).toBe(.4);
    expect(score.power.position).toBe(2.56);
    actions.stop();
    expect(score.desk.position).toBe(0);
    expect(score.power.position).toBe(0);
    expect(actions.busy()).toBe(false);
  });

  it("laughs once per burst, rocks back and forth and stops audio on exit", async () => {
    const project = getProject("MemoGrad Laugh Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    score.sequence.position = 6;
    const driver = createRafDriver({ name: "Laugh" });
    const voice = { load: vi.fn(), play: vi.fn().mockResolvedValue(undefined), pause: vi.fn(), readyState: 0 };
    const actions = bindReactions(score, driver, voice as unknown as HTMLAudioElement);
    actions.greet(100);
    expect(voice.play).not.toHaveBeenCalled();
    actions.greet(290);
    actions.greet(330);
    expect(voice.play).toHaveBeenCalledOnce();
    score.laughter.position = 2.14;
    expect(score.read().chuckle.bend).toBeLessThan(-.4);
    expect(score.read().chuckle.jaw).toBeGreaterThan(.8);
    score.laughter.position = 4.45;
    expect(score.read().chuckle.bend).toBeGreaterThan(.3);
    actions.stop();
    expect(voice.pause).toHaveBeenCalledOnce();
    expect(score.read().chuckle).toMatchObject({ amount: 0, jaw: 0, bend: 0 });
    expect(score.sequence.position).toBe(6);
    expect(actions.busy()).toBe(false);
  });

  it("does not carry taps across scenes or play muted audio", async () => {
    const project = getProject("MemoGrad Muted Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    const driver = createRafDriver({ name: "Muted" });
    const voice = { play: vi.fn(), pause: vi.fn(), muted: true };
    const actions = bindReactions(score, driver, voice as unknown as HTMLAudioElement);
    actions.greet(0);
    actions.stop();
    actions.greet(210);
    actions.greet(1150);
    driver.tick(performance.now() + 300);
    expect(score.read().chuckle.amount).toBe(0);
    actions.greet(1360);
    driver.tick(performance.now() + 900);
    expect(score.read().chuckle.amount).toBe(1);
    expect(voice.play).not.toHaveBeenCalled();
    actions.stop();
    actions.launch();
    driver.tick(performance.now() + 1100);
    expect(score.read().comet.flash).toBe(1);
    actions.stop();
    expect(score.read().comet.flash).toBe(0);
  });

  it("redraws on timeline changes but ignores hidden idle motion and unsubscribes on teardown", async () => {
    const project = getProject("MemoGrad Driver Test", { state });
    await project.ready;
    const score = bindScore(project, types);
    const driver = createRafDriver({ name: "Test" });
    const redraw = vi.fn();
    const unsubscribe = score.subscribe(driver, redraw);
    driver.tick(0);
    redraw.mockClear();
    score.ambient.position = 1;
    driver.tick(16);
    expect(redraw).toHaveBeenCalled();
    score.sequence.position = 14;
    driver.tick(32);
    redraw.mockClear();
    score.ambient.position = 2;
    driver.tick(48);
    expect(redraw).not.toHaveBeenCalled();
    score.sequence.position = 16;
    driver.tick(64);
    expect(redraw).toHaveBeenCalled();
    unsubscribe();
    redraw.mockClear();
    score.sequence.position = 2;
    driver.tick(80);
    expect(redraw).not.toHaveBeenCalled();
  });
});
