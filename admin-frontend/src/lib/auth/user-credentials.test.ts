import { describe, expect, it } from "vitest";
import {
  BCRYPT_MAX_PASSWORD_BYTES,
  MIN_USER_PASSWORD_LENGTH,
  normalizeUsernameDisplay,
  passwordValidationError,
  unicodeLength,
  userPasswordRequirements,
  usernameValidationError,
  utf8ByteLength,
} from "./user-credentials";

describe("ordinary user password policy", () => {
  it("uses an eight-code-point minimum and the bcrypt byte ceiling", () => {
    expect(MIN_USER_PASSWORD_LENGTH).toBe(8);
    expect(BCRYPT_MAX_PASSWORD_BYTES).toBe(72);
  });

  it.each([
    "abcdefgh",
    "12345678",
    "ab cd ef",
    "考研 学习 2027",
    "😀".repeat(8),
    "学".repeat(24),
  ])("accepts a simple or Unicode password: %s", (value) => {
    expect(passwordValidationError(value)).toBe("");
  });

  it("rejects fewer than eight Unicode code points", () => {
    expect(passwordValidationError("1234567")).toContain("至少需要 8");
    expect(passwordValidationError("😀".repeat(7))).toContain("至少需要 8");
    expect(unicodeLength("😀".repeat(8))).toBe(8);
  });

  it("accepts exactly 72 UTF-8 bytes and rejects 73 bytes without truncation", () => {
    const exactAscii = "a".repeat(72);
    const exactUnicode = "学".repeat(24);
    expect(utf8ByteLength(exactAscii)).toBe(72);
    expect(utf8ByteLength(exactUnicode)).toBe(72);
    expect(passwordValidationError(exactAscii)).toBe("");
    expect(passwordValidationError(exactUnicode)).toBe("");
    expect(passwordValidationError(`${exactAscii}a`)).toContain("72 字节");
    expect(passwordValidationError(`${exactUnicode}a`)).toContain("72 字节");
  });

  it("reports non-blocking requirement indicators consistently", () => {
    expect(userPasswordRequirements("abcdefgh")).toEqual([
      { label: "至少 8 个字符", met: true },
      { label: "不超过 72 字节", met: true },
    ]);
    expect(userPasswordRequirements("abc")).toEqual([
      { label: "至少 8 个字符", met: false },
      { label: "不超过 72 字节", met: true },
    ]);
    expect(userPasswordRequirements("")).toEqual([
      { label: "至少 8 个字符", met: false },
      { label: "不超过 72 字节", met: false },
    ]);
    expect(userPasswordRequirements("学".repeat(25))).toEqual([
      { label: "至少 8 个字符", met: true },
      { label: "不超过 72 字节", met: false },
    ]);
  });
});

describe("ordinary user login account normalization", () => {
  it("normalizes NFKC and surrounding whitespace", () => {
    expect(normalizeUsernameDisplay("  ＬＥＡＲＮＥＲ_２０２６ ")).toBe("LEARNER_2026");
    expect(usernameValidationError("  abc  ")).toBe("");
  });

  it("applies length and character checks after NFKC normalization", () => {
    expect(normalizeUsernameDisplay("ﬃ")).toBe("ffi");
    expect(usernameValidationError("ﬃ")).toBe("");
    expect(usernameValidationError("e\u0301".repeat(17))).toBe("");
    expect(usernameValidationError("ﬃ".repeat(11))).not.toBe("");
  });

  it.each(["学习者_2026", "abc", "a.b-c_9", "a".repeat(32)])(
    "accepts a supported username: %s",
    (value) => {
      expect(usernameValidationError(value)).toBe("");
    },
  );

  it.each(["ab", "a".repeat(33), "has space", "a@b", "学习😀", "_abc", "abc-"])(
    "rejects an unsupported username: %s",
    (value) => {
      expect(usernameValidationError(value)).not.toBe("");
    },
  );
});
