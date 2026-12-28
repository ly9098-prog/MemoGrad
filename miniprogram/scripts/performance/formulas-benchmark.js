const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { performance } = require('node:perf_hooks')
const { applyDataPatch } = require('../../tests/helpers/set-data-patch')
const root = path.resolve(__dirname, '../../subpackages/formulas')

global.wx = { getWindowInfo: () => ({ windowWidth: 393, windowHeight: 844 }),
  getDeviceInfo: () => ({ system: 'Node benchmark' }), getStorageSync: () => '', showToast() {} }

function cards() {
  return Array.from({ length: 20 }, (_, i) => {
    const n = i + 2
    return { id: i + 1, title: `幂函数与指数函数求导 ${n}`, study_card_type: 'formula',
      formula_blocks: [
        { label: '幂函数', latex: `\\frac{d}{dx}x^{${n}}=${n}x^{${n - 1}}` },
        { label: '指数函数', latex: `\\frac{d}{dx}${n}^x=${n}^x\\ln ${n}` },
      ],
      summary: `牢记求导法则，$x^{${n}}$ 与 $${n}^x$ 分别使用不同的导数公式。`,
      conditions: ['先确认底数与指数中哪个是自变量。'],
      examples: [{ question: `求 $y=x^{${n}}$ 的导数。`, short_solution: '使用幂函数求导公式。', answer: `$y\'= ${n}x^{${n - 1}}$` }],
    }
  })
}

function load(relative, baselineDirectory) {
  const filename = path.join(root, relative), localRequire = createRequire(filename)
  const readFile = baselineDirectory ? path.join(baselineDirectory, relative) : filename
  let definition
  const started = performance.now()
  vm.runInNewContext(fs.readFileSync(readFile, 'utf8'), {
    wx: global.wx, console, setTimeout, clearTimeout,
    Page: value => { definition = value }, Component: value => { definition = value },
    getApp: () => ({ getRecallFlip: () => require('../../utils/recall-flip') }),
    require(name) {
      if (name.endsWith('/api')) return { request: async () => ({}) }
      if (name.endsWith('/auth')) return { isLoggedIn: () => true }
      if (name.endsWith('formula-reader-state')) return { sameSession: () => true, sessionIdentity: () => ({}) }
      if (name.endsWith('formula-mastery')) return { write: () => true }
      return localRequire(name)
    },
  })
  const moduleMs = performance.now() - started
  const instance = { ...definition, ...definition.methods, data: structuredClone(definition.data),
    _readerAlive: true, _favoriteBusyIds: new Set(),
    setData(patch, callback) { this.lastPatch = patch; applyDataPatch(this.data, patch); if (callback) callback() },
    triggerEvent() {},
  }
  return { definition, instance, moduleMs }
}

function time(operation, count) {
  const start = performance.now()
  for (let i = 0; i < count; i++) operation(i)
  return (performance.now() - start) / count
}
const bytes = value => Buffer.byteLength(JSON.stringify(value))

function benchmarkPagination(library, prepared, count) {
  const previous = Array.from({ length: count }, (_, i) => ({ ...prepared[i % prepared.length], id: i + 1 }))
  const items = prepared.map((row, i) => ({ ...row, id: count + i + 1 }))
  const batch = { responseData: { total: count + 100 }, items, rawItems: items,
    requestPage: count / 20 + 2, pageSize: 20 }
  const prepare = () => library._buildFormulaResultPatch(batch, { formulas: previous }, false, 1)
  return { prepareMs: time(prepare, 5), patchBytes: bytes(prepare()) }
}

async function run(baselineDirectory) {
  const rows = cards(), lib = load('library/index.js', baselineDirectory), page = lib.instance
  const metrics = { libraryModuleMs: lib.moduleMs }
  metrics.libraryFirstPrepareMs = time(() => page.decorateFormulaItems(rows), 1)
  const comp = load('components/formula-card/index.js', baselineDirectory), card = comp.instance
  const change = next => {
    const previous = card.data.card; card.data.card = next
    comp.definition.properties.card.observer.call(card, next, previous)
  }
  metrics.readerModuleMs = comp.moduleMs
  metrics.readerFirstPrepareMs = time(() => change(rows[0]), 1)
  metrics.libraryRepeatPrepareMs = time(() => page.decorateFormulaItems(rows), 8)
  const prepared = page.decorateFormulaItems(rows)
  metrics.pagination = Object.fromEntries([20, 200, 1000].map(count => [count, benchmarkPagination(page, prepared, count)]))
  change(rows[1]); change(rows[0])
  metrics.readerRepeatPrepareMs = time(i => change(rows[i % 2]), 40)
  const lines = card.data.formulaBlocks.reduce((sum, block) => sum + block.readingRows.reduce((n, row) => n + row.lineItems.length, 0), 0)
  card.applyFormulaOverflowMeasurements(Array.from({ length: lines }, () => ({ width: 300 })),
    Array.from({ length: lines }, () => ({ width: 120 })))
  metrics.readerWidthPatchBytes = bytes(card.lastPatch)
  const reader = load('reader/index.js', baselineDirectory).instance
  Object.assign(reader.data, { currentCard: { ...rows[0], isMastered: false }, displayCards: rows })
  reader.toggleMastery()
  metrics.readerMasteryPatchBytes = bytes(reader.lastPatch)
  Object.assign(page.data, { formulas: Array.from({ length: 200 }, (_, i) => ({ ...prepared[i % 20], id: i + 1 })), initialLoading: false })
  const begin = performance.now()
  await page.toggleFormulaFavorite({ currentTarget: { dataset: { id: 1 } } })
  metrics.libraryFavoriteHandlerMs = performance.now() - begin
  metrics.libraryFavoritePatchBytes = bytes(page.lastPatch)
  return metrics
}

module.exports = { run }
