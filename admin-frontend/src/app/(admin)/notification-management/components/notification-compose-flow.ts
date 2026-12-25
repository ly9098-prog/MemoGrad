"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { getErrorMessage } from "@/lib/api/errors";
import {
  previewAdminNotification,
  sendAdminNotification,
  uploadNotificationImage,
  updateAdminNotification,
} from "@/lib/notifications/api";
import {
  composeSignature,
  createNotificationImageUploadGuard,
  createSendAttempt,
  isAttemptCurrent,
  shouldRepreviewAfterSendError,
  type NotificationImageUploadResult,
  type NotificationSendAttempt,
} from "@/lib/notifications/compose";
import { adminNotificationKeys, useAdminNotificationDetail } from "@/lib/notifications/hooks";
import type {
  AdminNotification,
  NotificationComposePayload,
} from "@/lib/notifications/types";
import { formatChinaDateTime } from "@/lib/time";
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
        options.setAttempt(
          createSendAttempt(payload, result.recipient_count, undefined, result.email_recipient_count),
        );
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

type SubmitVariables = {
  payload: NotificationComposePayload;
  requestId: string;
  editingId: number | null;
};

type SendOptions = {
  payloadRef: MutableRefObject<NotificationComposePayload>;
  attempt: NotificationSendAttempt | null;
  editingId: number | null;
  setAttempt: (attempt: NotificationSendAttempt | null) => void;
  setDialogOpen: (open: boolean) => void;
  setSendError: (message: string | null) => void;
  setToast: (toast: ComposeToast) => void;
  resetDraft: () => void;
  onCompleted: () => void;
  queryClient: QueryClient;
};

function handleSubmitSuccess(
  result: AdminNotification,
  variables: SubmitVariables,
  options: SendOptions,
  unlock: () => void,
) {
  unlock();
  options.setDialogOpen(false);
  options.setAttempt(null);
  options.setSendError(null);
  options.resetDraft();
  if (variables.editingId !== null) {
    options.setToast({ tone: "success", message: "定时通知已保存修改" });
    void options.queryClient.invalidateQueries({ queryKey: adminNotificationKeys.all });
    options.onCompleted();
    return;
  }
  const scheduledAt = result.scheduled_at ?? result.sent_at;
  if (result.status === "scheduled") {
    options.setToast({
      tone: "success",
      message: `定时通知已安排，将在 ${formatChinaDateTime(scheduledAt)} 发送`,
    });
    void options.queryClient.invalidateQueries({ queryKey: adminNotificationKeys.all });
    options.onCompleted();
    return;
  }
  options.setToast({
    tone: "success",
    message: result.channel === "email"
      ? `邮件通知已提交，${result.email_recipient_count ?? 0} 封邮件已排队`
      : result.channel === "both"
        ? `站内通知已发送给 ${result.recipient_count} 位用户，${result.email_recipient_count ?? 0} 封邮件已排队`
        : `站内通知已发送给 ${result.recipient_count} 位用户`,
  });
  void options.queryClient.invalidateQueries({ queryKey: adminNotificationKeys.all });
}

function handleSubmitError(error: unknown, options: SendOptions, unlock: () => void) {
  unlock();
  if (shouldRepreviewAfterSendError(error)) {
    options.setDialogOpen(false);
    options.setAttempt(null);
    options.setToast({ tone: "danger", message: `${getErrorMessage(error)}，请重新预览后提交` });
    return;
  }
  options.setSendError(`${getErrorMessage(error)}。可再次点击确认重试，不会重复发送。`);
}

function useNotificationSubmitFlow(options: SendOptions) {
  const [isSending, setIsSending] = useState(false);
  const lock = useRef(false);
  const mutation = useMutation({
    mutationFn: (variables: SubmitVariables) => {
      if (variables.editingId !== null) {
        if (!variables.payload.scheduled_at) {
          throw new Error("编辑定时通知时必须选择计划发送时间");
        }
        return updateAdminNotification(variables.editingId, {
          ...variables.payload,
          scheduled_at: variables.payload.scheduled_at,
        });
      }
      return sendAdminNotification({
        ...variables.payload,
        request_id: variables.requestId,
      });
    },
  });

  function start() {
    if (lock.current) return;
    const current = options.payloadRef.current;
    if (!isAttemptCurrent(options.attempt, current)) {
      options.setDialogOpen(false);
      options.setAttempt(null);
      options.setToast({ tone: "danger", message: "通知内容已变更，请重新预览确认" });
      return;
    }
    const payload = current;
    lock.current = true;
    setIsSending(true);
    options.setSendError(null);
    const variables: SubmitVariables = {
      payload,
      requestId: options.attempt.requestId,
      editingId: options.editingId,
    };
    mutation.mutate(variables, {
      onSuccess: (result) =>
        handleSubmitSuccess(result, variables, options, () => {
          lock.current = false;
          setIsSending(false);
        }),
      onError: (error) =>
        handleSubmitError(error, options, () => {
          lock.current = false;
          setIsSending(false);
        }),
    });
  }
  return { isSending, start };
}

export function useNotificationComposeFlow({
  editingId = null,
  onCompleted,
}: {
  editingId?: number | null;
  onCompleted?: () => void;
} = {}) {
  const queryClient = useQueryClient();
  const draft = useNotificationComposeDraft();
  const { reset: resetDraftFields, loadFrom } = draft;
  const [uploadGuard] = useState(createNotificationImageUploadGuard);
  const editingQuery = useAdminNotificationDetail(editingId, editingId !== null);
  const loadedEditIdRef = useRef<number | null>(null);
  const payloadRef = useRef(draft.payload);
  const [attempt, setAttempt] = useState<NotificationSendAttempt | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [toast, setToast] = useState<ComposeToast>(null);
  const onCompletedRef = useRef(onCompleted);
  const completedCallback = () => onCompletedRef.current?.();

  const invalidateUpload = useCallback(() => {
    uploadGuard.invalidate();
    setIsUploadingImage(false);
  }, [uploadGuard]);

  const resetDraft = useCallback(() => {
    invalidateUpload();
    resetDraftFields();
  }, [invalidateUpload, resetDraftFields]);

  const uploadImage = useCallback(async (file: File): Promise<NotificationImageUploadResult | null> => {
    const upload = uploadGuard.begin();
    setIsUploadingImage(true);
    try {
      const { url } = await uploadNotificationImage(file);
      return { url, isCurrent: upload.isCurrent };
    } catch (error) {
      if (upload.isCurrent()) throw error;
      return null;
    } finally {
      if (upload.isCurrent()) setIsUploadingImage(false);
    }
  }, [uploadGuard]);

  useEffect(() => {
    onCompletedRef.current = onCompleted;
  }, [onCompleted]);

  useEffect(() => {
    payloadRef.current = draft.payload;
  }, [draft.payload]);

  useEffect(() => {
    if (editingId === null) {
      loadedEditIdRef.current = null;
      return;
    }
    const data = editingQuery.data;
    if (!data || data.id !== editingId || loadedEditIdRef.current === editingId) return;
    loadedEditIdRef.current = editingId;
    resetDraft();
    loadFrom(data);
    setAttempt(null);
    setDialogOpen(false);
    setSendError(null);
  }, [editingId, editingQuery.data, loadFrom, resetDraft]);

  const preview = useNotificationPreviewFlow({ payloadRef, setAttempt, setDialogOpen, setToast });
  const submit = useNotificationSubmitFlow({
    payloadRef,
    attempt,
    editingId,
    setAttempt,
    setDialogOpen,
    setSendError,
    setToast,
    resetDraft,
    onCompleted: completedCallback,
    queryClient,
  });

  function cancelConfirm() {
    if (submit.isSending) return;
    setDialogOpen(false);
    setAttempt(null);
    setSendError(null);
  }

  return {
    draft,
    attempt,
    dialogOpen,
    sendError,
    toast,
    setToast,
    editingId,
    editLoading: editingId !== null && editingQuery.isLoading,
    editError: editingId !== null && editingQuery.isError
      ? getErrorMessage(editingQuery.error)
      : null,
    isPreviewing: preview.isPreviewing,
    isSending: submit.isSending,
    isUploadingImage,
    uploadImage,
    startPreview: preview.start,
    startSend: submit.start,
    cancelConfirm,
    resetDraft,
  };
}
