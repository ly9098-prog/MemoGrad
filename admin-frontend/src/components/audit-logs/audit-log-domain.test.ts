import { describe, expect, it } from "vitest";
import {
  actionMatchesAuditTab,
  resetIncompatibleAuditFilters,
} from "./audit-log-domain";
import type { AuditLogFiltersState } from "./audit-log-filters";

const filters: AuditLogFiltersState = {
  keyword: "",
  debouncedKeyword: "",
  severity: "normal",
  status: "blocked",
  action: "user.auth.failed",
  resourceType: "app_user",
  operatorId: "9",
  resourceId: "13",
  actorUserId: "12",
  targetUserId: "34",
  clientSource: "web",
  authProvider: "email",
  requestId: "req-1",
  dateFrom: "",
  dateTo: "",
};

describe("audit log domains", () => {
  it("classifies actions by the tab that can actually query them", () => {
    expect(actionMatchesAuditTab("user.auth.failed", "user-security")).toBe(true);
    expect(actionMatchesAuditTab("user_security.detail_view", "user-security")).toBe(false);
    expect(actionMatchesAuditTab("system.login_failed", "system")).toBe(true);
    expect(actionMatchesAuditTab("question.update", "system")).toBe(false);
    expect(actionMatchesAuditTab("learning.practice_records.view", "management")).toBe(true);
    expect(actionMatchesAuditTab("user.session.logout", "management")).toBe(false);
  });

  it("clears filters that the destination tab cannot consume", () => {
    const management = resetIncompatibleAuditFilters(filters, "management");
    expect(management).toMatchObject({
      action: "",
      status: "",
      actorUserId: "",
      targetUserId: "",
      clientSource: "",
      authProvider: "",
      requestId: "",
      operatorId: "9",
      resourceId: "13",
      resourceType: "app_user",
    });

    const security = resetIncompatibleAuditFilters(filters, "user-security");
    expect(security).toMatchObject({
      action: "user.auth.failed",
      status: "blocked",
      operatorId: "",
      resourceId: "",
      resourceType: "",
      actorUserId: "12",
      targetUserId: "34",
    });
  });
});
