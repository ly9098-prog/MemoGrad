/**
 * Admin product timezone helpers.
 *
 * Backend DateTime columns are stored as naive UTC.  New API responses carry
 * an explicit Z, while this parser also accepts historical naive ISO strings
 * and interprets them as UTC.  Product calendar dates are Asia/Shanghai.
 */

const CHINA_TIME_ZONE = "Asia/Shanghai";
const CHINA_OFFSET_MS = 8 * 60 * 60 * 1000;

function hasExplicitOffset(value: string): boolean {
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
}

export function normalizeServerUtc(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  const normalized = trimmed.replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, "$1T$2");
  // A date-only value is a product calendar date, not an instant.
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return normalized;
  return hasExplicitOffset(normalized) ? normalized : `${normalized}Z`;
}

export function parseServerUtc(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(normalizeServerUtc(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatChinaDateTime(
  value: string | null | undefined,
  options: Intl.DateTimeFormatOptions = {},
): string {
  const date = parseServerUtc(value);
  if (!date) return value || "—";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: CHINA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...options,
  }).format(date);
}

export function formatChinaDate(value: string | null | undefined): string {
  const date = parseServerUtc(value);
  if (!date) return value || "—";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: CHINA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function formatUtcTime(value: string | null | undefined): string {
  const date = parseServerUtc(value);
  if (!date) return value || "";
  return date.toISOString().replace("Z", " UTC");
}

function chinaDateParts(date: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CHINA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: get("year"), month: get("month"), day: get("day") };
}

function chinaParts(nowMs: number): { year: number; month: number; day: number } {
  return chinaDateParts(new Date(nowMs));
}

export function formatChinaListTime(
  value: string | null | undefined,
  nowMs = Date.now(),
): string {
  const date = parseServerUtc(value);
  if (!date) return value || "—";
  const target = chinaDateParts(date);
  const now = chinaDateParts(new Date(nowMs));
  if (target.year === now.year && target.month === now.month && target.day === now.day) {
    const timeParts = new Intl.DateTimeFormat("en-US", {
      timeZone: CHINA_TIME_ZONE,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const read = (type: Intl.DateTimeFormatPartTypes) =>
      timeParts.find((part) => part.type === type)?.value ?? "00";
    return `${read("hour")}:${read("minute")}`;
  }
  if (target.year === now.year) return `${target.month}月${target.day}日`;
  return `${target.year}年${target.month}月${target.day}日`;
}

export function chinaDateString(offsetDays = 0, nowMs = Date.now()): string {
  const { year, month, day } = chinaParts(nowMs);
  const shifted = new Date(Date.UTC(year, month - 1, day + offsetDays));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
}

export function formatChinaClock(nowMs = Date.now()): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: CHINA_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(nowMs));
}

/** Convert a China calendar date (YYYY-MM-DD) to the corresponding UTC instant. */
export function chinaDateToUtcIso(dateStr: string, dayOffset = 0): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return "";
  const [, y, m, d] = match;
  const utcMs = Date.UTC(Number(y), Number(m) - 1, Number(d) + dayOffset) - CHINA_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

/** Convert a China datetime-local input value to a UTC ISO instant. */
export function chinaInputToUtcIso(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return "";
  const [, year, month, day, hour, minute] = match;
  const utcMs =
    Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)) -
    CHINA_OFFSET_MS;
  const date = new Date(utcMs);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

/** Format a UTC instant as a China datetime-local input value. */
export function utcIsoToChinaInput(value: string | null | undefined): string {
  const date = parseServerUtc(value);
  if (!date) return "";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CHINA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}T${read("hour")}:${read("minute")}`;
}

/** A sensible default schedule: the next China hour boundary, 30–90 minutes ahead. */
export function defaultChinaScheduleInput(nowMs = Date.now()): string {
  const hour = 60 * 60 * 1000;
  const nextBoundary = Math.floor((nowMs + 90 * 60 * 1000) / hour) * hour;
  return utcIsoToChinaInput(new Date(nextBoundary).toISOString());
}
