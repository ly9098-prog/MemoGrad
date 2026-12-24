import { describe, expect, it } from "vitest";
import { resolveShellReturnLink } from "./shell-return-link";

describe("shell return link", () => {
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
