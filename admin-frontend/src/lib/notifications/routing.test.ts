import { describe, expect, it } from "vitest";
import { isLearnerPath } from "@/lib/learner-routes";
import { safeLearnerNext } from "@/lib/auth/learner-next";
import { adminNavigation, adminRoutes, getActiveAdminRoute, learnerRoutes } from "@/lib/routes";

describe("notification route isolation and RBAC navigation", () => {
  it("keeps learner notification list and detail inside the learner route domain", () => {
    expect(isLearnerPath("/notifications")).toBe(true);
    expect(isLearnerPath("/notifications/42")).toBe(true);
    expect(safeLearnerNext("/notifications?filter=unread")).toBe("/notifications?filter=unread");
    expect(safeLearnerNext("/notifications/42")).toBe("/notifications/42");
    expect(learnerRoutes.some((route) => route.href === "/notifications")).toBe(false);
  });

  it("uses a separate admin management path that learners cannot enter", () => {
    expect(isLearnerPath("/notification-management")).toBe(false);
    expect(safeLearnerNext("/notification-management")).toBe("/dashboard");
    expect(getActiveAdminRoute("/notifications", adminRoutes)).toBeNull();
    expect(getActiveAdminRoute("/notifications/42", adminRoutes)).toBeNull();
    expect(getActiveAdminRoute("/notification-management", adminRoutes)?.href).toBe("/notification-management");
  });

  it.each(["/notifications", "/notifications/42"])(
    "allows the hidden notification route %s independently of sidebar navigation",
    (pathname) => {
      expect(learnerRoutes.some((route) => route.href === "/notifications")).toBe(false);
      expect(isLearnerPath(pathname)).toBe(true);
      expect(safeLearnerNext(pathname)).toBe(pathname);
    },
  );

  it.each(["/notifications-other", "/notification-management", "/notification-management/42"])(
    "does not widen learner access to %s",
    (pathname) => {
      expect(isLearnerPath(pathname)).toBe(false);
      expect(safeLearnerNext(pathname)).toBe("/dashboard");
    },
  );

  it("registers admin notifications with read-or-send permission instead of app-user:read", () => {
    const route = adminRoutes.find((item) => item.href === "/notification-management");
    expect(route?.anyPermission).toEqual(["notification:read", "notification:send"]);
    expect(route?.permission).toBeUndefined();
    expect(route?.superAdminOnly).toBeUndefined();
    const systemGroup = adminNavigation.find((item) => item.type === "group" && item.key === "system-management");
    expect(systemGroup?.type).toBe("group");
    if (systemGroup?.type === "group") {
      expect(systemGroup.children.some((item) => item.href === "/notification-management")).toBe(true);
    }
  });
});
