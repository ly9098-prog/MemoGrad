"use client";

import { Suspense } from "react";
import { useAuthStore } from "@/lib/auth/auth-store";
import { LearnerComingSoon } from "@/components/learner/coming-soon";
import { KnowledgePracticeLoading, KnowledgePracticeWorkspace } from "@/components/learner/knowledge-practice/knowledge-practice-workspace";

export default function KnowledgePracticePage() {
  const accessMode = useAuthStore(state => state.accessMode);
  if (accessMode !== "user") return <LearnerComingSoon title="知识点练习" />;
  return <Suspense fallback={<KnowledgePracticeLoading />}><KnowledgePracticeWorkspace /></Suspense>;
}
