import { apiRequest, toQuery } from "@/lib/api/client";
import type { PaginatedResponse } from "@/lib/api/types";
import { learnerGet, learnerPost } from "@/lib/learner/api";
import type {
  AdminNotification,
  Notification,
  NotificationComposePayload,
  NotificationCreatePayload,
  NotificationRecipient,
} from "./types";

export function listLearnerNotifications(
  page: number,
  pageSize: number,
  unreadOnly: boolean,
  signal?: AbortSignal,
) {
  return learnerGet<PaginatedResponse<Notification>>(
    "/notifications",
    { page, page_size: pageSize, unread_only: unreadOnly },
    { signal, exposeErrorDetail: true },
  );
}

export function getLearnerUnreadCount(signal?: AbortSignal) {
  return learnerGet<{ unread_count: number }>(
    "/notifications/unread-count",
    undefined,
    { signal, exposeErrorDetail: true },
  );
}

export function getLearnerNotification(notificationId: number, signal?: AbortSignal) {
  return learnerGet<Notification>(
    `/notifications/${notificationId}`,
    undefined,
    { signal, exposeErrorDetail: true },
  );
}

export function markLearnerNotificationRead(notificationId: number) {
  return learnerPost<Notification>(
    `/notifications/${notificationId}/read`,
    undefined,
    { exposeErrorDetail: true },
  );
}

export function markLearnerNotificationUnread(notificationId: number) {
  return learnerPost<Notification>(
    `/notifications/${notificationId}/unread`,
    undefined,
    { exposeErrorDetail: true },
  );
}

export function markAllLearnerNotificationsRead() {
  return learnerPost<{ updated_count: number }>(
    "/notifications/read-all",
    undefined,
    { exposeErrorDetail: true },
  );
}

export function listAdminNotifications(page: number, pageSize: number, signal?: AbortSignal) {
  const query = toQuery({ page, page_size: pageSize });
  return apiRequest<PaginatedResponse<AdminNotification>>(`/notifications${query}`, {
    scope: "admin",
    signal,
    exposeErrorDetail: true,
  });
}

export function getAdminNotification(notificationId: number, signal?: AbortSignal) {
  return apiRequest<AdminNotification>(`/notifications/${notificationId}`, {
    scope: "admin",
    signal,
    exposeErrorDetail: true,
  });
}

export function searchNotificationRecipients(
  keyword: string,
  page: number,
  pageSize: number,
  signal?: AbortSignal,
) {
  const query = toQuery({ keyword, page, page_size: pageSize });
  return apiRequest<PaginatedResponse<NotificationRecipient>>(`/notifications/recipients${query}`, {
    scope: "admin",
    signal,
    exposeErrorDetail: true,
  });
}

export function previewAdminNotification(payload: NotificationComposePayload) {
  return apiRequest<{ recipient_count: number; email_recipient_count: number }>("/notifications/preview", {
    method: "POST",
    scope: "admin",
    body: JSON.stringify(payload),
    exposeErrorDetail: true,
  });
}

export function sendAdminNotification(payload: NotificationCreatePayload) {
  return apiRequest<AdminNotification>("/notifications", {
    method: "POST",
    scope: "admin",
    body: JSON.stringify(payload),
    exposeErrorDetail: true,
  });
}

export function getNotificationEmailCapability() {
  return apiRequest<{ enabled: boolean; reason: string }>("/notifications/email-capability", {
    scope: "admin",
    exposeErrorDetail: true,
  });
}
