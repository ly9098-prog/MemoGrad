export const KNOWLEDGE_SEARCH_DEBOUNCE_MS = 250;

type TimerId = ReturnType<typeof setTimeout>;

/**
 * Small timer controller for the knowledge-practice search box. Keeping the
 * debounce and IME lifecycle outside React makes the keyboard/composition
 * behavior deterministic and directly testable.
 */
export class KnowledgeSearchScheduler {
  private timer: TimerId | null = null;
  private value = "";
  private composing = false;

  constructor(
    private readonly commit: (value: string) => void,
    private readonly delayMs = KNOWLEDGE_SEARCH_DEBOUNCE_MS,
  ) {}

  get isComposing() {
    return this.composing;
  }

  beginComposition(value?: string) {
    this.composing = true;
    if (value !== undefined) this.value = value;
    this.cancelTimer();
  }

  change(value: string, composing = false) {
    this.value = value;
    if (composing || this.composing) return;
    this.schedule();
  }

  endComposition(value: string) {
    this.value = value;
    this.composing = false;
    this.schedule();
  }

  flush(value?: string) {
    if (value !== undefined) this.value = value;
    if (this.composing) return;
    this.cancelTimer();
    this.commit(this.value);
  }

  clear() {
    this.value = "";
    this.composing = false;
    this.cancelTimer();
    this.commit("");
  }

  reset(value: string) {
    this.value = value;
    this.composing = false;
    this.cancelTimer();
  }

  dispose() {
    this.cancelTimer();
  }

  private schedule() {
    this.cancelTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.commit(this.value);
    }, this.delayMs);
  }

  private cancelTimer() {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }
}
