import { beforeEach, describe, expect, it } from "vitest";
import {
  clearPendingAdminLoginRedirect,
  consumeAdminLoginRedirect,
  prepareAdminLoginRedirect,
} from "./admin-login-redirect";

beforeEach(() => {
  clearPendingAdminLoginRedirect();
});

describe("admin login redirect", () => {
  it("preserves an explicit internal login target exactly once", () => {
    prepareAdminLoginRedirect("/login?next=%2Fquestions%3Fpage%3D2");

    expect(consumeAdminLoginRedirect()).toBe("/login?next=%2Fquestions%3Fpage%3D2");
    expect(consumeAdminLoginRedirect()).toBeNull();
  });

  it("rejects external targets before they reach the router", () => {
    prepareAdminLoginRedirect("https://example.invalid/logout");

    expect(consumeAdminLoginRedirect()).toBe("/login");
  });
});
