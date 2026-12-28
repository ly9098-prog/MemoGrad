const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { test } = require('node:test')
const { applyDataPatch } = require('./helpers/set-data-patch')
const { createRenderCache } = require('../subpackages/formulas/utils/formula-render-cache')
const root = path.resolve(__dirname, '../subpackages/formulas')
global.wx = { getWindowInfo: () => ({ windowWidth: 375 }), getDeviceInfo: () => ({ system: 'Node test' }), getStorageSync: () => '' }

function load(relative, overrides = {}) {
  const file = path.join(root, relative), localRequire = createRequire(file)
  let definition
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
    wx: global.wx, console: { warn() {}, error: console.error }, setTimeout, clearTimeout,
    getApp: () => ({ getRecallFlip: () => require('../utils/recall-flip') }),
    Page: value => { definition = value }, Component: value => { definition = value },
    require: name => overrides[name] || localRequire(name),
  })
  const instance = { ...definition, ...definition.methods, data: structuredClone(definition.data), patches: [],
    setData(patch, callback) { this.patches.push(patch); applyDataPatch(this.data, patch); if (callback) callback() },
    triggerEvent() {},
  }
  return { definition, instance }
}
const sample = { id: 1, title: '极限', formula_blocks: [{ label: '公式', latex: String.raw`\lim_{x\to0}\frac{\sin x}{x}=1` }], summary: '记忆 $x^2$' }
function changeCard(f, card) {
  const previous = f.instance.data.card
  f.instance.data.card = card
  f.definition.properties.card.observer.call(f.instance, card, previous)
}

test('render caches evict by recency and serialized weight, including replacements and oversized values', () => {
  const cache = createRenderCache(2, 60)
  cache.set('a', 'one'); cache.set('b', 'two'); cache.get('a'); cache.set('c', 'three')
  assert.equal(cache.get('b'), undefined)
  assert.equal(cache.get('a'), 'one')
  cache.set('a', 'x'.repeat(40))
  assert.ok(cache.weight <= 60)
  const oversized = 'x'.repeat(100)
  assert.equal(cache.set('large', oversized), oversized)
  assert.equal(cache.get('large'), undefined)
  assert.equal(cache.get('a'), 'x'.repeat(40))
  const circular = {}; circular.self = circular
  assert.equal(cache.set('cycle', circular), circular)
  assert.equal(cache.get('cycle'), undefined)
  cache.clear()
  assert.equal(cache.size, 0); assert.equal(cache.weight, 0)
})

test('cached list nodes follow source changes while favorite metadata remains live', () => {
  const { instance: page } = load('library/index.js')
  const first = page.decorateFormulaItems([sample])[0]
  page.data.favoriteIds = [1]
  const second = page.decorateFormulaItems([sample])[0]
  assert.equal(second.previewNodes, first.previewNodes)
  assert.equal(second.isFavorited, true)
  const updated = page.decorateFormulaItems([{ ...sample, formula_blocks: [{ latex: 'y^3' }] }])[0]
  assert.notDeepEqual(updated.previewNodes, first.previewNodes)
})

test('prepared cards reuse nodes but never share measured row state across mounts', () => {
  const f = load('components/formula-card/index.js')
  changeCard(f, sample)
  const firstNodes = f.instance.data.formulaBlocks[0].readingRows[0].lineItems[0].mathNodes
  f.instance.applyFormulaOverflowMeasurements([{ width: 300 }], [{ width: 120 }])
  assert.equal(f.instance.data.formulaBlocks[0].readingRows[0].canScrollX, false)
  changeCard(f, { id: 2, title: '另一张' })
  changeCard(f, sample)
  assert.equal(f.instance.data.formulaBlocks[0].readingRows[0].canScrollX, true)
  assert.equal(f.instance.data.formulaBlocks[0].readingRows[0].lineItems[0].mathNodes, firstNodes)
  const content = f.instance.data.content
  changeCard(f, { ...sample, summary: '内容已更新 $x^3$' })
  assert.notDeepEqual(f.instance.data.content, content)
})

test('a transient KaTeX failure does not poison the prepared-card cache', () => {
  const katex = require('../subpackages/formulas/utils/katex/katex.min')
  let fail = true, attempts = 0
  const f = load('components/formula-card/index.js', {
    '../../utils/katex/katex.min': { renderToString(...args) {
      attempts++
      if (fail) throw Error('temporary renderer failure')
      return katex.renderToString(...args)
    } },
  })
  changeCard(f, sample)
  const before = attempts
  fail = false
  changeCard(f, { id: 2, title: '切换' }); changeCard(f, sample)
  assert.ok(attempts > before)
  assert.ok(f.instance.data.formulaBlocks[0].readingRows[0].lineItems[0].mathNodes.some(node => node.name))
})

test('pagination sends only appended rows, deduplicates IDs and preserves old node identities', () => {
  const { instance: page } = load('library/index.js')
  page.data.formulas = Array.from({ length: 1000 }, (_, id) => ({ id, previewNodes: [{ type: 'text', text: 'x'.repeat(1000) }] }))
  const first = page.data.formulas[0]
  const batch = { responseData: { total: 2000 }, items: [{ id: 999 }, { id: 1000 }, { id: '1000' }, { id: 1001 }],
    rawItems: [1, 2, 3, 4], requestPage: 52, pageSize: 20 }
  const patch = page._buildFormulaResultPatch(batch, page.data, false, 1)
  assert.equal('formulas' in patch, false)
  assert.deepEqual(Object.keys(patch).filter(key => key.startsWith('formulas[')), ['formulas[1000]', 'formulas[1001]'])
  assert.ok(JSON.stringify(patch).length < 1000)
  page.setData(patch)
  assert.equal(page.data.formulas.length, 1002)
  assert.equal(page.data.formulas[0], first)
  assert.equal(page.data.formulas[1001]._entryDelay, 48)
  const reset = page._buildFormulaResultPatch(batch, page.data, true, 2)
  assert.equal(reset.formulas.length, 4, 'replacement retains the existing response-order contract')
})

test('cancelled list requests stop before expensive formula decoration', async () => {
  let resolve
  const { instance: page } = load('library/index.js', {
    '../../../utils/api': { request: () => new Promise(done => { resolve = done }) },
    '../utils/formula-reader-state': { sessionIdentity: () => ({}), sameSession: () => true },
  })
  page.decorateFormulaItems = () => assert.fail('stale content must not render')
  const work = page.loadFormulas(true)
  page._replaceRequestVersion++
  resolve({ items: [sample], total: 1 })
  await work
  assert.equal(page.data.formulas.length, 0)
})

test('formula width measurement sends flags without retransmitting math nodes or stale zoom layouts', () => {
  const f = load('components/formula-card/index.js')
  changeCard(f, sample)
  f.instance._readingLayouts = { 0: { stale: true } }
  f.instance.patches.length = 0
  f.instance.applyFormulaOverflowMeasurements([{ width: 300 }], [{ width: 100 }])
  assert.equal(f.instance.patches.length, 1)
  assert.ok(Object.keys(f.instance.patches[0]).every(key => /^formulaBlocks\[\d+\]\.(?:readingRows\[\d+\]\.(?:canScrollX|isScrollable)|hasWideRows)$/.test(key)))
  assert.equal(Object.keys(f.instance._readingLayouts).length, 0)
  f.instance.applyFormulaOverflowMeasurements([{ width: 300 }], [{ width: 100 }])
  assert.equal(f.instance.patches.length, 1, 'unchanged geometry must not submit another bridge write')
})

test('reader mastery writes only live flags and preserves the card payload', () => {
  const { instance: reader } = load('reader/index.js', {
    '../utils/formula-reader-state': { sameSession: () => true },
    '../utils/formula-mastery': { write: () => true },
  })
  reader._readerAlive = true
  Object.assign(reader.data, { currentCard: { ...sample, isMastered: false }, displayCards: [{ ...sample, isMastered: false }] })
  const card = reader.data.currentCard
  reader.toggleMastery()
  assert.equal(reader.data.currentCard, card)
  assert.equal(card.isMastered, true)
  assert.equal(reader.data.displayCards[0].isMastered, true)
  assert.ok(JSON.stringify(reader.patches[0]).length < 150)
  assert.equal('currentCard' in reader.patches[0], false)
})
