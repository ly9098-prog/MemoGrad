"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/lib/auth/auth-store";
import { NotificationsWorkspace } from "@/components/learner/notifications/notifications-workspace";

export default function NotificationsPage() {
  const accessMode = useAuthStore((state) => state.accessMode);
  const router = useRouter();
  useEffect(() => {
    if (accessMode === "admin") router.replace("/notification-management");
  }, [accessMode, router]);
  if (accessMode !== "user") return null;
  return <NotificationsWorkspace />;
}
