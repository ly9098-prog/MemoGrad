"use client";

import { useState } from "react";
import { CheckCheck, Mail } from "lucide-react";
import { useMarkLearnerNotificationUnread } from "@/lib/notifications/hooks";
import type { Notification } from "@/lib/notifications/types";
import { getErrorMessage } from "@/lib/api/errors";
import { formatChinaDateTime } from "@/lib/time";
import { NotificationText } from "./notification-text";
import { useVisibleNotificationRead } from "./use-visible-notification-read";
import styles from "./notifications.module.css";

export function NotificationArticle({
  notification,
  active,
  onReadStart,
}: {
  notification: Notification;
  active: boolean;
  onReadStart?: (id: number) => void;
}) {
  const [manualUnread, setManualUnread] = useState(false);
  const unreadMutation = useMarkLearnerNotificationUnread(notification.id);
  const { contentRef, mutation } = useVisibleNotificationRead(notification.id, notification.is_read, active && !manualUnread && !unreadMutation.isPending, onReadStart);
  const isRead = notification.is_read;
  const titleId = "notification-title-" + notification.id;
  return (
    <article className={styles.article} aria-labelledby={titleId} data-notification-id={notification.id}>
      <div className={styles.articleInner}>
        <div className={styles.meta}>
          <span className={styles.kind}>{notification.audience === "selected" ? "个人通知" : "系统公告"}</span>
          <time dateTime={notification.sent_at}>{formatChinaDateTime(notification.sent_at)}</time>
          <span className={styles.readStatus} data-read={isRead}>
            {isRead ? <CheckCheck size={15} aria-hidden="true" /> : <span className={styles.unreadDot} aria-hidden="true" />}
            {isRead ? "已读" : "未读"}
          </span>
          {isRead ? (
            <button type="button" className={styles.markUnread} disabled={mutation.isPending || unreadMutation.isPending}
              onClick={() => {
                setManualUnread(true);
                unreadMutation.mutate(undefined, { onError: () => setManualUnread(false) });
              }}>
              <Mail size={15} aria-hidden="true" />{unreadMutation.isPending ? "正在标记…" : "标为未读"}
            </button>
          ) : null}
        </div>
        <h2 id={titleId} className={styles.articleTitle}>{notification.title}</h2>
        <div className={styles.body}>
          <div ref={contentRef} className={styles.readingStart} aria-hidden="true" />
          <NotificationText text={notification.body} className={styles.bodyText} />
        </div>
        {mutation.isError ? (
          <div className={styles.readError} role="alert">
            <span>已读状态同步失败：{getErrorMessage(mutation.error)}</span>
            <button type="button" onClick={() => { onReadStart?.(notification.id); mutation.mutate(); }} disabled={mutation.isPending}>重新同步</button>
          </div>
        ) : null}
        {unreadMutation.isError ? <p role="alert" className={styles.readError}>标记未读失败：{getErrorMessage(unreadMutation.error)}</p> : null}
      </div>
    </article>
  );
}
