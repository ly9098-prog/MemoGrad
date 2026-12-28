import { describe, expect, it } from "vitest";
import { adminRoutes } from "./routes";
import { canViewRoute, firstViewableAdminRoute } from "./route-access";

function route(href: string) {
  const match = adminRoutes.find((item) => item.href === href);
  if (!match) throw new Error(`missing route: ${href}`);
  return match;
}

describe("admin route access", () => {
  it("requires the route's concrete permission for regular administrators", () => {
    expect(canViewRoute(route("/system/tasks"), ["import:read"], false)).toBe(true);
    expect(canViewRoute(route("/system/tasks"), ["question:read"], false)).toBe(false);
  });

  it("supports either permission for routes with alternatives", () => {
    expect(canViewRoute(route("/audit-logs"), ["user-security:read"], false)).toBe(true);
    expect(canViewRoute(route("/audit-logs"), ["audit:read"], false)).toBe(true);
    expect(canViewRoute(route("/audit-logs"), ["question:read"], false)).toBe(false);
  });

  it("keeps super-admin-only routes closed even when the permission is granted", () => {
    expect(canViewRoute(route("/roles"), ["role:read"], false)).toBe(false);
    expect(canViewRoute(route("/roles"), ["role:read"], true)).toBe(true);
  });

  it("chooses the first readable admin route as a redirect fallback", () => {
    expect(firstViewableAdminRoute(adminRoutes, ["question:read"], false)?.href).toBe("/profile");
    expect(firstViewableAdminRoute(adminRoutes, [], false)?.href).toBe("/profile");
  });
});
