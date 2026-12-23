const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')

const root = path.resolve(__dirname, '../subpackages/study/practice-result')
const { buildReportView, buildCapsuleTrend, buildNextPracticeUrl } = require(path.join(root, 'utils/report-view'))

function withReport(data, source = {}) {
  return { ...data, report: buildReportView(data, source, Date.UTC(2026, 10, 30, 16)) }
}

if (process.argv[2]) test('native review reports distinguish group continuation from daily completion', () => {
  const context = vm.createContext({ window: { __webview_engine_version__: 0.02 }, console })
  vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), context)
  const render = context.$gwx('subpackages/study/practice-result/index.wxml')
  const all = node => [node, ...(node.children || []).flatMap(child => child && typeof child === 'object' ? all(child) : [])]
  const base = { ...fixture().page.data, isReviewResult: true, reviewSessionOnly: false }
  const title = nodes => nodes.find(node => (node.attr || {}).class === 'hero-title').children.join('')
  const actions = nodes => nodes.filter(node => ((node.attr || {}).class || '').split(' ').includes('review-result-continue'))
  const group = all(render(withReport({ ...base, reviewRemainingCount: 8 })))
  const guard = group.find(node => node.tag === 'wx-root-back-guard')
  assert.equal(guard.attr.delegate, true)
  assert.equal(guard.attr['bind:back'], 'handleBack')
  const exit = group.find(node => node.attr && node.attr.class === 'report-back')
  assert.equal(exit.attr.bindtap, 'handleBack')
  assert.equal(exit.attr.ariaLabel, '返回今日复习')
  assert.ok(exit.children.some(node => node.children && node.children.join('') === '返回'))
  assert.equal(title(group), '本组复习完成 · 还有 8 题待复习')
  assert.equal(actions(group).length, 1)
  assert.equal(actions(group)[0].attr.bindtap, 'continueFromReport')
  assert.ok(actions(group)[0].children.some(node => node.children && node.children.join('') === '继续复习'))
  const final = all(render(withReport({ ...base, reviewRemainingCount: 0 })))
  assert.equal(title(final), '今日复习完成')
  assert.equal(actions(final).length, 0)
  assert.equal(title(all(render(withReport({ ...base, reviewRemainingCount: 0, reviewSessionOnly: true })))), '本次复习完成')
  assert.equal(actions(all(render(withReport({ ...base, isReviewResult: false, reviewRemainingCount: 8 })))).length, 0)
})

if (process.argv[2]) test('native teacher chooser, loading, result and failure retain distinct views', () => {
  const context = vm.createContext({ window: { __webview_engine_version__: 0.02 }, console })
  vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), context)
  const render = context.$gwx('subpackages/study/practice-result/index.wxml')
  const all = node => [node, ...(node.children || []).flatMap(child => child && typeof child === 'object' ? all(child) : [])]
  const base = { ...fixture().page.data, teacherSheetVisible: true,
    teacherResult: { title: '正确项讲解', summary: '依据题设可以判断。', sections: [], knowledgePoints: [] } }
  const classes = tree => all(tree).map(node => (node.attr || {}).class).filter(Boolean).join(' ')
  const chooser = render({ ...base, teacherChoosingAction: true })
  assert.match(classes(chooser), /teacher-action-panel/)
  assert.doesNotMatch(classes(chooser), /teacher-summary-card/)
  const choices = all(chooser).filter(node => (node.attr || {}).bindtap === 'select408TeacherAction')
  assert.equal(choices.length, base.teacherActions.length)
  assert.deepEqual(choices.map(node => node.attr['data-action']), base.teacherActions.map(item => item.action))
  assert.equal(all(chooser).find(node => (node.attr || {}).bindtap === 'cancel408TeacherActions').children.join(''), '返回当前讲解')
  const loading = render({ ...base, teacherResult: null, teacherLoading: true })
  assert.match(classes(loading), /teacher-sheet-loading/)
  assert.doesNotMatch(classes(loading), /teacher-action-panel/)
  const failed = render({ ...base, teacherResult: { ...base.teacherResult, fromFallback: true } })
  assert.doesNotMatch(classes(failed), /teacher-footnote/)
  assert.ok(all(failed).some(node => (node.attr || {}).bindtap === 'retry408Teacher'))
  assert.match(classes(render(base)), /teacher-footnote/)
  const { presentTeacherResult } = require('../utils/teacher-presentation')
  const variables = render({ ...base, teacherResult: presentTeacherResult({ ...base.teacherResult,
    knowledgePoints: [{ name: 'KMP', relation: 'prerequisite: KMP 使用 next[j] 回退；并查集使用 parent[i]；child = next[j]。' }],
  }) })
  const visibleText = all(variables).flatMap(node => (node.children || []).filter(child => typeof child === 'string')).join(' ')
  assert.ok(visibleText.includes('next[j]'))
  assert.ok(visibleText.includes('parent[i]'))
  assert.ok(visibleText.includes('child = next[j]'))
  const wrongTree = render(withReport({ ...base, questionFilter: 'wrong',
    reviewItems: [{ questionId: 12, wrongQuestionId: null, status: 'wrong' }] }))
  const wrongRow = all(wrongTree).find(node => (node.attr || {}).bindtap === 'onWrongRowTap')
  assert.equal(wrongRow.attr['data-id'], 12, 'native wrong row must retain question identity even without a cached wrong ID')
})

function fixture() {
  let definition
  const calls = []
  const api = {
    get: (...args) => {
      calls.push(['get', ...args])
      return Promise.resolve(args[0] === '/ai/error-analysis/availability'
        ? { status: 'available', enabled: true } : {})
    },
    put: (...args) => { calls.push(['put', ...args]); return Promise.resolve({}) },
    post: (...args) => { calls.push(['post', ...args]); return Promise.resolve({}) },
  }
  const knowledgePracticeSync = {
    record: value => calls.push(['record', value]),
    consumeBaseline: (...args) => calls.push(['consume', ...args]),
  }
  const cache = new Map()
  const context = vm.createContext({
    console, setTimeout, clearTimeout,
    Page: value => { definition = value },
    wx: {
      showToast: value => calls.push(['toast', value]),
      navigateBack: value => calls.push(['back', value]),
      redirectTo: value => calls.push(['redirect', value]),
      reLaunch: value => calls.push(['reLaunch', value]),
    },
    getCurrentPages: () => [{ route: 'pages/home/home' }, { route: 'result' }],
  })
  function load(filename) {
    if (cache.has(filename)) return cache.get(filename).exports
    const module = { exports: {} }
    cache.set(filename, module)
    const requireModule = request => {
      if (request === '../../../utils/api') return api
      if (request === '../../../utils/storage') return { knowledgePracticeSync }
      const resolved = require.resolve(path.resolve(path.dirname(filename), request))
      if (resolved.startsWith(root + path.sep)) return load(resolved)
      return require(resolved)
    }
    const wrapper = vm.runInContext(
      `(function(require,module,exports) {\n${fs.readFileSync(filename, 'utf8')}\n})`, context,
      { filename },
    )
    wrapper(requireModule, module, module.exports)
    return module.exports
  }
  load(path.join(root, 'index.js'))
  const page = Object.assign({}, definition, {
    data: JSON.parse(JSON.stringify(definition.data)),
    _pageAlive: true, _resultVisible: true, _teacherRequestSeq: 0,
    _diagnosisRefreshSeq: 0, _dashboardLoadId: 1,
    setData(patch, done) { Object.assign(this.data, patch); if (done) done() },
  })
  const adapter = (name, builder, deps = {}) => load(
    path.join(root, 'utils', `practice-result-${name}-page-adapter.js`)
  )[builder](page, deps)
  return { page, calls, api, adapter, context }
}

test('guest repeat requests a fresh configuration once instead of restoring a draft', () => {
  const { page, calls } = fixture()
  page._guestMode = true
  page.repeatGuestPractice()
  page.repeatGuestPractice()
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'redirect')
  const navigation = calls[0][1]
  assert.equal(navigation.url, '/subpackages/study/practice/practice?guest=1&fresh=1')
  navigation.fail()
  assert.equal(page._navigationLocked, false)
  page.repeatGuestPractice()
  assert.equal(calls.length, 2)
})

test('result page memoizes controllers and payload ports per page instance', () => {
  const { page } = fixture()
  const other = fixture().page
  for (const method of ['_batchDiagnosisController', '_trendLoadController',
    '_review408TeacherController', '_backNavigationController',
    '_practicePayloadController', '_practicePayloadPorts']) {
    assert.equal(page[method](), page[method](), method)
    assert.notEqual(page[method](), other[method](), method)
  }
  assert.notEqual(page._practicePageState(), page._practicePageState())
})

test('payload state and cached ports read live page fields and page methods', () => {
  const { page, calls } = fixture()
  const ports = page._practicePayloadPorts()
  const state = page._practicePageState()
  page._launchSubjectId = 7
  assert.equal(ports.getLaunchSubjectId(), 7)
  page._launchSubjectId = 9
  assert.equal(ports.getLaunchSubjectId(), 9)
  page.buildReviewItem = (...args) => args
  assert.equal(ports.buildReviewItem(1, 2, 3, 4).join(','), '1,2,3,4')
  const payload = { marker: true }
  state.setSessionPayload(payload)
  assert.equal(page._sessionPayload, payload)
  state.incrementDiagnosisRefreshSeq()
  assert.equal(page._diagnosisRefreshSeq, 1)
  page._pageAlive = false
  assert.equal(state.isPageAlive(), false)
  ports.recordKnowledgePractice(payload)
  ports.consumeKnowledgeBaseline(9, 10)
  assert.deepEqual(calls, [['record', payload], ['consume', 9, 10]])
})

test('diagnosis adapter uses injected API and live selection and platform ports', async () => {
  const { page, adapter, calls, api, context } = fixture()
  const ports = adapter('diagnosis', 'buildBatchDiagnosisPageCapabilities', { api })
  page.data.batchSelectedMap = { 12: true }
  assert.equal(ports.getBatchSelectedMap(), page.data.batchSelectedMap)
  const payload = { primary_type: 'misread' }
  await ports.putDiagnosis(12, payload)
  assert.deepEqual(calls[0], ['put', '/wrong-questions/12/diagnosis', payload])
  const toast = { title: 'test' }
  context.wx = { showToast: value => calls.push(['new-toast', value]) }
  ports.showToast(toast)
  assert.deepEqual(calls[1], ['new-toast', toast])
})

test('trend controller reaches live page request port and drops late response', async () => {
  const { page } = fixture()
  page.data.trendAvailable = false
  const patches = []
  page.setData = patch => {
    patches.push(patch)
    Object.assign(page.data, patch)
  }
  const controller = page._trendLoadController()
  let resolve
  let request
  page.requestApi = (...args) => {
    request = args
    return new Promise(done => { resolve = done })
  }
  const pending = controller.load(1)
  assert.equal(request[0], '/api/v1/stats/trends')
  assert.equal(request[1].days, 7)
  const initialPatchCount = patches.length
  page._dashboardLoadId = 2
  resolve([{ date: '2026-10-28', accuracy: 80, questions: 5 }])
  await pending
  assert.equal(page.data.trendAvailable, false)
  assert.equal(patches.length, initialPatchCount, 'stale response must not commit success, report or final loading state')
  assert.equal(patches[0].trendLoading, true)
})

test('teacher ports preserve request contract, inflight identity and live caches', async () => {
  const { page, adapter, calls, api } = fixture()
  const ports = adapter('teacher', 'buildReview408TeacherPageCapabilities', { api })
  const promise = Promise.resolve('result')
  ports.setInflight('key', promise)
  assert.equal(ports.getInflight('key'), promise)
  ports.deleteInflight('key')
  assert.equal(ports.getInflight('key'), undefined)
  const result = { content: 'analysis' }
  ports.setCacheEntry('key', result)
  assert.equal(ports.getCacheEntry('key'), result)
  page._teacherCache = { key: 'replacement' }
  assert.equal(ports.getCacheEntry('key'), 'replacement')
  assert.equal(ports.nextRequestSequence(), 1)
  assert.equal(ports.getRequestSequence(), 1)
  const payload = { question_id: 4, action: 'core_concept' }
  page.data.reviewDialog = { questionId: 4 }
  await ports.postTeacher(payload)
  const request = calls.find(call => call[0] === 'post')
  assert.equal(calls[0][1], '/ai/error-analysis/availability')
  assert.equal(request[1], '/ai/408-teacher')
  assert.equal(request[2], payload)
  assert.equal(request[3].timeout, 55000)
})

test('shared reader returns from teacher to review and dismisses both states together', async () => {
  const { page, api } = fixture()
  page.data.reviewDialogVisible = true
  page.data.reviewDialog = { questionId: 42, status: 'correct', userAnswer: 'A' }
  let settle
  api.post = () => new Promise(resolve => { settle = resolve })
  const pending = page.run408TeacherFromReview('explain_correct')
  assert.equal(page.data.teacherSheetVisible, true)
  assert.equal(page.data.teacherLoading, true)
  await Promise.resolve()
  await Promise.resolve()
  page.close408Teacher()
  assert.equal(page.data.teacherSheetVisible, false)
  assert.equal(page.data.reviewDialogVisible, true, 'the explicit return action preserves the review')
  page.open408TeacherFromReview()
  assert.equal(page.data.teacherSheetVisible, true, 'the pending request can be revisited')
  page.closeReviewDialog()
  assert.equal(page.data.teacherSheetVisible, false)
  assert.equal(page.data.reviewDialogVisible, false, 'component dismissal must set its show expression false')
  settle({ title: '正确项讲解', summary: '讲解结论', sections: [] })
  await pending
  assert.equal(page.data.teacherSheetVisible, false, 'a late response must not reopen the reader')
  assert.equal(page.data.reviewDialogVisible, false)
})

test('teacher error retries the same action while loading locks the chooser and repeated retries', async () => {
  const { page, api } = fixture()
  page.data.reviewDialog = { questionId: 7, status: 'correct', userAnswer: 'A' }
  api.post = async () => { throw new Error('network unavailable') }
  await page.run408TeacherFromReview('explain_correct')
  assert.equal(page.data.teacherAction, 'explain_correct')
  assert.ok(page.data.teacherErrorText)

  let resolve
  const sent = []
  api.post = (_url, payload) => {
    sent.push(payload)
    return new Promise(done => { resolve = done })
  }
  const pending = page.retry408Teacher()
  assert.equal(page.data.teacherLoading, true)
  page.show408TeacherActions()
  page.retry408Teacher()
  await page.run408TeacherFromReview('core_concept')
  assert.equal(page.data.teacherAction, 'explain_correct', 'a second action cannot replace the in-flight retry')
  // Availability is asynchronous; allow the existing request port to dispatch.
  await new Promise(done => setImmediate(done))
  assert.equal(sent.length, 1)
  assert.equal(sent[0].action, 'explain_correct')
  resolve({ action: 'explain_correct', title: '正确选项', sections: [{ heading: '推导', points: ['根据题设可得 A'] }] })
  await pending
  assert.equal(page.data.teacherResult.title, '正确选项')
  const currentResult = page.data.teacherResult
  page.show408TeacherActions()
  assert.equal(page.data.teacherResult, currentResult, 'the chooser preserves the current lesson for cancel')
  assert.equal(page.data.teacherChoosingAction, true)
  assert.equal(page.data.teacherErrorText, '')
  assert.equal(page.data.teacherSheetVisible, true)
  page.cancel408TeacherActions()
  assert.equal(page.data.teacherChoosingAction, false)
  assert.equal(page.data.teacherResult, currentResult)
  await page.run408TeacherFromReview('explain_correct')
  assert.equal(sent.length, 1, 'returning to a successful action retains the existing result cache')
})

test('selecting a lecture style starts a fresh request even when that style was cached', async () => {
  const { page, api } = fixture()
  page.data.reviewDialog = { questionId: 42, status: 'correct' }
  let posts = 0, finish
  api.post = async (_url, payload) => {
    posts++
    if (posts === 2) await new Promise(resolve => { finish = resolve })
    return { action: payload.action, sections: [{ heading: '判断依据', points: [`第${posts}次：由题设条件可得正确答案。`] }] }
  }
  await page.run408TeacherFromReview('explain_correct')
  page.show408TeacherActions()
  const pending = page.select408TeacherAction({ currentTarget: { dataset: { action: 'explain_correct' } } })
  assert.equal(page.data.teacherLoading, true)
  assert.equal(page.data.teacherChoosingAction, false)
  assert.equal(page.data.teacherResult, null)
  assert.equal(page.data.teacherSheetVisible, true)
  await new Promise(done => setImmediate(done))
  assert.equal(posts, 2)
  finish()
  await pending
  assert.equal(page.data.teacherLoading, false)
  assert.match(page.data.teacherResult.sections[0].points[0], /第2次/)
  await page.run408TeacherFromReview('explain_correct')
  assert.equal(posts, 2, 'reopening the lesson reuses the newly completed result')
})

test('a failed fresh lecture retries the provider instead of falling back to the old cached success', async () => {
  const { page, api } = fixture()
  page.data.reviewDialog = { questionId: 42, status: 'correct' }
  let posts = 0
  api.post = async (_url, payload) => {
    posts++
    return posts === 2 ? { action: payload.action, from_fallback: true } : {
      action: payload.action, sections: [{ heading: '依据', points: ['题设条件满足公式要求，因此该项正确。'] }],
    }
  }
  await page.run408TeacherFromReview('explain_correct')
  page.show408TeacherActions()
  await page.select408TeacherAction({ currentTarget: { dataset: { action: 'explain_correct' } } })
  assert.equal(page.data.teacherResult.fromFallback, true)
  await page.retry408Teacher()
  assert.equal(posts, 3)
  assert.equal(page.data.teacherResult.fromFallback, false)
})

test('practice teacher reuses the wrong-detail knowledge presentation', async () => {
  const { page, api } = fixture()
  page.data.reviewDialog = { questionId: 42 }
  api.post = async () => ({ action: 'connect_knowledge', knowledge_points: [{
    name: '中断', relation: 'prerequisite: 指令周期', mastery_hint: 'mastery=0.6;复习响应时机',
  }] })
  await page.run408TeacherFromReview('connect_knowledge')
  const point = page.data.teacherResult.knowledgePoints[0]
  assert.equal(point.relationItems[0].label, '前置知识')
  assert.equal(point.relationItems[0].value, '指令周期')
  assert.match(point.masteryText, /掌握/)
  assert.doesNotMatch([point.relationText, point.masteryText, point.learningHint].join(' '), /prerequisite|mastery=/)
})

test('shared teacher presentation preserves algorithm variables in all teaching text', () => {
  const { presentTeacherResult } = require('../utils/teacher-presentation')
  const text = 'KMP 使用 next[j] 回退；并查集使用 parent[i] 表示父节点；child = next[j]。'
  const result = presentTeacherResult({ title: 'next 数组', summary: text,
    sections: [{ heading: 'parent[i] 的含义', points: [text] }],
    knowledgePoints: [{ name: 'KMP 的 next 数组', relation: `prerequisite: ${text}`,
      masteryHint: `mastery=0.6;${text}` }],
  })
  assert.equal(result.title, 'next 数组')
  assert.equal(result.summary, text)
  assert.equal(result.sections[0].heading, 'parent[i] 的含义')
  assert.equal(result.sections[0].points[0], text)
  assert.equal(result.knowledgePoints[0].name, 'KMP 的 next 数组')
  assert.equal(result.knowledgePoints[0].relationItems[0].label, '前置知识')
  const relationText = [result.knowledgePoints[0].relationItems[0].value,
    result.knowledgePoints[0].relationText].join(' ')
  assert.ok(relationText.includes('next[j]'))
  assert.ok(relationText.includes('parent[i]'))
  assert.ok(relationText.includes('child = next[j]'))
  assert.equal(result.knowledgePoints[0].learningHint, text)
})

test('teacher cannot generate after changing the reviewed question during the health query', async () => {
  const { page, api } = fixture()
  page.data.reviewDialog = { questionId: 42 }
  let finishStatus, posts = 0
  api.get = () => new Promise(resolve => { finishStatus = resolve })
  api.post = async () => { posts++; return {} }
  const pending = page.run408TeacherFromReview('explain_correct')
  assert.equal(page.data.teacherLoading, true)
  page.data.reviewDialog = { questionId: 43 }
  finishStatus({ status: 'available', enabled: true })
  await pending
  assert.equal(posts, 0)
  assert.equal(page.data.teacherResult, null)
})

test('review teacher retries after fallback and retains successful result caching', async () => {
  const { page, api } = fixture()
  page.data.reviewDialog = { questionId: 42, status: 'correct' }
  let posts = 0
  api.post = async () => ({ action: 'explain_correct', summary: 'lesson',
    sections: [{ heading: '依据', points: ['满足题干条件。'] }], from_fallback: ++posts === 1 })
  await page.run408TeacherFromReview('explain_correct')
  assert.equal(page.data.teacherResult.fromFallback, true)
  await page.run408TeacherFromReview('explain_correct')
  assert.equal(posts, 2)
  assert.equal(page.data.teacherResult.fromFallback, false)
  await page.run408TeacherFromReview('explain_correct')
  assert.equal(posts, 2)
})

test('a fragment result offers a direct same-action retry and is never cached', async () => {
  const { page, api } = fixture()
  page.data.reviewDialog = { questionId: 42, status: 'correct' }
  const actions = []
  api.post = async (_url, payload) => {
    actions.push(payload.action)
    return { action: payload.action, summary: '正确选项为 C，下面给出完整推理链。',
      sections: [{ heading: '第一步', points: [actions.length === 1 ? '题干明确' : '无噪声信道使用 R=2Wlog₂V，代入可得48kb/s。'] }] }
  }
  await page.run408TeacherFromReview('explain_correct')
  assert.equal(page.data.teacherResult.fromFallback, true)
  assert.equal(page.data.teacherErrorText, '')
  await page.retry408Teacher()
  assert.deepEqual(actions, ['explain_correct', 'explain_correct'])
  assert.equal(page.data.teacherResult.fromFallback, false)
  await page.run408TeacherFromReview('explain_correct')
  assert.equal(actions.length, 2, 'only the complete result may be reused')
})

test('back navigation preserves page lock and invokes runtime platform callbacks', () => {
  const { page, calls, context } = fixture()
  page._returnTo = '/pages/home/home'
  page.handleBack()
  assert.equal(page._navigationLocked, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'back')
  assert.equal(calls[0][1].delta, 1)
  page.handleBack()
  assert.equal(calls.length, 1)
  page._navigationLocked = false
  context.wx.navigateBack = value => calls.push(['replacement', value])
  page.handleBack()
  assert.equal(calls[1][0], 'replacement')
})

test('review result missing a cached wrong ID resolves it before navigating from either list', async () => {
  for (const entry of ['overview', 'wrong']) {
    const { page, calls, api, context } = fixture()
    const item = { questionId: 12, status: 'wrong', wrongQuestionId: null }
    page.data.reviewItems = [item]
    page.data.filteredReviewItems = [item]
    page.data.wrongReviewItems = [item]
    api.get = async url => {
      calls.push(['lookup', url])
      return { question_id: 12, wrong_question_id: 71 }
    }
    context.wx.setStorageSync = () => {}
    context.wx.navigateTo = value => calls.push(['navigate', value.url])
    const event = { currentTarget: { dataset: entry === 'overview' ? { id: 12 } : { id: 12, wqid: null } } }
    await (entry === 'overview' ? page.openQuestionDetail(event) : page.onWrongRowTap(event))
    assert.equal(calls.filter(call => call[0] === 'lookup').length, 1)
    assert.ok(calls.some(call => call[0] === 'navigate' && call[1].includes('?id=71&')))
    for (const list of ['reviewItems', 'filteredReviewItems', 'wrongReviewItems']) {
      assert.equal(page.data[list][0].wrongQuestionId, 71)
    }
    assert.equal(calls.some(call => call[0] === 'toast'), false)
  }
})

test('wrong detail lookup failures are retryable and distinct from an absent wrong row', async () => {
  const { page, calls, api, context } = fixture()
  page.data.reviewItems = [{ questionId: 12, status: 'wrong' }]
  api.get = async () => { throw new Error('offline') }
  const event = { currentTarget: { dataset: { id: 12 } } }
  await page.openQuestionDetail(event)
  assert.equal(calls.at(-1)[1].title, '错题详情加载失败，请重试')
  api.get = async () => ({ question_id: 12, wrong_question_id: null })
  await page.openQuestionDetail(event)
  assert.equal(calls.at(-1)[1].title, '该题暂无错题详情')
  context.wx.navigateTo = value => calls.push(['navigate', value.url])
  context.wx.setStorageSync = () => {}
  api.get = async () => ({ question_id: 12, wrong_question_id: 71 })
  await page.openQuestionDetail(event)
  assert.ok(calls.some(call => call[0] === 'navigate'))
})

test('wrong detail lookup deduplicates taps and ignores completion after leaving the result page', async () => {
  const { page, calls, api, context } = fixture()
  page.data.reviewItems = [{ questionId: 12, status: 'wrong' }]
  let finish, requests = 0
  api.get = () => { requests++; return new Promise(resolve => { finish = resolve }) }
  context.wx.navigateTo = value => calls.push(['navigate', value.url])
  const event = { currentTarget: { dataset: { id: 12 } } }
  const first = page.openQuestionDetail(event)
  await page.openQuestionDetail(event)
  assert.equal(requests, 1)
  page.onHide()
  finish({ question_id: 12, wrong_question_id: 71 })
  await first
  assert.equal(calls.some(call => call[0] === 'navigate' || call[0] === 'toast'), false)
})

test('today review grading through result mapping opens the matching wrong detail without a lookup', async () => {
  const { buildGroupResults } = require('../subpackages/study/review-today/utils/submit-request-state')
  const { buildReviewResultPayload } = require('../subpackages/study/review-today/utils/review-result-payload-builder')
  const question = { question_id: 12, schedule_id: 8, question_version_id: 22,
    occurrence_seq: 3, content: { text: '复习题目' } }
  const groupResults = buildGroupResults({ groupQuestions: [question], answers: { 8: 'A' },
    isQuestionAnswered: () => true, enrichForResult: q => q, failureNeedsRefresh: () => false,
  }, [{ schedule_id: 8 }], [{ ...question, is_correct: false, success: true,
    correct_answer: 'B', wrong_question_id: 71 }])
  const { page, calls, api, context } = fixture()
  page._resultVisible = false
  page.applyPracticePayload(buildReviewResultPayload({ groupResults, groupQuestions: [question] }))
  page._resultVisible = true
  api.get = async () => { throw new Error('No identity lookup needed') }
  context.wx.setStorageSync = () => {}
  context.wx.navigateTo = value => calls.push(['navigate', value.url])
  await page.openQuestionDetail({ currentTarget: { dataset: { id: 12 } } })
  assert.equal(page.data.wrongReviewItems[0].wrongQuestionId, 71)
  assert.ok(calls.some(call => call[0] === 'navigate' && call[1].includes('?id=71&')))
  assert.equal(calls.some(call => call[0] === 'toast'), false)
})

test('wrong detail recovery rejects mismatched lookup identities and never queries for a guest', async () => {
  const { page, calls, api } = fixture()
  page.data.reviewItems = [{ questionId: 12, status: 'wrong' }]
  const event = { currentTarget: { dataset: { id: 12 } } }
  let queries = 0
  api.get = async () => { queries++; return { question_id: 13, wrong_question_id: 71 } }
  await page.openQuestionDetail(event)
  assert.equal(calls.at(-1)[1].title, '错题详情加载失败，请重试')
  page._guestMode = true
  await page.onWrongRowTap(event)
  assert.equal(queries, 1)
})

test('report keeps Beijing date, real totals and only supplied per-question time', () => {
  const report = buildReportView({ totalCount: 3, correctCount: 1, wrongCount: 1,
    questionFilter: 'all', reviewItems: [
      { questionId: 11, status: 'correct', knowledgePoint: '系统总线' },
      { questionId: 12, status: 'wrong', knowledgePoint: '中断' },
      { questionId: 13, status: 'skipped', knowledgePoint: 'I/O' },
    ] }, { _createdAt: Date.UTC(2026, 10, 30, 17), duration: 120,
    results: [{ question_id: 11, used_time: 45 }] }, Date.UTC(2026, 9, 1))
  assert.equal(report.date, '12/01')
  assert.equal(report.total, 3)
  assert.equal(report.duration, '2:00')
  assert.equal(report.average, '1m00s')
  assert.equal(report.items[0].meta, '系统总线 · 0m45s')
  assert.equal(report.items[1].meta, '中断', 'missing timing must not be invented from the average')
  assert.equal(report.items[2].reportStatus, '已跳过')
})

test('capsule chart distinguishes answered zero from no answers and clamps impossible percentages', () => {
  const trend = buildCapsuleTrend([
    { date: '2026-11-28', accuracy: 0, questions: 3 },
    { date: '2026-11-29', accuracy: 0, questions: 0 },
    { date: '2026-11-30', accuracy: 100, questions: 6 },
  ], 0)
  assert.equal(trend.selected.label, '0%')
  assert.equal(trend.selected.height, 0)
  assert.equal(trend.bars[1].label, '无作答')
  assert.equal(trend.bars[1].hasAnswers, false)
  assert.equal(trend.bars[2].height, 100)
  assert.equal(buildCapsuleTrend([], 4).selected, null)
  assert.equal(buildCapsuleTrend([{ accuracy: 170, questions: 1 }], -1).selected.accuracy, 100)
})

test('report badges preserve zero progress without inventing reward values', () => {
  const report = buildReportView({ growth: { total_exp: 450, badges: [
    { key: 'first_learn', title: '首次学习', unlocked: true, progress: 100 },
    { key: 'streak_7', title: '连续7天', unlocked: false, progress: 0, progress_text: '0/7天' },
  ] } }, { answers: {} }, Date.now())
  assert.equal(report.totalExp, '450')
  assert.equal(report.badges[1].progress, 0)
  assert.equal(report.badges[1].progress_text, '0/7天')
  assert.equal(report.selectedBadgeKey, 'streak_7')
  assert.equal(report.compactExp, '450')
  assert.match(report.badges[0].icon, /sparkles-white\.svg$/)
  assert.ok(!('reward' in report.badges[0]))
  assert.equal(report.average, '—')
})

test('growth shows at most four unfinished medals by default and can reveal the rest', () => {
  const { page } = fixture()
  page.data.growth = { badges: [
    { key: 'done', title: '已完成', unlocked: true, progress: 100 },
    ...Array.from({ length: 6 }, (_, index) => ({ key: 'pending_' + index, progress: index * 10, unlocked: false })),
  ] }
  page._syncReportView()
  assert.equal(page.data.report.visibleBadges.length, 4)
  assert.ok(page.data.report.visibleBadges.every(badge => !badge.unlocked))
  assert.equal(page.data.report.primaryBadges.length, 4)
  assert.equal(page.data.report.extraBadges.length, 3)
  assert.equal(page.data.report.hiddenBadgeCount, 3)
  page.toggleReportBadges()
  assert.equal(page.data.report.visibleBadges.length, 7)
  assert.equal(page.data.report.visibleBadges[0].key, 'pending_0')
  assert.ok(page.data.report.extraBadgesHeight >= 350)
  page.data.selectedBadgeKey = 'done'
  page.toggleReportBadges()
  assert.equal(page.data.report.selectedBadgeKey, 'pending_0')
  assert.equal(page.data.report.visibleBadges.length, 4)
  page.data.growth.badges = [{ key: 'done', unlocked: true }]
  page._syncReportView()
  assert.equal(page.data.report.visibleBadges.length, 0)
  assert.equal(page.data.report.primaryBadges.length, 0)
  assert.equal(page.data.report.extraBadges.length, 1)
  assert.equal(page.data.report.hiddenBadgeCount, 1)
})

test('next practice carries subject, count and the actual knowledge scope into a fresh batch', () => {
  const input = { subjectId: 42, subjectName: '计算机组成原理', count: 6,
    knowledgePointId: 19, includeDescendants: false, source: 'knowledge_map',
    returnTo: '/subpackages/knowledge/knowledge-detail/index?id=19' }
  const url = new URL(buildNextPracticeUrl(input), 'https://example.invalid')
  assert.equal(url.searchParams.get('fresh'), '1')
  assert.equal(url.searchParams.get('autostart'), '1')
  assert.equal(url.searchParams.get('subject_name'), input.subjectName)
  assert.equal(url.searchParams.get('count'), '6')
  assert.equal(url.searchParams.get('knowledge_point_id'), '19')
  assert.equal(url.searchParams.get('include_descendants'), '0')
  assert.equal(url.searchParams.get('return_to'), input.returnTo)
  assert.match(buildNextPracticeUrl({ ...input, includeDescendants: true }), /include_descendants=1/)
  assert.equal(buildNextPracticeUrl({ subjectId: 0 }), '/subpackages/study/practice/practice?fresh=1')
})

test('report filter exits batch mode and footer repeatedly locates the correct question list', () => {
  const { page } = fixture()
  page.data.reviewItems = [
    { questionId: 11, status: 'correct' }, { questionId: 12, status: 'wrong' },
    { questionId: 13, status: 'partial' },
  ]
  page.data.wrongReviewItems = [page.data.reviewItems[1]]
  page.data.batchDiagnosisMode = true
  page.data.batchSelectedCount = 1
  page.viewReportWrongAnswers()
  assert.equal(page.data.questionFilter, 'wrong')
  assert.equal(page.data.report.filteredItems.length, 1)
  assert.equal(page.data.reportScrollTarget, 'result-question-index')
  page.switchQuestionFilter({ currentTarget: { dataset: { key: 'all' } } })
  assert.equal(page.data.report.filteredItems.length, 3)
  assert.equal(page.data.batchDiagnosisMode, false)
  assert.equal(page.data.batchSelectedCount, 0)
  page.viewReportWrongAnswers()
  assert.equal(page.data.reportScrollTarget, 'result-question-index')
})

test('continue report deduplicates next-batch navigation and allows a failed transition to retry', () => {
  const { page, calls } = fixture()
  page._sessionPayload = { subject_id: 42 }
  page.data.totalCount = 6
  page.continueFromReport()
  page.continueFromReport()
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'redirect')
  assert.match(calls[0][1].url, /subject_id=42&autostart=1&count=6/)
  calls[0][1].fail()
  assert.equal(page._navigationLocked, false)
  page.continueFromReport()
  assert.equal(calls.filter(call => call[0] === 'redirect').length, 2)
})

test('review returns to the overview while pending and signals the next batch only on continue', () => {
  for (const [action, remaining, delta] of [['handleBack', 8, 1], ['continueFromReport', 8, 1], ['handleBack', 0, 3], ['continueFromReport', 0, 3]]) {
    const { page, calls, context } = fixture()
    const events = []
    page.getOpenerEventChannel = () => ({ emit: (...args) => events.push(args) })
    page._launchSource = 'review_today'
    Object.assign(page.data, { isReviewResult: true, reviewRemainingCount: remaining })
    context.getCurrentPages = () => [
      { route: 'pages/home/home' }, { route: 'pages/dashboard/dashboard' },
      { route: 'subpackages/study/review-today/review-today' },
      { route: 'subpackages/study/practice-result/index' },
    ]
    let release
    page.selectComponent = id => {
      assert.equal(id, '#resultBackGuard')
      return { navigateOut(callback) { release = callback } }
    }
    page[action]()
    assert.equal(calls.length, 0, 'dismiss the page container first')
    release()
    page[action]()
    assert.equal(calls.length, 1)
    assert.equal(calls[0][0], 'back')
    assert.equal(calls[0][1].delta, delta)
    assert.deepEqual(events, remaining ? [['reviewReturn', action === 'continueFromReport']] : [])
  }
})

test('a failed review exit restores the result back guard for another attempt', () => {
  const { page, calls, context } = fixture()
  page._launchSource = 'review_today'
  Object.assign(page.data, { isReviewResult: true, reviewRemainingCount: 0 })
  context.getCurrentPages = () => [
    { route: 'subpackages/study/review-today/review-today' },
    { route: 'subpackages/study/practice-result/index' },
  ]
  let restored = 0
  page.selectComponent = id => {
    assert.equal(id, '#resultBackGuard')
    return {
      navigateOut(callback) {
        callback()
      },
      restoreGuard() {
        restored++
      },
    }
  }
  page.handleBack()
  assert.equal(calls[0][0], 'reLaunch')
  calls[0][1].fail()
  assert.equal(page._navigationLocked, false)
  assert.equal(restored, 1)
})

test('a detached review result opens the overview without autostart on back', () => {
  for (const action of ['handleBack', 'continueFromReport']) {
    const { page, calls } = fixture()
    Object.assign(page.data, { isReviewResult: true, reviewRemainingCount: 4 })
    page[action]()
    assert.equal(calls[0][0], 'redirect')
    assert.equal(calls[0][1].url, '/subpackages/study/review-today/review-today' +
      (action === 'continueFromReport' ? '?autostart=1' : ''))
  }
})

test('cold review exit clears the stack when home is absent', () => {
  const { page, calls, context } = fixture()
  page.data.isReviewResult = true
  page._launchSource = 'review_today'
  context.getCurrentPages = () => [
    { route: 'subpackages/study/review-today/review-today' },
    { route: 'subpackages/study/practice-result/index' },
  ]
  page.handleBack()
  page.handleBack()
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'reLaunch')
  assert.equal(calls[0][1].url, '/pages/home/home')
  calls[0][1].fail()
  assert.equal(page._navigationLocked, false)
  page.handleBack()
  assert.equal(calls.at(-1)[0], 'reLaunch')
})

test('report continue delegates review and guest to their existing isolated flows', () => {
  const { page } = fixture()
  let reviews = 0, guests = 0
  page.continueReview = () => { reviews++ }
  page.repeatGuestPractice = () => { guests++ }
  page.data.isReviewResult = true
  page.continueFromReport()
  assert.equal(reviews, 1)
  page._guestMode = true
  page.continueFromReport()
  assert.equal(guests, 1)
  assert.equal(reviews, 1)
})

test('report trend and medal selection update only valid real entries', () => {
  const { page, calls } = fixture()
  page.data.trendData = [
    { date: '2026-11-29', accuracy: 30, questions: 10 },
    { date: '2026-11-30', accuracy: 70, questions: 10 },
  ]
  page.data.growth = { total_exp: 24295, badges: [
    { key: 'first_learn', title: '首次学习', unlocked: true, progress: 100 },
    { key: 'streak_7', title: '连续7天', unlocked: false, progress: 0, progress_text: '0/7天' },
  ] }
  page._syncReportView()
  assert.equal(page.data.report.compactExp, '24.3k')
  assert.equal(page.data.report.selectedBadgeKey, 'streak_7')
  page.selectReportTrend({ currentTarget: { dataset: { index: 0 } } })
  assert.equal(page.data.report.selectedTrend.accuracy, 30)
  page.selectReportTrend({ currentTarget: { dataset: { index: 100 } } })
  assert.equal(page.data.report.selectedTrend.accuracy, 30)
  page.selectReportBadge({ currentTarget: { dataset: { key: 'streak_7' } } })
  assert.equal(page.data.report.selectedBadgeKey, 'streak_7')
  assert.equal(calls.at(-1)[1].title, '连续7天 · 0/7天')
  assert.equal(page.onShareAppMessage().path, '/pages/home/home')
})

if (process.argv[2]) test('native report renders every question, true chart endpoints and guest privacy', () => {
  const context = vm.createContext({ window: { __webview_engine_version__: 0.02 }, console })
  vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), context)
  const render = context.$gwx('subpackages/study/practice-result/index.wxml')
  const all = node => [node, ...(node.children || []).flatMap(child => child && typeof child === 'object' ? all(child) : [])]
  const byClass = (nodes, name) => nodes.filter(node => ((node.attr || {}).class || '').split(' ').includes(name))
  const data = { ...fixture().page.data, trendAvailable: true, trendLoading: false, growthAvailable: true,
    reviewItems: Array.from({ length: 30 }, (_, index) => ({ questionId: index + 1,
      displayIndex: String(index + 1), title: '真实题目 ' + (index + 1), status: index === 29 ? 'partial' : 'correct' })),
    trendData: [{ date: '2026-11-29', accuracy: 0, questions: 1 }, { date: '2026-11-30', accuracy: 100, questions: 1 }],
    growth: { level: 1, total_exp: 10, streak_days: 1, badges: [{ key: 'streak_7', title: '连续7天', progress: 0, progress_text: '0/7天' }] },
  }
  const nodes = all(render(withReport(data)))
  assert.equal(byClass(nodes, 'report-question').length, 30)
  assert.equal(byClass(nodes, 'report-segment').length, 30)
  assert.equal(byClass(nodes, 'report-question-partial').length, 1)
  const bars = byClass(nodes, 'report-capsule')
  assert.match(bars[0].attr.style, /height: 0%/)
  assert.match(bars[1].attr.style, /height: 100%/)
  assert.match(byClass(nodes, 'report-progress-fill')[0].attr.style, /width: 0%/)
  assert.equal(nodes.filter(node => (node.attr || {}).openType === 'share').length, 1)
  const guest = all(render(withReport({ ...data, guestMode: true })))
  assert.equal(byClass(guest, 'report-growth').length, 0)
  assert.equal(byClass(guest, 'report-trend').length, 0)
  assert.equal(byClass(guest, 'report-level-pill').length, 0)
  assert.equal(byClass(guest, 'report-guest-note').length, 1)
})

test('correct entries preview only the ordered correct group, while wrong entries retain their wrong group', async () => {
  for (const entry of ['distribution', 'list']) {
    const f = fixture(), { page, context, calls } = f, stored = new Map()
    context.wx.setStorageSync = (key, value) => stored.set(key, JSON.parse(JSON.stringify(value)))
    context.wx.navigateTo = value => calls.push(['navigate', value])
    page.data.reviewItems = [
      { questionId: 10, status: 'correct', questionVersionId: 100, userAnswer: 'A' },
      { questionId: 11, status: 'wrong', wrongQuestionId: 71 },
      { questionId: 12, status: 'skipped' }, { questionId: 13, status: 'partial' },
      { questionId: 14, status: 'correct', questionVersionId: 104, userAnswer: 'B' },
      { questionId: 10, status: 'correct' },
    ]
    page.data.wrongReviewItems = [page.data.reviewItems[1], { questionId: 18, status: 'wrong', wrongQuestionId: 78 }]
    page._sessionPayload = { questions: [{ id: 14, stem: '原题', options: { B: '答案' } }],
      results: [{ question_id: 14, correct_answer: ['B'], user_answer: ['A'] },
        { question_id: 14, correct_answer: ['B'], user_answer: ['B'] }] }
    const event = { currentTarget: { dataset: { id: 14 } } }
    await (entry === 'list' ? page.onWrongRowTap(event) : page.openQuestionDetail(event))
    const preview = stored.get('correct_detail_nav')
    assert.deepEqual(preview.items.map(item => item.id), [10, 14])
    assert.deepEqual(preview.items[1].wrong_answer, ['B'], 'preserve raw structured answers')
    assert.equal(preview.items[1].stem, '原题')
    assert.equal(preview.items[1].question_version_id, 104)
    assert.equal(page.data.reviewDialogVisible, false)
    assert.match(calls.at(-1)[1].url, /wrong-detail\/wrong-detail\?id=14&source=practice-result-correct/)
    assert.equal(calls.some(call => call[0] === 'get'), false)
    await page.openQuestionDetail(event)
    assert.equal(calls.filter(call => call[0] === 'navigate').length, 1, 'deduplicate taps')
    calls.at(-1)[1].fail(); assert.equal(page._navigationLocked, false)
    await page.openQuestionDetail({ currentTarget: { dataset: { id: 11 } } })
    assert.deepEqual(stored.get('wrong_detail_nav').ids, [71, 78])
    assert.match(calls.at(-1)[1].url, /id=71&idx=0&source=practice-result$/)
    assert.deepEqual(stored.get('correct_detail_nav').items.map(item => item.id), [10, 14])
  }
})

test('correct preview handles storage failure and carries explicit guest isolation', () => {
  const { page, context, calls } = fixture()
  page.data.reviewItems = [{ questionId: 10, status: 'correct' }]
  const event = { currentTarget: { dataset: { id: 10 } } }
  context.wx.setStorageSync = () => { throw new Error('quota') }
  page.openQuestionDetail(event)
  assert.equal(page._navigationLocked, undefined)
  assert.equal(calls.at(-1)[1].title, '题目预览准备失败，请重试')
  page._guestMode = true
  let snapshot
  context.wx.setStorageSync = (_, value) => { snapshot = value }
  context.wx.navigateTo = value => calls.push(['navigate', value])
  page.openQuestionDetail(event)
  assert.equal(snapshot.guest, true)
  assert.match(calls.at(-1)[1].url, /&guest=1$/)
})

test('report uses the shared payload aliases for total and per-question duration', () => {
  for (const [questionKey, resultKey, answerKey] of [
    ['questions', 'results', 'answers'], ['questionList', 'submitResults', 'answerList'],
    ['questionList', 'resultList', 'answerList'],
  ]) {
    const { page } = fixture(); page._resultVisible = false
    page.applyPracticePayload({ [questionKey]: [{ id: 42, stem: '题目' }],
      [resultKey]: [{ question_id: 42, is_correct: true }],
      [answerKey]: [{ question_id: 42, used_time: 90 }] })
    assert.equal(page.data.durationSeconds, 90)
    assert.equal(page.data.report.duration, '1:30')
    assert.equal(page.data.report.items[0].reportTime, '1m30s')
  }
})

test('continue round-trips the original mode and child-subject range through the real launch parser', () => {
  const { parseLaunchPreset, fastLaunchPresetView } = require('../subpackages/study/practice/utils/launch-preset')
  for (const [mode, includeChildren] of [['smart', true], ['sequential', false], ['random', true]]) {
    const { page, context } = fixture(); let destination
    page._sessionPayload = { subject_id: 4, mode, include_children: includeChildren }
    Object.assign(page.data, { subjectName: '408', totalCount: 10 })
    context.wx.redirectTo = value => { destination = value.url }
    page.continueFromReport()
    const params = Object.fromEntries(new URL('https://mini.invalid' + destination).searchParams)
    const preset = parseLaunchPreset(params, value => String(value || ''))
    const next = fastLaunchPresetView(preset, 'random', 5)
    assert.equal(next.selectedMode, mode)
    assert.equal(next.selectedSubjectHasChildren, includeChildren)
  }
})
