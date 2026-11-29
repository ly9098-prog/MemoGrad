import { describe, expect, it } from "vitest";
import {
  buildAuditLogSearch,
  parseAuditLogUrlState,
  resolveEffectiveAuditTab,
} from "./audit-log-url-state";

describe("audit log URL state", () => {
  it("restores the tab, committed filters and bounded pagination", () => {
    const state = parseAuditLogUrlState(new URLSearchParams(
      "tab=user-security&keyword=login&status=blocked&action=user.auth.failed&resourceType=role&page=3&pageSize=50",
    ));
    expect(state.tab).toBe("user-security");
    expect(state.filters.keyword).toBe("login");
    expect(state.filters.status).toBe("blocked");
    expect(state.filters.resourceType).toBe("");
    expect(state.page).toBe(3);
    expect(state.pageSize).toBe(50);
  });

  it("omits defaults and tab-inapplicable resource filters", () => {
    expect(buildAuditLogSearch("management", {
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
    }, 1, 20)).toBe("");
    expect(buildAuditLogSearch("user-security", {
      keyword: "otp",
      debouncedKeyword: "otp",
      severity: "",
      status: "",
      action: "",
      resourceType: "app_user",
      operatorId: "",
      resourceId: "",
      actorUserId: "",
      targetUserId: "",
      clientSource: "",
      authProvider: "",
      requestId: "",
      dateFrom: "",
      dateTo: "",
    }, 1, 20)).toBe("?tab=user-security&keyword=otp");
  });

  it("falls back to the only readable log domain", () => {
    expect(resolveEffectiveAuditTab("management", true, true)).toBe("management");
    expect(resolveEffectiveAuditTab("user-security", true, false)).toBe("management");
    expect(resolveEffectiveAuditTab("management", false, true)).toBe("user-security");
    expect(resolveEffectiveAuditTab("system", false, false)).toBe("management");
  });

  it("round-trips exact security filters and drops them outside their tab", () => {
    const search = buildAuditLogSearch("user-security", {
      keyword: "",
      debouncedKeyword: "",
      severity: "",
      status: "",
      action: "user.auth.failed",
      resourceType: "ignored",
      operatorId: "9",
      resourceId: "ignored",
      actorUserId: "12",
      targetUserId: "34",
      clientSource: "web",
      authProvider: "email",
      requestId: "req-1",
      dateFrom: "",
      dateTo: "",
    }, 1, 20);
    expect(search).toBe("?tab=user-security&action=user.auth.failed&actorUserId=12&targetUserId=34&clientSource=web&authProvider=email&requestId=req-1");
    const parsed = parseAuditLogUrlState(new URLSearchParams(search));
    expect(parsed.filters).toMatchObject({
      actorUserId: "12",
      targetUserId: "34",
      clientSource: "web",
      authProvider: "email",
      requestId: "req-1",
      operatorId: "",
      resourceId: "",
    });
    expect(buildAuditLogSearch("management", parsed.filters, 1, 20)).toBe("");
  });
});
