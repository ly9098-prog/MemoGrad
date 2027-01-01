import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium, webkit } = createRequire(import.meta.url)("playwright");
const base = process.argv[2] ?? "http://127.0.0.1:3000";
const welcomeUrl = new URL("/welcome", base).href;
const browserName = process.argv[3] ?? "chromium";
assert.ok(["chromium", "webkit"].includes(browserName), "Choose chromium or webkit");
const engine = browserName === "webkit" ? webkit : chromium;

// CI 的 admin-build 运行 Node 20，没有 Promise.withResolvers；用等价的最小实现保证脚本可移植。
function deferred() {
  let resolve;
  const promise = new Promise((next) => { resolve = next; });
  return { promise, resolve };
}

function luminance(rgb) {
  const channels = String(rgb).match(/[0-9.]+/g).slice(0, 3).map(Number)
    .map((channel) => channel / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

for (const [device, viewport, hasTouch] of [
  ["desktop", { width: 1280, height: 800 }, false],
  ["tablet", { width: 834, height: 1194 }, true],
  ["mobile", { width: 390, height: 844 }, true],
]) {
  const name = browserName + " " + device;
  const browser = await engine.launch();
  const context = await browser.newContext({ viewport, hasTouch, reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    const documents = [];
    const errors = [];
    page.on("request", request => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url());
    });
    page.on("pageerror", error => errors.push(error.message));
    const pending = deferred();
    const requested = deferred();
    let released = false;
    await page.route("**/*", async route => {
      const target = new URL(route.request().url());
      if (target.pathname === "/account/login" && !released) {
        requested.resolve();
        await pending.promise;
      }
      await route.continue();
    });
    try {
      await page.goto(welcomeUrl, { waitUntil: "domcontentloaded" });
      await page.evaluate(() => {
        window.navigationFrames = [];
        window.navigationDocument = true;
        function sample() {
          window.navigationFrames.push({
            grid: getComputedStyle(document.body).backgroundImage !== "none",
            welcome: Boolean(document.querySelector("#intro")),
            login: Boolean(document.querySelector("#learner-login-title")),
          });
          window.navigationFrame = requestAnimationFrame(sample);
        }
        window.navigationFrame = requestAnimationFrame(sample);
      });
      await page.getByRole("link", { name: "登录 / 注册" }).click({ noWaitAfter: true });
      await requested.promise;
      await page.evaluate(() => new Promise(resolve => {
        let frames = 0;
        function wait() { if (++frames >= 12) resolve(); else requestAnimationFrame(wait); }
        requestAnimationFrame(wait);
      }));
      assert.equal(await page.locator("#intro").isVisible(), true, "The welcome page must remain visible while the login route loads");
      released = true;
      pending.resolve();
      await page.locator("#learner-login-title").waitFor();
      await page.locator("#learner-account").fill("navigation-check");
      assert.equal(await page.locator("#learner-account").inputValue(), "navigation-check");
      const frames = await page.evaluate(() => {
        cancelAnimationFrame(window.navigationFrame);
        return { document: window.navigationDocument, frames: window.navigationFrames };
      });
      assert.equal(frames.document, true, "Login must preserve the current document");
      assert.equal(frames.frames.some(frame => frame.grid || (!frame.welcome && !frame.login)), false, "Navigation must not expose the global grid or an empty page");
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundImage), "none");
      await page.goBack();
      await page.locator("#intro").waitFor();
      const topBar = await page.evaluate(() => {
        const header = document.querySelector("header");
        const nav = document.querySelector('nav[aria-label="页面导航"]');
        const navStyle = getComputedStyle(nav);
        const before = getComputedStyle(header, "::before");
        return {
          navBg: navStyle.backgroundColor,
          navBackdrop: navStyle.backdropFilter ?? navStyle.webkitBackdropFilter ?? "none",
          beforeContent: before.content,
          beforeBg: before.backgroundColor,
        };
      });
      assert.equal(topBar.navBg, "rgba(0, 0, 0, 0)", "Top nav background must be fully transparent");
      assert.equal(topBar.navBackdrop, "none", "Top nav must not use backdrop-filter");
      assert.ok(["none", "normal"].includes(topBar.beforeContent), "Header must not render a frosted background band");
      assert.equal(topBar.beforeBg, "rgba(0, 0, 0, 0)", "Header band must have no background");
      console.log("PASS", name, "transparent top navigation");
      // 顶栏保持全透明，但经过深色数据条时必须切换为高对比前景，否则导航与字标会与底色同色。
      const darkBar = await page.evaluate(() => {
        const band = document.querySelector('[aria-label="MemoGrad 概览"]');
        const top = band.getBoundingClientRect().top + scrollY;
        window.scrollTo({ top: top - 8, behavior: "instant" });
        return getComputedStyle(band).backgroundColor;
      });
      await page.waitForFunction(() => document.querySelector("header")?.dataset.onDark === "true", undefined, { timeout: 5000 });
      const readable = await page.evaluate(() => ({
        brand: getComputedStyle(document.querySelector('header a[aria-label="MemoGrad 首页"]')).color,
        link: getComputedStyle(document.querySelector('nav[aria-label="页面导航"] a')).color,
        navBg: getComputedStyle(document.querySelector('nav[aria-label="页面导航"]')).backgroundColor,
      }));
      assert.equal(readable.navBg, "rgba(0, 0, 0, 0)", "Top nav must stay transparent over the dark band");
      for (const [part, value] of Object.entries({ brand: readable.brand, link: readable.link })) {
        const ratio = contrast(value, darkBar);
        assert.ok(ratio >= 4.5, `${part} contrast over the dark band must reach 4.5:1 (got ${ratio.toFixed(2)}:1)`);
      }
      console.log("PASS", name, "header readable over the dark overview band");
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgb(255, 250, 240)");
      assert.equal(await page.locator("[data-admin-auth-shell]").count(), 0);
      assert.deepEqual(documents, [welcomeUrl]);
      assert.deepEqual(errors, []);
      console.log("PASS", name, "slow login navigation and history", frames.frames.length, "frames");
    } finally {
      released = true;
      pending.resolve();
    }
    const noScript = await browser.newContext({ viewport, javaScriptEnabled: false });
    try {
      const direct = await noScript.newPage();
      await direct.goto(welcomeUrl);
      const stats = direct.locator('[aria-label="MemoGrad 概览"] strong');
      assert.deepEqual(await stats.allTextContents(), ["2009–2027", "4 科", "238 条", "自动回流"]);
      const cards = direct.locator('[aria-labelledby="features-title"] article');
      assert.equal(await cards.count(), 3);
      assert.ok(await cards.evaluateAll(items => items.every(item => item.checkVisibility({ opacityProperty: true }))));
      assert.match(await direct.locator('[aria-labelledby="loop-title"]').innerText(), /小程序开启 AI 后/);
      await direct.setViewportSize({ width: 390, height: 844 });
      assert.ok(await direct.locator("#intro").evaluate(title => parseFloat(getComputedStyle(title).fontSize) >= 47));
      await direct.setViewportSize(viewport);
      console.log("PASS", name, "server-rendered welcome and mobile title");
      // 无脚本时 IntersectionObserver 不存在，固定透明顶栏会压在深色条上（同色 1:1）；顶栏必须回退为随文档滚动。
      const noScriptHeader = await direct.evaluate(() => {
        const header = document.querySelector("header");
        const style = getComputedStyle(header);
        return { position: style.position, background: style.backgroundColor, onDark: header.dataset.onDark ?? null };
      });
      assert.equal(noScriptHeader.position, "absolute", "without scripting the header must not stay fixed over dark bands");
      assert.equal(noScriptHeader.background, "rgba(0, 0, 0, 0)", "the no-script header must stay fully transparent");
      assert.equal(noScriptHeader.onDark, null, "the no-script header cannot switch its foreground colour");
      const noScriptOverlap = await direct.evaluate(() => {
        const band = document.querySelector('[aria-label="MemoGrad 概览"]');
        window.scrollTo(0, band.getBoundingClientRect().top + scrollY - 8);
        return {
          headerBottom: Math.round(document.querySelector("header").getBoundingClientRect().bottom),
          bandTop: Math.round(band.getBoundingClientRect().top),
        };
      });
      assert.ok(noScriptOverlap.headerBottom <= noScriptOverlap.bandTop + 1, `without scripting the header must not cover the dark band (${noScriptOverlap.headerBottom} > ${noScriptOverlap.bandTop})`);
      console.log("PASS", name, "no-script header falls back above the dark bands");
      await direct.goto(new URL("/account/login", base).href);
      assert.equal(await direct.locator("#learner-login-title").isVisible(), true);
      assert.equal(await direct.evaluate(() => getComputedStyle(document.body).backgroundImage), "none");
      console.log("PASS", name, "server-rendered login background");
    } finally {
      await noScript.close();
    }
    if (!hasTouch) {
      const animated = await browser.newContext({ viewport, hasTouch, reducedMotion: "no-preference" });
      try {
        const scroller = await animated.newPage();
        await scroller.goto(welcomeUrl, { waitUntil: "domcontentloaded" });
        await scroller.waitForSelector('section[data-ready="true"]', { timeout: 20000 });
        await scroller.waitForTimeout(1200);
        // 生产结构断言：舞台必须由 data-welcome-stage 标记、正好一屏高，旅程为 5.5 屏。
        const journey = await scroller.evaluate(() => {
          const el = document.querySelector('section[aria-label="MemoGrad 产品介绍"]');
          const stage = el.querySelector("[data-welcome-stage]");
          return { height: el.offsetHeight, stage: stage?.clientHeight ?? 0, viewport: innerHeight };
        });
        assert.ok(journey.stage > 0, "the journey must expose its sticky stage via data-welcome-stage");
        assert.ok(Math.abs(journey.stage - journey.viewport) <= 1, `the stage must stay one viewport tall (${journey.stage} vs ${journey.viewport})`);
        assert.ok(Math.abs(journey.height - journey.stage * 5.5) <= 2, `the journey must stay 5.5 stages tall (${journey.height} vs ${journey.stage * 5.5})`);
        console.log("PASS", name, "production stage geometry");
        const readScene = () => scroller.evaluate(() => {
          const el = document.querySelector('section[aria-label="MemoGrad 产品介绍"]');
          return { y: Math.round(scrollY), scene: el.getAttribute("data-scene"), canvas: Math.round(el.querySelector("canvas").clientHeight) };
        });
        // 第四幕交接点必须单调：向下滚动时场景不得回退（旧实现会出现 3/2/3 跳变），画布高度需与场景一致。
        const sweep = [];
        for (const offset of [1900, 1960, 2000, 2030, 2060, 2100, 2160]) {
          await scroller.evaluate(y => window.scrollTo(0, y), offset);
          await scroller.waitForTimeout(900);
          sweep.push({ offset, ...(await readScene()) });
        }
        const scenes = sweep.map(sample => Number(sample.scene));
        assert.deepEqual(scenes, [...scenes].sort((a, b) => a - b), `scene must never step back while scrolling down: ${JSON.stringify(sweep)}`);
        assert.ok(sweep.every(sample => (Number(sample.scene) === 3) === (sample.canvas < journey.stage)), `canvas height must follow the scene: ${JSON.stringify(sweep)}`);
        console.log("PASS", name, `scene 3 handoff stays monotonic (${scenes.join(",")})`);
        // 第四幕画布带 margin-top 与 translate/scale：热点必须按真实渲染盒落在画面上（修复前偏上约 124px）。
        // 先进入第四幕稳定区（caption 到 1 热点才显示），再触发一帧让 align() 用当前画布盒重算。
        await scroller.evaluate(() => window.scrollTo(0, 2400));
        await scroller.waitForFunction(() => document.querySelector("[data-hotspot]")?.hidden === false, undefined, { timeout: 8000 });
        await scroller.waitForTimeout(900);
        await scroller.mouse.move(viewport.width / 2, viewport.height / 2);
        const hotspot = await scroller.evaluate(() => {
          const el = document.querySelector('section[aria-label="MemoGrad 产品介绍"]');
          const button = el.querySelector("[data-hotspot]");
          const canvas = el.querySelector("canvas");
          const stage = el.querySelector("[data-welcome-stage]");
          if (!button?.dataset.canvasArea) return null;
          const area = JSON.parse(button.dataset.canvasArea);
          const canvasBox = canvas.getBoundingClientRect();
          const stageBox = stage.getBoundingClientRect();
          const scaleX = canvasBox.width / canvas.clientWidth;
          const scaleY = canvasBox.height / canvas.clientHeight;
          const expected = {
            left: canvasBox.left - stageBox.left + area.left * scaleX,
            top: canvasBox.top - stageBox.top + area.top * scaleY,
          };
          const box = button.getBoundingClientRect();
          return {
            dx: Math.round(box.left - stageBox.left - expected.left),
            dy: Math.round(box.top - stageBox.top - expected.top),
            canvasOffset: Math.round(canvasBox.top - stageBox.top),
            canvasShrunk: Math.round(stageBox.height - canvasBox.height),
            rawOffset: Math.round(expected.top - area.top),
            scene: el.getAttribute("data-scene"),
          };
        });
        assert.ok(hotspot, "scene 4 must position its hotspot from the rendered canvas");
        assert.equal(hotspot.scene, "3", "the hotspot coordinate check must run in scene 4");
        assert.ok(hotspot.canvasOffset > 40, `scene 4 canvas must sit below the stage top (${hotspot.canvasOffset}px)`);
        assert.ok(hotspot.canvasShrunk > 40, `scene 4 canvas must be shorter than the stage (${hotspot.canvasShrunk}px)`);
        assert.ok(hotspot.rawOffset > 50, `the canvas offset must really shift hotspot coordinates (${hotspot.rawOffset}px)`);
        assert.ok(Math.abs(hotspot.dx) <= 2 && Math.abs(hotspot.dy) <= 2, `hotspot must match the rendered canvas area (dx=${hotspot.dx}, dy=${hotspot.dy})`);
        console.log("PASS", name, `scene 4 hotspot tracks the canvas (${hotspot.rawOffset}px offset absorbed)`);
        // 从第四幕连续下滑到第五幕：过程不得倒退，落点必须越过旅程进入功能区。
        await scroller.evaluate(y => window.scrollTo(0, y), journey.height - journey.stage - 60);
        await scroller.waitForTimeout(1800);
        await scroller.mouse.move(viewport.width / 2, viewport.height / 2);
        let previous = (await readScene()).y;
        const backward = [];
        let wheels = 0;
        for (; wheels < 45 && previous <= journey.height + 200; wheels++) {
          await scroller.mouse.wheel(0, 190);
          await scroller.waitForTimeout(60);
          const { y } = await readScene();
          if (y < previous - 4) backward.push(`${previous}->${y}`);
          previous = y;
        }
        for (let i = 0; i < 18; i++) {
          await scroller.waitForTimeout(110);
          const { y, scene } = await readScene();
          if (y < previous - 4) backward.push(`${previous}->${y}`);
          previous = y;
          assert.equal(scene, "3", "scene 4 must stay active while leaving the journey");
        }
        assert.deepEqual(backward, [], `wheel must never scroll back inside scene 4: ${backward.join(", ")}`);
        assert.ok(previous > journey.height + 100, `continuous wheel must reach the next section (${previous} <= ${journey.height})`);
        const featuresVisible = await scroller.locator('[aria-labelledby="features-title"]').evaluate(el => {
          const box = el.getBoundingClientRect();
          return box.top < innerHeight && box.bottom > 0;
        });
        assert.equal(featuresVisible, true, "the features section must be reachable after scene 4");
        console.log("PASS", name, `scene 4 scroll into next section stays forward (${wheels} wheels, ${previous}px)`);
        // 用户滚动优先：程序运镜在未钉住尾部也必须被中断，且不会被 syncScroll 拉回旅程。
        await scroller.evaluate(() => document.querySelector("[data-playback]").click());
        await scroller.waitForTimeout(1200);
        assert.equal(await scroller.locator("[data-playback]").getAttribute("aria-label"), "暂停动画", "the tour must start from the playback button");
        await scroller.evaluate(h => window.scrollTo(0, h + 300), journey.height);
        await scroller.waitForTimeout(800);
        assert.equal(await scroller.locator("[data-playback]").getAttribute("aria-label"), "播放动画", "scrolling below the pinned range must interrupt the tour");
        assert.ok(await scroller.evaluate(h => scrollY >= h + 250, journey.height), "the interrupted tour must not pull the page back into the journey");
        console.log("PASS", name, "scroll below the pinned range interrupts the tour");
      } finally {
        await animated.close();
      }
    }
  } finally {
    await browser.close();
  }
}
