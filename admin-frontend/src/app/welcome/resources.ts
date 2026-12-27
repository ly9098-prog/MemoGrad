export type LoadState = "loading" | "ready" | "failed";

export async function requestAsset<T>(load: (signal: AbortSignal, progress: () => void) => Promise<T>, signal: AbortSignal, timeout = 12000) {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  if (signal.aborted) cancel();
  else signal.addEventListener("abort", cancel, { once: true });
  const expired = () => controller.abort(new DOMException("Asset request timed out", "TimeoutError"));
  let timer = setTimeout(expired, timeout);
  const deadline = setTimeout(expired, 120000);
  let finished = false;
  const progress = () => {
    if (finished || controller.signal.aborted) return;
    clearTimeout(timer);
    timer = setTimeout(expired, timeout);
  };
  try {
    return await Promise.race([
      controller.signal.aborted ? Promise.reject(controller.signal.reason) : load(controller.signal, progress),
      new Promise<never>((_, reject) => {
        if (controller.signal.aborted) reject(controller.signal.reason);
        else controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
      }),
    ]);
  } finally {
    finished = true;
    clearTimeout(timer);
    clearTimeout(deadline);
    signal.removeEventListener("abort", cancel);
  }
}

export async function fetchAsset(path: string, signal: AbortSignal, priority: RequestPriority = "auto") {
  return requestAsset(async (requestSignal, progress) => {
    const response = await fetch(path, { signal: requestSignal, priority });
    if (!response.ok) throw new Error("Could not load " + path);
    progress();
    if (!response.body) return response.blob();
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.byteLength) progress();
        chunks.push(value);
      }
      return new Blob(chunks, { type: response.headers.get("content-type") ?? "" });
    } finally {
      reader.releaseLock();
    }
  }, signal);
}

export async function fetchModel(path: string, signal: AbortSignal, priority: RequestPriority = "auto") {
  const blob = await fetchAsset(path, signal, priority);
  return { bytes: await blob.arrayBuffer(), directory: path.slice(0, path.lastIndexOf("/") + 1) };
}

type AssetOptions = {
  deferred?: boolean;
  waitForScene?: (retrying: boolean) => Promise<boolean>;
};

export function loadAsset(load: () => Promise<void>, signal: AbortSignal, invalidate: () => void, options: AssetOptions = {}) {
  let state: LoadState = "loading";
  let started = false;

  async function attempt(kind: "initial" | "automatic" | "manual") {
    if (signal.aborted) return;
    try {
      if (options.waitForScene && !await options.waitForScene(kind !== "initial")) return;
      if (signal.aborted) return;
      await load();
      if (signal.aborted) return;
      state = "ready";
    } catch {
      if (signal.aborted) return;
      if (kind !== "automatic") {
        const cancel = () => clearTimeout(timer);
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", cancel);
          void attempt("automatic");
        }, 600);
        signal.addEventListener("abort", cancel, { once: true });
        return;
      }
      state = "failed";
    }
    invalidate();
  }

  function start() {
    if (started) return;
    started = true;
    void attempt("initial");
  }
  if (!options.deferred) start();
  return {
    start,
    get state() { return state; },
    retry() {
      if (signal.aborted || state !== "failed") return;
      state = "loading";
      invalidate();
      void attempt("manual");
    },
  };
}
