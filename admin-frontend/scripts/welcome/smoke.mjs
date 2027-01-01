import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const { chromium } = createRequire(import.meta.url)("playwright");
const url = process.argv[2] ?? "http://127.0.0.1:3000/welcome";
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });

async function check(name, pattern, verify, initialize, options) {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 }, ...options });
  const errors = [];
  page.on("pageerror", error => {
    errors.push(error.message);
    console.error(name, error);
  });
  const blocked = Promise.withResolvers();
  const requested = page.waitForRequest(pattern);
  await page.route(pattern, async route => {
    await blocked.promise;
    await route.continue();
  });
  try {
    if (initialize) await page.addInitScript(initialize);
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await verify(page, requested, blocked.resolve);
    assert.deepEqual(errors, []);
    console.log("PASS", name);
  } finally {
    blocked.resolve();
    await page.close();
  }
}

async function selectPreview(page) {
  await page.locator('a[href="#features"]').click();
  await page.getByRole("button", { name: "真题套卷", exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#features img[alt="真题套卷界面示例"]')?.naturalWidth > 0);
}

try {
  await check("wheel follows native scroll between chapters", "**/run.glb", async page => {
    await page.waitForSelector('section[data-ready="true"]');
    await page.mouse.move(350, 300);
    for (const [delta, offset] of [[120, 120], [120, 240], [-120, 120], [480, 600]]) {
      await page.mouse.wheel(0, delta);
      await page.waitForFunction(target => scrollY === target, offset, { timeout: 5000 });
    }
    await page.waitForSelector('section[data-scene="1"]:not([data-flying])');
    assert.equal(await page.evaluate(() => scrollY), 600);
    const background = await page.locator("section[data-ready] canvas").evaluate(canvas =>
      getComputedStyle(canvas.parentElement, "::after").backgroundImage);
    assert.match(background, /radial-gradient.*linear-gradient/);
  });

  await check("preview selection survives hydration", "**/frog-desk.glb*", async (page, requested, release) => {
    await selectPreview(page);
    await requested;
    release();
    await page.waitForSelector('section[data-ready="true"][data-scene="3"] button[aria-label="切换下一页"]');
    assert.equal(await page.locator('#features [aria-pressed="true"]').innerText(), "真题套卷");
  });

  await check("startup deadline leaves the static preview usable", "**/frog-desk.glb*", async page => {
    await page.waitForSelector('[data-pending="false"][data-ready="false"]', { timeout: 16000 });
    await selectPreview(page);
  });

  await check("the latest home navigation overrides an earlier preview selection", "**/frog-desk.glb*", async (page, requested, release) => {
    await selectPreview(page);
    await page.getByRole("link", { name: "回到顶部", exact: true }).click();
    await requested;
    release();
    await page.waitForSelector('section[data-ready="true"]');
    await delay(1800);
    assert.equal(await page.locator("[data-scene]").getAttribute("data-scene"), "0");
    assert.equal(await page.evaluate(() => scrollY), 0);
  });

  for (const offset of [-1, 1]) {
    await check("fractional scroll " + offset + " resumes still wait for the runner", "**/run.glb", async (page, requested, release) => {
      await page.waitForSelector('section[data-ready="true"]');
      await page.getByRole("button", { name: "专项练习", exact: true }).click();
      await page.waitForFunction(() => {
        const stage = document.querySelector('[data-scene="1"]');
        return stage && !stage.hasAttribute("data-flying") && document.querySelector('[data-playback]')?.ariaLabel === "播放动画";
      });
      await page.evaluate(delta => window.scrollTo({ top: scrollY + delta, behavior: "instant" }), offset);
      await delay(900);
      await page.locator("[data-playback]").click();
      await requested;
      await delay(3100);
      assert.equal(await page.locator("[data-scene]").getAttribute("data-scene"), "1");
      release();
    });
  }

  for (const navigation of ["history", "home", "scroll"]) {
    await check("initial preview honors later " + navigation + " navigation", "**/frog-desk.glb*", async (page, requested, release) => {
      await selectPreview(page);
      if (navigation === "history") await page.goBack();
      else if (navigation === "home") await page.keyboard.press("Home");
      else await page.mouse.wheel(0, -5000);
      await page.waitForFunction(() => scrollY === 0);
      await requested;
      release();
      await page.waitForSelector('section[data-ready="true"]');
      await delay(1800);
      assert.equal(await page.locator("[data-scene]").getAttribute("data-scene"), "0");
      assert.equal(await page.evaluate(() => scrollY), 0);
    });
  }

  await check("midflight resume waits on a complete frame", /[/](?:run[.]glb|desk[.]webp)(?:[?]|$)/, async (page, requested, release) => {
    await page.waitForSelector('section[data-ready="true"]');
    await page.getByRole("button", { name: "专项练习", exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-scene="1"]') && document.querySelector('[data-playback]')?.ariaLabel === "播放动画");
    await page.evaluate(() => {
      const stage = document.querySelector("[data-scene]");
      window.scrollTo({ top: (stage.offsetHeight - stage.querySelector("canvas").clientHeight) / 3, behavior: "instant" });
    });
    await delay(1100);
    await page.evaluate(() => document.querySelector("[data-playback]").click());
    await requested;
    await page.waitForFunction(() => {
      const stage = document.querySelector('[data-scene="2"]');
      return stage?.style.getPropertyValue("--caption") === "1";
    }, undefined, { timeout: 6000 });
    const poster = page.locator('img[src="/welcome/run-poster.webp"]');
    await poster.waitFor();
    assert.equal(await poster.evaluate(image => getComputedStyle(image).opacity), "1");
    release();
  });

  await check("runway preheats during the character download", "**/run.glb", async (page, requested, release) => {
    await page.waitForSelector('section[data-ready="true"]');
    await page.getByRole("button", { name: "错题复盘", exact: true }).click();
    await requested;
    await page.waitForFunction(() => window.welcomeRunwayPasses >= 3);
    release();
    await page.waitForSelector('section[data-scene="2"] [data-boost]:enabled');
  }, () => {
    window.welcomeRunwayPasses = 0;
    const prototype = WebGL2RenderingContext.prototype;
    const scissor = prototype.scissor;
    prototype.scissor = function (...args) {
      if (args[2] === 0 && args[3] === 0) window.welcomeRunwayPasses++;
      return scissor.apply(this, args);
    };
  });

  await check("a stationary phone does not redraw while the next image is pending", "**/practice.webp*", async page => {
    await page.waitForSelector('section[data-ready="true"]');
    await page.getByRole("button", { name: "小程序一览", exact: true }).click();
    await page.getByRole("button", { name: "切换下一页", exact: true }).waitFor();
    await page.waitForFunction(() => performance.now() - window.welcomeLastClear > 600);
    await page.evaluate(() => document.querySelector("[data-playback]").click());
    await delay(2400);
    const before = await page.evaluate(() => window.welcomeClears);
    await delay(1600);
    const clears = await page.evaluate(() => window.welcomeClears) - before;
    assert.ok(clears <= 2, "Unexpected stationary redraws: " + clears);
    await page.getByRole("button", { name: "考研 408", exact: true }).click();
    await page.waitForSelector('section[data-scene="0"]');
  }, () => {
    window.welcomeClears = 0;
    window.welcomeLastClear = performance.now();
    const prototype = WebGL2RenderingContext.prototype;
    const clear = prototype.clear;
    prototype.clear = function (...args) {
      window.welcomeClears++;
      window.welcomeLastClear = performance.now();
      return clear.apply(this, args);
    };
  });

  await check("tour excludes hidden time and holds for the runner", "**/run.glb", async (page, requested, release) => {
    const previews = [];
    page.on("request", request => {
      if (/[/](desk|practice|exam|report)[.]webp/.test(request.url())) previews.push(request.url());
    });
    await page.locator("[data-playback]").click();
    await page.waitForSelector('section[data-scene="1"]');
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await delay(8800);
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction(() => {
      const stage = document.querySelector('[data-scene="1"]');
      if (!stage) return false;
      const travel = stage.offsetHeight - stage.querySelector("canvas").clientHeight;
      return Math.abs(-stage.getBoundingClientRect().top - travel * 4 / 18) < 2;
    });
    await requested;
    await delay(2700);
    assert.equal(await page.locator("[data-scene]").getAttribute("data-scene"), "1");
    assert.deepEqual(previews, []);
    release();
    await page.waitForSelector('section[data-scene="2"] [data-boost]');
    assert.equal(await page.locator("[data-boost]").innerText(), "按住加速");
    await page.waitForSelector('section[data-scene="3"]');
    await page.waitForSelector('[data-playback][aria-label="播放动画"]');
    assert.equal(await page.locator('#features [aria-pressed="true"]').innerText(), "错题复盘");
  });

  await check("touch tour prioritizes the runway and a reverse swipe settles on study", "**/run.glb", async (page, requested, release) => {
    const poses = [];
    page.on("request", request => {
      if (request.url().includes("/frog-poses.bin")) poses.push(request.url());
    });
    await page.locator("[data-playback]").click();
    await requested;
    await page.waitForSelector('section[data-scene="1"]');
    await page.waitForFunction(() => {
      const poster = document.querySelector('img[src="/welcome/run-poster.webp"]');
      return poster?.naturalWidth > 0 && Number(getComputedStyle(poster).opacity) > .1;
    }, undefined, { timeout: 9000 });
    assert.deepEqual(poses, []);
    await page.locator("[data-playback]").click();
    release();
    await page.waitForSelector('section[data-scene="2"] [data-boost]:enabled');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 190, y: 420 }] });
    for (const y of [440, 470, 500, 530]) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 190, y }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForFunction(() => {
      const stage = document.querySelector('[data-scene="1"]');
      if (!stage || stage.querySelector("[data-playback]").ariaLabel !== "播放动画") return false;
      const travel = stage.offsetHeight - stage.querySelector("canvas").clientHeight;
      return Math.abs(-stage.getBoundingClientRect().top - travel * 4 / 18) < 2;
    }, undefined, { timeout: 6000 });
    assert.equal(poses.length, 1);
  }, undefined, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  await check("touch swipes tolerate jitter, controls and rapid repeated gestures", "**/frog-desk.glb*", async (page, requested, release) => {
    await requested;
    release();
    await page.waitForSelector('section[data-ready="true"]');
    const cdp = await page.context().newCDPSession(page);
    const swipe = async points => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [points[0]] });
      for (const point of points.slice(1)) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
        await delay(32);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const settled = async position => {
      await page.waitForFunction(expected => {
        const stage = document.querySelector("[data-scene]");
        const travel = stage.offsetHeight - stage.querySelector("canvas").clientHeight;
        const current = 2 - 18 * stage.getBoundingClientRect().top / travel;
        return Math.abs(current - expected) < .015
          && document.querySelector("[data-playback]").ariaLabel === "播放动画"
          && stage.style.getPropertyValue("--caption") === "1";
      }, position, { timeout: 10000 });
    };
    const home = async () => {
      await page.getByRole("button", { name: "考研 408", exact: true }).tap();
      await settled(2);
    };
    await settled(2);
    await swipe([{ x: 190, y: 475 }, { x: 208, y: 466 }, { x: 208, y: 420 }, { x: 208, y: 365 }, { x: 208, y: 315 }]);
    await settled(6);
    for (const selector of ['section a', '[data-playback]']) {
      await home();
      const bounds = await page.locator(selector).first().boundingBox();
      assert.ok(bounds);
      const x = bounds.x + bounds.width / 2;
      const y = bounds.y + bounds.height / 2;
      await swipe([0, 35, 80, 125, 160].map(distance => ({ x, y: y - distance })));
      await settled(6);
      assert.equal(page.url(), url);
    }
    await home();
    const upward = [475, 435, 395, 355, 315].map(y => ({ x: 200, y }));
    await swipe(upward);
    await swipe(upward);
    await settled(10);
    const downward = [315, 355, 395, 435, 475].map(y => ({ x: 200, y }));
    await swipe(downward);
    await swipe(downward);
    await settled(2);
    await page.getByRole("button", { name: "错题复盘", exact: true }).tap();
    await settled(10);
    await page.waitForSelector("[data-boost]:enabled");
    const boost = await page.locator("[data-boost]").boundingBox();
    assert.ok(boost);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart", touchPoints: [{ x: boost.x + boost.width / 2, y: boost.y + boost.height / 2 }],
    });
    await page.waitForFunction(() => Number(document.querySelector("[data-boost]").style.getPropertyValue("--boost")) > .3);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await settled(10);
  }, undefined, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  await check("manual navigation bypasses missing assets and permits retry", "**/run.glb", async (page, requested, release) => {
    const preview = "**/desk.webp*";
    await page.route(preview, route => route.abort());
    const navigation = page.locator('nav[aria-label="场景切换"]');
    await navigation.getByRole("button", { name: "错题复盘" }).click();
    await requested;
    await page.waitForFunction(() => document.querySelector('img[src="/welcome/run-poster.webp"]')?.naturalWidth > 0);
    await navigation.getByRole("button", { name: "小程序一览" }).click();
    const retry = page.getByRole("button", { name: "预览加载失败，点击重试" });
    await retry.waitFor();
    assert.match(await retry.evaluate(button => getComputedStyle(button, "::before").backgroundImage), /phone-poster[.]webp/);
    await page.unroute(preview);
    await retry.click();
    await page.getByRole("button", { name: "切换下一页" }).waitFor();
    release();
  });

  await check("stalled preview requests time out and recover on retry", "**/desk.webp*", async (page, requested, release) => {
    await page.waitForSelector('section[data-ready="true"]');
    await page.getByRole("button", { name: "小程序一览", exact: true }).click();
    await requested;
    const retry = page.getByRole("button", { name: "预览加载失败，点击重试", exact: true });
    await retry.waitFor({ timeout: 35000 });
    release();
    await retry.click();
    await page.getByRole("button", { name: "切换下一页", exact: true }).waitFor();
  });

  await check("progressing slow model downloads finish without fallback", "**/run.glb", async (page, requested, release) => {
    release();
    await page.waitForSelector('section[data-ready="true"]');
    const failures = [];
    const fallbacks = [];
    page.on("requestfailed", request => { if (request.url().includes("/models/")) failures.push(request.url()); });
    page.on("request", request => { if (request.url().endsWith("/frog.glb")) fallbacks.push(request.url()); });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false, latency: 60, downloadThroughput: 200 * 1024, uploadThroughput: 512 * 1024,
    });
    await page.getByRole("button", { name: "专项练习", exact: true }).click();
    await requested;
    await page.getByRole("button", { name: "点按打招呼，连点逗笑奶蛙", exact: true }).waitFor({ timeout: 65000 });
    assert.deepEqual(failures, []);
    assert.deepEqual(fallbacks, []);
  });
} finally {
  await browser.close();
}
