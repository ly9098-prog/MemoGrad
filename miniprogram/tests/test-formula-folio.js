const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { test } = require('node:test')

const root = path.resolve(__dirname, '..')
const filename = path.join(root, 'subpackages/formulas/library/index.js')
const requireLibrary = createRequire(filename)
global.wx = {
  getWindowInfo: () => ({ windowWidth: 375 }),
  getDeviceInfo: () => ({ system: 'Node test' }),
  getStorageSync: () => '',
}

function fixture() {
  let definition, saved = null, valid = true
  const opened = [], reads = []
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    console, setTimeout, clearTimeout, Page: value => { definition = value },
    require(name) {
      if (name.endsWith('formula-reader-state')) return {
        readSequence(...args) { reads.push(args); return saved },
      }
      return requireLibrary(name)
    },
  })
  const page = {
    ...definition,
    data: structuredClone(definition.data),
    librarySessionValid: () => valid,
    goToReader: event => { opened.push(event.currentTarget.dataset.id) },
  }
  Object.assign(page.data, { initialLoading: false, formulas: [{ id: 11 }, { id: 22 }] })
  return { page, opened, reads, save(value) { saved = value }, expireSession() { valid = false } }
}

function allNodes(nodes) {
  return (nodes || []).flatMap(node => [node, ...allNodes(node.children)])
}

function text(nodes) {
  return allNodes(nodes).filter(node => node.type === 'text').map(node => node.text).join('')
}

test('continue uses the existing sequence and leaves navigation and reader mode to the original handler', () => {
  const h = fixture()
  h.save({ ids: [11, 22], index: 1 })
  Object.assign(h.page.data, {
    activeSubject: 'exam408', activeStudyCardType: 'definition', activeChapterId: 7,
    searchValue: '缓存', onlyFavorites: true, recitationMode: true,
    activeTags: [9], tags: [{ id: 9, code: 'basic' }],
  })
  h.page.continueReading()
  assert.deepEqual(h.opened, [22])
  assert.equal(h.reads.length, 1)
  const filters = h.reads[0][2]
  assert.equal(filters.subject_code, 'exam408')
  assert.equal(filters.exam_scope, 'exam408')
  assert.equal(filters.chapter_id, 7)
  assert.equal(filters.study_card_type, 'definition')
  assert.equal(filters.q, '缓存')
  assert.equal(filters.tags, 'basic')
  assert.equal(filters.favorite_only, true)
  assert.equal(h.page.data.recitationMode, true)
})

test('an expired or unavailable saved entry falls back to the first visible result', () => {
  const h = fixture()
  h.page.continueReading()
  h.save({ ids: [11, 33], index: 1 })
  h.page.continueReading()
  assert.deepEqual(h.opened, [11, 11])
})

test('continue cannot open stale cards during loading, failure, empty results or session change', () => {
  for (const patch of [{ initialLoading: true }, { loadError: true }, { formulas: [] }]) {
    const h = fixture()
    Object.assign(h.page.data, patch)
    h.page.continueReading()
    assert.deepEqual(h.opened, [])
    assert.deepEqual(h.reads, [])
  }
  const h = fixture()
  h.expireSession()
  h.page.continueReading()
  assert.deepEqual(h.opened, [])
})

test('formula previews reuse the math renderer without changing API content or producing diagnostic text', () => {
  const { page } = fixture()
  const rows = [{
    id: 1, title: '两个重要极限', summary: '原摘要保留',
    formula_blocks: [{ latex: '$x^2=1$' }, { latex: String.raw`\[\lim_{x\to 0}\frac{\sin x}{x}=1\]` }, { latex: 'z=3' }],
  }]
  const before = structuredClone(rows)
  const result = page.decorateFormulaItems(rows)[0]
  assert.deepEqual(rows, before)
  assert.deepEqual(result.formula_blocks, before[0].formula_blocks)
  assert.equal(result.summary, '原摘要保留')
  const nodes = allNodes(result.previewNodes)
  assert.ok(nodes.some(node => node.attrs && /\bkatex\b/.test(node.attrs.class || '')))
  assert.doesNotMatch(text(result.previewNodes), /z=3|KaTeX parse error|\\displaystyle|\\textstyle|\\lim/)
  assert.match(text(result.previewNodes), /lim/)
  assert.equal(result.titleText, '两个重要极限')
})

test('summary-only, empty and graph cards keep their original content semantics', () => {
  const { page } = fixture()
  const result = page.decorateFormulaItems([
    { id: 1, title: '定义', summary: '这是摘要' },
    { id: 2, title: '没有摘要' },
    { id: 3, title: '函数图', card_type: 'function_graph', summary: '函数图摘要', formula_blocks: [{ latex: 'y=x' }] },
  ])
  assert.equal(text(result[0].previewNodes), '这是摘要')
  assert.equal(result[1].previewNodes.length, 0)
  assert.equal(result[2].previewNodes.length, 0, 'graph cards use their full graph preview')
  assert.equal(result[2].summary, '函数图摘要')
})

const bundle = process.env.FORMULA_FOLIO_WCC
test('native template renders honest counts, original actions, graph state and guest restrictions', { skip: !bundle }, () => {
  const native = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(fs.readFileSync(bundle, 'utf8'), native)
  const render = native.$gwx('subpackages/formulas/library/index.wxml')
  const { page } = fixture()
  const rows = page.decorateFormulaItems([{ id: 1, title: '条目', summary: '摘要', is_favorited: true }])
  const base = { ...page.data, formulas: rows, favoriteIds: [1, 2], total: 17, hasMore: true }
  const tree = data => {
    native.fixtureJSON = JSON.stringify(data)
    return render(vm.runInContext('JSON.parse(fixtureJSON)', native))
  }
  const nodes = value => typeof value === 'object' && value ? [value, ...(value.children || []).flatMap(nodes)] : []
  const byClass = (value, name) => nodes(value).filter(node => String(node.attr && node.attr.class || '').split(/\s+/).includes(name))
  const words = value => typeof value === 'object' && value ? (value.children || []).map(words).join('') : String(value || '')
  const rendered = tree(base)
  assert.match(words(byClass(rendered, 'fl-masthead-meta')[0]), /共 17 条.*待温 2/)
  assert.equal(byClass(rendered, 'fl-subject-select')[0].attr.bindtap, 'toggleSubjectPicker')
  assert.equal(byClass(rendered, 'fl-subject-switch-icon')[0].attr.src, '/assets/icons/mobile-controls/chevron-down.svg')
  const subjectSheet = tree({
    ...base,
    showSubjectPicker: true,
    subjects: [
      { code: 'math', name: '数学', active: true, count: 238 },
      { code: 'math2_linear_algebra', name: '线性代数', active: false, count: 32 },
      { code: 'exam408', name: '计算机综合', active: false, count: 135 },
    ],
  })
  const subjectOptions = byClass(subjectSheet, 'fl-subject-option')
  assert.equal(words(byClass(subjectSheet, 'fl-subject-sheet-title')[0]), '选择学科')
  assert.equal(words(byClass(subjectSheet, 'fl-subject-sheet-subtitle')[0]), '切换当前速记卡库')
  assert.deepEqual(subjectOptions.map(words), ['01数学当前', '02线性代数32', '03计算机综合135'])
  assert.equal(byClass(subjectOptions[0], 'fl-subject-current').length, 1)
  assert.equal(byClass(subjectOptions[0], 'fl-subject-option-check').length, 1)
  assert.equal(byClass(subjectOptions[1], 'fl-subject-current').length, 0)
  assert.equal(byClass(subjectOptions[1], 'fl-subject-option-check').length, 0)
  assert.equal(byClass(rendered, 'fl-card-preview').length, 1)
  assert.equal(byClass(rendered, 'fl-bookmark-icon')[0].attr.src, '/subpackages/formulas/assets/folio/bookmark-filled.svg')
  assert.equal(byClass(rendered, 'fl-random-action')[0].attr.bindtap, 'goToRandom')
  assert.equal(byClass(rendered, 'fl-review-action')[0].attr.bindtap, 'goToFavorites')
  assert.match(words(byClass(tree({ ...base, hasMore: false }), 'fl-masthead-meta')[0]), /共 1 条/)
  const guest = tree({ ...base, guestMode: true, favoriteIds: [] })
  assert.equal(byClass(guest, 'fl-review-action')[0].attr.disabled, true)
  assert.equal(byClass(guest, 'fl-quick-favorites').length, 0)
  assert.equal(byClass(guest, 'fl-favorite-btn')[0].attr.ariaDisabled, 'true')
  const graph = tree({ ...base, activeLibraryType: 'function_graph' })
  assert.equal(byClass(graph, 'fl-card-preview').length, 0)
  assert.equal(byClass(graph, 'fl-graph-preview').length, 1)
  for (const patch of [{ initialLoading: true }, { loadError: true }, { formulas: [] }]) {
    assert.equal(byClass(tree({ ...base, ...patch }), 'fl-continue')[0].attr.disabled, true)
  }
})
