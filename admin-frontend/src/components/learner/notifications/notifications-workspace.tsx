"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCheck, Inbox } from "lucide-react";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuthStore } from "@/lib/auth/auth-store";
import {
  useLearnerNotificationList,
  useLearnerUnreadCount,
  useMarkAllLearnerNotificationsRead,
} from "@/lib/notifications/hooks";
import type { Notification, NotificationFilter } from "@/lib/notifications/types";
import { Button } from "@/components/ui/button";
import { MessageToast } from "@/components/ui/message-toast";
import { LearnerSegmented } from "@/components/learner/ui/learner-ui";
import { NotificationArticle } from "./notification-article";
import {
  firstUnreadNotification,
  resolveInitialNotificationFilter,
  revealUnreadNotification,
} from "./notification-auto-reveal";
import styles from "./notifications.module.css";

const PAGE_SIZE = 10;
type ToastState = { message: string; tone: "success" | "danger" } | null;
type NotificationListQuery = ReturnType<typeof useLearnerNotificationList>;

function NotificationsLoading() {
  return (
    <div aria-label="正在加载消息" role="status" className={styles.loading}>
      {[0, 1, 2].map((item) => (
        <div key={item} className={styles.skeleton} aria-hidden="true">
          <span /><span /><span /><span />
        </div>
      ))}
    </div>
  );
}

function NotificationsEmpty({ filter, onShowAll }: { filter: NotificationFilter; onShowAll: () => void }) {
  return (
    <div className={styles.empty}>
      <span className={styles.emptyIcon}><Inbox size={28} strokeWidth={1.5} aria-hidden="true" /></span>
      <h2>{filter === "unread" ? "未读消息都看完了" : "暂时没有新消息"}</h2>
      {filter === "unread" ? <button className={styles.textButton} type="button" onClick={onShowAll}>查看全部消息 <ArrowRight size={16} aria-hidden="true" /></button> : null}
    </div>
  );
}

function NotificationsError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className={styles.empty} role="alert">
      <span className={styles.emptyIcon}><Inbox size={28} strokeWidth={1.5} aria-hidden="true" /></span>
      <h2>消息加载失败</h2>
      <p>{message}</p>
      <Button variant="secondary" className="mt-5 min-h-11" onClick={onRetry}>重新加载</Button>
    </div>
  );
}

function NotificationsList({
  listQuery,
  items,
  filter,
  resolvingUnread,
  expandedId,
  onToggle,
  onShowAll,
  onKeepUnread,
}: {
  listQuery: NotificationListQuery;
  items: Notification[];
  filter: NotificationFilter;
  resolvingUnread: boolean;
  expandedId: number | null;
  onToggle: (id: number) => void;
  onShowAll: () => void;
  onKeepUnread: (id: number) => void;
}) {
  const data = listQuery.data;
  if (listQuery.isLoading || resolvingUnread) return <NotificationsLoading />;
  if (listQuery.isError && (!data || !items.length)) {
    return <NotificationsError message={getErrorMessage(listQuery.error)} onRetry={() => void listQuery.refetch()} />;
  }
  if (!items.length) return <NotificationsEmpty filter={filter} onShowAll={onShowAll} />;
  return (
    <>
      {listQuery.isError && data ? (
        <div role="alert" className={styles.refreshError}>
          <span>刷新失败：{getErrorMessage(listQuery.error)}</span>
          <button type="button" className={styles.textButton} onClick={() => void listQuery.refetch()}>重试</button>
        </div>
      ) : null}
      <div aria-busy={listQuery.isFetching}>
        {items.map((notification) => (
          <NotificationArticle
            key={notification.id}
            notification={notification}
            active={!listQuery.isPlaceholderData && !listQuery.isError}
            expanded={expandedId === notification.id}
            onToggle={onToggle}
            onReadStart={filter === "unread" ? onKeepUnread : undefined}
          />
        ))}
      </div>
    </>
  );
}

function NotificationsFooter({ page, filter, unreadCount, itemCount, listQuery, onPageChange, onNextUnread }: {
  page: number;
  filter: NotificationFilter;
  unreadCount: number;
  itemCount: number;
  listQuery: NotificationListQuery;
  onPageChange: (page: number) => void;
  onNextUnread: () => void;
}) {
  const data = listQuery.data;
  const showUnreadNext = Boolean(data && data.total_pages > 1 && filter === "unread" && unreadCount > 0 && itemCount > 0);
  const showPagination = Boolean(data && data.total_pages > 1 && filter === "all");
  if (!showUnreadNext && !showPagination) return null;
  return (
    <footer className={styles.footer}>
      {showUnreadNext ? (
        <div className={styles.pagination}>
          <span>还有 {unreadCount} 条未读</span>
          <button type="button" onClick={onNextUnread}>继续阅读未读<ArrowRight size={17} aria-hidden="true" /></button>
        </div>
      ) : null}
      {showPagination && data ? (
        <nav className={styles.pagination} aria-label="消息分页">
          <span>第 {page} / {data.total_pages} 页</span>
          <div>
            <button type="button" disabled={listQuery.isFetching || page <= 1} onClick={() => onPageChange(page - 1)} aria-label="上一页消息"><ArrowLeft size={17} aria-hidden="true" />上一页</button>
            <button type="button" disabled={listQuery.isFetching || page >= data.total_pages} onClick={() => onPageChange(page + 1)} aria-label="下一页消息">下一页<ArrowRight size={17} aria-hidden="true" /></button>
          </div>
        </nav>
      ) : null}
    </footer>
  );
}

function NotificationsInbox() {
  const [filterOverride, setFilterOverride] = useState<NotificationFilter | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [autoExpandDone, setAutoExpandDone] = useState(false);
  const [page, setPage] = useState(1);
  const [heldUnreadIds, setHeldUnreadIds] = useState<Set<number>>(() => new Set());
  const [toast, setToast] = useState<ToastState>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const autoRevealPhase = useRef<"idle" | "finished">("idle");
  const revealFrameRef = useRef<number | null>(null);
  const allQuery = useLearnerNotificationList("all", page, PAGE_SIZE);
  const unreadCountQuery = useLearnerUnreadCount();
  const markAll = useMarkAllLearnerNotificationsRead();
  const allData = allQuery.data;
  const unreadCountData = unreadCountQuery.data;
  const initialFilter = (allData || allQuery.isError) && (unreadCountData || unreadCountQuery.isError)
    ? allData && unreadCountData
      ? resolveInitialNotificationFilter(allData.items, unreadCountData.unread_count)
      : "all"
    : null;
  // Commit the entry decision once; read receipts and pagination must not
  // choose a different view while the user is reading.
  if (filterOverride === null && initialFilter !== null) {
    setFilterOverride(initialFilter);
  }
  const activeFilter = filterOverride ?? initialFilter;
  const unreadQuery = useLearnerNotificationList("unread", 1, PAGE_SIZE, activeFilter === "unread");
  const listQuery = activeFilter === "all"
    ? allQuery
    : activeFilter === "unread"
      ? unreadQuery
      : null;
  const unreadCount = unreadCountData?.unread_count ?? 0;
  const settledUnreadCount = unreadCountData?.unread_count ?? null;

  const cancelAutoReveal = useCallback(() => {
    autoRevealPhase.current = "finished";
    if (revealFrameRef.current !== null) {
      window.cancelAnimationFrame(revealFrameRef.current);
      revealFrameRef.current = null;
    }
    setAutoExpandDone(true);
  }, []);

  const keepUnreadInPlace = useCallback((id: number) => {
    setHeldUnreadIds((previous) => {
      if (previous.has(id)) return previous;
      const next = new Set(previous);
      next.add(id);
      return next;
    });
  }, []);

  const items = activeFilter === "all"
    ? allData?.items ?? []
    : activeFilter === "unread"
      ? (unreadQuery.data?.items ?? []).filter((item) => !item.is_read || heldUnreadIds.has(item.id))
      : [];
  const activeItems = activeFilter === "all"
    ? allData?.items ?? null
    : activeFilter === "unread"
      ? unreadQuery.data?.items ?? null
      : null;
  const autoCandidateId = activeFilter && !autoExpandDone && unreadCount > 0
    ? firstUnreadNotification(activeItems ?? [])?.id ?? null
    : null;
  const visibleExpandedId = autoExpandDone ? expandedId : expandedId ?? autoCandidateId;
  const resolvingUnread = activeFilter === "unread"
    && items.length === 0
    && unreadCount > 0
    && !unreadQuery.data
    && unreadQuery.isFetching;

  const keepAutoExpanded = useCallback(() => {
    autoRevealPhase.current = "finished";
    if (revealFrameRef.current !== null) {
      window.cancelAnimationFrame(revealFrameRef.current);
      revealFrameRef.current = null;
    }
    setAutoExpandDone(true);
    setExpandedId((current) => current ?? autoCandidateId);
  }, [autoCandidateId]);

  function toggleExpanded(id: number) {
    autoRevealPhase.current = "finished";
    if (revealFrameRef.current !== null) {
      window.cancelAnimationFrame(revealFrameRef.current);
      revealFrameRef.current = null;
    }
    setAutoExpandDone(true);
    setExpandedId(visibleExpandedId === id ? null : id);
  }

  useEffect(() => {
    if (autoRevealPhase.current === "finished") return;
    if (!activeFilter || settledUnreadCount === null) return;
    if (settledUnreadCount <= 0) {
      autoRevealPhase.current = "finished";
      return;
    }
    if (!activeItems) return;
    const firstUnread = firstUnreadNotification(activeItems);
    autoRevealPhase.current = "finished";
    if (!firstUnread) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      revealFrameRef.current = null;
      setExpandedId((current) => current ?? firstUnread.id);
      setAutoExpandDone(true);
      const target = rootRef.current?.querySelector<HTMLElement>(
        `article[data-notification-id="${firstUnread.id}"]`,
      );
      if (target) revealUnreadNotification(target);
    });
    revealFrameRef.current = frame;
    return () => {
      if (revealFrameRef.current === frame) {
        window.cancelAnimationFrame(frame);
        revealFrameRef.current = null;
      }
    };
  }, [
    activeFilter,
    activeItems,
    settledUnreadCount,
  ]);

  useEffect(() => {
    const cancelOnIntent = () => {
      if (autoRevealPhase.current !== "finished") keepAutoExpanded();
    };
    const cancelOnKey = (event: KeyboardEvent) => {
      if ([" ", "ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].includes(event.key)) {
        cancelOnIntent();
      }
    };
    window.addEventListener("wheel", cancelOnIntent, { passive: true });
    window.addEventListener("touchstart", cancelOnIntent, { passive: true });
    window.addEventListener("keydown", cancelOnKey);
    return () => {
      window.removeEventListener("wheel", cancelOnIntent);
      window.removeEventListener("touchstart", cancelOnIntent);
      window.removeEventListener("keydown", cancelOnKey);
    };
  }, [keepAutoExpanded]);

  function changeFilter(nextFilter: NotificationFilter) {
    if (markAll.isPending || nextFilter === activeFilter) return;
    cancelAutoReveal();
    setHeldUnreadIds(new Set());
    if (nextFilter === "unread" && unreadQuery.data) {
      const visibleUnreadCount = unreadQuery.data.items.filter((item) => !item.is_read).length;
      const expectedUnreadCount = Math.min(unreadCount, PAGE_SIZE);
      if (visibleUnreadCount < expectedUnreadCount) {
        void unreadQuery.refetch();
      }
    }
    setFilterOverride(nextFilter);
  }

  function markEverythingRead() {
    if (markAll.isPending || unreadCount <= 0) return;
    cancelAutoReveal();
    setFilterOverride(activeFilter);
    markAll.mutate(undefined, {
      onSuccess: (result) => {
        setToast({ tone: "success", message: "已将 " + result.updated_count + " 条消息标为已读" });
        if (activeFilter === "unread") setPage(1);
      },
      onError: (error) => setToast({ tone: "danger", message: getErrorMessage(error) }),
    });
  }

  function changePage(nextPage: number) {
    cancelAutoReveal();
    setPage(nextPage);
    document.getElementById("notification-inbox")?.scrollIntoView({ block: "start" });
  }

  async function nextUnread() {
    if (unreadQuery.isFetching) return;
    const result = await unreadQuery.refetch();
    if (!result.isError) document.getElementById("notification-inbox")?.scrollIntoView({ block: "start" });
  }

  return (
    <div ref={rootRef} className={styles.page}>
      <header className={styles.header}>
        <h1>消息通知</h1>
        <LearnerSegmented<NotificationFilter>
          ariaLabel="消息筛选"
          value={activeFilter ?? "all"}
          onChange={changeFilter}
          disabled={markAll.isPending || activeFilter === null}
          size="md"
          className={styles.filterTabs}
          items={[
            { value: "all", label: "全部消息", ariaLabel: "全部消息" },
            {
              value: "unread",
              label: (
                <>
                  未读
                  {unreadCount > 0 ? (
                    <span className={styles.count} aria-hidden="true">
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                  ) : null}
                </>
              ),
              ariaLabel: unreadCount > 0 ? `未读，${unreadCount} 条` : "未读",
            },
          ]}
        />
        <div className={styles.headerActions}>
          <span className={styles.headerHint}>阅读后自动标记已读</span>
          <button className={styles.textButton} type="button" onClick={markEverythingRead} disabled={markAll.isPending || unreadCount <= 0}>
            <CheckCheck size={17} aria-hidden="true" />
            {markAll.isPending ? "标记中" : "全部已读"}
          </button>
        </div>
      </header>
      <section id="notification-inbox" className={styles.paper} aria-label="通知收件箱">
        <div className={styles.content}>
          {activeFilter && listQuery ? (
            <NotificationsList
              listQuery={listQuery}
              items={items}
              filter={activeFilter}
              resolvingUnread={resolvingUnread}
              expandedId={visibleExpandedId}
              onToggle={toggleExpanded}
              onShowAll={() => changeFilter("all")}
              onKeepUnread={keepUnreadInPlace}
            />
          ) : <NotificationsLoading />}
        </div>
        {activeFilter && listQuery ? <NotificationsFooter page={page} filter={activeFilter} unreadCount={unreadCount} itemCount={items.length} listQuery={listQuery} onPageChange={changePage} onNextUnread={() => void nextUnread()} /> : null}
      </section>
      <MessageToast message={toast?.message ?? null} tone={toast?.tone} onClose={() => setToast(null)} />
    </div>
  );
}

export function NotificationsWorkspace() {
  const userId = useAuthStore((state) => state.learnerUser?.id);
  return <NotificationsInbox key={userId} />;
}
