import { Mesh, type PerspectiveCamera, type Scene, Texture, Vector4, type WebGLRenderer } from "three";

export function createPreparation(signal: AbortSignal) {
  const tasks: { run: () => void | Promise<unknown>; priority: number; resolve: (completed: boolean) => void; reject: (error: unknown) => void }[] = [];
  let active = false;
  let running = false;
  let nextYield = 0;
  let cancel: (() => void) | undefined;

  function schedule() {
    if (!active || running || cancel || signal.aborted || !tasks.length) return;
    const execute = async (remaining: number) => {
      cancel = undefined;
      if (!active || signal.aborted) return;
      if (remaining < 5) return schedule();
      const task = tasks.shift()!;
      running = true;
      const start = performance.now();
      nextYield = start + 100;
      try {
        await task.run();
        task.resolve(!signal.aborted);
      } catch (error) {
        task.reject(error);
      } finally {
        running = false;
        const timer = setTimeout(() => { cancel = undefined; schedule(); }, Math.min(100, Math.max(16, performance.now() - start)));
        cancel = () => clearTimeout(timer);
        if (signal.aborted) { cancel(); cancel = undefined; }
      }
    };
    if (typeof window.requestIdleCallback === "function") {
      const idle = window.requestIdleCallback(deadline => { void execute(deadline.timeRemaining()); });
      cancel = () => window.cancelIdleCallback(idle);
    } else {
      let timer: ReturnType<typeof setTimeout>;
      const frame = requestAnimationFrame(now => {
        timer = setTimeout(() => { void execute(16.7 - (performance.now() - now)); }, 0);
      });
      cancel = () => { cancelAnimationFrame(frame); clearTimeout(timer); };
    }
  }

  function setActive(enabled: boolean) {
    active = enabled;
    if (!active) { cancel?.(); cancel = undefined; }
    else schedule();
  }

  signal.addEventListener("abort", () => {
    setActive(false);
    for (const task of tasks.splice(0)) task.resolve(false);
  }, { once: true });

  return {
    setActive,
    shouldYield(now: number) {
      if (!active || signal.aborted || running || !tasks.length || now < nextYield) return false;
      nextYield = now + 100;
      return true;
    },
    enqueue(run: () => void | Promise<unknown>, priority = 0) {
      if (signal.aborted) return Promise.resolve(false);
      return new Promise<boolean>((resolve, reject) => {
        tasks.push({ run, priority, resolve, reject });
        tasks.sort((first, second) => second.priority - first.priority);
        schedule();
      });
    },
  };
}

export type Preparation = ReturnType<typeof createPreparation>;

export async function prepareScene(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, preparation: Preparation, priority = 0) {
  if (!await preparation.enqueue(() => renderer.compileAsync(scene, camera), priority)) return;
  const meshes: Mesh[] = [];
  scene.traverse(object => { if (object instanceof Mesh) meshes.push(object); });
  meshes.sort((first, second) => Number(Boolean(second.morphTargetInfluences)) - Number(Boolean(first.morphTargetInfluences)));
  for (const mesh of [undefined, ...meshes]) {
    if (!await preparation.enqueue(() => {
      const map = mesh && !Array.isArray(mesh.material) && "map" in mesh.material ? mesh.material.map : undefined;
      if (map instanceof Texture && !map.image) return;
      const visible = meshes.map(object => object.visible);
      const background = scene.background;
      const viewport = renderer.getViewport(new Vector4());
      const scissor = renderer.getScissor(new Vector4());
      const scissorTest = renderer.getScissorTest();
      const culled = mesh?.frustumCulled;
      try {
        for (const object of meshes) object.visible = object === mesh;
        if (mesh) { mesh.frustumCulled = false; scene.background = null; }
        renderer.setViewport(0, 0, 1, 1);
        renderer.setScissor(0, 0, 0, 0);
        renderer.setScissorTest(true);
        renderer.render(scene, camera);
      } finally {
        meshes.forEach((object, index) => { object.visible = visible[index]; });
        if (mesh) mesh.frustumCulled = culled!;
        scene.background = background;
        renderer.setViewport(viewport);
        renderer.setScissor(scissor);
        renderer.setScissorTest(scissorTest);
      }
    }, priority)) return;
  }
}
