import { describe, expect, it } from "vitest";
import { isAccountTabNavigation, resolveShellReturnLink } from "./shell-return-link";

describe("shell return link", () => {
  it("preserves the external return target only for account tab navigation", () => {
    expect(isAccountTabNavigation("/account", "/account/settings")).toBe(true);
    expect(isAccountTabNavigation("/account/settings", "/account")).toBe(true);
    expect(isAccountTabNavigation("/dashboard", "/account")).toBe(false);
    expect(isAccountTabNavigation("/account", "/questions")).toBe(false);
    expect(isAccountTabNavigation("/account/login", "/account")).toBe(false);
  });
  it("returns to the actual internal route and names the dashboard only when it was the source", () => {
    expect(resolveShellReturnLink("/dashboard", "/mistakes")).toEqual({ href: "/dashboard", label: "返回首页" });
    expect(resolveShellReturnLink("/practice", "/mistakes")).toEqual({ href: "/practice", label: "返回练习" });
    expect(resolveShellReturnLink("/questions/42", "/mistakes")).toEqual({ href: "/questions/42", label: "返回上一页" });
  });

  it("does not add a return link on direct entry, the current route, the dashboard, or login", () => {
    expect(resolveShellReturnLink(null, "/mistakes")).toBeNull();
    expect(resolveShellReturnLink("/mistakes", "/mistakes")).toBeNull();
    expect(resolveShellReturnLink("/login", "/dashboard")).toBeNull();
    expect(resolveShellReturnLink("/mistakes", "/dashboard")).toBeNull();
    expect(resolveShellReturnLink("/dashboard", "/login")).toBeNull();
  });
});
