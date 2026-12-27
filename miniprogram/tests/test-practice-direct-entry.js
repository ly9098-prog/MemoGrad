const assert = require('node:assert/strict')
const { test, afterEach } = require('node:test')
const { applyDataPatch } = require('./helpers/set-data-patch')
const memory = new Map()
const pages = []
let stack = []
let definition
let writes = 0
const navigations = []
global.wx = {
  getStorageSync: key => structuredClone(memory.get(key)),
  setStorageSync(key, value) { writes++; memory.set(key, structuredClone(value)) },
  removeStorageSync: key => memory.delete(key),
  getPerformance: () => ({ now: () => 10000 }),
  showToast() {}, pageScrollTo() {},
  navigateBack(options) {
    navigations.push({ delta: options.delta })
    stack.splice(-options.delta).forEach(page => page.onUnload && page.onUnload())
    options.success && options.success()
  },
  redirectTo(options) {
    navigations.push(options.url)
    const page = stack.pop()
    if (page && page.onUnload) page.onUnload()
  },
  reLaunch(options) { navigations.push(options.url) },
}
global.getCurrentPages = () => stack
global.Page = value => { definition = value }
const api = require('../utils/api')
const originalGet = api.get
require('../subpackages/study/practice/practice')
const cold = require('../subpackages/study/practice/utils/cold-resume-controller')
const store = require('../utils/launch-session-store')

afterEach(() => {
  pages.splice(0).forEach(page => page.onUnload())
  memory.clear()
  navigations.length = 0
  api.get = originalGet
})

function questions() {
  return [
    { id: 1, question_version_id: 11, subject_id: 7, question_type: 'single_choice',
      content: { text: '单选题' }, options: { A: '$\frac{1}{2}$', B: '乙' } },
    { id: 2, question_version_id: 12, subject_id: 7, question_type: 'multi_blank_multiple_choice',
      content: { text: '多空题', blank_option_groups: [
        { id: '1', options: { A: '甲', B: '乙' } },
        { id: '2', options: { A: '丙', B: '丁' } },
      ] } },
  ]
}

function page(options = {}) {
  memory.set('user', { id: 9 })
  memory.set('token', 'test')
  const subject = { ...definition, data: structuredClone(definition.data), patches: [] }
  subject.setData = (patch, callback) => {
    subject.patches.push(structuredClone(patch))
    applyDataPatch(subject.data, patch)
    if (callback) callback()
  }
  subject._startTimer = () => {}
  subject._clearTimer = () => {}
  subject._warmQuestionImages = () => {}
  subject._offerPendingSubmissionRecovery = async () => false
  subject._readPendingSubmission = () => null
  subject.onLoad({ subject_id: '7', subject_name: '科目', count: '2',
    mode: 'random', include_children: '1', direct: '1', autostart: '1', source: 'home', ...options })
  pages.push(subject)
  return subject
}

function serveQuestions(handler) {
  const requests = []
  api.get = async (path, params) => {
    requests.push({ path, params })
    if (path === '/practice/subjects') return [{ subject_id: 7, display_name: '科目' }]
    assert.equal(path, '/practice/questions')
    if (handler) return handler(params)
    return { questions: questions(), batch_token: 'batch', submission_request_id: 'request', mode: 'random' }
  }
  return requests
}

test('a launch without declared subject scope resolves the catalog without showing setup', async () => {
  const requests = []
  api.get = async (path, params) => {
    requests.push({ path, params })
    if (path === '/practice/subjects') return [{ subject_id: 7, product_code: 'exam408',
      display_name: '计算机综合', children: [{ subject_id: 8, product_code: 'data_structure',
        display_name: '数据结构', parent_id: 7 }] }]
    return { questions: questions(), batch_token: 'batch', submission_request_id: 'request' }
  }
  const subject = page({ include_children: undefined })
  assert.equal(subject.data.directEntry, true)
  assert.equal(subject.data.launchingPreset, true)
  await subject.onReady()
  assert.equal(requests[0].path, '/practice/subjects')
  assert.equal(requests[1].path, '/practice/questions')
  assert.equal(requests[1].params.include_children, true, 'parent subject scope is preserved')
  assert.equal(subject.data.started, true)
})

test('an unavailable direct subject never silently starts another subject on retry', async t => {
  t.mock.method(console, 'warn', () => {})
  let questionRequests = 0
  api.get = async path => {
    if (path !== '/practice/subjects') questionRequests++
    return []
  }
  const subject = page({ include_children: undefined })
  await subject.onReady()
  await subject.startPractice()
  assert.equal(questionRequests, 0)
  assert.equal(subject.data.selectedSubjectId, null)
  assert.equal(subject.data.directEntry, true)
  assert.match(subject.data.errorText, /推荐科目已不可用/)
})

test('home without a recommendation directly starts the validated default subject', async () => {
  api.get = async path => path === '/practice/subjects'
    ? [{ subject_id: 7, product_code: 'exam408', display_name: '计算机综合' }]
    : { questions: questions(), batch_token: 'batch', submission_request_id: 'default' }
  const subject = page({ subject_id: undefined, subject_name: undefined, include_children: undefined })
  await subject.onReady()
  assert.equal(subject.data.directEntry, true)
  assert.equal(subject.data.started, true)
  assert.equal(subject.data.selectedSubjectId, 7)
  assert.equal(subject.data.currentQuestion.id, 1)
})

for (const origin of [
  { route: 'pages/home/home' },
  { route: 'subpackages/knowledge/knowledge-subject/index', subjectId: 7 },
  { route: 'subpackages/knowledge/knowledge-detail/index', knowledgePointId: 8 },
]) {
  test(`direct practice confirms once and returns to the exact ${origin.route} instance`, async () => {
    const requests = serveQuestions()
    const subject = page({ return_to: '/pages/home/home' })
    stack = [{ ...origin }, origin, subject]
    assert.equal(subject.data.directEntry, true)
    assert.equal(subject.data.launchingPreset, true)
    await subject.onReady()
    assert.equal(requests[0].path, '/practice/questions', 'no catalog request precedes taking questions')
    assert.equal(subject.data.currentQuestion.id, 1)
    let confirm = false
    subject._showSubmitConfirmPaused = async () => confirm
    await subject.requestExitPractice()
    assert.equal(subject.data.started, true)
    confirm = true
    await subject.requestExitPractice()
    await new Promise(resolve => setTimeout(resolve, 35))
    assert.deepEqual(navigations, [{ delta: 1 }])
    assert.equal(stack.at(-1), origin, 'identical routes in the stack are not collapsed')
    assert.equal(store.readPractice(), null)
  })
}

test('direct loading can be exited and its late response cannot start another session', async () => {
  let finish
  serveQuestions(() => new Promise(resolve => { finish = resolve }))
  const subject = page()
  stack = [{ route: 'pages/home/home' }, subject]
  const ready = subject.onReady()
  while (!finish) await Promise.resolve()
  subject._showSubmitConfirmPaused = async () => true
  await subject.requestExitPractice()
  finish({ questions: questions(), batch_token: 'batch', submission_request_id: 'late' })
  await ready
  await new Promise(resolve => setTimeout(resolve, 35))
  assert.deepEqual(navigations, [{ delta: 1 }])
  assert.equal(subject.data.currentQuestion, null)
  assert.equal(store.readPractice(), null)
})

test('direct exit invalidates a late subject catalog response before navigation completes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let finishCatalog
  const requests = []
  api.get = async path => {
    requests.push(path)
    if (path === '/practice/subjects') {
      return new Promise(resolve => { finishCatalog = resolve })
    }
    return { questions: questions(), batch_token: 'batch', submission_request_id: 'late-catalog' }
  }
  const subject = page({ include_children: undefined })
  stack = [{ route: 'pages/home/home' }, subject]
  const ready = subject.onReady()
  while (!finishCatalog) await Promise.resolve()
  await subject.requestExitPractice()
  finishCatalog([{ subject_id: 7, product_code: 'exam408', display_name: '科目' }])
  await ready
  assert.equal(requests.filter(path => path === '/practice/questions').length, 0)
  assert.equal(subject.data.started, false)
  assert.equal(store.readPractice(), null)
  t.mock.timers.tick(20)
  assert.deepEqual(navigations, [{ delta: 1 }])
  assert.equal(subject.data.started, false)
  assert.equal(store.readPractice(), null)
})

test('failed direct loads retry with the original knowledge scope and stay in the runner', async t => {
  t.mock.method(console, 'error', () => {})
  let attempt = 0
  const requests = serveQuestions(() => {
    if (++attempt === 1) throw new Error('offline')
    return { questions: questions(), batch_token: 'batch', submission_request_id: 'retry' }
  })
  const subject = page({ knowledge_point_id: '8', allow_repeat: '1', source: 'knowledge_map' })
  await subject.onReady()
  assert.equal(subject.data.directEntry, true)
  assert.equal(subject.data.launchingPreset, false)
  assert.match(subject.data.errorText, /加载题目失败/)
  await subject.startPractice()
  assert.equal(subject.data.currentQuestion.id, 1)
  for (const request of requests.filter(item => item.path === '/practice/questions')) {
    assert.equal(request.params.knowledge_point_id, 8)
    assert.equal(request.params.exclude_answered, false)
  }
})

test('direct entry without a stack falls back to its validated origin', async () => {
  const subject = page({ return_to: '/subpackages/knowledge/knowledge-detail/index?knowledge_point_id=8' })
  stack = [subject]
  await subject.requestExitPractice()
  await new Promise(resolve => setTimeout(resolve, 35))
  assert.deepEqual(navigations, ['/subpackages/knowledge/knowledge-detail/index?knowledge_point_id=8'])
})

test('answer deltas keep full questions private, complete multi-blank answers, and flush on hide', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  serveQuestions()
  const subject = page()
  await subject.onReady()
  assert.deepEqual(subject.data.questions, [{ id: 1, _answered: false }, { id: 2, _answered: false }])
  assert.ok(subject._practiceSession.questions[1].content.blank_option_groups)
  writes = 0
  subject.patches.length = 0
  subject.selectOption({ detail: { option: 'A' } })
  subject.selectOption({ detail: { option: 'B' } })
  assert.deepEqual(subject.data.currentAnswerState.optionList.map(option => option._selected), [false, true])
  assert.equal(subject.data.answeredCount, 1)
  assert.equal(subject.data.progressPercent, 50)
  assert.ok(subject.patches.every(patch => !JSON.stringify(patch).includes('frac')))
  assert.equal(writes, 0, 'selection rendering has no synchronous storage write')
  t.mock.timers.tick(149)
  assert.equal(writes, 0)
  t.mock.timers.tick(1)
  assert.equal(writes, 2, 'one coalesced snapshot plus the active marker')
  subject._showQuestion(1)
  subject.selectBlankOption({ detail: { blankId: '1', option: 'A' } })
  assert.equal(subject.data.answeredCount, 1)
  subject.selectBlankOption({ detail: { blankId: '2', option: 'B' } })
  assert.equal(subject.data.answeredCount, 2)
  subject.selectBlankOption({ detail: { blankId: '1', option: 'A' } })
  assert.equal(subject.data.answeredCount, 1)
  subject.onHide()
  assert.equal(store.readPractice().currentIndex, 1)
  assert.equal(store.readPractice().questions[1].content.text, '多空题')
  assert.equal(store.readPractice().answerMap[2], '2:B')
  const flushedWrites = writes
  t.mock.timers.tick(200)
  assert.equal(writes, flushedWrites, 'onHide cancels the pending write')
  cold.clear(subject)
})
