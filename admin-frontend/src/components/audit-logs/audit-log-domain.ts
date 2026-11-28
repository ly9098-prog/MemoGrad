import type { AuditLogFiltersState } from "./audit-log-filters";

export type AuditLogTab = "management" | "system" | "user-security";

export function actionMatchesAuditTab(action: string, tab: AuditLogTab): boolean {
  if (!action) return true;
  if (tab === "user-security") {
    return action.startsWith("user.") && !action.startsWith("user_security.");
  }
  if (tab === "system") return action.startsWith("system.");
  return !action.startsWith("system.") && !action.startsWith("user.");
}

export function resetIncompatibleAuditFilters(
  filters: AuditLogFiltersState,
  tab: AuditLogTab,
): AuditLogFiltersState {
  const next = { ...filters };

  if (tab !== "user-security") {
    next.actorUserId = "";
    next.targetUserId = "";
    next.clientSource = "";
    next.authProvider = "";
    next.requestId = "";
  }
  if (tab !== "management") {
    next.operatorId = "";
    next.resourceId = "";
    next.resourceType = "";
  }
  if (tab !== "user-security" && next.status === "blocked") {
    next.status = "";
  }
  if (next.action && !actionMatchesAuditTab(next.action, tab)) {
    next.action = "";
  }
  return next;
}
