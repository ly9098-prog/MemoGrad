"use client";

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { getErrorMessage } from "@/lib/api/errors";
import { previewAdminNotification, sendAdminNotification } from "@/lib/notifications/api";
import {
  buildSendPayload,
  composeSignature,
  createSendAttempt,
  isAttemptCurrent,
  shouldRepreviewAfterSendError,
  type NotificationSendAttempt,
} from "@/lib/notifications/compose";
import { adminNotificationKeys } from "@/lib/notifications/hooks";
import type {
  AdminNotification,
  NotificationComposePayload,
} from "@/lib/notifications/types";
import { useNotificationComposeDraft } from "./notification-compose-draft";

export type ComposeToast = { message: string; tone: "success" | "danger" } | null;

type PreviewOptions = {
  payloadRef: MutableRefObject<NotificationComposePayload>;
  setAttempt: (attempt: NotificationSendAttempt) => void;
  setDialogOpen: (open: boolean) => void;
  setToast: (toast: ComposeToast) => void;
};

function useNotificationPreviewFlow(options: PreviewOptions) {
  const [isPreviewing, setIsPreviewing] = useState(false);
  const lock = useRef(false);
  const mutation = useMutation({ mutationFn: previewAdminNotification });

  function start(payload: NotificationComposePayload, validationError: string | null) {
    if (lock.current) return;
    if (validationError) {
      options.setToast({ tone: "danger", message: validationError });
      return;
    }
    lock.current = true;
    setIsPreviewing(true);
    mutation.mutate(payload, {
      onSuccess: (result) => {
        if (composeSignature(payload) !== composeSignature(options.payloadRef.current)) {
          options.setToast({ tone: "danger", message: "通知内容已变更，请重新预览确认" });
          return;
        }
        options.setAttempt(createSendAttempt(payload, result.recipient_count, undefined, result.email_recipient_count));
        options.setDialogOpen(true);
      },
      onError: (error) => options.setToast({ tone: "danger", message: getErrorMessage(error) }),
      onSettled: () => {
        lock.current = false;
        setIsPreviewing(false);
      },
    });
  }
  return { isPreviewing, start };
}

type SendOptions = {
  payloadRef: MutableRefObject<NotificationComposePayload>;
  attempt: NotificationSendAttempt | null;
  setAttempt: (attempt: NotificationSendAttempt | null) => void;
  setDialogOpen: (open: boolean) => void;
  setSendError: (message: string | null) => void;
  setToast: (toast: ComposeToast) => void;
  resetDraft: () => void;
  queryClient: QueryClient;
};

function handleSendSuccess(result: AdminNotification, options: SendOptions, unlock: () => void) {
  unlock();
  options.setDialogOpen(false);
  options.setAttempt(null);
  options.setSendError(null);
  options.resetDraft();
  options.setToast({ tone: "success", message: `站内通知已发送给 ${result.recipient_count} 位用户${result.send_email ? `，${result.email_recipient_count ?? 0} 封邮件已排队` : ""}` });
  void options.queryClient.invalidateQueries({ queryKey: adminNotificationKeys.all });
}

function handleSendError(error: unknown, options: SendOptions, unlock: () => void) {
  unlock();
  if (shouldRepreviewAfterSendError(error)) {
    options.setDialogOpen(false);
    options.setAttempt(null);
    options.setToast({ tone: "danger", message: `${getErrorMessage(error)}，请重新预览后发送` });
    return;
  }
  options.setSendError(`${getErrorMessage(error)}。可再次点击确认重试，不会重复发送。`);
}

function useNotificationSendFlow(options: SendOptions) {
  const [isSending, setIsSending] = useState(false);
  const lock = useRef(false);
  const mutation = useMutation({ mutationFn: sendAdminNotification });

  function start() {
    if (lock.current) return;
    const current = options.payloadRef.current;
    if (!isAttemptCurrent(options.attempt, current)) {
      options.setDialogOpen(false);
      options.setAttempt(null);
      options.setToast({ tone: "danger", message: "通知内容已变更，请重新预览确认" });
      return;
    }
    let payload;
    try {
      payload = buildSendPayload(options.attempt, current);
    } catch (error) {
      options.setToast({ tone: "danger", message: getErrorMessage(error) });
      return;
    }
    lock.current = true;
    setIsSending(true);
    options.setSendError(null);
    mutation.mutate(payload, {
      onSuccess: (result) => handleSendSuccess(result, options, () => {
        lock.current = false;
        setIsSending(false);
      }),
      onError: (error) => handleSendError(error, options, () => {
        lock.current = false;
        setIsSending(false);
      }),
    });
  }
  return { isSending, start };
}

export function useNotificationComposeFlow() {
  const queryClient = useQueryClient();
  const draft = useNotificationComposeDraft();
  const payloadRef = useRef(draft.payload);
  const [attempt, setAttempt] = useState<NotificationSendAttempt | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [toast, setToast] = useState<ComposeToast>(null);
  useEffect(() => {
    payloadRef.current = draft.payload;
  }, [draft.payload]);
  const preview = useNotificationPreviewFlow({ payloadRef, setAttempt, setDialogOpen, setToast });
  const send = useNotificationSendFlow({
    payloadRef, attempt, setAttempt, setDialogOpen, setSendError, setToast,
    resetDraft: draft.reset, queryClient,
  });
  function cancelConfirm() {
    if (send.isSending) return;
    setDialogOpen(false);
    setAttempt(null);
    setSendError(null);
  }
  return {
    draft, attempt, dialogOpen, sendError, toast, setToast,
    isPreviewing: preview.isPreviewing, isSending: send.isSending,
    startPreview: preview.start, startSend: send.start, cancelConfirm,
  };
}
