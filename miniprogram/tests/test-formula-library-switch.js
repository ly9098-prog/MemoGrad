const renderCache = require('../subpackages/formulas/utils/formula-render-cache')
const { applyDataPatch } = require('./helpers/set-data-patch')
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
      if (name.endsWith('formula-render-cache')) return renderCache
      if (name.endsWith('/api')) return api
      if (name.endsWith('formula-reader-state')) return { sessionIdentity: () => session, sameSession: value => value === session }
      return {}
    },
  })
  const page = { ...definition, data: structuredClone(definition.data),
    setData(patch, callback) {
      patches.push(structuredClone(patch))
      applyDataPatch(this.data, patch)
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

test('folio toolbar keeps one hairline, an inline search and every existing filter entry', () => {
  const styles = fs.readFileSync(path.join(__dirname, '../subpackages/formulas/library/index.wxss'), 'utf8')
  const template = fs.readFileSync(path.join(__dirname, '../subpackages/formulas/library/index.wxml'), 'utf8')
  const navStyles = fs.readFileSync(path.join(__dirname, '../components/premium-nav/premium-nav.wxss'), 'utf8')
  const navTemplate = fs.readFileSync(path.join(__dirname, '../components/premium-nav/premium-nav.wxml'), 'utf8')
  assert.match(styles, /\.fl-filter-row\s*\{[^}]*border-bottom: 1px solid #D3DFDA/)
  assert.match(styles, /\.fl-library-tab\.active::after\s*\{[^}]*bottom: -1px;[^}]*height: 1px;/)
  assert.doesNotMatch(styles, /\.fl-library-switch\s*\{[^}]*border-radius/)
  assert.match(styles, /\.fl-search-row\s*\{[^}]*grid-template-columns: minmax\(0, 8fr\) minmax\(0, 2fr\);[^}]*grid-template-rows: 35px;[^}]*gap: 0;[^}]*border-radius: 6px;[^}]*background: #E9F0ED/)
  assert.match(styles, /\.fl-search-input\s*\{[^}]*height: 35px;[^}]*min-height: 35px;[^}]*padding: 0;[^}]*line-height: 35px;/)
  assert.match(styles, /\.fl-page \.fl-filter-button\s*\{[^}]*width: 100%;[^}]*min-height: 44px;/)
  assert.match(styles, /\.fl-page \.fl-filter-button::before\s*\{[^}]*top: 50%;[^}]*width: 1px;[^}]*height: 17px;[^}]*background: #D3DFDA;[^}]*transform: translateY\(-50%\);/)
  assert.match(styles, /\.fl-page \.fl-filter-button \.fl-ui-icon\s*\{[^}]*width: 15px;[^}]*height: 15px;/)
  assert.match(styles, /\.fl-filter-surface\s*\{[^}]*height: 35px;[^}]*border-radius: 0 6px 6px 0;[^}]*background: transparent/)
  assert.match(template, /class="fl-filter-surface"[\s\S]*src="\/assets\/icons\/wrong-book\/settings\.svg"/)
  assert.ok(fs.existsSync(path.join(__dirname, '../assets/icons/wrong-book/settings.svg')))
  assert.doesNotMatch(styles, /\.fl-favorite-btn\.active\s*\{[^}]*background/)
  assert.match(template, /title="速记卡库" variant="folio" show-back="\{\{true\}\}"[^>]*bind:back="goBack"/)
  assert.match(navTemplate, /variant === 'folio'[^>]*chevron-left\.svg/)
  assert.match(navStyles, /\.premium-nav-folio \.premium-nav-copy\s*\{[^}]*left: 50%;[^}]*transform: translate\(-50%, -50%\);[^}]*text-align: center;/)
  assert.match(navStyles, /\.premium-nav-folio \.premium-nav-back\s*\{[^}]*width: 32px;[^}]*height: 32px;[^}]*background: #F6FAF8;/)
  assert.match(navStyles, /\.premium-nav-folio \.premium-nav-title\s*\{[^}]*color: #15392F;[^}]*font-size: 17px;[^}]*font-weight: 600;/)
  assert.match(template, /class="fl-masthead-meta"/)
  const subjectStart = template.indexOf('class="fl-subject-select ')
  const subjectMarkup = template.slice(subjectStart, template.indexOf('</view>', subjectStart))
  assert.match(subjectMarkup, /bindtap="toggleSubjectPicker"/)
  assert.match(subjectMarkup, /class="fl-subject-switch-icon"[^>]*src="\/assets\/icons\/mobile-controls\/chevron-down\.svg"[^>]*aria-hidden="true"/)
  assert.match(styles, /\.fl-subject-switch-icon\s*\{[^}]*flex: 0 0 14px/)
  assert.match(styles, /\.fl-subject-select\.is-open \.fl-subject-switch-icon\s*\{[^}]*rotate\(180deg\)/)
  const sheetStart = template.indexOf('<motion-sheet show="{{showMoreSheet}}"')
  assert.ok(template.indexOf('class="fl-reading-tools') > sheetStart, 'mode controls remain inside the filter sheet')
  for (const action of ['toggleSubjectPicker', 'toggleMoreSheet', 'toggleFavoritesOnly', 'onSearchInput', 'onSearchConfirm', 'onLibraryTypeChange']) {
    assert.ok(template.includes('="' + action + '"'), action)
  }
  assert.doesNotMatch(template, /class="fl-list-head"/, 'the masthead owns the count without adding another list toolbar')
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
