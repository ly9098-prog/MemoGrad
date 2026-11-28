import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AccountSettingsPage from "./page";

const harness = vi.hoisted(() => ({
  request: vi.fn(),
  identities: [] as {
    id: number;
    provider: string;
    masked_subject: string;
    verified: boolean;
  }[],
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/lib/api/client", () => ({ apiRequest: harness.request }));
vi.mock("@/lib/auth/auth-store", () => ({
  useAuthStore: (select: (state: unknown) => unknown) => select({
    accessMode: "user",
    learnerUser: { id: 7, identities: harness.identities, email: "learner@example.com" },
    accessToken: "fixture-access",
    acceptLearnerLogin: vi.fn(),
    clear: vi.fn(),
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  harness.identities = [];
});

describe("Web identity management", () => {
  it("keeps WeChat binding disabled until server capability is confirmed", () => {
    const markup = renderToStaticMarkup(createElement(AccountSettingsPage));

    expect(markup).toContain("绑定邮箱");
    expect(markup).toContain("绑定 GitHub");
    expect(markup).toContain("绑定微信账号");
    expect(markup).toContain("微信网页绑定暂未开放");
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>绑定微信账号<\/button>/);
    expect(markup).not.toMatch(/绑定码|小程序确认/);
  });

  it("groups both WeChat channels and prevents removing the only login method", () => {
    harness.identities = [
      { id: 3, provider: "wechat", masked_subject: "wx***", verified: true },
      { id: 4, provider: "wechat_web", masked_subject: "web***", verified: true },
    ];
    const markup = renderToStaticMarkup(createElement(AccountSettingsPage));
    expect(markup).toContain("至少需要保留一种登录方式");
    expect(markup.match(/>解绑<\/button>/g)).toHaveLength(1);
    expect(markup).not.toContain("绑定微信账号");
  });

  it("still displays an existing WeChat identity without a new binding action", () => {
    harness.identities = [{ id: 3, provider: "wechat", masked_subject: "wx***", verified: true }];

    const markup = renderToStaticMarkup(createElement(AccountSettingsPage));

    expect(markup).toContain("微信");
    expect(markup).not.toMatch(/绑定微信|小程序确认/);
  });
});
