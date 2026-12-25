import { describe, expect, it } from "vitest";
import {
  blocksToEditorHtml,
  countNotificationImages,
  editorRootToNotificationBlocks,
  isSafeNotificationImageUrl,
  normalizeNotificationBlocks,
  notificationBlocksFromPlainText,
  notificationBlocksToPlainText,
} from "./content";
import type { NotificationContentBlock } from "./types";

function textNode(value: string) {
  return { nodeType: 3, nodeValue: value };
}

function elementNode(tagName: string, ...childNodes: unknown[]) {
  return {
    nodeType: 1,
    tagName,
    childNodes,
    children: childNodes.filter((child) => (child as { nodeType?: number }).nodeType === 1),
    getAttribute: () => null,
  };
}

describe("notification rich content normalization", () => {
  it("drops empty blocks, merges adjacent spans and canonicalizes marks", () => {
    const blocks: NotificationContentBlock[] = [
      { type: "paragraph", spans: [{ text: "  " }] },
      {
        type: "paragraph",
        spans: [
          { text: "你好", marks: ["strike", "bold", "bold"] },
          { text: "世界", marks: ["bold", "strike"] },
          { text: "！", marks: ["italic"] },
        ],
      },
      { type: "list", ordered: true, items: [[{ text: " " }], [{ text: "第一项" }]] },
      { type: "image", url: "javascript:alert(1)" },
      { type: "image", url: "https://api.example.test/static/notification-images/a.webp", alt: " 图 " },
    ];
    const normalized = normalizeNotificationBlocks(blocks);
    expect(normalized).toHaveLength(3);
    expect(normalized[0]).toEqual({
      type: "paragraph",
      spans: [
        { text: "你好世界", marks: ["bold", "strike"] },
        { text: "！", marks: ["italic"] },
      ],
    });
    expect(normalized[1]).toEqual({
      type: "list",
      ordered: true,
      items: [[{ text: "第一项", marks: [] }]],
    });
    expect(normalized[2]).toEqual({
      type: "image",
      url: "https://api.example.test/static/notification-images/a.webp",
      alt: "图",
    });
    expect(countNotificationImages(normalized)).toBe(1);
  });

  it("derives the stored plain text body and parses legacy text back into blocks", () => {
    const blocks = normalizeNotificationBlocks([
      { type: "heading", level: 2, spans: [{ text: "重要提醒" }] },
      { type: "paragraph", spans: [{ text: "第一段" }] },
      { type: "list", ordered: false, items: [[{ text: "甲" }], [{ text: "乙" }]] },
      { type: "quote", spans: [{ text: "引用" }] },
      { type: "image", url: "https://api.example.test/a.png", alt: "图" },
    ]);
    expect(notificationBlocksToPlainText(blocks)).toBe(
      "重要提醒\n\n第一段\n\n甲\n乙\n\n引用\n\n[图片]",
    );
    expect(notificationBlocksFromPlainText("第一段\n第二行\n\n第二段")).toEqual([
      { type: "paragraph", spans: [{ text: "第一段\n第二行", marks: [] }] },
      { type: "paragraph", spans: [{ text: "第二段", marks: [] }] },
    ]);
    expect(notificationBlocksFromPlainText("   ")).toEqual([]);
  });

  it("renders editor HTML with escaped text and semantic blocks", () => {
    const html = blocksToEditorHtml([
      { type: "heading", level: 2, spans: [{ text: "标题" }] },
      {
        type: "paragraph",
        spans: [
          { text: "<script>", marks: ["bold"] },
          { text: "换行\n第二行", marks: ["italic"] },
        ],
      },
      { type: "list", ordered: true, items: [[{ text: "一" }], [{ text: "二" }]] },
      { type: "quote", spans: [{ text: "引用" }] },
      { type: "image", url: "https://api.example.test/a.png?a=1&b=2", alt: "\"图\"" },
    ]);
    expect(html).toContain("<h3>标题</h3>");
    expect(html).toContain("<strong>&lt;script&gt;</strong>");
    expect(html).toContain("<em>换行<br>第二行</em>");
    expect(html).toContain("<ol><li>一</li><li>二</li></ol>");
    expect(html).toContain("<blockquote>引用</blockquote>");
    expect(html).toContain(
      '<img src="https://api.example.test/a.png?a=1&amp;b=2" alt="&quot;图&quot;">',
    );
    expect(blocksToEditorHtml([])).toBe("<p><br></p>");
  });

  it("only accepts http(s) image URLs", () => {
    expect(isSafeNotificationImageUrl("https://cdn.example.test/a.png")).toBe(true);
    expect(isSafeNotificationImageUrl("http://cdn.example.test/a.png")).toBe(true);
    expect(isSafeNotificationImageUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeNotificationImageUrl("https://cdn.example.test/a b.png")).toBe(false);
  });

  it("preserves block boundaries inside quotes and list items", () => {
    const root = elementNode(
      "DIV",
      elementNode(
        "BLOCKQUOTE",
        textNode("\n  "),
        elementNode("P", textNode("第一段")),
        textNode("\n  "),
        elementNode("P", textNode("第二段")),
      ),
      elementNode(
        "UL",
        elementNode(
          "LI",
          elementNode("P", textNode("列表第一段")),
          elementNode("P", textNode("列表第二段")),
        ),
      ),
    );
    const blocks = editorRootToNotificationBlocks(root as unknown as HTMLElement);
    expect(blocks).toEqual([
      { type: "quote", spans: [{ text: "第一段\n第二段", marks: [] }] },
      {
        type: "list",
        ordered: false,
        items: [[{ text: "列表第一段\n列表第二段", marks: [] }]],
      },
    ]);
    expect(blocksToEditorHtml(blocks)).toContain(
      "<blockquote>第一段<br>第二段</blockquote>",
    );
  });
});
