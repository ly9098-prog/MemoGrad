"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Eye, FileWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/ui/custom-select";
import { Drawer } from "@/components/ui/drawer";
import { StatusBadge } from "@/components/status-badge";
import { DirectoryPagination } from "@/components/admin/directory-controls";
import { apiRequest } from "@/lib/api/client";
import { shouldRetryQuery } from "@/lib/api/errors";
import { buildPagination } from "@/lib/app-user-utils";
import type {
  PaginatedResponse,
  UserSecurityEvent,
  UserSecurityEventDetail,
} from "@/lib/api/types";
import {
  AUTH_PROVIDER_LABELS,
  CLIENT_SOURCE_LABELS,
  TONE_MAP,
  actionLabel,
  severityLabel,
  statusLabel,
} from "./action-labels";
import { formatLocalDateTime } from "./date-utils";
import { RawJsonViewer } from "./raw-json-viewer";
import { sessionRefreshReason } from "./session-refresh-reasons";

type UserSecurityEventTableProps = {
  data: PaginatedResponse<UserSecurityEvent> | undefined;
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  page: number;
  pageSize: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onOpenDetail: (id: number) => void;
};

export function UserSecurityEventTable({
  data,
  isLoading,
  isFetching,
  error,
  page,
  pageSize,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onOpenDetail,
}: UserSecurityEventTableProps) {
  if (error) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 border-t border-border/60 px-5 py-14 text-center">
        <AlertCircle className="h-8 w-8 text-destructive" />
        <p className="text-sm text-destructive">{error.message.slice(0, 200)}</p>
      </div>
    );
  }
  if (!isLoading && !data?.items.length) {
    return (
      <div className="flex flex-col items-center gap-3 border-t border-border/60 px-5 py-16 text-center">
        <FileWarning className="h-9 w-9 text-muted-foreground" />
        <p className="text-sm font-medium">暂无用户安全事件</p>
        <p className="text-xs text-muted-foreground">认证、身份变更和安全拦截发生后会显示在这里。</p>
      </div>
    );
  }
  return (
    <div aria-busy={isFetching}>
      <div className="overflow-x-auto border-t border-border/60" role="region" aria-label="用户安全事件表格，可横向滚动" tabIndex={0}>
      <table className="w-full min-w-[980px] text-left">
        <caption className="sr-only">普通用户认证和账号安全事件</caption>
        <thead className="border-b border-border bg-secondary/25 text-xs text-muted-foreground">
          <tr>
            {["事件", "操作者 / 目标", "来源", "级别", "结果", "时间", "操作"].map((column, index) => (
              <th key={column} scope="col" className={index === 0 ? "min-w-[260px] px-5 py-3 font-medium" : "whitespace-nowrap px-4 py-3 font-medium"}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {isLoading && !data
            ? Array.from({ length: 6 }, (_, index) => (
                <tr key={index} className="border-b border-border/60" aria-hidden="true">
                  {Array.from({ length: 7 }, (_, cell) => (
                    <td key={cell} className="px-4 py-6">
                      <div className="h-4 w-20 animate-pulse rounded bg-border/70 motion-reduce:animate-none" />
                    </td>
                  ))}
                </tr>
              ))
            : data?.items.map((event) => {
              const reason = sessionRefreshReason(event);
              return (
                <tr key={event.id} className="border-b border-border/60 last:border-b-0 hover:bg-accent/30">
                  <td className="px-5 py-4">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(event.id)}
                      className="text-left text-sm font-semibold underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {actionLabel(event.action)}
                    </button>
                    <div className="mt-1 flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
                      <span className="font-mono">#{event.id}</span>
                      <span className="font-mono">{event.action}</span>
                      {event.reason_code ? <span title={reason?.description}>{reason ? `${reason.label} · ` : ""}{event.reason_code}</span> : null}
                    </div>
                  </td>
                  <td className="px-4 py-4 text-xs">
                    <p>{event.actor_label || (event.actor_user_id ? `用户 #${event.actor_user_id}` : event.actor_type === "system" ? "系统" : "未识别身份")}</p>
                    <p className="mt-1 text-muted-foreground">目标：{event.target_label || (event.target_user_id ? `#${event.target_user_id}` : "—")}</p>
                  </td>
                  <td className="px-4 py-4 text-xs">
                    <p>{event.client_source ? CLIENT_SOURCE_LABELS[event.client_source] || event.client_source : "来源未知"}</p>
                    <p className="mt-1 text-muted-foreground">{event.auth_provider ? AUTH_PROVIDER_LABELS[event.auth_provider] || event.auth_provider : "认证方式未知"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <StatusBadge tone={TONE_MAP[event.severity] ?? "neutral"}>{severityLabel(event.severity)}</StatusBadge>
                  </td>
                  <td className="px-4 py-4">
                    <StatusBadge tone={event.status === "success" ? "success" : event.status === "blocked" ? "warning" : "danger"}>
                      {statusLabel(event.status)}
                    </StatusBadge>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 text-xs">
                    <time dateTime={event.created_at}>{formatLocalDateTime(event.created_at)}</time>
                    <p className="mt-1 font-mono text-[11px] text-muted-foreground">{event.ip || "未记录 IP"}</p>
                  </td>
                  <td className="px-4 py-4 text-right">
                    <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => onOpenDetail(event.id)}>
                      <Eye className="h-3.5 w-3.5" />详情
                    </Button>
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
      </div>
      <div className="flex flex-col gap-3 border-t border-border/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between lg:px-5">
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className="tabular-nums">共 {(data?.total ?? 0).toLocaleString("zh-CN")} 条</span>
          <CustomSelect
            aria-label="每页显示条数"
            value={String(pageSize)}
            onChange={(value) => onPageSizeChange(Number(value))}
            options={[10, 20, 50, 100].map((size) => ({ value: String(size), label: `${size} 条/页` }))}
            clearable={false}
            className="h-8 w-28 bg-card text-xs"
          />
        </div>
        <DirectoryPagination
          page={page}
          totalPages={Math.max(1, totalPages)}
          items={buildPagination(page, Math.max(1, totalPages))}
          onPageChange={onPageChange}
          label="用户安全事件分页"
          disabled={isFetching}
        />
      </div>
    </div>
  );
}

export function UserSecurityEventDrawer({
  detailId,
  onClose,
}: {
  detailId: number | null;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ["user-security-events", "detail", detailId],
    queryFn: () => apiRequest<UserSecurityEventDetail>(`/user-security-events/${detailId}`),
    enabled: detailId !== null,
    retry: shouldRetryQuery,
    staleTime: 30_000,
  });
  const event = query.data;
  const reason = event ? sessionRefreshReason(event) : null;
  return (
    <Drawer open={detailId !== null} onClose={onClose} ariaLabel="用户安全事件详情" title="用户安全事件详情" className="w-full max-w-[720px]">
      {query.isLoading ? <Spinner /> : null}
      {query.isError ? (
        <div className="flex flex-col items-center gap-4 py-12">
          <AlertCircle className="h-8 w-8 text-destructive" />
          <p className="text-sm text-destructive">{query.error.message.slice(0, 200)}</p>
          <Button variant="secondary" size="sm" onClick={() => query.refetch()}>重试</Button>
        </div>
      ) : null}
      {event ? (
        <div className="space-y-5">
          <section>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-semibold">{actionLabel(event.action)}</h3>
              <StatusBadge tone={event.status === "success" ? "success" : event.status === "blocked" ? "warning" : "danger"}>{statusLabel(event.status)}</StatusBadge>
              <StatusBadge tone={TONE_MAP[event.severity] ?? "neutral"}>{severityLabel(event.severity)}</StatusBadge>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              事件 #{event.id} · {formatLocalDateTime(event.created_at)}（北京时间）
            </p>
          </section>
          <InfoGrid>
            <Info label="操作者" value={event.actor_label || (event.actor_user_id ? `用户 #${event.actor_user_id}` : event.actor_type)} />
            <Info label="目标用户" value={event.target_label || (event.target_user_id ? `#${event.target_user_id}` : "—")} />
            <Info label="来源" value={event.client_source ? CLIENT_SOURCE_LABELS[event.client_source] || event.client_source : "未知"} />
            <Info label="认证方式" value={event.auth_provider ? AUTH_PROVIDER_LABELS[event.auth_provider] || event.auth_provider : "未知"} />
            <Info label="原因码" value={event.reason_code || "—"} />
            {reason ? <Info label="原因说明" value={reason.description} /> : null}
            <Info label="请求关联" value={event.request_id || "未记录"} mono />
            <Info label="IP 地址" value={event.ip || "未记录"} mono />
            <Info label="User-Agent" value={event.user_agent || "未记录"} mono />
          </InfoGrid>
          {event.detail ? (
            <section>
              <h4 className="text-sm font-semibold">安全摘要</h4>
              <RawJsonViewer data={event.detail} />
            </section>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  );
}

function Spinner() {
  return <div className="flex justify-center py-20"><div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary motion-reduce:animate-none" /></div>;
}

function InfoGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2">{children}</div>;
}

function Info({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-card px-3 py-2.5">
      <p className="text-xs font-medium text-muted-foreground/70">{label}</p>
      <p className={`mt-0.5 break-words text-sm ${mono ? "font-mono text-xs" : ""}`}>{value}</p>
    </div>
  );
}
