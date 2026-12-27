import { Group, Mesh, PerspectiveCamera, Scene, Texture, Vector4, type WebGLRenderer } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPreparation, prepareRunway } from "./preparation";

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
  const invalidate = vi.fn();
  const preparation = createPreparation(controller.signal, invalidate);
  async function idle() {
    const [id, callback] = callbacks.entries().next().value!;
    callbacks.delete(id);
    callback({ timeRemaining: () => 10 } as IdleDeadline);
    await preparation.beforeRender();
    await vi.advanceTimersByTimeAsync(251);
  }
  return { preparation, controller, callbacks, idle, invalidate };
}

describe("optional GPU preparation", () => {
  it("finishes visible study work while waiting for the runner and parks it again on manual return", async () => {
    const { preparation, idle, controller } = setup();
    const upload = vi.fn();
    const done = preparation.enqueue(upload, 15, "poses");
    preparation.sync("runner", true, "poses");
    await idle();
    expect(await done).toBe(true);
    expect(upload).toHaveBeenCalledOnce();
    const paused = preparation.enqueue(upload, 15, "poses");
    preparation.sync("desk");
    await preparation.beforeRender();
    expect(upload).toHaveBeenCalledOnce();
    controller.abort();
    expect(await paused).toBe(false);
  });
  it("promotes background runway work to the next paint without waiting for idle", async () => {
    const { preparation, callbacks, invalidate } = setup();
    preparation.sync("phone");
    const upload = vi.fn();
    const done = preparation.enqueue(upload, 20, "runner");
    expect(callbacks.size).toBe(1);
    preparation.sync("runner");
    expect(callbacks.size).toBe(0);
    expect(invalidate).toHaveBeenCalledOnce();
    expect(upload).not.toHaveBeenCalled();
    await preparation.beforeRender();
    expect(await done).toBe(true);
    expect(upload).toHaveBeenCalledOnce();
  });

  it("parks a pending pose upload on return to the desk and resumes only in the study", async () => {
    const { preparation, callbacks, idle } = setup();
    const upload = vi.fn();
    preparation.sync("poses");
    const done = preparation.enqueue(upload, 15, "poses");
    const [id, request] = callbacks.entries().next().value!;
    callbacks.delete(id);
    request({ didTimeout: true } as IdleDeadline);
    preparation.sync("desk");
    await preparation.beforeRender();
    expect(upload).not.toHaveBeenCalled();
    preparation.sync("phone");
    expect(callbacks.size).toBe(0);
    preparation.sync("poses");
    await idle();
    expect(await done).toBe(true);
    expect(upload).toHaveBeenCalledOnce();
  });

  it("does not wake the desk for late work and releases parked jobs on disposal", async () => {
    const { preparation, callbacks, controller } = setup();
    preparation.sync("desk");
    const tasks = (["poses", "runner", "phone"] as const).map(scene => preparation.enqueue(vi.fn(), 10, scene));
    expect(callbacks.size).toBe(0);
    controller.abort();
    expect(await Promise.all(tasks)).toEqual([false, false, false]);
  });

  it("prepares the adjacent runner from the phone and waits for its clipped draw", async () => {
    const { preparation, idle } = setup();
    const scene = new Scene();
    const runner = new Group();
    scene.add(runner);
    const ready = vi.fn();
    const renderer = {
      compileAsync: vi.fn().mockResolvedValue(scene), render: vi.fn(),
      getScissor: () => new Vector4(), getScissorTest: () => false,
      setScissor: vi.fn(), setScissorTest: vi.fn(),
    } as unknown as WebGLRenderer;
    preparation.sync("phone");
    const done = prepareRunway(renderer, scene, new PerspectiveCamera(), preparation, runner).then(ready);
    await idle();
    expect(ready).not.toHaveBeenCalled();
    await idle();
    await done;
    expect(renderer.setScissor).toHaveBeenCalledWith(0, 0, 0, 0);
    expect(renderer.render).toHaveBeenCalledOnce();
    expect(ready).toHaveBeenCalledOnce();
  });

  it("reprioritizes queued uploads on a destination change before the next paint", async () => {
    const { preparation, idle } = setup();
    const order: string[] = [];
    const done = Promise.all([
      preparation.enqueue(() => { order.push("sky"); }, 30, "runner"),
      preparation.enqueue(() => { order.push("screen"); }, 5, "phone"),
      preparation.enqueue(() => { order.push("poses"); }, 15, "poses"),
    ]);
    preparation.sync("phone");
    await idle();
    preparation.sync("poses");
    await idle();
    await idle();
    await done;
    expect(order).toEqual(["screen", "poses", "sky"]);
  });

  it("waits through the intro, runs one job per paint and stops after completion", async () => {
    const { preparation, callbacks, idle } = setup();
    const first = vi.fn();
    const second = vi.fn();
    const done = Promise.all([preparation.enqueue(first), preparation.enqueue(second)]);
    expect(callbacks.size).toBe(0);
    preparation.sync("desk");
    await preparation.beforeRender();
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
    preparation.sync("desk");
    preparation.sync(null);
    expect(callbacks.size).toBe(0);
    controller.abort();
    expect(await done).toBe(false);
    expect(await preparation.enqueue(render)).toBe(false);
    expect(render).not.toHaveBeenCalled();
  });

  it("only requests a paint in the idle callback and prepares the upcoming scene before later previews", async () => {
    const { preparation, idle, callbacks, invalidate } = setup();
    const order: string[] = [];
    const later = preparation.enqueue(() => { order.push("phone"); });
    const upcoming = preparation.enqueue(() => { order.push("runner"); }, 20);
    preparation.sync("desk");
    const [id, callback] = callbacks.entries().next().value!;
    callbacks.delete(id);
    callback({ didTimeout: true, timeRemaining: () => 0 });
    expect(invalidate).toHaveBeenCalledOnce();
    expect(order).toEqual([]);
    const work = preparation.beforeRender();
    expect(order).toEqual(["runner"]);
    await work;
    await vi.advanceTimersByTimeAsync(101);
    await idle();
    await Promise.all([later, upcoming]);
    expect(callbacks.size).toBe(0);
    expect(order).toEqual(["runner", "phone"]);
  });

  it("waits for an active visible draw on browsers without requestIdleCallback", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    const invalidate = vi.fn();
    const preparation = createPreparation(new AbortController().signal, invalidate);
    const run = vi.fn();
    const done = preparation.enqueue(run);
    preparation.sync("desk");
    expect(invalidate).toHaveBeenCalledOnce();
    preparation.sync(null);
    await preparation.beforeRender();
    expect(run).not.toHaveBeenCalled();
    preparation.sync("desk");
    await preparation.beforeRender();
    expect(await done).toBe(true);
    expect(run).toHaveBeenCalledOnce();
  });

  it.each([false, true])("prepares the runway on the visible shader path and restores clipping (throws: %s)", async fail => {
    const { preparation, idle, callbacks } = setup();
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    const road = new Mesh();
    const runner = new Group();
    const sky = new Texture();
    scene.background = sky;
    scene.add(road);
    const scissor = new Vector4(120, 0, 840, 600);
    let clipped = false;
    const render = vi.fn(() => {
      expect(scissor.toArray()).toEqual([0, 0, 0, 0]);
      expect(clipped).toBe(true);
      expect(runner.visible).toBe(false);
      expect(road.visible).toBe(scene.background === null);
      if (fail && road.visible) throw new Error("GPU error");
    });
    const renderer = {
      compileAsync: vi.fn().mockResolvedValue(scene), render,
      getScissor: (value: Vector4) => value.copy(scissor),
      getScissorTest: () => clipped,
      setScissor: (...values: [Vector4] | [number, number, number, number]) =>
        values.length === 1 ? scissor.copy(values[0]) : scissor.set(...values),
      setScissorTest: (value: boolean) => { clipped = value; },
    } as unknown as WebGLRenderer;
    const done = prepareRunway(renderer, scene, camera, preparation);
    scene.add(runner);
    const outcome = fail ? expect(done).rejects.toThrow("GPU error") : done;
    preparation.sync("phone");
    while (callbacks.size) await idle();
    await outcome;
    expect(renderer.compileAsync).toHaveBeenCalledWith(scene, camera, scene);
    expect(render).toHaveBeenCalledTimes(2);
    expect(runner.visible).toBe(true);
    expect(road.visible).toBe(true);
    expect(scene.background).toBe(sky);
    expect(scissor.toArray()).toEqual([120, 0, 840, 600]);
    expect(clipped).toBe(false);
  });
});
