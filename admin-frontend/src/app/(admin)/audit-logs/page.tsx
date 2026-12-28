"use client";

import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CheckCircle2, ClipboardList, RefreshCw, ServerCog, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { apiRequest, toQuery } from "@/lib/api/client";
import { shouldRetryQuery } from "@/lib/api/errors";
import {
  ManagementPage,
  ManagementPageHeader,
} from "@/components/admin/management-ui";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { AuditLogFilters } from "@/components/audit-logs/audit-log-filters";
import { AuditLogList } from "@/components/audit-logs/audit-log-list";
import { AuditLogDrawer } from "@/components/audit-logs/audit-log-drawer";
import {
  EMPTY_AUDIT_FILTERS,
  parseAuditLogUrlState,
  resolveEffectiveAuditTab,
  useAuditLogUrlSync,
} from "@/components/audit-logs/audit-log-url-state";
import { resetIncompatibleAuditFilters } from "@/components/audit-logs/audit-log-domain";
import {
  UserSecurityEventDrawer,
  UserSecurityEventTable,
} from "@/components/audit-logs/user-security-events";
import { localDateToUtcIso, localDateToUtcIsoNext } from "@/components/audit-logs/date-utils";
import { useAuthStore } from "@/lib/auth/auth-store";
import { hasPermission } from "@/lib/permissions/permissions";
import type {
  AuditLogListItem,
  PaginatedResponse,
  UserSecurityEvent,
} from "@/lib/api/types";
import type { AuditLogFiltersState } from "@/components/audit-logs/audit-log-filters";

export default function AuditLogsPage() {
  const searchParams = useSearchParams();
  const initialUrlState = parseAuditLogUrlState(searchParams);
  // ── Filters ──
  const [filters, setFilters] = useState<AuditLogFiltersState>(initialUrlState.filters);
  const [page, setPage] = useState(initialUrlState.page);
  const [pageSize, setPageSize] = useState(initialUrlState.pageSize);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState(initialUrlState.tab);
  const [securityDetailId, setSecurityDetailId] = useState<number | null>(null);
  const permissions = useAuthStore((state) => state.permissions);
  const canViewAudit = hasPermission(permissions, "audit:read");
  const canViewSecurity = hasPermission(permissions, "user-security:read");
  const effectiveTab = resolveEffectiveAuditTab(
    activeTab,
    canViewAudit,
    canViewSecurity,
  );
  const effectiveFilters = useMemo(
    () => resetIncompatibleAuditFilters(filters, effectiveTab),
    [effectiveTab, filters],
  );
  useAuditLogUrlSync(effectiveTab, effectiveFilters, page, pageSize);

  const handleFilterChange = useCallback((patch: Partial<AuditLogFiltersState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    if ("debouncedKeyword" in patch || "severity" in patch || "status" in patch || "action" in patch ||
        "resourceType" in patch || "operatorId" in patch || "resourceId" in patch ||
        "actorUserId" in patch || "targetUserId" in patch || "clientSource" in patch ||
        "authProvider" in patch || "requestId" in patch || "dateFrom" in patch || "dateTo" in patch) {
      setPage(1);
    }
  }, []);

  const handleReset = useCallback(() => {
    setFilters(EMPTY_AUDIT_FILTERS);
    setPage(1);
  }, []);

  const openDetail = useCallback((id: number) => {
    setDetailId(id);
  }, []);

  const closeDetail = useCallback(() => {
    setDetailId(null);
  }, []);

  const openSecurityDetail = useCallback((id: number) => {
    setSecurityDetailId(id);
  }, []);

  // ── API params ──
  const queryParams = useMemo(() => {
    const params: Record<string, string | number | boolean | undefined | null> = {
      page,
      pageSize,
      severity: effectiveFilters.severity,
      status: effectiveFilters.status,
      action: effectiveFilters.action,
      resourceType: effectiveFilters.resourceType,
      keyword: effectiveFilters.debouncedKeyword,
      category: effectiveTab === "system" ? "system" : "management",
    };
    if (effectiveFilters.operatorId) params.operatorId = Number(effectiveFilters.operatorId);
    if (effectiveFilters.resourceId) params.resourceId = effectiveFilters.resourceId;
    if (effectiveFilters.dateFrom) {
      params["from"] = localDateToUtcIso(effectiveFilters.dateFrom);
    }
    if (effectiveFilters.dateTo) {
      params["to"] = localDateToUtcIsoNext(effectiveFilters.dateTo);
    }
    return params;
  }, [page, pageSize, effectiveFilters, effectiveTab]);

  const securityParams = useMemo(() => {
    const params: Record<string, string | number> = {
      page,
      page_size: pageSize,
      severity: effectiveFilters.severity,
      status: effectiveFilters.status,
      action: effectiveFilters.action,
      keyword: effectiveFilters.debouncedKeyword,
    };
    if (effectiveFilters.actorUserId) params.actor_user_id = Number(effectiveFilters.actorUserId);
    if (effectiveFilters.targetUserId) params.target_user_id = Number(effectiveFilters.targetUserId);
    if (effectiveFilters.clientSource) params.client_source = effectiveFilters.clientSource;
    if (effectiveFilters.authProvider) params.auth_provider = effectiveFilters.authProvider;
    if (effectiveFilters.requestId) params.request_id = effectiveFilters.requestId;
    if (effectiveFilters.dateFrom) params.from = localDateToUtcIso(effectiveFilters.dateFrom);
    if (effectiveFilters.dateTo) params.to = localDateToUtcIsoNext(effectiveFilters.dateTo);
    return params;
  }, [page, pageSize, effectiveFilters]);

  // ── Queries ──
  const logs = useQuery({
    queryKey: ["audit-logs", "list", queryParams],
    queryFn: () => apiRequest<PaginatedResponse<AuditLogListItem>>(`/audit-logs${toQuery(queryParams)}`),
    enabled: canViewAudit && effectiveTab !== "user-security",
    retry: shouldRetryQuery,
    staleTime: 10_000,
    refetchOnMount: "always",
    placeholderData: keepPreviousData,
  });

  const securityEvents = useQuery({
    queryKey: ["user-security-events", "list", securityParams],
    queryFn: () => apiRequest<PaginatedResponse<UserSecurityEvent>>(
      `/user-security-events${toQuery(securityParams)}`,
    ),
    enabled: canViewSecurity && effectiveTab === "user-security",
    retry: shouldRetryQuery,
    staleTime: 10_000,
    refetchOnMount: "always",
    placeholderData: keepPreviousData,
  });

  const hasFilters = Boolean(
    effectiveFilters.severity || effectiveFilters.status || effectiveFilters.action || effectiveFilters.resourceType ||
    effectiveFilters.operatorId || effectiveFilters.resourceId || effectiveFilters.actorUserId || effectiveFilters.targetUserId ||
    effectiveFilters.clientSource || effectiveFilters.authProvider || effectiveFilters.requestId ||
    effectiveFilters.keyword || effectiveFilters.dateFrom || effectiveFilters.dateTo,
  );
  const tabs = [
    ...(canViewAudit
      ? [
          { value: "management" as const, label: "管理操作", icon: ClipboardList },
          { value: "system" as const, label: "系统事件", icon: ServerCog },
        ]
      : []),
    ...(canViewSecurity
      ? [{ value: "user-security" as const, label: "用户安全", icon: ShieldAlert }]
      : []),
  ];

  // ── Render ──
  if (!canViewAudit && !canViewSecurity) {
    return (
      <ManagementPage>
        <Card className="flex flex-col items-center gap-3 px-5 py-16 text-center">
          <ShieldAlert className="h-9 w-9 text-muted-foreground" />
          <p className="text-sm font-medium">当前角色没有日志读取权限</p>
        </Card>
      </ManagementPage>
    );
  }

  return (
    <ManagementPage className="space-y-5">
      <ManagementPageHeader
        icon={<ClipboardList className="h-5 w-5" />}
        title="审计日志"
        description="将管理操作、用户安全与系统事件分开追溯；敏感详情读取会再次留痕。"
        actions={
          <Button
            variant="secondary"
            size="sm"
            disabled={effectiveTab === "user-security" ? securityEvents.isFetching : logs.isFetching}
            onClick={() => effectiveTab === "user-security" ? securityEvents.refetch() : logs.refetch()}
          >
            <RefreshCw
              className={cn(
                "h-4 w-4",
                (effectiveTab === "user-security" ? securityEvents.isFetching : logs.isFetching) && "animate-spin motion-reduce:animate-none",
              )}
            />
            刷新日志
          </Button>
        }
      />

      <div
        role="tablist"
        aria-label="审计日志分类"
        className="flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-border/70 bg-secondary/35 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={effectiveTab === value}
            onClick={() => {
              setFilters((current) => resetIncompatibleAuditFilters(current, value));
              setActiveTab(value);
              setPage(1);
              setDetailId(null);
              setSecurityDetailId(null);
            }}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              effectiveTab === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* ── Filters ── */}
      <Card className="overflow-hidden rounded-[18px]">
        <div className="flex flex-col gap-3 border-b border-border/70 bg-secondary/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between lg:px-5">
          <div role="group" aria-label="按操作结果筛选" className="flex max-w-full items-center gap-1 self-start overflow-x-auto rounded-xl border border-border/70 bg-secondary/35 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {[
              { value: "", label: "全部记录", icon: ClipboardList },
              { value: "success", label: "操作成功", icon: CheckCircle2 },
              { value: "failed", label: "操作失败", icon: XCircle },
              ...(effectiveTab === "user-security"
                ? [{ value: "blocked", label: "安全拦截", icon: ShieldAlert }]
                : []),
            ].map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={filters.status === value}
                onClick={() => handleFilterChange({ status: value })}
                className={cn(
                  "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-2 sm:px-3",
                  filters.status === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5" />只读追溯 · 默认近 183 天
          </span>
        </div>
        <div className="border-b border-border/70 px-4 py-3.5 lg:px-5">
          <AuditLogFilters
            filters={effectiveFilters}
            logDomain={effectiveTab}
            onFilterChange={handleFilterChange}
            onReset={handleReset}
          />
        </div>

        {effectiveTab === "user-security" ? (
          <UserSecurityEventTable
            data={securityEvents.data}
            isLoading={securityEvents.isLoading}
            isFetching={securityEvents.isFetching}
            error={securityEvents.error}
            page={page}
            pageSize={pageSize}
            totalPages={securityEvents.data?.total_pages ?? 1}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            onOpenDetail={openSecurityDetail}
          />
        ) : (
          <AuditLogList
            data={logs.data}
            isLoading={logs.isLoading}
            isError={logs.isError}
            isFetching={logs.isFetching}
            error={logs.error}
            page={page}
            pageSize={pageSize}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            totalPages={logs.data?.total_pages ?? 1}
            onPageChange={setPage}
            onOpenDetail={openDetail}
            onRefresh={() => logs.refetch()}
            onReset={handleReset}
            hasFilters={hasFilters}
          />
        )}
      </Card>

      {/* ── Detail Drawer ── */}
      <AuditLogDrawer detailId={detailId} onClose={closeDetail} />
      <UserSecurityEventDrawer
        detailId={securityDetailId}
        onClose={() => setSecurityDetailId(null)}
      />
    </ManagementPage>
  );
}
