"use client";

import { useCallback, useMemo, useState } from "react";
import {
  buildComposePayload,
  limitCodePoints,
  NOTIFICATION_BODY_MAX,
  NOTIFICATION_TITLE_MAX,
} from "@/lib/notifications/compose";
import type {
  NotificationAudience,
  NotificationComposePayload,
  NotificationRecipient,
} from "@/lib/notifications/types";

export type NotificationComposeDraft = {
  title: string;
  body: string;
  audience: NotificationAudience;
  sendEmail: boolean;
  setSendEmail: (value: boolean) => void;
  selectedById: Record<number, NotificationRecipient>;
  payload: NotificationComposePayload;
  setTitle: (value: string) => void;
  setBody: (value: string) => void;
  setAudience: (value: NotificationAudience) => void;
  setRecipients: (selection: Record<number, NotificationRecipient>) => void;
  reset: () => void;
};

export function useNotificationComposeDraft(): NotificationComposeDraft {
  const [title, setTitleValue] = useState("");
  const [body, setBodyValue] = useState("");
  const [audience, setAudienceValue] = useState<NotificationAudience>("all");
  const [sendEmail, setSendEmail] = useState(false);
  const [selectedById, setSelectedById] = useState<Record<number, NotificationRecipient>>({});
  const payload = useMemo(
    () => buildComposePayload(title, body, audience, Object.keys(selectedById).map(Number), sendEmail),
    [audience, body, selectedById, title, sendEmail],
  );
  const setTitle = useCallback((value: string) => {
    setTitleValue(limitCodePoints(value, NOTIFICATION_TITLE_MAX));
  }, []);
  const setBody = useCallback((value: string) => {
    setBodyValue(limitCodePoints(value, NOTIFICATION_BODY_MAX));
  }, []);
  const setAudience = useCallback((value: NotificationAudience) => setAudienceValue(value), []);
  const reset = useCallback(() => {
    setTitleValue("");
    setBodyValue("");
    setAudienceValue("all");
    setSelectedById({});
    setSendEmail(false);
  }, []);
  return {
    title, body, audience, selectedById, payload, setTitle, setBody,
    setAudience, setRecipients: setSelectedById, reset,
    sendEmail, setSendEmail,
  };
}
