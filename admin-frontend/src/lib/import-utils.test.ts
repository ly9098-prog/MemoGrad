import { describe, it, expect } from "vitest";
import { parseProgressPercent } from "./import-utils";

// ── parseProgressPercent ────────────────────────────────────────────────

describe("parseProgressPercent", () => {
  it('parses "3/10 pages" → 30', () => {
    expect(parseProgressPercent("3/10 pages")).toBe(30);
  });

  it('parses "3/10 page" (singular) → 30', () => {
    // Backend uses "pages" but test singular form too
    expect(parseProgressPercent("3/10 page")).toBe(30);
  });

  it('parses "30%" → 30', () => {
    expect(parseProgressPercent("30%")).toBe(30);
  });

  it("returns 0 for empty string", () => {
    expect(parseProgressPercent("")).toBe(0);
  });

  it("returns 0 for null", () => {
    expect(parseProgressPercent(null)).toBe(0);
  });

  it("returns 0 for undefined", () => {
    expect(parseProgressPercent(undefined)).toBe(0);
  });

  it("returns 0 for invalid input", () => {
    expect(parseProgressPercent("invalid")).toBe(0);
  });

  it("clamps 300% to 100", () => {
    expect(parseProgressPercent("300%")).toBe(100);
  });

  it('clamps "10/3 pages" to 100', () => {
    // 10/3 = 333% → clamped to 100
    expect(parseProgressPercent("10/3 pages")).toBe(100);
  });

  it('parses "0/10 pages" → 0', () => {
    expect(parseProgressPercent("0/10 pages")).toBe(0);
  });
});
