import { ImageLoader, Mesh, MeshBasicMaterial } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPhone } from "./phone";
import { loadAsset } from "./resources";
import { previewUrl } from "./timeline";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("optional scene assets", () => {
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

  it("hides unrelated images on a missing screen and only reloads that screen once on repeated clicks", async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const image = vi.spyOn(ImageLoader.prototype, "loadAsync").mockImplementation(async src => {
      if (src === previewUrl("practice") && ++attempts <= 2) throw new Error("offline");
      return { src } as HTMLImageElement;
    });
    const phone = createPhone(vi.fn(), new AbortController().signal);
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
