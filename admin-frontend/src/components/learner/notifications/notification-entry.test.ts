import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationEntry } from "./notification-entry";
import { readFileSync } from "node:fs";

const state = vi.hoisted(() => ({ unreadCount: 0 }));

vi.mock("@/lib/notifications/hooks", () => ({
  useLearnerUnreadCount: () => ({ data: { unread_count: state.unreadCount } }),
}));
vi.mock("@/lib/auth/auth-store", () => ({
  useAuthStore: (selector: (value: { isAuthenticated: boolean }) => unknown) =>
    selector({ isAuthenticated: true }),
}));

describe("workbench notification entry", () => {
  beforeEach(() => {
    state.unreadCount = 0;
  });

  it("remains a usable bell link when there are no unread notifications", () => {
    const html = renderToStaticMarkup(createElement(NotificationEntry));
    expect(html).toContain('href="/notifications"');
    expect(html).toContain('class="lucide lucide-bell');
    expect(html).not.toContain("🔔");
    expect(html).toContain("消息");
    expect(html).toContain('aria-label="查看消息通知"');
    expect(html).not.toContain("未读消息");
    expect(html).not.toContain("data-notification-dot");
    expect(html).toContain("data-notification-entry");
    expect(html).not.toMatch(/<a[^>]*class="[^"]*\bhidden\b/);
  });

  it("shows a red dot on the bell icon and keeps the unread count accessible", () => {
    state.unreadCount = 7;
    const html = renderToStaticMarkup(createElement(NotificationEntry));
    expect(html).toContain('href="/notifications"');
    expect(html).toContain('aria-label="查看消息通知，未读消息 7 条"');
    expect(html.match(/data-notification-dot/g)).toHaveLength(1);
    expect(html).toContain("bg-[#D64545]");
    expect(html).not.toContain('role="dialog"');
  });

  it("keeps a single red dot and preserves the accessible count for large inboxes", () => {
    state.unreadCount = 120;
    const html = renderToStaticMarkup(createElement(NotificationEntry));
    expect(html.match(/data-notification-dot/g)).toHaveLength(1);
    expect(html).toContain('aria-label="查看消息通知，未读消息 120 条"');
    expect(html).not.toContain("99+");
  });

  it("mounts the entry in the workbench header actions, not only in a standalone component", () => {
    const source = readFileSync(new URL("../dashboard/learner-dashboard.tsx", import.meta.url), "utf8");
    expect(source).toMatch(/import \{ NotificationEntry \} from "\.\.\/notifications\/notification-entry"/);
    const header = source.slice(
      source.indexOf("<header className={styles.welcome}>"),
      source.indexOf("</header>"),
    );
    expect(header).toContain("flex flex-wrap items-center gap-4");
    expect(header).toContain("<NotificationEntry />");
    expect(source.match(/<NotificationEntry \/>/g)).toHaveLength(1);
  });
});
