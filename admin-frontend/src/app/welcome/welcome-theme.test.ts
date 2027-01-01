import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(new URL("./" + name, import.meta.url), "utf8");
const css = read("welcome.module.css");
const page = read("page.tsx");
const scene = read("hero-scene.tsx");
const playback = read("playback.ts");

/** 只取选择器自身的声明体，容许空白/换行差异，避免把格式化当回归。 */
function blocks(selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [...css.matchAll(new RegExp(escaped + "[^{}]*\\{([^}]*)\\}", "g"))].map(match => match[1]);
}

const declarations = (selector: string, property: string) => blocks(selector)
  .flatMap(block => [...block.matchAll(new RegExp("(?:^|;)\\s*" + property + ":\\s*([^;]+)", "g"))])
  .map(match => match[1].replace(/\s+/g, " ").trim());

describe("welcome header transparency and contrast wiring", () => {
  it("keeps the top navigation fully transparent", () => {
    expect(declarations(".navigation", "background")).toContain("transparent");
    expect(blocks(".navigation").some(rule => /backdrop-filter/.test(rule))).toBe(false);
    expect(declarations(".navigation", "box-shadow").every(value => value === "none")).toBe(true);
    expect(blocks(".header::before").length).toBe(0);
  });

  it("switches the header foreground over every annotated dark band", () => {
    expect(declarations('.header[data-on-dark="true"] .brand', "color")).toContain("var(--paper)");
    expect(declarations('.header[data-on-dark="true"] .navigation a', "color")).toContain("var(--paper)");
    const annotated = [...page.matchAll(/className=\{styles\.(\w+)\}[^>]*data-header-contrast/g)].map(match => "." + match[1]);
    expect(annotated.length).toBeGreaterThanOrEqual(3);
    expect(new Set(annotated)).toEqual(new Set([".stats", ".formulaCard", ".footer"]));
    expect(scene).toMatch(/<header[^>]*data-on-dark=/);
  });

  it("keeps a no-script fallback so the fixed header cannot sit on dark bands", () => {
    const fallback = css.match(/@media\s*\(\s*scripting:\s*none\s*\)\s*\{([\s\S]*?)\n\}/);
    expect(fallback, "a (scripting: none) media query must exist").not.toBeNull();
    expect(fallback![1]).toMatch(/\.header\s*\{[^}]*position:\s*absolute/);
  });

  it("derives the pinned range from the annotated stage, not the canvas height", () => {
    const code = playback.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).toMatch(/closest\?\.\(\s*"\[data-welcome-stage\]"\s*\)/);
    expect(code).not.toMatch(/\.parentElement/);
    const stageTag = [...scene.matchAll(/<div\b[^>]*>/g)].map(match => match[0]).find(tag => tag.includes("data-welcome-stage"));
    expect(stageTag).toMatch(/className=\{styles\.stage\}/);
  });

  it("declares the scene 4 canvas geometry exactly once", () => {
    const geometry = blocks('.journey[data-scene="3"] .stage canvas');
    expect(geometry).toHaveLength(1);
    expect(geometry[0]).toMatch(/margin-top:\s*60px/);
    expect(geometry[0]).toMatch(/height:\s*calc\(100svh - 134px\)/);
    expect(geometry[0]).toMatch(/transform:\s*translateY\(7svh\) scale\(\.?0?94\)/);
  });
});
