import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { UserSecurityEvent } from "@/lib/api/types";
import { sessionRefreshReason } from "./session-refresh-reasons";
import { UserSecurityEventTable } from "./user-security-events";

const event: UserSecurityEvent = {
  id: 12, action: "user.session.refresh_failed", reason_code: "cookie_missing",
  actor_type: "anonymous", actor_user_id: null, actor_label: null, target_user_id: null, target_label: null,
  severity: "low", status: "failed", client_source: "web", auth_provider: "refresh",
  request_id: "request-12", ip: null, occurred_at: "2026-12-27T00:20:00Z", created_at: "2026-12-27T00:20:00Z",
  error_message: null, detail_summary: null,
};

describe("session refresh failure explanations", () => {
  it("explains ambiguous historical missing-cookie events without declaring them harmless", () => {
    const reason = sessionRefreshReason(event)!;
    expect(reason.label).toBe("未携带刷新 Cookie");
    expect(reason.description).toContain("无法判定登录故障");
    expect(reason.description).toContain("登录后刷新即掉线");
    expect(sessionRefreshReason({ ...event, reason_code: "token_invalid" })!.label).toContain("无效或过期");
  });

  it("leaves unknown reasons and other actions to their existing display", () => {
    expect(sessionRefreshReason({ ...event, reason_code: "future_reason" })).toBeNull();
    expect(sessionRefreshReason({ ...event, action: "user.auth.failed" })).toBeNull();
  });

  it("keeps historical failure status, action and raw reason visible alongside the explanation", () => {
    const markup = renderToStaticMarkup(createElement(UserSecurityEventTable, {
      data: { items: [event], total: 1, page: 1, page_size: 20, total_pages: 1 },
      isLoading: false, isFetching: false, error: null, page: 1, pageSize: 20, totalPages: 1,
      onPageChange: vi.fn(), onPageSizeChange: vi.fn(), onOpenDetail: vi.fn(),
    }));
    expect(markup).toContain("用户会话续期失败");
    expect(markup).toContain("cookie_missing");
    expect(markup).toContain("未携带刷新 Cookie");
    expect(markup).toContain(">失败</span>");
  });
});
