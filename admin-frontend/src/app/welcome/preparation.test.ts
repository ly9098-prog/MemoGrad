import { Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector4, type WebGLRenderer } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPreparation, prepareScene } from "./preparation";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup() {
  vi.useFakeTimers();
  const callbacks = new Map<number, IdleRequestCallback>();
  let next = 0;
  vi.stubGlobal("window", {
    requestIdleCallback: (callback: IdleRequestCallback) => { callbacks.set(++next, callback); return next; },
    cancelIdleCallback: (id: number) => callbacks.delete(id),
  });
  const controller = new AbortController();
  const preparation = createPreparation(controller.signal);
  async function idle(budget = 10) {
    const [id, callback] = callbacks.entries().next().value!;
    callbacks.delete(id);
    callback({ timeRemaining: () => budget } as IdleDeadline);
    await vi.advanceTimersByTimeAsync(251);
  }
  return { preparation, controller, callbacks, idle };
}

describe("optional GPU preparation", () => {
  it("waits through the intro and busy frames, runs one job per idle slot and stops after completion", async () => {
    const { preparation, callbacks, idle } = setup();
    const first = vi.fn();
    const second = vi.fn();
    const done = Promise.all([preparation.enqueue(first), preparation.enqueue(second)]);
    expect(callbacks.size).toBe(0);
    preparation.setActive(true);
    await idle(1);
    expect(first).not.toHaveBeenCalled();
    await idle();
    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
    await idle();
    expect(await done).toEqual([true, true]);
    expect(callbacks.size).toBe(0);
  });

  it("cancels paused and disposed scene work before it can touch the renderer", async () => {
    const { preparation, callbacks, controller } = setup();
    const render = vi.fn();
    const done = preparation.enqueue(render);
    preparation.setActive(true);
    preparation.setActive(false);
    expect(callbacks.size).toBe(0);
    controller.abort();
    expect(await done).toBe(false);
    expect(await preparation.enqueue(render)).toBe(false);
    expect(render).not.toHaveBeenCalled();
  });

  it("reserves at most one frame per interval and prepares the upcoming scene before later previews", async () => {
    const { preparation, idle, callbacks } = setup();
    const order: string[] = [];
    const later = preparation.enqueue(() => { order.push("phone"); });
    const upcoming = preparation.enqueue(() => { order.push("runner"); }, 20);
    expect(preparation.shouldYield(300)).toBe(false);
    preparation.setActive(true);
    expect(preparation.shouldYield(300)).toBe(true);
    expect(preparation.shouldYield(316)).toBe(false);
    await idle();
    expect(order).toEqual(["runner"]);
    await idle();
    await Promise.all([later, upcoming]);
    expect(callbacks.size).toBe(0);
    expect(preparation.shouldYield(1000)).toBe(false);
    expect(order).toEqual(["runner", "phone"]);
  });

  it("uses the frame budget on browsers without requestIdleCallback", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    let callback: FrameRequestCallback;
    vi.stubGlobal("requestAnimationFrame", (next: FrameRequestCallback) => { callback = next; return 1; });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const preparation = createPreparation(new AbortController().signal);
    const run = vi.fn();
    const done = preparation.enqueue(run);
    preparation.setActive(true);
    callback!(performance.now() - 20);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).not.toHaveBeenCalled();
    callback!(performance.now());
    await vi.advanceTimersByTimeAsync(251);
    expect(await done).toBe(true);
    expect(run).toHaveBeenCalledOnce();
  });

  it("prepares one mesh at a time without writing pixels or changing scene and renderer state", async () => {
    const { preparation, idle, callbacks } = setup();
    const scene = new Scene();
    const first = new Mesh(new PlaneGeometry(), new MeshBasicMaterial());
    const second = first.clone();
    second.visible = false;
    scene.add(first, second);
    const viewport = new Vector4(0, 0, 960, 600);
    const scissor = new Vector4(200, 0, 760, 600);
    let clipped = true;
    const render = vi.fn(() => {
      expect(scissor.toArray()).toEqual([0, 0, 0, 0]);
      expect(clipped).toBe(true);
      expect([first, second].filter(mesh => mesh.visible).length).toBeLessThanOrEqual(1);
    });
    const renderer = {
      compileAsync: vi.fn().mockResolvedValue(scene), render,
      getViewport: (value: Vector4) => value.copy(viewport),
      getScissor: (value: Vector4) => value.copy(scissor), getScissorTest: () => clipped,
      setViewport: (...values: [Vector4] | [number, number, number, number]) => values.length === 1 ? viewport.copy(values[0]) : viewport.set(...values),
      setScissor: (...values: [Vector4] | [number, number, number, number]) => values.length === 1 ? scissor.copy(values[0]) : scissor.set(...values),
      setScissorTest: (value: boolean) => { clipped = value; },
    } as unknown as WebGLRenderer;
    const done = prepareScene(renderer, scene, new PerspectiveCamera(), preparation);
    preparation.setActive(true);
    while (callbacks.size) await idle();
    await done;
    expect(render).toHaveBeenCalledTimes(3);
    expect(first.visible).toBe(true);
    expect(second.visible).toBe(false);
    expect(viewport.toArray()).toEqual([0, 0, 960, 600]);
    expect(scissor.toArray()).toEqual([200, 0, 760, 600]);
    first.geometry.dispose();
    first.material.dispose();
  });
});
