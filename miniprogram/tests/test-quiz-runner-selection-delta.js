const assert = require('node:assert/strict')
const { test } = require('node:test')
const { runner } = require('./quiz-runner-component-support')
const adapter = require('../subpackages/study/utils/question-runner-adapter')
const { createPracticeQuestionDisplayController } = require('../subpackages/study/practice/utils/question-display-controller')

function display() {
  const session = { traceId: 'test', questionRenderCache: Object.create(null) }
  return createPracticeQuestionDisplayController({
    getSession: () => session, isMathImageEnabled: () => false, isDev: () => false,
  })
}

test('repeated answers reuse immutable formula and image rendering without reparsing', t => {
  const options = t.mock.method(adapter, 'buildOptionListFromFlags')
  const blanks = t.mock.method(adapter, 'enrichBlankOptionGroups')
  const controller = display()
  const view = controller.getRenderView({ id: 1, question_type: 'single_choice',
    content: { text: '题干' }, options: { A: '$\frac{1}{2}$', B: { text: '图',
      segments: [{ type: 'image', url: '/static/example.png' }] } } })
  const calls = [options.mock.calls.length, blanks.mock.calls.length]
  const first = controller.buildAnswerState(view, 'A')
  const second = controller.buildAnswerState(view, 'B')
  assert.deepEqual([options.mock.calls.length, blanks.mock.calls.length], calls)
  assert.equal(first.optionList[0]._selected, true)
  assert.equal(first.optionList[1]._selected, false)
  assert.equal(second.optionList[0]._selected, false)
  assert.equal(second.optionList[1]._selected, true)
  assert.equal(first.optionList[1]._segments, second.optionList[1]._segments)
  assert.equal(view.optionList[0]._selected, false, 'cache never stores a user selection')
})

for (const pkg of ['study', 'exam']) {
  for (const blank of [false, true]) {
    test(`${pkg}: ${blank ? 'multi-blank' : 'ordinary'} selections never resend the stem or option text`, () => {
      const controller = display()
      const q = { id: 1, question_type: blank ? 'multi_blank_choice' : 'single_choice',
        content: { text: '长题干'.repeat(1000) }, options: { A: '长选项'.repeat(500), B: '乙' } }
      if (blank) q.content.blank_option_groups = [{ id: '1', options: q.options }]
      const view = controller.getRenderView(q)
      const r = runner(pkg, { adapter: () => adapter })
      r.observe(view.question, controller.buildAnswerState(view, ''))
      r.writes.length = 0
      r.observe(view.question, controller.buildAnswerState(view, blank ? '1:A' : 'A'))
      const path = blank ? '_blankOptionGroups[0].options[0]._selected' : '_optionList[0]._selected'
      assert.deepEqual(r.writes.map(write => write.snapshot), [{ [path]: true }])
      assert.equal(blank ? r.target.data._blankOptionGroups[0].options[0]._selected
        : r.target.data._optionList[0]._selected, true)
      // WeChat can apply a nested property update in place before its observer.
      const state = controller.buildAnswerState(view, blank ? '1:A' : 'A')
      r.observe(view.question, state)
      const list = blank ? state.blankOptionGroups[0].options : state.optionList
      list[0]._selected = false
      r.observe(view.question, state)
      assert.deepEqual(r.writes.at(-1).snapshot, { [path]: false })
      const rebuilt = controller.getRenderView(q, true)
      assert.notEqual(rebuilt.question._renderKey, view.question._renderKey)
      r.observe(rebuilt.question, controller.buildAnswerState(rebuilt, ''))
      assert.ok(r.writes.at(-1).patch._displayQuestion, 'image/safe-mode rebuild still replaces the full render')
      r.detach()
    })
  }
}
