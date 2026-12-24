"use client";

export function NotificationUnreadBadge({ unreadCount }: { unreadCount: number }) {
  if (unreadCount <= 0) return null;
  return (
    <span
      data-notification-dot
      aria-hidden="true"
      className="pointer-events-none absolute right-0 top-0 h-2 w-2 rounded-full bg-[#D64545] ring-2 ring-card"
    />
  );
}
