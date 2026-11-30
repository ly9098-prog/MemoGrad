const assert = require('node:assert/strict')
const { test } = require('node:test')
const {
  createComputedFieldsController,
  modeLabel,
} = require('../subpackages/study/practice/utils/computed-fields-controller')

function createHarness(overrides = {}) {
  const state = {
    data: { selectedMode: 'random', count: 5, totalQuestions: 10, answeredCount: 3 },
    patches: [],
  }
  const controller = createComputedFieldsController({
    getSelectedMode: () => state.data.selectedMode,
    getCount: () => state.data.count,
    getTotalQuestions: () => state.data.totalQuestions,
    getAnsweredCount: () => state.data.answeredCount,
    setData: patch => { state.patches.push(patch) },
    ...overrides,
  })
  return { controller, state }
}

test('modeLabel maps known modes', () => {
  assert.equal(modeLabel('random'), '随机挑战')
  assert.equal(modeLabel('sequential'), '顺序推进')
  assert.equal(modeLabel('smart'), '智能推荐')
})

test('modeLabel returns input for unknown mode', () => {
  assert.equal(modeLabel('custom'), 'custom')
  assert.equal(modeLabel(''), '')
  assert.equal(modeLabel(undefined), '')
})

test('update writes computed fields', () => {
  const { controller, state } = createHarness()
  controller.update()

  assert.equal(state.patches.length, 1)
  const patch = state.patches[0]
  assert.equal(patch.selectedModeLabel, '随机挑战')
  assert.equal(patch.countDisplay, '05')
  assert.equal(patch.estimatedMinutes, 10)
  assert.equal(patch.progressPercent, 30)
})

test('update handles large count without leading zero', () => {
  const { controller, state } = createHarness()
  state.data.count = 20
  controller.update()

  assert.equal(state.patches[0].countDisplay, '20')
  assert.equal(state.patches[0].estimatedMinutes, 40)
})

test('update handles zero total questions', () => {
  const { controller, state } = createHarness()
  state.data.totalQuestions = 0
  controller.update()

  assert.equal(state.patches[0].progressPercent, 0)
})

test('update merges extras', () => {
  const { controller, state } = createHarness()
  controller.update({ customField: 'value' })

  assert.equal(state.patches[0].customField, 'value')
  assert.equal(state.patches[0].selectedModeLabel, '随机挑战')
})

test('count changes keep the gauge pointer, selectable stops and ruler aligned', () => {
  const { controller, state } = createHarness()
  let previousX = -Infinity
  const view = {}
  for (const [index, count] of [5, 10, 20, 30].entries()) {
    state.data.count = count
    controller.update()
    const patch = state.patches.at(-1)
    Object.assign(view, patch)
    const svg = decodeURIComponent(view.setupGaugeImage.split(',')[1])
    assert.equal(patch.setupGaugeActive, true)
    const angle = (patch.setupGaugeAngle - 180) * Math.PI / 180
    const [x, y] = [150 + 100 * Math.cos(angle), 150 + 100 * Math.sin(angle)]
    assert.ok(Math.abs(Math.hypot(x - 150, y - 150) - 100) < 0.02, 'pointer stays on the arc')
    assert.ok(x > previousX, 'larger counts advance the pointer from left to right')
    previousX = x
    assert.equal(patch.setupRulerLeft, 12.5 + 25 * index)
    assert.equal(view.setupCountOptions[index].count, count)
    assert.equal(view.setupCountOptions[index].minutes, patch.estimatedMinutes)
    assert.equal(view.setupRulerTicks.length, 37)
    assert.equal((svg.match(/<line /g) || []).length, 49)
  }
})

test('answer progress updates do not resend setup diagrams over the native data bridge', () => {
  const { controller, state } = createHarness()
  controller.update()
  state.data.answeredCount = 4
  controller.update()
  const patch = state.patches.at(-1)
  assert.equal(patch.progressPercent, 40)
  for (const key of ['setupGaugeImage', 'setupGaugeArcImage', 'setupGaugeAngle', 'setupGaugeActive', 'setupCountOptions', 'setupRulerTicks', 'setupRulerLeft']) {
    assert.equal(Object.hasOwn(patch, key), false)
  }
})

test('sequential gauge hides the manual pointer and restores it after mode changes', () => {
  const { controller, state } = createHarness()
  state.data.count = 30
  controller.update()
  const manualAngle = state.patches.at(-1).setupGaugeAngle
  state.data.selectedMode = 'sequential'
  controller.update()
  assert.equal(state.patches.at(-1).setupGaugeActive, false, 'automatic mode hides the saved manual pointer')
  assert.equal(Object.hasOwn(state.patches.at(-1), 'setupGaugeImage'), false)
  assert.equal(state.data.count, 30)
  state.data.selectedMode = 'smart'
  controller.update()
  assert.equal(state.patches.at(-1).setupGaugeAngle, manualAngle)
  assert.equal(state.patches.at(-1).setupGaugeActive, true)
  assert.equal(state.patches.at(-1).setupRulerLeft, 87.5)
})

test('rapid forward and backward count changes only send the new rotation target', () => {
  const { controller, state } = createHarness()
  controller.update()
  for (const count of [30, 10, 20, 5, 30]) {
    state.data.count = count
    controller.update()
    const patch = state.patches.at(-1)
    assert.ok(patch.setupGaugeAngle > 0 && patch.setupGaugeAngle <= 180)
    assert.equal(Object.hasOwn(patch, 'setupGaugeImage'), false)
    assert.equal(Object.hasOwn(patch, 'setupGaugeArcImage'), false)
  }
})

test('the maximum count fills the entire semicircle without a trailing track', () => {
  const { controller, state } = createHarness()
  state.data.count = 30
  controller.update()
  assert.equal(state.patches.at(-1).setupGaugeAngle, 180)
})
