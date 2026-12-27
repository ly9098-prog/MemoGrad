import { ImageLoader, Mesh, MeshBasicMaterial, type WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPhone } from "./phone";
import { createPreparation } from "./preparation";
import { fetchAsset, loadAsset, requestAsset } from "./resources";
import { previewUrl } from "./timeline";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, blob: async () => ({ url }) })));
  vi.spyOn(URL, "createObjectURL").mockImplementation(blob => (blob as unknown as { url: string }).url);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("optional scene assets", () => {
  it("keeps a progressing download alive beyond twelve seconds and preserves its bytes", async () => {
    vi.useFakeTimers();
    let body: ReadableStreamDefaultController<Uint8Array> | undefined;
    const stream = new ReadableStream<Uint8Array>({ start(controller) { body = controller; } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream)));
    const controller = new AbortController();
    const pending = fetchAsset("/models/run.glb", controller.signal);
    for (let index = 0; index < 4; index++) {
      await vi.advanceTimersByTimeAsync(7000);
      body!.enqueue(Uint8Array.of(index));
      await vi.advanceTimersByTimeAsync(1);
    }
    body!.close();
    const blob = await pending;
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual([0, 1, 2, 3]);
    expect(controller.signal.aborted).toBe(false);
    expect(fetch).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("terminates continuous downloads at the overall deadline", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const pending = requestAsset(async (requestSignal, progress) => {
      const timer = setInterval(progress, 7000);
      try {
        await new Promise<void>((_, reject) => requestSignal.addEventListener("abort", () => reject(requestSignal.reason), { once: true }));
      } finally {
        clearInterval(timer);
      }
    }, controller.signal);
    const outcome = expect(pending).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(120001);
    await outcome;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts stalled requests and ignores their late completion after a successful retry", async () => {
    vi.useFakeTimers();
    let finish: (() => void) | undefined;
    let attempts = 0;
    let requestSignal: AbortSignal | undefined;
    const controller = new AbortController();
    const asset = loadAsset(() => requestAsset(async signal => {
      requestSignal = signal;
      attempts++;
      if (attempts === 1) await new Promise<void>(resolve => { finish = resolve; });
      else if (attempts === 2) throw new Error("offline");
    }, controller.signal, 100), controller.signal, vi.fn());
    await vi.advanceTimersByTimeAsync(101);
    expect(requestSignal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(asset.state).toBe("failed");
    asset.retry();
    await vi.advanceTimersByTimeAsync(1);
    expect(asset.state).toBe("ready");
    finish?.();
    await vi.runAllTimersAsync();
    expect(asset.state).toBe("ready");
    expect(attempts).toBe(3);
    controller.abort();
  });

  it.each(["poses", "runner", "phone"] as const)("resumes a failed %s request only for the latest visible destination", async scene => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const preparation = createPreparation(controller.signal, vi.fn());
    preparation.sync(scene);
    const fetch = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    const asset = loadAsset(fetch, controller.signal, vi.fn(), {
      waitForScene: retrying => preparation.waitForScene(scene, retrying),
    });
    await vi.advanceTimersByTimeAsync(1);
    preparation.sync(null);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledOnce();
    expect(asset.state).toBe("loading");
    preparation.sync("desk");
    await vi.runAllTimersAsync();
    expect(fetch).toHaveBeenCalledOnce();
    preparation.sync(scene === "phone" ? "runner" : "phone");
    await vi.runAllTimersAsync();
    expect(fetch).toHaveBeenCalledOnce();
    preparation.sync(scene);
    preparation.sync(scene);
    await vi.runAllTimersAsync();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(asset.state).toBe("ready");
  });

  it("allows adjacent prefetch but cancels a paused retry on disposal", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const preparation = createPreparation(controller.signal, vi.fn());
    preparation.sync("phone");
    const fetch = vi.fn().mockRejectedValue(new Error("offline"));
    const invalidate = vi.fn();
    loadAsset(fetch, controller.signal, invalidate, {
      waitForScene: retrying => preparation.waitForScene("runner", retrying),
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledOnce();
    controller.abort();
    preparation.sync("runner");
    await vi.runAllTimersAsync();
    expect(fetch).toHaveBeenCalledOnce();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("releases a parked decode without resuming it after disposal", async () => {
    const controller = new AbortController();
    const preparation = createPreparation(controller.signal, vi.fn());
    preparation.sync("desk");
    const pending = preparation.waitForScene("poses");
    controller.abort();
    preparation.sync("poses");
    expect(await pending).toBe(false);
    expect(await preparation.waitForScene("poses")).toBe(false);
  });

  it("keeps deferred poses off the desk and starts them only once", async () => {
    const load = vi.fn().mockResolvedValue(undefined);
    const asset = loadAsset(load, new AbortController().signal, vi.fn(), { deferred: true });
    expect(load).not.toHaveBeenCalled();
    asset.start();
    asset.start();
    await Promise.resolve();
    expect(load).toHaveBeenCalledOnce();
    expect(asset.state).toBe("ready");
  });

  it("recovers a transient failure without interrupting the scene", async () => {
    vi.useFakeTimers();
    const render = vi.fn();
    const fetchModel = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    const model = loadAsset(fetchModel, new AbortController().signal, render);
    expect(model.state).toBe("loading");
    await vi.runAllTimersAsync();
    expect(fetchModel).toHaveBeenCalledTimes(2);
    expect(model.state).toBe("ready");
    expect(render).toHaveBeenCalledOnce();
  });

  it("cancels the scheduled retry when the scene is disposed", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const render = vi.fn();
    const fetchModel = vi.fn().mockRejectedValue(new Error("offline"));
    loadAsset(fetchModel, controller.signal, render);
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    await vi.runAllTimersAsync();
    expect(fetchModel).toHaveBeenCalledOnce();
    expect(render).not.toHaveBeenCalled();
  });

  it("prepares only the requested phone screen and neighbors, then releases each bitmap", async () => {
    vi.useFakeTimers();
    const close = vi.fn();
    vi.spyOn(ImageLoader.prototype, "loadAsync").mockImplementation(async src => ({ src }) as HTMLImageElement);
    vi.stubGlobal("createImageBitmap", vi.fn(async ({ src }) => ({ src, close })));
    const initTexture = vi.fn();
    const renderer = { initTexture } as unknown as WebGLRenderer;
    vi.stubGlobal("window", {
      requestIdleCallback: (callback: IdleRequestCallback) => setTimeout(() => callback({ timeRemaining: () => 10 } as IdleDeadline), 1),
      cancelIdleCallback: clearTimeout,
    });
    const signal = new AbortController().signal;
    const preparation = createPreparation(signal, () => {
      setTimeout(() => { void preparation.beforeRender(); }, 16);
    });
    const phone = createPhone(vi.fn(), signal, renderer, preparation);
    preparation.sync("poses");
    await vi.runAllTimersAsync();
    expect(ImageLoader.prototype.loadAsync).not.toHaveBeenCalled();
    phone.prepare(0);
    await vi.runAllTimersAsync();
    expect(initTexture).not.toHaveBeenCalled();
    expect(phone.screen(0).state).toBe("loading");
    preparation.sync("runner");
    await vi.runAllTimersAsync();
    expect(initTexture.mock.calls.map(([texture]) => texture.image.src)).toEqual(["desk", "practice"].map(previewUrl));
    preparation.sync("phone");
    phone.prepare(1);
    await vi.runAllTimersAsync();
    expect(initTexture).toHaveBeenCalledTimes(3);
    phone.prepare(2);
    await vi.runAllTimersAsync();
    expect(initTexture.mock.calls.map(([texture]) => texture.image.src)).toEqual(
      ["desk", "practice", "exam", "report"].map(previewUrl),
    );
    phone.dispose();
    expect(close).toHaveBeenCalledTimes(4);
  });

  it("hides unrelated images on a missing screen and only reloads that screen once on repeated clicks", async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const image = vi.spyOn(ImageLoader.prototype, "loadAsync").mockImplementation(async src => {
      if (src === previewUrl("practice") && ++attempts <= 2) throw new Error("offline");
      return { src } as HTMLImageElement;
    });
    const signal = new AbortController().signal;
    const phone = createPhone(vi.fn(), signal, { initTexture: vi.fn() } as unknown as WebGLRenderer, {
      waitForScene: async () => true,
      enqueue: async run => { await run(); return true; },
    });
    phone.prepare(1);
    function visible(screen: number) {
      phone.update({ screen, rise: 1, turn: 0, tilt: 0, sheen: 0 }, 1280, 800, false, 0);
      const sources: string[] = [];
      phone.scene.traverseVisible(object => {
        if (object instanceof Mesh && object.material instanceof MeshBasicMaterial && object.material.map) {
          const image = object.material.map.image as HTMLImageElement;
          sources.push(image.src);
        }
      });
      return sources;
    }
    try {
      await vi.runAllTimersAsync();
      expect(phone.screen(1).state).toBe("failed");
      expect(visible(0)).toEqual([previewUrl("desk")]);
      expect(visible(1)).toEqual([]);
      expect(visible(2)).toEqual([previewUrl("exam")]);
      expect(visible(1.2)).toEqual([]);
      image.mockClear();
      phone.screen(1).retry();
      phone.screen(1).retry();
      await vi.runAllTimersAsync();
      expect(image).toHaveBeenCalledOnce();
      expect(visible(1)).toEqual([previewUrl("practice")]);
      expect(visible(1.2)).toEqual([previewUrl("practice"), previewUrl("exam")]);
    } finally {
      phone.dispose();
    }
  });
});
