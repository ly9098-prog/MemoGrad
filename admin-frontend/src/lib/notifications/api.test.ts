import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  setApiAccessToken,
  setApiAuthMode,
  setApiAccessTokenProvider,
  setOnAccessTokenChanged,
  setOnAuthExpired,
} from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import {
  getLearnerNotification,
  getLearnerUnreadCount,
  listLearnerNotifications,
  markAllLearnerNotificationsRead,
  markLearnerNotificationRead,
  markLearnerNotificationUnread,
} from "./api";
import {
  deleteAdminNotification,
  getAdminNotification,
  listAdminNotifications,
  previewAdminNotification,
  revokeAdminNotification,
  searchNotificationRecipients,
  sendAdminNotification,
  updateAdminNotification,
  uploadNotificationImage,
} from "./api";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  setOnAccessTokenChanged(null);
  setApiAccessTokenProvider(null);
  setOnAuthExpired(null);
  setApiAccessToken("token");
  setApiAuthMode("user");
  vi.restoreAllMocks();
});

describe("learner notification API contract", () => {
  it("marks unread through the learner-only endpoint", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ id: 7, is_read: false, read_at: null }));
    const result = await markLearnerNotificationUnread(7);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/notifications/7/unread");
    expect(fetchMock.mock.calls[0][1]?.method).toBe("POST");
    expect(result.is_read).toBe(false);
  });
  it("uses the public /api/v1 base with unread pagination and learner token", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
      items: [], total: 0, page: 2, page_size: 10, total_pages: 0,
    }));
    await listLearnerNotifications(2, 10, true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/notifications?page=2&page_size=10&unread_only=true");
    expect(init?.method).toBeUndefined();
    expect((init?.headers as Headers).get("Authorization")).toBe("Bearer token");
  });

  it("uses the exact unread-count, detail, read, and read-all endpoints", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ unread_count: 3 }))
      .mockResolvedValueOnce(jsonResponse({ id: 7, is_read: false }))
      .mockResolvedValueOnce(jsonResponse({ id: 7, is_read: true }))
      .mockResolvedValueOnce(jsonResponse({ updated_count: 2 }));
    await getLearnerUnreadCount();
    await getLearnerNotification(7);
    await markLearnerNotificationRead(7);
    await markAllLearnerNotificationsRead();
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
      ["/api/v1/notifications/unread-count", "GET"],
      ["/api/v1/notifications/7", "GET"],
      ["/api/v1/notifications/7/read", "POST"],
      ["/api/v1/notifications/read-all", "POST"],
    ]);
  });
});

describe("admin notification API contract", () => {
  beforeEach(() => {
    setApiAccessToken("admin-token");
    setApiAuthMode("admin");
  });

  it("uses the isolated /api/admin/v1 base for history, details, and recipient search", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ items: [], total: 0, page: 3, page_size: 20, total_pages: 0 }))
      .mockResolvedValueOnce(jsonResponse({ id: 9, title: "公告" }))
      .mockResolvedValueOnce(jsonResponse({ items: [], total: 0, page: 2, page_size: 8, total_pages: 0 }));
    await listAdminNotifications(3, 20);
    await getAdminNotification(9);
    await searchNotificationRecipients("alice", 2, 8);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/admin/v1/notifications?page=3&page_size=20",
      "/api/admin/v1/notifications/9",
      "/api/admin/v1/notifications/recipients?keyword=alice&page=2&page_size=8",
    ]);
    expect((fetchMock.mock.calls[0][1]?.headers as Headers).get("Authorization")).toBe("Bearer admin-token");
  });

  it("previews trimmed payload and sends an idempotent request_id on the admin base", async () => {
    const payload = { title: "标题", body: "正文", audience: "selected" as const, recipient_ids: [2, 4] };
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ recipient_count: 2 }))
      .mockResolvedValueOnce(jsonResponse({ id: 1, ...payload, sent_at: "2026-12-23T02:00:00Z", recipient_count: 2, created_by: 1 }));
    await previewAdminNotification(payload);
    const requestId = "11111111-1111-4111-8111-111111111111";
    await sendAdminNotification({ ...payload, request_id: requestId });
    const previewInit = fetchMock.mock.calls[0][1];
    const sendInit = fetchMock.mock.calls[1][1];
    expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/v1/notifications/preview");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/admin/v1/notifications");
    expect(previewInit?.method).toBe("POST");
    expect(sendInit?.method).toBe("POST");
    expect(JSON.parse(String(previewInit?.body))).toEqual(payload);
    expect(JSON.parse(String(sendInit?.body))).toEqual({ ...payload, request_id: requestId });
  });

  it("reuses the same request_id payload when retrying after a transient failure", async () => {
    const payload = {
      title: "标题",
      body: "正文",
      audience: "all" as const,
      recipient_ids: [],
      request_id: "22222222-2222-4222-8222-222222222222",
    };
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ detail: "服务暂时不可用" }, 500))
      .mockResolvedValueOnce(jsonResponse({ id: 12, ...payload, sent_at: "2026-12-23T02:00:00Z", recipient_count: 5, created_by: 1 }));
    await expect(sendAdminNotification(payload)).rejects.toBeInstanceOf(ApiError);
    await sendAdminNotification(payload);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).request_id).toBe(payload.request_id);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).request_id).toBe(payload.request_id);
    expect(fetchMock.mock.calls[0][1]?.body).toBe(fetchMock.mock.calls[1][1]?.body);
  });

  it("updates, deletes and revokes notifications on the admin base", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ id: 5, status: "scheduled" }))
      .mockResolvedValueOnce(jsonResponse({ id: 5, deleted: true }))
      .mockResolvedValueOnce(jsonResponse({ id: 6, status: "revoked" }));
    const payload = {
      title: "标题",
      body: "正文",
      audience: "all" as const,
      recipient_ids: [],
      scheduled_at: "2026-12-25T01:00:00.000Z",
    };
    await updateAdminNotification(5, payload);
    await deleteAdminNotification(5);
    await revokeAdminNotification(6);
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ["/api/admin/v1/notifications/5", "PUT"],
      ["/api/admin/v1/notifications/5", "DELETE"],
      ["/api/admin/v1/notifications/6/revoke", "POST"],
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual(payload);
  });

  it("uploads rich-text images as multipart form data", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ url: "https://api.example.test/static/notification-images/a.webp" }),
    );
    const file = new File(["image"], "notice.png", { type: "image/png" });
    const result = await uploadNotificationImage(file);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/v1/notifications/images");
    expect(fetchMock.mock.calls[0][1]?.method).toBe("POST");
    expect(fetchMock.mock.calls[0][1]?.body).toBeInstanceOf(FormData);
    expect((fetchMock.mock.calls[0][1]?.body as FormData).get("file")).toBe(file);
    expect(result.url).toContain("/static/notification-images/");
  });
});
