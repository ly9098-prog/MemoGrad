"use client";

import { useEffect, useRef } from "react";
import { useAuthStore } from "@/lib/auth/auth-store";
import { useMarkLearnerNotificationRead } from "@/lib/notifications/hooks";

export function useVisibleNotificationRead(
  id: number,
  isRead: boolean,
  enabled: boolean,
  onReadStart?: (id: number) => void,
) {
  const contentRef = useRef<HTMLDivElement>(null);
  const userId = useAuthStore((state) => state.learnerUser?.id);
  const mutation = useMarkLearnerNotificationRead(id, { keepInList: true });
  const { mutate, isPending, isError, isSuccess } = mutation;

  useEffect(() => {
    const content = contentRef.current;
    if (!content || !enabled || isRead || isPending || isError || isSuccess) return;
    let visible = false;
    let attempted = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const schedule = () => {
      cancel();
      if (!visible || attempted || document.visibilityState !== "visible") return;
      timer = setTimeout(() => {
        const auth = useAuthStore.getState();
        if (auth.accessMode !== "user" || auth.learnerUser?.id !== userId) return;
        attempted = true;
        onReadStart?.(id);
        mutate();
      }, 700);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    }, { rootMargin: "-24px 0px -24px 0px" });
    observer.observe(content);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      cancel();
      observer.disconnect();
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [enabled, id, isRead, isPending, isError, isSuccess, mutate, onReadStart, userId]);

  return { contentRef, mutation };
}
