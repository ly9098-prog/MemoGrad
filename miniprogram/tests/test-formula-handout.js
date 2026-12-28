const { applyDataPatch } = require('./helpers/set-data-patch')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { test } = require('node:test')
const root = path.resolve(__dirname, '..')
const cardFile = path.join(root, 'subpackages/formulas/components/formula-card/index.js')
const readerFile = path.join(root, 'subpackages/formulas/reader/index.js')

global.wx = { getWindowInfo: () => ({ windowWidth: 375 }), getDeviceInfo: () => ({ system: 'Node test' }), getStorageSync: () => '' }
function cardFixture() {
  let definition
  const events = [], measurements = []
  vm.runInNewContext(fs.readFileSync(cardFile, 'utf8'), {
    console, wx: global.wx, require: createRequire(cardFile),
    getApp: () => ({ getRecallFlip: () => require('../utils/recall-flip') }), Component: value => { definition = value },
  })
  const instance = {
    ...definition.methods, data: structuredClone(definition.data),
    setData(patch, callback) { applyDataPatch(this.data, patch); if (callback) callback() },
    triggerEvent(name, detail) { events.push({ name, detail }) },
  }
  function change(card) {
    const prev = instance.data.card
    instance.data.card = card
    definition.properties.card.observer.call(instance, card, prev)
  }
  change({ id: 1, title: '定义', summary: '内容', examples: [
    { question: '问题一', answer: '答案一' }, { question: '问题二', short_solution: '思路二' },
  ] })
  instance.createSelectorQuery = () => {
    const q = { select() { return q }, boundingClientRect(callback) { q.callback = callback; return q },
      exec(callback) { measurements.push(callback || q.callback) } }
    return q
  }
  return { instance, change, events, measurements, definition }
}
const tap = index => ({ currentTarget: { dataset: { index } } })

const limits = {
  id: 2, title: '两个重要极限', study_card_type: 'formula',
  summary: '考研数学中使用频率最高的两个极限，几乎每年必考。',
  conditions: '两个重要极限适用的前提是极限过程分别符合x→0和x→∞（或x→0时(1+x)^{1/x}）。',
  symbol_notes: 'e≈2.71828，为自然对数的底数。',
  error_tips: '易错：lim(x→0) (sin x)/x = 1，不是0；lim(x→0) (sin 2x)/x = 2，不是1。第二个重要极限底数是(1+1/x)，不是(1+x)。',
}

test('handout breaks prose into tips without separating equations or duplicating structured bullets', () => {
  const { instance, change } = cardFixture()
  change(limits)
  const rows = instance.data.content.errorTipRows
  assert.deepEqual(Array.from(rows, row => row.nodes.filter(node => node.l === 'T').length), [1, 1, 2])
  assert.deepEqual(Array.from(rows, row => row.nodes.map(node => node.text || '').join('')), ['，不是0', '，不是1', '第二个重要极限底数是，不是'])
  change({ id: 3, error_tips: JSON.stringify([{ text: '不要混淆；仍属同一条', note: '补充说明' }, '另一条']) })
  const structured = instance.data.content.errorTipRows
  assert.equal(structured.length, 2)
  assert.match(JSON.stringify(structured[0]), /补充说明/)
  assert.doesNotMatch(JSON.stringify(structured), /fc-structured-marker/)
  assert.equal(instance.data.activeSection, 'errors')
  change({ id: 5, error_tips: '易错：$a\\text{；}b$；<strong>强调条件</strong>。保留说明。' })
  assert.equal(instance.data.content.errorTipRows.length, 3)
  assert.match(JSON.stringify(instance.data.content.errorTipRows[0]), /；/)
  assert.match(JSON.stringify(instance.data.content.errorTipRows[1]), /strong/)
  change({ id: 4, title: '空卡' })
  assert.equal(instance.data.content.errorTipRows.length, 0)
})

test('examples start folded and toggle independently without modifying content or flip state', () => {
  const { instance } = cardFixture()
  const content = instance.data.content
  assert.deepEqual(Object.keys(instance.data.expandedExamples), [])
  instance.toggleExample(tap(0))
  assert.equal(instance.data.expandedExamples[0], true)
  assert.equal(instance.data.expandedExamples[1], undefined)
  instance.toggleExample(tap(1))
  instance.toggleExample(tap(0))
  assert.equal(instance.data.expandedExamples[0], false)
  assert.equal(instance.data.expandedExamples[1], true)
  for (const index of [-1, 100, 'bad']) instance.toggleExample(tap(index))
  assert.equal(instance.data.content, content)
  assert.equal(instance.data.isFlipped, false)
})

test('favorite and mastery metadata preserve expanded examples; new card content resets them', () => {
  const { instance, change } = cardFixture()
  instance.toggleExample(tap(0))
  const content = instance.data.content
  change({ ...instance.data.card, isFavorited: true, isMastered: true })
  assert.equal(instance.data.expandedExamples[0], true)
  assert.equal(instance.data.content, content)
  change({ ...instance.data.card, id: 2 })
  assert.deepEqual(Object.keys(instance.data.expandedExamples), [])
  assert.equal(instance.data.activeSection, 'memory', 'absent formula section never gets an active anchor')
})

test('anchor measurements cannot scroll a different card or a hidden component', () => {
  for (const invalidate of ['card', 'hide', 'detach', 'mode']) {
    const { instance, change, events, measurements, definition } = cardFixture()
    instance.onSectionTap({ currentTarget: { dataset: { section: 'examples' } } })
    assert.equal(measurements.length, 1)
    if (invalidate === 'card') change({ id: 2, title: '新卡' })
    if (invalidate === 'hide') definition.pageLifetimes.hide.call(instance)
    if (invalidate === 'detach') definition.lifetimes.detached.call(instance)
    if (invalidate === 'mode') definition.properties.recitationMode.observer.call(instance)
    measurements.shift()([{ top: 500 }, { top: 136 }])
    assert.equal(events.some(e => e.name === 'sectionjump'), false, invalidate)
  }
})

test('valid anchors request one parent scroll and mastery action stays independent of favorite', () => {
  const { instance, measurements, events } = cardFixture()
  instance.onSectionTap({ currentTarget: { dataset: { section: 'examples' } } })
  measurements.shift()([{ top: 500 }, { top: 136 }])
  assert.equal(instance.data.activeSection, 'examples')
  assert.equal(events[0].name, 'sectionjump')
  assert.equal(events[0].detail.scrollTop, 352)
  instance.requestMasteryToggle()
  assert.equal(events.at(-1).name, 'masterychange')
  instance.data.statusDisabled = true
  const count = events.length
  instance.requestMasteryToggle()
  assert.equal(events.length, count)
})

function masteryFixture() {
  let owner = 'alice', session = true, fail = false
  const saved = new Map(), storage = {
    get: key => saved.get(key), ownerFingerprint: () => owner, currentSessionGeneration: () => session ? 'session' : '',
    setStrict(key, value) { if (fail) throw Error('storage full'); saved.set(key, value) },
  }
  const module = { exports: {} }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'subpackages/formulas/utils/formula-mastery.js'), 'utf8'), {
    require: () => storage, module, encodeURIComponent,
  })
  return { ...module.exports, as(value, loggedIn = true) { owner = value; session = loggedIn }, fail() { fail = true } }
}

test('explicit local mastery persists per account and card, including distinct guest scope', () => {
  const marks = masteryFixture()
  assert.equal(marks.read(1), false)
  assert.equal(marks.write(1, true), true)
  assert.equal(marks.read(1), true)
  assert.equal(marks.read(2), false)
  marks.as('bob')
  assert.equal(marks.read(1), false)
  marks.write(1, true)
  marks.as('alice', false)
  assert.equal(marks.read(1), false, 'stale USER data without a session cannot expose account marks')
  marks.write(2, true)
  marks.as('alice')
  assert.equal(marks.read(1), true)
  assert.equal(marks.read(2), false)
  marks.write(1, false)
  assert.equal(marks.read(1), false)
  marks.fail()
  assert.equal(marks.write(1, true), false)
  assert.equal(marks.read(1), false, 'failed storage never reports a successful learning mark')
})

function readerFixture() {
  let definition, valid = true, writeSuccess = true
  const writes = [], requests = [], toasts = []
  vm.runInNewContext(fs.readFileSync(readerFile, 'utf8'), {
    console, setTimeout, clearTimeout, Page: value => { definition = value },
    wx: { showToast: value => toasts.push(value) },
    require(name) {
      if (name.endsWith('/api')) return { request: (...args) => new Promise(resolve => requests.push({ args, resolve })) }
      if (name.endsWith('/auth')) return { isLoggedIn: () => true }
      if (name.endsWith('formula-reader-state')) return { sameSession: () => valid, shouldAnimateReading: () => true }
      if (name.endsWith('formula-mastery')) return { write: (...args) => { writes.push(args); return writeSuccess } }
      return createRequire(readerFile)(name)
    },
  })
  const current = { id: 1, isFavorited: false, isMastered: false }
  const instance = { ...definition, _readerAlive: true, _readerSession: {}, data: {
    ...structuredClone(definition.data), currentCard: current, displayCards: [current], loading: false,
  }, setData(patch) { applyDataPatch(this.data, patch) } }
  return { instance, writes, requests, toasts, expire() { valid = false }, failStorage() { writeSuccess = false } }
}

test('mastery changes no API or favorite data and respects failed persistence and stale sessions', () => {
  const h = readerFixture()
  h.instance.toggleMastery()
  assert.equal(h.instance.data.currentCard.isMastered, true)
  assert.equal(h.instance.data.displayCards[0].isMastered, true)
  assert.equal(h.instance.data.currentCard.isFavorited, false)
  assert.equal(h.requests.length, 0)
  h.failStorage()
  h.instance.toggleMastery()
  assert.equal(h.instance.data.currentCard.isMastered, true)
  assert.equal(h.toasts.length, 1)
  h.expire()
  h.instance.toggleMastery()
  assert.equal(h.writes.length, 2)
})

test('late favorite writes update by ID without replacing the card reached during a swipe', async () => {
  const h = readerFixture()
  const task = h.instance.toggleFavorite({ currentTarget: { dataset: { id: 1 } } })
  const newer = { id: 2, isFavorited: false, isMastered: true }
  Object.assign(h.instance.data, { currentCard: newer, displayCards: [newer] })
  h.requests.shift().resolve({})
  await task
  assert.equal(h.instance.data.currentCard, newer)
  assert.equal(h.instance.data.currentCard.isMastered, true)
  assert.equal(h.instance.data.displayCards[0], newer)
  assert.equal(h.instance.data.favoriteBusy, false)
})

test('section jump uses a single geometry snapshot even mid-scroll and rejects stale cards', () => {
  const c = cardFixture(), h = readerFixture()
  c.instance.onSectionTap({ currentTarget: { dataset: { section: 'examples' } } })
  assert.equal(c.instance.data.activeSection, 'examples', 'feedback precedes layout')
  c.measurements.shift()([{ top: 650 }, { top: -164 }])
  h.instance.onSectionJump(c.events[0])
  assert.equal(h.instance.data.readerScrollTop, 802)
  assert.equal(h.instance.data.readerScrollAnimated, true)
  c.instance.onSectionTap({ currentTarget: { dataset: { section: 'examples' } } })
  c.measurements.shift()([{ top: 950 }, { top: 136 }])
  h.instance.onSectionJump(c.events[1])
  assert.notEqual(h.instance.data.readerScrollTop, 802, 'repeat tap reissues the native scroll command')
  assert.equal(Math.round(h.instance.data.readerScrollTop), 802)
  h.instance.data.currentCard = { id: 2 }
  h.instance.data.readerScrollTop = 0
  h.instance.onSectionJump(c.events[0])
  assert.equal(h.instance.data.readerScrollTop, 0)
})

test('answer anchors scroll only the visible back face and cancel on flip', () => {
  const c = cardFixture()
  Object.assign(c.instance.data, { recitationMode: true, isFlipped: true })
  c.instance.onSectionTap({ currentTarget: { dataset: { section: 'examples' } } })
  c.measurements.shift()([{ top: 540 }, { top: 100 }])
  assert.equal(c.instance.data.recitationScrollTop, 428)
  assert.equal(c.events.length, 0)
  c.instance.onSectionTap({ currentTarget: { dataset: { section: 'memory' } } })
  c.instance.toggleCardFlip()
  c.measurements.shift()([{ top: 270 }, { top: 100 }])
  assert.equal(c.instance.data.recitationScrollTop, 428)
})

const nativeBundle = process.env.FORMULA_FOLIO_WCC
test('native handout preserves counts, headings, explicit status and folded answer controls', { skip: !nativeBundle }, () => {
  const native = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(fs.readFileSync(nativeBundle, 'utf8'), native)
  const { instance, change } = cardFixture()
  instance.createSelectorQuery = null
  change({ ...instance.data.card, formula_blocks: [{ label: '公式一', latex: 'x=y' }], error_tips: '注意条件' })
  function tree(patch) {
    native.fixtureJSON = JSON.stringify({ ...instance.data, ordinal: 2, ...patch })
    return native.$gwx('subpackages/formulas/components/formula-card/index.wxml')(vm.runInContext('JSON.parse(fixtureJSON)', native))
  }
  const nodes = n => typeof n === 'object' && n ? [n, ...(n.children || []).flatMap(nodes)] : []
  const byClass = (n, name) => nodes(n).filter(v => String(v.attr && v.attr.class || '').split(/\s+/).includes(name))
  const words = n => typeof n === 'object' && n ? (n.children || []).map(words).join('') : String(n || '')
  const folded = tree({})
  assert.equal(words(byClass(folded, 'fc-title-ordinal')[0]), '02')
  assert.deepEqual(byClass(folded, 'fc-section-count').map(words), ['1 组', '2 道'])
  const anchors = byClass(folded, 'fc-anchor')
  assert.equal(anchors.length, 4)
  for (const anchor of anchors) assert.equal(byClass(anchor, 'fc-anchor-mark').length, 1,
    'each anchor owns a real indicator node independent of native button pseudo-elements')
  assert.equal(byClass(folded, 'fc-example-notes').length, 0)
  assert.equal(byClass(folded, 'fc-example-toggle').length, 2)
  assert.equal(byClass(folded, 'fc-example-action').length, 2)
  assert.equal(byClass(folded, 'fc-example-toggle-icon').length, 2)
  assert.equal(words(byClass(folded, 'fc-mastery')[0]), '待重温')
  assert.equal(byClass(folded, 'fc-mastery')[0].attr.bindtap, 'requestMasteryToggle')
  const expanded = tree({ expandedExamples: { 1: true }, card: { ...instance.data.card, isMastered: true } })
  assert.equal(byClass(expanded, 'fc-example-notes').length, 1)
  assert.equal(words(byClass(expanded, 'fc-mastery')[0]), '已掌握')
  assert.equal(words(byClass(expanded, 'fc-example-toggle')[1]), '收起解析')
  assert.match(byClass(expanded, 'fc-example-toggle-icon')[1].attr.class, /\bis-open\b/)
  assert.equal(byClass(expanded, 'fc-expand-button')[0].attr.catchtap, 'openFormulaReading')
  change(limits)
  for (const recitationMode of [false, true]) {
    const handout = tree({ recitationMode, isFlipped: recitationMode })
    assert.deepEqual(byClass(handout, 'fc-memory-label').map(words), ['地位', '前提', '符号'])
    assert.deepEqual(byClass(handout, 'fc-section-title').map(words), ['记忆提示', '易错辨析'])
    assert.equal(byClass(handout, 'fc-error-dot').length, 3)
    assert.equal(byClass(handout, 'fc-error-row').length, 3)
  }
})

test('rapid anchors keep the last target when layout callbacks arrive out of order', () => {
  const c = cardFixture()
  c.instance.onSectionTap({ currentTarget: { dataset: { section: 'memory' } } })
  c.instance.onSectionTap({ currentTarget: { dataset: { section: 'examples' } } })
  c.measurements[1]([{ top: 900 }, { top: 136 }])
  c.measurements[0]([{ top: 500 }, { top: 136 }])
  assert.equal(c.events.length, 1)
  assert.equal(c.events[0].detail.scrollTop, 752)
  assert.equal(c.instance.data.activeSection, 'examples')
})

test('native anchor scrolling respects the platform reduced-motion setting', () => {
  const state = require('../subpackages/formulas/utils/formula-reader-state')
  const previous = global.wx
  try {
    global.wx = { getSystemSetting: () => ({ reduceMotion: true }) }
    assert.equal(state.shouldAnimateReading(), false)
    global.wx = { getSystemSetting: () => ({ reduceMotion: false }) }
    assert.equal(state.shouldAnimateReading(), true)
    global.wx = {}
    assert.equal(state.shouldAnimateReading(), true)
  } finally { global.wx = previous }
})
