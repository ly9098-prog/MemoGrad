"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Bell, CheckCheck, CircleAlert, Clock3 } from "lucide-react";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuthStore } from "@/lib/auth/auth-store";
import {
  useLearnerNotificationDetail,
  useMarkLearnerNotificationRead,
  useMarkLearnerNotificationUnread,
} from "@/lib/notifications/hooks";
import { audienceLabel } from "@/lib/notifications/text";
import { formatChinaDateTime } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { LearnerEmpty, LearnerPageHeader, LearnerSurface } from "../ui/learner-ui";
import type { NotificationContentBlock } from "@/lib/notifications/types";
import { NotificationContent } from "./notification-content";

function parseNotificationId(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

function NotificationDetailLoading() {
  return (
    <div role="status" aria-label="正在加载消息详情" className="animate-pulse space-y-4 px-5 py-6 sm:px-6">
      <div className="h-6 w-1/2 rounded bg-secondary" />
      <div className="h-3 w-32 rounded bg-secondary/70" />
      <div className="space-y-2.5 pt-4">
        <div className="h-4 w-full rounded bg-secondary/70" />
        <div className="h-4 w-11/12 rounded bg-secondary/70" />
        <div className="h-4 w-3/5 rounded bg-secondary/70" />
      </div>
    </div>
  );
}

function NotificationDetailError({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <LearnerEmpty
      icon={<Bell className="h-4 w-4" aria-hidden="true" />}
      title="消息加载失败"
      description={message}
      action={onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          重试
        </Button>
      ) : (
        <Link href="/notifications" className="text-xs font-medium text-primary hover:underline">
          返回消息列表
        </Link>
      )}
    />
  );
}

function MarkReadNotice({
  pending,
  error,
  onRetry,
}: {
  pending: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  if (pending) {
    return (
      <p role="status" className="flex items-center gap-2 border-b border-border/60 px-5 py-3 text-xs text-muted-foreground sm:px-6">
        <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
        正在同步已读状态...
      </p>
    );
  }
  if (!error) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/30 bg-warning-light px-5 py-3 text-xs text-warning-foreground sm:px-6">
      <span className="flex items-center gap-2">
        <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        消息已加载，但标记已读失败：{error}
      </span>
      <Button size="sm" variant="secondary" onClick={onRetry}>
        重试
      </Button>
    </div>
  );
}

function NotificationDetailContent({
  detail,
}: {
  detail: {
    title: string;
    body: string;
    content?: NotificationContentBlock[] | null;
    audience: "all" | "selected";
    sent_at: string;
    is_read: boolean;
    read_at: string | null;
  };
}) {
  return (
    <article className="px-5 py-6 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
        <span className="rounded-full bg-secondary px-2.5 py-1 font-medium text-secondary-foreground">
          {audienceLabel(detail.audience)}
        </span>
        <span className="tabular-nums">{formatChinaDateTime(detail.sent_at)}</span>
        {detail.is_read ? (
          <span className="inline-flex items-center gap-1 text-success">
            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
            已读
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-primary">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
            未读
          </span>
        )}
      </div>
      <h2 className="mt-4 break-words text-xl font-semibold leading-8 tracking-[-0.02em] text-foreground">
        {detail.title}
      </h2>
      <NotificationContent
        body={detail.body}
        content={detail.content}
        className="mt-4"
      />
      {detail.read_at ? (
        <p className="mt-6 border-t border-border/60 pt-4 text-xs tabular-nums text-muted-foreground">
          已读时间：{formatChinaDateTime(detail.read_at)}
        </p>
      ) : null}
    </article>
  );
}

function useNotificationReadSync(id: number | null) {
  const detailQuery = useLearnerNotificationDetail(id);
  const markRead = useMarkLearnerNotificationRead(id ?? 0);
  const markUnread = useMarkLearnerNotificationUnread(id ?? 0);
  const manualUnreadRef = useRef(false);
  const attemptedRef = useRef<string | null>(null);
  const [markError, setMarkError] = useState<string | null>(null);
  const detail = detailQuery.data;

  const syncRead = useCallback((force = false) => {
    if (!detail || detail.is_read || markRead.isPending || manualUnreadRef.current) return;
    const attemptKey = `${detail.id}:${detail.read_at ?? "unread"}`;
    if (!force && attemptedRef.current === attemptKey) return;
    attemptedRef.current = attemptKey;
    setMarkError(null);
    markRead.mutate(undefined, {
      onError: (error) => setMarkError(getErrorMessage(error)),
      onSuccess: () => {
        attemptedRef.current = null;
      },
    });
  }, [detail, markRead]);

  useEffect(() => {
    if (!detailQuery.isSuccess || detailQuery.isFetching) return;
    syncRead();
  }, [detailQuery.isFetching, detailQuery.isSuccess, syncRead]);

  return {
    detailQuery,
    detail,
    isMarking: markRead.isPending,
    markError,
    retryRead: () => syncRead(true),
    markUnread,
    setUnread: () => {
      manualUnreadRef.current = true;
      markUnread.mutate(undefined, { onError: () => { manualUnreadRef.current = false; } });
    },
  };
}

export function NotificationDetailWorkspace({ notificationId }: { notificationId: string }) {
  const id = parseNotificationId(notificationId);
  const accessMode = useAuthStore((state) => state.accessMode);
  const router = useRouter();
  const state = useNotificationReadSync(id);
  const { detailQuery, detail } = state;
  useEffect(() => {
    if (accessMode === "admin") router.replace("/notification-management");
  }, [accessMode, router]);
  if (accessMode !== "user") return null;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <Link
        href="/notifications"
        className="inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        返回消息列表
      </Link>
      <LearnerPageHeader eyebrow="消息中心" title="消息详情" />
      <LearnerSurface>
        {id === null ? (
          <NotificationDetailError message="消息编号无效" />
        ) : detailQuery.isLoading ? (
          <NotificationDetailLoading />
        ) : detailQuery.isError || !detail ? (
          <NotificationDetailError
            message={detailQuery.isError ? getErrorMessage(detailQuery.error) : "消息不存在或已被移除"}
            onRetry={detailQuery.isError ? () => void detailQuery.refetch() : undefined}
          />
        ) : (
          <>
            <MarkReadNotice
              pending={state.isMarking}
              error={state.markError}
              onRetry={state.retryRead}
            />
            <NotificationDetailContent detail={detail} />
            <div className="px-5 pb-5 sm:px-6">
              {detail.is_read ? <Button variant="ghost" disabled={state.isMarking || state.markUnread.isPending} onClick={state.setUnread}>
                {state.markUnread.isPending ? "正在标记…" : "标为未读"}
              </Button> : <span className="text-xs text-muted-foreground">未读</span>}
              {state.markUnread.isError ? <p role="alert" className="mt-2 text-sm text-destructive">{getErrorMessage(state.markUnread.error)}</p> : null}
            </div>
          </>
        )}
      </LearnerSurface>
    </div>
  );
}
