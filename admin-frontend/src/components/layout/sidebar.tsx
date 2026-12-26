"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { DASHBOARD_PATH } from "@/lib/home-route";
import { ChevronRight, LogOut, Search } from "lucide-react";
import { useAuthStore } from "@/lib/auth/auth-store";
import { canViewRoute } from "@/lib/route-access";
import { accountAvatar } from "@/lib/account-format";
import {
  adminNavigation,
  adminRoutes,
  getActiveAdminRoute,
  learnerRoutes,
  type AdminNavigationGroup,
  type AdminNavigationItem,
  type AdminRoute,
} from "@/lib/routes";
import { cn } from "@/lib/utils";
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import styles from "./navigation.module.css";

function filterNavigation(
  items: AdminNavigationItem[],
  permissions: ReturnType<typeof useAuthStore.getState>["permissions"],
  isSuperAdmin: boolean,
): AdminNavigationItem[] {
  return items.flatMap<AdminNavigationItem>((item): AdminNavigationItem[] => {
    if (item.type === "route") {
      return canViewRoute(item.route, permissions, isSuperAdmin) ? [item] : [];
    }

    const visibleChildren = item.children.filter((route) =>
      canViewRoute(route, permissions, isSuperAdmin),
    );
    if (visibleChildren.length === 0) return [];

    return [{ ...item, children: visibleChildren }];
  });
}

function findActiveGroupKey(
  activeRoute: AdminRoute | null,
  items: AdminNavigationItem[],
): string | null {
  if (!activeRoute) return null;

  const group = items.find(
    (item): item is AdminNavigationGroup =>
      item.type === "group" && item.children.some((route) => route === activeRoute),
  );
  return group?.key ?? null;
}

export function Sidebar({
  variant = "desktop",
  onNavigate,
  collapsed = false,
  onHoverChange,
  onFocusWithinChange,
}: {
  variant?: "desktop" | "mobile";
  onNavigate?: () => void;
  collapsed?: boolean;
  onHoverChange?: (hovered: boolean) => void;
  onFocusWithinChange?: (focused: boolean) => void;
} = {}) {
  const pathname = usePathname();
  const router = useRouter();
  const logout = useAuthStore((state) => state.logout);
  const user = useAuthStore((state) => state.user);
  const learnerUser = useAuthStore((state) => state.learnerUser);
  const accessMode = useAuthStore((state) => state.accessMode);
  const permissions = useAuthStore((state) => state.permissions);
  const role = useAuthStore((state) => state.role);
  const isSuperAdmin = role?.name === "super_admin";
  const accountUser = user && ("username" in user ? user : user.user);
  const userName = accessMode === "user"
    ? learnerUser?.nickname || learnerUser?.email || `用户 ${learnerUser?.id ?? ""}`
    : accountUser?.display_name || accountUser?.username || "Admin";
  const userAvatar = accountAvatar(learnerUser?.avatar_url);
  const roleLabel = accessMode === "user"
    ? "普通用户"
    : role?.display_name ?? role?.name ?? "管理员";

  const visibleNavigation = useMemo(
    () => accessMode === "user"
      ? learnerRoutes.map((route): AdminNavigationItem => ({ type: "route", route }))
      : filterNavigation(adminNavigation, permissions, isSuperAdmin),
    [accessMode, permissions, isSuperAdmin],
  );

  const activeRoute = getActiveAdminRoute(
    pathname,
    accessMode === "user" ? learnerRoutes : adminRoutes,
  );
  const activeGroupKey = findActiveGroupKey(activeRoute, visibleNavigation);

  const [groupInteraction, setGroupInteraction] = useState<{ hovered: string | null; open: string | null }>({
    hovered: null,
    open: null,
  });
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const groupHoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingGroupKey = useRef<string | null>(null);

  useEffect(() => () => {
    if (groupHoverTimer.current !== null) {
      clearTimeout(groupHoverTimer.current);
      groupHoverTimer.current = null;
    }
    pendingGroupKey.current = null;
  }, []);

  const isRail = variant === "desktop" && collapsed;
  const query = search.trim().toLocaleLowerCase();
  const searchedNavigation = visibleNavigation.flatMap<AdminNavigationItem>((item) => {
    if (!query) return [item];
    if (item.type === "route") {
      return `${item.route.label} ${item.route.description}`.toLocaleLowerCase().includes(query) ? [item] : [];
    }
    if (item.label.toLocaleLowerCase().includes(query)) return [item];
    const children = item.children.filter((route) =>
      `${route.label} ${route.description}`.toLocaleLowerCase().includes(query),
    );
    return children.length ? [{ ...item, children }] : [];
  });

  const interactingGroupKey = groupInteraction.hovered ?? groupInteraction.open;
  const searchingGroup = searchedNavigation.find(
    (item): item is AdminNavigationGroup => item.type === "group" && item.key === interactingGroupKey,
  ) ?? searchedNavigation.find((item): item is AdminNavigationGroup => item.type === "group");
  const expandedGroupKey = query ? searchingGroup?.key ?? null : interactingGroupKey;

  async function handleLogout() {
    await logout().catch(() => undefined);
    router.replace(accessMode === "user" ? "/account/login" : "/login");
  }

  function navigate() {
    setSearch("");
    onNavigate?.();
  }

  function clearGroupHoverTimer() {
    if (groupHoverTimer.current) {
      clearTimeout(groupHoverTimer.current);
      groupHoverTimer.current = null;
    }
    pendingGroupKey.current = null;
  }

  function armGroupHoverTimer(key: string) {
    if (groupHoverTimer.current) clearTimeout(groupHoverTimer.current);
    groupHoverTimer.current = setTimeout(() => {
      pendingGroupKey.current = null;
      setGroupInteraction((current) => ({ ...current, hovered: key }));
    }, 220);
  }

  function scheduleGroupHover(key: string) {
    clearGroupHoverTimer();
    pendingGroupKey.current = key;
    armGroupHoverTimer(key);
  }

  function rescheduleGroupHover(key: string) {
    if (pendingGroupKey.current === key) armGroupHoverTimer(key);
  }

  function scheduleGroupLeave(key: string) {
    clearGroupHoverTimer();
    groupHoverTimer.current = setTimeout(() => {
      setGroupInteraction((current) => (
        (current.hovered ?? current.open) === key
          ? { hovered: null, open: null }
          : current
      ));
    }, 140);
  }

  const groupId = (key: string) => "sidebar-" + (variant === "mobile" ? "mobile-" : "") + "group-" + key;
  const rowClass = styles.row;

  return (
    <aside
      id={variant === "desktop" ? "admin-desktop-navigation" : undefined}
      data-collapsed={isRail ? "true" : undefined}
      data-variant={variant}
      onPointerEnter={variant === "desktop" ? () => onHoverChange?.(true) : undefined}
      onPointerLeave={variant === "desktop" ? (event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const pointerStillInside = event.clientX >= bounds.left
          && event.clientX <= bounds.right
          && event.clientY >= bounds.top
          && event.clientY <= bounds.bottom;
        if (!pointerStillInside) onHoverChange?.(false);
      } : undefined}
      onFocusCapture={variant === "desktop" ? (event) => {
        const target = event.target as { matches?: (selector: string) => boolean } | null;
        if (target?.matches?.(":focus-visible")) {
          onFocusWithinChange?.(true);
        }
      } : undefined}
      onBlurCapture={variant === "desktop" ? (event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          onFocusWithinChange?.(false);
        }
      } : undefined}
      className={cn(
        styles.sidebar,
        variant === "desktop" ? "hidden lg:flex" : "flex border-r-0 bg-card",
      )}
    >
      <div className={cn(styles.brand, variant === "mobile" && "pr-12")}>
        <Link
          href="/dashboard"
          aria-label={accessMode === "user" ? "MemoGrad 学习工作台" : "MemoGrad 管理工作台"}
          onClick={() => {
            setSearch("");
            navigate();
          }}
          className={styles.brandLink}
          title={isRail ? (accessMode === "user" ? "MemoGrad 学习工作台" : "MemoGrad 管理工作台") : undefined}
        >
          <Image src="/brand/memograd-logo.svg" width={40} height={40} alt="" unoptimized loading="eager" className={styles.brandMark} />
          <span className={styles.copy}>
            <span className="block truncate text-sm font-semibold tracking-tight">MemoGrad</span>
            <span className="mt-1 block truncate text-xs text-muted-foreground">
              {accessMode === "user" ? "学习中心" : "管理工作台"}
            </span>
          </span>
        </Link>
      </div>

      <Command shouldFilter={false} label="后台主导航搜索" className={styles.command}>
        <div className={styles.searchArea}>
          {isRail ? (
            <button type="button" aria-label="搜索导航" title="搜索导航" className={rowClass} onClick={() => {
              requestAnimationFrame(() => searchRef.current?.focus());
            }}>
              <Search className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            </button>
          ) : (
            <CommandInput
              ref={searchRef}
              showIcon
              aria-label="搜索导航"
              placeholder="搜索导航…"
              value={search}
              onValueChange={setSearch}
              wrapperClassName={cn(styles.searchField, "gap-[13px] focus-within:ring-0")}
              className="text-sm text-foreground caret-primary placeholder:text-muted-foreground"
            />
          )}
        </div>

        <nav className={styles.navigation} aria-label="后台主导航">
          <CommandList className={cn(styles.navigationItems, styles.commandList)}>
          {searchedNavigation.map((item) => {
            if (item.type === "route") {
              const route = item.route;
              const Icon = route.icon;
              const active = activeRoute === route;
              return (
                <CommandItem
                  key={route.href}
                  value={route.href}
                  keywords={[route.label, route.description]}
                  asChild
                  className={cn(rowClass, active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-sidebar-foreground")}
                >
                  <Link
                    href={route.href}
                    prefetch={pathname === DASHBOARD_PATH ? false : null}
                    onMouseEnter={() => { if (pathname === DASHBOARD_PATH) router.prefetch(route.href); }}
                    onFocus={() => { if (pathname === DASHBOARD_PATH) router.prefetch(route.href); }}
                    onClick={navigate}
                    aria-current={active ? "page" : undefined}
                    aria-label={route.label}
                    title={isRail ? route.label : undefined}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span className={styles.copy}>{route.label}</span>
                  </Link>
                </CommandItem>
              );
            }

            const GroupIcon = item.icon;
            const expanded = !isRail && expandedGroupKey === item.key;
            const groupActive = activeGroupKey === item.key;
            return (
              <div
                key={item.key}
                className={styles.navigationGroup}
                onPointerEnter={variant === "desktop" ? () => scheduleGroupHover(item.key) : undefined}
                onPointerMove={variant === "desktop" ? () => rescheduleGroupHover(item.key) : undefined}
                onPointerLeave={variant === "desktop" ? (event) => {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  const pointerStillInside = event.clientX >= bounds.left
                    && event.clientX <= bounds.right
                    && event.clientY >= bounds.top
                    && event.clientY <= bounds.bottom;
                  if (!pointerStillInside) scheduleGroupLeave(item.key);
                } : undefined}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (query) {
                      setSearch("");
                    }
                    clearGroupHoverTimer();
                    setGroupInteraction((current) => {
                      if (current.hovered !== null) {
                        return { hovered: null, open: item.key };
                      }
                      return {
                        hovered: null,
                        open: current.open === item.key ? null : item.key,
                      };
                    });
                  }}
                  aria-expanded={expanded}
                  aria-controls={groupId(item.key)}
                  data-active={groupActive ? "true" : undefined}
                  aria-label={item.label}
                  title={isRail ? item.label : undefined}
                  className={cn(rowClass, "w-full text-left", groupActive ? "font-medium text-primary" : "text-muted-foreground", "hover:bg-accent/60 hover:text-sidebar-foreground")}
                >
                  <GroupIcon className="h-5 w-5 shrink-0" />
                  <span className={cn(styles.copy, "flex-1")}>{item.label}</span>
                  <ChevronRight aria-hidden="true" className={cn(styles.chevron, expanded && "rotate-90")} />
                </button>
                <div id={groupId(item.key)} inert={!expanded} aria-hidden={!expanded} data-expanded={expanded ? "true" : "false"} className={styles.groupPanel}>
                  <div className={styles.groupClip}>
                  <div className={styles.children}>
                    {item.children.map((route) => {
                      const Icon = route.icon;
                      const active = activeRoute === route;
                      return (
                        <CommandItem
                          key={route.href}
                          value={route.href}
                          keywords={[route.label, route.description]}
                          asChild
                          className={cn(rowClass, styles.childRow, active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-sidebar-foreground")}
                        >
                          <Link
                            href={route.href}
                            prefetch={pathname === DASHBOARD_PATH ? false : null}
                            onMouseEnter={() => { if (pathname === DASHBOARD_PATH) router.prefetch(route.href); }}
                            onFocus={() => { if (pathname === DASHBOARD_PATH) router.prefetch(route.href); }}
                            onClick={navigate}
                            aria-current={active ? "page" : undefined}
                            tabIndex={expanded ? undefined : -1}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span className={cn(styles.labelText, "truncate")}>{route.label}</span>
                          </Link>
                        </CommandItem>
                      );
                    })}
                  </div>
                  </div>
                </div>
              </div>
            );
          })}
          </CommandList>
          {searchedNavigation.length === 0 && <p role="status" className="px-2.5 py-6 text-center text-xs leading-5 text-muted-foreground">未找到匹配的导航</p>}
        </nav>
      </Command>

      <div className={styles.footer}>
        <div
          className={styles.account}
          title={isRail ? `${userName} · ${roleLabel}` : undefined}
          aria-label={`当前用户：${userName}，${roleLabel}`}
        >
          {accessMode === "user" ? (
            <Link
              href="/account"
              onClick={navigate}
              aria-label="账号中心"
              title="账号中心"
              className={styles.profileLink}
            >
              <span className={styles.avatar} aria-hidden="true">
                <Image src={userAvatar} alt="" width={34} height={34} unoptimized className={styles.avatarImage} />
              </span>
              <span className={cn(styles.copy, styles.accountCopy)}>
                <span className={styles.accountName}>{userName}</span>
                <span className={styles.accountRole}>{roleLabel}</span>
              </span>
            </Link>
          ) : (
            <Link href="/profile" onClick={navigate} aria-label="个人信息" aria-current={pathname === "/profile" ? "page" : undefined} title="个人信息" className={styles.profileLink}>
              <span className={styles.avatar} aria-hidden="true">{Array.from(userName)[0]}</span>
              <span className={cn(styles.copy, styles.accountCopy)}>
                <span className={styles.accountName}>{userName}</span>
                <span className={styles.accountRole}>{roleLabel}</span>
              </span>
            </Link>
          )}
          <button
            type="button"
            onClick={handleLogout}
            aria-label="登出"
            title="退出登录"
            className={styles.logoutButton}
          >
            <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}
