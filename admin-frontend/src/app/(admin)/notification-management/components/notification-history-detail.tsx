"use client";

import { Bell, CircleAlert } from "lucide-react";
import { getErrorMessage } from "@/lib/api/errors";
import { useAdminNotificationDetail } from "@/lib/notifications/hooks";
import { audienceLabel } from "@/lib/notifications/text";
import { formatChinaDateTime } from "@/lib/time";
import { NotificationText } from "@/components/learner/notifications/notification-text";
import { Button } from "@/components/ui/button";
import type { AdminNotification } from "@/lib/notifications/types";
import { NotificationEmailStatus } from "./notification-email-status";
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

function HistoryDetailMeta({
  audience,
  sentAt,
  recipientCount,
  createdBy,
}: {
  audience: "all" | "selected";
  sentAt: string;
  recipientCount: number;
  createdBy: number;
}) {
  return (
    <dl className="mt-5 grid gap-3 rounded-xl border border-border/70 bg-secondary/25 p-4 text-xs sm:grid-cols-2">
      <div>
        <dt className="text-muted-foreground">发送时间</dt>
        <dd className="mt-1 font-medium tabular-nums text-foreground">{formatChinaDateTime(sentAt)}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">发送者</dt>
        <dd className="mt-1 font-medium text-foreground">管理员 #{createdBy}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">发送范围</dt>
        <dd className="mt-1 font-medium text-foreground">{audienceLabel(audience)}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">发送时收件人数</dt>
        <dd className="mt-1 font-medium tabular-nums text-foreground">{recipientCount.toLocaleString("zh-CN")} 人</dd>
      </div>
    </dl>
  );
}

function HistoryDetailBody({
  notification,
}: {
  notification: AdminNotification;
}) {
  return (
    <>
      <h2 className="mt-5 text-xl font-semibold leading-8 tracking-[-0.02em] text-foreground [overflow-wrap:anywhere]">
        {notification.title}
      </h2>
      <HistoryDetailMeta
        audience={notification.audience}
        sentAt={notification.sent_at}
        recipientCount={notification.recipient_count}
        createdBy={notification.created_by}
      />
      <NotificationEmailStatus notification={notification} />
      <div className="mt-5">
        <NotificationText text={notification.body} className="[overflow-wrap:anywhere]" />
      </div>
      {notification.audience === "all" && (
        <p className="mt-5 border-t border-border/70 pt-4 text-xs leading-5 text-muted-foreground">
          发送后新注册的正常用户也可查看，不计入发送时的收件人数。
        </p>
      )}
    </>
  );
}

export function NotificationHistoryDetail({
  notificationId,
  onClose,
}: {
  notificationId: number | null;
  onClose: () => void;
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
          查看已发送通知的正文、范围、人数与发送时间，发送后不可修改或删除。
        </DialogDescription>
        {query.isLoading ? (
          <HistoryDetailLoading />
        ) : query.isError || !data ? (
          <div role="alert" className="mt-5 flex flex-col items-center gap-3 rounded-xl border border-destructive/20 bg-destructive-light px-4 py-8 text-center text-xs text-destructive">
            <CircleAlert className="h-5 w-5" aria-hidden="true" />
            <span>{query.isError ? getErrorMessage(query.error) : "通知不存在"}</span>
            {query.isError ? (
              <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>重试</Button>
            ) : null}
          </div>
        ) : (
          <>
            <HistoryDetailBody notification={data} />
            {data.send_email ? <Button className="mt-4" size="sm" variant="secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>刷新邮件状态</Button> : null}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
