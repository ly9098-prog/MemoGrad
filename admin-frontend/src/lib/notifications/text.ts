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

export function audienceLabel(audience: "all" | "selected"): string {
  return audience === "all" ? "全体用户" : "定向用户";
}
