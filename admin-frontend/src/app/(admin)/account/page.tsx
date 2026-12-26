"use client";

import { useAuthStore } from "@/lib/auth/auth-store";
import { LearnerProfile } from "@/components/profile/learner-profile";

export default function AccountPage() {
  const user = useAuthStore((state) => state.learnerUser);
  const accessMode = useAuthStore((state) => state.accessMode);
  if (accessMode === "admin" || !user) return null;
  return <LearnerProfile key={user.id} user={user} />;
}
