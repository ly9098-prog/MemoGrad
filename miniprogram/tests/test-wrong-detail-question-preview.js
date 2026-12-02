const assert = require('node:assert/strict')
const { test } = require('node:test')
const { fixture, plain } = require('./helpers/wrong-detail-navigation-fixture')
const loadFlow = require('../subpackages/study/wrong-detail/utils/wrong-detail-load-flow')

test('insight preview never submits paid teacher actions', async () => {
  const f = fixture()
  f.page.data.insightPreview = true
  f.api.post = () => { throw new Error('insight preview must not purchase teacher analysis') }
  f.page._teacherActionController = () => { throw new Error('must not enter controller') }
  await f.page.run408TeacherAction({ currentTarget: { dataset: { action: 'explain_correct' } } })
})

test('insight preview requests its exact evidence revision and rejects a changed identity or revision', async () => {
  const page = { _insightVersionId: 31, data: { questionPreview: true } }, calls = []
  const api = { async get(url, params) {
    calls.push([url, params]); return { id: 12, question_id: 10, question_version_id: 31, answer: 'A' }
  } }
  const question = await loadFlow.fetchDetail(page, 12, api)
  assert.equal(question.answer, 'A')
  assert.deepEqual(calls, [['/stats/ai-diagnosis/evidence/12', { question_version_id: 31 }]])
  for (const data of [{ id: 12, question_version_id: 32 }, { id: 99, question_version_id: 31 }, null]) {
    api.get = async () => data
    await assert.rejects(loadFlow.fetchDetail(page, 12, api), /Insight evidence changed/)
  }
})

function preview({ guest = false, items = [{ id: 20, status: 'correct', question_version_id: 200, wrong_answer: 'A' },
  { id: 24, status: 'correct', question_version_id: 204, wrong_answer: ['B', 'D'] }] } = {}) {
  const f = fixture(), reads = [], options = { id: '24', source: 'practice-result-correct' }
  f.context.wx.getStorageSync = key => { reads.push(key); return { items, ts: 1000, guest } }
  f.page.loadData = id => { f.loaded = id }
  f.page._initWrongDetailFromOptions(options)
  return { ...f, reads, options }
}

test('correct preview initializes selected position and rejects wrong, duplicate and malformed group entries', () => {
  const f = preview({ items: [{ id: 20, status: 'correct' }, { id: 21, status: 'wrong' },
    { id: 24, status: 'correct' }, { id: 20, status: 'correct' }, { id: -1, status: 'correct' }] })
  assert.deepEqual(plain(f.page.data.questionIds), [20, 24])
  assert.equal(f.page.data.currentIdx, 1)
  assert.equal(f.page.data.totalQuestions, 2)
  assert.equal(f.page.data.questionPreview, true)
  assert.deepEqual(f.reads, ['correct_detail_nav'])
})

test('missing, expired or unrelated preview context fails closed without requesting a wrong record', () => {
  for (const nav of [null, { items: [], ts: 1000 }, { items: [{ id: 24, status: 'correct' }], ts: 2000 }, { items: [{ id: 24, status: 'correct' }], ts: 'invalid' }, { items: [{ id: 20, status: 'correct' }], ts: 1000 },
    { items: [{ id: 24, status: 'correct' }], ts: -1800000 }]) {
    const f = fixture(); let loads = 0
    f.context.wx.getStorageSync = () => nav
    f.page.loadData = () => loads++
    f.page._initWrongDetailFromOptions({ id: '24', source: 'practice-result-correct' })
    assert.equal(loads, 0)
    assert.equal(f.page.data.loading, false)
    assert.match(f.page.data.errorText, /预览已过期/)
    assert.equal(f.calls.some(call => call[0] === 'get'), false)
  }
})

test('correct preview fetches complete question detail and navigates within the correct queue only', async () => {
  const f = preview()
  const question = id => ({ id, content: { text: '计算结果', segments: [{ type: 'code', text: 'x = 2' }] },
    options: { B: '2', D: '4' }, answer: ['B', 'D'], analysis: '完整解析' })
  f.api.get = async (url, params) => {
    f.calls.push(['get', url, params]); return question(Number(url.split('/')[2]))
  }
  const current = await f.page._fetchDetail(24)
  assert.deepEqual(current.content.segments, [{ type: 'code', text: 'x = 2' }])
  assert.deepEqual(Array.from(current.wrong_answer), ['B', 'D'])
  assert.equal(current.question_id, 24)
  assert.equal(current.question_version_id, 204)
  f.context.replaceNavigationRenderer(wq => ({ _renderModel: { id: wq.id } }))
  const ctx = await f.page._prepareNavigationData(0, f.page._navigationSeq)
  assert.equal(ctx.wqId, 20)
  assert.equal(ctx.nextData.currentIdx, 0)
  assert.deepEqual(f.calls.filter(call => call[0] === 'get').map(call => call[1]),
    ['/questions/24/detail', '/questions/20/detail'])
  assert.deepEqual(plain(f.calls.filter(call => call[0] === 'get').map(call => call[2])),
    [{ question_version_id: 204 }, { question_version_id: 200 }])
  assert.throws(() => f.page._fetchDetail(21), /outside preview group/)
  assert.equal(await f.page._prepareNavigationData(2, f.page._navigationSeq), null)
})

test('correct preview propagates access/version failures and rejects mismatched question identity', async () => {
  const f = preview()
  f.api.get = async () => ({ id: 25 })
  await assert.rejects(f.page._fetchDetail(24), /Mismatched question/)
  for (const status of [401, 403, 409]) {
    const error = Object.assign(new Error('restricted'), { status })
    f.api.get = async () => { throw error }
    await assert.rejects(f.page._fetchDetail(24), value => value === error)
  }
})

test('guest correct preview uses the local snapshot without authenticated or AI requests', async () => {
  const f = preview({ guest: true, items: [{ id: 24, status: 'correct', stem: '体验题', answer: 'A', wrong_answer: 'A' }] })
  f.api.get = () => { throw new Error('guest must not request authenticated data') }
  const question = await f.page._fetchDetail(24)
  assert.equal(question.stem, '体验题')
  assert.equal(question.wrong_answer, 'A')
  f.page.onShow()
  assert.equal(f.page.data.aiAvailabilityChecking, false)
  assert.equal(f.page.data.aiAvailabilityEnabled, false)
  assert.equal(f.calls.some(call => call[0] === 'get'), false)
})

test('correct preview cannot write wrong-book state or invoke wrong-specific error analysis', async () => {
  const f = preview()
  for (const method of ['openDiagnosisSheet', 'saveDiagnosis', '_refreshDiagnosisFromServer',
    'openMasterConfirm', 'openUnmasterConfirm', 'onMasterAction', 'confirmMastered', 'confirmUnmastered',
    'openMoreMenu', 'openRemoveConfirm', 'removeFromWrongBook', 'onTapAiAnalysis', 'loadAiAnalysis', 'regenerateAiAnalysis']) {
    f.calls.length = 0
    await f.page[method]()
    assert.deepEqual(f.calls, [], method)
  }
})

test('normal wrong detail retains its existing wrong-record endpoint', async () => {
  const f = fixture()
  await loadFlow.fetchDetail(f.page, 71, f.api)
  assert.deepEqual(f.calls, [['get', '/wrong-questions/71']])
})

test('a missing correct preview never overwrites the wrong-group navigation context', () => {
  const f = preview()
  f.page._pendingNavigationWqId = 20
  f.page._handleNavigateError({ statusCode: 404 }, f.page._navigationSeq)
  assert.deepEqual(plain(f.page.data.questionIds), [24])
  assert.equal(f.calls.some(call => call[0] === 'storage'), false)
  assert.match(f.calls.find(call => call[0] === 'toast')[1].title, /该题暂不可用/)
})
