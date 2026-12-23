"use client";

import { useLearnerUnreadCount } from "@/lib/notifications/hooks";
import { useAuthStore } from "@/lib/auth/auth-store";

export function NotificationUnreadBadge({ compact = false }: { compact?: boolean }) {
  const authenticated = useAuthStore((state) => state.isAuthenticated);
  const unreadCount = useLearnerUnreadCount(authenticated).data?.unread_count ?? 0;
  if (unreadCount <= 0) return null;
  const display = unreadCount > 99 ? "99+" : String(unreadCount);
  if (compact) {
    return (
      <span
        title={`未读消息 ${unreadCount} 条`}
        aria-hidden="true"
        className="absolute right-1 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-semibold leading-none tabular-nums text-primary-foreground ring-2 ring-[var(--sidebar)]"
      >
        {unreadCount > 9 ? "9+" : unreadCount}
      </span>
    );
  }
  return (
    <span
      title={`未读消息 ${unreadCount} 条`}
      aria-label={`未读消息 ${unreadCount} 条`}
      className="ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold tabular-nums text-primary-foreground"
    >
      {display}
    </span>
  );
}
