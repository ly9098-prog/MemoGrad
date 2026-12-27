import { Group, PerspectiveCamera, Scene, Vector4, type WebGLRenderer } from "three";
import { describe, expect, it, vi } from "vitest";
import { createRoomCache } from "./room-cache";

function setup() {
  const camera = new PerspectiveCamera();
  const rooms = new Scene();
  const props = new Group();
  rooms.add(props);
  const viewport = new Vector4(0, 0, 1280, 1440);
  const render = vi.fn(() => camera.layers.test(props.layers));
  const renderer = {
    getCurrentViewport: (out: Vector4) => out.copy(viewport),
    getPixelRatio: () => 1.6,
    setRenderTarget: vi.fn(),
    clear: vi.fn(),
    render,
  };
  const cache = createRoomCache(renderer as unknown as WebGLRenderer, rooms, camera, [props]);
  function settle(start = 0) {
    for (let frame = 0; frame < 4; frame++) cache.render(true, start);
  }
  return { cache, camera, renderer, settle, viewport };
}

describe("study render cache", () => {
  it("keeps a working cache within budget when recovering resolution", () => {
    const { cache, settle } = setup();
    settle();
    expect(cache.allowsRatio(800, 900, 1.8)).toBe(false);
    expect(cache.allowsRatio(800, 900, 1.65)).toBe(true);
    settle(160);
    expect(cache.allowsRatio(800, 900, 1.8)).toBe(true);
    cache.release();
    expect(cache.allowsRatio(800, 900, 2.25)).toBe(true);
    cache.dispose();
  });

  it("reuses color and depth until the view changes and releases the target on exit", () => {
    const { cache, camera, renderer, settle, viewport } = setup();
    settle(100);
    const target = renderer.setRenderTarget.mock.calls[0][0];
    expect(target.width).toBe(1120);
    expect(target.depthTexture).toBeTruthy();
    expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(null);
    renderer.render.mockClear();
    settle(100);
    expect(renderer.clear).toHaveBeenCalledTimes(1);
    expect(renderer.render.mock.results.every(result => result.value === false)).toBe(true);
    camera.position.x = 1;
    camera.updateMatrixWorld();
    settle(100);
    expect(renderer.clear).toHaveBeenCalledTimes(2);
    viewport.z = 1200;
    cache.render(true, 100);
    expect(target.width).toBe(1040);
    const released = vi.fn();
    target.addEventListener("dispose", released);
    cache.release();
    cache.release();
    expect(released).toHaveBeenCalledTimes(1);
    cache.dispose();
  });
});
