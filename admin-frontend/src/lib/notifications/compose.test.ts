import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import {
  buildComposePayload,
  buildSendPayload,
  codePointLength,
  composeSignature,
  createNotificationImageUploadGuard,
  createNotificationRequestId,
  createSendAttempt,
  isAttemptCurrent,
  isScheduleModeLocked,
  limitCodePoints,
  resolveNotificationCapabilities,
  resolveNotificationView,
  shouldRepreviewAfterSendError,
  validateComposePayload,
} from "./compose";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe("notification compose payload", () => {
  it("carries the delivery channel and invalidates preview when changed", () => {
    const station = buildComposePayload("标题", "正文", "all", []);
    const email = buildComposePayload("标题", "正文", "all", [], "email");
    const both = buildComposePayload("标题", "正文", "all", [], "both");
    expect(station.channel).toBe("station");
    expect(email.channel).toBe("email");
    expect(both.channel).toBe("both");
    const attempt = createSendAttempt(email, 5, undefined, 2);
    expect(attempt.emailRecipientCount).toBe(2);
    expect(isAttemptCurrent(attempt, station)).toBe(false);
    expect(buildSendPayload(attempt, email).channel).toBe("email");
  });
  it("counts and limits by Unicode code points to match backend length checks", () => {
    const value = "😀".repeat(81);
    expect(codePointLength(value)).toBe(81);
    expect(codePointLength(limitCodePoints(value, 80))).toBe(80);
  });

  it("trims content and normalizes selected recipient IDs", () => {
    const payload = buildComposePayload("  标题  ", "  正文  ", "selected", [5, 2, 5, 0, -1, 3.5]);
    expect(payload).toEqual({
      title: "标题",
      body: "正文",
      audience: "selected",
      recipient_ids: [2, 5],
      channel: "station",
    });
  });

  it("removes recipient IDs for broadcast payloads", () => {
    expect(buildComposePayload("标题", "正文", "all", [1, 2]).recipient_ids).toEqual([]);
  });

  it.each<[{ title: string; body: string; audience: "all" | "selected"; recipient_ids: number[] }, string]>([
    [{ title: "", body: "正文", audience: "all", recipient_ids: [] }, "请输入通知标题"],
    [{ title: "标题", body: "   ", audience: "all", recipient_ids: [] }, "请输入通知正文"],
    [{ title: "标".repeat(81), body: "正文", audience: "all", recipient_ids: [] }, "标题不能超过 80 个字符"],
    [{ title: "标题", body: "文".repeat(5001), audience: "all", recipient_ids: [] }, "正文不能超过 5000 个字符"],
    [{ title: "标题", body: "正文", audience: "selected", recipient_ids: [] }, "定向通知至少选择一位收件人"],
  ])("validates payload constraints", (payload, expected) => {
    expect(validateComposePayload(payload)).toBe(expected);
  });

  it("accepts boundary lengths and valid targeted payloads", () => {
    expect(validateComposePayload({
      title: "😀".repeat(80),
      body: "文".repeat(5000),
      audience: "selected",
      recipient_ids: [9],
    })).toBeNull();
  });

  it("includes rich content and scheduled time in payloads and signatures", () => {
    const content = [
      { type: "paragraph" as const, spans: [{ text: "第一段", marks: ["bold" as const] }] },
    ];
    const scheduledAt = "2026-12-25T01:00:00.000Z";
    const payload = buildComposePayload("标题", "第一段", "all", [], "station", content, scheduledAt);
    expect(payload.content).toEqual(content);
    expect(payload.scheduled_at).toBe(scheduledAt);
    const attempt = createSendAttempt(payload, 5);
    const later = buildComposePayload(
      "标题", "第一段", "all", [], "station", content, "2026-12-25T02:00:00.000Z",
    );
    expect(isAttemptCurrent(attempt, later)).toBe(false);
    expect(isAttemptCurrent(attempt, payload)).toBe(true);
  });

  it("locks immediate scheduling while editing a scheduled notification", () => {
    expect(isScheduleModeLocked("now", true)).toBe(true);
    expect(isScheduleModeLocked("scheduled", true)).toBe(false);
    expect(isScheduleModeLocked("now", false)).toBe(false);
    expect(isScheduleModeLocked("scheduled", false)).toBe(false);
  });

  it("invalidates an in-flight image upload when the draft changes", () => {
    const guard = createNotificationImageUploadGuard();
    const first = guard.begin();
    const result = {
      url: "https://api.example.test/static/notification-images/a.webp",
      isCurrent: first.isCurrent,
    };
    expect(result.isCurrent()).toBe(true);
    guard.invalidate();
    expect(result.isCurrent()).toBe(false);
    const next = guard.begin();
    expect(next.isCurrent()).toBe(true);
    expect(result.isCurrent()).toBe(false);
  });

  it("validates scheduled time and rich content limits", () => {
    const now = Date.parse("2026-12-24T00:00:00.000Z");
    expect(validateComposePayload({
      title: "标题",
      body: "正文",
      audience: "all",
      recipient_ids: [],
      scheduled_at: "2026-12-25T01:00:00.000Z",
    }, now)).toBeNull();
    expect(validateComposePayload({
      title: "标题",
      body: "正文",
      audience: "all",
      recipient_ids: [],
      scheduled_at: "2026-12-23T01:00:00.000Z",
    }, now)).toBe("定时发送时间必须晚于当前时间");
    expect(validateComposePayload({
      title: "标题",
      body: "正文",
      audience: "all",
      recipient_ids: [],
      content: Array.from({ length: 41 }, () => ({
        type: "paragraph" as const,
        spans: [{ text: "段落" }],
      })),
    })).toContain("最多包含");
    expect(validateComposePayload({
      title: "标题",
      body: "[图片]",
      audience: "all",
      recipient_ids: [],
      content: [{ type: "image", url: "javascript:alert(1)" }],
    })).toBe("图片地址无效，请重新上传");
  });
});

describe("notification preview and send attempt state", () => {
  const payload = buildComposePayload("标题", "正文", "selected", [4, 2]);

  it("generates RFC 4122 UUID request IDs", () => {
    expect(createNotificationRequestId()).toMatch(UUID_PATTERN);
  });

  it("falls back to getRandomValues UUIDv4 when randomUUID is unavailable", () => {
    const getRandomValues = vi.spyOn(globalThis.crypto, "getRandomValues");
    vi.spyOn(globalThis.crypto, "randomUUID").mockImplementation(() => {
      throw new Error("randomUUID requires a secure context");
    });
    const requestId = createNotificationRequestId();
    expect(requestId).toMatch(UUID_PATTERN);
    expect(getRandomValues).toHaveBeenCalledOnce();
  });

  it("falls back to Math.random UUIDv4 when crypto randomness throws", () => {
    vi.spyOn(globalThis.crypto, "randomUUID").mockImplementation(() => {
      throw new Error("randomUUID requires a secure context");
    });
    vi.spyOn(globalThis.crypto, "getRandomValues").mockImplementation(() => {
      throw new Error("crypto unavailable");
    });
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    expect(createNotificationRequestId()).toBe("80808080-8080-4080-8080-808080808080");
  });

  it("keeps the same request_id when retrying the same previewed payload", () => {
    const requestId = "11111111-1111-4111-8111-111111111111";
    const attempt = createSendAttempt(payload, 2, requestId);
    expect(isAttemptCurrent(attempt, payload)).toBe(true);
    const first = buildSendPayload(attempt, payload);
    const retry = buildSendPayload(attempt, buildComposePayload("标题", "正文", "selected", [2, 4, 2]));
    expect(first).toEqual({ ...payload, request_id: requestId });
    expect(retry).toEqual(first);
  });

  it("invalidates confirmation when title, body, audience, or recipients change", () => {
    const attempt = createSendAttempt(payload, 2, "11111111-1111-4111-8111-111111111111");
    const editedPayloads = [
      buildComposePayload("新标题", "正文", "selected", [4, 2]),
      buildComposePayload("标题", "正文已改", "selected", [2, 4]),
      buildComposePayload("标题", "正文", "all", [2, 4]),
      buildComposePayload("标题", "正文", "selected", [2]),
    ];
    editedPayloads.forEach((edited) => {
      expect(composeSignature(edited)).not.toBe(attempt.signature);
      expect(isAttemptCurrent(attempt, edited)).toBe(false);
      expect(() => buildSendPayload(attempt, edited)).toThrow("请重新预览");
    });
  });

  it("requires a new preview for 409/422 but allows same-ID retry for transient failures", () => {
    expect(shouldRepreviewAfterSendError(new ApiError(409, "冲突", {}))).toBe(true);
    expect(shouldRepreviewAfterSendError(new ApiError(422, "收件人失效", {}))).toBe(true);
    expect(shouldRepreviewAfterSendError(new ApiError(500, "服务错误", {}))).toBe(false);
    expect(shouldRepreviewAfterSendError(new ApiError(0, "超时", {}))).toBe(false);
    expect(shouldRepreviewAfterSendError(new Error("network"))).toBe(false);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("notification permission boundaries", () => {
  it("keeps read and send capabilities independent", () => {
    expect(resolveNotificationCapabilities(["notification:read"])).toEqual({ canRead: true, canSend: false });
    expect(resolveNotificationCapabilities(["notification:send"])).toEqual({ canRead: false, canSend: true });
    expect(resolveNotificationCapabilities(["app-user:read"])).toEqual({ canRead: false, canSend: false });
    expect(resolveNotificationCapabilities(["*"])).toEqual({ canRead: true, canSend: true });
  });

  it("shows only the permitted management panels", () => {
    expect(resolveNotificationView(["notification:read"], "compose")).toMatchObject({
      showTabs: false, activeTab: "history", showCompose: false, showHistory: true,
    });
    expect(resolveNotificationView(["notification:send"], "history")).toMatchObject({
      showTabs: false, activeTab: "compose", showCompose: true, showHistory: false,
    });
    expect(resolveNotificationView(["notification:read", "notification:send"], "history")).toMatchObject({
      showTabs: true, activeTab: "history", showCompose: false, showHistory: true,
    });
    expect(resolveNotificationView(["notification:read", "notification:send"], "compose")).toMatchObject({
      showTabs: true, activeTab: "compose", showCompose: true, showHistory: false,
    });
    expect(resolveNotificationView([], "compose")).toMatchObject({
      showTabs: false, showCompose: false, showHistory: false,
    });
  });
});
