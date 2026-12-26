import { prefersReducedMotion } from "@/lib/motion/spring";
import type { Notification } from "@/lib/notifications/types";

const COMFORTABLE_HEADLINE_RATIO = 0.72;

export function firstUnreadNotification(items: Notification[]) {
  return items.find((item) => !item.is_read) ?? null;
}

export function shouldAutoOpenUnreadView(
  items: Notification[] | null,
  unreadCount: number | null,
) {
  return items !== null
    && unreadCount !== null
    && unreadCount > 0
    && firstUnreadNotification(items) === null;
}

export function resolveInitialNotificationFilter(
  items: Notification[] | null,
  unreadCount: number | null,
) {
  if (items === null || unreadCount === null) return null;
  return shouldAutoOpenUnreadView(items, unreadCount) ? "unread" : "all";
}

export function isUnreadHeadlineVisible(
  rect: { top: number; height: number },
  viewportHeight: number,
) {
  if (rect.height <= 0 || viewportHeight <= 0) return false;
  return rect.top >= 0 && rect.top <= viewportHeight * COMFORTABLE_HEADLINE_RATIO;
}

export function revealUnreadNotification(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  if (rect.height <= 0 || isUnreadHeadlineVisible(rect, window.innerHeight)) {
    return false;
  }
  element.scrollIntoView({
    behavior: prefersReducedMotion() ? "auto" : "smooth",
    block: "start",
  });
  return true;
}
