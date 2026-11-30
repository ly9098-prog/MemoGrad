const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { spawnSync } = require('node:child_process')
const { fixture } = require('./helpers/practice-page-fixture')
const { createStartPracticeController } = require('../subpackages/study/practice/utils/start-practice-controller')
const { createQuestionLoadController } = require('../subpackages/study/practice/utils/question-load-controller')
const { createQuestionLoadWiring } = require('../subpackages/study/practice/utils/question-load-wiring')
const { buildQuestionRequestParams, validateKnowledgeScope } = require('../subpackages/study/practice/utils/question-batch')
const { buildResetView, buildLoadedView, applyBatchCredentials, hasMissingBatchCredentials } = require('../subpackages/study/practice/utils/question-load-state')
const { buildSubmitSession } = require('../subpackages/study/practice/utils/submit-session-builder')
const root = path.resolve(__dirname, '..')
const tick = () => new Promise(resolve => setImmediate(resolve))
function diagnosis(id = 301) {
  return { subject_id: id, primary_recommendation: { knowledge_point_id: id * 10,
    route_params: { count: 12, include_descendants: 1 } } }
}
function harness() {
  const calls = [], pending = [], f = fixture()
  const page = f.page
  let raw = diagnosis(), fail = false, hold = false, batchFail = false, recovered = false, holdBatch = false
  const pendingBatches = []
  Object.assign(page, { _pageAlive: true, _visible: true, _questionsRequestSeq: 0 })
  Object.assign(page.data, { selectedSubjectId: 301, selectedSubjectHasChildren: false,
    selectedMode: 'sequential', count: 20 })
  const batch = { questions: [{ id: 1, subject_id: 301 }], mode: 'random',
    knowledge_scope: { root_knowledge_point_id: 3010, knowledge_point_count: 2, include_descendants: true, subject_id: 301 },
    batch_token: 'signed-batch', submission_request_id: 'submit' }
  const api = { now: () => 1000, async get(url, params) {
    calls.push({ url, params })
    if (url === '/study-hub/knowledge-diagnosis') {
      if (hold) return new Promise(resolve => pending.push(resolve))
      if (fail) throw Error('offline')
      return raw
    }
    if (batchFail) throw Error('question batch unavailable')
    if (holdBatch) return new Promise(resolve => pendingBatches.push(resolve))
    return batch
  } }
  page._buildQuestionRequestParams = () => buildQuestionRequestParams({
    subjectId: page.data.selectedSubjectId, selectedMode: page.data.selectedMode,
    selectedSubjectHasChildren: page.data.selectedSubjectHasChildren, count: page.data.count,
    launchKnowledgePointId: page._launchKnowledgePointId,
    launchIncludeDescendants: page._launchIncludeDescendants, launchAllowRepeat: page._launchAllowRepeat,
  })
  Object.assign(page, {
    _clearTimer() {}, _setPracticeUnloadGuard() {}, _getPracticeSubjectScopeIds: () => [301],
    _warmQuestionImages() {}, _buildQuestionViewModel: question => ({ question, answerState: {}, optionKeys: [] }),
    _startTimer() {}, _updateComputedFields() {}, _checkRenderInvariant() {}, _showSubmitConfirm() {},
  })
  const wiring = createQuestionLoadWiring(page, { api, wx: { showToast() {} }, validateKnowledgeScope,
    findQuestionBatchError: () => null, resolveBatchErrorRecovery: () => null,
    adapter: { applyAnsweredFlags: questions => questions }, debugLog() {}, saveDebugSnapshot() {},
    applyBatchCredentials, hasMissingBatchCredentials, buildResetView, buildLoadedView,
    practiceAnswerableTypes: ['single_choice'], monotonicNow: () => 1000 })
  wiring.logError = () => {}
  const loader = createQuestionLoadController(wiring)
  const starter = createStartPracticeController({
    isLoading: () => page.data.loading, isSubmitting: () => page.data.submitting,
    readPendingSubmission: () => recovered ? {} : null, offerPendingSubmissionRecovery: async () => {},
    getSelectedSubjectId: () => page.data.selectedSubjectId, openSubjectSheet() {},
    createTraceId: () => 'trace', setSubmittedResultPayload() {},
    resetSession: () => { page._practiceSession = {} }, setTraceId() {},
    setData: patch => page.setData(patch), setUnloadGuard() {}, flushPendingRecentSubject() {},
    loadQuestions: () => loader.load(),
  })
  page._startPracticeController = () => starter
  return { page, calls, pending, pendingBatches, batch, wiring, loader, f,
    raw(value) { raw = value }, fail(value) { fail = value }, hold(value) { hold = value },
    batchFail(value) { batchFail = value }, recovery(value) { recovered = value },
    holdBatch(value) { holdBatch = value } }
}

test('the original start button resolves the current chapter internally and keeps signed batch submission', async () => {
  const h = harness()
  assert.equal(h.calls.length, 0, 'no diagnosis card or eager request on setup')
  await h.page.startPractice()
  assert.deepEqual(h.calls.map(call => call.url), ['/study-hub/knowledge-diagnosis', '/practice/questions'])
  assert.deepEqual(h.calls[0].params, { subject_id: 301, days: 30 })
  const params = h.calls[1].params
  assert.equal(params.subject_id, 301)
  assert.equal(params.count, 12)
  assert.equal(h.page.data.count, 20, 'manual preference survives diagnosis count')
  assert.equal(params.mode, 'random')
  assert.equal(params.knowledge_point_id, 3010)
  assert.equal(params.include_descendants, true)
  assert.equal(params.exclude_answered, false)
  assert.equal(h.page._launchSource, 'knowledge_diagnosis')
  assert.equal(h.page.data.loading, false)
  assert.equal(h.page.data.started, true)
  assert.equal(h.page.data.currentQuestion.id, 1)
  assert.equal(h.page._practiceSession.batchToken, 'signed-batch')
  assert.equal(h.page._practiceSession.requestId, 'submit')
  const session = buildSubmitSession({ finishedAtMs: 1000, duration: 1, mode: h.page._practiceSession.batchMode, total: 20, answeredCount: 20 })
  assert.equal(session.mode, 'random')
})

test('invalid diagnosed counts never request a batch or change the saved manual preference', async () => {
  for (const count of [undefined, 0, -1, 1.5, 51]) {
    const h = harness(), raw = diagnosis()
    raw.primary_recommendation.route_params.count = count
    h.raw(raw)
    await h.page.startPractice()
    assert.equal(h.calls.length, 1)
    assert.equal(h.page.data.started, false)
    assert.equal(h.page.data.count, 20)
    assert.match(h.page.data.errorText, /题量无效/)
  }
})

test('diagnosis failures, empty and mismatched responses use the existing setup retry flow', async () => {
  for (const outcome of ['offline', 'empty', 'mismatch', 'invalid-kp']) {
    const h = harness()
    if (outcome === 'offline') h.fail(true)
    else if (outcome === 'empty') h.raw({ subject_id: 301, recommendations: [] })
    else if (outcome === 'mismatch') h.raw(diagnosis(302))
    else h.raw({ subject_id: 301, primary_recommendation: { knowledge_point_id: 0 } })
    await h.page.startPractice()
    assert.equal(h.calls.length, 1, 'failed diagnosis never falls back to unscoped random questions')
    assert.equal(h.page.data.started, false)
    assert.equal(h.page.data.loading, false)
    assert.ok(h.page.data.errorText)
    h.fail(false); h.raw(diagnosis())
    await h.page.startPractice()
    assert.equal(h.page.data.currentQuestion.id, 1)
    assert.equal(h.calls.length, 3)
  }
})

test('retries refresh chapter recommendations and preserve scope and credential checks', async () => {
  for (const outcome of ['batch-failure', 'scope-mismatch', 'credentials']) {
    const h = harness()
    if (outcome === 'batch-failure') h.batchFail(true)
    if (outcome === 'scope-mismatch') h.batch.knowledge_scope.root_knowledge_point_id = 999
    if (outcome === 'credentials') h.batch.batch_token = ''
    await h.page.startPractice()
    assert.equal(h.page.data.started, false)
    assert.ok(h.page.data.errorText)
    h.batchFail(false)
    h.batch.knowledge_scope.root_knowledge_point_id = 3010
    h.batch.batch_token = 'signed-batch'
    await h.page.startPractice()
    assert.equal(h.calls.filter(call => call.url === '/study-hub/knowledge-diagnosis').length, 2)
    assert.equal(h.page.data.started, true)
  }
})

test('aggregate, pending recovery, duplicate starts and stale diagnosis cannot launch the wrong chapter', async () => {
  const aggregate = harness()
  Object.assign(aggregate.page.data, { selectedSubjectId: 900, selectedSubjectHasChildren: true })
  await aggregate.page.startPractice()
  assert.equal(aggregate.calls.length, 0)
  assert.equal(aggregate.page.data.started, false)
  const recovery = harness()
  recovery.recovery(true); await recovery.page.startPractice()
  assert.equal(recovery.calls.length, 0)
  for (const invalidate of [h => { h.page.data.selectedSubjectId = 302 },
    h => { h.page.data.selectedMode = 'random' }, h => { h.page._pageAlive = false },
    h => { h.page.onHide(); h.page.onShow(); assert.equal(h.page._chapterDiagnosisEpoch, 1) }, h => { h.page.data.count = 5 }]) {
    const h = harness()
    h.hold(true)
    const pending = h.page.startPractice()
    await tick()
    await h.page.startPractice()
    assert.equal(h.calls.length, 1)
    invalidate(h)
    h.pending[0](diagnosis()); await pending
    assert.equal(h.calls.length, 1, 'stale diagnosis does not request questions')
    assert.equal(h.page._launchKnowledgePointId, undefined)
  }
})

test('random, smart and guest requests bypass diagnosis', async () => {
  for (const mode of ['random', 'smart', 'guest']) {
    const h = harness()
    h.page.data.selectedMode = mode === 'guest' ? 'random' : mode
    h.page.data.guestMode = mode === 'guest'
    await h.wiring.requestQuestions({ subject_id: 301, mode: h.page.data.selectedMode, count: 20 })
    assert.deepEqual(h.calls.map(call => call.url), [mode === 'guest' ? '/guest/practice/questions' : '/practice/questions'])
  }
})

test('each individual subject uses its own recommendation and late batches cannot enter after hiding', async () => {
  for (const subjectId of [301, 302, 303, 304]) {
    const h = harness(), raw = diagnosis(subjectId)
    h.page.data.selectedSubjectId = subjectId
    h.raw({ subject_id: subjectId, recommendations: [raw.primary_recommendation] })
    h.batch.knowledge_scope.root_knowledge_point_id = subjectId * 10
    await h.page.startPractice()
    assert.equal(h.calls[0].params.subject_id, subjectId)
    assert.equal(h.calls[1].params.knowledge_point_id, subjectId * 10)
    assert.equal(h.page.data.started, true)
  }
  const h = harness()
  h.holdBatch(true)
  const pending = h.page.startPractice()
  await tick()
  assert.equal(h.calls.length, 2)
  h.page.onHide(); h.page.onShow()
  h.pendingBatches[0](h.batch); await pending
  assert.equal(h.page.data.started, false)
  assert.equal(h.page.data.currentQuestion, null)
  assert.equal(h.page._practiceSession.batchToken, undefined)
})

test('native templates retain the original practice setup with one start and no diagnostic UI', t => {
  const compiler = '/mnt/d/Code/WeixinDev/微信web开发者工具/resources/app.asar.unpacked/node_modules/wcc-exec/wcc.exe'
  if (!fs.existsSync(compiler)) return t.skip('WeChat WXML compiler is unavailable')
  const practice = 'subpackages/study/practice/practice.wxml', dashboard = 'pages/dashboard/dashboard.wxml'
  const compiled = spawnSync(compiler, [practice, dashboard, 'utils/press-motion.wxs'], {
    cwd: root, encoding: 'utf8', timeout: 30000, maxBuffer: 6e6 })
  assert.equal(compiled.status, 0, compiled.stderr)
  const context = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(compiled.stdout, context)
  const flatten = node => node && typeof node === 'object' ? [node, ...(node.children || []).flatMap(flatten)] : []
  const render = (file, data) => {
    context.json = JSON.stringify(data)
    return flatten(context.$gwx(file)(vm.runInContext('JSON.parse(json)', context)))
  }
  for (const selectedMode of ['random', 'smart', 'sequential']) {
    const nodes = render(practice, { entryResolved: true, started: false, selectedMode, selectedSubjectId: 301 })
    assert.equal(nodes.filter(node => node.attr && node.attr.bindtap === 'startPractice').length, 1)
    assert.equal(nodes.some(node => node.tag === 'wx-chapter-diagnosis'), false)
    assert.equal(nodes.some(node => node.attr && node.attr.id === 'knowledge-diagnosis-section'), false)
  }
  const parentNodes = render(practice, { entryResolved: true, selectedMode: 'random', selectedSubjectId: 900,
    selectedSubjectHasChildren: true, settingsExpanded: true })
  const disabled = parentNodes.find(node => node.attr && node.attr['data-mode'] === 'sequential')
  assert.equal(disabled.attr.ariaDisabled, true)
  assert.equal(disabled.attr.bindtap, '')
  assert.equal(render(dashboard, { pageReady: true, hero: {} }).some(node => node.attr && node.attr.id === 'knowledge-diagnosis-section'), false)
  assert.equal('chapter-diagnosis' in JSON.parse(fs.readFileSync(path.join(root, 'subpackages/study/practice/practice.json'))).usingComponents, false)
})
