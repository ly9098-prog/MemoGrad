import { UserRoundX } from "lucide-react";
import { getErrorMessage } from "@/lib/api/errors";
import { useNotificationRecipients } from "@/lib/notifications/hooks";
import type { NotificationRecipient } from "@/lib/notifications/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { NotificationPagination } from "./notification-pagination";

const PAGE_SIZE = 8;

export function recipientName(recipient: NotificationRecipient) {
  return recipient.nickname?.trim() || `用户 #${recipient.id}`;
}

function RecipientRow({
  recipient,
  selected,
  onToggle,
}: {
  recipient: NotificationRecipient;
  selected: boolean;
  onToggle: (recipient: NotificationRecipient) => void;
}) {
  const name = recipientName(recipient);
  return (
    <label className={cn("flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors", selected ? "bg-accent/45" : "hover:bg-secondary/45")}>
      <input
        type="checkbox"
        className="size-[18px] shrink-0 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-ring"
        checked={selected}
        onChange={() => onToggle(recipient)}
        aria-label={`选择收件人 ${name}`}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{name}</span>
        <span className="mt-0.5 block break-all text-xs leading-5 text-muted-foreground">{recipient.identifier}</span>
      </span>
      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">ID {recipient.id}</span>
    </label>
  );
}

export function RecipientResults({
  keyword,
  page,
  selectedById,
  onToggle,
  onPageChange,
}: {
  keyword: string;
  page: number;
  selectedById: Record<number, NotificationRecipient>;
  onToggle: (recipient: NotificationRecipient) => void;
  onPageChange: (page: number) => void;
}) {
  const query = useNotificationRecipients(keyword, page, PAGE_SIZE, true);
  const data = query.data;
  if (query.isLoading || query.isPlaceholderData) return <RecipientLoading />;
  if (query.isError) {
    return <RecipientSearchError message={getErrorMessage(query.error)} onRetry={() => void query.refetch()} />;
  }
  if (!data?.items.length) return <RecipientEmpty keyword={keyword} />;
  return (
    <>
      <div className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto overscroll-contain" key={page}>
        {data.items.map((recipient) => (
          <RecipientRow
            key={recipient.id}
            recipient={recipient}
            selected={Boolean(selectedById[recipient.id])}
            onToggle={onToggle}
          />
        ))}
      </div>
      <NotificationPagination
        page={page}
        totalPages={data.total_pages}
        total={data.total}
        disabled={query.isFetching}
        label="收件人列表"
        onPageChange={onPageChange}
      />
    </>
  );
}

export function RecipientLoading() {
  return (
    <div role="status" aria-label="正在搜索正常用户" className="divide-y divide-border/60">
      {[0, 1, 2].map((item) => (
        <div key={item} className="flex animate-pulse items-center gap-3 px-3 py-3">
          <span className="h-[18px] w-[18px] rounded bg-secondary" />
          <span className="h-4 flex-1 rounded bg-secondary/80" />
        </div>
      ))}
    </div>
  );
}

function RecipientSearchError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-4 py-6 text-center text-xs text-destructive">
      <span>用户搜索失败：{message}</span>
      <Button size="sm" variant="secondary" onClick={onRetry}>重试</Button>
    </div>
  );
}

function RecipientEmpty({ keyword }: { keyword: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-xs text-muted-foreground">
      <UserRoundX className="h-5 w-5" aria-hidden="true" />
      <span>{keyword ? "未找到匹配的正常用户" : "暂无正常用户"}</span>
    </div>
  );
}
