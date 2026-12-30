const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { buildExam408TeacherPageCapabilities } = require('../subpackages/exam/utils/exam-result-teacher-page-adapter')

const pageSource = fs.readFileSync(
  path.resolve(__dirname, '../subpackages/exam/result/index.js'),
  'utf8'
)

function method(name) {
  const start = pageSource.indexOf(`  _${name}() {`)
  assert.ok(start >= 0, `missing _${name}`)
  const end = pageSource.indexOf('\n  },', start)
  return pageSource.slice(start, end)
}

test('loadResult delegates to the exam result load controller', () => {
  const start = pageSource.indexOf('  async loadResult(options = {}) {')
  assert.ok(start >= 0, 'missing loadResult')
  const end = pageSource.indexOf('\n  },', start)
  const source = pageSource.slice(start, end)
  assert.ok(source.includes('return this._examResultLoadController().load(options)'))
  assert.ok(source.split('\n').length <= 5)
})

test('exam result load wiring exposes the exact controller port set', () => {
  const source = method('examResultLoadController')
  const expectedPorts = [
    'getInflight',
    'setInflight',
    'nextSequence',
    'getSequence',
    'isPageAlive',
    'setData',
    'fetchResult',
    'getErrorMessage',
    'percentNumber',
    'clamp',
    'compactScore',
    'compactDuration',
    'buildKnowledgeMetrics',
    'buildKnowledgeDetails',
    'buildScoreRing',
    'buildRadar',
    'buildTopItems',
    'collectWrongIds',
    'firstWrongIdByQuestion',
    'setWrongIds',
    'getWrongIdsLength',
    'resetDiagnosisIndex',
    'setDiagnosisId',
    'setFirstQuestionId',
  ]
  for (const port of expectedPorts) {
    // Ports may be wired as `port:` (arrow/long form) or `port,` (shorthand).
    assert.ok(
      source.includes(`${port}:`) || source.includes(`${port},`),
      `missing port wiring: ${port}`
    )
  }
  // Match both `port:` and `port,` shorthand forms at 8-space indent.
  const portMatches = source.match(/^\s{8}([A-Za-z]\w*)(?:[:,])/gm) || []
  const actualPorts = portMatches.map(match => match.trim().replace(/[:,]/, ''))
  assert.deepEqual([...actualPorts].sort(), [...expectedPorts].sort())
})

test('exam result load ports are wired to exact page helpers', () => {
  const source = method('examResultLoadController')
  assert.ok(source.includes("api.get(`/exams/attempts/${this.data.attemptId}/result`)"))
  assert.ok(source.includes('api.getErrorMessage(error)'))
  assert.ok(source.includes('buildKnowledgeDetails,'))
  assert.ok(source.includes('this._wrongIds = ids'))
  assert.ok(source.includes('this._wrongIds.length'))
  assert.ok(source.includes('this._diagnosisIdByWrongId = Object.create(null)'))
  assert.ok(source.includes('this._diagnosisIdByWrongId[wrongId] = diagnosisId'))
  assert.ok(source.includes('this._firstQuestionId = id'))
})

test('exam result load cached field name is stable', () => {
  const source = method('examResultLoadController')
  assert.ok(source.includes('if (!this._examResultLoad)'))
  assert.ok(source.includes('this._examResultLoad = createExamResultLoadController'))
  assert.ok(source.includes('return this._examResultLoad'))
})

test('run408Teacher delegates to the exam 408 teacher controller', () => {
  const start = pageSource.indexOf('  async run408Teacher(action, questionId = this._firstQuestionId) {')
  assert.ok(start >= 0, 'missing run408Teacher')
  const end = pageSource.indexOf('\n  },', start)
  const source = pageSource.slice(start, end)
  assert.ok(source.includes('return this._exam408TeacherController().run(action, questionId)'))
  assert.ok(source.split('\n').length <= 4)
})

test('exam 408 teacher wiring exposes the exact controller port set', () => {
  const ports = buildExam408TeacherPageCapabilities({}, { aiTeacher408: {} })
  const expectedPorts = [
    'getAttemptId',
    'getTeacherLoading',
    'isPageAlive',
    'setData',
    'getCacheEntry',
    'setCacheEntry',
    'getInflight',
    'setInflight',
    'deleteInflight',
    'nextRequestSequence',
    'getRequestSequence',
    'postTeacher',
    'normalizeResult',
    'errorMessage',
  ]
  for (const port of expectedPorts) {
    assert.equal(typeof ports[port], 'function', `missing port wiring: ${port}`)
  }
  assert.deepEqual(Object.keys(ports).sort(), [...expectedPorts].sort())
})

test('exam 408 teacher ports read and update live page state', () => {
  const page = { data: { attemptId: 42, teacherLoading: false }, _pageAlive: true, _teacherRequestSeq: 0 }
  const api = {}
  const normalized = {}, presented = {}, raw = {}, error = new Error('teacher error')
  const ports = buildExam408TeacherPageCapabilities(page, { api, aiTeacher408: {
    normalizeResult(value) { assert.equal(value, raw); return normalized },
    presentTeacherResult(value) { assert.equal(value, normalized); return presented },
    errorMessage(value, client) { assert.equal(value, error); assert.equal(client, api); return value.message },
  } })
  assert.equal(ports.getAttemptId(), 42)
  assert.equal(ports.getTeacherLoading(), false)
  assert.equal(ports.isPageAlive(), true)
  page.data = { attemptId: 43, teacherLoading: true }
  page._pageAlive = false
  page._teacherCache = Object.create(null)
  page._teacherInflight = Object.create(null)
  page.setData = patch => Object.assign(page.data, patch)
  assert.equal(ports.getAttemptId(), 43)
  assert.equal(ports.getTeacherLoading(), true)
  assert.equal(ports.isPageAlive(), false)
  ports.setData({ teacherLoading: false })
  assert.equal(page.data.teacherLoading, false)
  ports.setCacheEntry('lesson', presented)
  assert.equal(page._teacherCache.lesson, presented)
  assert.equal(ports.getCacheEntry('lesson'), presented)
  const inflight = Promise.resolve(raw)
  ports.setInflight('lesson', inflight)
  assert.equal(page._teacherInflight.lesson, inflight)
  assert.equal(ports.getInflight('lesson'), inflight)
  ports.deleteInflight('lesson')
  assert.equal(page._teacherInflight.lesson, undefined)
  assert.equal(ports.nextRequestSequence(), 1)
  page._teacherRequestSeq = 4
  assert.equal(ports.getRequestSequence(), 4)
  assert.equal(ports.normalizeResult(raw), presented)
  assert.equal(ports.errorMessage(error), 'teacher error')
})

test('exam 408 teacher request guard uses the live attempt, sequence and page lifecycle', async () => {
  const page = { data: { attemptId: 42 }, _pageAlive: true, _teacherRequestSeq: 1 }
  const api = {}, payload = { exam_attempt_id: 42 }, response = {}
  let requestGuard
  const ports = buildExam408TeacherPageCapabilities(page, { api, aiTeacher408: {},
    requestAiTeacher(client, request, options) {
      assert.equal(client, api)
      assert.equal(request, payload)
      requestGuard = options.isCurrent
      return response
    },
  })
  assert.equal(await ports.postTeacher(payload), response)
  assert.equal(requestGuard(), true)
  page._teacherRequestSeq += 1
  assert.equal(requestGuard(), false)
  page._teacherRequestSeq = 1
  page.data.attemptId = 43
  assert.equal(requestGuard(), false)
  page.data.attemptId = '42'
  assert.equal(requestGuard(), true)
  page._pageAlive = false
  assert.equal(requestGuard(), false)
})

test('exam 408 teacher cached field name is stable', () => {
  const source = method('exam408TeacherController')
  assert.ok(source.includes('if (!this._exam408Teacher)'))
  assert.ok(source.includes('this._exam408Teacher = createExam408TeacherController'))
  assert.ok(source.includes('buildExam408TeacherPageCapabilities(this, { api, aiTeacher408, requestAiTeacher })'))
  assert.ok(source.includes('return this._exam408Teacher'))
})

function loadPage(resultOverrides = {}) {
  let page
  let teacherLoads = 0
  const requests = []
  const localRequire = createRequire(path.resolve(__dirname, '../subpackages/exam/result/index.js'))
  const api = {
    get: async url => {
      requests.push(url)
      return {
        accuracy: 0.5, choice_score: 2, total_choice_score: 4,
        correct_count: 1, wrong_count: 1, unanswered_count: 0, duration_sec: 60,
        questions: [{ question_id: 101, status: 'correct' }],
        ...resultOverrides,
      }
    },
    getErrorMessage: error => error.message,
  }
  vm.runInNewContext(pageSource, {
    getApp: () => ({
      getAiTeacher: () => ({
        ...localRequire('../../../utils/ai-teacher-408'),
        ...localRequire('../../../utils/teacher-presentation'),
      }),
      requestAiTeacher: () => {
        teacherLoads += 1
        throw new Error('AI 服务暂不可用')
      },
    }),
    Page: definition => { page = definition },
    require: specifier => {
      if (specifier === '../../../utils/api') return api
      assert.ok(!specifier.includes('../../study/'), 'exam must load without the study package')
      return localRequire(specifier)
    },
    wx: { nextTick: callback => callback(), getWindowInfo: () => ({ statusBarHeight: 20 }) },
    setTimeout,
  })
  page.data = { ...page.data }
  page.setData = patch => Object.assign(page.data, patch)
  return { page, requests, getTeacherLoads: () => teacherLoads }
}

test('cold result page loads the score without loading AI request code', async () => {
  const h = loadPage()
  h.page.onLoad({ attempt_id: '42' })
  await h.page._loadPromise
  assert.deepEqual(h.requests, ['/exams/attempts/42/result'])
  assert.equal(h.page.data.loading, false)
  assert.equal(h.page.data.result.correctCount, 1)
  assert.equal(h.getTeacherLoads(), 0)
})

test('knowledge details expand, collapse, review and reset after a reload', async () => {
  const questions = Array.from({ length: 5 }, (_, index) => [
    { question_id: 100 + index * 2, knowledge_points: [`知识点${index + 1}`], status: 'correct' },
    { question_id: 101 + index * 2, knowledge_points: [`知识点${index + 1}`], status: 'wrong', wrong_question_id: 200 + index },
  ]).flat()
  questions.push({ question_id: 120, knowledge_points: ['长尾知识点'], status: 'correct' })
  const h = loadPage({ questions, correct_count: 6, wrong_count: 5 })
  h.page.onLoad({ attempt_id: '42' })
  await h.page._loadPromise
  assert.equal(h.page.data.result.questionCount, 11)
  assert.equal(h.page.data.knowledgeDetails.length, 6)
  assert.equal(h.page.data.knowledgeDetailsExpanded, false)
  assert.equal(h.page.data.topItems[0].name, '长尾知识点')
  assert.ok(!h.page.data.radarItems.some(item => item.name === '长尾知识点'))
  h.page.toggleKnowledgeDetails()
  assert.equal(h.page.data.knowledgeDetailsExpanded, true)
  let openedWrongId
  h.page.openWrongDetailById = id => { openedWrongId = id }
  h.page.openRadarItem({ currentTarget: { dataset: { wqid: h.page.data.knowledgeDetails[0].wrongQuestionId } } })
  assert.equal(openedWrongId, 200)
  h.page.toggleKnowledgeDetails()
  assert.equal(h.page.data.knowledgeDetailsExpanded, false)
  h.page.toggleKnowledgeDetails()
  await h.page.loadResult()
  assert.equal(h.page.data.knowledgeDetailsExpanded, false)
})

test('unanswered and empty knowledge data do not create ranking entries', async () => {
  for (const questions of [[], [{ question_id: 1, knowledge_points: ['栈'], status: 'unanswered' }]]) {
    const h = loadPage({ questions, correct_count: 0, wrong_count: 0, unanswered_count: questions.length })
    h.page.onLoad({ attempt_id: '42' })
    await h.page._loadPromise
    assert.equal(h.page.data.loading, false)
    assert.equal(h.page.data.topItems.length, 0)
    assert.equal(h.page.data.knowledgeDetails.length, questions.length)
    assert.equal(h.page.data.result.questionCount, questions.length)
  }
})

test('result page shows subject details and review access without knowledge labels', async () => {
  const h = loadPage({
    question_count: 2,
    accuracy: 0.5,
    correct_count: 1,
    wrong_count: 1,
    unanswered_count: 0,
    questions: [
      { question_id: 1, subject_name: '数据结构', status: 'wrong', wrong_question_id: 71, knowledge_points: [] },
      { question_id: 2, subject_name: '操作系统', status: 'correct', knowledge_points: [] },
    ],
    subject_breakdown: [
      { subject_name: '数据结构', question_count: 1, answered_count: 1, correct_count: 0, accuracy: 0 },
      { subject_name: '操作系统', question_count: 1, answered_count: 1, correct_count: 1, accuracy: 1 },
    ],
  })
  h.page.onLoad({ attempt_id: '42' })
  await h.page._loadPromise
  assert.deepEqual(h.page.data.knowledgeDetails.map(item => item.name), ['数据结构', '操作系统'])
  assert.deepEqual(h.page.data.knowledgeDetails.map(item => item.source), ['subject', 'subject'])
  assert.equal(h.page.data.knowledgeDetails[0].wrongQuestionId, 71)
  assert.equal(h.page.data.knowledgeDetails[0].tagLabel, '待提升')
  assert.deepEqual(h.page.data.topItems.map(item => item.name), ['操作系统', '数据结构'])
  assert.equal(h.page.data.topItems[0].progressPct, 100)
  assert.equal(h.page.data.weakCount, 1)
  assert.equal(h.page.data.radarItems[4].source, 'fallback')
})

test('answer grid keeps paper positions and opens the corresponding wrong detail or teacher picker', async () => {
  const h = loadPage({
    paper_title: '408 选择题',
    questions: [
      { question_id: 0, status: 'unanswered' },
      { question_id: 103, position: 3, status: 'wrong', wrong_question_id: 207, error_diagnosis: { id: 501 } },
      { question_id: 104, position: 4, status: 'unanswered' },
    ],
  })
  h.page.onLoad({ attempt_id: '42' })
  await h.page._loadPromise
  assert.equal(h.page.data.result.paperTitle, '408 选择题')
  assert.equal(h.page.data.reviewQuestions[0].title, '第 3 题 · 答错')
  assert.equal(h.page._firstQuestionId, 103)
  let openedWrongId
  h.page.openWrongDetailById = id => { openedWrongId = id }
  h.page.openQuestion({ currentTarget: { dataset: { index: 0 } } })
  assert.equal(openedWrongId, 207)
  assert.equal(h.page._diagnosisIdByWrongId[openedWrongId], 501)
  assert.equal(h.page.data.teacherSheetVisible, false)
  h.page.openQuestion({ currentTarget: { dataset: { index: 1 } } })
  assert.equal(h.page.data.teacherSheetVisible, true)
  assert.equal(h.page.data.reviewQuestionIndex, 1)
  assert.equal(h.page._firstQuestionId, 104)
  h.page.close408Teacher()
  assert.equal(h.page.data.lastViewedPosition, 4)
  assert.equal(h.getTeacherLoads(), 0)
})

test('AI module load failure stays in the sheet and action selection uses the current question', async () => {
  const h = loadPage()
  h.page.onLoad({ attempt_id: '42' })
  await h.page._loadPromise
  const result = h.page.data.result
  h.page.select408TeacherAction({ currentTarget: { dataset: { action: 'core_concept' } } })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(h.getTeacherLoads(), 1)
  assert.equal(h.page.data.teacherLoading, false)
  assert.equal(h.page.data.teacherSheetVisible, true)
  assert.equal(h.page.data.teacherErrorText, 'AI 服务暂不可用')
  assert.equal(h.page.data.result, result)
  assert.equal(Object.keys(h.page._teacherInflight).length, 0)
  h.page.close408Teacher()
  assert.equal(h.page.data.teacherSheetVisible, false)
  assert.equal(h.page.data.result, result)
})

test('teacher opens an action picker before requesting and switches question context safely', async () => {
  const h = loadPage()
  h.page.onLoad({ attempt_id: '42' })
  await h.page._loadPromise
  h.page.open408Teacher()
  assert.equal(h.page.data.teacherSheetVisible, true)
  assert.equal(h.getTeacherLoads(), 0)
  h.page.data.reviewQuestions.push({ questionId: 102, title: '第 2 题' })
  h.page.selectTeacherQuestion({ detail: { value: '1' } })
  assert.equal(h.page._firstQuestionId, 102)
  assert.equal(h.page.data.reviewQuestionIndex, 1)
  assert.equal(h.page.data.teacherResult, null)
  const seen = []
  h.page._exam408Teacher = { run: (action, questionId) => seen.push({ action, questionId }) }
  await h.page.run408Teacher('core_concept')
  h.page.retry408Teacher()
  assert.deepEqual(seen, [{ action: 'core_concept', questionId: 102 }, { action: 'core_concept', questionId: 102 }])
  h.page.data.teacherLoading = true
  h.page.selectTeacherQuestion({ detail: { value: '0' } })
  assert.equal(h.page._firstQuestionId, 102)
})

test('result and accepted wrong-detail share compiled lesson and action templates', t => {
  const { spawnSync } = require('node:child_process')
  const compiler = '/mnt/d/Code/WeixinDev/微信web开发者工具/resources/app.asar.unpacked/node_modules/wcc-exec/wcc.exe'
  if (!fs.existsSync(compiler)) return t.skip('WeChat WXML compiler unavailable')
  const root = path.resolve(__dirname, '..')
  const resultFile = 'subpackages/exam/result/index.wxml'
  const wrongFile = 'subpackages/study/wrong-detail/wrong-detail.wxml'
  const files = [resultFile, wrongFile, 'components/ai-teacher-content/content.wxml', 'components/ai-teacher-content/actions.wxml']
  const compiled = spawnSync(compiler, files, { cwd: root, encoding: 'utf8', timeout: 30000, maxBuffer: 4e6 })
  assert.equal(compiled.status, 0, compiled.stderr)
  const context = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(compiled.stdout, context)
  const flatten = node => node && typeof node === 'object' ? [node, ...(node.children || []).flatMap(flatten)] : []
  const hasClass = (node, name) => String(node.attr && node.attr.class || '').split(/\s+/).includes(name)
  const textOf = node => typeof node === 'string'
    ? node
    : Array.isArray(node)
      ? node.map(textOf).join('')
      : (node && node.children || []).map(textOf).join('')
  // A filtered cell must still open its original question in the full teacher picker.
  const renderResult = context.$gwx(resultFile)
  const page = loadPage().page
  const knowledgeDetails = Array.from({ length: 60 }, (_, index) => ({
    name: `知识点${index + 1}`, questionCount: 2, correctCount: 1, answeredCount: 2,
    accuracyPct: 50, tagLabel: '待提升', tagTone: 'weak', wrongQuestionId: 200 + index,
  }))
  for (const expanded of [false, true]) {
    context.fixtureJSON = JSON.stringify({
      result: { questionCount: 40, correctCount: 20, wrongCount: 15, unansweredCount: 5 },
      knowledgeDetails, knowledgeDetailsExpanded: expanded,
      topItems: knowledgeDetails.slice(0, 3).map((item, index) => ({ ...item, rank: index + 1, progressPct: 50 })),
    })
    const nodes = flatten(renderResult(vm.runInContext('JSON.parse(fixtureJSON)', context)))
    assert.equal(nodes.filter(node => hasClass(node, 'distribution-count')).length, 3)
    assert.equal(nodes.filter(node => hasClass(node, 'top-row')).length, 3)
    assert.equal(nodes.filter(node => hasClass(node, 'knowledge-row')).length, expanded ? 60 : 0)
    const toggle = nodes.find(node => hasClass(node, 'knowledge-disclosure'))
    assert.equal(toggle.attr.bindtap, 'toggleKnowledgeDetails')
    assert.equal(toggle.attr.ariaExpanded, expanded)
    const reviewButtons = nodes.filter(node => hasClass(node, 'knowledge-review'))
    assert.ok(reviewButtons.every(node => node.attr.bindtap === 'openRadarItem'))
    if (expanded) assert.equal(reviewButtons[59].attr['data-wqid'], 259)
    assert.ok(nodes.filter(node => node.attr && node.attr.bindtap).every(node =>
      typeof page[node.attr.bindtap] === 'function'))
  }
  const subjectDetails = [
    { name: '数据结构', questionCount: 1, correctCount: 0, answeredCount: 1, unansweredCount: 0,
      accuracyPct: 0, tagLabel: '待提升', tagTone: 'weak', wrongQuestionId: 71, source: 'subject' },
    { name: '操作系统', questionCount: 1, correctCount: 1, answeredCount: 1, unansweredCount: 0,
      accuracyPct: 100, tagLabel: '优秀', tagTone: 'excellent', wrongQuestionId: 0, source: 'subject' },
  ]
  const subjectRadar = Array.from({ length: 5 }, (_, index) => ({
    name: index < 2 ? subjectDetails[index].name : index === 2 ? '综合表现' : `暂无数据 ${index + 1}`,
    questionCount: index < 2 ? 1 : index === 2 ? 2 : 0,
    accuracyPct: index === 0 ? 0 : index === 1 ? 100 : 50,
    answeredCount: index < 3 ? 1 : 0,
    source: index < 2 ? 'subject' : index === 2 ? 'overall' : 'fallback',
  }))
  for (const expanded of [false, true]) {
    context.fixtureJSON = JSON.stringify({
      result: { questionCount: 2, correctCount: 1, wrongCount: 1, unansweredCount: 0 },
      knowledgeDetails: subjectDetails, knowledgeDetailsExpanded: expanded,
      radarItems: subjectRadar,
      topItems: subjectDetails.slice().reverse().map((item, index) => ({
        ...item, rank: index + 1, progressPct: item.accuracyPct,
      })),
    })
    const nodes = flatten(renderResult(vm.runInContext('JSON.parse(fixtureJSON)', context)))
    assert.equal(nodes.filter(node => hasClass(node, 'subject-details-heading')).length, 1)
    assert.equal(nodes.filter(node => hasClass(node, 'radar-stage')).length, 0)
    assert.equal(nodes.filter(node => hasClass(node, 'knowledge-row')).length, expanded ? 2 : 0)
    assert.equal(nodes.filter(node => hasClass(node, 'top-row')).length, 2)
    const text = textOf(nodes)
    assert.ok(text.includes('科目表现'))
    assert.ok(text.includes(expanded ? '收起科目明细' : '查看科目明细'))
    assert.ok(text.includes('科目 · 前 2 名'))
  }
  const fourSubjects = Array.from({ length: 4 }, (_, index) => ({
    name: `科目${index + 1}`, questionCount: 1, correctCount: 1, answeredCount: 1,
    unansweredCount: 0, accuracyPct: 100, tagLabel: '优秀', tagTone: 'excellent',
    wrongQuestionId: 0, source: 'subject',
  }))
  context.fixtureJSON = JSON.stringify({
    result: { questionCount: 4, correctCount: 4, wrongCount: 0, unansweredCount: 0 },
    knowledgeDetails: fourSubjects,
    radarItems: [...fourSubjects.map(item => ({ ...item, accuracyPct: 100 })),
      { name: '综合表现', questionCount: 4, accuracyPct: 100, answeredCount: 4, source: 'overall' }],
    topItems: [],
  })
  const radarNodes = flatten(renderResult(vm.runInContext('JSON.parse(fixtureJSON)', context)))
  assert.equal(radarNodes.filter(node => hasClass(node, 'radar-stage')).length, 1)
  assert.ok(textOf(radarNodes).includes('科目雷达'))
  for (const [answerFilter, expected] of [['all', [0, 1, 2]], ['wrong', [1]], ['unanswered', [2]]]) {
    context.fixtureJSON = JSON.stringify({
      result: { correctCount: 1, wrongCount: 1, unansweredCount: 1 },
      answerFilter,
      lastViewedPosition: 3,
      reviewQuestions: [
        { position: 1, status: 'correct' },
        { position: 3, status: 'wrong' },
        { position: 4, status: 'unanswered' },
      ],
    })
    const nodes = flatten(renderResult(vm.runInContext('JSON.parse(fixtureJSON)', context)))
    const cells = nodes.filter(node => hasClass(node, 'question-hit'))
    assert.deepEqual(cells.map(cell => cell.attr['data-index']), expected)
    const marked = nodes.filter(node => hasClass(node, 'last-viewed'))
    assert.equal(marked.length, expected.includes(1) ? 1 : 0)
  }
  const teacher = require('../utils/ai-teacher-408')
  for (const file of [resultFile, wrongFile]) {
    const handler = file === resultFile ? 'select408TeacherAction' : 'run408TeacherAction'
    context.fixtureJSON = JSON.stringify({ wq: {}, teacherSheetVisible: true, teacherActionsExpanded: true, aiAvailabilityEnabled: true,
      teacherExtraMounted: true, teacherExtraVisible: true, teacherExtraHeight: 200,
      teacherPrimaryActions: teacher.PRIMARY_ACTIONS, teacherMoreActions: teacher.MORE_ACTIONS,
      teacherResult: { title: '管程', summary: '先释放互斥权', sections: [], knowledgePoints: [] } })
    const nodes = flatten(context.$gwx(file)(vm.runInContext('JSON.parse(fixtureJSON)', context)))
    const actions = nodes.filter(node => hasClass(node, 'ai-deep-action'))
    assert.equal(actions.length, 7, file)
    assert.ok(actions.every(node => node.attr.bindtap === handler))
    assert.ok(nodes.some(node => hasClass(node, 'teacher-content')))
    if (file === resultFile) {
      assert.ok(nodes.some(node => node.tag === 'wx-picker'))
      assert.equal(nodes.find(node => hasClass(node, 'page-scroll')).attr.scrollY, true)
    }
  }
})

test('exam uses the accepted confirmation component and hides all review marking', () => {
  const root = path.resolve(__dirname, '..')
  const config = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
  const shared = '/components/submit-confirm/submit-confirm'
  assert.equal(config('subpackages/study/practice/practice.json').usingComponents['submit-confirm'], shared)
  assert.equal(config('subpackages/exam/exam-runner/index.json').usingComponents['submit-confirm'], shared)
  const source = fs.readFileSync(path.join(root, 'subpackages/exam/exam-runner/index.wxml'), 'utf8')
  assert.ok(source.includes('showMarkButton="{{false}}"'))
  assert.ok(!source.includes('bind:togglemark'))
  const { buildExamSubmitEntryPageCapabilities } = require('../subpackages/exam/utils/exam-runner-submit-page-adapter')
  const dialog = buildExamSubmitEntryPageCapabilities({ data: { totalCount: 40, answeredCount: 2, questions: [{ _marked: true }] } }).buildConfirmDialog()
  assert.equal(dialog.layout, 'minimal')
  assert.ok(dialog.message.includes('38'))
  assert.ok(!dialog.message.includes('待检查'))
})

test('exam answer sheet uses a centered icon with a minimum 44px close target', () => {
  const runnerRoot = path.resolve(__dirname, '../subpackages/exam/components/quiz-runner')
  const template = fs.readFileSync(path.join(runnerRoot, 'quiz-runner.wxml'), 'utf8')
  const styles = fs.readFileSync(path.join(runnerRoot, 'quiz-runner.wxss'), 'utf8')
  const theme = fs.readFileSync(path.join(runnerRoot, 'practice-theme.wxss'), 'utf8')
  assert.match(template, /runner-sheet-close[^>]*>[\s\S]*?mobile-controls\/x\.svg/)
  assert.match(styles, /\.runner-sheet-close\{[^}]*display:flex;align-items:center;justify-content:center/)
  assert.match(styles, /\.runner-sheet-close-icon\{display:block;width:32rpx;height:32rpx/)
  assert.match(theme, /runner-reference \.runner-sheet-close\{width:88rpx;min-width:44px;height:88rpx;min-height:44px/)
})
