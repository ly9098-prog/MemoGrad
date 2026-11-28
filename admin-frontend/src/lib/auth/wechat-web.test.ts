import { describe, expect, it } from "vitest";
import type { UserIdentity } from "@/lib/api/types";
import { groupedLoginIdentities, isWechatIdentity, WECHAT_AUTH_ERRORS } from "./wechat-web";

function identity(id: number, provider: string): UserIdentity {
  return { id, provider, namespace: "fixture", masked_subject: "***", verified: true };
}

describe("WeChat login methods", () => {
  it("treats website and miniprogram channels as one removable login method", () => {
    const mini = identity(1, "wechat");
    const web = identity(2, "wechat_web");
    const email = identity(3, "email");
    expect(groupedLoginIdentities([mini, web])).toEqual([web]);
    expect(groupedLoginIdentities([mini, email, web])).toEqual([email, web]);
    expect(groupedLoginIdentities([mini, email])).toEqual([mini, email]);
  });

  it("keeps unrelated identity methods separate", () => {
    expect(isWechatIdentity(identity(1, "github"))).toBe(false);
    expect(groupedLoginIdentities([])).toEqual([]);
  });

  it("explains old-account recovery and prevents promising automatic record merging", () => {
    expect(WECHAT_AUTH_ERRORS.wechat_not_linked).toContain("小程序");
    expect(WECHAT_AUTH_ERRORS.wechat_identity_conflict).toContain("不会自动合并");
    expect(WECHAT_AUTH_ERRORS.wechat_identity_conflict).toContain("退出当前账号");
  });
});
