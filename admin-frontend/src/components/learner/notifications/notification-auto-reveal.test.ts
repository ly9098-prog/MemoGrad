import { afterEach, describe, expect, it, vi } from "vitest";
import type { Notification } from "@/lib/notifications/types";
import {
  firstUnreadNotification,
  isUnreadHeadlineVisible,
  resolveInitialNotificationFilter,
  revealUnreadNotification,
  shouldAutoOpenUnreadView,
} from "./notification-auto-reveal";

const baseNotification: Notification = {
  id: 1,
  title: "标题",
  body: "正文",
  audience: "all",
  sent_at: "2026-01-01T00:00:00Z",
  is_read: false,
  read_at: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("notification auto reveal", () => {
  it("picks the first unread notification in list order", () => {
    const items = [
      { ...baseNotification, id: 3, is_read: true },
      { ...baseNotification, id: 2, is_read: false },
      { ...baseNotification, id: 1, is_read: false },
    ];

    expect(firstUnreadNotification(items)?.id).toBe(2);
    expect(firstUnreadNotification(items.map((item) => ({ ...item, is_read: true })))).toBeNull();
  });

  it("opens the unread view only when unread messages live beyond the first page", () => {
    const readOnly = [{ ...baseNotification, id: 1, is_read: true }];
    const withUnread = [
      ...readOnly,
      { ...baseNotification, id: 2, is_read: false },
    ];

    expect(shouldAutoOpenUnreadView(readOnly, 3)).toBe(true);
    expect(shouldAutoOpenUnreadView(readOnly, 0)).toBe(false);
    expect(shouldAutoOpenUnreadView(withUnread, 3)).toBe(false);
    expect(shouldAutoOpenUnreadView(null, 3)).toBe(false);
  });

  it("resolves the first filter once instead of flashing the all view", () => {
    const readOnly = [{ ...baseNotification, id: 1, is_read: true }];
    const withUnread = [
      ...readOnly,
      { ...baseNotification, id: 2, is_read: false },
    ];

    expect(resolveInitialNotificationFilter(null, 3)).toBeNull();
    expect(resolveInitialNotificationFilter(readOnly, null)).toBeNull();
    expect(resolveInitialNotificationFilter(readOnly, 3)).toBe("unread");
    expect(resolveInitialNotificationFilter(withUnread, 3)).toBe("all");
  });

  it("treats only an on-screen headline as already visible", () => {
    expect(isUnreadHeadlineVisible({ top: 120, height: 400 }, 900)).toBe(true);
    expect(isUnreadHeadlineVisible({ top: 700, height: 400 }, 900)).toBe(false);
    expect(isUnreadHeadlineVisible({ top: -40, height: 400 }, 900)).toBe(false);
    expect(isUnreadHeadlineVisible({ top: 120, height: 0 }, 900)).toBe(false);
  });

  it("smoothly reveals offscreen unread articles and skips visible ones", () => {
    const scrollIntoView = vi.fn();
    const elementWithTop = (top: number) => ({
      getBoundingClientRect: () => ({ top, height: 300 }),
      scrollIntoView,
    }) as unknown as HTMLElement;
    vi.stubGlobal("window", {
      innerHeight: 800,
      matchMedia: () => ({ matches: false }),
    });

    expect(revealUnreadNotification(elementWithTop(120))).toBe(false);
    expect(scrollIntoView).not.toHaveBeenCalled();

    expect(revealUnreadNotification(elementWithTop(900))).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({
      behavior: "smooth",
      block: "start",
    });
  });

  it("skips animation when reduced motion is requested", () => {
    const scrollIntoView = vi.fn();
    const element = {
      getBoundingClientRect: () => ({ top: 1200, height: 300 }),
      scrollIntoView,
    } as unknown as HTMLElement;
    vi.stubGlobal("window", {
      innerHeight: 800,
      matchMedia: () => ({ matches: true }),
    });

    expect(revealUnreadNotification(element)).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({
      behavior: "auto",
      block: "start",
    });
  });
});
