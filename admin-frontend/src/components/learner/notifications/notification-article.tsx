"use client";

import { useState } from "react";
import { CheckCheck, ChevronDown, Mail } from "lucide-react";
import { useMarkLearnerNotificationUnread } from "@/lib/notifications/hooks";
import { notificationPreviewText } from "@/lib/notifications/text";
import type { Notification } from "@/lib/notifications/types";
import { getErrorMessage } from "@/lib/api/errors";
import { formatChinaDateTime, formatChinaListTime } from "@/lib/time";
import { NotificationContent } from "./notification-content";
import { useVisibleNotificationRead } from "./use-visible-notification-read";
import styles from "./notifications.module.css";

export function NotificationArticle({
  notification,
  active,
  expanded,
  onToggle,
  onReadStart,
}: {
  notification: Notification;
  active: boolean;
  expanded: boolean;
  onToggle: (id: number) => void;
  onReadStart?: (id: number) => void;
}) {
  const [manualUnread, setManualUnread] = useState(false);
  const unreadMutation = useMarkLearnerNotificationUnread(notification.id);
  const { contentRef, mutation } = useVisibleNotificationRead(
    notification.id,
    notification.is_read,
    active && expanded && !manualUnread && !unreadMutation.isPending,
    onReadStart,
  );
  const isRead = notification.is_read;
  const titleId = "notification-title-" + notification.id;
  const panelId = "notification-panel-" + notification.id;
  const preview = notificationPreviewText(notification.body);
  return (
    <article
      className={styles.article}
      aria-labelledby={titleId}
      data-notification-id={notification.id}
      data-read={isRead}
      data-expanded={expanded}
    >
      <h2 className={styles.rowHeading}>
        <button
          type="button"
          className={styles.rowTrigger}
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={() => onToggle(notification.id)}
        >
          <span className={styles.rowDot} aria-hidden="true" />
          <span className={styles.rowMain}>
            <span id={titleId} className={styles.rowTitle}>{notification.title}</span>
            {!expanded && preview ? <span className={styles.rowPreview}>{preview}</span> : null}
          </span>
          <span className={styles.rowAside}>
            <span className="sr-only">{isRead ? "已读" : "未读"}，</span>
            <time className={styles.rowTime} dateTime={notification.sent_at}>
              {formatChinaListTime(notification.sent_at)}
            </time>
            <ChevronDown className={styles.rowChevron} size={16} aria-hidden="true" />
          </span>
        </button>
      </h2>
      <div
        id={panelId}
        className={styles.panel}
        data-open={expanded}
        role="region"
        aria-labelledby={titleId}
        aria-hidden={!expanded}
        inert={!expanded}
      >
        <div className={styles.panelInner}>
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
            <div className={styles.body}>
              <div ref={contentRef} className={styles.readingStart} aria-hidden="true" />
              <NotificationContent
                body={notification.body}
                content={notification.content}
                tone="inbox"
                className={styles.bodyText}
              />
            </div>
            {mutation.isError ? (
              <div className={styles.readError} role="alert">
                <span>已读状态同步失败：{getErrorMessage(mutation.error)}</span>
                <button type="button" onClick={() => { onReadStart?.(notification.id); mutation.mutate(); }} disabled={mutation.isPending}>重新同步</button>
              </div>
            ) : null}
            {unreadMutation.isError ? <p role="alert" className={styles.readError}>标记未读失败：{getErrorMessage(unreadMutation.error)}</p> : null}
          </div>
        </div>
      </div>
    </article>
  );
}
