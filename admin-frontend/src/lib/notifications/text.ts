import type { NotificationChannel } from "./types";

export type NotificationTextSegment =
  | { type: "text"; value: string }
  | { type: "link"; value: string; href: string };

const HTTP_URL_PATTERN = /https?:\/\/[A-Za-z0-9\-._~:/?#\[\]@!$&()*+,;=%]+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?，。；：！？、）】》」』]+$/u;

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function tokenizeNotificationText(text: string): NotificationTextSegment[] {
  const segments: NotificationTextSegment[] = [];
  let cursor = 0;

  for (const match of text.matchAll(HTTP_URL_PATTERN)) {
    const start = match.index ?? 0;
    const raw = match[0].replace(TRAILING_PUNCTUATION, "");
    if (!raw || !isHttpUrl(raw)) continue;

    if (start > cursor) {
      segments.push({ type: "text", value: text.slice(cursor, start) });
    }
    segments.push({ type: "link", value: raw, href: raw });
    cursor = start + raw.length;
  }

  if (cursor < text.length) {
    segments.push({ type: "text", value: text.slice(cursor) });
  }
  return segments;
}

export function notificationPreviewText(body: string, maxLength = 140): string {
  const compact = body.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLength) return compact;
  const chars = Array.from(compact);
  if (chars.length <= maxLength) return compact;
  return `${chars.slice(0, maxLength).join("").trimEnd()}…`;
}

const CHANNEL_LABELS: Record<NotificationChannel, string> = {
  station: "仅站内通知",
  email: "仅邮件",
  both: "站内通知 + 邮件",
};

export function deliveryChannelLabel(channel: NotificationChannel): string {
  return CHANNEL_LABELS[channel] ?? CHANNEL_LABELS.station;
}

export function audienceLabel(audience: "all" | "selected"): string {
  return audience === "all" ? "全体用户" : "定向用户";
}
