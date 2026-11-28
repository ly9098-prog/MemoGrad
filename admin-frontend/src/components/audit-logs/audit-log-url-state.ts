"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { AuditLogFiltersState } from "./audit-log-filters";
import { actionMatchesAuditTab, type AuditLogTab } from "./audit-log-domain";

export type { AuditLogTab } from "./audit-log-domain";

export const EMPTY_AUDIT_FILTERS: AuditLogFiltersState = {
  keyword: "",
  debouncedKeyword: "",
  severity: "",
  status: "",
  action: "",
  resourceType: "",
  operatorId: "",
  resourceId: "",
  actorUserId: "",
  targetUserId: "",
  clientSource: "",
  authProvider: "",
  requestId: "",
  dateFrom: "",
  dateTo: "",
};

export function resolveEffectiveAuditTab(
  tab: AuditLogTab,
  canViewAudit: boolean,
  canViewSecurity: boolean,
): AuditLogTab {
  if (!canViewAudit) {
    return canViewSecurity ? "user-security" : "management";
  }
  if (!canViewSecurity && tab === "user-security") {
    return "management";
  }
  return tab;
}

export function parseAuditLogUrlState(searchParams: URLSearchParams) {
  const tabValue = searchParams.get("tab");
  const tab: AuditLogTab = tabValue === "system" || tabValue === "user-security"
    ? tabValue
    : "management";
  const keyword = (searchParams.get("keyword") ?? "").slice(0, 200);
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const requestedPageSize = Number(searchParams.get("pageSize")) || 20;
  const pageSize = [10, 20, 50, 100].includes(requestedPageSize)
    ? requestedPageSize
    : 20;
  const action = searchParams.get("action") ?? "";
  const status = searchParams.get("status") ?? "";
  return {
    tab,
    page,
    pageSize,
    filters: {
      ...EMPTY_AUDIT_FILTERS,
      keyword,
      debouncedKeyword: keyword,
      severity: searchParams.get("severity") ?? "",
      status: tab !== "user-security" && status === "blocked" ? "" : status,
      action: actionMatchesAuditTab(action, tab) ? action : "",
      resourceType: tab === "management" ? searchParams.get("resourceType") ?? "" : "",
      operatorId: tab === "management" ? normalizeNumericId(searchParams.get("operatorId")) : "",
      resourceId: tab === "management" ? searchParams.get("resourceId") ?? "" : "",
      actorUserId: tab === "user-security" ? normalizeNumericId(searchParams.get("actorUserId")) : "",
      targetUserId: tab === "user-security" ? normalizeNumericId(searchParams.get("targetUserId")) : "",
      clientSource: tab === "user-security" ? searchParams.get("clientSource") ?? "" : "",
      authProvider: tab === "user-security" ? searchParams.get("authProvider") ?? "" : "",
      requestId: tab === "user-security" ? searchParams.get("requestId") ?? "" : "",
      dateFrom: searchParams.get("dateFrom") ?? "",
      dateTo: searchParams.get("dateTo") ?? "",
    },
  };
}

function normalizeNumericId(value: string | null): string {
  return (value ?? "").replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 15);
}

export function buildAuditLogSearch(
  tab: AuditLogTab,
  filters: AuditLogFiltersState,
  page: number,
  pageSize: number,
) {
  const query = new URLSearchParams();
  if (tab !== "management") query.set("tab", tab);
  if (filters.debouncedKeyword) query.set("keyword", filters.debouncedKeyword);
  if (filters.severity) query.set("severity", filters.severity);
  if (filters.status) query.set("status", filters.status);
  if (filters.action && actionMatchesAuditTab(filters.action, tab)) query.set("action", filters.action);
  if (tab === "management" && filters.resourceType) query.set("resourceType", filters.resourceType);
  if (tab === "management" && filters.operatorId) query.set("operatorId", filters.operatorId);
  if (tab === "management" && filters.resourceId) query.set("resourceId", filters.resourceId);
  if (tab === "user-security" && filters.actorUserId) query.set("actorUserId", filters.actorUserId);
  if (tab === "user-security" && filters.targetUserId) query.set("targetUserId", filters.targetUserId);
  if (tab === "user-security" && filters.clientSource) query.set("clientSource", filters.clientSource);
  if (tab === "user-security" && filters.authProvider) query.set("authProvider", filters.authProvider);
  if (tab === "user-security" && filters.requestId) query.set("requestId", filters.requestId);
  if (filters.dateFrom) query.set("dateFrom", filters.dateFrom);
  if (filters.dateTo) query.set("dateTo", filters.dateTo);
  if (page > 1) query.set("page", String(page));
  if (pageSize !== 20) query.set("pageSize", String(pageSize));
  const suffix = query.toString();
  return suffix ? `?${suffix}` : "";
}

export function useAuditLogUrlSync(
  tab: AuditLogTab,
  filters: AuditLogFiltersState,
  page: number,
  pageSize: number,
) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/audit-logs${buildAuditLogSearch(tab, filters, page, pageSize)}`, {
      scroll: false,
    });
  }, [router, tab, filters, page, pageSize]);
}
