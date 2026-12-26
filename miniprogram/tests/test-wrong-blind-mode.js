const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { buildPrompt, formatAnswer, choiceFeedback } = require('../subpackages/study/components/wrong-blind-card/view')
const appendAnswerPatch = require('../subpackages/study/components/quiz-runner/question-answer-patch')
const adapter = require('../subpackages/study/utils/question-runner-adapter')
const lifecycle = require('../subpackages/study/wrong-detail/utils/wrong-detail-lifecycle')
const navigation = require('../subpackages/study/wrong-book/utils/wrong-book-navigation-flow')
const { fixture, deferred } = require('./helpers/wrong-detail-navigation-fixture')

function component(relative, ports = {}) {
  const filename = path.resolve(__dirname, '../subpackages/study/components', relative, 'index.js')
  const nativeRequire = createRequire(filename)
  let definition, now = 1000
  const flipModule = { exports: {} }
  const clock = { now: () => now }
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../utils/recall-flip.js'), 'utf8'), {
    module: flipModule, Date: clock,
  })
  const context = vm.createContext({ getApp: () => ({ getRecallFlip: () => flipModule.exports }), Component(value) { definition = value },
    Date: clock, require(request) { return ports[request] || nativeRequire(request) } })
  vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename })
  const c = { ...definition.methods, data: structuredClone(definition.data), events: [],
    setData(patch, callback) { Object.assign(this.data, patch); if (callback) callback() },
    triggerEvent(name, detail) { this.events.push({ name, detail }) } }
  Object.entries(definition.properties || {}).forEach(([key, property]) => { c.data[key] = property.value })
  return { c, definition, flip: flipModule.exports, time(value) { now = value } }
}
function question(id = 1) {
  return { id, question_type: 'single_choice', answer: 'A', wrong_answer: 'B',
    analysis: '不能出现在题面', ai_analysis: 'AI 提示', recommend_reason: '答案提示',
    content: { text: '关于 Cache 的说法', answer: 'A', analysis: '泄露', image_url: ['/stem.png'] },
    _renderModel: { mode: 'CODE', rawText: 'int a = 1;\nreturn a;', html: '', richTextNodes: [] },
    _opts: { A: '命中', B: '缺失' }, _selectedFlags: { B: true }, user_answer: 'B',
    _optionList: [{ key: 'A', _text: '命中', _isCorrect: true, _isBoth: true, _selected: true },
      { key: 'B', _text: '缺失', _isUserAnswer: true, answer: 'A' }], _blankOptionGroups: [] }
}
function setQuestion(f, value, enabled = true) {
  Object.assign(f.c.data, { question: value, enabled })
  f.definition.observers['question, enabled'].call(f.c, value, enabled)
}

test('deliberate blind choices show green correct / red selected wrong without historical hints', () => {
  for (const key of ['A', 'B']) {
    const f = component('wrong-blind-card'), q = question(), before = structuredClone(q)
    setQuestion(f, q)
    const choose = value => f.c.chooseOption({ currentTarget: { dataset: { key: value, group: '' } } })
    assert.equal(f.c.data.prompt._optionList[0].feedback, undefined)
    choose(key)
    assert.equal(f.c.data.prompt._optionList[0].feedback, 'correct')
    assert.equal(f.c.data.prompt._optionList[1].feedback, key === 'B' ? 'wrong' : '')
    assert.equal(f.c.data.isFlipped, false, 'feedback remains on the question face')
    assert.equal(f.c.events.at(-1).detail.revealed, true)
    const prompt = f.c.data.prompt
    choose(key === 'A' ? 'B' : 'A')
    assert.equal(f.c.data.prompt, prompt, 'an answered group is locked')
    assert.deepEqual(q, before)
    setQuestion(f, question(2))
    assert.equal(f.c.data.prompt._optionList[0].feedback, undefined)
    assert.equal(Object.hasOwn(f.c.data, 'feedbackText'), false)
  }
})

test('blind feedback supports multiple choices, true/false and independent blank groups', () => {
  const q = question()
  q.question_type = 'multiple_choice'; q.answer = ['A', 'C']
  q._optionList.push({ key: 'C', _text: '第三项' })
  const feedback = choiceFeedback(q, buildPrompt(q), 'B', '')
  assert.deepEqual(feedback.prompt._optionList.map(o => o.feedback), ['correct', 'wrong', 'correct'])
  q.question_type = 'true_false'; q.answer = false
  q._optionList = [{ key: 'A' }, { key: 'B' }]
  assert.deepEqual(choiceFeedback(q, buildPrompt(q), 'A', '').prompt._optionList.map(o => o.feedback), ['wrong', 'correct'])
  q.question_type = 'multi_blank_choice'; q.answer = { 1: 'B', 2: 'A' }
  q._optionList = []; q._blankOptionGroups = [1, 2].map(id => ({ id, options: [{ key: 'A' }, { key: 'B' }] }))
  const f = component('wrong-blind-card'); setQuestion(f, q)
  for (const id of [1, 2]) f.c.chooseOption({ currentTarget: { dataset: { key: 'A', group: id } } })
  assert.deepEqual(f.c.data.prompt._blankOptionGroups.map(g => g.options.map(o => o.feedback)), [['wrong', 'correct'], ['correct', '']])
  assert.equal(choiceFeedback({ answer: null }, buildPrompt(question()), 'Z', ''), null)
  const unknown = { ...question(), answer: null, _optionList: [{ key: 'A' }, { key: 'B' }] }
  assert.equal(choiceFeedback(unknown, buildPrompt(unknown), 'A', ''), null)
})

test('blind prompt strips answer, history, recommendation and option correctness through the real runner', () => {
  const original = question(), prompt = buildPrompt(original), render = {}
  appendAnswerPatch(render, prompt, null, '1', adapter)
  assert.equal(prompt.answer, undefined)
  assert.equal(prompt.wrong_answer, undefined)
  assert.equal(prompt.analysis, undefined)
  assert.equal(prompt.ai_analysis, undefined)
  assert.equal(prompt.recommend_reason, undefined)
  assert.equal(prompt.content.answer, undefined)
  assert.equal(prompt.content.analysis, undefined)
  assert.equal(prompt._selectedFlags, undefined)
  for (const option of render._optionList) {
    for (const key of ['_isCorrect', '_isBoth', '_isUserAnswer', '_selected', 'answer']) assert.equal(option[key], undefined)
  }
  assert.equal(prompt._renderModel, original._renderModel, 'code/math/table render model is preserved')
  assert.deepEqual(prompt.content.image_url, ['/stem.png'])
  assert.equal(original._optionList[0]._isCorrect, true, 'review data is not mutated')
})

test('blank feedback preserves whole option keys and reuses slot normalization', () => {
  const q = question()
  q.question_type = 'multi_blank_multiple_choice'
  q._optionList = []
  q._blankOptionGroups = [{ id: '①', options: ['I', 'II', 'VII', 'Ⅲ'].map(key => ({ key, _text: key })) }]
  for (const answer of [{ '①': 'VII,Ⅲ' }, { '①': ['VII', 'Ⅲ'] }, '①:VII,Ⅲ']) {
    q.answer = answer
    const prompt = buildPrompt(q)
    const feedback = choiceFeedback(q, prompt, 'I', '①')
    assert.deepEqual(feedback.prompt._blankOptionGroups[0].options.map(o => o.feedback), ['wrong', '', 'correct', 'correct'])
    assert.equal(prompt._blankOptionGroups[0].options[0].feedback, undefined)
  }
})

test('multi-blank, image and math options remain visible without answer hints', () => {
  const q = question()
  q.question_type = 'multi_blank_multiple_choice'
  const option = { key: 'A', _text: '', _segments: [{ type: 'image', url: '/option.png' }],
    _html: '<i>x</i>', _needsRich: true, _isCorrect: true, _isUserAnswer: true, _selected: true }
  q._optionList = []
  q._blankOptionGroups = [{ id: '1', answer: 'A', options: [option] }, { id: '2', options: [{ ...option, _text: '数学 $x$' }] }]
  const prompt = buildPrompt(q), render = {}
  appendAnswerPatch(render, prompt, null, '1', adapter)
  assert.equal(render._hasBlankOptionGroups, true)
  assert.equal(render._blankOptionGroups.length, 2)
  assert.equal(render._blankOptionGroups[0].answer, undefined)
  assert.match(render._blankOptionGroups[0].options[0]._segments[0].url, /\/option\.png$/)
  for (const group of render._blankOptionGroups) for (const opt of group.options) {
    assert.equal(!!opt._selected || !!opt._isCorrect || !!opt._isBoth || !!opt._isUserAnswer, false)
  }
})

test('answers support multiple choices, blank mappings, zero and missing values', () => {
  assert.equal(formatAnswer(['A', 'C']), 'A、C')
  assert.equal(formatAnswer({ 1: 'B', 2: ['A', 'D'] }), '1：B；2：A、D')
  assert.equal(formatAnswer(0), '0')
  assert.equal(formatAnswer(null), '暂未收录')
})

test('blind prompt shows the requested topic without including diagnosis or the correct answer', () => {
  const q = question()
  q.knowledge_points = ['补码尾数的规格化判别']
  q.errorDiagnosis = { primaryLabel: '知识点不会' }
  const prompt = buildPrompt(q)
  assert.equal(prompt.topic, '补码尾数的规格化判别')
  assert.equal(prompt.errorDiagnosis, undefined)
  assert.equal(prompt.answer, undefined)
})

test('formula flip core is reused, deliberate reveal is fenced, rapid double tap is ignored', () => {
  const f = component('wrong-blind-card'); setQuestion(f, question())
  f.c.toggleCardFlip()
  assert.equal(f.c.data.isFlipped, true)
  assert.equal(f.c.data.flipAngle, 180)
  assert.equal(f.c.events.at(-1).detail.revealed, true)
  f.c.toggleCardFlip()
  assert.equal(f.c.data.flipAngle, 180)
  f.time(1600); f.c.toggleCardFlip()
  assert.equal(f.c.data.flipAngle, 360)
  assert.equal(f.c.data.isFlipped, false)
  assert.equal(f.c.events.at(-1).detail.revealed, false)
  f.time(2200); f.c.data.switching = true; f.c.toggleCardFlip()
  assert.equal(f.c.data.flipAngle, 360)
  f.c.data.switching = false; f.c.data.enabled = false; f.c.toggleCardFlip()
  assert.equal(f.c.data.flipAngle, 360)
})

test('shared scroll, pinch and cancellation guards cannot reveal an answer', () => {
  for (const action of ['scroll', 'pinch', 'cancel']) {
    const f = component('wrong-blind-card'); setQuestion(f, question())
    assert.equal(f.definition.methods.onCardTouchStart, f.flip.onCardTouchStart)
    f.c.onCardTouchStart({ touches: [{ clientX: 10, clientY: 10 }] })
    if (action === 'scroll') f.c.onCardTouchEnd({ changedTouches: [{ clientX: 10, clientY: 80 }] })
    if (action === 'pinch') f.c.onCardTouchMove({ touches: [{}, {}] })
    if (action === 'cancel') f.c.onCardTouchCancel()
    f.c.toggleCardFlip()
    assert.equal(f.c.data.isFlipped, false)
  }
})

test('a long drag returning to its origin cannot reveal on release, and a later tap still works', () => {
  const f = component('wrong-blind-card'); setQuestion(f, question())
  f.c.onCardTouchStart({ touches: [{ clientX: 10, clientY: 10 }] })
  f.c.onCardTouchMove({ touches: [{ clientX: 10, clientY: 90 }] })
  f.time(2000)
  f.c.onCardTouchEnd({ touches: [], changedTouches: [{ clientX: 10, clientY: 10 }] })
  f.c.toggleCardFlip()
  assert.equal(f.c.data.isFlipped, false)
  f.time(2501)
  f.c.onCardTouchStart({ touches: [{ clientX: 10, clientY: 10 }] })
  f.c.onCardTouchEnd({ touches: [], changedTouches: [{ clientX: 10, clientY: 10 }] })
  f.c.toggleCardFlip()
  assert.equal(f.c.data.isFlipped, true)
})

test('a held pinch stays suppressed until every finger is released', () => {
  const f = component('wrong-blind-card'); setQuestion(f, question())
  const first = { clientX: 10, clientY: 10 }, second = { clientX: 20, clientY: 10 }
  f.c.onCardTouchStart({ touches: [first, second] })
  f.time(2000)
  f.c.onCardTouchEnd({ touches: [first], changedTouches: [second] })
  f.time(3000)
  f.c.onCardTouchEnd({ touches: [], changedTouches: [first] })
  f.c.toggleCardFlip()
  assert.equal(f.c.data.isFlipped, false)
  f.time(3501)
  f.c.toggleCardFlip()
  assert.equal(f.c.data.isFlipped, true)
})

test('next question, cached revisit and mode changes reset face, scroll and gesture state', () => {
  const f = component('wrong-blind-card')
  for (const id of [1, 2, 1]) {
    setQuestion(f, question(id))
    assert.equal(f.c.data.isFlipped, false)
    assert.equal(f.c.data.flipAngle, 0)
    assert.equal(f.c.data.scrollTop, 0)
    assert.equal(f.c.data.resetting, true, 'reset has no reverse animation')
    f.c.toggleCardFlip()
    assert.equal(f.c.data.isFlipped, true)
    f.c._flipGesture = { x: 1 }; f.c._flipTapSuppressedUntil = Infinity
  }
  setQuestion(f, question(1), false)
  assert.equal(f.c.data.isFlipped, false)
  assert.equal(f.c._flipGesture, null)
  assert.equal(f.c._flipTapSuppressedUntil, 0)
})

test('list mode persists per owner, restores on show and resets across account switches', () => {
  const values = new Map(); let owner = 'u1'
  const f = component('wrong-review-mode', { '../../../../utils/storage': {
    get: key => values.get(key), set: (key, value) => values.set(key, value), ownerFingerprint: () => owner,
  } })
  f.definition.lifetimes.attached.call(f.c)
  assert.equal(f.c.getMode(), 'read')
  f.c.changeMode({ currentTarget: { dataset: { mode: 'blind' } } })
  assert.equal(f.c.getMode(), 'blind')
  assert.deepEqual(JSON.parse(JSON.stringify(f.c.events.at(-1))), { name: 'change', detail: { mode: 'blind' } })
  f.c.data.mode = 'read'; f.definition.pageLifetimes.show.call(f.c)
  assert.equal(f.c.getMode(), 'blind')
  owner = 'u2'; assert.equal(f.c.getMode(), 'read')
  assert.deepEqual(JSON.parse(JSON.stringify(f.c.events.at(-1))), { name: 'change', detail: { mode: 'read' } })
  assert.equal(values.size, 1)
  f.c.changeMode({ currentTarget: { dataset: { mode: 'unexpected' } } })
  assert.equal(f.c.getMode(), 'read')
})

test('wrong-book detail route carries chosen mode and the full category queue', async () => {
  for (const mode of ['read', 'blind']) {
    const calls = [], ids = [7, 8]
    const page = { _alive: true, data: { activeView: 'task' }, _syncDateFilter() {}, _filterParams: () => ({}),
      setData(patch) { Object.assign(this.data, patch) },
      selectComponent: name => name === '#wrongBookMode' ? { getMode: () => mode } : { getNavigationGroup: () => 'recent_added' } }
    await navigation._navigateToDetail(page, 8, { requestClient: { get: async () => ({ ids }) }, getPlatform: () => ({
      setStorageSync: (_, value) => calls.push(value), navigateTo: value => { calls.push(value); value.success() },
    }) })
    assert.deepEqual(calls[0].ids, [7, 8])
    assert.match(calls[1].url, new RegExp('idx=1&source=wrong-book&mode=' + mode + '$'))
  }
})

test('detail mode is explicit; reveal rejects old question events and navigation races', () => {
  for (const mode of [undefined, 'read', 'blind', 'unknown']) {
    const page = { data: {}, _resolveQuestionIds: () => [12], setData(patch) { Object.assign(this.data, patch) }, loadData() {}, _showBottomActions() {} }
    lifecycle._initWrongDetailFromOptions(page, { id: '12', mode })
    assert.equal(page.data.blindTestMode, mode === 'blind')
    assert.equal(page.data.blindRevealed, false)
    Object.assign(page, { _alive: true, _switching: false })
    page.data.wq = { id: 12 }
    lifecycle.onBlindReveal(page, { detail: { id: 99, revealed: true } })
    assert.equal(page.data.blindRevealed, false)
    lifecycle.onBlindReveal(page, { detail: { id: 12, revealed: true } })
    assert.equal(page.data.blindRevealed, mode === 'blind')
    page._switching = true
    lifecycle.onBlindReveal(page, { detail: { id: 12, revealed: false } })
    assert.equal(page.data.blindRevealed, mode === 'blind')
  }
})

test('committed navigation resets reveal, failed navigation preserves the current card', async () => {
  const f = fixture(), page = f.page
  page.data.blindTestMode = true; page.data.blindRevealed = true
  const raw = { _optionList: [], _blankOptionGroups: [], _renderModel: {}, subjectLabelText: '组成' }
  const next = page._buildNavigateDataPatch({ id: 2 }, raw, 1)
  assert.equal(next.blindRevealed, false)
  page._prepareNavigationData = async () => { throw new Error('offline') }
  page._cancelContentSwitchTransition = () => {}; page._armSwitchWatchdog = () => {}; page._clearSwitchWatchdog = () => {}
  await page._navigateTo(1, 0)
  assert.equal(page.data.blindRevealed, true)
  assert.equal(page._switching, false)
  const pending = deferred(); page._prepareNavigationData = () => pending.promise
  let committed = false; page._commitNavigation = () => { committed = true }
  const request = page._navigateTo(1, 0)
  pending.resolve(null); await request
  assert.equal(committed, false)
})


test('blind mode and formulas use the same real flip-card component, without a quiz runner dependency', () => {
  const root = path.resolve(__dirname, '..')
  const config = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
  const blind = config('subpackages/study/components/wrong-blind-card/index.json')
  const formula = config('subpackages/formulas/components/formula-card/index.json')
  assert.equal(blind.usingComponents['quiz-runner'], undefined)
  assert.equal(blind.usingComponents['recall-flip-card'], formula.usingComponents['recall-flip-card'])
  assert.equal(blind.usingComponents['recall-flip-card'], '/components/recall-flip-card/index')
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'subpackages/study/components/wrong-blind-card/index.wxml'), 'utf8'), /quiz-runner/)
})

test('flashcard prompt keeps code lines, mixed blocks, question images and type labels', () => {
  const q = question(), prompt = buildPrompt(q)
  assert.deepEqual(prompt.codeLines, [{ no: 1, text: 'int a = 1;' }, { no: 2, text: 'return a;' }])
  assert.match(prompt.images[0], /stem\.png$/)
  assert.equal(prompt.typeLabel, '单选题')
  q.question_type = 'true_false'
  q._renderModel = { mode: 'MIXED', blocks: [{ type: 'CODE', rawText: 'a = b;' }, { type: 'LATEX', html: '<i>x</i>' }] }
  const mixed = buildPrompt(q)
  assert.equal(mixed.typeLabel, '判断题')
  assert.equal(mixed.blocks[0].codeLines[0].text, 'a = b;')
  assert.equal(mixed.blocks[1].html, '<i>x</i>')
})

// Optional native WCC output, exercising real conditional branches without WeChat credentials.
if (process.argv[2]) {
  test('native flashcard renders rich text, code, mixed content, math and tables without quiz-runner', () => {
    const native = vm.createContext({ window: { __webview_engine_version__: 0.02 }, console })
    vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), native)
    const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...(tree.children || []).flatMap(nodes)]
    const byClass = (tree, name) => nodes(tree).filter(node => String(node.attr && node.attr.class || '').split(/\s+/).includes(name))
    function render(file, data) {
      native.fixtureJSON = JSON.stringify(data)
      return native.$gwx(file)(vm.runInContext('JSON.parse(fixtureJSON)', native))
    }
    const models = [
      { mode: 'RICH_TEXT', richTextNodes: [{ type: 'text', text: '题干' }] },
      { mode: 'CODE', rawText: 'int a = 1;\nreturn a;' },
      { mode: 'LATEX', html: '<p>$x^2$</p>' },
      { mode: 'SEGMENTS', segments: [{ type: 'table', rows: [['列1', '列2'], ['值1', '值2']] }] },
      { mode: 'MIXED', blocks: [{ type: 'CODE', rawText: 'a = b;' }, { type: 'LATEX', html: '<i>x</i>' }] },
    ]
    for (const model of models) {
      const f = component('wrong-blind-card'), q = { ...question(), _renderModel: model }
      setQuestion(f, q)
      const tree = render('subpackages/study/components/wrong-blind-card/index.wxml', f.c.data)
      assert.equal(nodes(tree).some(node => node.tag === 'wx-quiz-runner'), false)
      assert.equal(byClass(tree, 'blind-option').length, 2)
      assert.equal(byClass(tree, 'blind-answer').length, 0)
      assert.equal(byClass(tree, 'blind-card-header').length, 0, 'subject and sequence belong in navigation')
      assert.equal(byClass(tree, 'blind-main-card').length, 1, 'main flip shell owns its stacking context')
      if (model.mode === 'CODE') assert.equal(byClass(tree, 'runner-code-line').length, 2)
      if (model.mode === 'MIXED') assert.equal(byClass(tree, 'runner-code-line').length, 1)
      if (model.mode === 'SEGMENTS') assert.equal(nodes(tree).some(node => node.tag === 'wx-math-question'), true)
      f.c.data.isFlipped = true
      const back = render('subpackages/study/components/wrong-blind-card/index.wxml', f.c.data)
      assert.equal(byClass(back, 'blind-answer').length, 1)
      assert.equal(nodes(back).some(node => node.tag === 'wx-slot'), true, 'review content mounts only after reveal')
    }
    const f = component('wrong-blind-card'), q = question()
    f.c.data.totalCount = 4
    q.question_type = 'multi_blank_choice'; q.answer = { 1: 'A', 2: 'B' }
    q._optionList = []; q._blankOptionGroups = [1, 2].map(id => ({ id, options: [{ key: 'A', _text: '甲' }, { key: 'B', _text: '乙' }] }))
    setQuestion(f, q)
    const before = byClass(render('subpackages/study/components/wrong-blind-card/index.wxml', f.c.data), 'blind-option')
    assert.equal(byClass(render('subpackages/study/components/wrong-blind-card/index.wxml', f.c.data), 'blind-peek').length, 2)
    assert.deepEqual(before.map(n => n.attr['data-group']), [1, 1, 2, 2], 'nested templates keep the outer blank id')
    f.c.chooseOption({ currentTarget: { dataset: { key: before[0].attr['data-key'], group: before[0].attr['data-group'] } } })
    const chosen = render('subpackages/study/components/wrong-blind-card/index.wxml', f.c.data)
    assert.equal(byClass(chosen, 'is-correct').length, 1)
    assert.equal(byClass(chosen, 'is-wrong').length, 0)
    assert.equal(byClass(chosen, 'blind-option')[0].attr.ariaDisabled, true)
    const textContent = node => typeof node === 'string' ? node : (node && node.children || []).map(textContent).join('')
    const visibleText = textContent(chosen)
    assert.match(visibleText, /甲/)
    assert.doesNotMatch(visibleText, /正确答案|本次选择错误|已标出正确答案|不会[，,]?/)
    assert.equal(byClass(chosen, 'blind-skip').length, 0)
    assert.equal(byClass(byClass(chosen, 'recall-front')[0], 'blind-flip').length, 1, 'one explicit flip action remains on the front')
    assert.match(byClass(chosen, 'blind-option')[0].attr.ariaLabel, /正确答案/, 'result remains available to screen readers')
    f.c.data.contentTransitionClass = 'content-slide-out-left'
    const outgoing = render('subpackages/study/components/wrong-blind-card/index.wxml', f.c.data)
    assert.equal(byClass(outgoing, 'content-slide-out-left')[0], byClass(outgoing, 'blind-stage')[0], 'only the card deck receives the transition')
    const shell = render('components/recall-flip-card/index.wxml', { enabled: true, angle: 540 })
    assert.equal(byClass(shell, 'recall-stage')[0].attr.style, 'transform:rotateY(540deg);')
  })
}
