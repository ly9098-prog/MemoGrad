import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountSettingsController } from "./use-account-settings-controller";

const harness = vi.hoisted(() => ({
  request: vi.fn(), approval: vi.fn(), clear: vi.fn(), replace: vi.fn(), assign: vi.fn(),
  identities: [{ id: 1, provider: "email" }, { id: 2, provider: "password" }],
}));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (value: unknown) => [value, vi.fn()], useRef: (current: unknown) => ({ current }), useEffect: () => undefined,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: harness.replace }) }));
vi.mock("@/lib/api/client", () => ({ apiRequest: harness.request }));
vi.mock("@/lib/auth/auth-store", () => ({ useAuthStore: (select: (state: unknown) => unknown) => select({
  accessMode: "user", learnerUser: { id: 7, identities: harness.identities }, accessToken: "session", clear: harness.clear,
}) }));
vi.mock("./use-account-verification", () => ({ useAccountVerification: () => ({ approval: harness.approval }) }));

beforeEach(() => {
  vi.clearAllMocks(); harness.approval.mockResolvedValue("proof"); harness.request.mockResolvedValue({});
  harness.identities = [{ id: 1, provider: "email" }, { id: 2, provider: "password" }];
  vi.stubGlobal("window", { location: { assign: harness.assign, replace: harness.replace } });
});

describe("automatic approved account mutations", () => {
  it("removes a password through its dedicated endpoint, excluding that identity from approval", async () => {
    const hook = useAccountSettingsController()!;
    await hook.unlinkIdentity(hook.passwordIdentity!);
    expect(harness.approval).toHaveBeenCalledExactlyOnceWith(2);
    expect(harness.request).toHaveBeenCalledWith("/auth/password", expect.objectContaining({ method: "DELETE", skipRefresh: true, body: JSON.stringify({ step_up_token: "proof" }) }));
    expect(harness.clear).toHaveBeenCalledOnce();
    expect(harness.replace).toHaveBeenCalledWith("/account/login?identity_unlinked=1");
  });
  it("a cancelled slider never unlinks or clears the session", async () => {
    harness.approval.mockResolvedValue(null);
    const hook = useAccountSettingsController()!;
    await hook.unlinkIdentity(hook.emailIdentity!);
    expect(harness.request).not.toHaveBeenCalled();
    expect(harness.clear).not.toHaveBeenCalled();
  });
  it("protects the last login method without starting approval", async () => {
    harness.identities = [harness.identities[0]];
    const hook = useAccountSettingsController()!;
    await hook.unlinkIdentity(hook.emailIdentity!);
    expect(harness.approval).not.toHaveBeenCalled();
  });
  it("shows the unlink-effects dialog before approving or deleting a WeChat identity", async () => {
    harness.identities = [{ id: 1, provider: "email" }, { id: 3, provider: "wechat" }];
    const hook = useAccountSettingsController()!;
    await hook.unlinkIdentity(hook.wechatIdentity!);
    expect(harness.approval).not.toHaveBeenCalled();
    expect(harness.request).not.toHaveBeenCalled();
    expect(harness.clear).not.toHaveBeenCalled();
  });
  it("blocks reentry while approval is pending and automatically continues to real GitHub OAuth", async () => {
    let resolve!: (proof: string) => void;
    harness.approval.mockImplementation(() => new Promise((done) => { resolve = done; }));
    harness.request.mockResolvedValue({ authorization_url: "https://github.com/login/oauth/authorize" });
    const hook = useAccountSettingsController()!;
    const first = hook.startGithubLink();
    await hook.startGithubLink();
    expect(harness.approval).toHaveBeenCalledOnce();
    expect(harness.request).not.toHaveBeenCalled();
    resolve("proof"); await first;
    expect(harness.request).toHaveBeenCalledWith("/users/me/identities/github/start", expect.objectContaining({
      body: JSON.stringify({ return_to: "/account/settings?linked=github", step_up_token: "proof" }),
    }));
    expect(harness.assign).toHaveBeenCalledWith("https://github.com/login/oauth/authorize");
  });
});
