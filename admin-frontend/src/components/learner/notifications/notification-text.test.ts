import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NotificationText } from "./notification-text";

describe("NotificationText", () => {
  it("renders safe links in a new tab and escapes HTML as plain text", () => {
    const html = renderToStaticMarkup(createElement(NotificationText, {
      text: '请查看 https://example.com/a?x=1&y=2。\n<script>alert("x")</script> javascript:alert(1)',
    }));
    expect(html).toContain('href="https://example.com/a?x=1&amp;y=2"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain('href="javascript:');
  });

  it("renders plain text without any links when no http URL exists", () => {
    const html = renderToStaticMarkup(createElement(NotificationText, {
      text: "第一行\n第二行 <b>不是 HTML</b>",
    }));
    expect(html).not.toContain("<a ");
    expect(html).toContain("&lt;b&gt;不是 HTML&lt;/b&gt;");
    expect(html).toContain("whitespace-pre-wrap");
  });
});
