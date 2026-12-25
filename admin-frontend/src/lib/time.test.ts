import { describe, expect, it } from "vitest";
import { formatChinaListTime } from "./time";

describe("formatChinaListTime", () => {
  const now = Date.parse("2026-12-25T06:00:00Z");

  it("uses clock time for messages sent today in China time", () => {
    expect(formatChinaListTime("2026-12-25T02:05:00Z", now)).toBe("10:05");
    expect(formatChinaListTime("2026-12-24T16:00:00Z", now)).toBe("00:00");
  });

  it("uses month and day for earlier dates in the same year", () => {
    expect(formatChinaListTime("2026-12-20T16:30:00Z", now)).toBe("12月21日");
  });

  it("includes the year for older messages and preserves empty input", () => {
    expect(formatChinaListTime("2025-12-30T16:00:00Z", now)).toBe("2025年12月31日");
    expect(formatChinaListTime("", now)).toBe("—");
    expect(formatChinaListTime(null, now)).toBe("—");
  });
});
