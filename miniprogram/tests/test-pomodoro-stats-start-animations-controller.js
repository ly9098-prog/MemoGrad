const assert = require('node:assert/strict')
const { test } = require('node:test')
const {
  createStartAnimationsController,
} = require('../subpackages/productivity/pomodoro-stats/start-animations-controller')

function createHarness(overrides = {}) {
  const state = {
    alive: true,
    visible: true,
    requestId: 1,
    chartMode: 'pie',
    todaySessions: 7,
    rawTodayDur: 1200,
    animActive: false,
    finalDrawn: true,
    pieLabelToken: 0,
    displayDurationSec: null,
    now: 1000,
    data: [],
    timers: [],
    rafCallbacks: [],
    renders: [],
    revealed: 0,
    animTimer: null,
    rafId: null,
    pieCanvasNode: null,
  }
  const options = {
    isAlive: () => state.alive,
    isVisible: () => state.visible,
    getRequestId: () => state.requestId,
    getChartMode: () => state.chartMode,
    getTodaySessions: () => state.todaySessions,
    getRawTodayDurationSec: () => state.rawTodayDur,
    getAnimActive: () => state.animActive,
    getFinalDrawn: () => state.finalDrawn,
    getSubjectCount: () => 12,
    getPieCanvasNode: () => state.pieCanvasNode,
    setAnimActive: value => { state.animActive = value },
    setFinalDrawn: value => { state.finalDrawn = value },
    setDisplayDurationSec: value => { state.displayDurationSec = value },
    setAnimTimer: timer => { state.animTimer = timer },
    setRafId: id => { state.rafId = id },
    incrementPieLabelToken: () => { state.pieLabelToken += 1 },
    now: () => state.now,
    setTimeout: (callback, delay) => {
      const timer = { callback, delay }
      state.timers.push(timer)
      if (delay === 16) state.rafId = timer
      else state.animTimer = timer
      return timer
    },
    setData: patch => state.data.push(patch),
    getDurationDisplayPatch: (text, options) => ({ display: text, reveal: options.reveal }),
    formatMin: sec => `${Math.floor(sec / 60)}分钟`,
    renderPie: (progress, includeLabels) => state.renders.push({ progress, includeLabels }),
    revealPieLabelsIncrementally: () => { state.revealed += 1 },
    ...overrides,
  }
  return { controller: createStartAnimationsController(options), options, state }
}

function runRafOnce(state, advanceTime) {
  const raf = state.rafId
  state.rafId = null
  advanceTime()
  raf.callback()
}

function drainRaf(state, advanceTime) {
  while (state.rafId) {
    const raf = state.rafId
    state.rafId = null
    advanceTime()
    raf.callback()
  }
}

test('does not start outside the live, visible, current pie request', () => {
  const dead = createHarness()
  dead.state.alive = false
  dead.controller.start(1)

  const hidden = createHarness()
  hidden.state.visible = false
  hidden.controller.start(1)

  const stale = createHarness()
  stale.controller.start(0)

  const bar = createHarness()
  bar.state.chartMode = 'bar'
  bar.controller.start(1)

  for (const h of [dead, hidden, stale, bar]) {
    assert.deepEqual(h.state.data, [])
    assert.deepEqual(h.state.renders, [])
    assert.equal(h.state.pieLabelToken, 0)
  }
})

test('reveals final duration once without ticking through intermediate counts', () => {
  const h = createHarness()
  h.controller.start(1)

  assert.equal(h.state.animActive, true)
  assert.equal(h.state.finalDrawn, false)
  assert.equal(h.state.pieLabelToken, 1)
  assert.equal(h.state.data.length, 1)
  assert.ok(h.state.rafId)
  assert.deepEqual(h.state.data, [{ display: '20分钟', reveal: true }])
  assert.deepEqual(h.state.renders, [{ progress: 0, includeLabels: false }])
  assert.equal(h.state.animTimer, null)

  drainRaf(h.state, () => { h.state.now += 500 })
  assert.equal(h.state.finalDrawn, true)
  assert.equal(h.state.animActive, false)
  assert.equal(h.state.revealed, 1)
  assert.equal(h.state.renders.at(-1).progress, 1)
  assert.equal(h.state.renders.at(-1).includeLabels, false)
  assert.equal(h.state.rafId, null)
})

test('draws on consecutive display frames without a fixed throttle', () => {
  const h = createHarness()
  h.controller.start(1)
  h.state.now += 16
  runRafOnce(h.state, () => {})
  const renderCount = h.state.renders.length

  h.state.now += 17
  runRafOnce(h.state, () => {})
  assert.equal(h.state.renders.length, renderCount + 1)

  h.state.now += 20
  runRafOnce(h.state, () => {})
  assert.equal(h.state.renders.length, renderCount + 2)
})

test('uses canvas requestAnimationFrame when available', () => {
  const h = createHarness()
  h.state.pieCanvasNode = {
    requestAnimationFrame(callback) {
      const handle = { callback }
      h.state.rafId = handle
      return handle
    },
  }
  h.controller.start(1)

  assert.equal(h.state.timers.length, 0)
  assert.equal(h.state.timers.filter(timer => timer.delay === 16).length, 0)
  assert.ok(h.state.rafId)
})

test('later ticks stop after the request becomes stale or the page is hidden', () => {
  const stale = createHarness()
  stale.controller.start(1)
  const staleRaf = stale.state.rafId
  stale.state.requestId = 2
  staleRaf.callback()
  assert.equal(stale.state.renders.length, 1)

  const hidden = createHarness()
  hidden.controller.start(1)
  hidden.state.visible = false
  hidden.state.rafId.callback()
  assert.equal(hidden.state.renders.length, 1)
})
