import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AccountPasswordDialog } from "./account-password-dialog";

vi.mock("@/components/ui/dialog", async () => {
  const { createElement: h } = await import("react");
  const Box = ({ children }: { children?: unknown }) => h("div", null, children as never);
  return {
    Dialog: Box,
    DialogContent: Box,
    DialogDescription: ({ children }: { children?: unknown }) => h("p", null, children as never),
    DialogTitle: ({ children }: { children?: unknown }) => h("h2", null, children as never),
  };
});

function renderDialog(hasPassword: boolean, newPassword = "abcdefgh") {
  return renderToStaticMarkup(
    createElement(AccountPasswordDialog, {
      hasPassword,
      busy: false,
      error: "",
      passwordOpen: true,
      onPasswordOpenChange: vi.fn(),
      openPassword: vi.fn(),
      newPassword,
      setNewPassword: vi.fn(),
      submitPassword: vi.fn(),
    }),
  );
}

describe("AccountPasswordDialog first-time password setup", () => {
  it("shows only the new password field without a login account or generation notice", () => {
    const markup = renderDialog(false);
    const inputs = markup.match(/<input\b/g) ?? [];

    expect(inputs).toHaveLength(1);
    expect(markup).toContain("设置密码");
    expect(markup).not.toContain("登录账号");
    expect(markup).not.toContain("用户名");
    expect(markup).not.toContain("生成");
    expect(markup).not.toContain("系统将");
    expect(markup).not.toContain("autoComplete=\"username\"");
    expect(markup).not.toContain("autocomplete=\"username\"");
    expect(markup).toMatch(/minlength="8"/i);
  });

  it("shows only the relaxed Unicode length and byte requirements", () => {
    const markup = renderDialog(false);

    expect(markup).toContain("至少 8 个字符");
    expect(markup).toContain("不超过 72 字节");
    expect(markup).not.toContain("至少 12 位");
    expect(markup).not.toContain("大写字母");
    expect(markup).not.toContain("小写字母");
    expect(markup).not.toContain("数字");
  });

  it("keeps a simple re-login explanation without promising extra steps", () => {
    const setupMarkup = renderDialog(false);
    expect(setupMarkup).toContain("设置后需重新登录，仍可使用原有登录方式");

    const changeMarkup = renderDialog(true);
    expect(changeMarkup).toContain("修改密码");
    expect(changeMarkup).toContain("更新成功后需重新登录");
    expect(changeMarkup).not.toContain("登录账号");
    expect(changeMarkup).not.toContain("生成");
  });
});
