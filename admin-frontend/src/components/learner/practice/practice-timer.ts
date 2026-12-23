"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Per-question visit timer.
 *
 * - Settles the visit duration whenever the question changes or the view unmounts.
 * - Pauses while the document is hidden and reports that background time
 *   separately so the session duration excludes it.
 */
export function useQuestionTimer({
  questionId,
  onSettle,
  onBackground,
}: {
  questionId: number;
  onSettle: (questionId: number, seconds: number) => void;
  onBackground: (ms: number) => void;
}) {
  const [nowMs, setNowMs] = useState(Date.now);
  const startRef = useRef(0);
  const hiddenAtRef = useRef<number | null>(null);

  function visitSeconds() {
    const end = hiddenAtRef.current ?? performance.now();
    return Math.max(0, (end - startRef.current) / 1000);
  }

  useEffect(() => {
    startRef.current = hiddenAtRef.current ?? performance.now();
    return () => onSettle(questionId, visitSeconds());
  }, [questionId, onSettle]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 1_000);
    const onVisibilityChange = () => {
      if (document.hidden) {
        hiddenAtRef.current ??= performance.now();
        return;
      }
      if (hiddenAtRef.current != null) {
        const delta = performance.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        startRef.current += delta;
        onBackground(delta);
        setNowMs(Date.now());
      }
    };
    onVisibilityChange();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [onBackground]);

  return { nowMs, visitSeconds };
}
