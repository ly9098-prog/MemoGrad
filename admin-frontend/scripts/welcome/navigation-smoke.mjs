import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium, webkit } = createRequire(import.meta.url)("playwright");
const base = process.argv[2] ?? "http://127.0.0.1:3000";
const welcomeUrl = new URL("/welcome", base).href;
const browserName = process.argv[3] ?? "chromium";
assert.ok(["chromium", "webkit"].includes(browserName), "Choose chromium or webkit");
const engine = browserName === "webkit" ? webkit : chromium;

for (const [device, viewport, hasTouch] of [
  ["desktop", { width: 1280, height: 800 }, false],
  ["tablet", { width: 834, height: 1194 }, true],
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
    const pending = Promise.withResolvers();
    const requested = Promise.withResolvers();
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
        const height = await scroller.evaluate(() => document.querySelector('section[aria-label="MemoGrad 产品介绍"]').offsetHeight);
        await scroller.evaluate(y => window.scrollTo(0, y), height - 900);
        await scroller.waitForTimeout(1500);
        const pinEnd = await scroller.evaluate(() => {
          const el = document.querySelector('section[aria-label="MemoGrad 产品介绍"]');
          const canvas = el.querySelector("canvas");
          return Math.round(el.getBoundingClientRect().top + scrollY + el.offsetHeight - (canvas?.clientHeight ?? 0));
        });
        await scroller.mouse.move(viewport.width / 2, viewport.height / 2);
        for (let i = 0; i < 12; i++) {
          await scroller.mouse.wheel(0, 120);
          await scroller.waitForTimeout(40);
          if (await scroller.evaluate(() => scrollY) > pinEnd + 150) break;
        }
        // 等滚轮事件全部落账再取基线，避免把尾部动量误判为回弹
        let wheeled = await scroller.evaluate(() => Math.round(scrollY));
        for (let i = 0; i < 25; i++) {
          await scroller.waitForTimeout(60);
          const next = await scroller.evaluate(() => Math.round(scrollY));
          if (next === wheeled) break;
          wheeled = next;
        }
        assert.ok(wheeled > pinEnd + 50, `wheel must cross the pinned end (${pinEnd})`);
        assert.ok(wheeled < height - 30, `wheel must stay inside the journey (${wheeled} < ${height})`);
        await scroller.waitForTimeout(2200);
        const settled = await scroller.evaluate(() => Math.round(scrollY));
        assert.ok(settled >= wheeled - 4, `scene 4 must not snap back (${wheeled} -> ${settled})`);
        console.log("PASS", name, "scene 4 scroll into next section stays put");
      } finally {
        await animated.close();
      }
    }
  } finally {
    await browser.close();
  }
}
