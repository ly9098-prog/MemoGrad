"use client";

import { Suspense } from "react";
import { LearnerComingSoon } from "@/components/learner/coming-soon";
import { PracticeWorkspace } from "@/components/learner/practice/practice-workspace";
import { useAuthStore } from "@/lib/auth/auth-store";

function PracticeFallback() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="h-8 w-48 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div className="h-40 animate-pulse rounded-[18px] bg-muted motion-reduce:animate-none" />
      <div className="h-28 animate-pulse rounded-[18px] bg-muted motion-reduce:animate-none" />
    </div>
  );
}

export default function PracticePage() {
  const accessMode = useAuthStore((state) => state.accessMode);

  if (accessMode !== "user") {
    return <LearnerComingSoon title="刷题" />;
  }

  return (
    <Suspense fallback={<PracticeFallback />}>
      <PracticeWorkspace />
    </Suspense>
  );
}