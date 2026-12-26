import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AccountSettingsPage from "./page";
import AccountLayout from "../layout";

const harness = vi.hoisted(() => ({
  request: vi.fn(),
  identities: [] as {
    id: number;
    provider: string;
    masked_subject: string;
    verified: boolean;
  }[],
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/account/settings",
  useRouter: () => ({ replace: vi.fn() }),
}));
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

function renderSettingsPage() {
  return renderToStaticMarkup(
    createElement(AccountLayout, null, createElement(AccountSettingsPage)),
  );
}

describe("Web identity management", () => {
  it("uses the shared mini association surface independently of website OAuth", () => {
    const markup = renderSettingsPage();

    expect(markup).toContain("设置密码");
    expect(markup).not.toContain("敏感操作验证");
    expect(markup).not.toContain("验证当前邮箱");
    expect(markup).not.toContain("验证 GitHub");
    expect(markup).toContain("绑定邮箱");
    expect(markup).toContain("绑定 GitHub");
    expect(markup).toContain("微信小程序账号");
    expect(markup).toContain("网页与小程序共享同一份学习记录");
    expect(markup).toContain("正在读取关联状态");
    expect(markup).not.toContain("微信网页绑定暂未开放");
  });

  it("groups both WeChat channels and prevents removing the only login method", () => {
    harness.identities = [
      { id: 3, provider: "wechat", masked_subject: "wx***", verified: true },
      { id: 4, provider: "wechat_web", masked_subject: "web***", verified: true },
    ];
    const markup = renderSettingsPage();
    expect(markup).toContain('title="至少需要保留一种登录方式，请先连接其他方式"');
    expect(markup).toContain("唯一登录方式，暂不可移除");
    expect(markup).not.toContain("至少需要保留一种登录方式。</p>");
    expect(markup.match(/>解除微信登录<\/button>/g)).toHaveLength(1);
    expect(markup).not.toContain("绑定微信账号");
  });

  it("offers change and removal for an existing password without a duplicate settings panel", () => {
    harness.identities = [
      { id: 1, provider: "email", masked_subject: "l***@example.com", verified: true },
      { id: 2, provider: "password", masked_subject: "learner", verified: true },
    ];
    const markup = renderSettingsPage();
    expect(markup).toContain("修改密码");
    expect(markup).toContain("删除密码");
    expect(markup).not.toContain("设置密码");
    expect(markup).not.toContain("当前密码");
    expect(markup).not.toContain("忘记密码");
  });

  it("still displays an existing WeChat identity without a new binding action", () => {
    harness.identities = [{ id: 3, provider: "wechat", masked_subject: "wx***", verified: true }];

    const markup = renderSettingsPage();

    expect(markup).toContain("微信");
    expect(markup).not.toMatch(/绑定微信|小程序确认/);
  });
});
