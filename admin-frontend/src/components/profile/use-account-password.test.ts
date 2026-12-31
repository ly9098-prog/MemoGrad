import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PASSWORD_CHANGED_LOGIN_STORAGE_KEY } from "@/lib/auth/password-changed-prefill";
import { useAccountPassword } from "./use-account-password";

const harness = vi.hoisted(() => ({
  states: [] as unknown[],
  setters: [] as Array<ReturnType<typeof vi.fn>>,
  request: vi.fn(),
}));

vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = harness.setters.length;
    if (!(index in harness.states)) harness.states[index] = initial;
    const setter = vi.fn((value: unknown) => {
      harness.states[index] = typeof value === "function"
        ? (value as (current: unknown) => unknown)(harness.states[index])
        : value;
    });
    harness.setters.push(setter);
    return [harness.states[index], setter];
  },
}));
vi.mock("@/lib/api/client", () => ({ apiRequest: harness.request }));

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    }),
  };
}

function PasswordFixture(hasPassword = false) {
  const approval = vi.fn().mockResolvedValue("proof");
  const reauthenticate = vi.fn();
  const setError = vi.fn();
  const resetFeedback = vi.fn();
  const hook = useAccountPassword({
    hasPassword,
    busy: false,
    approval,
    reauthenticate,
    setError,
    resetFeedback,
    runOperation: async (operation) => {
      try {
        await operation();
      } catch (error) {
        setError(error instanceof Error ? error.message : "失败");
      }
    },
  });
  return { hook, approval, reauthenticate, setError, resetFeedback };
}

beforeEach(() => {
  vi.clearAllMocks();
  harness.request.mockResolvedValue({ status: "ok", reauthentication_required: true });
  harness.states = [true, "abcdefgh"];
  harness.setters = [];
  vi.stubGlobal("sessionStorage", memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("account password lifecycle submission", () => {
  it.each([false, true])(
    "continues automatically after approval without a username, existing password: %s",
    async (hasPassword) => {
      const fixture = PasswordFixture(hasPassword);
      await fixture.hook.submitPassword({ preventDefault: vi.fn() } as never);

      expect(fixture.approval).toHaveBeenCalledOnce();
      expect(harness.request).toHaveBeenCalledWith(
        `/auth/password/${hasPassword ? "reset" : "set"}`,
        expect.objectContaining({
          method: "POST",
          scope: "user",
          skipRefresh: true,
          exposeErrorDetail: true,
          body: JSON.stringify({
            step_up_token: "proof",
            new_password: "abcdefgh",
          }),
        }),
      );
      expect(fixture.reauthenticate).toHaveBeenCalledWith("password_changed=1");
      expect(harness.states[0]).toBe(false);
      expect(harness.states[1]).toBe("");
    },
  );

  it("stores a verified email before reauthentication after initial password setup", async () => {
    const storage = memoryStorage();
    vi.stubGlobal("sessionStorage", storage);
    harness.request.mockResolvedValue({
      status: "ok",
      reauthentication_required: true,
      login_account: "owner@example.test",
      login_account_type: "email",
      email_verified: true,
    });
    const fixture = PasswordFixture();

    await fixture.hook.submitPassword({ preventDefault: vi.fn() } as never);

    expect(storage.setItem).toHaveBeenCalledWith(
      PASSWORD_CHANGED_LOGIN_STORAGE_KEY,
      "owner@example.test",
    );
    expect(storage.setItem.mock.invocationCallOrder[0]).toBeLessThan(
      fixture.reauthenticate.mock.invocationCallOrder[0],
    );
    expect(fixture.reauthenticate).toHaveBeenCalledWith("password_changed=1");
  });

  it("stores a generated username alias returned by the backend", async () => {
    const storage = memoryStorage();
    vi.stubGlobal("sessionStorage", storage);
    harness.request.mockResolvedValue({
      status: "ok",
      reauthentication_required: true,
      login_account: "mg-abcd2345efgh",
      login_account_type: "username",
      email_verified: false,
    });
    const fixture = PasswordFixture();

    await fixture.hook.submitPassword({ preventDefault: vi.fn() } as never);

    expect(storage.setItem).toHaveBeenCalledWith(
      PASSWORD_CHANGED_LOGIN_STORAGE_KEY,
      "mg-abcd2345efgh",
    );
  });

  it("never stores a password-change response as a first-time prefill", async () => {
    const storage = memoryStorage();
    vi.stubGlobal("sessionStorage", storage);
    harness.request.mockResolvedValue({
      status: "ok",
      reauthentication_required: true,
      login_account: "owner@example.test",
      login_account_type: "email",
      email_verified: true,
    });
    const fixture = PasswordFixture(true);

    await fixture.hook.submitPassword({ preventDefault: vi.fn() } as never);

    expect(storage.setItem).not.toHaveBeenCalled();
    expect(fixture.reauthenticate).toHaveBeenCalledWith("password_changed=1");
  });

  it("does not prefill an unverified email or tolerate missing response fields", async () => {
    const storage = memoryStorage();
    vi.stubGlobal("sessionStorage", storage);
    harness.request.mockResolvedValueOnce({
      status: "ok",
      reauthentication_required: true,
      login_account: "owner@example.test",
      login_account_type: "email",
      email_verified: false,
    });
    const fixture = PasswordFixture();
    await fixture.hook.submitPassword({ preventDefault: vi.fn() } as never);
    expect(storage.setItem).not.toHaveBeenCalled();

    harness.request.mockResolvedValueOnce({
      status: "ok",
      reauthentication_required: true,
    });
    await fixture.hook.submitPassword({ preventDefault: vi.fn() } as never);
    expect(fixture.reauthenticate).toHaveBeenCalledTimes(2);
  });

  it("does not submit or sign out when approval is cancelled", async () => {
    const fixture = PasswordFixture();
    fixture.approval.mockResolvedValue(null);

    await fixture.hook.submitPassword({ preventDefault: vi.fn() } as never);

    expect(harness.request).not.toHaveBeenCalled();
    expect(fixture.reauthenticate).not.toHaveBeenCalled();
    expect(harness.states[1]).toBe("abcdefgh");
  });

  it("validates the user-friendly password policy before requesting a captcha", async () => {
    harness.states = [true, "1234567"];
    const fixture = PasswordFixture();

    await fixture.hook.submitPassword({ preventDefault: vi.fn() } as never);

    expect(fixture.approval).not.toHaveBeenCalled();
    expect(fixture.setError).toHaveBeenCalledWith(expect.stringContaining("至少需要 8"));
    expect(harness.states[1]).toBe("1234567");
  });

  it("retains a valid draft after a request failure and retries it", async () => {
    harness.request.mockRejectedValueOnce(new Error("网络错误"));
    const fixture = PasswordFixture();

    await fixture.hook.submitPassword({ preventDefault: vi.fn() } as never);

    expect(fixture.setError).toHaveBeenCalledWith("网络错误");
    expect(harness.states[1]).toBe("abcdefgh");
    expect(fixture.reauthenticate).not.toHaveBeenCalled();

    harness.request.mockResolvedValueOnce({ status: "ok", reauthentication_required: true });
    await fixture.hook.submitPassword({ preventDefault: vi.fn() } as never);
    expect(harness.request).toHaveBeenCalledTimes(2);
    expect(fixture.reauthenticate).toHaveBeenCalledOnce();
  });

  it("clears the draft only when closing or cancelling the dialog", () => {
    const fixture = PasswordFixture();
    fixture.hook.onPasswordOpenChange(false);
    expect(harness.states[0]).toBe(false);
    expect(harness.states[1]).toBe("");
    expect(fixture.resetFeedback).toHaveBeenCalledOnce();
  });
});
