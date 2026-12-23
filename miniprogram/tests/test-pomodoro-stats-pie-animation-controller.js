const assert = require('node:assert/strict')
const { test } = require('node:test')
const {
  createPieAnimationController,
  animatePieFrames,
} = require('../subpackages/productivity/pomodoro-stats/pie-animation-controller')

function createHarness(overrides = {}) {
  const state = {
    alive: true,
    visible: true,
    pieCtx: {},
    pieRect: { width: 300, height: 200 },
    pieCanvasNode: null,
    pieAnimationToken: 0,
    pieLabelToken: 0,
    pieDateRafId: null,
    now: 1000,
    renders: [],
    revealed: 0,
  }
  const options = {
    isAlive: () => state.alive,
    isVisible: () => state.visible,
    getPieCtx: () => state.pieCtx,
    getPieRect: () => state.pieRect,
    getSubjectCount: () => 12,
    getPieCanvasNode: () => state.pieCanvasNode,
    getChartMode: () => 'pie',
    getPieAnimationToken: () => state.pieAnimationToken,
    incrementPieAnimationToken: () => { state.pieAnimationToken += 1; return state.pieAnimationToken },
    incrementPieLabelToken: () => { state.pieLabelToken += 1 },
    setPieDateRafId: id => { state.pieDateRafId = id },
    now: () => state.now,
    setTimeout: (callback, delay) => {
      const handle = { callback, delay }
      state.pieDateRafId = handle
      return handle
    },
    renderPie: (progress, includeLabels) => state.renders.push({ progress, includeLabels }),
    revealPieLabelsIncrementally: () => { state.revealed += 1 },
    ...overrides,
  }
  return { controller: createPieAnimationController(options), options, state }
}

test('does nothing when the pie canvas is not ready', () => {
  const noCtx = createHarness()
  noCtx.state.pieCtx = null
  noCtx.controller.animate()
  const noRect = createHarness()
  noRect.state.pieRect = null
  noRect.controller.animate()
  const empty = createHarness({ getSubjectCount: () => 0 })
  empty.controller.animate()
  for (const h of [noCtx, noRect, empty]) {
    assert.equal(h.state.pieAnimationToken, 0)
    assert.equal(h.state.pieLabelToken, 0)
    assert.deepEqual(h.state.renders, [])
    assert.equal(h.state.revealed, 0)
  }
})

test('filter updates paint the complete extrusion and labels in one draw', () => {
  const h = createHarness({ getSubjectCount: () => 5 })
  h.controller.animate()
  assert.equal(h.state.pieAnimationToken, 1)
  assert.equal(h.state.pieLabelToken, 1)
  assert.deepEqual(h.state.renders, [{ progress: 1, includeLabels: true }])
  assert.equal(h.state.pieDateRafId, null)
  assert.equal(h.state.revealed, 0)
})

test('dense distributions keep full extrusion while revealing labels incrementally', () => {
  const h = createHarness()
  h.controller.animate()
  assert.deepEqual(h.state.renders, [{ progress: 1, includeLabels: false }])
  assert.equal(h.state.revealed, 1)
  assert.equal(h.state.pieDateRafId, null)
})

test('repeated filter changes never restart the rise or queue geometry frames', () => {
  const h = createHarness({
    getSubjectCount: () => 5,
    setTimeout() { throw new Error('Filter geometry must not schedule timers') },
    getPieCanvasNode: () => ({
      requestAnimationFrame() { throw new Error('Filter geometry must not schedule frames') },
    }),
  })
  for (let change = 0; change < 8; change++) h.controller.animate()
  assert.equal(h.state.renders.length, 8)
  assert.ok(h.state.renders.every(frame => frame.progress === 1 && frame.includeLabels))
  assert.equal(h.state.pieAnimationToken, 8)
  assert.equal(h.state.pieLabelToken, 8)
})

test('updates invalidate pending animation frames from an older pie', () => {
  const h = createHarness({ getSubjectCount: () => 5 })
  const token = h.state.pieAnimationToken
  animatePieFrames(h.options, () => token === h.state.pieAnimationToken,
    id => { h.state.pieDateRafId = id }, () => {})
  const pending = h.state.pieDateRafId
  assert.ok(pending)
  h.controller.animate()
  pending.callback()
  assert.deepEqual(h.state.renders, [
    { progress: 0, includeLabels: true },
    { progress: 1, includeLabels: true },
  ])
  assert.equal(h.state.pieDateRafId, null)
})

test('does not draw after hiding, unloading, or changing chart mode', () => {
  const dead = createHarness()
  dead.state.alive = false
  const hidden = createHarness()
  hidden.state.visible = false
  const bar = createHarness({ getChartMode: () => 'bar' })
  for (const h of [dead, hidden, bar]) {
    h.controller.animate()
    assert.deepEqual(h.state.renders, [])
    assert.equal(h.state.pieAnimationToken, 0)
    assert.equal(h.state.revealed, 0)
  }
})
