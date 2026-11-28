"use client";

import { useEffect, useRef } from "react";
import { ListFilter, RotateCcw } from "lucide-react";
import { DirectorySearch, FilterChip, useDirectorySearchShortcut } from "@/components/admin/directory-controls";
import { Button } from "@/components/ui/button";
import { CustomSelect, type SelectOption } from "@/components/ui/custom-select";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { Input } from "@/components/ui/input";
import {
  ACTION_LABELS,
  AUTH_PROVIDER_LABELS,
  CLIENT_SOURCE_LABELS,
  RESOURCE_TYPE_LABELS,
  SEVERITY_LABELS,
  STATUS_LABELS,
} from "./action-labels";
import { actionMatchesAuditTab, type AuditLogTab } from "./audit-log-domain";

const SEVERITY_OPTIONS: SelectOption[] = [
  { value: "", label: "全部级别" },
  ...Object.entries(SEVERITY_LABELS).map(([value, label]) => ({ value, label })),
];
const RESOURCE_OPTIONS: SelectOption[] = [
  { value: "", label: "全部资源" },
  ...Object.entries(RESOURCE_TYPE_LABELS).map(([value, label]) => ({ value, label, suffix: value })),
];
const CLIENT_SOURCE_OPTIONS: SelectOption[] = [
  { value: "", label: "全部来源" },
  ...Object.entries(CLIENT_SOURCE_LABELS).map(([value, label]) => ({ value, label })),
];
const AUTH_PROVIDER_OPTIONS: SelectOption[] = [
  { value: "", label: "全部认证方式" },
  ...Object.entries(AUTH_PROVIDER_LABELS).map(([value, label]) => ({ value, label })),
];

export type AuditLogFiltersState = {
  keyword: string;
  debouncedKeyword: string;
  severity: string;
  status: string;
  action: string;
  resourceType: string;
  operatorId: string;
  resourceId: string;
  actorUserId: string;
  targetUserId: string;
  clientSource: string;
  authProvider: string;
  requestId: string;
  dateFrom: string;
  dateTo: string;
};

export type AuditLogFiltersProps = {
  filters: AuditLogFiltersState;
  logDomain: AuditLogTab;
  onFilterChange: (patch: Partial<AuditLogFiltersState>) => void;
  onReset: () => void;
};

function numericFilterValue(value: string, maxLength = 15): string {
  return value.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, maxLength);
}

export function AuditLogFilters({
  filters,
  logDomain,
  onFilterChange,
  onReset,
}: AuditLogFiltersProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  useDirectorySearchShortcut(searchRef);
  const {
    keyword,
    debouncedKeyword,
    action,
    resourceType,
    operatorId,
    resourceId,
    actorUserId,
    targetUserId,
    clientSource,
    authProvider,
    requestId,
    severity,
    status,
    dateFrom,
    dateTo,
  } = filters;

  useEffect(() => {
    if (keyword === debouncedKeyword) return;
    const timer = setTimeout(() => onFilterChange({ debouncedKeyword: keyword }), 300);
    return () => clearTimeout(timer);
  }, [keyword, debouncedKeyword, onFilterChange]);

  const actionOptions: SelectOption[] = [
    { value: "", label: "全部操作" },
    ...Object.entries(ACTION_LABELS)
      .filter(([value]) => actionMatchesAuditTab(value, logDomain))
      .map(([value, label]) => ({ value, label, suffix: value })),
  ];

  const clearKeyword = () => onFilterChange({ keyword: "", debouncedKeyword: "" });
  const chips = [
    keyword && { label: `关键词：${keyword}`, remove: clearKeyword },
    action && { label: `操作：${ACTION_LABELS[action] || action}`, remove: () => onFilterChange({ action: "" }) },
    resourceType && { label: `资源：${RESOURCE_TYPE_LABELS[resourceType] || resourceType}`, remove: () => onFilterChange({ resourceType: "" }) },
    operatorId && { label: `管理员 ID：${operatorId}`, remove: () => onFilterChange({ operatorId: "" }) },
    resourceId && { label: `资源 ID：${resourceId}`, remove: () => onFilterChange({ resourceId: "" }) },
    actorUserId && { label: `操作者 ID：${actorUserId}`, remove: () => onFilterChange({ actorUserId: "" }) },
    targetUserId && { label: `目标用户 ID：${targetUserId}`, remove: () => onFilterChange({ targetUserId: "" }) },
    clientSource && { label: `来源：${CLIENT_SOURCE_LABELS[clientSource] || clientSource}`, remove: () => onFilterChange({ clientSource: "" }) },
    authProvider && { label: `认证：${AUTH_PROVIDER_LABELS[authProvider] || authProvider}`, remove: () => onFilterChange({ authProvider: "" }) },
    requestId && { label: `请求关联：${requestId}`, remove: () => onFilterChange({ requestId: "" }) },
    severity && { label: `级别：${SEVERITY_LABELS[severity] || severity}`, remove: () => onFilterChange({ severity: "" }) },
    status && { label: `结果：${STATUS_LABELS[status] || status}`, remove: () => onFilterChange({ status: "" }) },
    (dateFrom || dateTo) && { label: `日期：${dateFrom || "不限"} — ${dateTo || "不限"}`, remove: () => onFilterChange({ dateFrom: "", dateTo: "" }) },
  ].filter((chip): chip is { label: string; remove: () => void } => Boolean(chip));

  return (
    <div className="@container/audit-filters space-y-3">
      <div
        role="group"
        aria-label="审计日志筛选"
        className="grid grid-cols-2 items-center gap-3 @[48rem]/audit-filters:grid-cols-3 @[80rem]/audit-filters:grid-cols-6"
      >
        <div className="col-span-2 min-w-0 @[48rem]/audit-filters:col-span-2 @[80rem]/audit-filters:col-span-2 [&>div]:max-w-none">
          <DirectorySearch
            inputRef={searchRef}
            label="搜索审计日志"
            placeholder="输入操作、资源、操作人或资源 ID"
            value={keyword}
            onChange={(value) => value ? onFilterChange({ keyword: value.slice(0, 200) }) : clearKeyword()}
            onClear={clearKeyword}
          />
        </div>
        <div className="col-span-2 min-w-0 @[48rem]/audit-filters:col-span-1">
          <CustomSelect
            aria-label="筛选操作类型"
            value={action}
            onChange={(value) => onFilterChange({ action: value })}
            options={actionOptions}
            searchable
            searchPlaceholder="输入操作名称或标识"
            className="h-10 w-full bg-card text-xs [&>span[title]]:hidden"
          />
        </div>
        {logDomain === "management" ? (
          <>
            <Input
              aria-label="管理员 ID"
              inputMode="numeric"
              value={operatorId}
              onChange={(event) => onFilterChange({ operatorId: numericFilterValue(event.target.value) })}
              placeholder="管理员 ID"
              className="h-10 bg-card text-xs"
            />
            <Input
              aria-label="资源 ID"
              value={resourceId}
              onChange={(event) => onFilterChange({ resourceId: event.target.value.slice(0, 128) })}
              placeholder="资源 ID"
              className="h-10 bg-card text-xs"
            />
            <CustomSelect
              aria-label="筛选资源类型"
              value={resourceType}
              onChange={(value) => onFilterChange({ resourceType: value })}
              options={RESOURCE_OPTIONS}
              searchable
              searchPlaceholder="输入资源名称或标识"
              className="h-10 min-w-0 w-full bg-card text-xs [&>span[title]]:hidden"
            />
          </>
        ) : null}
        {logDomain === "user-security" ? (
          <>
            <Input
              aria-label="操作者用户 ID"
              inputMode="numeric"
              value={actorUserId}
              onChange={(event) => onFilterChange({ actorUserId: numericFilterValue(event.target.value) })}
              placeholder="操作者用户 ID"
              className="h-10 bg-card text-xs"
            />
            <Input
              aria-label="目标用户 ID"
              inputMode="numeric"
              value={targetUserId}
              onChange={(event) => onFilterChange({ targetUserId: numericFilterValue(event.target.value) })}
              placeholder="目标用户 ID"
              className="h-10 bg-card text-xs"
            />
            <CustomSelect
              aria-label="筛选客户端来源"
              value={clientSource}
              onChange={(value) => onFilterChange({ clientSource: value })}
              options={CLIENT_SOURCE_OPTIONS}
              className="h-10 w-full bg-card text-xs"
            />
            <CustomSelect
              aria-label="筛选认证方式"
              value={authProvider}
              onChange={(value) => onFilterChange({ authProvider: value })}
              options={AUTH_PROVIDER_OPTIONS}
              className="h-10 w-full bg-card text-xs"
            />
            <Input
              aria-label="请求关联标识"
              value={requestId}
              onChange={(event) => onFilterChange({ requestId: event.target.value.trimStart().slice(0, 64) })}
              placeholder="请求关联标识"
              className="h-10 bg-card font-mono text-xs"
            />
          </>
        ) : null}
        <CustomSelect
          aria-label="筛选日志级别"
          value={severity}
          onChange={(value) => onFilterChange({ severity: value })}
          options={SEVERITY_OPTIONS}
          className="h-10 min-w-0 w-full bg-card text-xs"
        />
        <DateRangePicker
          from={dateFrom}
          to={dateTo}
          dateLabel="操作日期"
          placeholder="选择操作日期范围"
          className="col-span-2 min-w-0 w-full @[48rem]/audit-filters:col-span-1 @[80rem]/audit-filters:col-span-2"
          onChange={({ from, to }) => onFilterChange({ dateFrom: from, dateTo: to })}
        />
        <Button
          variant="ghost"
          size="sm"
          disabled={!chips.length}
          onClick={onReset}
          className="col-span-2 h-10 justify-self-end whitespace-nowrap px-3 text-xs @[48rem]/audit-filters:col-span-1"
        >
          <RotateCcw className="h-3.5 w-3.5" />重置筛选
        </Button>
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground"><ListFilter className="h-3.5 w-3.5" />筛选条件</span>
          {chips.map((chip) => <FilterChip key={chip.label} label={chip.label} onRemove={chip.remove} />)}
        </div>
      )}
    </div>
  );
}
