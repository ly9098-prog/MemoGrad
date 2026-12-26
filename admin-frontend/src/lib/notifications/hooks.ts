"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useAuthStore } from "@/lib/auth/auth-store";
import type { PaginatedResponse } from "@/lib/api/types";
import {
  deleteAdminNotification,
  getAdminNotification,
  getLearnerNotification,
  getLearnerUnreadCount,
  listAdminNotifications,
  listLearnerNotifications,
  markAllLearnerNotificationsRead,
  markLearnerNotificationRead,
  markLearnerNotificationUnread,
  revokeAdminNotification,
  searchNotificationRecipients,
} from "./api";
import type { Notification, NotificationFilter } from "./types";

export const learnerNotificationKeys = {
  listRoot: (userId: number) => ["learner-notifications", userId, "list"] as const,
  unreadCount: (userId: number) => ["learner-notifications", userId, "unread-count"] as const,
  list: (userId: number, filter: NotificationFilter, page: number) =>
    [...learnerNotificationKeys.listRoot(userId), filter, page] as const,
  detail: (userId: number, notificationId: number) =>
    ["learner-notifications", userId, "detail", notificationId] as const,
};

export const adminNotificationKeys = {
  all: ["admin-notifications"] as const,
  list: (page: number, pageSize: number) => ["admin-notifications", "list", page, pageSize] as const,
  detail: (notificationId: number) => ["admin-notifications", "detail", notificationId] as const,
  recipients: (keyword: string, page: number, pageSize: number) =>
    ["admin-notifications", "recipients", keyword, page, pageSize] as const,
};

const freshOnEnterOptions = {
  staleTime: 0,
  refetchOnMount: "always" as const,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  refetchInterval: false as const,
};

export function useLearnerUnreadCount(enabled = true) {
  const userId = useAuthStore((state) => state.learnerUser?.id);
  const accessMode = useAuthStore((state) => state.accessMode);
  const canRequest = enabled && accessMode === "user" && userId !== undefined;
  return useQuery({
    queryKey: learnerNotificationKeys.unreadCount(userId ?? 0),
    queryFn: ({ signal }) => getLearnerUnreadCount(signal),
    enabled: canRequest,
    ...freshOnEnterOptions,
  });
}

export function useLearnerNotificationList(
  filter: NotificationFilter,
  page: number,
  pageSize: number,
  enabled = true,
) {
  const userId = useAuthStore((state) => state.learnerUser?.id);
  const accessMode = useAuthStore((state) => state.accessMode);
  return useQuery({
    queryKey: learnerNotificationKeys.list(userId ?? 0, filter, page),
    queryFn: ({ signal }) => listLearnerNotifications(page, pageSize, filter === "unread", signal),
    enabled: enabled && accessMode === "user" && userId !== undefined,
    placeholderData: keepPreviousData,
    ...freshOnEnterOptions,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useLearnerNotificationDetail(notificationId: number | null) {
  const userId = useAuthStore((state) => state.learnerUser?.id);
  const accessMode = useAuthStore((state) => state.accessMode);
  return useQuery({
    queryKey: learnerNotificationKeys.detail(userId ?? 0, notificationId ?? 0),
    queryFn: ({ signal }) => getLearnerNotification(notificationId ?? 0, signal),
    enabled: accessMode === "user" && userId !== undefined && notificationId !== null,
    gcTime: 0,
    ...freshOnEnterOptions,
  });
}

export function useMarkLearnerNotificationRead(notificationId: number, { keepInList = false } = {}) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.learnerUser?.id);
  return useMutation({
    mutationFn: () => markLearnerNotificationRead(notificationId),
    onSuccess: (notification) => {
      if (userId === undefined) return;
      queryClient.setQueryData(
        learnerNotificationKeys.detail(userId, notificationId),
        notification,
      );
      if (keepInList) {
        queryClient.setQueriesData<PaginatedResponse<Notification>>(
          { queryKey: learnerNotificationKeys.listRoot(userId) },
          (previous) => previous ? {
            ...previous,
            items: previous.items.map((item) => item.id === notification.id ? notification : item),
          } : previous,
        );
      }
      void queryClient.invalidateQueries({
        queryKey: learnerNotificationKeys.listRoot(userId),
        refetchType: keepInList ? "none" : "active",
      });
      void queryClient.invalidateQueries({ queryKey: learnerNotificationKeys.unreadCount(userId) });
    },
  });
}

export function useMarkLearnerNotificationUnread(notificationId: number) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.learnerUser?.id);
  return useMutation({
    mutationFn: () => markLearnerNotificationUnread(notificationId),
    onSuccess: (notification) => {
      const current = useAuthStore.getState();
      if (userId === undefined || current.accessMode !== "user" || current.learnerUser?.id !== userId) return;
      queryClient.setQueryData(learnerNotificationKeys.detail(userId, notificationId), notification);
      for (const [key, previous] of queryClient.getQueriesData<PaginatedResponse<Notification>>({ queryKey: learnerNotificationKeys.listRoot(userId) })) {
        if (!previous) continue;
        const present = previous.items.some((item) => item.id === notification.id);
        const addToUnread = key[3] === "unread" && !present;
        const total = previous.total + (addToUnread ? 1 : 0);
        const items = addToUnread && key[4] === 1
          ? [notification, ...previous.items].sort((left, right) => right.sent_at.localeCompare(left.sent_at) || right.id - left.id).slice(0, previous.page_size)
          : previous.items.map((item) => item.id === notification.id ? notification : item);
        queryClient.setQueryData(key, {
          ...previous,
          items, total, total_pages: Math.ceil(total / previous.page_size),
        });
      }
      void queryClient.invalidateQueries({ queryKey: learnerNotificationKeys.listRoot(userId), refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: learnerNotificationKeys.unreadCount(userId) });
    },
  });
}

export function useMarkAllLearnerNotificationsRead() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.learnerUser?.id);
  return useMutation({
    mutationFn: markAllLearnerNotificationsRead,
    onSuccess: () => {
      if (userId === undefined) return;
      void queryClient.invalidateQueries({ queryKey: learnerNotificationKeys.listRoot(userId) });
      void queryClient.invalidateQueries({ queryKey: learnerNotificationKeys.unreadCount(userId) });
    },
  });
}

export function useAdminNotificationList(page: number, pageSize: number, enabled: boolean) {
  return useQuery({
    queryKey: adminNotificationKeys.list(page, pageSize),
    queryFn: ({ signal }) => listAdminNotifications(page, pageSize, signal),
    enabled,
    placeholderData: keepPreviousData,
    ...freshOnEnterOptions,
  });
}

export function useAdminNotificationDetail(notificationId: number | null, enabled: boolean) {
  return useQuery({
    queryKey: adminNotificationKeys.detail(notificationId ?? 0),
    queryFn: ({ signal }) => getAdminNotification(notificationId ?? 0, signal),
    enabled: enabled && notificationId !== null,
    ...freshOnEnterOptions,
  });
}

export function useNotificationRecipients(
  keyword: string,
  page: number,
  pageSize: number,
  enabled: boolean,
) {
  return useQuery({
    queryKey: adminNotificationKeys.recipients(keyword, page, pageSize),
    queryFn: ({ signal }) => searchNotificationRecipients(keyword, page, pageSize, signal),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
}

export function useDeleteAdminNotification() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteAdminNotification,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminNotificationKeys.all });
    },
  });
}

export function useRevokeAdminNotification() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: revokeAdminNotification,
    onSuccess: (notification) => {
      queryClient.setQueryData(adminNotificationKeys.detail(notification.id), notification);
      void queryClient.invalidateQueries({ queryKey: adminNotificationKeys.all });
    },
  });
}
