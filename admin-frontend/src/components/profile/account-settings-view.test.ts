import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { UserIdentity } from "@/lib/api/types";
import { AccountSettingsContent } from "./account-settings-view";
import type { AccountSettingsController } from "./use-account-settings-controller";

vi.mock("./user-mini-binding", () => ({ UserMiniBinding: () => null }));
vi.mock("./account-password-dialog", () => ({ AccountPasswordDialog: () => null }));
vi.mock("./mini-binding-captcha-dialog", () => ({ MiniBindingCaptchaDialog: () => null }));

const credential: UserIdentity = {
  id: 1, provider: "password", namespace: "user", masked_subject: "learner-account", verified: true,
};
const email: UserIdentity = {
  id: 2, provider: "email", namespace: "user", masked_subject: "u***@example.test", verified: true,
};

function render(identities: UserIdentity[]) {
  const controller = {
    user: { email: "user@example.test", identities },
    loginIdentities: identities,
    passwordIdentity: identities.find(identity => identity.provider === "password"),
    emailIdentity: identities.find(identity => identity.provider === "email"),
    canUnlink: identities.length > 1,
    busy: false, error: "", message: "", emailBindOpen: false, passwordOpen: false,
    wechatToUnlink: null, captchaOpen: false,
  } as AccountSettingsController;
  return renderToStaticMarkup(createElement(AccountSettingsContent, controller));
}

describe("learner security login identities", () => {
  it("keeps the login account visible with the standalone credential actions", () => {
    const markup = render([credential, email]);
    const sections = markup.match(/<section\b[\s\S]*?<\/section>/g)!;
    const credentialSection = sections.find(section => section.includes("登录密码"))!;
    expect(credentialSection).toContain("登录账号：");
    expect(credentialSection).toContain("learner-account");
    expect(credentialSection).toContain("修改密码");
    const connectedSection = sections.find(section => section.includes(">登录方式</h2>"))!;
    expect(connectedSection).toContain("1 种");
    expect(connectedSection.match(/<article\b/g)).toHaveLength(1);
    expect(connectedSection).not.toContain("learner-account");
  });

  it("does not leave an empty list for an account using only credential login", () => {
    const markup = render([credential]);
    expect(markup).not.toContain(">登录方式</h2>");
    expect(markup).toContain("learner-account");
    expect(markup).toContain("这是唯一登录方式");
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>删除密码<\/button>/);
  });

  it("shows the generated password login alias so it never becomes mysterious", () => {
    const generatedPassword: UserIdentity = {
      ...credential,
      masked_subject: "mg-generated12",
    };
    const markup = render([generatedPassword, email]);
    const sections = markup.match(/<section\b[\s\S]*?<\/section>/g)!;
    const credentialSection = sections.find(section => section.includes("登录密码"))!;

    expect(credentialSection).toContain("登录账号：");
    expect(credentialSection).toContain("mg-generated12");
  });

  it("keeps credential setup available without displaying a nonexistent login account", () => {
    const markup = render([email]);
    expect(markup).not.toContain("登录账号：");
    expect(markup).toContain("设置密码");
    expect(markup).toContain("1 种");
  });
});
