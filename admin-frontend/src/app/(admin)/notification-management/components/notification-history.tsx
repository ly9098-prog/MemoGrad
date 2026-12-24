"use client";

import { useRef, useState } from "react";
import { ChevronRight, History, Radio, RefreshCw, Send, UsersRound } from "lucide-react";
import { getErrorMessage } from "@/lib/api/errors";
import { useAdminNotificationList } from "@/lib/notifications/hooks";
import type { AdminNotification } from "@/lib/notifications/types";
import { audienceLabel } from "@/lib/notifications/text";
import { formatChinaDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { NotificationPagination } from "./notification-pagination";
import { NotificationHistoryDetail } from "./notification-history-detail";

const PAGE_SIZE = 10;
const columns = "grid grid-cols-[minmax(0,1fr)_1rem] items-center gap-x-4 gap-y-2 px-4 sm:px-6 min-[900px]:grid-cols-[minmax(0,1fr)_6rem_6rem_7rem_9rem_1rem]";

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
    <div className="flex min-h-80 flex-col items-center justify-center gap-3 px-5 text-center text-sm text-muted-foreground">
      <span className="grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
        <Send className="size-6" aria-hidden="true" />
      </span>
      <p className="font-medium text-foreground">暂无发送记录</p>
    </div>
  );
}

function HistoryRow({ notification, onOpen }: {
  notification: AdminNotification;
  onOpen: (notificationId: number) => void;
}) {
  const broadcast = notification.audience === "all";
  const Icon = broadcast ? Radio : UsersRound;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(notification.id)}
        aria-label={"查看通知详情：" + notification.title}
        aria-haspopup="dialog"
        className={cn(columns, "group w-full py-4 text-left text-xs text-muted-foreground transition-colors hover:bg-secondary/45 focus-visible:bg-secondary/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring")}
      >
        <span className="min-w-0">
          <span className="block truncate text-[15px] leading-6 font-semibold text-foreground group-hover:text-primary">{notification.title}</span>
          <span className="mt-1 block truncate text-[13px] leading-5">{notification.body}</span>
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] tabular-nums max-[900px]:col-start-1 min-[900px]:contents">
          <span className={cn("inline-flex w-fit items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium whitespace-nowrap", broadcast ? "bg-accent/70 text-primary" : "bg-success-light text-success")}>
            <Icon className="size-3.5" aria-hidden="true" />
            {audienceLabel(notification.audience)}
          </span>
          <span className="font-medium text-foreground">{notification.recipient_count.toLocaleString("zh-CN")} 人</span>
          <span>管理员 #{notification.created_by}</span>
          <time dateTime={notification.sent_at}>{formatChinaDateTime(notification.sent_at)}</time>
        </span>
        <ChevronRight className="size-4 transition-transform group-hover:text-primary motion-safe:group-hover:translate-x-0.5 max-[900px]:col-start-2 max-[900px]:row-span-2 max-[900px]:row-start-1" aria-hidden="true" />
      </button>
    </li>
  );
}

function HistoryList({ items, onOpen }: { items: AdminNotification[]; onOpen: (id: number) => void }) {
  return (
    <>
      <div className={cn(columns, "border-y border-border/60 bg-secondary/50 py-3 text-xs font-medium text-muted-foreground max-[900px]:hidden")}>
        <span>通知内容</span><span>发送范围</span><span>收件人数</span><span>发送者</span><span>发送时间</span>
      </div>
      <ul className="divide-y divide-border/60">
        {items.map((item) => <HistoryRow key={item.id} notification={item} onOpen={onOpen} />)}
      </ul>
    </>
  );
}

export function NotificationHistory() {
  const heading = useRef<HTMLHeadingElement>(null);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const query = useAdminNotificationList(page, PAGE_SIZE, true);
  const data = query.data;
  return (
    <section aria-label="发送历史" aria-busy={query.isFetching}>
      <div className="flex items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <h2 ref={heading} tabIndex={-1} className="flex scroll-mt-16 items-center gap-2 font-semibold outline-none">
          <History className="size-[18px] text-primary" aria-hidden="true" />发送历史
        </h2>
        <Button variant="secondary" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
          <RefreshCw className={cn("size-3.5", query.isFetching && "motion-safe:animate-spin")} aria-hidden="true" />
          {query.isError ? "重试" : "刷新"}
        </Button>
      </div>
      {query.isError && (
        <p role="alert" className="mx-5 mb-5 rounded-xl bg-destructive-light px-4 py-3 text-sm text-destructive">
          发送历史加载失败：{getErrorMessage(query.error)}
        </p>
      )}
      {query.isLoading || query.isPlaceholderData ? <HistoryLoading /> : data && (
        data.items.length ? <HistoryList items={data.items} onOpen={setSelectedId} /> : <HistoryEmpty />
      )}
      {data && (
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
      )}
      <NotificationHistoryDetail notificationId={selectedId} onClose={() => setSelectedId(null)} />
    </section>
  );
}
