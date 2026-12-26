export type LoadState = "loading" | "ready" | "failed";

export function loadAsset(load: () => Promise<void>, signal: AbortSignal, invalidate: () => void) {
  let state: LoadState = "loading";

  async function attempt(retry: boolean) {
    if (signal.aborted) return;
    try {
      await load();
      if (signal.aborted) return;
      state = "ready";
    } catch {
      if (signal.aborted) return;
      if (retry) {
        const cancel = () => clearTimeout(timer);
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", cancel);
          void attempt(false);
        }, 600);
        signal.addEventListener("abort", cancel, { once: true });
        return;
      }
      state = "failed";
    }
    invalidate();
  }

  void attempt(true);
  return {
    get state() { return state; },
    retry() {
      if (signal.aborted || state !== "failed") return;
      state = "loading";
      invalidate();
      void attempt(true);
    },
  };
}
