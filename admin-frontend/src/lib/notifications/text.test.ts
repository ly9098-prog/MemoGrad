import { describe, expect, it } from "vitest";
import {
  audienceLabel,
  deliveryChannelLabel,
  isHttpUrl,
  notificationPreviewText,
  tokenizeNotificationText,
} from "./text";

describe("notification safe text tokenizer", () => {
  it("links http and https URLs inside Chinese text without swallowing nearby words", () => {
    const segments = tokenizeNotificationText(
      "请访问https://example.com/a?x=1&y=2查看详情，或 http://example.org/docs。",
    );
    expect(segments).toEqual([
      { type: "text", value: "请访问" },
      { type: "link", value: "https://example.com/a?x=1&y=2", href: "https://example.com/a?x=1&y=2" },
      { type: "text", value: "查看详情，或 " },
      { type: "link", value: "http://example.org/docs", href: "http://example.org/docs" },
      { type: "text", value: "。" },
    ]);
  });

  it("strips trailing sentence punctuation from links", () => {
    expect(tokenizeNotificationText("打开 https://example.com/path.")).toEqual([
      { type: "text", value: "打开 " },
      { type: "link", value: "https://example.com/path", href: "https://example.com/path" },
      { type: "text", value: "." },
    ]);
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "ftp://files.example.com/a",
    "//example.com/protocol-relative",
    "http://",
  ])("does not turn unsafe or malformed value into a link: %s", (value) => {
    expect(tokenizeNotificationText(`前文 ${value} 后文`)).toEqual([
      { type: "text", value: `前文 ${value} 后文` },
    ]);
  });

  it("keeps HTML-looking text as plain text segments", () => {
    const value = '<img src=x onerror="alert(1)"><b>粗体</b>';
    expect(tokenizeNotificationText(value)).toEqual([{ type: "text", value }]);
  });

  it("accepts only http and https absolute URLs", () => {
    expect(isHttpUrl("https://example.com")).toBe(true);
    expect(isHttpUrl("http://example.com")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("mailto:user@example.com")).toBe(false);
    expect(isHttpUrl("/notifications/1")).toBe(false);
  });

  it("labels audiences consistently", () => {
    expect(audienceLabel("all")).toBe("全体用户");
    expect(audienceLabel("selected")).toBe("定向用户");
  });

  it("labels delivery channels consistently", () => {
    expect(deliveryChannelLabel("station")).toBe("仅站内通知");
    expect(deliveryChannelLabel("email")).toBe("仅邮件");
    expect(deliveryChannelLabel("both")).toBe("站内通知 + 邮件");
  });
});

describe("notificationPreviewText", () => {
  it("collapses whitespace for a compact summary", () => {
    expect(notificationPreviewText("第一行\n\n第二行\t内容")).toBe("第一行 第二行 内容");
    expect(notificationPreviewText("   ")).toBe("");
  });

  it("truncates long summaries without splitting emoji", () => {
    const preview = notificationPreviewText("通知".repeat(20) + "😀😀", 41);
    const chars = Array.from(preview);

    expect(chars).toHaveLength(42);
    expect(chars.at(-2)).toBe("😀");
    expect(chars.at(-1)).toBe("…");
  });
});
