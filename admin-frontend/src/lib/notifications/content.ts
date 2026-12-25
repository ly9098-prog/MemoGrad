import { isHttpUrl } from "./text";
import type {
  NotificationContentBlock,
  NotificationHeadingBlock,
  NotificationImageBlock,
  NotificationListBlock,
  NotificationMark,
  NotificationParagraphBlock,
  NotificationQuoteBlock,
  NotificationSpan,
} from "./types";

export const NOTIFICATION_CONTENT_MAX_BLOCKS = 40;
export const NOTIFICATION_IMAGES_MAX = 12;
export const NOTIFICATION_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const NOTIFICATION_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
export const NOTIFICATION_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const MARK_ORDER: NotificationMark[] = ["bold", "italic", "underline", "strike"];
const MAX_SPAN_LENGTH = 5000;

export function canonicalNotificationMarks(marks: readonly string[] | undefined): NotificationMark[] {
  const present = new Set(marks ?? []);
  return MARK_ORDER.filter((mark) => present.has(mark));
}

function sameMarks(left: readonly NotificationMark[], right: readonly NotificationMark[]): boolean {
  return left.length === right.length && left.every((mark, index) => mark === right[index]);
}

export function normalizeNotificationSpans(spans: readonly NotificationSpan[]): NotificationSpan[] {
  const normalized: NotificationSpan[] = [];
  for (const span of spans) {
    const text = String(span.text ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    if (!text) continue;
    const marks = canonicalNotificationMarks(span.marks);
    const previous = normalized[normalized.length - 1];
    if (previous && sameMarks(previous.marks ?? [], marks) && previous.text.length + text.length <= MAX_SPAN_LENGTH) {
      previous.text += text;
      continue;
    }
    normalized.push({ text, marks });
  }
  return normalized;
}

export function isSafeNotificationImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 1024 || /\s/.test(trimmed)) return false;
  return isHttpUrl(trimmed);
}

export function normalizeNotificationBlocks(
  blocks: readonly NotificationContentBlock[] | null | undefined,
): NotificationContentBlock[] {
  if (!blocks?.length) return [];
  const normalized: NotificationContentBlock[] = [];
  for (const block of blocks) {
    if (block.type === "paragraph") {
      const spans = normalizeNotificationSpans(block.spans ?? []);
      if (spans.some((span) => span.text.trim())) {
        const paragraph: NotificationParagraphBlock = { type: "paragraph", spans };
        normalized.push(paragraph);
      }
      continue;
    }
    if (block.type === "heading") {
      const spans = normalizeNotificationSpans(block.spans ?? []);
      if (spans.some((span) => span.text.trim())) {
        const heading: NotificationHeadingBlock = {
          type: "heading",
          level: block.level === 3 ? 3 : 2,
          spans,
        };
        normalized.push(heading);
      }
      continue;
    }
    if (block.type === "quote") {
      const spans = normalizeNotificationSpans(block.spans ?? []);
      if (spans.some((span) => span.text.trim())) {
        const quote: NotificationQuoteBlock = { type: "quote", spans };
        normalized.push(quote);
      }
      continue;
    }
    if (block.type === "list") {
      const items: NotificationSpan[][] = [];
      for (const item of block.items ?? []) {
        const spans = normalizeNotificationSpans(item);
        if (spans.some((span) => span.text.trim())) items.push(spans);
      }
      if (items.length) {
        const list: NotificationListBlock = {
          type: "list",
          ordered: Boolean(block.ordered),
          items,
        };
        normalized.push(list);
      }
      continue;
    }
    if (block.type === "image") {
      const url = block.url.trim();
      if (!isSafeNotificationImageUrl(url)) continue;
      const image: NotificationImageBlock = {
        type: "image",
        url,
        alt: (block.alt ?? "").trim().slice(0, 160),
      };
      normalized.push(image);
    }
  }
  return normalized;
}

function spansText(spans: readonly NotificationSpan[]): string {
  return spans.map((span) => span.text).join("");
}

export function notificationBlocksToPlainText(blocks: readonly NotificationContentBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === "image") {
      parts.push("[图片]");
      continue;
    }
    if (block.type === "list") {
      const lines = block.items
        .map((item) => spansText(item).trim())
        .filter(Boolean);
      if (lines.length) parts.push(lines.join("\n"));
      continue;
    }
    const text = spansText(block.spans).trim();
    if (text) parts.push(text);
  }
  return parts.join("\n\n");
}

export function notificationBlocksFromPlainText(body: string): NotificationContentBlock[] {
  const normalized = String(body ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!normalized) return [];
  return normalized
    .split(/\n[ \t]*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => ({
      type: "paragraph" as const,
      spans: [{ text: part, marks: [] }],
    }));
}

export function countNotificationImages(blocks: readonly NotificationContentBlock[]): number {
  return blocks.filter((block) => block.type === "image").length;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function spansToEditorHtml(spans: readonly NotificationSpan[]): string {
  return spans.map((span) => {
    let html = escapeHtml(span.text).replace(/\n/g, "<br>");
    const marks = canonicalNotificationMarks(span.marks);
    if (marks.includes("strike")) html = `<s>${html}</s>`;
    if (marks.includes("underline")) html = `<u>${html}</u>`;
    if (marks.includes("italic")) html = `<em>${html}</em>`;
    if (marks.includes("bold")) html = `<strong>${html}</strong>`;
    return html;
  }).join("");
}

export function blocksToEditorHtml(blocks: readonly NotificationContentBlock[]): string {
  const normalized = normalizeNotificationBlocks(blocks);
  if (!normalized.length) return "<p><br></p>";
  const html = normalized.map((block) => {
    if (block.type === "heading") {
      const tag = block.level === 3 ? "h4" : "h3";
      return `<${tag}>${spansToEditorHtml(block.spans)}</${tag}>`;
    }
    if (block.type === "quote") {
      return `<blockquote>${spansToEditorHtml(block.spans)}</blockquote>`;
    }
    if (block.type === "list") {
      const tag = block.ordered ? "ol" : "ul";
      const items = block.items
        .map((item) => `<li>${spansToEditorHtml(item) || "<br>"}</li>`)
        .join("");
      return `<${tag}>${items}</${tag}>`;
    }
    if (block.type === "image") {
      const alt = escapeHtml(block.alt || "通知图片");
      return `<p><img src="${escapeHtml(block.url)}" alt="${alt}"></p>`;
    }
    return `<p>${spansToEditorHtml(block.spans) || "<br>"}</p>`;
  }).join("");
  return html || "<p><br></p>";
}

type InlineItem =
  | { kind: "spans"; spans: NotificationSpan[] }
  | { kind: "image"; url: string; alt: string };

const BLOCK_TAGS = new Set([
  "P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6",
  "BLOCKQUOTE", "UL", "OL", "FIGURE", "SECTION", "ARTICLE", "HR",
]);
const MARK_TAGS: Record<string, NotificationMark> = {
  STRONG: "bold",
  B: "bold",
  EM: "italic",
  I: "italic",
  U: "underline",
  S: "strike",
  STRIKE: "strike",
  DEL: "strike",
};

function marksFromElement(element: Element, inherited: readonly NotificationMark[]): NotificationMark[] {
  const marks = new Set<NotificationMark>(inherited);
  const tagMark = MARK_TAGS[element.tagName];
  if (tagMark) marks.add(tagMark);
  const style = element.getAttribute("style") ?? "";
  if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) marks.add("bold");
  if (/font-style\s*:\s*italic/i.test(style)) marks.add("italic");
  if (/text-decoration[^;]*underline/i.test(style)) marks.add("underline");
  if (/text-decoration[^;]*line-through/i.test(style)) marks.add("strike");
  return MARK_ORDER.filter((mark) => marks.has(mark));
}

function pushText(
  spans: NotificationSpan[],
  text: string,
  marks: readonly NotificationMark[],
): void {
  if (!text) return;
  const cleaned = text.replace(/\u00a0/g, " ");
  const previous = spans[spans.length - 1];
  if (
    previous &&
    sameMarks(previous.marks ?? [], marks) &&
    previous.text.length + cleaned.length <= MAX_SPAN_LENGTH
  ) {
    previous.text += cleaned;
    return;
  }
  spans.push({ text: cleaned, marks: [...marks] });
}

function flushInlineSpans(items: InlineItem[], current: NotificationSpan[]): void {
  if (!current.length) return;
  const spans = normalizeNotificationSpans(current.splice(0, current.length));
  if (spans.length) items.push({ kind: "spans", spans });
}

type InlineWalkState = {
  hasContent: boolean;
  needsBreak: boolean;
};

function currentEndsWithNewline(spans: readonly NotificationSpan[]): boolean {
  const previous = spans[spans.length - 1];
  return Boolean(previous && previous.text.endsWith("\n"));
}

function appendBlockSeparator(
  current: NotificationSpan[],
  state: InlineWalkState,
): void {
  if (!state.needsBreak) return;
  state.needsBreak = false;
  if (!current.length || currentEndsWithNewline(current)) return;
  pushText(current, "\n", []);
}

function walkInlineNode(
  node: Node,
  inheritedMarks: readonly NotificationMark[],
  items: InlineItem[],
  current: NotificationSpan[],
  state: InlineWalkState,
): void {
  if (node.nodeType === 3) {
    const text = node.nodeValue ?? "";
    if (!text) return;
    if (state.needsBreak && !text.trim()) return;
    appendBlockSeparator(current, state);
    pushText(current, text, inheritedMarks);
    state.hasContent = true;
    return;
  }
  if (node.nodeType !== 1) return;
  const element = node as Element;
  const tag = element.tagName;
  if (tag === "SCRIPT" || tag === "STYLE") return;
  if (tag === "BR") {
    appendBlockSeparator(current, state);
    pushText(current, "\n", inheritedMarks);
    state.hasContent = true;
    return;
  }
  if (tag === "IMG") {
    flushInlineSpans(items, current);
    state.needsBreak = false;
    const url = (element.getAttribute("src") ?? "").trim();
    if (isSafeNotificationImageUrl(url)) {
      items.push({
        kind: "image",
        url,
        alt: (element.getAttribute("alt") ?? "").trim() || "通知图片",
      });
    }
    state.hasContent = true;
    return;
  }
  const isBlock = BLOCK_TAGS.has(tag);
  if (isBlock && state.hasContent) state.needsBreak = true;
  const childMarks = marksFromElement(element, inheritedMarks);
  const hasBlocks = hasBlockChildren(element);
  const childNodes = Array.from(element.childNodes).filter(
    (child) =>
      !(hasBlocks && child.nodeType === 3 && !(child.nodeValue ?? "").trim()),
  );
  for (const child of childNodes) {
    walkInlineNode(child, childMarks, items, current, state);
  }
  if (isBlock && state.hasContent) state.needsBreak = true;
}

function inlineItemsFor(element: Element): InlineItem[] {
  const items: InlineItem[] = [];
  const current: NotificationSpan[] = [];
  const state: InlineWalkState = { hasContent: false, needsBreak: false };
  const ignoreWhitespace = hasBlockChildren(element);
  for (const child of Array.from(element.childNodes)) {
    if (ignoreWhitespace && child.nodeType === 3 && !(child.nodeValue ?? "").trim()) continue;
    walkInlineNode(child, [], items, current, state);
  }
  flushInlineSpans(items, current);
  return items;
}

function appendInlineBlocks(
  items: InlineItem[],
  blocks: NotificationContentBlock[],
  kind: "paragraph" | "heading" | "quote",
  level: 2 | 3 = 2,
): void {
  for (const item of items) {
    if (item.kind === "image") {
      blocks.push({ type: "image", url: item.url, alt: item.alt });
      continue;
    }
    if (!item.spans.some((span) => span.text.trim())) continue;
    if (kind === "heading") {
      blocks.push({ type: "heading", level, spans: item.spans });
    } else if (kind === "quote") {
      blocks.push({ type: "quote", spans: item.spans });
    } else {
      blocks.push({ type: "paragraph", spans: item.spans });
    }
  }
}

function addImageElement(element: Element, blocks: NotificationContentBlock[]): void {
  const url = (element.getAttribute("src") ?? "").trim();
  if (!isSafeNotificationImageUrl(url)) return;
  blocks.push({
    type: "image",
    url,
    alt: (element.getAttribute("alt") ?? "").trim() || "通知图片",
  });
}

function hasBlockChildren(element: Element): boolean {
  return Array.from(element.children).some((child) => BLOCK_TAGS.has(child.tagName));
}

function parseBlockElement(element: Element, blocks: NotificationContentBlock[]): void {
  const tag = element.tagName;
  if (tag === "UL" || tag === "OL") {
    const items: NotificationSpan[][] = [];
    for (const child of Array.from(element.children)) {
      if (child.tagName !== "LI") continue;
      const spans: NotificationSpan[] = [];
      for (const item of inlineItemsFor(child)) {
        if (item.kind === "image") {
          blocks.push({ type: "image", url: item.url, alt: item.alt });
        } else {
          spans.push(...item.spans);
        }
      }
      if (spans.some((span) => span.text.trim())) items.push(spans);
    }
    if (items.length) {
      blocks.push({ type: "list", ordered: tag === "OL", items });
    }
    return;
  }
  if (tag === "FIGURE") {
    const image = element.querySelector("img");
    if (image) addImageElement(image, blocks);
    return;
  }
  if (tag === "IMG") {
    addImageElement(element, blocks);
    return;
  }
  if (tag === "H1" || tag === "H2" || tag === "H3" || tag === "H4" || tag === "H5" || tag === "H6") {
    const level = tag === "H4" || tag === "H5" || tag === "H6" ? 3 : 2;
    appendInlineBlocks(inlineItemsFor(element), blocks, "heading", level);
    return;
  }
  if (tag === "BLOCKQUOTE") {
    appendInlineBlocks(inlineItemsFor(element), blocks, "quote");
    return;
  }
  if (tag === "P" || tag === "DIV") {
    if (tag === "DIV" && hasBlockChildren(element)) {
      for (const child of Array.from(element.childNodes)) walkBlockNode(child, blocks);
      return;
    }
    appendInlineBlocks(inlineItemsFor(element), blocks, "paragraph");
    return;
  }
  if (tag === "HR") return;
  if (hasBlockChildren(element)) {
    for (const child of Array.from(element.childNodes)) walkBlockNode(child, blocks);
    return;
  }
  appendInlineBlocks(inlineItemsFor(element), blocks, "paragraph");
}

function walkBlockNode(node: Node, blocks: NotificationContentBlock[]): void {
  if (node.nodeType === 3) {
    const text = (node.nodeValue ?? "").replace(/\u00a0/g, " ");
    if (!text.trim()) return;
    const spans = normalizeNotificationSpans([{ text, marks: [] }]);
    if (spans.length) blocks.push({ type: "paragraph", spans });
    return;
  }
  if (node.nodeType !== 1) return;
  parseBlockElement(node as Element, blocks);
}

export function editorRootToNotificationBlocks(root: HTMLElement): NotificationContentBlock[] {
  const blocks: NotificationContentBlock[] = [];
  for (const child of Array.from(root.childNodes)) {
    walkBlockNode(child, blocks);
  }
  return normalizeNotificationBlocks(blocks);
}
