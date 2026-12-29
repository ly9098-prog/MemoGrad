const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')

const root = path.resolve(__dirname, '..')
const pageFile = 'subpackages/formulas/library/index'
const template = fs.readFileSync(path.join(root, pageFile + '.wxml'), 'utf8')
const styles = fs.readFileSync(path.join(root, pageFile + '.wxss'), 'utf8')
const controls = [...template.matchAll(/<button\b[^>]*?\sclass="([^"]+)"/g)].map(match => match[1])

test('all folio buttons participate in the scoped native-button reset', () => {
  assert.ok(controls.length >= 10)
  for (const classes of controls) {
    assert.ok(classes.split(/\s+/).includes('fl-button'), classes)
    const control = classes.split(/\s+/)[0]
    assert.ok(styles.includes((control === 'fl-mode-tab' ? '.fl-more-sheet .' : '.fl-page .') + control), classes + ' must override the scoped reset')
  }
  assert.match(styles, /\.fl-page \.fl-button\s*\{[^}]*width: auto;[^}]*margin: 0;[^}]*padding: 0;/)
  assert.match(styles, /\.fl-page \.fl-continue\s*\{[^}]*width: 77px;[^}]*max-width: 77px;/)
  assert.match(styles, /\.fl-search-row\s*\{[^}]*grid-template-columns: minmax\(0, 8fr\) minmax\(0, 2fr\)/)
  assert.match(styles, /\.fl-page \.fl-filter-button\s*\{[^}]*width: 100%;/)
})

function css(relative) {
  const filename = path.join(root, relative)
  return fs.readFileSync(filename, 'utf8').replace(/@import\s+['"]([^'"]+)['"];?/g,
    (_, name) => css(path.relative(root, path.resolve(path.dirname(filename), name))))
    .replace(/(^|\n)page\s*\{/g, '$1body {')
    .replace(/([\d.]+)rpx/g, 'calc($1 * 100vw / 750)')
}
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
function html(node) {
  if (node == null) return ''
  if (typeof node !== 'object') return escape(node)
  const attr = node.attr || {}
  const children = () => (node.children || []).map(html).join('')
  if (node.tag === 'wx-premium-nav') return '<div style="height:88px"></div>'
  if (node.tag === 'wx-motion-sheet' || node.tag === 'wx-app-dialog') return ''
  if (['wx-page', 'virtual', 'wx-block'].includes(node.tag)) return children()
  const tag = ({ 'wx-view': 'div', 'wx-scroll-view': 'div', 'wx-text': 'span', 'wx-button': 'button', 'wx-image': 'img', 'wx-input': 'input' })[node.tag]
  if (!tag) return ''
  const attributes = ['class', 'style', 'value', 'placeholder'].filter(key => attr[key] != null)
    .map(key => ` ${key}="${escape(attr[key])}"`).join('') + (attr.disabled ? ' disabled' : '') +
    (attr.src ? ` src="file://${root}${escape(attr.src)}"` : '')
  return `<${tag}${attributes}>${['img', 'input'].includes(tag) ? '' : children() + `</${tag}>`}`
}

const bundle = process.env.FORMULA_FOLIO_WCC
const playwrightModule = process.env.FORMULA_FOLIO_PLAYWRIGHT

test('filter reading modes retain reference icon semantics and rounded equal-width segments', () => {
  assert.match(styles, /\.fl-mode-switch \{[^}]*gap: 0;[^}]*height: 46px;[^}]*padding: 3px;[^}]*border: 0;[^}]*border-radius: 24px;/)
  assert.match(styles, /\.fl-more-sheet \.fl-mode-tab \{[^}]*flex: 1;[^}]*min-height: 40px;[^}]*border-radius: 20px;[^}]*font-size: 14px;/)
  const controls = [...template.matchAll(/<button[^>]*class="fl-mode-tab[^>]*>([\s\S]*?)<\/button>/g)]
  assert.equal(controls.length, 2)
  controls.forEach(control => { assert.match(control[0], /bindtap="setReaderMode"/); assert.match(control[1], /<image class="fl-mode-icon/) })
})

test('native filter template keeps both modes aligned with the panel and tags', {
  skip: !bundle || !playwrightModule,
}, async () => {
  const { chromium } = require(playwrightModule)
  const native = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(fs.readFileSync(bundle, 'utf8'), native)
  const render = native.$gwx(pageFile + '.wxml')
  const flat = node => node && typeof node === 'object' ? [node, ...(node.children || []).flatMap(flat)] : []
  const browser = await chromium.launch({
    ...(process.env.FORMULA_FOLIO_BROWSER ? { executablePath: process.env.FORMULA_FOLIO_BROWSER } : {}),
    headless: true, args: ['--no-sandbox'],
  })
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'formula-filter-native-'))
  const measurements = []
  try {
    for (const width of [320, 375, 430]) for (const recitationMode of [false, true]) {
      native.fixtureJSON = JSON.stringify({ showMoreSheet: true, recitationMode, activeSubject: 'math',
        activeLibraryType: 'formula', activeTags: [], chapters: [],
        tags: ['大纲必备', '常用推论', '基础', '高频', '易错', '必背'].map((name, index) => ({ id: index + 1, name })),
      })
      const tree = render(vm.runInContext('JSON.parse(fixtureJSON)', native))
      const nodes = flat(tree)
      const tabs = nodes.filter(node => String(node.attr?.class).split(/\s+/).includes('fl-mode-tab'))
      assert.deepEqual(tabs.map(node => node.attr['data-mode']), ['browse', 'recite'])
      assert.ok(tabs.every(node => node.attr.bindtap === 'setReaderMode'))
      const panel = nodes.find(node => String(node.attr?.class).split(/\s+/).includes('fl-more-sheet'))
      const filename = path.join(directory, 'filter.html')
      fs.writeFileSync(filename, `<!doctype html><meta charset="utf-8"><style>
        *{box-sizing:border-box}body{margin:0;font:14px Arial,sans-serif;background:#a7b3ac}button{border:0;font:inherit}img{object-fit:contain}
        ${css('app.wxss') + css('components/motion-sheet/index.wxss') + css(pageFile + '.wxss')}
        button:not([size=mini]){width:184px;margin-left:auto;margin-right:auto}
        .preview-surface{position:fixed;bottom:0;left:0;right:0;border-radius:6px 6px 0 0;background:#fff;overflow:hidden}.fl-filter-body{overflow:auto}
      </style><div class="fl-page"><div class="preview-surface"><div class="motion-sheet-grip"><div class="motion-sheet-grip-button"><div class="motion-sheet-handle"></div></div></div>${html(panel)}</div></div>`)
      const page = await browser.newPage({ viewport: { width, height: 844 } })
      try {
        await page.goto('file://' + filename)
        await page.locator('img').evaluateAll(async images => Promise.all(images.map(image => image.decode())))
        const measured = await page.evaluate(() => {
          const box = selector => { const element = document.querySelector(selector); const bounds = element.getBoundingClientRect(); const style = getComputedStyle(element); return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, radius: style.borderRadius, border: style.borderTopWidth, background: style.backgroundColor, color: style.color, font: style.fontSize, weight: style.fontWeight } }
          return { track: box('.fl-mode-switch'), tabs: [box('.fl-mode-tab:first-of-type'), box('.fl-mode-tab:last-child')], heading: box('.fl-filter-heading'), description: box('.fl-reading-description'), icon: box('.fl-mode-icon'), tools: box('.fl-reading-tools'), section: box('.fl-reading-section'), next: box('.fl-filter-section:nth-child(2) .fl-filter-heading'), overflow: document.documentElement.scrollWidth > innerWidth }
        })
        assert.equal(measured.overflow, false)
        assert.equal(measured.track.height, 46)
        assert.equal(measured.track.radius, '24px')
        assert.equal(measured.track.border, '0px')
        assert.ok(Math.abs(width - measured.track.x - measured.track.width - width * 36 / 750) < .02)
        assert.ok(measured.track.x > measured.heading.x + measured.heading.width)
        assert.ok(Math.abs(measured.tabs[0].width - measured.tabs[1].width) < .02)
        assert.equal(measured.tabs[0].height, 40)
        assert.equal(measured.tabs[1].x, measured.tabs[0].x + measured.tabs[0].width)
        assert.equal(measured.tabs[recitationMode ? 1 : 0].background, 'rgba(0, 0, 0, 0)')
        assert.equal(measured.tabs[recitationMode ? 1 : 0].color, 'rgb(31, 110, 89)')
        assert.equal(measured.tabs[recitationMode ? 0 : 1].color, 'rgb(105, 123, 116)')
        assert.equal(measured.tabs[0].radius, '20px')
        assert.equal(measured.tabs[0].font, '14px')
        assert.equal(measured.icon.width, 14)
        assert.ok(Math.abs(measured.section.y + measured.section.height / 2 + 10 - measured.track.y - measured.track.height / 2) < 1)
        assert.equal(measured.next.y - measured.track.y - measured.track.height, 24)
        const motion = await page.evaluate(async () => {
          const tools = document.querySelector('.fl-reading-tools')
          const track = document.querySelector('.fl-mode-switch')
          const thumb = document.querySelector('.fl-mode-thumb')
          const start = thumb.getBoundingClientRect().x
          const initial = track.getBoundingClientRect().width
          const distance = thumb.getBoundingClientRect().width
          tools.classList.toggle('is-recite')
          await new Promise(resolve => setTimeout(resolve, 85))
          const middle = thumb.getBoundingClientRect().x
          tools.classList.toggle('is-recite')
          await new Promise(resolve => setTimeout(resolve, 280))
          return { start, middle, end: thumb.getBoundingClientRect().x, distance,
            trackBefore: initial, trackAfter: track.getBoundingClientRect().width,
            duration: getComputedStyle(thumb).transitionDuration, count: document.querySelectorAll('.fl-mode-thumb').length }
        })
        assert.equal(motion.count, 1)
        assert.equal(motion.duration, '0.24s')
        assert.ok(Math.abs(motion.middle - motion.start) > 1 && Math.abs(motion.middle - motion.start) < motion.distance)
        assert.ok(Math.abs(motion.end - motion.start) < .1)
        assert.equal(motion.trackBefore, motion.trackAfter)
        measured.motion = motion
        measurements.push({ width, recitationMode, ...measured })
        if (process.env.FORMULA_FOLIO_SCREENSHOT_DIR) {
          fs.mkdirSync(process.env.FORMULA_FOLIO_SCREENSHOT_DIR, { recursive: true })
          await page.screenshot({ path: path.join(process.env.FORMULA_FOLIO_SCREENSHOT_DIR, `filter-${width}-${recitationMode ? 'recite' : 'browse'}.png`) })
        }
      } finally { await page.close() }
    }
    if (process.env.FORMULA_FOLIO_SCREENSHOT_DIR) fs.writeFileSync(path.join(process.env.FORMULA_FOLIO_SCREENSHOT_DIR, 'measurements.json'), JSON.stringify(measurements, null, 2))
  } finally { await browser.close(); fs.rmSync(directory, { recursive: true, force: true }) }
})
// Supply the existing WCC bundle and a local Playwright installation; no new
// miniprogram dependency or network access is required for this optional check.
test('native v2 button widths cannot stretch folio actions or displace the filter', {
  skip: !bundle || !playwrightModule,
}, async () => {
  const { chromium } = require(playwrightModule)
  const native = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(fs.readFileSync(bundle, 'utf8'), native)
  const render = native.$gwx(pageFile + '.wxml')
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'formula-folio-native-'))
  const browser = await chromium.launch({
    ...(process.env.FORMULA_FOLIO_BROWSER ? { executablePath: process.env.FORMULA_FOLIO_BROWSER } : {}),
    headless: true, args: ['--no-sandbox'],
  })
  try {
    for (const [guestMode, safeArea] of [[false, 0], [false, 34], [true, 0], [true, 34]]) {
      native.fixtureJSON = JSON.stringify({
        activeSubject: 'math', activeSubjectName: '数学', initialLoading: false, contentReady: true,
        formulas: [{ id: 1, titleText: '两个重要极限', previewNodes: [], tags: [], _entryState: 'done' }],
        favoriteIds: [], activeTags: [], _shownActiveTags: [], guestMode,
        activeLibraryType: 'formula', libraryTabs: [{ key: 'formula', active: true }, { key: 'function_graph', name: '函数图像' }],
        navHeight: 88, total: 1, hasMore: false,
      })
      const markup = html(render(vm.runInContext('JSON.parse(fixtureJSON)', native)))
      const filename = path.join(directory, 'page.html')
      fs.writeFileSync(filename, `<!doctype html><meta charset="utf-8"><style>
        *{box-sizing:border-box}body{margin:0}button,input{font:inherit}button{border:0}input{border:0;background:transparent}
        ${(css('app.wxss') + css(pageFile + '.wxss')).replaceAll('env(safe-area-inset-bottom)', safeArea + 'px')}
        /* Deliberately after page styles: scoped controls must beat the real
           native v2 selector rather than depending on stylesheet load order. */
        button:not([size=mini]){width:184px;margin-left:auto;margin-right:auto}
      </style>${markup}`)
      for (const width of [320, 375, 393, 430]) {
        const page = await browser.newPage({ viewport: { width, height: 812 } })
        try {
          await page.goto('file://' + filename)
          const measured = await page.evaluate(() => {
            const rect = selector => document.querySelector(selector).getBoundingClientRect()
            const resume = rect('.fl-continue'), filter = rect('.fl-filter-button'), search = rect('.fl-search-box'), row = rect('.fl-search-row')
            const centerY = box => (box.top + box.bottom) / 2
            const searchIcon = rect('.fl-search-icon'), filterIcon = rect('.fl-filter-surface .fl-ui-icon')
            const divider = getComputedStyle(document.querySelector('.fl-filter-button'), '::before')
            const actions = ['.fl-random-action', '.fl-review-action'].map(selector => {
              const box = rect(selector)
              return { left: box.left, right: box.right, height: box.height }
            })
            return { bottomGap: innerHeight - rect('.fl-review-action').bottom, resume: resume.width, right: resume.right,
              filter: filter.width, search: search.width, row: row.width, gap: filter.left - search.right, actions,
              rowCenter: centerY(row), searchCenter: centerY(search), filterCenter: centerY(filter),
              searchIconCenter: centerY(searchIcon), filterIconCenter: centerY(filterIcon),
              dividerWidth: divider.width, dividerHeight: divider.height, dividerBackground: divider.backgroundColor,
              overflow: document.documentElement.scrollWidth > innerWidth }
          })
          assert.equal(measured.bottomGap, 10 + Math.max(12, safeArea - 16))
          assert.equal(measured.resume, 77)
          assert.ok(Math.abs(width - measured.right - width * 40 / 750) < 1)
          assert.ok(Math.abs(measured.search / measured.filter - 4) < .01, JSON.stringify(measured))
          assert.ok(Math.abs(measured.search + measured.gap + measured.filter - measured.row) < .5)
          assert.equal(measured.gap, 0)
          for (const center of ['searchCenter', 'filterCenter', 'searchIconCenter', 'filterIconCenter']) {
            assert.ok(Math.abs(measured[center] - measured.rowCenter) < .5, `${center}: ${JSON.stringify(measured)}`)
          }
          assert.equal(measured.dividerWidth, '1px')
          assert.ok(Math.abs(parseFloat(measured.dividerHeight) - 17) < .01)
          assert.ok(measured.dividerBackground.includes('211, 223, 218'), measured.dividerBackground)
          assert.equal(measured.overflow, false)
          for (const action of measured.actions) {
            assert.ok(action.left >= 0 && action.right <= width)
            assert.ok(action.height >= 44)
          }
        } finally { await page.close() }
      }
    }
  } finally {
    await browser.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
