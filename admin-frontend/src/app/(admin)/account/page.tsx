"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuthStore } from "@/lib/auth/auth-store";
import { LearnerProfile } from "@/components/profile/learner-profile";

export default function AccountPage() {
  const user = useAuthStore((state) => state.learnerUser);
  const accessMode = useAuthStore((state) => state.accessMode);
  const router = useRouter();
  useEffect(() => {
    if (accessMode === "admin") router.replace("/profile");
  }, [accessMode, router]);
  if (accessMode === "admin" || !user) return null;
  return <LearnerProfile key={user.id} user={user} />;
}
