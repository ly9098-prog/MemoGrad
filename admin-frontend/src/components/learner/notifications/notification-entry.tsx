"use client";

import Link from "next/link";
import { NotificationUnreadBadge } from "./notification-unread-badge";

export function NotificationEntry() {
  return (
    <Link
      href="/notifications"
      title="查看消息通知"
      data-notification-entry
      className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-primary/20 bg-card px-4 text-sm font-medium text-primary no-underline shadow-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
    >
      <span className="text-base leading-none" aria-hidden="true">🔔</span>
      <span>消息</span>
      <NotificationUnreadBadge />
    </Link>
  );
}
