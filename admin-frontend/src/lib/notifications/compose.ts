import { ApiError } from "@/lib/api/errors";
import { parseServerUtc } from "@/lib/time";
import {
  NOTIFICATION_CONTENT_MAX_BLOCKS,
  NOTIFICATION_IMAGES_MAX,
  countNotificationImages,
  isSafeNotificationImageUrl,
  normalizeNotificationBlocks,
} from "./content";
import type {
  NotificationChannel,
  NotificationContentBlock,
  NotificationAudience,
  NotificationComposePayload,
  NotificationCreatePayload,
} from "./types";

export const NOTIFICATION_TITLE_MAX = 80;
export const NOTIFICATION_BODY_MAX = 5000;

export type NotificationSendAttempt = {
  payload: NotificationComposePayload;
  signature: string;
  recipientCount: number;
  emailRecipientCount: number;
  requestId: string;
};

export type NotificationImageUploadResult = {
  url: string;
  isCurrent: () => boolean;
};

export type NotificationImageUploadGuard = {
  begin: () => { isCurrent: () => boolean };
  invalidate: () => void;
};

export function createNotificationImageUploadGuard(): NotificationImageUploadGuard {
  let activeUpload = 0;
  return {
    begin() {
      const uploadId = ++activeUpload;
      return { isCurrent: () => uploadId === activeUpload };
    },
    invalidate() {
      activeUpload += 1;
    },
  };
}

export function isScheduleModeLocked(
  mode: "now" | "scheduled",
  editing: boolean,
): boolean {
  return editing && mode === "now";
}

export type NotificationCapabilities = {
  canRead: boolean;
  canSend: boolean;
};

export function codePointLength(value: string): number {
  return Array.from(value).length;
}

export function limitCodePoints(value: string, max: number): string {
  const characters = Array.from(value);
  return characters.length > max ? characters.slice(0, max).join("") : value;
}

export function buildComposePayload(
  title: string,
  body: string,
  audience: NotificationAudience,
  recipientIds: Iterable<number>,
  channel: NotificationChannel = "station",
  content?: NotificationContentBlock[],
  scheduledAt?: string | null,
): NotificationComposePayload {
  const uniqueIds = audience === "selected"
    ? [...new Set(recipientIds)].filter((id) => Number.isInteger(id) && id > 0)
    : [];
  uniqueIds.sort((left, right) => left - right);
  const normalizedContent = content?.length ? normalizeNotificationBlocks(content) : [];
  return {
    title: title.trim(),
    body: body.trim(),
    ...(normalizedContent.length ? { content: normalizedContent } : {}),
    audience,
    recipient_ids: uniqueIds,
    channel,
    ...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
  };
}

export function channelUsesEmail(channel: NotificationChannel): boolean {
  return channel === "email" || channel === "both";
}

export function validateComposePayload(
  payload: NotificationComposePayload,
  nowMs = Date.now(),
): string | null {
  if (!payload.title.trim()) return "请输入通知标题";
  if (codePointLength(payload.title) > NOTIFICATION_TITLE_MAX) {
    return `标题不能超过 ${NOTIFICATION_TITLE_MAX} 个字符`;
  }
  if (payload.content?.length) {
    if (payload.content.length > NOTIFICATION_CONTENT_MAX_BLOCKS) {
      return `通知正文最多包含 ${NOTIFICATION_CONTENT_MAX_BLOCKS} 个段落或图片`;
    }
    if (countNotificationImages(payload.content) > NOTIFICATION_IMAGES_MAX) {
      return `通知正文最多包含 ${NOTIFICATION_IMAGES_MAX} 张图片`;
    }
    if (payload.content.some((block) => block.type === "image" && !isSafeNotificationImageUrl(block.url))) {
      return "图片地址无效，请重新上传";
    }
    if (!normalizeNotificationBlocks(payload.content).length) return "请输入通知正文";
  }
  if (!payload.body.trim()) return "请输入通知正文";
  if (codePointLength(payload.body) > NOTIFICATION_BODY_MAX) {
    return `正文不能超过 ${NOTIFICATION_BODY_MAX} 个字符`;
  }
  if (payload.audience === "selected" && payload.recipient_ids.length === 0) {
    return "定向通知至少选择一位收件人";
  }
  if (payload.scheduled_at) {
    const scheduled = parseServerUtc(payload.scheduled_at);
    if (!scheduled) return "定时发送时间格式无效";
    if (scheduled.getTime() <= nowMs) return "定时发送时间必须晚于当前时间";
  }
  return null;
}

export function composeSignature(payload: NotificationComposePayload): string {
  return JSON.stringify([
    payload.title,
    payload.body,
    payload.content?.length ? normalizeNotificationBlocks(payload.content) : null,
    payload.audience,
    payload.recipient_ids,
    payload.channel ?? "station",
    payload.scheduled_at ?? null,
  ]);
}

export function createNotificationRequestId(): string {
  const secureId = readRandomUuid();
  if (secureId) return secureId;
  const bytes = new Uint8Array(16);
  try {
    if (typeof globalThis.crypto?.getRandomValues === "function") {
      globalThis.crypto.getRandomValues(bytes);
    } else {
      fillRandomBytes(bytes);
    }
  } catch {
    fillRandomBytes(bytes);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function readRandomUuid(): string | null {
  try {
    return typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : null;
  } catch {
    return null;
  }
}

function fillRandomBytes(bytes: Uint8Array) {
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256);
  }
}

export function createSendAttempt(
  payload: NotificationComposePayload,
  recipientCount: number,
  requestId = createNotificationRequestId(),
  emailRecipientCount = 0,
): NotificationSendAttempt {
  return {
    payload,
    signature: composeSignature(payload),
    recipientCount,
    emailRecipientCount,
    requestId,
  };
}

export function isAttemptCurrent(
  attempt: NotificationSendAttempt | null,
  payload: NotificationComposePayload,
): attempt is NotificationSendAttempt {
  return attempt !== null && attempt.signature === composeSignature(payload);
}

export function buildSendPayload(
  attempt: NotificationSendAttempt,
  payload: NotificationComposePayload,
): NotificationCreatePayload {
  if (!isAttemptCurrent(attempt, payload)) {
    throw new Error("通知内容已变更，请重新预览确认");
  }
  return { ...payload, request_id: attempt.requestId };
}

export function shouldRepreviewAfterSendError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 409 || error.status === 422;
}

export function resolveNotificationCapabilities(permissions: string[]): NotificationCapabilities {
  return {
    canRead: permissions.includes("*") || permissions.includes("notification:read"),
    canSend: permissions.includes("*") || permissions.includes("notification:send"),
  };
}

export function resolveNotificationView(
  permissions: string[],
  preferredTab: "compose" | "history",
) {
  const { canRead, canSend } = resolveNotificationCapabilities(permissions);
  const activeTab: "compose" | "history" =
    canSend && (!canRead || preferredTab === "compose") ? "compose" : "history";
  return {
    canRead,
    canSend,
    showTabs: canRead && canSend,
    activeTab,
    showCompose: canSend && activeTab === "compose",
    showHistory: canRead && activeTab === "history",
  };
}
