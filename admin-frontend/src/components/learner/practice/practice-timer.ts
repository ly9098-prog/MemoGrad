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
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(0);
  const hiddenAtRef = useRef<number | null>(null);
  const settleRef = useRef(onSettle);
  const backgroundRef = useRef(onBackground);

  useEffect(() => {
    settleRef.current = onSettle;
  }, [onSettle]);

  useEffect(() => {
    backgroundRef.current = onBackground;
  }, [onBackground]);

  useEffect(() => {
    startRef.current = performance.now();
    setElapsed(0);
    const timer = window.setInterval(() => {
      setElapsed(
        Math.max(0, Math.floor((performance.now() - startRef.current) / 1000)),
      );
    }, 1_000);
    return () => {
      window.clearInterval(timer);
      settleRef.current(
        questionId,
        Math.max(0, Math.round((performance.now() - startRef.current) / 1000)),
      );
    };
  }, [questionId]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        hiddenAtRef.current = performance.now();
        return;
      }
      if (hiddenAtRef.current != null) {
        const delta = performance.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        startRef.current += delta;
        backgroundRef.current(delta);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  return elapsed;
}
