"use client";

import { LearnerComingSoon } from "@/components/learner/coming-soon";
import { MistakesWorkspace } from "@/components/learner/mistakes/mistakes-workspace";
import { useAuthStore } from "@/lib/auth/auth-store";

export default function MistakesPage() {
  const accessMode = useAuthStore((state) => state.accessMode);

  if (accessMode !== "user") {
    return <LearnerComingSoon title="错题本" />;
  }

  return <MistakesWorkspace />;
}