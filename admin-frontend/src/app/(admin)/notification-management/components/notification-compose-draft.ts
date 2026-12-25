"use client";

import { useCallback, useMemo, useState } from "react";
import {
  buildComposePayload,
  limitCodePoints,
  NOTIFICATION_TITLE_MAX,
} from "@/lib/notifications/compose";
import {
  normalizeNotificationBlocks,
  notificationBlocksFromPlainText,
  notificationBlocksToPlainText,
} from "@/lib/notifications/content";
import {
  chinaInputToUtcIso,
  defaultChinaScheduleInput,
  utcIsoToChinaInput,
} from "@/lib/time";
import type {
  AdminNotification,
  NotificationAudience,
  NotificationChannel,
  NotificationComposePayload,
  NotificationContentBlock,
  NotificationRecipient,
} from "@/lib/notifications/types";

export type NotificationScheduleMode = "now" | "scheduled";

export type NotificationComposeDraft = {
  title: string;
  body: string;
  content: NotificationContentBlock[];
  audience: NotificationAudience;
  channel: NotificationChannel;
  setChannel: (value: NotificationChannel) => void;
  scheduleMode: NotificationScheduleMode;
  scheduledAtInput: string;
  scheduledAtIso: string | null;
  scheduleError: string | null;
  selectedById: Record<number, NotificationRecipient>;
  payload: NotificationComposePayload;
  setTitle: (value: string) => void;
  setContent: (value: NotificationContentBlock[]) => void;
  setAudience: (value: NotificationAudience) => void;
  setRecipients: (selection: Record<number, NotificationRecipient>) => void;
  setScheduleMode: (value: NotificationScheduleMode) => void;
  setScheduledAtInput: (value: string) => void;
  loadFrom: (notification: AdminNotification) => void;
  reset: () => void;
};

export function useNotificationComposeDraft(): NotificationComposeDraft {
  const [title, setTitleValue] = useState("");
  const [content, setContentValue] = useState<NotificationContentBlock[]>([]);
  const [audience, setAudienceValue] = useState<NotificationAudience>("all");
  const [channel, setChannelValue] = useState<NotificationChannel>("station");
  const [scheduleMode, setScheduleModeValue] = useState<NotificationScheduleMode>("now");
  const [scheduledAtInput, setScheduledAtInputValue] = useState("");
  const [selectedById, setSelectedById] = useState<Record<number, NotificationRecipient>>({});
  const body = useMemo(() => notificationBlocksToPlainText(content), [content]);
  const scheduledAtIso = useMemo(
    () => (scheduleMode === "scheduled" ? chinaInputToUtcIso(scheduledAtInput) : null),
    [scheduleMode, scheduledAtInput],
  );
  const scheduleError = useMemo(() => {
    if (scheduleMode !== "scheduled") return null;
    if (!scheduledAtInput.trim()) return "请选择定时发送时间";
    if (!scheduledAtIso) return "定时发送时间格式无效";
    return null;
  }, [scheduleMode, scheduledAtInput, scheduledAtIso]);
  const payload = useMemo(
    () => buildComposePayload(
      title,
      body,
      audience,
      Object.keys(selectedById).map(Number),
      channel,
      content,
      scheduledAtIso,
    ),
    [audience, body, channel, content, selectedById, title, scheduledAtIso],
  );
  const setTitle = useCallback((value: string) => {
    setTitleValue(limitCodePoints(value, NOTIFICATION_TITLE_MAX));
  }, []);
  const setContent = useCallback((value: NotificationContentBlock[]) => {
    setContentValue(normalizeNotificationBlocks(value));
  }, []);
  const setAudience = useCallback((value: NotificationAudience) => setAudienceValue(value), []);
  const setChannel = useCallback((value: NotificationChannel) => setChannelValue(value), []);
  const setScheduleMode = useCallback((value: NotificationScheduleMode) => {
    setScheduleModeValue(value);
    if (value === "scheduled") {
      setScheduledAtInputValue((current) => current || defaultChinaScheduleInput());
    }
  }, []);
  const setScheduledAtInput = useCallback((value: string) => {
    setScheduledAtInputValue(value);
  }, []);
  const loadFrom = useCallback((notification: AdminNotification) => {
    setTitleValue(limitCodePoints(notification.title, NOTIFICATION_TITLE_MAX));
    setContentValue(
      notification.content?.length
        ? normalizeNotificationBlocks(notification.content)
        : notificationBlocksFromPlainText(notification.body),
    );
    setAudienceValue(notification.audience);
    setSelectedById(
      Object.fromEntries(
        (notification.recipients ?? []).map((recipient) => [recipient.id, recipient]),
      ),
    );
    setChannelValue(notification.channel ?? "station");
    setScheduleModeValue("scheduled");
    setScheduledAtInputValue(
      utcIsoToChinaInput(notification.scheduled_at ?? notification.sent_at),
    );
  }, []);
  const reset = useCallback(() => {
    setTitleValue("");
    setContentValue([]);
    setAudienceValue("all");
    setSelectedById({});
    setChannelValue("station");
    setScheduleModeValue("now");
    setScheduledAtInputValue("");
  }, []);
  return {
    title, body, content, audience, selectedById, payload, setTitle, setContent,
    setAudience, setRecipients: setSelectedById, reset,
    channel, setChannel,
    scheduleMode, scheduledAtInput, scheduledAtIso, scheduleError,
    setScheduleMode, setScheduledAtInput, loadFrom,
  };
}
