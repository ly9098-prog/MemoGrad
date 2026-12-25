"use client";

import { useRef, useState } from "react";
import {
  ChevronRight,
  History,
  PenLine,
  Radio,
  RefreshCw,
  Send,
  Trash2,
  Undo2,
  UsersRound,
} from "lucide-react";
import { getErrorMessage } from "@/lib/api/errors";
import {
  useAdminNotificationList,
  useDeleteAdminNotification,
  useRevokeAdminNotification,
} from "@/lib/notifications/hooks";
import type { AdminNotification } from "@/lib/notifications/types";
import { audienceLabel, deliveryChannelLabel } from "@/lib/notifications/text";
import { formatChinaDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MessageToast } from "@/components/ui/message-toast";
import { NotificationPagination } from "./notification-pagination";
import { NotificationHistoryDetail } from "./notification-history-detail";
import { NotificationStatusBadge } from "./notification-status-badge";
import styles from "./notification-management.module.css";

const PAGE_SIZE = 10;
const columns =
  "grid grid-cols-1 gap-x-4 gap-y-2 px-4 sm:px-6 min-[1040px]:grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_4.5rem_10rem_10.5rem] min-[1040px]:items-center";

type PendingAction = {
  kind: "delete" | "revoke";
  notification: AdminNotification;
};

function notificationTimeLabel(notification: AdminNotification): string {
  if (notification.status === "scheduled") {
    return `计划 ${formatChinaDateTime(notification.scheduled_at ?? notification.sent_at)}`;
  }
  return formatChinaDateTime(notification.sent_at);
}

function HistoryLoading() {
  return (
    <div role="status" aria-label="正在加载发送历史" className="divide-y divide-border/60">
      {[0, 1, 2].map((item) => (
        <div key={item} className="space-y-2.5 px-6 py-5 motion-safe:animate-pulse">
          <div className="h-4 w-1/3 rounded bg-secondary" />
          <div className="h-3 w-3/4 rounded bg-secondary/70" />
        </div>
      ))}
    </div>
  );
}

function HistoryEmpty() {
  return (
    <div className="flex h-full min-h-80 flex-col items-center justify-center gap-3 px-5 text-center text-sm text-muted-foreground">
      <span className="grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
        <Send className="size-6" aria-hidden="true" />
      </span>
      <p className="font-medium text-foreground">暂无发送记录</p>
    </div>
  );
}

function RowAction({
  label,
  ariaLabel,
  icon: Icon,
  danger = false,
  disabled,
  onClick,
}: {
  label: string;
  ariaLabel: string;
  icon: typeof PenLine;
  danger?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50",
        danger
          ? "border-destructive/40 text-destructive hover:border-destructive hover:bg-destructive-light"
          : "border-border text-foreground hover:border-primary/40 hover:bg-accent",
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {label}
    </button>
  );
}

function HistoryRow({
  notification,
  canSend,
  busy,
  onOpen,
  onEdit,
  onDelete,
  onRevoke,
}: {
  notification: AdminNotification;
  canSend: boolean;
  busy: boolean;
  onOpen: (notificationId: number) => void;
  onEdit: (notification: AdminNotification) => void;
  onDelete: (notification: AdminNotification) => void;
  onRevoke: (notification: AdminNotification) => void;
}) {
  const broadcast = notification.audience === "all";
  const Icon = broadcast ? Radio : UsersRound;
  return (
    <li>
      <div className={cn(columns, "py-4 text-xs text-muted-foreground transition-colors hover:bg-secondary/35")}>
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => onOpen(notification.id)}
            aria-label={"查看通知详情：" + notification.title}
            aria-haspopup="dialog"
            className="group block w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span className="flex max-w-full items-center gap-1.5">
              <span className="min-w-0 truncate text-[15px] leading-6 font-semibold text-foreground group-hover:text-primary">
                {notification.title}
              </span>
              <ChevronRight
                className="size-4 shrink-0 transition-transform group-hover:text-primary motion-safe:group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
            <span className="mt-1 block truncate text-[13px] leading-5">{notification.body}</span>
          </button>
          <p className="mt-1.5 text-[12px] leading-5 text-muted-foreground/90">
            管理员 #{notification.created_by} · {deliveryChannelLabel(notification.channel)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 max-[1040px]:mt-1 min-[1040px]:contents">
          <span className="min-[1040px]:col-start-2">
            <NotificationStatusBadge status={notification.status} />
          </span>
          <span
            className={cn(
              "inline-flex w-fit items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium whitespace-nowrap",
              broadcast ? "bg-accent/70 text-primary" : "bg-success-light text-success",
            )}
          >
            <Icon className="size-3.5" aria-hidden="true" />
            {audienceLabel(notification.audience)}
          </span>
          <span className="font-medium tabular-nums text-foreground">
            {notification.recipient_count.toLocaleString("zh-CN")} 人
          </span>
          <span className="whitespace-nowrap tabular-nums">
            {notificationTimeLabel(notification)}
          </span>
          <span className="flex flex-wrap items-center gap-1.5">
            {canSend && notification.status === "scheduled" ? (
              <>
                <RowAction
                  label="编辑"
                  ariaLabel={`编辑定时通知：${notification.title}`}
                  icon={PenLine}
                  disabled={busy}
                  onClick={() => onEdit(notification)}
                />
                <RowAction
                  label="删除"
                  ariaLabel={`删除定时通知：${notification.title}`}
                  icon={Trash2}
                  danger
                  disabled={busy}
                  onClick={() => onDelete(notification)}
                />
              </>
            ) : null}
            {canSend && notification.status === "sent" ? (
              <RowAction
                label="撤回"
                ariaLabel={`撤回通知：${notification.title}`}
                icon={Undo2}
                danger
                disabled={busy}
                onClick={() => onRevoke(notification)}
              />
            ) : null}
          </span>
        </div>
      </div>
    </li>
  );
}

function HistoryList({
  items,
  canSend,
  busy,
  onOpen,
  onEdit,
  onDelete,
  onRevoke,
}: {
  items: AdminNotification[];
  canSend: boolean;
  busy: boolean;
  onOpen: (notificationId: number) => void;
  onEdit: (notification: AdminNotification) => void;
  onDelete: (notification: AdminNotification) => void;
  onRevoke: (notification: AdminNotification) => void;
}) {
  return (
    <>
      <div
        className={cn(
          columns,
          "border-y border-border/60 bg-secondary/50 py-3 text-xs font-medium text-muted-foreground max-[1040px]:hidden",
        )}
      >
        <span>通知内容</span>
        <span>状态</span>
        <span>发送范围</span>
        <span>收件人数</span>
        <span>时间</span>
        <span>{canSend ? "操作" : ""}</span>
      </div>
      <ul className="divide-y divide-border/60">
        {items.map((item) => (
          <HistoryRow
            key={item.id}
            notification={item}
            canSend={canSend}
            busy={busy}
            onOpen={onOpen}
            onEdit={onEdit}
            onDelete={onDelete}
            onRevoke={onRevoke}
          />
        ))}
      </ul>
    </>
  );
}

export function NotificationHistory({
  canSend,
  onEdit,
}: {
  canSend: boolean;
  onEdit: (notification: AdminNotification) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone?: "success" | "danger" } | null>(null);
  const query = useAdminNotificationList(page, PAGE_SIZE, true);
  const deleteMutation = useDeleteAdminNotification();
  const revokeMutation = useRevokeAdminNotification();
  const data = query.data;
  const mutating = deleteMutation.isPending || revokeMutation.isPending;

  function openAction(kind: PendingAction["kind"], notification: AdminNotification) {
    setActionError(null);
    setPendingAction({ kind, notification });
  }

  function confirmAction() {
    if (!pendingAction || mutating) return;
    const { kind, notification } = pendingAction;
    setActionError(null);
    const mutation = kind === "delete" ? deleteMutation : revokeMutation;
    mutation.mutate(notification.id, {
      onSuccess: () => {
        setPendingAction(null);
        setSelectedId((current) => (current === notification.id ? null : current));
        setToast({
          tone: "success",
          message: kind === "delete"
            ? "定时通知已删除"
            : notification.channel === "email"
              ? "邮件通知已撤回，待发邮件已取消"
              : notification.channel === "both"
                ? "通知已撤回，用户端不再显示，待发邮件已取消"
                : "通知已撤回，用户端不再显示",
        });
      },
      onError: (error) => setActionError(getErrorMessage(error)),
    });
  }

  return (
    <section aria-label="发送历史" aria-busy={query.isFetching} className={styles.historyPanel}>
      <div className="flex items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <h2
          ref={heading}
          tabIndex={-1}
          className="flex scroll-mt-16 items-center gap-2 font-semibold outline-none"
        >
          <History className="size-[18px] text-primary" aria-hidden="true" />
          发送历史
        </h2>
        <Button
          variant="secondary"
          size="sm"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw
            className={cn("size-3.5", query.isFetching && "motion-safe:animate-spin")}
            aria-hidden="true"
          />
          {query.isError ? "重试" : "刷新"}
        </Button>
      </div>
      {query.isError && (
        <p
          role="alert"
          className="mx-5 mb-5 rounded-xl bg-destructive-light px-4 py-3 text-sm text-destructive"
        >
          发送历史加载失败：{getErrorMessage(query.error)}
        </p>
      )}
      <div className="flex-1">
        {query.isLoading || query.isPlaceholderData ? (
          <HistoryLoading />
        ) : data && (
          data.items.length ? (
            <HistoryList
              items={data.items}
              canSend={canSend}
              busy={mutating}
              onOpen={setSelectedId}
              onEdit={onEdit}
              onDelete={(notification) => openAction("delete", notification)}
              onRevoke={(notification) => openAction("revoke", notification)}
            />
          ) : (
            <HistoryEmpty />
          )
        )}
      </div>
      {data && (
        <div className="mt-auto">
          <NotificationPagination
            page={page}
            totalPages={data.total_pages}
            total={data.total}
            disabled={query.isFetching}
            label="发送历史"
            onPageChange={(nextPage) => {
              setPage(nextPage);
              heading.current?.focus();
            }}
          />
        </div>
      )}
      <NotificationHistoryDetail
        notificationId={selectedId}
        onClose={() => setSelectedId(null)}
        canSend={canSend}
        onEdit={(notification) => {
          setSelectedId(null);
          onEdit(notification);
        }}
        onDelete={(notification) => {
          setSelectedId(null);
          openAction("delete", notification);
        }}
        onRevoke={(notification) => {
          setSelectedId(null);
          openAction("revoke", notification);
        }}
      />
      <ConfirmDialog
        open={pendingAction !== null}
        title={pendingAction?.kind === "delete" ? "删除定时通知" : "撤回已发送通知"}
        description={
          pendingAction?.kind === "delete"
            ? "删除后该通知不会发送，且无法恢复。"
            : pendingAction?.notification.channel === "email"
              ? "撤回后尚未发送的邮件将取消；已发出的邮件无法收回。"
              : pendingAction?.notification.channel === "both"
                ? "撤回后用户端立即不可见，尚未发送的邮件副本将取消；已发出的邮件无法收回。"
                : "撤回后用户端立即不可见，用户将无法再查看该通知。"
        }
        confirmText={pendingAction?.kind === "delete" ? "确认删除" : "确认撤回"}
        cancelText="取消"
        danger
        loading={mutating}
        onCancel={() => {
          if (!mutating) setPendingAction(null);
        }}
        onConfirm={confirmAction}
      >
        {pendingAction ? (
          <div className="rounded-xl bg-secondary/60 p-4">
            <p className="break-words font-semibold leading-6">{pendingAction.notification.title}</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {pendingAction.kind === "delete"
                ? `计划发送时间：${formatChinaDateTime(pendingAction.notification.scheduled_at ?? pendingAction.notification.sent_at)}`
                : `已发送给 ${pendingAction.notification.recipient_count} 人 · ${formatChinaDateTime(pendingAction.notification.sent_at)}`}
            </p>
          </div>
        ) : null}
        {actionError ? (
          <p role="alert" className="mt-3 rounded-lg bg-destructive-light px-3 py-2 text-xs leading-5 text-destructive">
            {actionError}
          </p>
        ) : null}
      </ConfirmDialog>
      <MessageToast
        message={toast?.message ?? null}
        tone={toast?.tone}
        onClose={() => setToast(null)}
      />
    </section>
  );
}
