#!/usr/bin/env node
/**
 * 欢迎页静态可访问性/结构审计：不依赖浏览器与 Playwright，供 CI 直接执行。
 * 覆盖三件事：顶栏背景保持全透明、深色区块上顶栏前景达到 WCAG AA、
 * 以及钉住区间只依赖显式的 [data-welcome-stage] 标记而不是 canvas 父节点。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const css = read("src/app/welcome/welcome.module.css");
const page = read("src/app/welcome/page.tsx");
const scene = read("src/app/welcome/hero-scene.tsx");
const playback = read("src/app/welcome/playback.ts");
const smoke = read("scripts/welcome/navigation-smoke.mjs");

function luminance(hex) {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function token(name) {
  const match = css.match(new RegExp("--" + name + ":\\s*(#[0-9a-fA-F]{6})"));
  assert.ok(match, `missing token --${name}`);
  return match[1];
}

function rule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [...css.matchAll(new RegExp(escaped + "[^{]*\\{([^}]*)\\}", "g"))].map((match) => match[1]);
}

const checks = [];
const check = (name, run) => {
  run();
  checks.push(name);
};

check("top navigation stays fully transparent", () => {
  const rules = rule(".navigation");
  assert.ok(rules.some((block) => /background:\s*transparent/.test(block)), "navigation background must be transparent");
  assert.ok(!rules.some((block) => /backdrop-filter/.test(block)), "navigation must not use backdrop-filter");
  assert.equal(rule(".header::before").length, 0, "header must not render a frosted band pseudo element");
});

check("header foreground is readable over dark bands", () => {
  const foreground = [
    ...rule('.header[data-on-dark="true"] .brand'),
    ...rule('.header[data-on-dark="true"] .navigation a'),
  ];
  assert.ok(foreground.some((block) => /color:\s*var\(--paper\)/.test(block)), "on-dark header must switch to --paper foreground");
  const ratio = contrast(token("paper"), token("ink"));
  assert.ok(ratio >= 4.5, `paper/ink contrast ${ratio.toFixed(2)}:1 must reach WCAG AA`);
  assert.ok(ratio >= 7, `paper/ink contrast ${ratio.toFixed(2)}:1 should reach WCAG AAA for text`);
});

check("dark bands are annotated for the contrast switch", () => {
  assert.match(page, /className=\{styles\.stats\}[^>]*data-header-contrast/, "stats band must be annotated");
  assert.ok((page.match(/data-header-contrast/g) ?? []).length >= 3, "all dark bands must be annotated");
  assert.match(scene, /<header[^>]*data-on-dark=/, "header must expose the on-dark state");
});

check("pinned range depends on an explicit stage marker", () => {
  assert.match(scene, /<div className=\{styles\.stage\} data-welcome-stage>/, "stage must carry data-welcome-stage");
  assert.ok(playback.includes('surface.closest?.("[data-welcome-stage]")'), "playback must resolve the stage marker");
  assert.ok(!playback.includes("surface.parentElement"), "playback must not rely on canvas.parentElement");
});

check("browser smoke keeps the scroll regressions", () => {
  assert.ok(smoke.includes("scene must never step back"), "smoke must assert scene handoff monotonicity");
  assert.ok(smoke.includes("must never scroll back inside scene 4"), "smoke must assert no backward scroll");
  assert.ok(smoke.includes("must interrupt the tour"), "smoke must assert scroll interrupts the tour");
  assert.ok(smoke.includes("transparent top navigation"), "smoke must assert transparent navigation");
});

const ratio = contrast(token("paper"), token("ink"));
console.log(`PASS welcome static audit (${checks.length} checks, paper/ink ${ratio.toFixed(2)}:1)`);
