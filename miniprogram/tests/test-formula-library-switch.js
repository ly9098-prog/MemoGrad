const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

function fixture({ useCatalog = false } = {}) {
  let definition, measurement
  const pending = [], patches = []
  const session = { token: 'fixture' }
  const api = { request(...args) { const task = deferred(); pending.push({ ...task, args }); return task.promise } }
  const wx = {
    getWindowInfo: () => ({ windowHeight: 844 }),
    createSelectorQuery() {
      return { in() { return this }, select() { return this }, boundingClientRect() { return this },
        exec(callback) { measurement = callback } }
    },
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../subpackages/formulas/library/index.js'), 'utf8'), {
    Page: value => { definition = value }, wx, console, clearTimeout, setTimeout,
    require(name) {
      if (name.endsWith('/api')) return api
      if (name.endsWith('formula-reader-state')) return { sessionIdentity: () => session, sameSession: value => value === session }
      return {}
    },
  })
  const page = { ...definition, data: structuredClone(definition.data),
    setData(patch, callback) {
      patches.push(structuredClone(patch))
      Object.assign(this.data, patch)
      if (callback) callback.call(this)
    },
    decorateFormulaItems: rows => rows,
  }
  if (!useCatalog) page.loadCatalog = () => {}
  Object.assign(page.data, { initialLoading: false, contentReady: true, formulas: [{ id: 1 }], page: 2, total: 40 })
  page._scrollTop = 1000
  return { page, pending, patches, measure(rect = { top: -740, height: 2200 }) { if (measurement) measurement([rect]) } }
}

const change = (page, type) => page.onLibraryTypeChange({ currentTarget: { dataset: { type } } })
const settle = () => new Promise(resolve => setImmediate(resolve))

test('library toolbar aligns controls and keeps list metadata inside the list card', () => {
  const styles = fs.readFileSync(path.join(__dirname, '../subpackages/formulas/library/index.wxss'), 'utf8')
  const template = fs.readFileSync(path.join(__dirname, '../subpackages/formulas/library/index.wxml'), 'utf8')
  assert.match(styles, /\.fl-library-switch\s*\{[^}]*border-radius:\s*999px;/)
  assert.match(styles, /\.fl-library-tab\s*\{[^}]*border-radius:\s*999px;/)
  assert.match(styles, /\.fl-library-tab\.active\s*\{[^}]*background:\s*#FFFFFF/)
  assert.match(styles, /\.fl-filter-button\s*\{[^}]*position:\s*relative;[^}]*padding:\s*0 8px;/)
  assert.match(styles, /\.fl-search-box\s*\{[^}]*flex:\s*1 1 80%;/)
  assert.match(styles, /\.fl-search-row \.fl-filter-button\s*\{[^}]*width:\s*auto;[^}]*margin:\s*0 0 0 auto;[^}]*padding:\s*0 8px;/)
  assert.match(styles, /\.fl-list-head \.fl-quick-favorites\s*\{[^}]*width:\s*auto;[^}]*margin:\s*0 0 0 auto;/)
  assert.doesNotMatch(styles, /\.fl-filter-button\s*\{[^}]*border-radius:\s*999px;/)
  assert.match(styles, /\.fl-filter-button::before\s*\{[^}]*position:\s*absolute;[^}]*left:\s*0;[^}]*transform:\s*translateY\(-50%\);/)
  assert.match(styles, /\.fl-mode-switch\s*\{[^}]*border-radius:\s*999px;/)
  assert.match(styles, /\.fl-mode-switch::before\s*\{[^}]*border-radius:\s*999px;/)
  assert.match(styles, /\.fl-mode-tab\s*\{[^}]*border-radius:\s*999px;/)
  assert.match(styles, /\.fl-page\s*\{[^}]*radial-gradient\([\s\S]*linear-gradient\(/)
  assert.match(styles, /\.fl-sticky-tools\s*\{[^}]*background:\s*linear-gradient\(rgba\(/)
  assert.match(styles, /\.fl-sticky-tools\s*\{[^}]*padding:\s*4px 36rpx 6px;/)
  assert.match(styles, /\.fl-search-row\s*\{[^}]*margin-top:\s*8px;/)
  assert.match(styles, /\.fl-reading-tools\s*\{[^}]*width:\s*100%;[^}]*margin:\s*0;[^}]*padding:\s*6px 36rpx 8px;[^}]*box-sizing:\s*border-box;/)
  assert.doesNotMatch(styles, /\.fl-reading-tools\s*\{[^}]*background:\s*#FFFFFF;/)
  assert.match(styles, /\.fl-mode-switch\s*\{[^}]*flex:\s*1 1 0;[^}]*min-width:\s*0;/)
  assert.match(styles, /\.fl-random-action\s*\{[^}]*flex-shrink:\s*0;[^}]*border-radius:\s*999px;[^}]*background:\s*#FFFFFF;[^}]*white-space:\s*nowrap;/)
  assert.doesNotMatch(styles, /\.fl-random-action \.fl-ui-icon\s*\{[^}]*invert\(1\)/)
  assert.match(styles, /\.fl-list-head\s*\{[^}]*margin:\s*0;[^}]*padding:\s*0 12px;[^}]*height:\s*44px;[^}]*min-height:\s*44px;/)
  assert.match(styles, /\.fl-list\s*\{[^}]*margin:\s*0 24rpx;[^}]*border-radius:\s*18px;/)
  assert.match(template, /<view class="fl-list[\s\S]*?class="fl-list-head"/)
})

test('expanding and combining filters keeps the drawer open and resetting refreshes chapter counts', () => {
  const { page, pending } = fixture()
  let catalogRefreshes = 0
  page.loadCatalog = () => { catalogRefreshes++ }
  Object.assign(page.data, {
    activeSubject: 'exam408', chapters: [{ id: '12', name: '数据结构' }],
    tags: [{ id: 8, code: 'basic' }, { id: 9, code: 'high_frequency' }],
  })
  page.toggleMoreSheet()
  page.openTagPickerFromMore()
  page.onStudyCardTypeChange({ currentTarget: { dataset: { type: 'definition' } } })
  page.onChapterSelect({ currentTarget: { dataset: { id: '12' } } })
  for (const id of [8, 9]) page.onTagSelect({ currentTarget: { dataset: { id } } })
  assert.equal(page.data.showMoreSheet, true)
  assert.equal(page.data.allTagsVisible, true)
  assert.equal(page.data.chapters[0].active, true)
  assert.equal(pending.at(-1).args[2].tags, 'basic,high_frequency')
  assert.equal(pending.at(-1).args[2].chapter_id, 12)
  assert.equal(catalogRefreshes, 1)
  page.resetFilters()
  assert.equal(catalogRefreshes, 2)
  assert.equal(page.data.activeChapterId, null)
  assert.equal(page.data._shownActiveTags.length, 0)
  assert.equal(page.data.activeStudyCardType, '')
  assert.equal(page.data.showMoreSheet, false)
})

test('a catalog that removes the selected chapter reloads the result count from page one', async () => {
  const { page, pending } = fixture({ useCatalog: true })
  Object.assign(page.data, { activeChapterId: 12, page: 3, onlyFavorites: true })
  const catalog = page.loadCatalog()
  pending[0].resolve({ items: [{ code: 'math', children: [{ id: 15, name: '积分' }] }] })
  await catalog
  assert.equal(page.data.activeChapterId, null)
  assert.equal(pending[1].args[2].page, 1)
  assert.equal(pending[1].args[2].chapter_id, undefined)
  pending[1].resolve({ items: [{ id: 123 }], filtered_total: 1 })
  await settle()
  assert.equal(page.data.total, 1)
})

test('a library switch reserves the visible list footprint before clearing its data', async () => {
  const h = fixture()
  change(h.page, 'function_graph')
  h.measure()
  const cleared = h.patches.find(patch => Array.isArray(patch.formulas) && !patch.formulas.length)
  assert.ok(cleared && cleared.resultsMinHeight >= 1584, 'the scrolled viewport stays inside the result shell during loading')
  assert.equal(h.page.data.contentReady, true, 'loading another list does not restart page entry')
  h.pending[0].resolve({ items: [{ id: 2, isFunctionGraph: true }], total: 1 })
  await settle()
  assert.equal(h.page.data.formulas[0].id, 2)
  assert.ok(h.page.data.resultsMinHeight >= 1584, 'a shorter response must not clamp the current scroll position')
  h.page.onPageScroll({ scrollTop: 0 })
  assert.ok(h.page.data.resultsMinHeight < 844, 'scrolling back to the top releases retained space')
})

test('changing library supersedes pagination without getting stuck behind loadingMore', async () => {
  const h = fixture()
  const old = h.page.loadFormulas(false)
  assert.equal(h.pending.length, 1)
  change(h.page, 'function_graph')
  h.measure()
  assert.equal(h.pending.length, 2, 'the new library starts while the old pagination is pending')
  h.pending[1].resolve({ items: [{ id: 2, isFunctionGraph: true }], total: 1 })
  await settle()
  h.pending[0].resolve({ items: [{ id: 99 }], total: 40 })
  await old
  assert.deepEqual(Array.from(h.page.data.formulas, item => item.id), [2])
  assert.equal(h.page.data.initialLoading, false)
  assert.equal(h.page.data.loadingMore, false)
})

test('the latest rapid type switch wins both its measurement and network response', async () => {
  const h = fixture()
  change(h.page, 'function_graph'); h.measure()
  change(h.page, 'formula'); h.measure()
  assert.equal(h.pending.length, 2)
  h.pending[1].resolve({ items: [{ id: 3 }], total: 1 })
  await settle()
  h.pending[0].resolve({ items: [{ id: 99, isFunctionGraph: true }], total: 1 })
  await settle()
  assert.equal(h.page.data.activeLibraryType, 'formula')
  assert.deepEqual(Array.from(h.page.data.formulas, item => item.id), [3])
})

test('a measurement arriving after unload does not switch or load the page', () => {
  const h = fixture()
  change(h.page, 'function_graph')
  h.page.onUnload()
  const count = h.patches.length
  h.measure()
  assert.equal(h.patches.length, count)
  assert.equal(h.pending.length, 0)
})

test('a quick return to the current tab cancels a pending measurement', () => {
  const h = fixture()
  change(h.page, 'function_graph')
  change(h.page, 'formula')
  h.measure()
  assert.equal(h.page.data.activeLibraryType, 'formula')
  assert.equal(h.pending.length, 0)
})

test('hide invalidates a measurement even if the page becomes visible before it replies', () => {
  const h = fixture()
  change(h.page, 'function_graph')
  h.page.onHide()
  h.page._visible = true
  h.measure()
  assert.equal(h.page.data.activeLibraryType, 'formula')
  assert.equal(h.pending.length, 0)
})
