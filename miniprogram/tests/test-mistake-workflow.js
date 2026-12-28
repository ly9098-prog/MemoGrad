const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const fs = require('node:fs')
const vm = require('node:vm')
const directory = path.resolve(__dirname, '../subpackages/study/components/mistake-workflow')
const { buildWorkflow } = require(path.join(directory, 'view'))
const { start, trainableItems } = require('../subpackages/study/wrong-book/utils/wrong-book-workflow-practice')
const clone = value => JSON.parse(JSON.stringify(value))
const item = (id, extra = {}) => ({ id, question_id: id + 100, subject_id: 10,
  subject_code: 'computer_organization', question_type: 'single_choice',
  _cleanText: `题目 ${id}`, _masteryPercent: 45, _wrongCount: 3,
  _errorTypeLabel: '概念错误', _lastErrorLabel: '昨天', ...extra })

function component(groups = []) {
  let definition
  let timerId = 0
  let now = 1000
  const timers = new Map()
  vm.runInNewContext(fs.readFileSync(path.join(directory, 'index.js'), 'utf8'), {
    Component: value => { definition = value }, require: request => require(path.join(directory, request)),
    setTimeout: callback => { timers.set(++timerId, callback); return timerId },
    clearTimeout: id => timers.delete(id),
    Date: { now: () => now },
  })
  const events = []
  const instance = { ...definition.methods, data: { ...clone(definition.data), batchMode: false, launching: false },
    triggerEvent: (...args) => events.push(args),
    setData(patch, callback) { Object.assign(this.data, patch); if (callback) callback() },
  }
  const update = next => definition.observers.groups.call(instance, next)
  update(groups)
  return { instance, events, update, timers,
    time(value) { now = value },
    flushTimers() { for (const callback of [...timers.values()]) callback() },
    detach() { definition.lifetimes.detached.call(instance) },
    hide() { definition.pageLifetimes.hide.call(instance) },
  }
}

const step = (c, direction = 1) => c.stepHigh({ currentTarget: { dataset: { direction } } })
const animationEnd = (c, name = 'mw-deck-arrive-next', role = 'current') => c.onDeckAnimationEnd({
  currentTarget: { dataset: { cardRole: role } }, detail: { animationName: name },
})

test('detail scope follows the clicked category while bulk selection stays visible-only', () => {
  const { instance: c } = component([
    { key: 'high_frequency', total: 40, items: [item(1), item(2), item(3)] },
    { key: 'recent_added', total: 30, items: [item(4), item(5), item(6)] },
    { key: 'mastered', total: 20, items: [item(7)] },
    { key: 'today_due', total: 8, items: [item(8)] },
  ])
  assert.equal(c.getNavigationGroup(2), 'high_frequency')
  c.switchTab({ currentTarget: { dataset: { tab: 'recent' } } })
  assert.equal(c.getNavigationGroup(4), 'recent_added')
  assert.deepEqual(clone(c.getVisibleIds()), ['1', '4', '5', '6'])
  c.data.activeTab = 'mastered'
  assert.equal(c.getNavigationGroup(7), 'mastered')
  assert.equal(c.getNavigationGroup(4), '')
  assert.deepEqual(clone(c.getVisibleIds()), ['1', '7'])
  c.switchTab({ currentTarget: { dataset: { tab: 'rest' } } })
  assert.equal(c.data.activeTab, 'mastered')
  assert.equal(c.getNavigationGroup(8), '')
  assert.equal(c.getNavigationGroup(999), '')
})

test('workflow gestures use left previous / right next, then suppress the synthetic tap', () => {
  const { instance: c, events } = component([{ key: 'high', items: [item(1), item(2), item(3)] }])
  const start = { clientX: 160, clientY: 80 }
  for (const [dx, expected, direction] of [[-80, 3, 'prev'], [80, 1, 'next']]) {
    c.onDeckTouchStart({ touches: [start] })
    c.onDeckTouchEnd({ touches: [], changedTouches: [{ clientX: start.clientX + dx, clientY: 82 }] })
    assert.equal(c.data.currentHigh.id, expected)
    assert.equal(c.data.deckDirection, direction)
    animationEnd(c)
    const count = events.length
    c.selectQuestion({ currentTarget: { dataset: { deck: true, id: expected } } })
    assert.equal(events.length, count)
  }
})

test('vertical scrolling, short drags, pinch, cancellation and busy decks never switch', () => {
  for (const mode of ['vertical', 'short', 'pinch', 'cancel', 'launching', 'turning', 'single']) {
    const { instance: c } = component([{ key: 'high', items: mode === 'single' ? [item(1)] : [item(1), item(2)] }])
    if (mode === 'launching') c.data.launching = true
    if (mode === 'turning') c.data.deckTurning = true
    c.onDeckTouchStart({ touches: [{ clientX: 150, clientY: 80 }] })
    if (mode === 'vertical') c.onDeckTouchMove({ touches: [{ clientX: 150, clientY: 130 }] })
    if (mode === 'pinch') c.onDeckTouchMove({ touches: [{}, {}] })
    if (mode === 'cancel') c.onDeckTouchCancel()
    c.onDeckTouchEnd({ touches: [], changedTouches: [{ clientX: mode === 'short' ? 175 : 230, clientY: 80 }] })
    assert.equal(c.data.currentHigh.id, 1, mode)
  }
})

test('held scrolls and pinches stay tap-suppressed through their final finger release', () => {
  for (const mode of ['scroll', 'pinch']) {
    const f = component([{ key: 'high', items: [item(1), item(2)] }]), c = f.instance
    const finger = { clientX: 150, clientY: 80 }
    c.onDeckTouchStart({ touches: [finger] })
    c.onDeckTouchMove({ touches: mode === 'pinch' ? [finger, finger] : [{ clientX: 150, clientY: 180 }] })
    f.time(3000)
    if (mode === 'pinch') c.onDeckTouchEnd({ touches: [finger], changedTouches: [finger] })
    f.time(4000)
    c.onDeckTouchEnd({ touches: [], changedTouches: [finger] })
    const count = f.events.length
    c.selectQuestion({ currentTarget: { dataset: { deck: true, id: 1 } } }); c.practiceCurrent()
    assert.equal(f.events.length, count)
    assert.equal(c.data.currentHigh.id, 1)
    f.time(4501); c.practiceCurrent()
    assert.equal(f.events.at(-1)[0], 'practice')
  }
})

function practiceFixture() {
  const calls = []
  const page = { _alive: true, _destroyed: false, _listRequestSeq: 1,
    data: { workflowLaunching: false, batchMode: false },
    setData(patch) { Object.assign(this.data, patch) },
    _filterParams: () => ({ product_scope: 'exam408', topic: 'Cache' }),
    selectComponent: () => ({ show: async options => { calls.push(['confirm', options]); return true } }),
  }
  const api = { get: async (url, params) => {
    calls.push(['get', url, params])
    return url === '/practice/subjects' ? [{ subject_id: 1, code: 'exam408' }] : { items: [item(1)], total: 1 }
  } }
  const platform = { navigateTo(options) { calls.push(['navigate', options.url]); options.success() },
    showToast(options) { calls.push(['toast', options.title]) } }
  return { page, api, platform, calls, ports: { requestClient: api, getPlatform: () => platform } }
}

test('server and local buckets expose only high, recent and mastered with server totals', () => {
  const groups = [
    { key: 'high_frequency', total: 8, items: [item(1)] },
    { key: 'recent_added', total: 36, items: [item(2)] },
    { key: 'mastered', total: 250, items: [item(3)] },
    { key: 'today_due', total: 4, items: [item(4, { _isTodayDue: true, _taskStatusLabel: '今天到期' })] },
    { key: 'to_consolidate', total: 278, items: [item(5)] },
  ]
  const before = clone(groups)
  const result = buildWorkflow(groups)
  assert.deepEqual(result.counts, { high: 8, recent: 36, mastered: 250 })
  assert.deepEqual(Object.keys(result.lists), ['high', 'recent', 'mastered'])
  assert.equal(result.lists.high[0].subjectShort, '计组')
  assert.deepEqual(groups, before)
  const local = buildWorkflow(groups.map((group, i) => ({ ...group, key: ['high', 'recent', 'mastered', 'today', 'waiting'][i] })))
  assert.deepEqual(local, result)
})

test('mastery geometry clamps bad values, keeps real zero and uses three threshold colors', () => {
  const result = buildWorkflow([{ key: 'recent', items: [
    item(1, { _masteryPercent: -5 }), item(2, { _masteryPercent: 55 }),
    item(3, { _masteryPercent: 130 }), item(4, { _masteryPercent: NaN }),
  ] }]).lists.recent
  assert.deepEqual(result.map(row => row.mastery), [0, 55, 100, 0])
  assert.deepEqual(result.map(row => row.complete), [false, false, true, false])
  assert.match(result[0].ringStyle, /#D97706 0%/)
  assert.match(result[1].ringStyle, /#1F5E43 55%/)
  assert.match(result[2].ringStyle, /#2E8B57 100%/)
})

test('T1 cards project subject, date, reason and completion semantics', () => {
  const result = buildWorkflow([{ key: 'mastered', items: [
    item(1, { _masteryPercent: 100, _timeLabel: '12月10日', _lastErrorLabel: '12月13日', _errorTypeLabel: '推理/思路错误', subject_code: 'computer_organization' }),
    item(2, { _masteryPercent: 55, _timeLabel: '', _lastErrorLabel: '昨天', _errorTypeLabel: '审题错误', subject_code: 'computer_network' }),
    item(3, { _masteryPercent: 100, _timeLabel: '12月11日', _lastErrorLabel: '待记录', _errorTypeLabel: '记忆错误', subject_code: 'data_structure' }),
  ] }]).lists.mastered
  assert.equal(result[0].subjectShort, '计组')
  assert.equal(result[0].subjectTone, 'is-orange')
  assert.equal(result[0].dateLabel, '12月13日')
  assert.equal(result[0].reasonLabel, '推理/思路错误')
  assert.equal(result[0].complete, true)
  assert.equal(result[1].subjectShort, '网络')
  assert.equal(result[1].subjectTone, 'is-blue')
  assert.equal(result[1].dateLabel, '昨天')
  assert.equal(result[1].reasonLabel, '审题错误')
  assert.equal(result[1].complete, false)
  assert.equal(result[2].dateLabel, '12月11日')
  assert.equal(result[2].reasonLabel, '记忆错误')
  assert.equal(result[2].complete, true)
})

test('tabs are high, recent and mastered; high previews deduplicate the visible deck card', () => {
  const { instance: c } = component([
    { key: 'high_frequency', total: 40, items: [item(1), item(2), item(3)] },
    { key: 'today_due', total: 7, items: [item(4)] },
    { key: 'to_consolidate', total: 13, items: [item(5)] },
  ])
  assert.deepEqual(clone(c.data.tabs), [
    { key: 'high', label: '待练高频' }, { key: 'recent', label: '新增' }, { key: 'mastered', label: '已掌握' },
  ])
  assert.equal(c.data.activeTab, 'high')
  assert.equal(c.data.counts.high, 40)
  assert.deepEqual(clone(c.getVisibleIds()), ['1', '2', '3'])
  assert.equal(c.getNavigationGroup(2), 'high_frequency')
  assert.equal(c.getNavigationGroup(4), '')
  assert.equal(c.getNavigationGroup(5), '')
  assert.equal('rest' in c.data.previewLists, false)
})

test('T1 segmented tabs and paper cards replace the inner underline list', () => {
  const template = fs.readFileSync(path.join(directory, 'index.wxml'), 'utf8')
  const styles = fs.readFileSync(path.join(directory, 'index.wxss'), 'utf8')
  assert.doesNotMatch(template, /mw-tab-indicator/)
  assert.doesNotMatch(styles, /mw-tab-indicator/)
  assert.doesNotMatch(styles, /\.mw-tabs[^}]*border-bottom/)
  assert.match(styles, /\.mw-tab-surface\s*\{[^}]*border-radius:\s*999px[^}]*background:\s*rgba\(255,255,255,\.72\)/)
  assert.match(styles, /\.mw-tab\.is-active \.mw-tab-surface\s*\{[^}]*background:\s*#135248[^}]*color:\s*#fff/)
  assert.match(styles, /\.mw-list\s*\{[^}]*gap:\s*9px/)
  assert.match(styles, /\.mw-item\s*\{[^}]*border-radius:\s*14px[^}]*background:\s*#fff[^}]*box-shadow:\s*0 3px 14px rgba\(16,42,38,\.042\)/)
  for (const className of ['mw-item-top', 'mw-item-subject', 'mw-subject-dot', 'mw-item-date', 'mw-reason-tag', 'mw-complete-badge', 'mw-ring']) {
    assert.match(template, new RegExp(className))
  }
  assert.match(template, /class="mw-mastery-label">已掌握<\/text>/)
})

test('deck cycles in both directions, retains its current id across refresh and resets safely', () => {
  const group = { key: 'high', total: 5, items: [item(1), item(2), item(3)] }
  const { instance: c, update } = component([group])
  c.stepHigh({ currentTarget: { dataset: { direction: -1 } } })
  assert.equal(c.data.currentHigh.id, 3)
  animationEnd(c, 'mw-deck-arrive-prev')
  c.stepHigh({ currentTarget: { dataset: { direction: 1 } } })
  assert.equal(c.data.currentHigh.id, 1)
  update([{ ...group, items: [item(3), item(1)] }])
  assert.equal(c.data.highIndex, 1)
  assert.equal(c.data.currentHigh.id, 1)
  update([{ ...group, items: [item(2)] }])
  c.stepHigh({ currentTarget: { dataset: { direction: -1 } } })
  assert.equal(c.data.currentHigh.id, 2)
  update([])
  assert.equal(c.data.currentHigh, null)
  assert.equal(c.data.highIndex, 0)
})

test('layered deck commits once and rejects input while its outgoing face departs', () => {
  const { instance: c, events } = component([{ key: 'high', items: [item(1), item(2), item(3)] }])
  step(c)
  assert.equal(c.data.deckDirection, 'next')
  assert.equal(c.data.departingHigh.id, 1)
  assert.equal(c.data.currentHigh.id, 2)
  assert.equal(c.data.deckTurning, true)
  assert.equal(c.getVisibleIds()[0], '2')
  const count = events.length
  step(c); step(c, -1); c.practiceCurrent()
  const event = { currentTarget: { dataset: { id: 1, deck: true } } }
  c.selectQuestion(event); c.longPressQuestion(event); c.toggleSelection(event)
  assert.equal(events.length, count)
  assert.equal(c.data.currentHigh.id, 2)
  animationEnd(c, 'mw-deck-depart-next')
  animationEnd(c, 'mw-deck-arrive-next', 'departing')
  assert.equal(c.data.deckTurning, true)
  animationEnd(c)
  assert.equal(c.data.deckTurning, false)
  assert.equal(c.data.departingHigh, null)
  c.practiceCurrent()
  assert.equal(events.at(-1)[1].item.question_id, 102)
  step(c, -1)
  assert.equal(c.data.deckDirection, 'prev')
  assert.equal(c.data.currentHigh.id, 1)
})

test('fallback and reduced-motion completion unlock the committed card', () => {
  const f = component([{ key: 'high', items: [item(1), item(2)] }])
  step(f.instance)
  f.flushTimers()
  assert.equal(f.timers.size, 0)
  assert.equal(f.instance.data.currentHigh.id, 2)
  assert.equal(f.instance.data.deckTurning, false)
  step(f.instance)
  animationEnd(f.instance, 'mw-deck-arrive-reduced')
  assert.equal(f.timers.size, 0)
  assert.equal(f.instance.data.deckTurning, false)
})

test('refresh, page hide and detachment discard transient animation work', () => {
  const group = { key: 'high', items: [item(1), item(2), item(3)] }
  const f = component([group]), c = f.instance
  step(c)
  f.update([{ ...group, items: [item(3), item(2)] }])
  assert.equal(c.data.currentHigh.id, 2)
  assert.equal(c.data.highIndex, 1)
  assert.equal(c.data.departingHigh, null)
  assert.equal(c.data.deckTurning, false)
  assert.equal(f.timers.size, 0)
  step(c)
  f.hide()
  assert.equal(c.data.currentHigh.id, 3)
  assert.equal(c.data.deckTurning, false)
  assert.equal(f.timers.size, 0)
  step(c)
  f.detach()
  assert.equal(f.timers.size, 0)
})

test('tabs preview three rows and report only actually visible ids for batch selection', () => {
  const { instance: c, events } = component([
    { key: 'high', items: [item(1), item(2)] },
    { key: 'recent', items: [item(3), item(4), item(5), item(6)] },
    { key: 'mastered', items: [item(7)] },
  ])
  c.switchTab({ currentTarget: { dataset: { tab: 'recent' } } })
  assert.deepEqual(clone(c.getVisibleIds()), ['1', '3', '4', '5'])
  c.switchTab({ currentTarget: { dataset: { tab: 'mastered' } } })
  assert.deepEqual(clone(c.getVisibleIds()), ['1', '7'])
  c.switchTab({ currentTarget: { dataset: { tab: 'invalid' } } })
  assert.equal(c.data.activeTab, 'mastered')
  assert.equal(events.at(-1)[0], 'visiblechange')
  c.data.launching = true
  c.stepHigh({ currentTarget: { dataset: { direction: 1 } } })
  c.switchTab({ currentTarget: { dataset: { tab: 'recent' } } })
  assert.deepEqual(clone(c.getVisibleIds()), ['1', '7'])
})

test('question and practice events preserve identities, and batch mode blocks practice', () => {
  const { instance: c, events } = component([{ key: 'high', items: [item(1)] }])
  c.selectQuestion({ currentTarget: { dataset: { id: 1 } } })
  assert.deepEqual(clone(events.at(-1)), ['select', { id: 1 }])
  c.practiceCurrent()
  assert.equal(events.at(-1)[1].item.question_id, 101)
  c.data.batchMode = true
  const length = events.length
  c.practiceCurrent(); c.practiceAll()
  assert.equal(events.length, length)
})

test('queue switching sends only its key across the bridge and reuses bounded previews', () => {
  const { instance: c, update } = component([
    { key: 'recent', items: [item(1), item(2), item(3), item(4)] },
    { key: 'mastered', items: [item(5)] },
  ])
  const previews = c.data.previewLists, patches = []
  const setData = c.setData
  c.setData = function (patch, callback) { patches.push(clone(patch)); setData.call(this, patch, callback) }
  for (const tab of ['mastered', 'high', 'recent']) c.switchTab({ currentTarget: { dataset: { tab } } })
  assert.deepEqual(patches, [{ activeTab: 'mastered' }, { activeTab: 'high' }, { activeTab: 'recent' }])
  assert.equal(c.data.previewLists, previews)
  assert.equal(previews.recent.length, 3)
  assert.deepEqual(clone(c.getVisibleIds()), ['1', '2', '3'])
  update([{ key: 'recent', items: [item(8)] }])
  assert.deepEqual(clone(c.getVisibleIds()), ['8'])
})

test('single-question redo launches the underlying bank id with answers hidden by practice', async () => {
  const f = practiceFixture()
  await start(f.page, { detail: { item: item(1) } }, f.ports)
  const url = new URL(f.calls.find(call => call[0] === 'navigate')[1], 'https://test.local')
  assert.equal(url.pathname, '/subpackages/study/practice/practice')
  assert.equal(url.searchParams.get('question_ids'), '101')
  assert.equal(url.searchParams.get('autostart'), '1')
  assert.equal(url.searchParams.get('allow_repeat'), '1')
  assert.equal(f.page.data.workflowLaunching, false)
})

test('all-practice respects filters and resolves the active 408 root for mixed subjects', async () => {
  const f = practiceFixture()
  await start(f.page, { detail: { all: true } }, f.ports)
  assert.deepEqual(f.calls[0], ['get', '/wrong-questions', { product_scope: 'exam408', topic: 'Cache', page: 1, page_size: 50 }])
  const url = f.calls.find(call => call[0] === 'navigate')[1]
  assert.match(url, /subject_id=1&/)
  assert.match(url, /include_children=1/)
})

test('large or partially answerable rounds explain their actual scope before launch', async () => {
  const f = practiceFixture()
  f.page.data.selectedSubjectId = 10
  f.api.get = async () => ({ items: [item(1), item(2, { question_type: 'subjective' })], total: 200 })
  await start(f.page, { detail: { all: true } }, f.ports)
  assert.equal(f.calls[0][0], 'confirm')
  assert.match(f.calls[0][1].title, /1 题/)
  assert.equal(f.calls[0][1].layout, 'minimal')
  assert.equal(f.calls[0][1].hideEyebrow, true)
  assert.match(f.calls[0][1].message, /200/)
  assert.match(f.calls[1][1], /question_ids=101&count=1/)
})

test('cancelling a round, missing question data and unsupported types never navigate', async () => {
  const f = practiceFixture()
  f.api.get = async () => ({ items: [item(1)], total: 100 })
  f.page.selectComponent = () => ({ show: async () => false })
  f.page.data.selectedSubjectId = 10
  await start(f.page, { detail: { all: true } }, f.ports)
  await start(f.page, { detail: { item: item(2, { question_type: 'subjective' }) } }, f.ports)
  assert.equal(f.calls.some(call => call[0] === 'navigate'), false)
  assert.equal(f.page.data.workflowLaunching, false)
  assert.deepEqual(trainableItems([item(1), item(1), item(2, { question_id: 0 })]).map(row => row.id), [1])
})

test('duplicate taps and filter changes in flight cannot launch a stale round', async () => {
  const f = practiceFixture()
  let resolve
  f.api.get = () => new Promise(yes => { resolve = yes })
  const pending = start(f.page, { detail: { all: true } }, f.ports)
  assert.equal(f.page.data.workflowLaunching, true)
  await start(f.page, { detail: { item: item(1) } }, f.ports)
  f.page._listRequestSeq++
  resolve({ items: [item(1)], total: 1 })
  await pending
  assert.equal(f.calls.some(call => call[0] === 'navigate'), false)
  assert.equal(f.page.data.workflowLaunching, false)
})

test('network and navigation failures unlock retry, and destroyed pages do not navigate', async () => {
  const f = practiceFixture()
  f.platform.navigateTo = options => options.fail({ message: '打开失败' })
  await start(f.page, { detail: { item: item(1) } }, f.ports)
  assert.deepEqual(f.calls.at(-1), ['toast', '打开失败'])
  assert.equal(f.page.data.workflowLaunching, false)
  f.api.get = async () => { throw new Error('连接失败') }
  await start(f.page, { detail: { all: true } }, f.ports)
  assert.deepEqual(f.calls.at(-1), ['toast', '连接失败'])
  assert.equal(f.page.data.workflowLaunching, false)
  f.page._destroyed = true
  await start(f.page, { detail: { item: item(1) } }, f.ports)
  assert.equal(f.calls.some(call => call[0] === 'navigate'), false)
})

test('navigation hiding the source page clears the busy state for the return trip', async () => {
  const f = practiceFixture()
  f.platform.navigateTo = options => { f.page._alive = false; options.success() }
  await start(f.page, { detail: { item: item(1) } }, f.ports)
  assert.equal(f.page.data.workflowLaunching, false)
  f.page._alive = true
  f.platform.navigateTo = options => { f.calls.push(['second round']); options.success() }
  await start(f.page, { detail: { item: item(1) } }, f.ports)
  assert.equal(f.calls.at(-1)[0], 'second round')
})

test('entering batch selection during preparation cancels the pending practice launch', async () => {
  const f = practiceFixture()
  let resolve
  f.api.get = () => new Promise(yes => { resolve = yes })
  const pending = start(f.page, { detail: { all: true } }, f.ports)
  f.page.data.batchMode = true
  resolve({ items: [item(1)], total: 1 })
  await pending
  assert.equal(f.calls.some(call => call[0] === 'navigate'), false)
  assert.equal(f.page.data.workflowLaunching, false)
})

if (process.argv[2]) {
  const context = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), context)
  const render = context.$gwx('subpackages/study/components/mistake-workflow/index.wxml')
  const nodes = node => [node, ...(node.children || []).flatMap(child => child && typeof child === 'object' ? nodes(child) : [])]
  const hasClass = (node, name) => String(node.attr && node.attr.class || '').split(/\s+/).includes(name)
  const text = node => typeof node === 'object' ? (node.children || []).map(text).join('') : String(node || '')
  test('native wrong-book keeps mode inside overview and preserves insight generation and manual preference controls', () => {
    const renderBook = context.$gwx('subpackages/study/wrong-book/wrong-book.wxml')
    const base = { stats: { total: 291 }, masteredCount: 250, highFrequencyCount: 5,
      list: [item(1)], activeView: 'task', autoAiInsightEnabled: false }
    const all = nodes(renderBook(base))
    const overview = all.find(n => hasClass(n, 'overview-card'))
    const mode = nodes(overview).find(n => n.tag === 'wx-wrong-review-mode')
    assert.equal(mode.attr.id, 'wrongBookMode')
    assert.equal(mode.attr.compact, true)
    assert.equal(all.filter(n => n.tag === 'wx-wrong-review-mode').length, 1)
    assert.deepEqual(nodes(overview).filter(n => hasClass(n, 'overview-value')).map(text), ['291'])
    assert.equal(text(nodes(overview).find(n => hasClass(n, 'high-frequency-pill'))).replace(/\s+/g, ''), '累计高频5')
    assert.match(text(nodes(overview).find(n => hasClass(n, 'mastery-labels'))), /已掌握 250 \/ 291/)
    const search = all.find(n => n.tag === 'wx-input' && hasClass(n, 'search-input'))
    assert.equal(search.attr.bindinput, 'onSearchInput')
    assert.equal(search.attr.bindconfirm, 'onSearchConfirm')
    const generate = all.find(n => hasClass(n, 'insight-refresh'))
    assert.equal(generate.attr.catchtap, 'refreshAiDiagnosis')
    assert.equal(text(generate), '生成')
    assert.equal(all.some(n => hasClass(n, 'ai-auto-control')), false)
    assert.equal(text(all.find(n => hasClass(n, 'insight-period'))), '近 60 天')
    const expanded = nodes(renderBook({ ...base, aiInsightExpanded: true }))
    assert.equal(expanded.find(n => hasClass(n, 'ai-auto-control')).attr.catchtap, 'toggleAiAutoAnalysis')
    const busy = nodes(renderBook({ ...base, aiDiagnosisLoading: true }))
    assert.equal(busy.find(n => hasClass(n, 'insight-refresh')).attr.disabled, true)
    const empty = nodes(renderBook({ ...base, stats: { total: 0 }, masteredCount: 0, list: [] }))
    const emptyOverview = empty.find(n => hasClass(n, 'overview-card'))
    assert.deepEqual(nodes(emptyOverview).filter(n => hasClass(n, 'overview-value')).map(text), ['0'])
    assert.equal(text(nodes(emptyOverview).find(n => hasClass(n, 'high-frequency-pill'))).replace(/\s+/g, ''), '累计高频5')
    assert.equal(empty.some(n => hasClass(n, 'insight-card')), false)
  })
  test('native card renders an inert outgoing face only during its transition', () => {
    const { instance: c } = component([{ key: 'high', items: [item(1), item(2)] }])
    step(c)
    const all = nodes(render(c.data))
    const cards = all.filter(n => hasClass(n, 'mw-deck-front'))
    assert.equal(cards.length, 2)
    const departing = all.find(n => hasClass(n, 'mw-deck-depart'))
    assert.equal(departing.attr.ariaHidden, 'true')
    assert.equal(nodes(departing).find(n => hasClass(n, 'mw-deck-question')).attr['data-id'], 1)
    assert.equal(nodes(cards[0]).find(n => hasClass(n, 'mw-deck-question')).attr['data-id'], 2)
    for (const arrow of all.filter(n => hasClass(n, 'mw-step-btn'))) assert.equal(arrow.attr.hoverClass, 'none')
    animationEnd(c)
    assert.equal(nodes(render(c.data)).filter(n => hasClass(n, 'mw-deck-front')).length, 1)
  })
  test('native queues render the current high question only in the deck and keep other previews scoped', () => {
    const { instance: c } = component([{ key: 'high', items: [item(1)] },
      { key: 'recent', items: [item(2), item(3), item(4), item(5)] },
      { key: 'mastered', items: [item(6)] }])
    for (const [tab, ids] of [['high', []], ['recent', [2, 3, 4]], ['mastered', [6]]]) {
      c.switchTab({ currentTarget: { dataset: { tab } } })
      const all = nodes(render(c.data))
      assert.deepEqual(all.filter(n => hasClass(n, 'mw-item')).map(n => n.attr['data-id']), ids)
      assert.equal(all.filter(n => hasClass(n, 'mw-tab') && hasClass(n, 'is-active')).length, 1)
      assert.equal(all.some(n => hasClass(n, 'mw-tab-indicator')), false)
      assert.equal(all.filter(n => hasClass(n, 'mw-empty')).length, 0)
      assert.deepEqual(all.filter(n => hasClass(n, 'mw-deck-question')).map(n => n.attr['data-id']), [1])
    }
  })
  test('native high tab renders its real count and preview, with no rest tab', () => {
    const { instance: c, update } = component([])
    const empty = nodes(render(c.data))
    assert.equal(text(empty.find(n => hasClass(n, 'mw-empty-title'))), '暂无待练高频错题')
    update([{ key: 'high_frequency', total: 40, items: [item(1), item(2)] }])
    const loaded = nodes(render(c.data))
    const tabs = loaded.filter(n => hasClass(n, 'mw-tab'))
    assert.deepEqual(tabs.map(n => n.attr['data-tab']), ['high', 'recent', 'mastered'])
    assert.equal(text(nodes(tabs[0]).find(n => hasClass(n, 'mw-tab-count'))), '40')
    assert.equal(loaded.some(n => hasClass(n, 'mw-empty')), false)
    assert.deepEqual(loaded.filter(n => hasClass(n, 'mw-item')).map(n => n.attr['data-id']), [2])
    step(c)
    animationEnd(c)
    const turned = nodes(render(c.data))
    assert.deepEqual(turned.filter(n => hasClass(n, 'mw-item')).map(n => n.attr['data-id']), [1])
    assert.deepEqual(clone(c.getVisibleIds()), ['2', '1'])
  })
}
