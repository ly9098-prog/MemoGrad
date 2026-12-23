const assert = require('node:assert/strict')
const { test } = require('node:test')
const { _navigateToDetail } = require('../subpackages/study/wrong-book/utils/wrong-book-navigation-flow')
const lifecycle = require('../subpackages/study/wrong-book/utils/wrong-book-lifecycle')
const detail = require('../subpackages/study/wrong-detail/utils/wrong-detail-lifecycle')
function fixture() {
  let resolve
  const pending = new Promise(r => { resolve = r })
  const calls = [], stored = [], opened = [], toasts = []
  const page = { _alive: true, _listRequestSeq: 1, data: { activeView: 'task', detailOpening: false },
    group: 'recent_added', filters: { product_scope: 'exam408', topic: 'Cache', subject_id: 3 },
    _syncDateFilter() {}, _filterParams() { return this.filters },
    setData(patch) { Object.assign(this.data, patch) },
    selectComponent(name) { return name === '#wrongBookMode' ? { getMode: () => 'blind' } : { getNavigationGroup: () => this.group } },
    _clearBatchCapsuleIdleTimer() {},
  }
  const ports = { requestClient: { get: async (url, params) => { calls.push({ url, params }); return pending } },
    getPlatform: () => ({ setStorageSync: (key, value) => stored.push(value),
      navigateTo: options => { opened.push(options.url); options.success() }, showToast: value => toasts.push(value) }) }
  return { page, ports, calls, stored, opened, toasts, resolve }
}

test('all and category queues exceed preview/page limits and survive the detail handoff', async () => {
  for (const group of ['high_frequency', 'recent_added', 'rest', 'mastered', 'all']) {
    const f = fixture()
    f.page.group = group
    if (group === 'all') f.page.data.activeView = 'all'
    const pending = _navigateToDetail(f.page, 17, f.ports)
    assert.equal(f.page.data.detailOpening, true)
    assert.deepEqual(f.calls[0].params, { ...f.page.filters, group })
    const ids = Array.from({ length: 85 }, (_, i) => 85 - i)
    f.resolve({ ids, total: 85 }); await pending
    assert.deepEqual(f.stored[0].ids, ids)
    assert.equal(f.stored[0].group, group)
    assert.match(f.opened[0], /id=17&idx=68&source=wrong-book&mode=blind/)
    const detailPage = { data: {}, setData(patch) { Object.assign(this.data, patch) } }
    assert.deepEqual(detail._resolveQuestionIds(detailPage, { source: 'wrong-book' }, 17,
      { platform: { getStorageSync: () => f.stored[0] } }), ids)
    assert.equal(f.page.data.detailOpening, false)
  }
})

test('rapid repeat taps only request and open one queue', async () => {
  const f = fixture()
  const first = _navigateToDetail(f.page, 1, f.ports)
  await _navigateToDetail(f.page, 2, f.ports)
  assert.equal(f.calls.length, 1)
  f.resolve({ ids: [2, 1] }); await first
  assert.equal(f.opened.length, 1)
})

test('changed filters, tabs, category, lifecycle or selection discard pending navigation', async () => {
  for (const mutate of [p => { p.filters = { topic: 'new' } }, p => { p.data.activeView = 'all' },
    p => { p.group = 'mastered' }, p => { p._listRequestSeq++ }, p => { p._alive = false },
    p => { p._destroyed = true }, p => { p.data.batchMode = true },
    p => { lifecycle.onHide(p, { searchFlow: require('../subpackages/study/wrong-book/utils/wrong-book-filter-flow') }); p._alive = true }]) {
    const f = fixture(), pending = _navigateToDetail(f.page, 1, f.ports)
    mutate(f.page)
    f.resolve({ ids: [1, 2, 3] }); await pending
    assert.equal(f.opened.length, 0)
    assert.equal(f.stored.length, 0)
  }
})

test('failed requests, storage and missing IDs never silently fall back to visible previews', async () => {
  for (const mode of ['request', 'storage', 'missing', 'navigate']) {
    const f = fixture()
    if (mode === 'request') f.ports.requestClient.get = async () => { throw Error('offline') }
    const platform = f.ports.getPlatform()
    if (mode === 'storage') platform.setStorageSync = () => { throw Error('quota') }
    if (mode === 'navigate') platform.navigateTo = options => options.fail(Error('route'))
    f.ports.getPlatform = () => platform
    const pending = _navigateToDetail(f.page, 1, f.ports)
    f.resolve({ ids: mode === 'missing' ? [2, 3] : [1, 2] }); await pending
    assert.equal(f.opened.length, 0)
    assert.equal(f.toasts.length, 1)
    assert.equal(f.page.data.detailOpening, false)
  }
})

test('mode changes during the queue request use the current mode at handoff', async () => {
  for (const initial of ['read', 'blind']) {
    const f = fixture()
    let mode = initial
    const select = f.page.selectComponent.bind(f.page)
    f.page.selectComponent = name => name === '#wrongBookMode' ? { getMode: () => mode } : select(name)
    const pending = _navigateToDetail(f.page, 1, f.ports)
    mode = initial === 'read' ? 'blind' : 'read'
    f.resolve({ ids: [1, 2] }); await pending
    assert.ok(f.opened[0].endsWith(`&mode=${mode}`))
  }
})
