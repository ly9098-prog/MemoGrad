"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { learnerGet } from "@/lib/learner/api";
import type { PracticeKnowledgeSummary } from "@/lib/api/learner-types";
import {
  clearPendingKnowledgeRefresh,
  invalidateLearnerKnowledgeQueries,
  readPendingKnowledgeRefresh,
  refreshKnowledgeSummary,
} from "@/lib/learner/knowledge-practice-refresh";

/**
 * Resume a bounded refresh when a learner returns to the knowledge page before
 * the result page observes the answer projection becoming ready. Mount with a
 * key that includes userId so switching learners always starts from storage.
 */
export function PendingKnowledgeRefresh({ userId }: { userId: number | null | undefined }) {
  const queryClient = useQueryClient();
  const [pending] = useState(() => readPendingKnowledgeRefresh(userId));
  const settledRequestRef = useRef<string | null>(null);

  useEffect(() => {
    if (!pending || userId == null) return;
    const controller = new AbortController();
    void refreshKnowledgeSummary({
      signal: controller.signal,
      fetchSummary: (signal) => learnerGet<PracticeKnowledgeSummary>(
        "/practice/session/knowledge-summary",
        { request_id: pending.requestId },
        { signal },
      ),
    }).then(async (outcome) => {
      if (controller.signal.aborted) return;
      if (outcome.kind === "ready" || outcome.kind === "unavailable") {
        if (settledRequestRef.current === pending.requestId) return;
        settledRequestRef.current = pending.requestId;
        await invalidateLearnerKnowledgeQueries(queryClient, userId);
        clearPendingKnowledgeRefresh(pending.requestId);
      } else if (outcome.kind === "error" && outcome.classification !== "network"
        && outcome.classification !== "server") {
        clearPendingKnowledgeRefresh(pending.requestId);
      }
    });
    return () => controller.abort();
  }, [pending, queryClient, userId]);

  return null;
}
