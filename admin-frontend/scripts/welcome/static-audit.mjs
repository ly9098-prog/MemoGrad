#!/usr/bin/env node
/**
 * 欢迎页静态可访问性/结构审计：不依赖浏览器与 Playwright，供 CI 直接执行。
 *
 * 对比度不是拿一对设计 token 自证：这里解析深色区块自身生效的 background
 * （含 var() 与渐变端点），与顶栏切换后的前景色求真实比值。区块若被改回浅色，
 * 断言立刻失败，而不是继续绿。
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

const squash = (value) => value.replace(/\s+/g, " ").trim();
/** 结构守卫只看代码：注释里出现被禁止的写法不应让审计误报。 */
const stripComments = (source) => source
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

/** 栈式扫描：只在叶子规则上取声明体，@media/@keyframes 内部的规则同样可见。 */
function parseRules(source) {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  const stack = [];
  let buffer = "";
  for (const char of text) {
    if (char === "{") {
      stack.push(buffer.trim());
      buffer = "";
    } else if (char === "}") {
      const selector = stack.pop();
      const body = buffer;
      buffer = "";
      if (selector && !selector.startsWith("@")) {
        rules.push({
          selectors: selector.split(",").map(squash),
          body: squash(body),
        });
      }
    } else {
      buffer += char;
    }
  }
  return rules;
}

const rules = parseRules(css);
const blocks = (selector) => rules.filter((rule) => rule.selectors.includes(selector)).map((rule) => rule.body);
const lastBlock = (selector) => blocks(selector).at(-1) ?? "";

function hexToRgb(hex) {
  const raw = hex.replace("#", "");
  const full = raw.length === 3 ? raw.split("").map((part) => part + part).join("") : raw;
  return [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16));
}

function luminance(hex) {
  const channels = hexToRgb(hex)
    .map((channel) => channel / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function token(name) {
  const match = css.match(new RegExp("--" + name + ":\\s*(#[0-9a-fA-F]{3,8})"));
  assert.ok(match, `missing token --${name}`);
  return match[1];
}

function resolve(value) {
  const variable = squash(value).match(/^var\(\s*--([\w-]+)/);
  return variable ? token(variable[1]) : squash(value);
}

/**
 * 区块最终生效的背景色集合：按源码顺序取最后一次声明了背景的规则（媒体查询里的
 * 布局覆盖没有背景声明，不应遮住真正的背景），支持单色、var() 与渐变端点。
 */
function backgroundColors(selector) {
  const all = blocks(selector);
  assert.ok(all.length, `${selector} must declare a rule`);
  const declarations = all
    .map((block) => block.match(/background(?:-color)?:\s*([^;]+);/)?.[1])
    .filter(Boolean);
  assert.ok(declarations.length, `${selector} must declare a background`);
  const colors = [
    ...declarations.at(-1).matchAll(/#[0-9a-fA-F]{3,8}\b|var\(\s*--[\w-]+\s*\)/g),
  ].map((match) => resolve(match[0]));
  assert.ok(colors.length, `${selector} background must resolve to concrete colours`);
  return colors;
}

const bands = [
  ["stats", ".stats"],
  ["formulaCard", ".formulaCard"],
  ["footer", ".footer"],
];

const checks = [];
const check = (name, run) => {
  run();
  checks.push(name);
};

check("top navigation stays fully transparent", () => {
  const all = blocks(".navigation");
  assert.ok(all.some((rule) => /background:\s*transparent/.test(rule)), "navigation background must be transparent");
  assert.ok(!all.some((rule) => /backdrop-filter/.test(rule)), "navigation must not use backdrop-filter");
  assert.equal(blocks(".header::before").length, 0, "header must not render a frosted band pseudo element");
});

check("every contrast band is actually dark", () => {
  for (const [name, selector] of bands) {
    for (const color of backgroundColors(selector)) {
      assert.ok(luminance(color) < 0.25, `${name} background ${color} must stay dark`);
    }
  }
});

check("on-dark header foreground reaches WCAG AA on every band colour", () => {
  const foreground = [
    ...blocks('.header[data-on-dark="true"] .brand'),
    ...blocks('.header[data-on-dark="true"] .navigation a'),
  ]
    .map((rule) => rule.match(/color:\s*([^;]+);/)?.[1])
    .filter(Boolean)
    .map(resolve);
  assert.ok(foreground.length >= 1, "on-dark header must declare a foreground colour");
  for (const color of foreground) {
    for (const [name, selector] of bands) {
      for (const background of backgroundColors(selector)) {
        const ratio = contrast(color, background);
        assert.ok(ratio >= 4.5, `${name}: ${color} on ${background} is ${ratio.toFixed(2)}:1, needs 4.5:1`);
      }
    }
  }
});

check("on-dark login button keeps a readable inverted pair", () => {
  const rule = lastBlock('.header[data-on-dark="true"] .login');
  assert.ok(rule, "on-dark login rule must exist");
  const background = resolve(rule.match(/background:\s*([^;]+);/)?.[1] ?? "");
  const foreground = resolve(rule.match(/color:\s*([^;]+);/)?.[1] ?? "");
  assert.ok(background && foreground, "on-dark login must set both background and color");
  const ratio = contrast(foreground, background);
  assert.ok(ratio >= 4.5, `login ${foreground} on ${background} is ${ratio.toFixed(2)}:1, needs 4.5:1`);
});

check("dark bands and the header state are annotated for the contrast switch", () => {
  assert.ok((page.match(/data-header-contrast/g) ?? []).length >= 3, "all dark bands must be annotated");
  assert.match(scene, /<header[^>]*data-on-dark=/, "header must expose the on-dark state");
});

check("no-script fallback stops the fixed header from covering dark bands", () => {
  const fallback = css.match(/@media\s*\(\s*scripting:\s*none\s*\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(fallback, "a (scripting: none) media query must exist");
  assert.match(fallback[1], /\.header\s*\{[^}]*position:\s*absolute/, "header must stop being fixed without scripting");
});

check("pinned range depends on an explicit stage marker", () => {
  // 容忍属性顺序与换行：只看同一个 <div> 标签是否同时带 styles.stage 与 data-welcome-stage。
  const stageTag = [...scene.matchAll(/<div\b[^>]*>/g)]
    .map((match) => match[0])
    .find((tag) => tag.includes("data-welcome-stage"));
  assert.ok(stageTag, "stage must carry data-welcome-stage");
  assert.match(stageTag, /className=\{styles\.stage\}/, "data-welcome-stage must sit on the stage div");
  const code = stripComments(playback);
  assert.match(code, /closest\?\.\(\s*"\[data-welcome-stage\]"\s*\)/, "playback must resolve the stage marker");
  assert.doesNotMatch(code, /\.parentElement/, "playback must not rely on canvas.parentElement");
});

/** 选择器上的全部 height 声明（跳过只覆盖 min-height 等布局的规则）。 */
function heights(selector) {
  const values = blocks(selector)
    .map((block) => block.match(/(?:^|;)\s*height:\s*([^;]+)/)?.[1])
    .filter(Boolean)
    .map(squash);
  assert.ok(values.length, `${selector} must declare a height`);
  return values;
}

check("stage and journey keep the sticky geometry the mapping depends on", () => {
  for (const value of heights(".stage")) {
    assert.equal(value, "100svh", ".stage must be exactly one viewport tall");
  }
  const journey = heights('.journey[data-ready="true"]');
  assert.equal(journey[0], "550svh", "journey base height must be 5.5 viewports");
  for (const value of journey) {
    assert.match(value, /550svh/, "no viewport may shrink the journey below 5.5 viewports");
  }
});

check("scene 3 canvas geometry is declared exactly once", () => {
  const geometry = blocks('.journey[data-scene="3"] .stage canvas');
  assert.equal(geometry.length, 1, "scene 3 canvas geometry must be a single rule");
  assert.match(geometry[0], /margin-top:\s*60px/, "scene 3 canvas must offset by 60px");
  assert.match(geometry[0], /height:\s*calc\(100svh - 134px\)/, "scene 3 canvas must shrink to 100svh - 134px");
  assert.match(geometry[0], /transform:\s*translateY\(7svh\) scale\(0?\.94\)/, "scene 3 canvas must translate and scale");
});

check("browser smoke keeps the scroll, contrast and coordinate regressions", () => {
  for (const [pattern, name] of [
    [/scene must never step back/, "scene handoff monotonicity"],
    [/must never scroll back inside scene 4/, "no backward scroll"],
    [/must interrupt the tour/, "scroll interrupts the tour"],
    [/transparent top navigation/, "transparent navigation"],
    [/readable over the dark overview band/, "dark-band readability"],
    [/hotspot must match the rendered canvas area/, "hotspot coordinate mapping"],
    [/without scripting the header must not stay fixed/, "no-script header fallback"],
  ]) {
    assert.match(smoke, pattern, `smoke must assert ${name}`);
  }
});

const worst = Math.min(
  ...bands.flatMap(([, selector]) => backgroundColors(selector).map((color) => contrast(token("paper"), color))),
);
console.log(`PASS welcome static audit (${checks.length} checks, worst paper/band contrast ${worst.toFixed(2)}:1)`);
