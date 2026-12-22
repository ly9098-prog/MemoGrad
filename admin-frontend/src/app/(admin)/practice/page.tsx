"use client";

import { Suspense } from "react";
import { LearnerComingSoon } from "@/components/learner/coming-soon";
import { PracticeSkeleton, PracticeWorkspace } from "@/components/learner/practice/practice-workspace";
import { useAuthStore } from "@/lib/auth/auth-store";

export default function PracticePage() {
  const accessMode = useAuthStore((state) => state.accessMode);

  if (accessMode !== "user") {
    return <LearnerComingSoon title="刷题" />;
  }

  return (
    <Suspense fallback={<PracticeSkeleton />}>
      <PracticeWorkspace />
    </Suspense>
  );
}
