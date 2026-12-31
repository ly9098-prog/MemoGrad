import { afterEach, describe, expect, it, vi } from "vitest";
import type { PracticeKnowledgeSummary } from "@/lib/api/learner-types";
import {
  clearPendingKnowledgeRefresh,
  invalidateLearnerKnowledgeQueries,
  knowledgeMapOverviewQueryKey,
  knowledgePracticeQueryKey,
  knowledgeSummaryRetryDelayMs,
  KNOWLEDGE_REFRESH_POLL_MS,
  MAX_KNOWLEDGE_REFRESH_POLLS,
  practiceSubjectsQueryKey,
  readPendingKnowledgeRefresh,
  refreshKnowledgeSummary,
  rememberPendingKnowledgeRefresh,
  shouldContinueKnowledgeRefreshPolling,
} from "./knowledge-practice-refresh";

function installSessionStorage() {
  const values = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  vi.stubGlobal("window", { sessionStorage });
  return { values, sessionStorage };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function summary(status: PracticeKnowledgeSummary["status"]): PracticeKnowledgeSummary {
  return {
    request_id: "req-1",
    status,
    practice_mode: "knowledge_point",
    projection_pending_count: status === "processing" ? 2 : 0,
    scope: null,
    chapter: null,
    touched_knowledge_point_count: 0,
    points: [],
  };
}

describe("knowledge practice refresh", () => {
  it("remembers a pending request for the same learner only", () => {
    installSessionStorage();
    rememberPendingKnowledgeRefresh({ userId: 7, requestId: "req-1" });

    expect(readPendingKnowledgeRefresh(7)).toMatchObject({ userId: 7, requestId: "req-1" });
    expect(readPendingKnowledgeRefresh(8)).toBeNull();
  });

  it("clears only the completed request and tolerates unavailable storage", () => {
    const { sessionStorage } = installSessionStorage();
    rememberPendingKnowledgeRefresh({ userId: 7, requestId: "req-1" });
    clearPendingKnowledgeRefresh("req-other");
    expect(readPendingKnowledgeRefresh(7)?.requestId).toBe("req-1");

    clearPendingKnowledgeRefresh("req-1");
    expect(readPendingKnowledgeRefresh(7)).toBeNull();

    sessionStorage.removeItem = () => { throw new Error("blocked"); };
    expect(() => rememberPendingKnowledgeRefresh({ userId: 7, requestId: "req-2" })).not.toThrow();
  });

  it("invalidates knowledge overview, practice subjects, and subject catalogs", async () => {
    const invalidateQueries = vi.fn().mockResolvedValue(undefined);
    await invalidateLearnerKnowledgeQueries({ invalidateQueries }, 7);

    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: knowledgeMapOverviewQueryKey(7) });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: knowledgePracticeQueryKey(7) });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: practiceSubjectsQueryKey(7) });
    expect(knowledgePracticeQueryKey(7, 5)).toEqual(["learner", 7, "knowledge-practice", 5]);
  });

  it("polls processing summaries only within a bounded attempt budget", () => {
    expect(KNOWLEDGE_REFRESH_POLL_MS).toBe(2_000);
    expect(MAX_KNOWLEDGE_REFRESH_POLLS).toBe(8);
    expect(shouldContinueKnowledgeRefreshPolling("processing", 0)).toBe(true);
    expect(shouldContinueKnowledgeRefreshPolling("processing", MAX_KNOWLEDGE_REFRESH_POLLS - 1)).toBe(true);
    expect(shouldContinueKnowledgeRefreshPolling("processing", MAX_KNOWLEDGE_REFRESH_POLLS)).toBe(false);
    expect(shouldContinueKnowledgeRefreshPolling("ready", 0)).toBe(false);
    expect(shouldContinueKnowledgeRefreshPolling("unavailable", 0)).toBe(false);
  });

  it("retries only network and 5xx failures with 1s, 2s, and 4s backoff", () => {
    expect(knowledgeSummaryRetryDelayMs({ status: 0 }, 0)).toBe(1_000);
    expect(knowledgeSummaryRetryDelayMs({ status: 503 }, 1)).toBe(2_000);
    expect(knowledgeSummaryRetryDelayMs({ status: 500 }, 2)).toBe(4_000);
    expect(knowledgeSummaryRetryDelayMs({ status: 503 }, 3)).toBeNull();
    expect(knowledgeSummaryRetryDelayMs({ status: 401 }, 0)).toBeNull();
    expect(knowledgeSummaryRetryDelayMs({ status: 404 }, 0)).toBeNull();
    expect(knowledgeSummaryRetryDelayMs({ status: 422 }, 0)).toBeNull();
    expect(knowledgeSummaryRetryDelayMs({ status: 429 }, 0)).toBeNull();
  });

  it("stops at ready or unavailable without scheduling another poll", async () => {
    let calls = 0;
    const waits: number[] = [];
    const ready = await refreshKnowledgeSummary({
      fetchSummary: async () => {
        calls += 1;
        return summary(calls < 3 ? "processing" : "ready");
      },
      wait: async (delay) => {
        waits.push(delay);
        return true;
      },
    });
    expect(ready.kind).toBe("ready");
    expect(calls).toBe(3);
    expect(waits).toEqual([2_000, 2_000]);

    const unavailable = await refreshKnowledgeSummary({
      fetchSummary: async () => summary("unavailable"),
      wait: async () => {
        throw new Error("unavailable must not wait");
      },
    });
    expect(unavailable.kind).toBe("unavailable");
  });

  it("times out after eight two-second processing polls instead of showing final zero", async () => {
    let calls = 0;
    const waits: number[] = [];
    const outcome = await refreshKnowledgeSummary({
      fetchSummary: async () => {
        calls += 1;
        return summary("processing");
      },
      wait: async (delay) => {
        waits.push(delay);
        return true;
      },
    });

    expect(outcome).toMatchObject({ kind: "timeout", pollsCompleted: 8 });
    expect(calls).toBe(9);
    expect(waits).toEqual(Array.from({ length: 8 }, () => 2_000));
  });

  it("stops on 404 and exhausts three network retries before reporting an error", async () => {
    const notFound = await refreshKnowledgeSummary({
      fetchSummary: async () => {
        throw { status: 404 };
      },
      wait: async () => {
        throw new Error("404 must not retry");
      },
    });
    expect(notFound).toMatchObject({ kind: "error", classification: "not_found" });

    let calls = 0;
    const waits: number[] = [];
    const serverError = await refreshKnowledgeSummary({
      fetchSummary: async () => {
        calls += 1;
        throw { status: 503 };
      },
      wait: async (delay) => {
        waits.push(delay);
        return true;
      },
    });
    expect(serverError).toMatchObject({ kind: "error", classification: "server" });
    expect(calls).toBe(4);
    expect(waits).toEqual([1_000, 2_000, 4_000]);
  });
});
