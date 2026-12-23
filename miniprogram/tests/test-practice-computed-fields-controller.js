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

test('each manual count aligns the ruler, duration and tick marks', () => {
  const { controller, state } = createHarness()
  const view = {}
  for (const [index, count] of [5, 10, 20, 30].entries()) {
    state.data.count = count
    controller.update()
    Object.assign(view, state.patches.at(-1))
    assert.equal(view.setupRulerLeft, 12.5 + 25 * index)
    assert.equal(view.setupCountOptions[index].count, count)
    assert.equal(view.setupCountOptions[index].minutes, view.estimatedMinutes)
    assert.equal(view.setupRulerTicks.length, 37)
    assert.equal(view.setupRulerTicks[index * 12].major, true)
  }
})

test('answer progress updates do not resend setup data over the native bridge', () => {
  const { controller, state } = createHarness()
  controller.update()
  state.data.answeredCount = 4
  controller.update()
  const patch = state.patches.at(-1)
  assert.equal(patch.progressPercent, 40)
  assert.deepEqual(Object.keys(patch).filter(key => key.startsWith('setup')), [])
})

test('sequential mode retains the manual stop for the next manual mode', () => {
  const { controller, state } = createHarness()
  state.data.count = 30
  const page = {}
  for (const mode of ['random', 'sequential', 'smart']) {
    state.data.selectedMode = mode
    controller.update()
    Object.assign(page, state.patches.at(-1))
    assert.equal(page.setupRulerLeft, 87.5)
    assert.equal(page.estimatedMinutes, 60)
  }
})

test('rapid changes send only the new ruler position among setup fields', () => {
  const { controller, state } = createHarness()
  controller.update()
  for (const count of [30, 10, 20, 5, 30]) {
    state.data.count = count
    controller.update()
    const patch = state.patches.at(-1)
    assert.deepEqual(Object.keys(patch).filter(key => key.startsWith('setup')), ['setupRulerLeft'])
    assert.equal(patch.setupRulerLeft, 12.5 + [5, 10, 20, 30].indexOf(count) * 25)
  }
})

test('an exact preset count between stops clears the manual pointer', () => {
  const { controller, state } = createHarness()
  controller.update()
  state.data.count = 8
  controller.update()
  assert.equal(state.patches.at(-1).setupRulerLeft, 0)
  assert.equal(state.patches.at(-1).estimatedMinutes, 16)
})
