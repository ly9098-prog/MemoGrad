import { Group, Mesh, type Object3D, type PerspectiveCamera, type Scene, Vector4, type WebGLRenderer } from "three";

type Destination = "desk" | "poses" | "runner" | "phone";

export function createPreparation(signal: AbortSignal, invalidate: () => void) {
  const waiting = new Set<{ scene: Destination; targeted: boolean; resolve: (allowed: boolean) => void }>();
  const tasks: { run: () => void | Promise<unknown>; priority: number; scene?: Destination; resolve: (completed: boolean) => void; reject: (error: unknown) => void }[] = [];
  let destination: Destination | null = null;
  let current: Destination | undefined;
  let gpuReady = false;
  let running = false;
  let pending = false;
  let cancel: (() => void) | undefined;

  function allowed(scene: Destination, targeted = false) {
    if (scene === destination || scene === current) return true;
    if (targeted || !destination || destination === "desk") return false;
    return scene === "runner" || (scene === "phone" && destination === "runner");
  }

  function nextTask() {
    const visible = tasks.findIndex(task => task.scene === current);
    if (visible >= 0) return visible;
    const preferred = tasks.findIndex(task => task.scene === destination);
    if (preferred >= 0) return preferred;
    return tasks.findIndex(({ scene }) => !scene || allowed(scene));
  }

  function schedule() {
    if (!gpuReady || signal.aborted || running || pending) return;
    const index = nextTask();
    if (index < 0) return;
    const urgent = destination === "runner" && tasks[index].scene === "runner";
    if (cancel && !urgent) return;
    cancel?.();
    const requestFrame = () => {
      cancel = undefined;
      if (!gpuReady || signal.aborted) return;
      pending = true;
      invalidate();
    };
    if (!urgent && typeof window.requestIdleCallback === "function") {
      const idle = window.requestIdleCallback(requestFrame, { timeout: 100 });
      cancel = () => window.cancelIdleCallback(idle);
    } else {
      requestFrame();
    }
  }

  async function beforeRender() {
    if (!pending || !gpuReady || signal.aborted) return;
    pending = false;
    const index = nextTask();
    if (index < 0) return;
    running = true;
    const [task] = tasks.splice(index, 1);
    const start = performance.now();
    try {
      await task.run();
      task.resolve(!signal.aborted);
    } catch (error) {
      task.reject(error);
    } finally {
      running = false;
      if (gpuReady && !signal.aborted) {
        const delay = Math.min(100, Math.max(16, performance.now() - start));
        const timer = setTimeout(() => { cancel = undefined; schedule(); }, delay);
        cancel = () => clearTimeout(timer);
      }
    }
  }

  function sync(scene: Destination | null, ready = true, visible?: Destination) {
    destination = scene;
    current = scene ? visible : undefined;
    gpuReady = scene !== null && ready;
    if (!gpuReady) {
      cancel?.();
      cancel = undefined;
      pending = false;
    }
    if (!scene || signal.aborted) return;
    for (const request of waiting) {
      if (!allowed(request.scene, request.targeted)) continue;
      waiting.delete(request);
      request.resolve(true);
    }
    schedule();
  }

  signal.addEventListener("abort", () => {
    sync(null);
    for (const request of waiting) request.resolve(false);
    waiting.clear();
    for (const task of tasks.splice(0)) task.resolve(false);
  }, { once: true });

  return {
    sync,
    get destination() { return destination; },
    waitForScene(scene: Destination, targeted = false) {
      if (signal.aborted) return Promise.resolve(false);
      if (allowed(scene, targeted)) return Promise.resolve(true);
      return new Promise<boolean>(resolve => waiting.add({ scene, targeted, resolve }));
    },
    beforeRender,
    enqueue(run: () => void | Promise<unknown>, priority = 0, scene?: Destination) {
      if (signal.aborted) return Promise.resolve(false);
      return new Promise<boolean>((resolve, reject) => {
        tasks.push({ run, priority, scene, resolve, reject });
        tasks.sort((first, second) => second.priority - first.priority);
        schedule();
      });
    },
  };
}

export type Preparation = ReturnType<typeof createPreparation>;

export function drawClipped(renderer: WebGLRenderer, object: Object3D, camera: PerspectiveCamera) {
  const scissor = renderer.getScissor(new Vector4());
  const clipped = renderer.getScissorTest();
  try {
    renderer.setScissor(0, 0, 0, 0);
    renderer.setScissorTest(true);
    renderer.render(object, camera);
  } finally {
    renderer.setScissor(scissor);
    renderer.setScissorTest(clipped);
  }
}

export async function prepareRunway(
  renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, preparation: Preparation, runner?: Group,
) {
  const priority = runner ? 20 : 10;
  const passes = runner ? [runner] : [null, ...scene.children.filter(child => child instanceof Mesh)];
  if (!await preparation.enqueue(() => renderer.compileAsync(runner ?? scene, camera, scene), priority, "runner")) return;
  for (const pass of passes) {
    if (!await preparation.enqueue(() => {
      const background = scene.background;
      const hidden = scene.children.filter(child => child !== pass && child.visible && (child instanceof Mesh || child instanceof Group));
      try {
        for (const child of hidden) child.visible = false;
        if (pass) scene.background = null;
        drawClipped(renderer, scene, camera);
      } finally {
        for (const child of hidden) child.visible = true;
        scene.background = background;
      }
    }, priority, "runner")) return;
  }
}
