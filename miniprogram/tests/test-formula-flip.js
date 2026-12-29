const { applyDataPatch } = require('./helpers/set-data-patch')
const assert = require('node:assert/strict')
const { test, after } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')

const originalWx = global.wx
global.wx = { getWindowInfo: () => ({ windowWidth: 375 }), getDeviceInfo: () => ({ system: 'Node.js' }) }
after(() => { global.wx = originalWx })

const previousGetApp = global.getApp
global.getApp = () => ({ getRecallFlip: () => require('../utils/recall-flip') })
let definition
const originalComponent = global.Component
global.Component = value => { definition = value }
require('../subpackages/formulas/components/formula-card/index')
global.Component = originalComponent
if (previousGetApp === undefined) delete global.getApp
else global.getApp = previousGetApp

function cardInstance(recitationMode = false) {
  return {
    ...definition.methods,
    data: { ...structuredClone(definition.data), recitationMode },
    writes: [], events: [],
    setData(patch, callback) {
      this.writes.push(patch)
      applyDataPatch(this.data, patch)
      if (callback) callback()
    },
    triggerEvent(name, detail) { this.events.push({ name, detail }) },
  }
}

function changeCard(instance, nextCard) {
  const previousCard = instance.data.card
  instance.data.card = nextCard
  definition.properties.card.observer.call(instance, nextCard, previousCard)
}

function changeMode(instance, recitationMode) {
  const previousMode = instance.data.recitationMode
  instance.data.recitationMode = recitationMode
  definition.properties.recitationMode.observer.call(instance, recitationMode, previousMode)
}

test('recitation cover pairs raw study types first, supports label-only cards, and defaults to celadon', () => {
  const card = cardInstance(true)
  const pairs = [
    ['formula', '公式', 'celadon'], ['key_conclusion', '高频结论', 'celadon'],
    ['complexity', '算法复杂度', 'celadon'], ['protocol_rule', '协议字段 / 规则', 'celadon'],
    ['comparison', '对比卡', 'celadon'], ['definition', '定义', 'bamboo'],
    ['confusable', '易混概念', 'bamboo'], ['trap', '典型陷阱', 'bamboo'],
  ]
  for (const [type, label, expected] of pairs) {
    for (const metadata of [{ study_card_type: type }, { studyCardType: type }, { studyCardTypeLabel: label }]) {
      changeCard(card, { id: 1, title: '背诵', ...metadata })
      assert.equal(card.data.reciteFrontBgVariant, expected, JSON.stringify(metadata))
      assert.equal(card.data.reciteFrontBgSrc, `/subpackages/formulas/assets/folio/bg-${expected}.jpg`)
    }
  }
  for (const metadata of [
    {}, { study_card_type: 'unknown', studyCardTypeLabel: '定义' },
    { study_card_type: 'constructor' }, { study_card_type: 'toString' },
    { study_card_type: 'formula', studyCardTypeLabel: '典型陷阱' },
    { studyCardTypeLabel: '速记' }, { study_card_type: '', studyCardTypeLabel: '' },
  ]) {
    changeCard(card, { id: 1, title: '背诵', ...metadata })
    assert.equal(card.data.reciteFrontBgVariant, 'celadon', JSON.stringify(metadata))
  }
  changeCard(card, { id: 2, title: '背诵', study_card_type: ' DEFINITION ', studyCardTypeLabel: '公式' })
  assert.equal(card.data.reciteFrontBgVariant, 'bamboo')
  changeCard(card, { id: 3, title: '背诵', study_card_type: ' ', studyCardType: 'trap' })
  assert.equal(card.data.reciteFrontBgVariant, 'bamboo')
})

test('background updates share the card patch, preserve math nodes and remain stable on favorite and flip', () => {
  const card = cardInstance(true)
  changeCard(card, { id: 1, title: '背诵', study_card_type: 'formula' })
  const content = card.data.content
  card.writes.length = 0
  changeCard(card, { ...card.data.card, study_card_type: 'definition' })
  assert.deepEqual(card.writes, [{
    reciteFrontBgVariant: 'bamboo', reciteFrontBgSrc: '/subpackages/formulas/assets/folio/bg-bamboo.jpg',
  }])
  assert.equal(card.data.content, content, 'changing only type does not rebuild the math tree')
  card.writes.length = 0
  changeCard(card, { ...card.data.card, isFavorited: true, isMastered: true })
  assert.equal(card.writes.length, 0, 'favorite/mastery changes never rewrite the background')
  for (let i = 0; i < 4; i++) card.toggleCardFlip()
  assert.ok(card.writes.every(patch => !('reciteFrontBgSrc' in patch)))
  assert.equal(card.data.reciteFrontBgVariant, 'bamboo')
  card.writes.length = 0
  changeCard(card, { id: 2, title: '新卡', study_card_type: 'comparison' })
  const switchPatch = card.writes.find(patch => 'content' in patch)
  assert.equal(switchPatch.reciteFrontBgVariant, 'celadon', 'cover and new content arrive in the same patch')
  assert.equal(switchPatch.isFlipped, false)
})

test('browsing is the default and cannot accidentally flip', () => {
  const card = cardInstance()
  assert.equal(definition.properties.recitationMode.value, false)
  card.toggleCardFlip()
  assert.equal(card.data.isFlipped, false)
  assert.equal(card.data.flipAngle, 0)
  assert.equal(card.writes.length, 0)
})

test('recitation flips the same prepared content forward through a continuous loop', () => {
  const card = cardInstance(true)
  const formulas = [{ readingRows: [{ lineItems: [{ mathNodes: [{ type: 'text', text: 'x = y' }] }] }] }]
  card.data.formulaBlocks = formulas
  card.toggleCardFlip()
  assert.equal(card.data.isFlipped, true)
  assert.equal(card.data.flipAngle, 180)
  assert.equal(card.data.formulaBlocks, formulas)
  card.toggleCardFlip()
  assert.equal(card.data.isFlipped, false)
  assert.equal(card.data.flipAngle, 360, 'returning to the prompt continues forward instead of rotating backwards')
  card.toggleCardFlip()
  assert.equal(card.data.isFlipped, true)
  assert.equal(card.data.flipAngle, 540)
  card.data.expandedBlock = {}
  const angleBeforeReading = card.data.flipAngle
  card.toggleCardFlip()
  assert.equal(card.data.isFlipped, true, 'expanded native reading owns the interaction')
  assert.equal(card.data.flipAngle, angleBeforeReading)
  card.data.expandedBlock = null
  card._readingOpening = true
  card.toggleCardFlip()
  assert.equal(card.data.isFlipped, true, 'pending native reading also owns the interaction')
  assert.equal(card.data.flipAngle, angleBeforeReading)
})

test('swiping, multi-touch and cancellation cannot accidentally flip the card', () => {
  for (const action of ['swipe', 'multi', 'cancel']) {
    const card = cardInstance(true)
    card.onCardTouchStart({ touches: [{ clientX: 180, clientY: 80 }] })
    if (action === 'swipe') card.onCardTouchEnd({ changedTouches: [{ clientX: 100, clientY: 81 }] })
    if (action === 'multi') card.onCardTouchMove({ touches: [{ clientX: 180, clientY: 80 }, { clientX: 200, clientY: 80 }] })
    if (action === 'cancel') card.onCardTouchCancel()
    card.toggleCardFlip()
    assert.equal(card.data.isFlipped, false, action)
    card._flipTapSuppressedUntil = 0
    card.onCardTouchStart({ touches: [{ clientX: 100, clientY: 80 }] })
    card.onCardTouchEnd({ changedTouches: [{ clientX: 102, clientY: 81 }] })
    card.toggleCardFlip()
    assert.equal(card.data.isFlipped, true, 'a normal tap still works')
  }
})

test('updating the same card content resets its face and stale gesture state', () => {
  const card = cardInstance(true)
  const original = { id: 1, title: '乘法', formula_blocks: [{ latex: 'a b' }] }
  changeCard(card, original)
  card.toggleCardFlip()
  card.data.recitationScrollTop = 900
  card.writes = []
  card._flipGesture = { x: 100, y: 80 }
  card._flipTapSuppressedUntil = Date.now() + 500
  const updated = { ...original, title: '乘法法则', formula_blocks: [{ latex: 'a b = b a' }] }
  changeCard(card, updated)
  assert.equal(card.data.isFlipped, false)
  assert.equal(card.data.flipAngle, 360, 'content changes finish the forward turn onto a new prompt')
  assert.equal(card._flipTapSuppressedUntil, 0)
  assert.equal(card._flipGesture, null)
  assert.ok(card.data.formulaBlocks[0].readingRows.length)
  assert.deepEqual(card.writes.filter(patch => 'recitationScrollTop' in patch),
    [{ recitationScrollAnimated: false, recitationScrollTop: 1 }, { recitationScrollTop: 0 }], 'new content resets without animating through the previous scroll position')
})

test('switching cards resets the answer while favorite metadata keeps the current face', () => {
  const card = cardInstance(true)
  const original = { id: 1, title: '乘法', formula_blocks: [{ latex: 'a b' }] }
  changeCard(card, original)
  card.toggleCardFlip()
  const formulas = card.data.formulaBlocks
  changeCard(card, { ...original, isFavorited: true })
  assert.equal(card.data.isFlipped, true)
  assert.equal(card.data.flipAngle, 180)
  assert.equal(card.data.formulaBlocks, formulas, 'favorite updates do not reparse formulas')
  changeCard(card, { ...original, id: 2 })
  assert.equal(card.data.isFlipped, false)
  assert.equal(card.data.flipAngle, 360, 'switching cards reaches the new prompt without reversing')
  assert.equal(card.data.recitationMode, true, 'card navigation preserves the chosen mode')
})

test('changing modes resets the face and cancels stale expanded reading measurements', () => {
  const card = cardInstance(true)
  changeCard(card, { id: 1, title: '乘法', formula_blocks: [{ latex: 'a b' }] })
  const formulas = card.data.formulaBlocks
  card.toggleCardFlip()
  let measured
  const query = {
    selectAll() { return this }, select() { return this }, boundingClientRect() { return this },
    exec(callback) { measured = callback },
  }
  card.createSelectorQuery = () => query
  card.openFormulaReading({ currentTarget: { dataset: { index: 0 } } })
  assert.equal(card._readingOpening, true)
  card._flipGesture = { x: 100, y: 80 }
  card._flipTapSuppressedUntil = Date.now() + 500
  changeMode(card, false)
  measured([])
  assert.equal(card._readingOpening, false)
  assert.equal(card.data.expandedBlock, null)
  assert.equal(card.data.isFlipped, false)
  assert.equal(card.data.flipAngle, 0)
  assert.equal(card._flipGesture, null)
  assert.equal(card._flipTapSuppressedUntil, 0)
  assert.equal(card.data.formulaBlocks, formulas, 'mode changes reuse prepared math nodes')
  assert.deepEqual(card._readingLayouts, {})
  assert.equal(card.events.at(-1).name, 'formulaend')
  changeMode(card, true)
  card.toggleCardFlip()
  card.openFormulaReading({ currentTarget: { dataset: { index: 0 } } })
  measured([])
  assert.ok(card.data.expandedBlock)
  changeMode(card, false)
  assert.equal(card.data.expandedBlock, null)
  assert.equal(card.events.at(-2).name, 'readingchange')
  assert.equal(card.events.at(-2).detail.expanded, false)
})

test('only scrollable formula rows claim card navigation gestures', () => {
  const card = cardInstance()
  card.onFormulaTouchStart({ currentTarget: { dataset: { scrollable: false } } })
  card.onFormulaTouchEnd()
  assert.deepEqual(card.events, [], 'a short formula must not capture the reader swipe')

  card.onFormulaTouchStart({ currentTarget: { dataset: { scrollable: 'true' } } })
  card.onFormulaTouchStart({ currentTarget: { dataset: { scrollable: true } } })
  card.onFormulaTouchEnd()
  assert.deepEqual(card.events.map(event => event.name), ['formulastart', 'formulaend'],
    'one overflowing formula emits one balanced gesture pair')
  card.onFormulaTouchEnd()
  assert.deepEqual(card.events.map(event => event.name), ['formulastart', 'formulaend'],
    'an unmatched end cannot leave stale reader gesture state')
})

test('native formula measurements distinguish fitting rows from visual overflow', () => {
  const card = cardInstance()
  card.data.cardRenderKey = 'measured-formula-card'
  card.data.formulaBlocks = [{
    hasWideRows: false,
    readingRows: [
      { _key: 'fitting', isScrollable: false, canScrollX: true, lineItems: [{ _key: 'fitting-line' }] },
      { _key: 'overflow', isScrollable: false, canScrollX: true, lineItems: [{ _key: 'overflow-line' }] },
    ],
  }]
  let finishMeasurement
  card.createSelectorQuery = () => ({
    selectAll() { return this },
    boundingClientRect() { return this },
    exec(callback) { finishMeasurement = callback },
  })
  card.measureFormulaOverflow()
  finishMeasurement([[{ width: 280 }, { width: 280 }], [{ width: 210 }, { width: 520 }]])
  const rows = card.data.formulaBlocks[0].readingRows
  assert.equal(rows[0].canScrollX, false, 'a fitting row lets card swipes through')
  assert.equal(rows[1].canScrollX, true, 'a visually overflowing row owns the horizontal gesture')
  assert.equal(card.data.formulaBlocks[0].hasWideRows, true)

  changeCard(card, {
    id: 9,
    formula_blocks: [
      { latex: String.raw`\text{${'长'.repeat(30)}}` },
      { latex: 'x'.repeat(80) },
      { latex: String.raw`\frac{${'a'.repeat(30)}}{b}` },
    ],
  })
  assert.ok(card.data.formulaBlocks.every(block => block.readingRows.every(row => row.canScrollX)),
    'CJK, Latin and structured text start conservatively before native width measurement')
})

test('formula gesture cancellation releases stale locks across card and page lifecycle changes', () => {
  const mutations = [
    card => changeCard(card, { id: 2, title: '新卡', formula_blocks: [] }),
    card => changeMode(card, false),
    card => definition.pageLifetimes.hide.call(card),
  ]
  for (const mutate of mutations) {
    const card = cardInstance(true)
    card.data.card = { id: 1, title: '旧卡', formula_blocks: [] }
    card.onFormulaTouchStart({ currentTarget: { dataset: { scrollable: true } } })
    assert.deepEqual(card.events.map(event => event.name), ['formulastart'])
    mutate(card)
    assert.deepEqual(card.events.map(event => event.name), ['formulastart', 'formulaend'])
    assert.equal(card._formulaTouchBlocksNavigation, false)

    card.onFormulaTouchStart({ currentTarget: { dataset: { scrollable: true } } })
    assert.deepEqual(card.events.map(event => event.name),
      ['formulastart', 'formulaend', 'formulastart'], 'the next gesture is not swallowed')
    card.onFormulaTouchEnd()
    assert.deepEqual(card.events.map(event => event.name),
      ['formulastart', 'formulaend', 'formulastart', 'formulaend'])
  }
})

let readerDefinition
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../subpackages/formulas/reader/index.js'), 'utf8'), {
  require: () => ({}), Page: value => { readerDefinition = value }, console,
  clearTimeout() {}, setTimeout(callback) { callback(); return 1 },
})

function readerInstance() {
  return {
    ...readerDefinition,
    data: structuredClone(readerDefinition.data),
    _readerAlive: true,
    setData(patch, callback) { applyDataPatch(this.data, patch); if (callback) callback() },
  }
}
const modeEvent = mode => ({ currentTarget: { dataset: { mode } } })

test('component capture explicitly switches cards on both recitation faces and in browse mode', () => {
  for (const [recitationMode, isFlipped] of [[false, false], [true, false], [true, true]]) {
    const reader = readerInstance()
    const moves = []
    reader.goNext = () => moves.push('next')
    reader.goPrev = () => moves.push('prev')
    const card = cardInstance(recitationMode)
    card.data.isFlipped = isFlipped
    card.triggerEvent = (name, detail) => {
      const handler = { readertouchstart: 'onReaderTouchStart', readertouchmove: 'onReaderTouchMove', readertouchend: 'onReaderTouchEnd', readertouchcancel: 'onReaderTouchCancel' }[name]
      if (handler) reader[handler]({ detail })
    }
    for (const [start, end] of [[240, 80], [80, 240]]) {
      card.onCardTouchStart({ touches: [{ clientX: start, clientY: 100 }] })
      card.onCardTouchMove({ touches: [{ clientX: end, clientY: 102 }] })
      card.onCardTouchEnd({ changedTouches: [{ clientX: end, clientY: 102 }] })
    }
    assert.deepEqual(moves, ['next', 'prev'])
    assert.equal(card.data.isFlipped, isFlipped, 'a page swipe never flips the answer')
    card.onCardTouchStart({ touches: [{ clientX: 240, clientY: 100 }] })
    card.onCardTouchMove({ touches: [{ clientX: 100, clientY: 100 }, { clientX: 200, clientY: 110 }] })
    card.onCardTouchEnd({ changedTouches: [{ clientX: 80, clientY: 102 }] })
    assert.equal(moves.length, 2, 'multi-touch stays cancelled through touchend')
  }
  const component = fs.readFileSync(path.join(__dirname, '../subpackages/formulas/components/formula-card/index.wxml'), 'utf8')
  assert.match(component, /capture-bind:touchstart="onCardTouchStart"/)
  const reader = fs.readFileSync(path.join(__dirname, '../subpackages/formulas/reader/index.wxml'), 'utf8')
  assert.match(reader, /bind:readertouchend="onReaderTouchEnd"/)
  assert.doesNotMatch(reader, /bindtouchend="onReaderTouchEnd"/, 'one gesture has one navigation owner')
})

test('library mode changes preserve the list, filters and pagination', () => {
  const runtime = navigationRuntime()
  const library = runtime.loadPage('library')
  const formulas = [{ id: 1 }, { id: 2 }]
  Object.assign(library.data, { formulas, activeChapterId: 4, searchValue: '积分', activeTags: [8], page: 3 })
  library.setReaderMode(modeEvent('recite'))
  assert.equal(library.data.recitationMode, true)
  assert.equal(library.data.formulas, formulas)
  assert.equal(library.data.activeChapterId, 4)
  assert.equal(library.data.searchValue, '积分')
  assert.deepEqual(library.data.activeTags, [8])
  assert.equal(library.data.page, 3)
  library.setReaderMode(modeEvent('browse'))
  assert.equal(library.data.recitationMode, false)
})

test('library rejects invalid modes and restores the chosen mode after reopening', () => {
  const runtime = navigationRuntime()
  const library = runtime.loadPage('library')
  library.setReaderMode(modeEvent('random'))
  assert.equal(library.data.recitationMode, false)
  library.setReaderMode(modeEvent('recite'))
  const reopened = runtime.loadPage('library')
  reopened.syncReaderMode()
  assert.equal(reopened.data.recitationMode, true)
  reopened.setReaderMode(modeEvent(''))
  assert.equal(reopened.data.recitationMode, true)
})

test('ordered and random navigation retain recitation mode', () => {
  const ordered = readerInstance()
  Object.assign(ordered.data, { recitationMode: true, currentCard: { id: 2 }, sequenceIds: [1, 2, 3], sequenceIndex: 1 })
  ordered.syncNavigationState()
  const requests = []
  ordered.loadCard = (...args) => requests.push(args)
  ordered.goPrev()
  ordered.goNext()
  assert.deepEqual(requests.map(args => args[0]), [1, 3])
  assert.equal(ordered.data.recitationMode, true)

  const random = readerInstance()
  const first = { id: 1 }
  const second = { id: 2 }
  Object.assign(random.data, { isRandom: true, recitationMode: true, displayCards: [first, second], currentCard: second, currentIndex: 1 })
  random.syncNavigationState()
  random.goPrev()
  assert.equal(random.data.currentCard, first)
  assert.equal(random.data.recitationMode, true)
  random.goNext()
  assert.equal(random.data.currentCard, second)
  assert.equal(random.data.recitationMode, true)
})

// Load the real page dependencies, including storage-core's actual exports.
// A permissive storage stub used to hide the broken library -> reader sequence.
function navigationRuntime() {
  const memory = new Map([['user', { id: 7 }], ['token', 'formula-test-session-a']])
  const urls = [], requests = []
  const wx = {
    getWindowInfo: () => ({ windowWidth: 375 }),
    getDeviceInfo: () => ({ system: 'Node test' }),
    getStorageSync: key => memory.get(key),
    setStorageSync: (key, value) => memory.set(key, value),
    removeStorageSync: key => memory.delete(key),
    getStorageInfoSync: () => ({ keys: Array.from(memory.keys()) }),
    navigateTo: value => urls.push(value.url),
    showToast() {},
  }
  global.wx = wx
  const api = {
    now: () => Date.now(),
    async request(method, url, params) {
      requests.push({ method, url, params })
      if (url === '/formulas/favorites/list') return { items: [] }
      if (/^\/formulas\/\d+$/.test(url)) return { id: Number(url.split('/').at(-1)), title: '完整公式' }
      return { items: [] }
    },
  }
  function loadPage(name) {
    const file = path.join(__dirname, `../subpackages/formulas/${name}/index.js`)
    const localRequire = createRequire(file)
    let page
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
      require: name => name === '../../../utils/api' ? api :
        name === '../../../utils/auth' ? { isLoggedIn: () => Boolean(memory.get('token')) } : localRequire(name),
      wx, Page: value => { page = value }, console,
      clearTimeout() {}, setTimeout(callback) { callback(); return 1 },
    })
    return { ...page, data: structuredClone(page.data),
      setData(patch, callback) { applyDataPatch(this.data, patch); if (callback) callback() } }
  }
  function open(url) {
    const reader = loadPage('reader')
    reader.onLoad(Object.fromEntries(new URL('https://fixture.local' + url).searchParams))
    return reader
  }
  return { memory, urls, requests, api, wx, loadPage, open }
}
const settleNavigation = () => new Promise(resolve => setImmediate(resolve))

test('library and reader preserve label-only card types through enrichment and switching covers', async () => {
  const runtime = navigationRuntime()
  const reader = runtime.loadPage('reader')
  const library = runtime.loadPage('library')
  const card = cardInstance(true)
  for (const [metadata, label, background] of [
    [{ studyCardTypeLabel: '定义' }, '定义', 'bamboo'],
    [{ studyCardTypeLabel: '易混' }, '易混', 'bamboo'],
    [{ studyCardTypeLabel: '陷阱' }, '陷阱', 'bamboo'],
    [{ study_card_type: 'formula', studyCardTypeLabel: '定义' }, '公式', 'celadon'],
    [{ study_card_type: ' ', studyCardTypeLabel: ' 典型陷阱 ' }, '典型陷阱', 'bamboo'],
    [{}, '公式', 'celadon'],
    [{ study_card_type: ' ', studyCardType: 'confusable' }, '易混概念', 'bamboo'],
  ]) {
    const [listed] = library.decorateFormulaItems([{ id: 1, title: '背诵', ...metadata }])
    if (!metadata.studyCardType) assert.equal(listed.studyCardTypeLabel, label)
    const enriched = await reader.enrichCard(listed)
    assert.equal(enriched.studyCardTypeLabel, label)
    changeCard(card, enriched)
    assert.equal(card.data.reciteFrontBgVariant, background)
  }
})

test('408 recitation pairs each detail type on entry, next, previous and filtered random draw', async () => {
  const runtime = navigationRuntime()
  const library = runtime.loadPage('library')
  const cards = [
    { id: 407, study_card_type: 'key_conclusion' },
    { id: 416, study_card_type: 'definition' },
    { id: 291, study_card_type: 'comparison' },
    { id: 341, study_card_type: 'confusable' },
    { id: 317, study_card_type: 'trap' },
  ].map(item => ({ ...item, exam_scope: 'exam408', card_type: 'pure_formula', title: '408 速记' }))
  runtime.api.request = async (_, url, params) => {
    if (url === '/formulas/favorites/list') return { items: [] }
    if (url === '/formulas/random/next') {
      assert.equal(params.exam_scope, 'exam408')
      assert.equal(params.study_card_type, 'trap')
      return cards.at(-1)
    }
    return cards.find(card => url === `/formulas/${card.id}`)
  }
  library.setReaderMode(modeEvent('recite'))
  Object.assign(library.data, { activeSubject: 'exam408', formulas: cards, hasMore: false })
  library.goToReader({ currentTarget: { dataset: { id: 407 } } })
  const reader = runtime.open(runtime.urls[0])
  const component = cardInstance(true)
  async function check(page, id, variant) {
    await settleNavigation()
    assert.equal(page.data.recitationMode, true)
    assert.equal(page.data.currentCard.id, id)
    changeCard(component, page.data.currentCard)
    assert.equal(component.data.reciteFrontBgVariant, variant)
  }
  await check(reader, 407, 'celadon')
  for (const [id, variant] of [[416, 'bamboo'], [291, 'celadon'], [341, 'bamboo']]) {
    reader.goNext()
    await check(reader, id, variant)
  }
  reader.goPrev()
  await check(reader, 291, 'celadon')
  library.data.activeStudyCardType = 'trap'
  library.goToRandom()
  await check(runtime.open(runtime.urls.at(-1)), 317, 'bamboo')
})

test('switching graph cards ignores old load and error events while preserving the reserved image ratio', () => {
  const card = cardInstance(true)
  card.data.graphImageUrl = '/fixture-first.svg'
  card.data.graphThumbnailUrl = '/fixture-first-thumb.svg'
  changeCard(card, { id: 1, title: '函数图一', card_type: 'function_graph', graph_asset: { width: 400, height: 300 } })
  const event = (cardId, src) => ({ currentTarget: { dataset: { cardId, src } }, detail: { width: 100, height: 500 } })
  const staleFull = event(1, card.data.graphImageUrl)
  const staleThumbnail = event(1, card.data.graphThumbnailUrl)
  card.data.graphImageUrl = '/fixture-second.svg'
  card.data.graphThumbnailUrl = '/fixture-second-thumb.svg'
  changeCard(card, { id: 2, title: '函数图二', card_type: 'function_graph', graph_asset: { width: 500, height: 300 } })
  card._refreshDisplayGraph()
  const ratio = card.data.graphViewportRatio
  const formulas = card.data.formulaBlocks
  const writes = card.writes.length
  card.onGraphError(staleThumbnail)
  card.onFullGraphLoad(staleFull)
  card.onFullGraphError(staleFull)
  card.onGraphLoad(staleThumbnail)
  assert.equal(card.writes.length, writes, 'old image callbacks must not alter the new card')
  card.onFullGraphLoad(event(2, card.data.graphImageUrl))
  assert.equal(card.data.graphLoaded, true)
  card.data.recitationScrollTop = 420
  card.onGraphError(event(2, card.data.graphImageUrl))
  assert.equal(card.data.graphLoadError, true)
  assert.equal(card.data.graphViewportRatio, ratio, 'network dimensions do not resize the image viewport')
  assert.equal(card.data.formulaBlocks, formulas)
  assert.equal(card.data.recitationScrollTop, 420, 'image state never resets the scroll position')
})

test('real library entry keeps swipe navigation with real session storage after removing the floating capsule', async () => {
  const runtime = navigationRuntime()
  const library = runtime.loadPage('library')
  library.data.formulas = [{ id: 201 }, { id: 202 }, { id: 203 }]
  library.data.hasMore = false
  library.goToReader({ currentTarget: { dataset: { id: 201 } } })
  assert.ok(runtime.memory.get('reader_sequence'), 'library must save the sequence without swallowing a missing session method')
  const reader = runtime.open(runtime.urls[0])
  await settleNavigation()
  assert.deepEqual(Array.from(reader.data.sequenceIds), [201, 202, 203])
  assert.equal(reader.data.canGoNext, true)
  reader.onReaderTouchStart({ touches: [{ clientX: 240, clientY: 100 }] })
  reader.onReaderTouchMove({ touches: [{ clientX: 100, clientY: 103 }] })
  reader.onReaderTouchEnd({ changedTouches: [{ clientX: 100, clientY: 103 }] })
  await settleNavigation()
  assert.equal(reader.data.currentCard.id, 202, 'page swipe loads the next card')
  reader.onReaderTouchStart({ touches: [{ clientX: 240, clientY: 100 }] })
  reader.onReaderTouchMove({ touches: [{ clientX: 100, clientY: 103 }] })
  reader.onReaderTouchEnd({ changedTouches: [{ clientX: 100, clientY: 103 }] })
  await settleNavigation()
  assert.equal(reader.data.currentCard.id, 203, 'a second page swipe continues through the sequence')
  reader.goPrev()
  await settleNavigation()
  assert.equal(reader.data.currentCard.id, 202, 'the retained previous helper still supports swipe direction handling')
})

test('mode reaches list, random, favorite and direct entries without persisting auth fragments', async () => {
  const runtime = navigationRuntime()
  const library = runtime.loadPage('library')
  library.setReaderMode(modeEvent('recite'))
  library.data.formulas = [{ id: 201 }, { id: 202 }]
  library.data.hasMore = false
  library.goToReader({ currentTarget: { dataset: { id: 201 } } })
  assert.equal(runtime.open(runtime.urls.at(-1)).data.recitationMode, true)
  library.goToRandom()
  const random = runtime.loadPage('reader')
  random.loadRandomCard = () => {}
  random.onLoad(Object.fromEntries(new URL('https://fixture.local' + runtime.urls.at(-1)).searchParams))
  assert.equal(random.data.isRandom, true)
  assert.equal(random.data.recitationMode, true)
  library.goToFavorites()
  assert.equal(new URL('https://fixture.local' + runtime.urls.at(-1)).searchParams.get('mode'), 'recite')
  assert.equal(runtime.open('/subpackages/formulas/reader/index?id=201').data.recitationMode, true)
  const serialized = JSON.stringify(Array.from(runtime.memory.entries()).filter(entry => !['token', 'user'].includes(entry[0])))
  assert.equal(serialized.includes(runtime.memory.get('token')), false, 'no generation/token fragment is persisted in formula caches')
  const storage = require('../utils/storage')
  storage.clearSession()
  assert.equal(runtime.memory.has('reader_sequence'), false)
  assert.equal(Array.from(runtime.memory.keys()).some(key => key.endsWith('formula-reader-mode')), false, 'logout clears the preference through the existing session prefix')
  await settleNavigation()
})

test('owner, logout, guests, expiry and stale requested indexes cannot reuse another sequence or mode', async () => {
  for (const boundary of ['owner', 'logout', 'guest', 'expiry', 'future']) {
    const runtime = navigationRuntime()
    const library = runtime.loadPage('library')
    library.data.formulas = [{ id: 201 }, { id: 202 }]
    library.data.hasMore = false
    library.setReaderMode(modeEvent('recite'))
    library.goToReader({ currentTarget: { dataset: { id: 201 } } })
    const valid = runtime.open(runtime.urls[0].replace('index=0', 'index=1'))
    assert.equal(valid.data.sequenceIndex, 0, 'current ID wins over a stale index')
    if (boundary === 'owner') runtime.memory.set('user', { id: 8 })
    if (boundary === 'logout') require('../utils/storage').clearSession()
    if (boundary === 'guest') runtime.memory.delete('token') // even with a stale stored user
    if (boundary === 'expiry') runtime.memory.get('reader_sequence').savedAt -= 31 * 60 * 1000
    if (boundary === 'future') runtime.memory.get('reader_sequence').savedAt += 60000
    const reader = runtime.open('/subpackages/formulas/reader/index?id=201')
    assert.equal(reader.data.sequenceIds.length, 0, boundary)
    if (!['expiry', 'future'].includes(boundary)) assert.equal(reader.data.recitationMode, false, boundary)
    if (boundary === 'guest') assert.equal(reader.data.guestMode, true)
    await settleNavigation()
  }
})

test('library pagination extends the sequence with the original filters', async () => {
  const runtime = navigationRuntime()
  const originalRequest = runtime.api.request
  runtime.api.request = async (method, url, params) => {
    if (url !== '/formulas') return originalRequest(method, url, params)
    runtime.requests.push({ method, url, params })
    return { items: [{ id: 203 }, { id: 204 }], total: 4 }
  }
  const library = runtime.loadPage('library')
  Object.assign(library.data, { formulas: [{ id: 201 }, { id: 202 }], pageSize: 2, page: 2, hasMore: true,
    activeSubject: 'exam408', activeStudyCardType: 'definition', activeChapterId: 8,
    tags: [{ id: 1, code: 'a&b' }], activeTags: [1], searchValue: 'A&B + 定义', onlyFavorites: true })
  library.goToReader({ currentTarget: { dataset: { id: 202 } } })
  const reader = runtime.open(runtime.urls[0])
  await settleNavigation()
  assert.equal(reader.data.canGoNext, true, 'last loaded card can fetch the next page')
  reader.goNext()
  await settleNavigation()
  assert.equal(reader.data.currentCard.id, 203)
  const request = runtime.requests.find(value => value.url === '/formulas')
  assert.deepEqual({ ...request.params }, { subject_code: 'exam408', exam_scope: 'exam408', chapter_id: '8', tags: 'a&b',
    library_type: 'formula', study_card_type: 'definition', q: 'A&B + 定义', favorite_only: true, page: 2, page_size: 2 })
  assert.deepEqual(Array.from(reader.data.sequenceIds), [201, 202, 203, 204])
  assert.equal(reader.data.sequenceTotal, 4)
})

test('a missing cache recovers the library scope without adding the current cards chapter', async () => {
  const runtime = navigationRuntime()
  const originalRequest = runtime.api.request
  runtime.api.request = async (method, url, params) => {
    if (/^\/formulas\/\d+$/.test(url)) return { id: 201, subject_code: 'math', chapter_id: 9 }
    if (url !== '/formulas') return originalRequest(method, url, params)
    runtime.requests.push({ method, url, params })
    return { items: [{ id: 201 }, { id: 202 }], total: 2 }
  }
  const library = runtime.loadPage('library')
  Object.assign(library.data, { formulas: [{ id: 201 }, { id: 202 }], pageSize: 2, page: 2, hasMore: false })
  library.goToReader({ currentTarget: { dataset: { id: 201 } } })
  runtime.memory.delete('reader_sequence')
  const reader = runtime.open(runtime.urls[0])
  await settleNavigation()
  assert.equal(reader.data.canGoNext, true)
  assert.equal(runtime.requests.find(request => request.url === '/formulas').params.chapter_id, undefined,
    'all chapters stays all chapters during recovery')
})

test('explicit filters and sequences cannot replace the displayed cards navigation context', () => {
  const runtime = navigationRuntime()
  const library = runtime.loadPage('library')
  Object.assign(library.data, { formulas: [{ id: 201 }, { id: 202 }], tags: [{ id: 1, code: 'A' }], activeTags: [1], hasMore: false })
  library.goToReader({ currentTarget: { dataset: { id: 201 } } })
  const changedScope = runtime.open('/subpackages/formulas/reader/index?id=201&subject_code=math&tags=B')
  assert.equal(changedScope.data.sequenceIds.length, 0, 'a previous filter scope cannot override an explicit new one')
  runtime.memory.delete('reader_sequence')
  const unrelated = runtime.open('/subpackages/formulas/reader/index?id=201&ids=11,12&index=0')
  assert.equal(unrelated.data.sequenceIds.length, 0, 'a sequence must contain the displayed card')
})

test('direct-entry sequence recovery finds cards beyond the first 100 and supports the previous page', async () => {
  const runtime = navigationRuntime()
  const originalRequest = runtime.api.request
  runtime.api.request = async (method, url, params) => {
    if (/^\/formulas\/\d+$/.test(url)) return { id: Number(url.split('/').at(-1)), subject_code: 'math' }
    if (url !== '/formulas') return originalRequest(method, url, params)
    runtime.requests.push({ method, url, params })
    return { items: Array.from({ length: params.page === 1 ? 100 : 10 }, (_, index) => ({ id: (params.page - 1) * 100 + index + 1 })), total: 110 }
  }
  const reader = runtime.open('/subpackages/formulas/reader/index?id=101')
  await settleNavigation()
  assert.equal(reader.data.sequenceIds[0], 101)
  assert.equal(reader.data.sequencePosition, 101, 'reader counts from the beginning of the filtered list')
  assert.equal(reader.data.sequenceTotal, 110)
  assert.equal(reader.data.sequenceHasPrev, true)
  reader.goPrev()
  await settleNavigation()
  assert.equal(reader.data.currentCard.id, 100)
  assert.equal(reader.data.sequencePosition, 100, 'prepending a page preserves absolute card positions')
  assert.equal(reader.data.sequenceHasPrev, false)
  assert.deepEqual(runtime.requests.filter(request => request.url === '/formulas').map(request => request.params.page), [1, 2, 1])
})

test('random navigation sends the selected scope instead of dropping its parameters', async () => {
  const runtime = navigationRuntime()
  const originalRequest = runtime.api.request
  runtime.api.request = async (method, url, params) => {
    if (url !== '/formulas/random/next') return originalRequest(method, url, params)
    runtime.requests.push({ method, url, params })
    return { id: 208 }
  }
  const reader = runtime.open('/subpackages/formulas/reader/index?random=1&subject_code=exam408&exam_scope=exam408&chapter_id=8&tags=a%26b&library_type=formula&study_card_type=definition&mode=recite')
  await settleNavigation()
  assert.equal(reader.data.currentCard.id, 208)
  assert.equal(reader.data.recitationMode, true)
  assert.deepEqual({ ...runtime.requests.find(request => request.url === '/formulas/random/next').params }, {
    subject_code: 'exam408', exam_scope: 'exam408', chapter_id: '8', tags: 'a&b', library_type: 'formula', study_card_type: 'definition',
  })
})

test('reader accepts clear swipes, fast short flicks and gestures with an imprecise start', () => {
  const reader = readerInstance()
  reader.goNext = () => { reader.nextCount = (reader.nextCount || 0) + 1 }
  reader.goPrev = () => { reader.prevCount = (reader.prevCount || 0) + 1 }

  reader.onReaderTouchStart({ touches: [{ clientX: 240, clientY: 100 }] })
  reader.onReaderTouchEnd({ changedTouches: [{ clientX: 100, clientY: 103 }] })
  assert.equal(reader.nextCount, 1, 'native platforms may coalesce move events')

  reader.onReaderTouchStart({ touches: [{ clientX: 240, clientY: 100 }] })
  reader._readerGesture.startedAt -= 50
  reader.onReaderTouchEnd({ changedTouches: [{ clientX: 214, clientY: 102 }] })
  assert.equal(reader.nextCount, 2, 'a 26px fast flick should not be lost')

  reader.onReaderTouchStart({ touches: [{ clientX: 240, clientY: 100 }] })
  reader.onReaderTouchMove({ touches: [{ clientX: 236, clientY: 112 }] })
  reader.onReaderTouchEnd({ changedTouches: [{ clientX: 170, clientY: 114 }] })
  assert.equal(reader.nextCount, 3, 'the final horizontal displacement wins over an imprecise first sample')

  reader.onReaderTouchStart({ touches: [{ clientX: 100, clientY: 100 }] })
  reader.onReaderTouchEnd({ changedTouches: [{ clientX: 140, clientY: 102 }] })
  assert.equal(reader.prevCount, 1, 'right swipes retain the previous-card direction')
})

test('reader rejects slow short drags, vertical, multi-touch, cancelled and blocked gestures', () => {
  const reader = readerInstance()
  reader.goNext = () => { reader.nextCount = (reader.nextCount || 0) + 1 }
  const start = { touches: [{ clientX: 240, clientY: 100 }] }
  const end = { changedTouches: [{ clientX: 100, clientY: 103 }] }

  reader.onReaderTouchStart(start)
  reader._readerGesture.startedAt -= 500
  reader.onReaderTouchEnd({ changedTouches: [{ clientX: 213, clientY: 102 }] })
  assert.equal(reader.nextCount, undefined, 'a slow 27px drag stays below the displacement floor')

  reader.onReaderTouchStart(start)
  reader.onReaderTouchEnd({ changedTouches: [{ clientX: 210, clientY: 127 }] })
  assert.equal(reader.nextCount, undefined, 'a near-square diagonal remains a vertical scroll')

  reader.onReaderTouchStart(start)
  reader._readerGesture.startedAt -= 50
  reader.onReaderTouchEnd({ changedTouches: [{ clientX: 218, clientY: 120 }] })
  assert.equal(reader.nextCount, undefined, 'a fast flick still needs a clear horizontal axis')

  for (const gesture of ['vertical', 'multi', 'cancel', 'expanded', 'formula']) {
    reader.onReaderTouchStart(start)
    if (gesture === 'vertical') reader.onReaderTouchMove({ touches: [{ clientX: 235, clientY: 180 }] })
    if (gesture === 'multi') reader.onReaderTouchMove({ touches: [{ clientX: 150, clientY: 101 }, { clientX: 180, clientY: 110 }] })
    if (gesture === 'cancel') reader.onReaderTouchCancel()
    if (gesture === 'expanded') reader.data.formulaReadingExpanded = true
    if (gesture === 'formula') reader.onFormulaGestureStart()
    reader.onReaderTouchEnd(gesture === 'vertical'
      ? { changedTouches: [{ clientX: 235, clientY: 180 }] }
      : end)
    assert.equal(reader.nextCount, undefined, gesture)
    reader.data.formulaReadingExpanded = false
    reader._formulaGestureActive = false
  }
})

test('late sequence/card responses cannot write after unload or a session change', async () => {
  for (const boundary of ['unload', 'session']) {
    const runtime = navigationRuntime()
    let resolve
    runtime.api.request = () => new Promise(done => { resolve = done })
    const reader = runtime.open('/subpackages/formulas/reader/index?id=201')
    if (boundary === 'unload') reader.onUnload()
    else require('../utils/storage').clearSession()
    resolve({ id: 201 })
    await settleNavigation()
    assert.equal(reader.data.currentCard, null, boundary)
    const writes = []
    reader.setData = patch => writes.push(patch)
    const pending = reader.ensureSequence({ id: 201, subject_code: 'math' })
    resolve({ items: [{ id: 201 }, { id: 202 }], total: 2 })
    await pending
    assert.equal(writes.length, 0, boundary)
  }
})

test('library session changes clear previous favorite membership and block stale navigation', () => {
  const runtime = navigationRuntime()
  const library = runtime.loadPage('library')
  for (const method of ['measureNavigation', 'loadCatalog', 'loadTags', 'loadFavoriteIds', 'loadFormulas']) library[method] = () => {}
  library.onLoad({ favorites: '1' })
  library.onShow()
  Object.assign(library.data, { formulas: [{ id: 201, isFavorited: true }], favoriteIds: [201], onlyFavorites: true })
  runtime.memory.delete('token')
  library.goToReader({ currentTarget: { dataset: { id: 201 } } })
  assert.equal(runtime.urls.length, 0, 'an old owners list must not be stamped with the new session')
  library.onShow()
  assert.equal(library.data.guestMode, true)
  assert.equal(library.data.onlyFavorites, false)
  assert.equal(library.data.favoriteIds.length, 0)
  assert.equal(library.data.formulas.length, 0)
})

test('recitation uses the available phone height and keeps safe-area navigation reachable', async () => {
  for (const [width, height, status, bottomInset] of [[320, 568, 20, 0], [390, 844, 47, 34], [430, 932, 59, 34]]) {
    const runtime = navigationRuntime()
    runtime.wx.getWindowInfo = () => ({ windowWidth: width, windowHeight: height, screenHeight: height,
      statusBarHeight: status, safeArea: { bottom: height - bottomInset } })
    runtime.wx.getMenuButtonBoundingClientRect = () => ({ top: status + 7, height: 32 })
    const reader = runtime.open('/subpackages/formulas/reader/index?id=201&ids=201,202&mode=recite')
    await settleNavigation()
    const cardHeight = reader.data.recitationHeight
    assert.ok(cardHeight > width * 760 / 750, 'a tall phone is not limited to the old width-based stage: ' + width)
    assert.equal(reader.data.recitationNeedsScroll, false)
    assert.ok(cardHeight + status + 46 + 44 + bottomInset < height, 'card leaves space for navigation and safe area')
    const top = status + 46 + 48
    assert.ok(height - bottomInset - top - cardHeight <= 13,
      'floating controls do not reserve a permanent bottom navigation row')
    runtime.wx.getWindowInfo = () => ({ windowWidth: width, windowHeight: height, screenHeight: height,
      statusBarHeight: status, safeArea: { bottom: height } })
    reader.onResize({ size: { windowWidth: width, windowHeight: height } })
    assert.equal(reader.data.recitationHeight, cardHeight + bottomInset, 'safe area is reserved once, not twice')
    const currentCard = reader.data.currentCard
    reader.onResize({ size: { windowWidth: 844, windowHeight: 320 } })
    assert.equal(reader.data.recitationNeedsScroll, true, 'a very short window allows page scrolling instead of clipping controls')
    assert.equal(reader.data.currentCard, currentCard, 'resize does not reload or replace prepared card content')
    reader.onUnload()
  }
})

test('native reader measurements refine height and stale resize/unload measurements are ignored', () => {
  const runtime = navigationRuntime()
  runtime.wx.getWindowInfo = () => ({ windowWidth: 390, windowHeight: 844, screenHeight: 844, safeArea: { bottom: 810 } })
  const reader = runtime.loadPage('reader')
  reader._readerAlive = true
  reader.data.currentCard = { id: 201 }
  const pending = []
  reader.createSelectorQuery = () => ({ select() { return this }, boundingClientRect() { return this }, exec(callback) { pending.push(callback) } })
  reader.updateReaderViewport()
  const initialHeight = reader.data.recitationHeight
  pending.shift()([{ bottom: 220 }])
  assert.ok(reader.data.recitationHeight < initialHeight, 'a taller measured header reduces the stage before the footer')
  const topHeight = reader.data.recitationHeight
  reader.onResize({ size: { windowWidth: 390, windowHeight: 844 } })
  pending.shift()([{ bottom: 220 }])
  assert.equal(reader.data.recitationHeight, topHeight, 'the fixed metadata row keeps its position when only the content scrolls')
  reader.onResize({ size: { windowWidth: 390, windowHeight: 700 } })
  const oldResize = pending.shift()
  reader.onResize({ size: { windowWidth: 390, windowHeight: 800 } })
  const freshHeight = reader.data.recitationHeight
  oldResize([{ bottom: 220 }])
  assert.equal(reader.data.recitationHeight, freshHeight, 'older geometry cannot overwrite a later window')
  reader.onUnload()
  pending.shift()([{ bottom: 250 }])
  assert.equal(reader.data.recitationHeight, freshHeight, 'late native measurement cannot update an unloaded reader')
})

// These cases load the real API/auth/storage graph in a fresh module realm.
// Only the wx platform is supplied; no authentication or request method is stubbed.
function renewalRuntime(persistedMemory) {
  const memory = persistedMemory || new Map()
  const requests = [], pending = [], modules = new Map()
  let loginOwner = 7, loginCount = 0, refreshCount = 0, holdPath = ''
  let registeredPage
  const expiresLater = () => Math.floor(Date.now() / 1000) + 7200
  function responseData(url, options) {
    if (url === '/auth/login') return {
      access_token: `fixture-login-${++loginCount}-not-a-credential`,
      refresh_token: 'fixture-refresh-not-a-credential', expires_at: expiresLater(), user: { id: loginOwner },
    }
    if (url === '/auth/refresh') return {
      access_token: `fixture-renew-${++refreshCount}-not-a-credential`,
      refresh_token: 'fixture-rotated-refresh-not-a-credential', expires_at: expiresLater(), user: memory.get('user'),
    }
    if (/^\/formulas\/\d+$/.test(url)) return { id: Number(url.split('/').at(-1)), title: '完整公式' }
    if (url === '/formulas') return { items: [{ id: 201, title: '完整公式' }, { id: 202, title: '另一公式' }], total: 2 }
    if (url === '/formulas/catalog') return { items: [{ code: 'math', name: '数学', children: [{ id: 1, name: '第一章' }] }] }
    return { items: [], total: 0 }
  }
  const wx = {
    getWindowInfo: () => ({ windowWidth: 375 }),
    getDeviceInfo: () => ({ system: 'Node test' }),
    getStorageSync: key => memory.get(key),
    setStorageSync: (key, value) => memory.set(key, value),
    removeStorageSync: key => memory.delete(key),
    getStorageInfoSync: () => ({ keys: Array.from(memory.keys()) }),
    login: async () => ({ code: 'fixture-wechat-code' }),
    showToast() {}, navigateTo() {},
    request(options) {
      const url = new URL(options.url).pathname.replace(/^\/api\/v1/, '')
      requests.push({ url, method: options.method, data: options.data, header: options.header })
      const data = responseData(url, options)
      const reply = () => options.success({ statusCode: 200, data, header: {} })
      if (url === holdPath) pending.push(reply)
      else queueMicrotask(reply)
    },
  }
  const context = vm.createContext({ wx, console, setTimeout, clearTimeout, queueMicrotask,
    Page(value) { registeredPage = value } })
  function loadModule(file) {
    if (modules.has(file)) return modules.get(file).exports
    const module = { exports: {} }
    modules.set(file, module)
    const nativeRequire = createRequire(file)
    const localRequire = name => name.startsWith('.')
      ? loadModule(nativeRequire.resolve(name)) : nativeRequire(name)
    const wrapper = vm.runInContext('(function(require, module, exports, __filename, __dirname) {\n' +
      fs.readFileSync(file, 'utf8') + '\n})', context, { filename: file })
    wrapper(localRequire, module, module.exports, file, path.dirname(file))
    return module.exports
  }
  const utility = name => loadModule(path.resolve(__dirname, '../utils', name + '.js'))
  const auth = utility('auth'), api = utility('api'), storage = utility('storage')
  const state = loadModule(path.resolve(__dirname, '../subpackages/formulas/utils/formula-reader-state.js'))
  function page(name) {
    loadModule(path.resolve(__dirname, `../subpackages/formulas/${name}/index.js`))
    return { ...registeredPage, data: structuredClone(registeredPage.data),
      setData(patch, callback) { applyDataPatch(this.data, patch); if (callback) callback() } }
  }
  return { memory, requests, auth, api, storage, state, page,
    async login(owner = 7) { loginOwner = owner; await auth.wechatLogin() },
    expireSoon() { storage.setStrict(storage.KEYS.TOKEN_EXPIRES_AT, Math.floor(Date.now() / 1000) + 60) },
    hold(url) { holdPath = url },
    release() { holdPath = ''; pending.splice(0).forEach(reply => reply()) },
    get pendingCount() { return pending.length },
  }
}

function saveRenewalPreference(runtime) {
  runtime.state.writeMode('recite')
  runtime.state.writeSequence({ ids: [201, 202], index: 0, params: { subject_code: 'math' },
    firstPage: 1, nextPage: 2, pageSize: 20, hasMore: false }, runtime.api.now())
}

test('real proactive refresh preserves the reader response, mode, sequence and navigation', async () => {
  const runtime = renewalRuntime()
  await runtime.login()
  saveRenewalPreference(runtime)
  const generation = runtime.storage.currentSessionGeneration()
  const token = runtime.auth.getToken()
  runtime.expireSoon()
  const reader = runtime.page('reader')
  reader.onLoad({ id: '201', source: 'library', subject_code: 'math' })
  await settleNavigation()
  assert.equal(runtime.requests.filter(request => request.url === '/auth/refresh').length, 1)
  assert.notEqual(runtime.auth.getToken(), token, 'the real API must rotate the access token')
  assert.equal(runtime.storage.currentSessionGeneration(), generation, 'renewal is the same authenticated session')
  assert.equal(reader.data.currentCard && reader.data.currentCard.id, 201, 'the successful post-refresh response must be applied')
  assert.equal(reader.data.loading, false)
  assert.equal(reader.readerSessionValid(), true)
  assert.equal(reader.data.recitationMode, true)
  assert.deepEqual(Array.from(reader.data.sequenceIds), [201, 202])
  assert.equal(reader.data.canGoNext, true)
  const detailRequest = runtime.requests.find(request => request.url === '/formulas/201')
  assert.equal(detailRequest.header.Authorization, `Bearer ${runtime.auth.getToken()}`)
  assert.equal(runtime.state.readMode(), 'recite')
  assert.deepEqual(Array.from(runtime.state.readSequence(201, runtime.api.now()).ids), [201, 202])
  reader.onShow()
  await reader.loadCard(202, { sequenceIndex: 1 })
  assert.equal(reader.data.currentCard.id, 202, 'the renewed reader can still load another card')
  assert.equal(reader.data.canGoPrev, true)
  reader.onUnload()
})

test('real proactive refresh preserves the library list, catalog, mode and ability to reload', async () => {
  const runtime = renewalRuntime()
  await runtime.login()
  saveRenewalPreference(runtime)
  const generation = runtime.storage.currentSessionGeneration()
  const token = runtime.auth.getToken()
  runtime.expireSoon()
  const library = runtime.page('library')
  library.onLoad()
  library.onShow()
  await settleNavigation()
  assert.equal(runtime.requests.filter(request => request.url === '/auth/refresh').length, 1, 'concurrent initial requests share renewal')
  assert.notEqual(runtime.auth.getToken(), token)
  assert.equal(runtime.storage.currentSessionGeneration(), generation)
  assert.equal(library.data.initialLoading, false, 'the successful post-refresh list must end loading')
  assert.deepEqual(Array.from(library.data.formulas, card => card.id), [201, 202])
  assert.equal(library.data.catalog.length, 1)
  assert.equal(library.librarySessionValid(), true)
  assert.equal(library.data.recitationMode, true)
  assert.equal(runtime.state.readMode(), 'recite')
  assert.deepEqual(Array.from(runtime.state.readSequence(201, runtime.api.now()).ids), [201, 202])
  library.onShow()
  library.reload()
  await settleNavigation()
  assert.equal(library.data.initialLoading, false)
  assert.equal(library.data.formulas.length, 2)
  library.onUnload()
})

test('real auth logout, account switching and same-account relogin invalidate old page responses', async t => {
  for (const pageName of ['reader', 'library']) {
    for (const boundary of ['logout', 'switch-account', 'same-account-relogin']) {
      await t.test(`${pageName}: ${boundary}`, async () => {
        const runtime = renewalRuntime()
        await runtime.login()
        saveRenewalPreference(runtime)
        const generation = runtime.storage.currentSessionGeneration()
        runtime.hold(pageName === 'reader' ? '/formulas/201' : '/formulas')
        const page = runtime.page(pageName)
        if (pageName === 'reader') page.onLoad({ id: '201', source: 'library', subject_code: 'math' })
        else page.onLoad()
        await settleNavigation()
        assert.equal(runtime.pendingCount, 1, 'the old session has a successful response waiting at wx.request')
        if (boundary !== 'switch-account') await runtime.auth.logout()
        if (boundary === 'switch-account') await runtime.login(8)
        if (boundary === 'same-account-relogin') await runtime.login(7)
        assert.equal(runtime.memory.has('reader_sequence'), false, 'clearing identity removes the old sequence')
        assert.equal(runtime.state.readMode(), 'browse', 'the old session preference is removed')
        assert.notEqual(runtime.storage.currentSessionGeneration(), generation)
        const isValid = pageName === 'reader' ? page.readerSessionValid() : page.librarySessionValid()
        assert.equal(isValid, false, 'the old runtime must remain invalid even after the same account returns')
        runtime.release()
        await settleNavigation()
        if (pageName === 'reader') assert.equal(page.data.currentCard, null, 'old response must not replace the current card')
        else assert.equal(page.data.formulas.length, 0, 'old response must not repopulate another session list')
        page.onUnload()
      })
    }
  }
})

test('formula preferences survive a new app runtime without persisting token or runtime generations', async () => {
  const first = renewalRuntime()
  await first.login()
  // Ensure the first runtime has a different revision than a fresh app.
  await first.auth.logout()
  await first.login()
  saveRenewalPreference(first)
  const sequence = first.memory.get('reader_sequence')
  assert.equal('sessionGeneration' in sequence, false)
  assert.equal('sessionRevision' in sequence, false)
  assert.equal(JSON.stringify(sequence).includes(first.auth.getToken()), false)
  const reopened = renewalRuntime(first.memory)
  assert.equal(reopened.state.readMode(), 'recite')
  assert.deepEqual(Array.from(reopened.state.readSequence(201, reopened.api.now()).ids), [201, 202])
})

test('reader initialization has one bridge payload and a bounded synchronous storage budget', () => {
  const runtime = navigationRuntime()
  runtime.wx.getWindowInfo = () => ({ windowWidth: 393, windowHeight: 844, statusBarHeight: 47 })
  let reads = 0, writes = 0
  const get = runtime.wx.getStorageSync
  runtime.wx.getStorageSync = key => { reads++; return get(key) }
  const reader = runtime.loadPage('reader')
  reader.setData = function(patch, callback) { writes++; applyDataPatch(this.data, patch); if (callback) callback() }
  reader.onLoad({ id: '201', ids: '201,202', mode: 'browse' })
  assert.equal(writes, 1, 'metadata, viewport and navigation are delivered before requesting content')
  assert.ok(reads <= 6, `initialization read storage ${reads} times`)
  assert.equal(reader.data.canGoNext, true)
  assert.equal(reader.data.sequencePosition, 1)
})

test('library first show does not restore the already loaded reading mode or resend view state', () => {
  const runtime = navigationRuntime()
  const library = runtime.loadPage('library')
  for (const name of ['measureNavigation', 'loadCatalog', 'loadTags', 'loadFavoriteIds', 'loadFormulas']) library[name] = () => {}
  library.onLoad()
  let reads = 0, writes = 0
  const get = runtime.wx.getStorageSync
  runtime.wx.getStorageSync = key => { reads++; return get(key) }
  library.setData = () => { writes++ }
  library.onShow()
  assert.ok(reads <= 3, `first show read storage ${reads} times`)
  assert.equal(writes, 0)
})

test('favorite refresh sends no unchanged list and uses field patches when membership changes', async () => {
  const runtime = navigationRuntime()
  const library = runtime.loadPage('library')
  library._favoriteBusyIds = new Set()
  library._librarySession = require('../subpackages/formulas/utils/formula-reader-state').sessionIdentity()
  library.data.formulas = [{ id: 201, isFavorited: false, is_favorited: false, title: '保留正文' }]
  const formulas = library.data.formulas
  const patches = []
  library.setData = patch => patches.push(patch)
  await library.loadFavoriteIds()
  assert.equal(patches.length, 0, 'unchanged favorites must not resend rich list content')
  runtime.api.request = async () => ({ items: [{ id: 201 }], total: 1 })
  await library.loadFavoriteIds()
  assert.equal(patches.length, 1)
  assert.equal(patches[0]['formulas[0].isFavorited'], true)
  assert.equal(patches[0]['formulas[0].is_favorited'], true)
  assert.equal('formulas' in patches[0], false)
  assert.equal(library.data.formulas, formulas)
})

test('reduced motion replaces the card without a hidden intermediate transition', () => {
  const runtime = navigationRuntime()
  runtime.wx.getSystemSetting = () => ({ reduceMotion: true })
  const reader = runtime.loadPage('reader')
  reader._readerAlive = true
  Object.assign(reader.data, { currentCard: { id: 201 }, loadingNext: true, sequenceIds: [201, 202] })
  const classes = []
  reader.setData = function(patch, callback) {
    if (patch.transitionClass !== undefined) classes.push(patch.transitionClass)
    applyDataPatch(this.data, patch)
    if (callback) callback()
  }
  reader.applyCardTransition({ id: 202 }, 'next', { sequenceIndex: 1 })
  assert.equal(reader.data.currentCard.id, 202)
  assert.equal(reader.data.loadingNext, false)
  assert.equal(reader.data.canGoPrev, true)
  assert.deepEqual(classes, [''])
})

test('favorite-only refresh removes unfavorited rows while preserving kept formula content', async () => {
  const runtime = navigationRuntime()
  const library = runtime.loadPage('library')
  const kept = { id: 201, title: '保留正文', previewNodes: [{ type: 'text', text: '公式' }] }
  Object.assign(library.data, { onlyFavorites: true, favoriteIds: [201, 202], formulas: [kept, { id: 202 }] })
  runtime.api.request = async () => ({ items: [{ id: 201 }], total: 1 })
  await library.loadFavoriteIds()
  assert.equal(library.data.formulas.length, 1)
  assert.equal(library.data.formulas[0].title, kept.title)
  assert.equal(library.data.formulas[0].previewNodes, kept.previewNodes)
  assert.equal(library.data.formulas[0].isFavorited, true)
})

test('a session change before the library first show restores the new owner reading mode', () => {
  const runtime = navigationRuntime()
  const library = runtime.loadPage('library')
  for (const name of ['measureNavigation', 'loadCatalog', 'loadTags', 'loadFavoriteIds', 'loadFormulas']) library[name] = () => {}
  library.onLoad({ mode: 'recite' })
  assert.equal(library.data.recitationMode, true)
  runtime.memory.delete('token')
  library.onShow()
  assert.equal(library.data.guestMode, true)
  assert.equal(library.data.recitationMode, false, 'a guest must not inherit the previous account mode')
  assert.equal(library.data.onlyFavorites, false)
})
