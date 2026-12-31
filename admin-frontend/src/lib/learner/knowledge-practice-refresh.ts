import type { QueryClient } from "@tanstack/react-query";
import type { PracticeKnowledgeSummary } from "@/lib/api/learner-types";

export const PENDING_KNOWLEDGE_REFRESH_KEY = "memograd:pending-knowledge-refresh";
export const KNOWLEDGE_REFRESH_POLL_MS = 2_000;
export const MAX_KNOWLEDGE_REFRESH_POLLS = 8;
export const KNOWLEDGE_SUMMARY_RETRY_DELAYS_MS = [1_000, 2_000, 4_000] as const;

export type PendingKnowledgeRefresh = {
  userId: number;
  requestId: string;
  createdAt: number;
};

export function knowledgeMapOverviewQueryKey(userId: number | null | undefined) {
  return ["learner", userId, "knowledge-map-overview"] as const;
}

export function knowledgePracticeQueryKey(
  userId: number | null | undefined,
  subjectId?: number | null,
) {
  return subjectId == null
    ? (["learner", userId, "knowledge-practice"] as const)
    : (["learner", userId, "knowledge-practice", subjectId] as const);
}

export function practiceSubjectsQueryKey(userId: number | null | undefined) {
  return ["learner", userId, "practice-subjects"] as const;
}

export function practiceKnowledgeSummaryQueryKey(
  userId: number | null | undefined,
  requestId: string,
  subjectId?: number | null,
) {
  return subjectId == null
    ? (["learner", userId, "practice-knowledge", requestId] as const)
    : (["learner", userId, "practice-knowledge", requestId, subjectId] as const);
}

export async function invalidateLearnerKnowledgeQueries(
  queryClient: Pick<QueryClient, "invalidateQueries">,
  userId: number,
) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: knowledgeMapOverviewQueryKey(userId) }),
    queryClient.invalidateQueries({ queryKey: knowledgePracticeQueryKey(userId) }),
    queryClient.invalidateQueries({ queryKey: practiceSubjectsQueryKey(userId) }),
  ]);
}

export function rememberPendingKnowledgeRefresh(input: { userId: number; requestId: string }) {
  if (typeof window === "undefined" || !input.requestId) return;
  try {
    const value: PendingKnowledgeRefresh = {
      userId: input.userId,
      requestId: input.requestId,
      createdAt: Date.now(),
    };
    window.sessionStorage.setItem(PENDING_KNOWLEDGE_REFRESH_KEY, JSON.stringify(value));
  } catch {
    // Storage can be unavailable in private or embedded contexts.
  }
}

function readStoredPendingKnowledgeRefresh(): PendingKnowledgeRefresh | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_KNOWLEDGE_REFRESH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingKnowledgeRefresh>;
    if (
      typeof parsed.userId !== "number"
      || typeof parsed.requestId !== "string"
      || !parsed.requestId
    ) {
      return null;
    }
    return {
      userId: parsed.userId,
      requestId: parsed.requestId,
      createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : 0,
    };
  } catch {
    return null;
  }
}

export function readPendingKnowledgeRefresh(
  userId: number | null | undefined,
): PendingKnowledgeRefresh | null {
  if (userId == null) return null;
  const value = readStoredPendingKnowledgeRefresh();
  return value?.userId === userId ? value : null;
}

export function clearPendingKnowledgeRefresh(requestId?: string) {
  if (typeof window === "undefined") return;
  try {
    if (requestId) {
      const current = readStoredPendingKnowledgeRefresh();
      if (current && current.requestId !== requestId) return;
    }
    window.sessionStorage.removeItem(PENDING_KNOWLEDGE_REFRESH_KEY);
  } catch {
    // Storage can be unavailable in private or embedded contexts.
  }
}

export function shouldContinueKnowledgeRefreshPolling(
  status: "processing" | "ready" | "unavailable" | undefined,
  attempt: number,
) {
  return status === "processing" && attempt < MAX_KNOWLEDGE_REFRESH_POLLS;
}

export type KnowledgeSummaryErrorKind =
  | "network"
  | "server"
  | "unauthorized"
  | "not_found"
  | "invalid"
  | "other";

export type KnowledgeSummaryProgress =
  | {
      phase: "processing";
      summary: PracticeKnowledgeSummary;
      pollsCompleted: number;
    }
  | {
      phase: "retrying";
      classification: KnowledgeSummaryErrorKind;
      retryAttempt: number;
    };

export type KnowledgeSummaryOutcome =
  | { kind: "ready"; summary: PracticeKnowledgeSummary }
  | { kind: "unavailable"; summary: PracticeKnowledgeSummary }
  | {
      kind: "timeout";
      summary: PracticeKnowledgeSummary;
      pollsCompleted: number;
    }
  | {
      kind: "error";
      classification: KnowledgeSummaryErrorKind;
      error: unknown;
    }
  | { kind: "cancelled" };

export function classifyKnowledgeSummaryError(error: unknown): KnowledgeSummaryErrorKind {
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : undefined;
  if (typeof status !== "number") return "network";
  if (status === 0) return "network";
  if (status === 401) return "unauthorized";
  if (status === 404) return "not_found";
  if (status === 422) return "invalid";
  if (status >= 500) return "server";
  return "other";
}

export function knowledgeSummaryRetryDelayMs(error: unknown, retryAttempt: number) {
  const classification = classifyKnowledgeSummaryError(error);
  if (classification !== "network" && classification !== "server") return null;
  return KNOWLEDGE_SUMMARY_RETRY_DELAYS_MS[retryAttempt] ?? null;
}

export function waitForKnowledgeRefresh(ms: number, signal?: AbortSignal) {
  return new Promise<boolean>((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const finish = (completed: boolean) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(completed);
    };
    const onAbort = () => finish(false);
    const timer = setTimeout(() => finish(true), ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function refreshKnowledgeSummary(input: {
  fetchSummary: (signal?: AbortSignal) => Promise<PracticeKnowledgeSummary>;
  onProgress?: (progress: KnowledgeSummaryProgress) => void;
  signal?: AbortSignal;
  wait?: (ms: number, signal?: AbortSignal) => Promise<boolean>;
}): Promise<KnowledgeSummaryOutcome> {
  const wait = input.wait ?? waitForKnowledgeRefresh;
  let pollsCompleted = 0;
  let retryAttempt = 0;
  while (!input.signal?.aborted) {
    let summary: PracticeKnowledgeSummary;
    try {
      summary = await input.fetchSummary(input.signal);
    } catch (error) {
      if (input.signal?.aborted) return { kind: "cancelled" };
      const classification = classifyKnowledgeSummaryError(error);
      const delay = knowledgeSummaryRetryDelayMs(error, retryAttempt);
      if (delay == null) {
        return { kind: "error", classification, error };
      }
      input.onProgress?.({ phase: "retrying", classification, retryAttempt });
      const completed = await wait(delay, input.signal);
      retryAttempt += 1;
      if (!completed || input.signal?.aborted) return { kind: "cancelled" };
      continue;
    }
    retryAttempt = 0;
    if (summary.status === "ready") return { kind: "ready", summary };
    if (summary.status === "unavailable") return { kind: "unavailable", summary };

    input.onProgress?.({ phase: "processing", summary, pollsCompleted });
    if (pollsCompleted >= MAX_KNOWLEDGE_REFRESH_POLLS) {
      return { kind: "timeout", summary, pollsCompleted };
    }
    const completed = await wait(KNOWLEDGE_REFRESH_POLL_MS, input.signal);
    if (!completed || input.signal?.aborted) return { kind: "cancelled" };
    pollsCompleted += 1;
  }
  return { kind: "cancelled" };
}
