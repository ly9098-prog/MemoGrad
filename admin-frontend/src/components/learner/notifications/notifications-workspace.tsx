"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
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
  revealUnreadNotification,
  shouldAutoOpenUnreadView,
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
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [filterChosen, setFilterChosen] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [autoExpandDone, setAutoExpandDone] = useState(false);
  const [page, setPage] = useState(1);
  const [heldUnreadIds, setHeldUnreadIds] = useState<Set<number>>(() => new Set());
  const [toast, setToast] = useState<ToastState>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const autoRevealPhase = useRef<"idle" | "finished">("idle");
  const allQuery = useLearnerNotificationList("all", page, PAGE_SIZE);
  const unreadQuery = useLearnerNotificationList("unread", 1, PAGE_SIZE);
  const unreadCountQuery = useLearnerUnreadCount();
  const markAll = useMarkAllLearnerNotificationsRead();
  const allData = allQuery.data;
  const allFetching = allQuery.isFetching;
  const unreadData = unreadQuery.data;
  const unreadFetching = unreadQuery.isFetching;
  const unreadCountData = unreadCountQuery.data;
  const unreadCountFetching = unreadCountQuery.isFetching;
  const settledAllItems = allData && !allFetching ? allData.items : null;
  const settledUnreadCount = unreadCountData && !unreadCountFetching
    ? unreadCountData.unread_count
    : null;

  if (!filterChosen && settledAllItems !== null && settledUnreadCount !== null) {
    setFilterChosen(true);
    if (shouldAutoOpenUnreadView(settledAllItems, settledUnreadCount)) {
      setFilter("unread");
    }
  }

  if (!autoExpandDone && filterChosen && settledUnreadCount !== null) {
    const activeItems = filter === "all"
      ? settledAllItems
      : unreadData && !unreadFetching
        ? unreadData.items
        : null;
    if (settledUnreadCount <= 0) {
      setAutoExpandDone(true);
    } else if (activeItems !== null) {
      setAutoExpandDone(true);
      const firstUnread = firstUnreadNotification(activeItems);
      if (firstUnread) setExpandedId((current) => current ?? firstUnread.id);
    }
  }

  const listQuery = filter === "all" ? allQuery : unreadQuery;
  const unreadCount = unreadCountData?.unread_count ?? 0;

  const cancelAutoReveal = useCallback(() => {
    autoRevealPhase.current = "finished";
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

  function toggleExpanded(id: number) {
    cancelAutoReveal();
    setExpandedId((current) => (current === id ? null : id));
  }

  const items = filter === "all"
    ? allData?.items ?? []
    : (unreadData?.items ?? []).filter((item) => !item.is_read || heldUnreadIds.has(item.id));
  const resolvingUnread = filter === "unread" && items.length === 0 && unreadCount > 0 && unreadFetching;

  useEffect(() => {
    if (autoRevealPhase.current === "finished") return;
    if (!filterChosen || settledUnreadCount === null) return;
    if (settledUnreadCount <= 0) {
      autoRevealPhase.current = "finished";
      return;
    }
    const renderedItems = filter === "all"
      ? settledAllItems
      : unreadData && !unreadFetching
        ? unreadData.items
        : null;
    if (!renderedItems) return;
    const firstUnread = firstUnreadNotification(renderedItems);
    if (!firstUnread) {
      if (filter === "unread") autoRevealPhase.current = "finished";
      return;
    }
    autoRevealPhase.current = "finished";
    const target = rootRef.current?.querySelector<HTMLElement>(
      `article[data-notification-id="${firstUnread.id}"]`,
    );
    if (target) revealUnreadNotification(target);
  }, [
    filter,
    filterChosen,
    settledAllItems,
    settledUnreadCount,
    unreadData,
    unreadFetching,
  ]);

  useEffect(() => {
    const cancelOnIntent = () => {
      if (autoRevealPhase.current !== "finished") cancelAutoReveal();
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
  }, [cancelAutoReveal]);

  function changeFilter(nextFilter: NotificationFilter) {
    if (markAll.isPending || nextFilter === filter) return;
    cancelAutoReveal();
    setFilterChosen(true);
    setHeldUnreadIds(new Set());
    if (nextFilter === "unread" && unreadQuery.data) {
      const visibleUnreadCount = unreadQuery.data.items.filter((item) => !item.is_read).length;
      const expectedUnreadCount = Math.min(unreadCount, PAGE_SIZE);
      if (visibleUnreadCount < expectedUnreadCount) {
        void unreadQuery.refetch();
      }
    }
    setFilter(nextFilter);
  }

  function markEverythingRead() {
    if (markAll.isPending || unreadCount <= 0) return;
    cancelAutoReveal();
    setFilterChosen(true);
    markAll.mutate(undefined, {
      onSuccess: (result) => {
        setToast({ tone: "success", message: "已将 " + result.updated_count + " 条消息标为已读" });
        if (filter === "unread") setPage(1);
      },
      onError: (error) => setToast({ tone: "danger", message: getErrorMessage(error) }),
    });
  }

  function changePage(nextPage: number) {
    cancelAutoReveal();
    setFilterChosen(true);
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
        <div className={styles.headerLead}>
          <Link href="/dashboard" className={styles.homeLink}>
            <ArrowLeft size={16} aria-hidden="true" />返回首页
          </Link>
          <h1>消息通知</h1>
        </div>
        <LearnerSegmented<NotificationFilter>
          ariaLabel="消息筛选"
          value={filter}
          onChange={changeFilter}
          disabled={markAll.isPending}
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
          <NotificationsList
            listQuery={listQuery}
            items={items}
            filter={filter}
            resolvingUnread={resolvingUnread}
            expandedId={expandedId}
            onToggle={toggleExpanded}
            onShowAll={() => changeFilter("all")}
            onKeepUnread={keepUnreadInPlace}
          />
        </div>
        <NotificationsFooter page={page} filter={filter} unreadCount={unreadCount} itemCount={items.length} listQuery={listQuery} onPageChange={changePage} onNextUnread={() => void nextUnread()} />
      </section>
      <MessageToast message={toast?.message ?? null} tone={toast?.tone} onClose={() => setToast(null)} />
    </div>
  );
}

export function NotificationsWorkspace() {
  const userId = useAuthStore((state) => state.learnerUser?.id);
  return <NotificationsInbox key={userId} />;
}
