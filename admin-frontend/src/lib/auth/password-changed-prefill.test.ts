import { afterEach, describe, expect, it, vi } from "vitest";
import {
  consumePasswordChangedLoginAccount,
  PASSWORD_CHANGED_LOGIN_STORAGE_KEY,
  storePasswordChangedLoginAccount,
} from "./password-changed-prefill";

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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("password changed login prefill", () => {
  it("stores the account in sessionStorage and consumes it exactly once", () => {
    const storage = memoryStorage();
    vi.stubGlobal("sessionStorage", storage);

    storePasswordChangedLoginAccount("  owner@example.test  ");
    expect(storage.getItem(PASSWORD_CHANGED_LOGIN_STORAGE_KEY)).toBe(
      "owner@example.test",
    );

    expect(consumePasswordChangedLoginAccount()).toBe("owner@example.test");
    expect(storage.removeItem).toHaveBeenCalledWith(PASSWORD_CHANGED_LOGIN_STORAGE_KEY);
    expect(storage.getItem(PASSWORD_CHANGED_LOGIN_STORAGE_KEY)).toBeNull();
    expect(consumePasswordChangedLoginAccount()).toBeNull();
  });

  it("never writes to localStorage", () => {
    const sessionStorage = memoryStorage();
    const localStorage = memoryStorage();
    vi.stubGlobal("sessionStorage", sessionStorage);
    vi.stubGlobal("localStorage", localStorage);

    storePasswordChangedLoginAccount("mg-a2k4m6p8q3r5");
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(sessionStorage.setItem).toHaveBeenCalledWith(
      PASSWORD_CHANGED_LOGIN_STORAGE_KEY,
      "mg-a2k4m6p8q3r5",
    );
  });

  it.each([null, "", "   ", "line\nbreak", "a".repeat(255)])(
    "ignores malformed stored values: %s",
    (value) => {
      const storage = memoryStorage();
      if (value !== null) {
        storage.setItem(PASSWORD_CHANGED_LOGIN_STORAGE_KEY, String(value));
      }
      vi.stubGlobal("sessionStorage", storage);

      expect(consumePasswordChangedLoginAccount()).toBeNull();
      expect(storage.removeItem).toHaveBeenCalledWith(PASSWORD_CHANGED_LOGIN_STORAGE_KEY);
    },
  );

  it("ignores a non-string value returned by a broken storage implementation", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => 42 as unknown as string,
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    expect(consumePasswordChangedLoginAccount()).toBeNull();
  });

  it("treats storage access failures as a safe empty fallback", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    });

    expect(() => storePasswordChangedLoginAccount("owner@example.test")).not.toThrow();
    expect(consumePasswordChangedLoginAccount()).toBeNull();
  });
});
