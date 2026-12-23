const assert = require('node:assert/strict')
const { test } = require('node:test')
const { fixture, deferred } = require('./helpers/wrong-book-request-fixture')
const { normalizeSearch } = require('../subpackages/study/wrong-book/utils/wrong-book-filter-flow')
const tree = require('../components/question-filter-panel/subject-tree')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function setup() {
  const f = fixture(), timers = new Map(), requests = []
  let serial = 0
  f.context.setTimeout = (callback, delay) => { timers.set(++serial, { callback, delay }); return serial }
  f.context.clearTimeout = id => timers.delete(id)
  f.api.get = (url, params) => {
    requests.push({ url, params: { ...params } })
    return Promise.resolve(url.endsWith('task-flow') ? { summary: {}, groups: [] }
      : { items: [{ id: params.keyword || 'all' }], total: 1, total_pages: 1 })
  }
  return { ...f, timers, requests,
    input(value, extra = {}) { f.page.onSearchInput({ detail: { value, ...extra } }) },
    fire() { const pending = [...timers.values()]; timers.clear(); pending.forEach(timer => timer.callback()) },
  }
}
const tick = () => new Promise(setImmediate)

test('search normalizes whitespace, preserves letters and caps input length', () => {
  assert.equal(normalizeSearch('  Cache \n 二叉树  '), 'Cache 二叉树')
  assert.equal(normalizeSearch('splay trees'), 'splay trees')
  assert.equal(normalizeSearch('树'.repeat(101)).length, 100)
})

test('typing is debounced once at 300ms and commits the same scope to list and flow', async () => {
  const f = setup()
  f.input('二'); f.input('二叉'); f.input('二叉树')
  assert.equal(f.requests.length, 0)
  assert.equal(f.timers.size, 1)
  assert.equal([...f.timers.values()][0].delay, 300)
  assert.equal(f.page.data.searchPending, true)
  f.fire(); await tick()
  assert.equal(f.requests.length, 2)
  assert(f.requests.every(request => request.params.keyword === '二叉树'))
  assert.equal(f.page.data.searchPending, false)
  assert.equal(f.page.data.keyword, '二叉树')
  const count = f.requests.length
  f.input('二叉树 '); f.fire(); await tick()
  assert.equal(f.requests.length, count)
})

test('keyboard search is immediate and clearing preserves subject/date filters', async () => {
  const f = setup()
  Object.assign(f.page.data, { selectedSubjectId: 17, dateFrom: '2026-10-01', dateTo: '2026-10-14' })
  f.input('Cache')
  f.page.onSearchConfirm({ detail: { value: 'Cache' } })
  assert.equal(f.timers.size, 0)
  await tick()
  assert.equal(f.requests.length, 2)
  f.page.clearSearch(); await tick()
  assert.equal(f.timers.size, 0)
  assert.equal(f.page.data.searchInput, '')
  assert.equal(f.page.data.keyword, '')
  const request = f.requests.at(-1)
  assert.equal(request.params.keyword, undefined)
  assert.equal(request.params.subject_id, 17)
  assert.equal(request.params.date_from, '2026-10-01')
})

test('a stale result cannot overwrite newer typing during the debounce window', async () => {
  const f = setup(), old = deferred()
  f.api.get = () => old.promise
  const request = f.page.loadList(true)
  f.input('树')
  old.resolve({ items: [{ id: 'old' }], total: 1, total_pages: 1, summary: {}, groups: [] })
  await request
  assert.equal(f.page.data.list.length, 0)
  assert.equal(f.page.data.searchPending, true)
  f.page.onUnload()
  assert.equal(f.timers.size, 0)
})

test('filter apply during debounce consumes the draft keyword and cancels the timer', async () => {
  const f = setup()
  f.page.setData({ subjectsLoaded: true })
  f.input('树')
  f.page.toggleFilter()
  f.page.selectSubject({ detail: { value: 9 } })
  f.page.applyFilters()
  await tick()
  assert.equal(f.timers.size, 0)
  assert.equal(f.page.data.keyword, '树')
  const searches = f.requests.filter(request => request.url === '/wrong-questions' || request.url.endsWith('task-flow'))
  assert.equal(searches.length, 2)
  assert(searches.every(request => request.params.keyword === '树' && request.params.subject_id === 9))
})

test('hiding cancels pending input and retains the draft query for the next show', () => {
  const f = setup()
  f.input('  Cache  ')
  f.page.onHide()
  assert.equal(f.timers.size, 0)
  assert.equal(f.page.data.keyword, 'Cache')
  assert.equal(f.page.data.searchPending, false)
  f.fire()
  assert.equal(f.requests.length, 0)
})

test('composition input waits for final text and clears bulk selection immediately', async () => {
  const f = setup()
  Object.assign(f.page.data, { selectedIds: [1], selectedIdMap: { 1: true }, selectedCount: 1 })
  f.input('shu', { isComposing: true })
  assert.equal(f.timers.size, 0)
  assert.equal(f.page.data.selectedCount, 0)
  f.input('树'); f.fire(); await tick()
  assert(f.requests.every(request => request.params.keyword === '树'))
})

test('tree preserves arbitrary hierarchy, opens the selected path and excludes duplicates/inactive nodes', () => {
  const roots = tree.normalizeTree([{ id: 1, name: '408', children: [
    { id: 2, name: '数据结构', children: [{ subject_id: 3, subject_name: '树' }] },
    { id: 4, name: '操作系统' }, { id: 5, name: '不可选', is_active: false },
  ] }, { id: 2, name: '重复' }])
  assert.deepEqual(tree.initialExpanded(roots, 3), { 1: true, 2: true })
  assert.deepEqual(tree.treeRows(roots, {}).filter(row => row.visible).map(row => row.value), [1])
  const rows = tree.treeRows(roots, tree.initialExpanded(roots, 3)).filter(row => row.visible)
  assert.deepEqual(rows.map(row => [row.value, row.depth]), [[1, 0], [2, 1], [3, 2], [4, 1]])
  assert.equal(rows[0].branch, true)
  assert.equal(rows[2].branch, false)
})

test('tree expansion is independent of selection and reopening restores the selected path', () => {
  const filename = path.resolve(__dirname, '../components/question-filter-panel/index.js')
  let definition
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    Component: value => { definition = value },
    require(name) { return name === '../../utils/api' ? {} : require(path.resolve(path.dirname(filename), name)) },
  })
  const c = { ...definition.methods, data: { ...structuredClone(definition.data), subjectId: 3,
    subjectCounts: [{ subject_id: 3, count: 1 }],
    subjectTree: [{ id: 1, name: '408', children: [{ id: 2, name: '数据结构', children: [{ id: 3, name: '树' }] }] }] },
    events: [], setData(patch) { Object.assign(this.data, patch) },
    triggerEvent(name, detail) { this.events.push({ name, detail }) },
  }
  c.syncSubjectTree(true)
  assert.equal(c.data.subjectRows.filter(row => row.visible).length, 3)
  c.toggleSubject({ currentTarget: { dataset: { value: 2 } } })
  assert.equal(c.data.subjectRows.filter(row => row.visible).length, 2)
  assert.equal(c.events.length, 0)
  c.selectSubject({ currentTarget: { dataset: { value: 1 } } })
  assert.equal(c.events[0].name, 'subjectchange')
  assert.equal(c.events[0].detail.value, 1)
  c.syncSubjectTree(true)
  assert.equal(c.data.subjectRows.filter(row => row.visible).length, 3)
})

test('empty subject branches are pruned and counts aggregate through retained ancestors', () => {
  const roots = tree.normalizeTree([{ id: 1, name: '408', children: [
    { id: 2, name: '数据结构', children: [{ id: 3, name: '树' }, { id: 4, name: '图' }] },
    { id: 5, name: '操作系统' },
  ] }, { id: 6, name: '数学', children: [{ id: 7, name: '高数' }] }, { id: 8, name: '英语' }])
  const pruned = tree.pruneTree(roots, [{ subject_id: 2, count: 2 }, { subject_id: '3', count: 4 },
    { subject_id: 5, count: 0 }, { subject_id: 7, count: -1 }, { subject_id: 8, count: 0 }])
  assert.deepEqual(pruned.map(node => node.value), [1])
  assert.equal(pruned[0].count, 6)
  assert.equal(pruned[0].children[0].count, 6)
  assert.deepEqual(pruned[0].children[0].children.map(node => node.value), [3])
  assert.deepEqual(tree.pruneTree(roots, []), [])
})

test('collapsing a branch preserves selected descendants and sibling expansion state', () => {
  const roots = tree.normalizeTree([{ id: 1, name: '408', children: [
    { id: 2, name: '数据结构', children: [{ id: 3, name: '树' }] },
    { id: 4, name: '组成原理', children: [{ id: 5, name: 'Cache' }] },
  ] }])
  const expanded = { 1: true, 2: false, 4: true }
  const rows = tree.treeRows(roots, expanded, 3)
  assert.equal(rows.find(row => row.value === 3).visible, false)
  assert.equal(rows.find(row => row.value === 2).containsSelected, true)
  assert.equal(rows.find(row => row.value === 5).visible, true)
  Object.assign(expanded, tree.selectedAncestors(roots, 3))
  const reopened = tree.treeRows(roots, expanded, 3)
  assert.equal(reopened.find(row => row.value === 3).visible, true)
  assert.equal(reopened.find(row => row.value === 5).visible, true)
})

if (process.argv[2]) {
  const context = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), context)
  const nodes = node => [node, ...(node.children || []).flatMap(child => child && typeof child === 'object' ? nodes(child) : [])]
  const hasClass = (node, name) => String(node.attr && node.attr.class || '').split(/\s+/).includes(name)
  test('native compact review mode exposes two one-tap choices without a picker', () => {
    const render = context.$gwx('subpackages/study/components/wrong-review-mode/index.wxml')
    for (const mode of ['read', 'blind']) {
      const all = nodes(render({ mode, compact: true, hidden: false }))
      assert.equal(all.some(node => node.tag === 'wx-picker'), false)
      const buttons = all.filter(node => node.tag === 'wx-button')
      assert.equal(buttons.length, 2)
      assert(buttons.every(node => node.attr.bindtap === 'changeMode'))
      assert.equal(buttons.find(node => hasClass(node, 'is-active')).attr['data-mode'], mode)
    }
  })
  test('native pending search hides stale list rows and renders the loading state', () => {
    const render = context.$gwx('subpackages/study/wrong-book/wrong-book.wxml')
    const all = nodes(render({ searchPending: true, loading: true, list: [{ id: 1 }], stats: {}, activeView: 'all' }))
    assert.equal(all.some(node => hasClass(node, 'question-row')), false)
    assert.equal(all.some(node => hasClass(node, 'list-skeleton')), true)
    assert.equal(all.some(node => node.tag === 'wx-wrong-book-empty'), false)
  })
  test('native subject rows keep collapsed descendants disabled and render aggregated counts', () => {
    const roots = tree.pruneTree(tree.normalizeTree([{ id: 1, name: '408', children: [
      { id: 2, name: '数据结构' }, { id: 3, name: '计算机网络' },
    ] }, { id: 4, name: '数学' }]), [{ subject_id: 2, count: 7 }])
    const render = context.$gwx('components/question-filter-panel/index.wxml')
    const all = nodes(render({ visible: true, subjectRows: tree.treeRows(roots, {}, 2),
      subjectId: 2, subjectTotal: 7, errorTypes: [], datePresets: [] }))
    const rows = all.filter(node => hasClass(node, 'subject-row-shell'))
    assert.equal(rows.length, 2)
    assert.equal(rows[0].attr.ariaHidden, false)
    assert.equal(rows[1].attr.ariaHidden, true)
    assert.equal(nodes(rows[1]).find(node => node.tag === 'wx-button').attr.disabled, true)
    assert.equal(nodes(rows[0]).find(node => hasClass(node, 'subject-count')).children.join(''), '7')
  })
}
