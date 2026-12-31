import { isValidElement, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SecuritySettings } from "./security-settings";

const fixture = vi.hoisted(() => ({
  states: [] as unknown[], index: 0, request: vi.fn(), clear: vi.fn(), prepareRedirect: vi.fn(),
}));
vi.mock("react", async original => ({
  ...await original<typeof import("react")>(),
  useEffect: () => undefined,
  useState: (initial: unknown) => {
    const index = fixture.index++;
    if (!(index in fixture.states)) fixture.states[index] = initial;
    return [fixture.states[index], (value: unknown) => { fixture.states[index] = value; }];
  },
}));
vi.mock("@/lib/api/client", () => ({ apiRequest: fixture.request }));
vi.mock("@/lib/auth/admin-login-redirect", () => ({
  prepareAdminLoginRedirect: fixture.prepareRedirect,
}));
vi.mock("@/lib/auth/auth-store", () => ({
  useAuthStore: Object.assign((select: (state: unknown) => unknown) => select({
    user: { id: 1, username: "admin", email: "admin@example.test", email_verified: true },
  }), { getState: () => ({ clear: fixture.clear }) }),
}));

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown, type: string): Element[] {
  if (Array.isArray(node)) return node.flatMap(child => elements(child, type));
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [...(node.type === type ? [node] : []), ...elements(node.props.children, type)];
}
function render() { fixture.index = 0; return SecuritySettings(); }
function credentialDraft() {
  render();
  fixture.states[7] = "PreviousCredential1";
  fixture.states[8] = "UpdatedCredential2";
  fixture.states[9] = "credential";
  return elements(render(), "form")[0];
}

beforeEach(() => {
  vi.clearAllMocks();
  fixture.states = []; fixture.index = 0;
  fixture.request.mockReset().mockResolvedValue({ status: "ok" });
});
describe("admin security progressive operations", () => {
  it("starts with a summary and no credential forms", () => {
    expect(elements(render(), "form")).toHaveLength(0);
  });
  it("submits a single new credential with session refresh enabled", async () => {
    const form = credentialDraft();
    await (form.props.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: vi.fn() });
    expect(fixture.request).toHaveBeenCalledExactlyOnceWith("/auth/change-password", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ old_password: "PreviousCredential1", new_password: "UpdatedCredential2" }),
    }));
    expect(fixture.request.mock.calls[0][1].skipRefresh).not.toBe(true);
    expect(fixture.clear).toHaveBeenCalledOnce();
    expect(fixture.prepareRedirect).toHaveBeenCalledWith("/login?password_changed=1");
  });
  it("retains the draft after failure and does not clear the session", async () => {
    fixture.request.mockRejectedValue(new Error("当前密码错误"));
    const form = credentialDraft();
    await (form.props.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: vi.fn() });
    expect(fixture.states[11]).toBe("当前密码错误");
    expect(fixture.states[8]).toBe("UpdatedCredential2");
    expect(fixture.clear).not.toHaveBeenCalled();
  });
  it("rejects oversized UTF-8 credentials before sending a request", async () => {
    credentialDraft();
    fixture.states[8] = `Aa1${"学".repeat(24)}`;
    const form = elements(render(), "form")[0];
    await (form.props.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: vi.fn() });
    expect(fixture.request).not.toHaveBeenCalled();
    expect(fixture.states[11]).toContain("72 字节");
  });
  it("keeps the stricter admin password policy separate from ordinary users", async () => {
    render();
    fixture.states[7] = "CurrentPass1";
    fixture.states[8] = "abcdefgh";
    fixture.states[9] = "credential";
    const form = elements(render(), "form")[0];
    await (form.props.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: vi.fn() });
    expect(fixture.request).not.toHaveBeenCalled();
    expect(fixture.states[11]).toContain("大写字母");
  });
});
