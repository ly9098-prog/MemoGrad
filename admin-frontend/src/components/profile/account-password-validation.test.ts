import { describe, expect, it } from "vitest";
import { passwordValidationError, usernameValidationError } from "./account-password-validation";

describe("account credential policy", () => {
  it.each(["学习者_2026", "abc", "a.b-c_9", "a".repeat(32)])("accepts supported usernames: %s", (value) => {
    expect(usernameValidationError(value)).toBe("");
  });
  it.each(["ab", "a".repeat(33), "has space", "a@b", "学习😀"]) ("rejects unsupported usernames: %s", (value) => {
    expect(usernameValidationError(value)).not.toBe("");
  });
  it("accepts exactly 72 UTF-8 bytes and rejects 73", () => {
    const valid = `Aa1${"学".repeat(23)}`;
    expect(new TextEncoder().encode(valid).length).toBe(72);
    expect(passwordValidationError(valid, valid)).toBe("");
    expect(passwordValidationError(`${valid}a`, `${valid}a`)).toContain("72 字节");
  });
  it.each(["Aa123456789", "abcdefghijk1", "ABCDEFGHIJK1", "Abcdefghijkl"])("rejects weak passwords", (value) => {
    expect(passwordValidationError(value, value)).not.toBe("");
  });
  it("requires matching confirmation", () => {
    expect(passwordValidationError("Abcdefghijk1", "Abcdefghijk2")).toContain("不一致");
  });
});
