"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import { useAuthStore } from "@/lib/auth/auth-store";
import { useLearnerUnreadCount } from "@/lib/notifications/hooks";
import { NotificationUnreadBadge } from "./notification-unread-badge";

export function NotificationEntry() {
  const authenticated = useAuthStore((state) => state.isAuthenticated);
  const unreadCount = useLearnerUnreadCount(authenticated).data?.unread_count ?? 0;
  const label = unreadCount > 0 ? `查看消息通知，未读消息 ${unreadCount} 条` : "查看消息通知";
  return (
    <Link
      href="/notifications"
      title={label}
      aria-label={label}
      data-notification-entry
      className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-primary/20 bg-card px-4 text-sm font-medium text-primary no-underline shadow-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
    >
      <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden="true">
        <Bell size={18} aria-hidden="true" />
        <NotificationUnreadBadge unreadCount={unreadCount} />
      </span>
      <span>消息</span>
    </Link>
  );
}
