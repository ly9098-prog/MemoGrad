import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KNOWLEDGE_SEARCH_DEBOUNCE_MS,
  KnowledgeSearchScheduler,
} from "./knowledge-practice-search";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("knowledge practice search scheduler", () => {
  it("debounces rapid input and commits only the latest value", () => {
    const commit = vi.fn();
    const scheduler = new KnowledgeSearchScheduler(commit);

    scheduler.change("数");
    vi.advanceTimersByTime(100);
    scheduler.change("数据");
    vi.advanceTimersByTime(KNOWLEDGE_SEARCH_DEBOUNCE_MS - 1);
    expect(commit).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(commit).toHaveBeenCalledOnce();
    expect(commit).toHaveBeenCalledWith("数据");
  });

  it("does not commit Chinese IME composition text until composition ends", () => {
    const commit = vi.fn();
    const scheduler = new KnowledgeSearchScheduler(commit);

    scheduler.change("shu");
    scheduler.beginComposition();
    scheduler.change("shu", true);
    vi.advanceTimersByTime(1_000);
    expect(commit).not.toHaveBeenCalled();

    scheduler.endComposition("树");
    vi.advanceTimersByTime(KNOWLEDGE_SEARCH_DEBOUNCE_MS - 1);
    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(commit).toHaveBeenCalledOnce();
    expect(commit).toHaveBeenCalledWith("树");
  });

  it("commits immediately on Enter and clears the pending debounce", () => {
    const commit = vi.fn();
    const scheduler = new KnowledgeSearchScheduler(commit);

    scheduler.change("树");
    scheduler.flush("树");
    expect(commit).toHaveBeenCalledOnce();
    expect(commit).toHaveBeenCalledWith("树");

    vi.advanceTimersByTime(1_000);
    expect(commit).toHaveBeenCalledOnce();
  });

  it("clears immediately and cancels older input", () => {
    const commit = vi.fn();
    const scheduler = new KnowledgeSearchScheduler(commit);

    scheduler.change("树");
    scheduler.clear();
    expect(commit).toHaveBeenCalledOnce();
    expect(commit).toHaveBeenCalledWith("");

    vi.advanceTimersByTime(1_000);
    expect(commit).toHaveBeenCalledOnce();
  });

  it("cancels pending work when disposed and when reset by external navigation", () => {
    const commit = vi.fn();
    const scheduler = new KnowledgeSearchScheduler(commit);

    scheduler.change("树");
    scheduler.reset("");
    vi.advanceTimersByTime(1_000);
    expect(commit).not.toHaveBeenCalled();

    scheduler.change("图");
    scheduler.dispose();
    vi.advanceTimersByTime(1_000);
    expect(commit).not.toHaveBeenCalled();
  });
});
