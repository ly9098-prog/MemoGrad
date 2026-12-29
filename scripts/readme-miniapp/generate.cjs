#!/usr/bin/env node
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { spawnSync, execFileSync } = require('node:child_process');
const { createRenderer, escape } = require('./source-renderer.cjs');
const { groups, exclusions, buildFixtures } = require('./fixtures.cjs');
const { renderCanvas } = require('./browser-canvas.cjs');
const repo = path.resolve(__dirname, '../..'), root = path.join(repo, 'miniprogram');
const output = path.join(repo, 'assets/miniprogram-overview'), screens = path.join(output, 'screens');
const draft = process.argv.includes('--draft'), composeOnly = process.argv.includes('--compose-only');
const hash = data => createHash('sha256').update(data).digest('hex');
const captureInputs = () => Object.fromEntries(['fixtures.cjs', 'runtime.css', 'source-renderer.cjs', 'browser-canvas.cjs'].map(file => [file, hash(fs.readFileSync(path.join(__dirname, file)))]));
function dependency(name, environment) {
  try { return require(process.env[environment] || name); }
  catch { throw Error('Missing ' + name + '; set ' + environment + ' to its existing module directory. See README.md in this script directory.'); }
}
function webp(png, destination) {
  execFileSync(process.env.PYTHON || 'python3', ['-c',
    'from PIL import Image;import sys;im=Image.open(sys.argv[1]);im.load();im.save(sys.argv[2],format="WEBP",lossless=True,method=6)', png, destination]);
}
function sheet(routeCount) {
  let number = 0;
  const coveredRoutes = new Set(groups.flatMap(group => group.pages.map(item => item[2]))).size;
  const sections = groups.map((group, index) => '<section><div class="section-heading"><span class="section-number">0' + (index + 1) + '</span><div><h2>' + group.title + '</h2><p>' + group.subtitle + '</p></div></div><div class="phones">' + group.pages.map(([id, label, route]) => {
    number++;
    return '<figure><div class="phone"><div class="volume"></div><div class="power"></div><div class="screen"><img src="screens/' + id + '.webp" alt="' + escape(label) + '"></div></div><figcaption><span>' + String(number).padStart(2, '0') + '</span>' + escape(label) + '</figcaption></figure>';
  }).join('') + '</div></section>').join('');
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MemoGrad 小程序页面总览</title><style>' + fs.readFileSync(path.join(__dirname, 'sheet.css'), 'utf8') + '</style><body><main><header><div class="brand"><img src="../../miniprogram/assets/icons/memograd-mark.svg" alt=""><span>MemoGrad</span><span class="platform">微信小程序</span></div><div class="intro"><h1>把刷过的题，<br>真正学会。</h1><div class="intro-note"><p>从一组练习，到下一次记住。</p><p>练习 · 复盘 · 间隔复习 · 知识速记</p><div class="coverage"><strong>' + number + '</strong><span>张页面预览<br>覆盖 ' + coveredRoutes + ' / ' + routeCount + ' 个注册路由</span></div></div></div></header>' + sections + '<footer><span>MemoGrad · 随时练，慢慢把知识留下来。</span><span>2026.12.29　｜　源码渲染预览 · 合成示例数据 · 非真机截图</span></footer></main></body></html>';
}
async function checkImages(page) {
  return page.locator('img').evaluateAll(async images => {
    const failed = [];
    await Promise.all(images.map(async image => { try { await image.decode(); } catch { failed.push(image.src); } }));
    return failed;
  });
}
async function main() {
  if (!process.env.WCC_PATH) throw Error('Set WCC_PATH to the installed WeChat DevTools wcc/wcc.exe.');
  const { chromium } = dependency('playwright', 'PLAYWRIGHT_MODULE');
  const renderer = createRenderer(root, process.env.WCC_PATH), fixtures = buildFixtures(root);
  const routes = [...renderer.app.pages, ...renderer.app.subPackages.flatMap(pkg => pkg.pages.map(route => pkg.root + '/' + route))];
  const selected = groups.flatMap(group => group.pages);
  let previous;
  if (composeOnly) {
    const reports = ['manifest.json', 'draft-manifest.json'].map(name => path.join(output, name)).filter(file => fs.existsSync(file)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    if (!reports.length) throw Error('Run a full capture before --compose-only.');
    previous = JSON.parse(fs.readFileSync(reports[0], 'utf8'));
    if (JSON.stringify(previous.captureInputs) !== JSON.stringify(captureInputs())) throw Error('Capture adapter or fixtures changed; recapture without --compose-only.');
    for (const [file, expected] of Object.entries(previous.sources)) {
      if (!fs.existsSync(path.join(repo, file)) || hash(fs.readFileSync(path.join(repo, file))) !== expected) throw Error('Capture source changed; recapture: ' + file);
    }
  }
  if (new Set(routes).size !== routes.length) throw Error('Duplicate registered route.');
  const coveredRoutes = new Set(selected.map(item => item[2])).size;
  if (new Set(selected.map(item => item[0])).size !== selected.length) throw Error('Duplicate preview ID.');
  for (const route of routes) if (!selected.some(item => item[2] === route) && !exclusions[route]) throw Error('Unaccounted route: ' + route);
  for (const [, , route] of selected) if (!routes.includes(route)) throw Error('Unregistered route: ' + route);
  if (coveredRoutes / routes.length < .8) throw Error('Coverage below 80%.');
  fs.mkdirSync(screens, { recursive: true });
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'memograd-overview-'));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, headless: true });
  const checks = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce', locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
    const page = await context.newPage();
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(root, 'app.json')).href);
    for (const [id, label, route] of selected) {
      const rendered = renderer.render(route, fixtures[id]);
      const png = path.join(temporary, id + '.png'), image = path.join(screens, id + '.webp');
      if (!composeOnly) {
        await page.setContent(rendered.document);
        await page.evaluate(() => document.fonts.ready);
        const failed = await checkImages(page);
        if (failed.length) throw Error('Image decode failed in ' + id + ': ' + failed.join(', '));
        // CSS entrance motion is frozen; actual native markup/styles stay intact.
        await renderCanvas(page, id, fixtures[id], root, renderer.evidence);
        await page.screenshot({ path: png, animations: 'disabled', timeout: 30000 });
        webp(png, image);
        console.log('Captured ' + label + ' · ' + route);
      } else if (!fs.existsSync(image)) throw Error('Missing existing capture: ' + image);
      else if (previous.pages.find(item => item.id === id)?.sha256 !== hash(fs.readFileSync(image))) throw Error('Capture changed; recapture: ' + id);
      checks.push({ id, label, route, screenshot: 'screens/' + id + '.webp', dimensions: [780, 1688], components: rendered.components,
        sha256: hash(fs.readFileSync(image)), state: id === 'recite' ? '背诵模式题面；与浏览共用 reader 路由' : '合成数据稳定态' });
    }
    const html = path.join(output, 'index.html');
    fs.writeFileSync(html, sheet(routes.length));
    const sheetContext = await browser.newContext({ viewport: { width: 1800, height: 1200 }, deviceScaleFactor: draft ? 2 / 3 : 2, reducedMotion: 'reduce' });
    const sheetPage = await sheetContext.newPage();
    await sheetPage.route(/^https?:/, route => route.abort());
    await sheetPage.goto(pathToFileURL(html).href);
    await sheetPage.evaluate(() => document.fonts.ready);
    const failed = await checkImages(sheetPage);
    if (failed.length) throw Error('Contact sheet contains undecodable images: ' + failed);
    const layout = await sheetPage.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
      frames: [...document.querySelectorAll('.phone')].map(el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }) }));
    if (layout.width !== 1800 || layout.frames.length !== selected.length || layout.frames.some(rect => rect.x < 0 || rect.x + rect.width > 1800 || rect.y < 0 || rect.y + rect.height > layout.height)) throw Error('Clipped phone frame or overflowing sheet.');
    const contactPng = path.join(temporary, 'overview.png');
    await sheetPage.screenshot({ path: contactPng, fullPage: true });
    const image = path.join(repo, draft ? 'assets/miniprogram-overview/draft.webp' : 'assets/miniprogram-overview.webp');
    webp(contactPng, image);
    for (const file of Object.keys(require.cache).filter(file => file.startsWith(root + path.sep))) renderer.evidence.set(path.relative(root, file), fs.readFileSync(file));
    for (const file of renderer.resources) renderer.evidence.set(file, fs.readFileSync(path.join(root, file)));
    const sources = { ...(previous?.sources || {}), ...Object.fromEntries([...renderer.evidence].sort(([a], [b]) => a.localeCompare(b)).map(([file, data]) => ['miniprogram/' + file, hash(data)])) };
    const report = { generatedDate: '2026-12-29', gitRevision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(),
      method: 'WeChat native wcc compiler VDOM + current WXSS + Chromium DOM adapter; no native runtime or device capture',
      syntheticData: true, network: 'blocked; no page lifecycle or API calls', viewport: [390, 844], deviceScaleFactor: 2,
      versions: { node: process.version, chromium: browser.version(), compilerSha256: hash(fs.readFileSync(process.env.WCC_PATH)) }, compiledTemplates: renderer.templateCount,
      captureInputs: captureInputs(),
      coverage: { denominator: routes.length, numerator: coveredRoutes, screenshots: selected.length, percent: Number((coveredRoutes / routes.length * 100).toFixed(1)), rule: 'Unique exact paths registered in app.json; reader browse/recite count once; no query states, dialogs or components counted as routes.' },
      output: { path: path.relative(repo, image), width: Math.round(layout.width * (draft ? 2 / 3 : 2)), height: Math.round(layout.height * (draft ? 2 / 3 : 2)), bytes: fs.statSync(image).size, sha256: hash(fs.readFileSync(image)) },
      pages: checks, excluded: routes.filter(route => !selected.some(item => item[2] === route)).map(route => ({ route, reason: exclusions[route] })), sources,
      limitations: ['Browser native-element, navigation/status/capsule adapters differ from WeChat.', 'No gestures, device fonts, performance, API or physical-device acceptance.', 'Statistics Canvas calls the actual pure trend renderer; page lifecycle does not run.'],
    };
    fs.writeFileSync(path.join(output, draft ? 'draft-manifest.json' : 'manifest.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ coverage: report.coverage, output: report.output, imagesDecoded: selected.length + 1, framesUnclipped: layout.frames.length }, null, 2));
  } finally { await browser.close(); fs.rmSync(temporary, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
