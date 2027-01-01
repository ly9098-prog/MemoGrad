import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(new URL("./" + name, import.meta.url), "utf8");
const css = read("welcome.module.css");
const page = read("page.tsx");
const scene = read("hero-scene.tsx");
const playback = read("playback.ts");

function luminance(hex: string) {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16) / 255)
    .map(channel => channel <= .03928 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + .05) / (lo + .05);
}

function blocks(selector: string) {
  return [...css.matchAll(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[^{]*\\{([^}]*)\\}", "g"))]
    .map(match => match[1]);
}

const token = (name: string) => {
  const match = css.match(new RegExp("--" + name + ":\\s*(#[0-9a-fA-F]{3,8})"));
  if (!match) throw new Error("missing token " + name);
  return match[1];
};

describe("welcome header transparency and contrast", () => {
  it("keeps the top navigation fully transparent", () => {
    const rules = blocks(".navigation");
    expect(rules.some(rule => /background:\s*transparent/.test(rule))).toBe(true);
    expect(rules.some(rule => /backdrop-filter/.test(rule))).toBe(false);
    expect(blocks(".header::before").length).toBe(0);
  });

  it("switches header foreground to a readable colour over dark bands", () => {
    const rules = [
      ...blocks('.header[data-on-dark="true"] .brand'),
      ...blocks('.header[data-on-dark="true"] .navigation a'),
    ];
    expect(rules.some(rule => /color:\s*var\(--paper\)/.test(rule))).toBe(true);
    expect(contrast(token("paper"), token("ink"))).toBeGreaterThanOrEqual(4.5);
  });

  it("marks dark bands and the header state so the contrast switch can engage", () => {
    expect(page).toMatch(/className=\{styles\.stats\}[^>]*data-header-contrast/);
    expect(scene).toMatch(/<header[^>]*data-on-dark=/);
    expect(scene).toMatch(/<div className=\{styles\.stage\} data-welcome-stage>/);
  });

  it("derives the pinned range from the annotated stage, not the canvas height", () => {
    expect(playback).toContain('surface.closest?.("[data-welcome-stage]")');
    expect(playback).not.toContain("surface.parentElement");
  });
});
