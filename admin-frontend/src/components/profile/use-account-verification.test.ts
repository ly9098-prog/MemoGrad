import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountVerification } from "./use-account-verification";

const harness = vi.hoisted(() => ({
  request: vi.fn(), cleanups: [] as (() => void)[], setError: vi.fn(),
  session: { accessMode: "user", learnerUser: { id: 7 }, accessToken: "session-a" },
}));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (value: unknown) => [value, vi.fn()],
  useRef: (current: unknown) => ({ current }),
  useCallback: (callback: unknown) => callback,
  useEffect: (effect: () => (() => void) | undefined) => { const cleanup = effect(); if (cleanup) harness.cleanups.push(cleanup); },
}));
vi.mock("@/lib/api/client", () => ({ apiRequest: harness.request }));
vi.mock("@/lib/auth/auth-store", () => ({ useAuthStore: { getState: () => harness.session } }));

function VerificationFixture() {
  return useAccountVerification({ userId: 7, accessToken: "session-a", setError: harness.setError });
}
beforeEach(() => {
  vi.clearAllMocks(); harness.cleanups = [];
  harness.session = { accessMode: "user", learnerUser: { id: 7 }, accessToken: "session-a" };
  vi.stubGlobal("window", { location: { href: "https://example.test/account/settings" }, history: { replaceState: vi.fn() } });
  vi.stubGlobal("document", { activeElement: null });
  vi.stubGlobal("HTMLElement", class {});
});
afterEach(() => vi.unstubAllGlobals());

describe("operation-scoped account approval", () => {
  it("exchanges the captcha under the refresh cookie path and resumes exactly once", async () => {
    harness.request.mockResolvedValue({ step_up_token: "one-use-proof" });
    const hook = VerificationFixture(), mutation = vi.fn();
    const result = hook.approval(42).then((token) => { if (token) mutation(token); return token; });
    await hook.verifyApproval("ticket");
    expect(await result).toBe("one-use-proof");
    expect(mutation).toHaveBeenCalledExactlyOnceWith("one-use-proof");
    expect(harness.request).toHaveBeenCalledWith("/auth/account-approval", expect.objectContaining({
      scope: "user", skipRefresh: true,
      body: JSON.stringify({ captcha_ticket: "ticket", exclude_identity_id: 42 }),
    }));
    await hook.verifyApproval("duplicate");
    expect(harness.request).toHaveBeenCalledOnce();
  });

  it("cancels before issuance without mutating and allows a fresh operation", async () => {
    const hook = VerificationFixture();
    const first = hook.approval();
    expect(await hook.approval()).toBeNull();
    hook.onCaptchaOpenChange(false);
    expect(await first).toBeNull();
    await hook.verifyApproval("late-ticket");
    expect(harness.request).not.toHaveBeenCalled();
    const second = hook.approval();
    hook.onCaptchaOpenChange(false);
    expect(await second).toBeNull();
  });

  it.each(["cancel", "unmount", "session-change"])("does not resume an in-flight approval after %s", async (mode) => {
    let finish!: (value: { step_up_token: string }) => void;
    harness.request.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const hook = VerificationFixture(), result = hook.approval();
    const verify = hook.verifyApproval("ticket");
    await hook.verifyApproval("duplicate");
    expect(harness.request).toHaveBeenCalledOnce();
    if (mode === "cancel") hook.onCaptchaOpenChange(false);
    else if (mode === "unmount") harness.cleanups.forEach((cleanup) => cleanup());
    else harness.session = { ...harness.session, accessToken: "session-b" };
    finish({ step_up_token: "stale-proof" });
    await verify;
    expect(await result).toBeNull();
  });

  it("reports approval failures without leaving an operation waiting", async () => {
    harness.request.mockRejectedValue(new Error("刷新凭据已失效"));
    const hook = VerificationFixture(), result = hook.approval();
    await hook.verifyApproval("ticket");
    expect(await result).toBeNull();
    expect(harness.setError).toHaveBeenCalledWith("刷新凭据已失效");
  });

  it("retains OAuth binding callback errors", () => {
    window.location.href = "https://example.test/account/settings?binding_error=github_cancelled";
    VerificationFixture();
    expect(harness.setError).toHaveBeenCalledWith("已取消 GitHub 授权，可重新发起绑定");
    expect(window.history.replaceState).toHaveBeenCalledWith(null, "", "/account/settings");
  });
});
