import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AuthUser, LearnerUser } from "@/lib/api/types";
import { PersonalCenter, PersonalCenterDetails, ProfileNameField } from "./personal-center";
import { adminIdentity, learnerIdentity } from "./personal-center-model";

const learner: LearnerUser = {
  id: 7, nickname: "学习用户", email: null, email_verified: false,
  profile_completed: true, is_admin: false, role: "user", role_name: "user",
  permissions: [], identities: [],
};
const admin: AuthUser = {
  id: 3, username: "editor", display_name: "内容编辑", email: "editor@example.com",
  email_verified: true, is_active: false, role_id: 2,
};

describe("shared personal center domain adapters", () => {
  it("only maps facts available to the learner domain", () => {
    const identity = learnerIdentity(learner);
    expect(identity).toMatchObject({
      name: "学习用户", email: null, emailVerified: false,
      accountId: 7, accountType: "学习账号", secondaryText: "用户 7",
      navigation: {
        details: { href: "/account", navigation: "client" },
        security: { href: "/account/settings", navigation: "client" },
      },
      emailAction: { label: "绑定邮箱", target: { href: "/account/settings?bind=email", navigation: "client" } },
    });
    for (const field of ["domain", "createdAt", "lastLogin", "active", "username"]) {
      expect(identity).not.toHaveProperty(field);
    }
    expect(learnerIdentity({ ...learner, nickname: " ", email: "user@example.com" }).name).toBe("user@example.com");
  });

  it("maps both WeChat channels to one display item before rendering", () => {
    const identity = learnerIdentity({ ...learner, identities: [
      { id: 1, provider: "email", namespace: "email", masked_subject: "u***", verified: true },
      { id: 2, provider: "wechat", namespace: "mini", masked_subject: "wx***", verified: true },
      { id: 3, provider: "wechat_web", namespace: "web", masked_subject: "web***", verified: true },
    ] });
    expect(identity.loginMethods?.items.map(({ id, label }) => ({ id, label }))).toEqual([
      { id: 1, label: "邮箱" }, { id: 3, label: "微信" },
    ]);
    expect(identity.loginMethods?.items[1]).not.toHaveProperty("provider");
  });

  it("uses destinations supplied by the adapter throughout the shared view", () => {
    const identity = learnerIdentity(learner);
    identity.navigation.details.href = "/custom/details";
    identity.navigation.security.href = "/custom/security";
    identity.emailAction.target.href = "/custom/email";
    identity.loginMethods!.manage.href = "/custom/methods";
    const markup = renderToStaticMarkup(createElement(PersonalCenter, { identity },
      createElement(PersonalCenterDetails, { identity, editor: "编辑资料" })));
    for (const destination of ["details", "security", "email", "methods"]) {
      expect(markup).toContain(`href="/custom/${destination}"`);
    }
    expect(markup).not.toContain("/account");
  });

  it("preserves the assigned admin role and disabled account state", () => {
    const identity = adminIdentity(admin, "内容管理员");
    expect(identity).toMatchObject({ accountType: "内容管理员", active: false, username: "editor" });
    expect(identity).not.toHaveProperty("loginMethods");
    expect(identity.navigation.security.navigation).toBe("anchor");
    const markup = renderToStaticMarkup(createElement(PersonalCenter, { identity }, "资料区域"));
    expect(markup).toContain("已停用");
    expect(markup).toContain('href="/profile#security"');
    expect(markup).not.toContain("更换头像");
    expect(markup).not.toContain("/account/settings");
  });

  it("reuses the same shell and selected navigation on the user security route", () => {
    const markup = renderToStaticMarkup(createElement(PersonalCenter, {
      identity: learnerIdentity(learner), active: "security",
    }, "安全操作区域"));
    expect(markup).toContain("个人中心");
    expect(markup.match(/<a[^>]*href="\/account\/settings"[^>]*>/)?.[0]).toContain('aria-current="page"');
    expect(markup).toContain("未绑定邮箱");
    expect(markup).not.toContain("加入时间");
    expect(markup).not.toContain("最近登录");
    expect(markup).not.toContain("账号状态");
    expect(markup).not.toContain("/profile");
  });
});

describe("shared name field accessibility", () => {
  it("gives simultaneous instances unique input, label and hint associations", () => {
    const markup = renderToStaticMarkup(createElement("form", null,
      ...["display_name", "nickname"].map((name) => createElement(ProfileNameField, {
        key: name, name, label: name, value: "名称", hint: `${name}提示`, disabled: false,
        onChange: () => {},
      }))));
    const inputs = [...markup.matchAll(/<input\b[^>]*>/g)].map(([input]) => input);
    expect(inputs).toHaveLength(2);
    const inputIds = inputs.map((input) => input.match(/\bid="([^"]+)"/)![1]);
    expect(new Set(inputIds).size).toBe(2);
    inputs.forEach((input, index) => {
      const id = inputIds[index];
      expect(input).toContain(`name="${index === 0 ? "display_name" : "nickname"}"`);
      expect(input).toContain(`aria-labelledby="${id}-label"`);
      expect(input).toContain(`aria-describedby="${id}-hint"`);
      expect(markup).toContain(`for="${id}"`);
      expect(markup).toContain(`id="${id}-label"`);
      expect(markup).toContain(`id="${id}-hint"`);
    });
  });
});
