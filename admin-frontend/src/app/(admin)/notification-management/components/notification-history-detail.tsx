"use client";

import { Bell, CircleAlert, PenLine, Trash2, Undo2 } from "lucide-react";
import { getErrorMessage } from "@/lib/api/errors";
import { channelUsesEmail } from "@/lib/notifications/compose";
import { useAdminNotificationDetail } from "@/lib/notifications/hooks";
import { audienceLabel, deliveryChannelLabel } from "@/lib/notifications/text";
import { formatChinaDateTime } from "@/lib/time";
import { NotificationContent } from "@/components/learner/notifications/notification-content";
import { Button } from "@/components/ui/button";
import type { AdminNotification } from "@/lib/notifications/types";
import { NotificationEmailStatus } from "./notification-email-status";
import { NotificationStatusBadge } from "./notification-status-badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

function HistoryDetailLoading() {
  return (
    <div role="status" aria-label="正在加载通知详情" className="mt-5 animate-pulse space-y-4">
      <div className="h-5 w-3/5 rounded bg-secondary" />
      <div className="h-3 w-36 rounded bg-secondary/70" />
      <div className="space-y-2 pt-2">
        <div className="h-4 w-full rounded bg-secondary/70" />
        <div className="h-4 w-4/5 rounded bg-secondary/70" />
      </div>
    </div>
  );
}

function HistoryDetailMeta({ notification }: { notification: AdminNotification }) {
  const scheduled = notification.status === "scheduled";
  const entries: Array<{ label: string; value: React.ReactNode }> = [
    { label: "状态", value: <NotificationStatusBadge status={notification.status} /> },
    { label: "发送范围", value: audienceLabel(notification.audience) },
    { label: "发送方式", value: deliveryChannelLabel(notification.channel) },
    { label: "发送者", value: `管理员 #${notification.created_by}` },
    {
      label: scheduled ? "当前预计人数" : "发送时收件人数",
      value: `${notification.recipient_count.toLocaleString("zh-CN")} 人`,
    },
  ];
  if (notification.scheduled_at) {
    entries.push({
      label: scheduled ? "计划发送时间" : "原计划发送时间",
      value: formatChinaDateTime(notification.scheduled_at),
    });
  }
  if (!scheduled) {
    entries.push({
      label: "发送时间",
      value: <time dateTime={notification.sent_at}>{formatChinaDateTime(notification.sent_at)}</time>,
    });
  }
  if (notification.updated_at) {
    entries.push({ label: "最近更新", value: formatChinaDateTime(notification.updated_at) });
  }
  if (notification.revoked_at) {
    entries.push({ label: "撤回时间", value: formatChinaDateTime(notification.revoked_at) });
  }
  return (
    <dl className="mt-5 grid gap-3 rounded-xl border border-border/70 bg-secondary/25 p-4 text-xs sm:grid-cols-2">
      {entries.map(({ label, value }) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="mt-1 font-medium tabular-nums text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function NotificationRecipients({ notification }: { notification: AdminNotification }) {
  const recipients = notification.recipients ?? [];
  const emailOnlyScheduled =
    notification.channel === "email" && notification.status === "scheduled";
  const title = emailOnlyScheduled
    ? "目标用户"
    : notification.channel === "both"
      ? "站内收件人"
      : "定向收件人";
  const description = emailOnlyScheduled
    ? "发送时仅向其中已验证邮箱的用户发送邮件。"
    : notification.channel === "both"
      ? "以下为站内收件人；邮件实际投递见下方邮件状态。"
      : "以下为本次通知记录的收件人账号信息。";
  return (
    <section className="mt-5 border-t border-border/70 pt-4" aria-label="定向收件人">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
        </div>
        <span className="rounded-full bg-secondary px-2.5 py-1 text-[11px] font-medium tabular-nums text-muted-foreground">
          {emailOnlyScheduled
            ? `已选 ${recipients.length.toLocaleString("zh-CN")} 位目标用户`
            : `共 ${notification.recipient_count.toLocaleString("zh-CN")} 人${recipients.length !== notification.recipient_count ? ` · 可展示 ${recipients.length} 人` : ""}`}
        </span>
      </div>
      {recipients.length ? (
        <ul className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
          {recipients.map((recipient) => (
            <li
              key={recipient.id}
              className="flex items-start gap-3 rounded-xl border border-border/70 bg-card/70 px-3.5 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {recipient.nickname?.trim() || `用户 #${recipient.id}`}
                </p>
                <p className="mt-1 break-all font-mono text-[11px] leading-5 text-muted-foreground">
                  {recipient.identifier}
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
                #{recipient.id}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 rounded-xl border border-border/70 bg-secondary/25 px-3.5 py-3 text-xs leading-5 text-muted-foreground">
          暂无可展示的收件人明细。
        </p>
      )}
    </section>
  );
}

function HistoryDetailBody({ notification }: { notification: AdminNotification }) {
  return (
    <>
      <div className="mt-5 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-xl font-semibold leading-8 tracking-[-0.02em] text-foreground [overflow-wrap:anywhere]">
          {notification.title}
        </h2>
        <NotificationStatusBadge status={notification.status} />
      </div>
      <HistoryDetailMeta notification={notification} />
      {notification.audience === "selected" &&
      (notification.channel !== "email" || notification.status === "scheduled") ? (
        <NotificationRecipients notification={notification} />
      ) : null}
      <NotificationEmailStatus notification={notification} />
      <div className="mt-5">
        <NotificationContent
          body={notification.body}
          content={notification.content}
          className="[overflow-wrap:anywhere]"
        />
      </div>
      {notification.channel === "email" ? (
        <p className="mt-5 border-t border-border/70 pt-4 text-xs leading-5 text-muted-foreground">
          仅邮件发送：不会在 Web／小程序生成站内消息，发送后新注册用户不会补发邮件。
        </p>
      ) : notification.audience === "all" && notification.status !== "scheduled" ? (
        <p className="mt-5 border-t border-border/70 pt-4 text-xs leading-5 text-muted-foreground">
          发送后新注册的正常用户也可查看，不计入发送时的收件人数。
        </p>
      ) : null}
      {notification.status === "scheduled" ? (
        <p className="mt-5 border-t border-border/70 pt-4 text-xs leading-5 text-muted-foreground">
          到达计划时间后由后台自动发送，实际人数以发送时的正常账号为准；发送前可编辑或删除。
        </p>
      ) : null}
      {notification.status === "revoked" ? (
        <p className="mt-5 border-t border-border/70 pt-4 text-xs leading-5 text-muted-foreground">
          {notification.channel === "email"
            ? "已撤回：尚未发送的邮件将取消，已发出的邮件无法收回。"
            : notification.channel === "both"
              ? "已撤回：用户端不再显示，尚未发送的邮件副本已取消；已发出的邮件无法收回。"
              : "已撤回：用户端不再显示。"}
        </p>
      ) : null}
    </>
  );
}

export function NotificationHistoryDetail({
  notificationId,
  onClose,
  canSend,
  onEdit,
  onDelete,
  onRevoke,
}: {
  notificationId: number | null;
  onClose: () => void;
  canSend: boolean;
  onEdit: (notification: AdminNotification) => void;
  onDelete: (notification: AdminNotification) => void;
  onRevoke: (notification: AdminNotification) => void;
}) {
  const query = useAdminNotificationDetail(notificationId, notificationId !== null);
  const data = query.data;
  return (
    <Dialog
      open={notificationId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent showCloseButton className="admin-content-theme max-w-2xl p-6">
        <DialogTitle className="flex items-center gap-2 font-sans text-xl font-semibold tracking-[-0.02em]">
          <Bell className="h-5 w-5 text-primary" aria-hidden="true" />
          通知详情
        </DialogTitle>
        <DialogDescription className="sr-only">
          查看通知正文、发送范围、收件人、人数与时间信息。
        </DialogDescription>
        {query.isLoading ? (
          <HistoryDetailLoading />
        ) : query.isError || !data ? (
          <div
            role="alert"
            className="mt-5 flex flex-col items-center gap-3 rounded-xl border border-destructive/20 bg-destructive-light px-4 py-8 text-center text-xs text-destructive"
          >
            <CircleAlert className="h-5 w-5" aria-hidden="true" />
            <span>{query.isError ? getErrorMessage(query.error) : "通知不存在"}</span>
            {query.isError ? (
              <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
                重试
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            <HistoryDetailBody notification={data} />
            {canSend || channelUsesEmail(data.channel) ? (
              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
                {canSend && data.status === "scheduled" ? (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => onEdit(data)}>
                      <PenLine className="size-3.5" aria-hidden="true" />编辑
                    </Button>
                    <Button size="sm" variant="dangerOutline" onClick={() => onDelete(data)}>
                      <Trash2 className="size-3.5" aria-hidden="true" />删除
                    </Button>
                  </>
                ) : null}
                {canSend && data.status === "sent" ? (
                  <Button size="sm" variant="dangerOutline" onClick={() => onRevoke(data)}>
                    <Undo2 className="size-3.5" aria-hidden="true" />撤回
                  </Button>
                ) : null}
                {channelUsesEmail(data.channel) ? (
                  <Button
                    className="ml-auto"
                    size="sm"
                    variant="secondary"
                    disabled={query.isFetching}
                    onClick={() => void query.refetch()}
                  >
                    刷新邮件状态
                  </Button>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
