import { hasPermission } from "@/lib/permissions/permissions";
import type { AdminRoute } from "@/lib/routes";

export function canViewRoute(
  route: AdminRoute,
  permissions: string[],
  isSuperAdmin: boolean,
): boolean {
  if (route.superAdminOnly && !isSuperAdmin) return false;
  if (route.anyPermission) {
    return isSuperAdmin
      || route.anyPermission.some((permission) => hasPermission(permissions, permission));
  }
  return isSuperAdmin
    || hasPermission(permissions, route.permission);
}

export function firstViewableAdminRoute(
  routes: AdminRoute[],
  permissions: string[],
  isSuperAdmin: boolean,
): AdminRoute | null {
  return routes.find((route) => canViewRoute(route, permissions, isSuperAdmin)) ?? null;
}
