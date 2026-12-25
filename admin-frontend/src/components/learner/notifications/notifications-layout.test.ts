import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspace = readFileSync(
  new URL("./notifications-workspace.tsx", import.meta.url),
  "utf8",
);
const stylesheet = readFileSync(
  new URL("./notifications.module.css", import.meta.url),
  "utf8",
);
const article = readFileSync(
  new URL("./notification-article.tsx", import.meta.url),
  "utf8",
);

describe("learner notifications layout", () => {
  it("fills the workspace width without nested centered width caps", () => {
    const pageRule = stylesheet.match(/\.page\s*\{([^}]+)\}/)?.[1] ?? "";
    const articleInnerRule = stylesheet.match(/\.articleInner\s*\{([^}]+)\}/)?.[1] ?? "";

    expect(pageRule).toContain("width: 100%;");
    expect(pageRule).toContain("max-width: none;");
    expect(pageRule).toContain("margin: 0;");
    expect(articleInnerRule).toContain("width: 100%;");
    expect(articleInnerRule).not.toMatch(/max-width/);
    expect(stylesheet).not.toContain("max-width: 960px");
    expect(stylesheet).not.toContain("max-width: 720px");
  });

  it("places the return-home link at the top-left of the header only", () => {
    const header = workspace.slice(
      workspace.indexOf("<header className={styles.header}>"),
      workspace.indexOf("</header>"),
    );
    const footer = workspace.slice(
      workspace.indexOf("function NotificationsFooter"),
      workspace.indexOf("function NotificationsInbox"),
    );

    expect(header).toContain('href="/dashboard"');
    expect(header).toContain("返回首页");
    expect(header.indexOf('href="/dashboard"')).toBeLessThan(header.indexOf("<h1>"));
    expect(footer).not.toContain('href="/dashboard"');
    expect(footer).not.toContain("返回首页");
    expect(workspace.match(/返回首页/g)).toHaveLength(1);
  });

  it("smoothly reveals the first unread notification on entry", () => {
    const articleRule = stylesheet.match(/\.article\s*\{([^}]+)\}/)?.[1] ?? "";

    expect(workspace).toContain("firstUnreadNotification");
    expect(workspace).toContain("revealUnreadNotification");
    expect(workspace).toContain("autoRevealPhase");
    expect(articleRule).toContain("scroll-margin-top");
  });

  it("renders compact rows with a single-open inline reading panel", () => {
    expect(article).toContain("aria-expanded={expanded}");
    expect(article).toContain("aria-controls={panelId}");
    expect(article).toContain("notificationPreviewText");
    expect(article).toContain('tone="inbox"');
    expect(workspace).toContain("expanded={expandedId === notification.id}");
    expect(stylesheet).toContain("-webkit-line-clamp: 2");
    expect(stylesheet).toContain("grid-template-rows: 0fr");
  });

  it("keeps the page header compact in one row with filters and actions", () => {
    const header = workspace.slice(
      workspace.indexOf("<header className={styles.header}>"),
      workspace.indexOf("</header>"),
    );

    expect(header).toContain("LearnerSegmented");
    expect(header).toContain('ariaLabel="消息筛选"');
    expect(header).toContain("全部消息");
    expect(header).toContain("全部已读");
    expect(header).toContain("headerHint");
    expect(workspace).not.toContain("NotificationsToolbar");
    expect(workspace).not.toContain("消息中心");
    expect(workspace).not.toContain("系统公告与个人通知");
    expect(workspace).not.toContain("styles.status");
    expect(workspace).not.toContain("本页消息已全部展示");
    expect(stylesheet).not.toContain(".toolbar");
    expect(stylesheet).not.toContain(".status {");
    expect(stylesheet).not.toContain(".footerBottom");
    const contentRule = stylesheet.match(/\.content\s*\{([^}]+)\}/)?.[1] ?? "";
    expect(contentRule).not.toContain("min-height");
  });
});
