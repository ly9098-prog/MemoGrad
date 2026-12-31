"use client";

import { Suspense } from "react";
import { LearnerComingSoon } from "@/components/learner/coming-soon";
import { ReviewWorkspace } from "@/components/learner/mistakes/review-workspace";
import { useAuthStore } from "@/lib/auth/auth-store";

export default function MistakesReviewPage() {
  const accessMode = useAuthStore((state) => state.accessMode);

  if (accessMode !== "user") {
    return <LearnerComingSoon title="今日复习" />;
  }

  return (
    <Suspense
      fallback={
        <div className="grid min-h-[60dvh] place-items-center text-sm text-muted-foreground" role="status">
          正在准备今日复习…
        </div>
      }
    >
      <ReviewWorkspace />
    </Suspense>
  );
}
