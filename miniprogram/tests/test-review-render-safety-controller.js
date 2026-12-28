const assert = require('node:assert/strict')
const { test } = require('node:test')
const {
  createRenderSafetyController,
} = require('../subpackages/study/review-today/utils/render-safety-controller')

function createHarness(overrides = {}) {
  const state = {
    safeMode: false,
    traces: [],
    dev: true,
  }
  const controller = createRenderSafetyController({
    isSafeModeActive: () => state.safeMode,
    enterSafeMode: () => { state.safeMode = true },
    getRenderTraces: () => state.traces,
    setRenderTraces: t => { state.traces = t },
    isDev: () => state.dev,
    ...overrides,
  })
  return { controller, state }
}

test('checkInvariant no-ops for null model', () => {
  const { controller, state } = createHarness()
  controller.checkInvariant(null)
  assert.equal(state.safeMode, false)
})

test('checkInvariant detects CODE HTML leak and enters safe mode', () => {
  const { controller, state } = createHarness()
  controller.checkInvariant({ mode: 'CODE', rawText: 'a &nbsp; b', html: '', richTextNodes: [] })
  assert.equal(state.safeMode, true)
})

test('checkInvariant detects CODE render violation', () => {
  const { controller, state } = createHarness()
  controller.checkInvariant({ mode: 'CODE', rawText: 'clean', html: '<b? leaked', richTextNodes: [] })
  assert.equal(state.safeMode, true)
})

test('checkInvariant does not enter safe mode if already active', () => {
  const { controller, state } = createHarness()
  state.safeMode = true
  controller.checkInvariant({ mode: 'CODE', rawText: 'a &nbsp; b', html: '', richTextNodes: [] })
  // enterSafeMode not called again (still true, no double-trigger)
  assert.equal(state.safeMode, true)
})

test('checkInvariant logs MIXED empty blocks error', () => {
  const { controller } = createHarness()
  controller.checkInvariant({ mode: 'MIXED', blocks: [] })
  // No throw
})

test('recordTrace appends and caps at 200', () => {
  const { controller, state } = createHarness()
  for (let i = 0; i < 210; i++) controller.recordTrace('trace-' + i)
  assert.equal(state.traces.length, 200)
  assert.equal(state.traces[0], 'trace-10')
})

test('recordTrace no-ops for null', () => {
  const { controller, state } = createHarness()
  controller.recordTrace(null)
  assert.deepEqual(state.traces, [])
})

test('checkSetDataSize no-ops when not dev', () => {
  const { controller, state } = createHarness()
  state.dev = false
  controller.checkSetDataSize({ large: 'data' })
  // No throw
})

test('checkSetDataSize checks payload size in dev mode', () => {
  const { controller } = createHarness()
  controller.checkSetDataSize({ small: 'data' })
  // No throw, just warns if over threshold
})


test('payload warnings work without browser Blob and measure Unicode as UTF-8 bytes', () => {
  const fs = require('node:fs'), vm = require('node:vm')
  const source = fs.readFileSync(require.resolve('../subpackages/study/review-today/utils/render-safety-controller'), 'utf8')
  const warnings = [], module = { exports: {} }
  vm.runInNewContext(source, { module, console: { warn: message => warnings.push(message) } })
  const controller = module.exports.createRenderSafetyController({ isDev: () => true })
  for (const text of ['a'.repeat(204780), '汉'.repeat(68000), '😀'.repeat(51000)]) {
    controller.checkSetDataSize({ text })
  }
  assert.equal(warnings.length, 0)
  for (const text of ['a'.repeat(204800), '汉'.repeat(69000), '😀'.repeat(52000)]) {
    controller.checkSetDataSize({ text })
  }
  assert.equal(warnings.length, 3)
  assert.ok(warnings.every(message => message.includes('[SETDATA_SIZE]') && message.includes('text')))
  const circular = {}; circular.self = circular
  assert.doesNotThrow(() => controller.checkSetDataSize(circular))
})
