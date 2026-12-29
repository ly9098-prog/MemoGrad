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
  const tag = ({ 'wx-view': 'div', 'wx-text': 'span', 'wx-button': 'button', 'wx-image': 'img', 'wx-input': 'input' })[node.tag]
  if (!tag) return ''
  const attributes = ['class', 'style', 'value', 'placeholder'].filter(key => attr[key] != null)
    .map(key => ` ${key}="${escape(attr[key])}"`).join('') + (attr.disabled ? ' disabled' : '')
  return `<${tag}${attributes}>${['img', 'input'].includes(tag) ? '' : children() + `</${tag}>`}`
}

const bundle = process.env.FORMULA_FOLIO_WCC
const playwrightModule = process.env.FORMULA_FOLIO_PLAYWRIGHT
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
