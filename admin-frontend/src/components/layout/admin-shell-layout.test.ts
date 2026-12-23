import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ManagementPage } from "../admin/management-ui";

const stylesheet = readFileSync(new URL("./navigation.module.css", import.meta.url), "utf8");
const shell = readFileSync(new URL("./admin-shell.tsx", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("../../app/(admin)/dashboard/components/admin-dashboard.tsx", import.meta.url), "utf8");
const workspace = stylesheet.match(/\.workspace\s*\{([^}]+)\}/)?.[1] ?? "";

describe("admin workspace layout contract", () => {
  it("does not leave a capped dashboard column beside unused right space", () => {
    const root = dashboard.match(/<ManagementPage\s+className="([^"]*)"/)?.[1];
    expect(root).toBeDefined();
    expect(root).not.toContain("max-w-");
    expect(root).not.toContain("mx-auto");
  });
  it("joins the sidebar without a floating panel gutter or shadow", () => {
    expect(workspace).toMatch(/margin:\s*0;/);
    expect(workspace).toMatch(/border:\s*0;/);
    expect(workspace).toMatch(/border-radius:\s*0;/);
    expect(workspace).not.toContain("box-shadow");
  });

  it("lets the workspace and its children use the available width", () => {
    expect(workspace).toMatch(/min-width:\s*0;/);
    expect(shell).toContain("[&>*]:min-w-0 [&>*]:w-full");
    expect(shell).not.toContain("[&>*]:mx-auto");
    expect(shell).not.toContain("[&>*]:max-w-");
  });

  it("rounds only the sidebar join, never the outer right workspace edge", () => {
    const desktop = stylesheet.slice(stylesheet.indexOf("@media (min-width: 1024px)"));
    expect(desktop).toMatch(/\.workspace\s*\{\s*border-radius:\s*28px 0 0 0;/);
    expect(stylesheet).not.toContain("border-radius: 28px 28px 0 0");
  });

  it("keeps reduced motion support and the focused editor padding exception", () => {
    expect(stylesheet).toContain("@media (prefers-reduced-motion: reduce)");
    expect(shell).toMatch(/isFocusedFormulaEditor\s*\? \"p-0\"/);
  });

  it("offers a return-home link on every route except the shared dashboard", () => {
    expect(shell).toContain("const showHomeReturn = pathname !== DASHBOARD_PATH;");
    expect(shell).toContain("href={DASHBOARD_PATH}");
    expect(shell).toContain("返回首页");
    expect(stylesheet).toContain(".homeReturnBar");
    expect(stylesheet).toContain(".homeReturnLink");
  });

  it("keeps the return-home bar clear of page headers and full-bleed workspaces", () => {
    expect(shell).toContain('const homeReturnLayout = pathname === "/practice"');
    expect(shell).toContain("data-home-return-layout={homeReturnLayout}");
    expect(stylesheet).toContain("margin: 8px 0 32px;");
    expect(stylesheet).toContain('.workspace[data-home-return-layout="practice"] > .homeReturnBar');
    expect(stylesheet).toContain("padding: 24px clamp(32px, 5vw, 80px) 16px;");
  });

  it("does not reintroduce a centered width cap inside shared management pages", () => {
    const page = ManagementPage({ children: null });
    expect(page.props.className).toContain("min-w-0 w-full");
    expect(page.props.className).not.toContain("mx-auto");
    expect(page.props.className).not.toContain("max-w-");
  });
});
