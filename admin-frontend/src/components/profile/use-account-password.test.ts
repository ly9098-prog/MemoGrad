import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountPassword } from "./use-account-password";

const harness = vi.hoisted(() => ({ states: [] as unknown[], request: vi.fn() }));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: () => [harness.states.shift(), vi.fn()],
}));
vi.mock("@/lib/api/client", () => ({ apiRequest: harness.request }));

function PasswordFixture(hasPassword = false) {
  const approval = vi.fn().mockResolvedValue("proof"), reauthenticate = vi.fn(), setError = vi.fn();
  const hook = useAccountPassword({ hasPassword, busy: false, approval, reauthenticate, setError,
    resetFeedback: vi.fn(), runOperation: (operation) => operation() });
  return { hook, approval, reauthenticate, setError };
}
beforeEach(() => {
  vi.clearAllMocks(); harness.request.mockResolvedValue({ reauthentication_required: true });
  harness.states = [true, "学习者_2026", "Abcdefghijk1", "Abcdefghijk1"];
});

describe("account password lifecycle submission", () => {
  it.each([false, true])("continues automatically after approval, existing password: %s", async (hasPassword) => {
    const f = PasswordFixture(hasPassword);
    await f.hook.submitPassword({ preventDefault: vi.fn() } as never);
    expect(f.approval).toHaveBeenCalledOnce();
    expect(harness.request).toHaveBeenCalledWith(`/auth/password/${hasPassword ? "reset" : "set"}`, expect.objectContaining({
      scope: "user", skipRefresh: true,
      body: JSON.stringify({ step_up_token: "proof", new_password: "Abcdefghijk1", ...(!hasPassword ? { username: "学习者_2026" } : {}) }),
    }));
    expect(f.reauthenticate).toHaveBeenCalledWith("password_changed=1");
  });
  it("does not submit or sign out when approval is cancelled", async () => {
    const f = PasswordFixture(); f.approval.mockResolvedValue(null);
    await f.hook.submitPassword({ preventDefault: vi.fn() } as never);
    expect(harness.request).not.toHaveBeenCalled();
    expect(f.reauthenticate).not.toHaveBeenCalled();
  });
  it("validates the draft before requesting a captcha", async () => {
    harness.states = [true, "ab", "Abcdefghijk1", "Abcdefghijk1"];
    const f = PasswordFixture();
    await f.hook.submitPassword({ preventDefault: vi.fn() } as never);
    expect(f.approval).not.toHaveBeenCalled();
    expect(f.setError).toHaveBeenCalledWith(expect.stringContaining("3–32"));
  });
});
