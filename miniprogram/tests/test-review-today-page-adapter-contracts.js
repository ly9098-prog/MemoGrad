const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

const root = path.resolve(__dirname, '..')

const {
  buildReviewDraftPageCapabilities,
} = require('../subpackages/study/review-today/utils/review-draft-page-adapter')
const {
  buildAnswerInteractionPageCapabilities,
  buildQuestionDisplayPageCapabilities,
  buildQuestionEnrichmentPageCapabilities,
  buildRenderSafetyPageCapabilities,
} = require('../subpackages/study/review-today/utils/review-answer-page-adapter')
const {
  buildOverviewVMPageCapabilities,
  buildBatchSizeSheetPageCapabilities,
  buildOverviewLoadPageCapabilities,
  buildReviewDaySyncPageCapabilities,
  buildOverviewSyncPageCapabilities,
} = require('../subpackages/study/review-today/utils/review-overview-page-adapter')
const {
  buildReviewSessionPageCapabilities,
  buildStartBatchPageCapabilities,
  buildNavBackPageCapabilities,
  buildReviewSelfHealPageCapabilities,
} = require('../subpackages/study/review-today/utils/review-session-page-adapter')
const {
  buildGroupSubmitFlowPageCapabilities,
  buildGroupSubmitEntryPageCapabilities,
  buildGroupSubmitRequestPageCapabilities,
  buildGroupSubmitResultPageCapabilities,
} = require('../subpackages/study/review-today/utils/review-submit-page-adapter')
const {
  buildReviewMasterPageCapabilities,
  buildNextGroupPageCapabilities,
  buildNextRetryGroupPageCapabilities,
  buildNextRemoteBatchPageCapabilities,
  buildReviewTimerPageCapabilities,
} = require('../subpackages/study/review-today/utils/review-progress-page-adapter')

const EXPECTED_PORTS = {
  AnswerInteraction: ['buildRunnerSubtitle', 'getAnswers', 'getCurrentQuestion', 'getGroupQuestions', 'getKeyField', 'isSubmitting', 'persistDraft', 'setAnswers', 'setData', 'syncAnsweredFlags', 'updateRunnerFields'],
  QuestionDisplay: ['buildRunnerSubtitle', 'checkRenderInvariant', 'checkSetDataSize', 'enrichQuestion', 'getAnsweredCount', 'getAnswers', 'getCurrentQuestion', 'getGroupQuestions', 'getKeyField', 'recordRenderTrace', 'setData', 'setOptionKeys'],
  QuestionEnrichment: ['isDev', 'isSafeModeActive', 'isTrueFalse', 'subjectLabel'],
  RenderSafety: ['enterSafeMode', 'getRenderTraces', 'isDev', 'isSafeModeActive', 'setRenderTraces'],
  ReviewDraft: ['getCurrentDate', 'getCurrentQuestion', 'getDraftKey', 'getGroupQuestions', 'getPhase', 'getSession', 'now', 'readStorage', 'removeStorage', 'writeStorage'],
  OverviewVM: ['getBatchSizeOptions', 'getCurrentUserBatchSize', 'getDefaultBatchSize', 'isUserBatchSizeSelected'],
  BatchSizeSheet: ['getBatchSizeOptions', 'getPhase', 'isContinuing', 'isStarting', 'markUserSelected', 'setData'],
  OverviewLoad: ['adjustVmForActiveSession', 'applyOverviewToSession', 'buildOverviewVM', 'getOverview', 'isAutoStartPending', 'isPageAlive', 'isRequestCurrent', 'logError', 'nextRequestSeq', 'setAutoStartPending', 'setData', 'setOverviewLoading', 'startReview'],
  ReviewDaySync: ['applyOverviewWithDayReset', 'buildOverviewVM', 'getOverview', 'isPageAlive', 'isSameDay', 'logError', 'setData', 'setDateStr', 'showFailureToast', 'showSuccessToast'],
  OverviewSync: ['getPhase', 'getSession', 'getTodayDueCount'],
  ReviewMaster: ['armUndoExpiry', 'clearReviewActivity', 'clearReviewTimer', 'clearTimeout', 'clearUndo', 'decrementMasteredCount', 'getData', 'getMasterUndoTimer', 'getPendingMasterUndo', 'getSession', 'getTodayRemainingCount', 'incrementMasteredCount', 'isMasterSubmitting', 'isMasterUndoInFlight', 'isPageAlive', 'isSubmittingGroup', 'logError', 'postMaster', 'postUnmaster', 'refreshOverviewStatsSilently', 'setData', 'setMasterUndoInFlight', 'setMasterUndoTimer', 'setPendingMasterUndo', 'setTimeout', 'showQuestion', 'showToast', 'startReviewTimer', 'syncAnsweredFlags', 'syncReviewSessionDay'],
  NextGroup: ['clearMasterUndo', 'getCurrentGroupIdx', 'getData', 'getTodayRemainingCount', 'isFlowCurrent', 'isPageAlive', 'logError', 'nextFlowSeq', 'remoteBatchController', 'retryGroupController', 'setData', 'showToast', 'syncReviewSessionDay'],
  NextRetryGroup: ['getGroups', 'getSession', 'setData', 'showQuestion', 'startReviewTimer', 'syncAnsweredFlags'],
  NextRemoteBatch: ['getBatchSize', 'getCurrentBatchNo', 'getSession', 'getTodayCompletedCount', 'getTodayDueCount', 'getTodayRemainingCount', 'getTotalBatchCount', 'isFlowCurrent', 'isPageAlive', 'normalizeQuestion', 'postNextBatch', 'refreshOverviewStatsSilently', 'restoreDraft', 'setData', 'showQuestion', 'showToast', 'startReviewTimer', 'syncAnsweredFlags'],
  ReviewTimer: ['clearInterval', 'createRequestId', 'formatElapsed', 'getSession', 'getTimerId', 'isPageAlive', 'monotonicNow', 'serverNow', 'setData', 'setInterval', 'setTimerId'],
  ReviewSession: ['getSession', 'setData'],
  StartBatch: ['buildOptionList', 'checkRenderInvariant', 'checkSetDataSize', 'computeAnsweredCount', 'enrichBlankOptionGroups', 'enrichQuestion', 'getBatchSize', 'getBlankOptionGroups', 'getData', 'getSession', 'getTodayRemainingCount', 'getTotalBatchCount', 'isContinuing', 'isFlowCurrent', 'isPageAlive', 'isStarting', 'loadOverview', 'logError', 'nextFlowSeq', 'normalizeQuestion', 'postNextBatch', 'recordRenderTrace', 'restoreDraft', 'setData', 'showToast', 'startReviewTimer', 'syncAnsweredFlags', 'updateRunnerFields'],
  NavBack: ['clearMasterUndo', 'clearReviewActivity', 'clearReviewTimer', 'closeBackGuard', 'getCurrentPages', 'getPhase', 'isExitConfirmPending', 'isSubmittingGroup', 'logWarn', 'navigateBack', 'reLaunch', 'restoreBackGuard', 'setExitConfirmPending', 'showConfirm'],
  ReviewSelfHeal: ['enrichQuestion', 'getCurrentIndex', 'getCurrentQuestion', 'getGroupQuestions', 'setData', 'setSafeModeActive', 'showQuestion'],
  GroupSubmitFlow: ['applyResult', 'begin', 'buildTimingSession', 'confirm', 'enrichForResult', 'failureNeedsRefresh', 'getGroupQuestions', 'getRequestId', 'isPageAlive', 'isQuestionAnswered', 'logError', 'request', 'setSubmitting', 'showResultFailureToast'],
  GroupSubmitEntry: ['clearMasterUndo', 'computeAnsweredCount', 'confirmController', 'getData', 'getSession', 'isConfirmPending', 'isMasterUndoInFlight', 'isPageAlive', 'setSubmitting', 'showToast', 'syncReviewSessionDay'],
  GroupSubmitRequest: ['isPageAlive', 'postGrade', 'setSubmitting', 'showToast'],
  GroupSubmitResult: ['clearSubmittedDraft', 'getCurrentGroupIdx', 'getGroups', 'getSession', 'getTodayCompletedCount', 'getTodayDueCount', 'isGuestMode', 'markHomeGrowthRefresh', 'openResultUrl', 'pauseTimer', 'setData', 'showToast', 'writeResultCache'],
}

const BUILDERS = {
  ReviewDraft: buildReviewDraftPageCapabilities,
  AnswerInteraction: buildAnswerInteractionPageCapabilities,
  QuestionDisplay: buildQuestionDisplayPageCapabilities,
  QuestionEnrichment: buildQuestionEnrichmentPageCapabilities,
  RenderSafety: buildRenderSafetyPageCapabilities,
  OverviewVM: buildOverviewVMPageCapabilities,
  BatchSizeSheet: buildBatchSizeSheetPageCapabilities,
  OverviewLoad: buildOverviewLoadPageCapabilities,
  ReviewDaySync: buildReviewDaySyncPageCapabilities,
  OverviewSync: buildOverviewSyncPageCapabilities,
  ReviewSession: buildReviewSessionPageCapabilities,
  StartBatch: buildStartBatchPageCapabilities,
  NavBack: buildNavBackPageCapabilities,
  ReviewSelfHeal: buildReviewSelfHealPageCapabilities,
  GroupSubmitFlow: buildGroupSubmitFlowPageCapabilities,
  GroupSubmitEntry: buildGroupSubmitEntryPageCapabilities,
  GroupSubmitRequest: buildGroupSubmitRequestPageCapabilities,
  GroupSubmitResult: buildGroupSubmitResultPageCapabilities,
  ReviewMaster: buildReviewMasterPageCapabilities,
  NextGroup: buildNextGroupPageCapabilities,
  NextRetryGroup: buildNextRetryGroupPageCapabilities,
  NextRemoteBatch: buildNextRemoteBatchPageCapabilities,
  ReviewTimer: buildReviewTimerPageCapabilities,
}

function recordingPage() {
  const calls = []
  const page = {
    data: {
      phase: 'reviewing',
      groupQuestions: [{ schedule_id: 1 }],
      currentQuestion: { schedule_id: 1 },
      currentGroupIdx: 0,
      groups: [],
      todayRemainingCount: 3,
      todayDueCount: 5,
      todayCompletedCount: 2,
      totalBatchCount: 1,
      currentBatchNo: 0,
      reviewBatchSize: 10,
      isStarting: false,
      isContinuing: false,
      submittingGroup: false,
    },
    _alive: true,
    _reviewSession: { answers: {}, allQuestions: [], taskDate: '2026-10-29' },
    setData: (...args) => calls.push(['setData', ...args]),
    _createReviewSession: () => ({ taskDate: '2026-10-29', answers: {} }),
    _clearMasterUndo: (...args) => calls.push(['clearMasterUndo', ...args]),
    _syncReviewSessionDayIfNeeded: (...args) => calls.push(['syncDay', ...args]),
    _syncAnsweredFlags: (...args) => calls.push(['syncAnsweredFlags', ...args]),
    _showQuestion: (...args) => calls.push(['showQuestion', ...args]),
    _reviewMonotonicNow: () => 1234,
    _reviewServerNow: () => 4321,
    _nextRetryGroupController: () => ({ retry: () => 'retry' }),
    _nextRemoteBatchController: () => ({ next: () => 'next-remote' }),
  }
  return { page, calls }
}

function deps(extra = {}) {
  return {
    api: {
      post: async () => ({ results: [] }),
      createRequestId: () => 'req_1',
    },
    storage: {
      KEYS: { USER: 'user' },
      get: key => `stored:${key}`,
      set: () => {},
      remove: () => {},
    },
    config: { DEV: false },
    ...extra,
  }
}

test('every review-today page adapter exposes the frozen controller port set', () => {
  for (const [name, build] of Object.entries(BUILDERS)) {
    const { page } = recordingPage()
    const capabilities = build(page, deps())
    assert.deepEqual(Object.keys(capabilities).sort(), EXPECTED_PORTS[name], name)
  }
})

test('draft adapter reads and writes through the injected storage module', () => {
  const { page } = recordingPage()
  const writes = []
  const capabilities = buildReviewDraftPageCapabilities(page, {
    storage: {
      KEYS: { USER: 'user' },
      get: key => (key === 'user' ? { id: 7 } : null),
      set: (key, value) => writes.push([key, value]),
      remove: key => writes.push(['remove', key]),
    },
  })
  assert.equal(capabilities.getDraftKey(), 'review_today_draft_v1:7:2026-10-29')
  capabilities.writeStorage('k', { a: 1 })
  capabilities.removeStorage('k')
  assert.deepEqual(writes, [['k', { a: 1 }], ['remove', 'k']])
  assert.equal(capabilities.getSession(), page._reviewSession)
  assert.equal(capabilities.getPhase(), 'reviewing')
})

test('api-backed ports use the page-injected api module, not a module-level import', async () => {
  const { page } = recordingPage()
  const posted = []
  const requestAdapter = buildGroupSubmitRequestPageCapabilities(page, {
    api: { post: async (url, payload) => { posted.push([url, payload]); return { results: [] } } },
  })
  await requestAdapter.postGrade({ reviews: [] })
  assert.deepEqual(posted, [['/review/grade-batch', { reviews: [] }]])

  const timerAdapter = buildReviewTimerPageCapabilities(page, {
    api: { createRequestId: () => 'req_9' },
    _reviewMonotonicNow: () => 55,
    _reviewServerNow: () => 66,
  })
  assert.equal(timerAdapter.monotonicNow(), 55)
  assert.equal(timerAdapter.serverNow(), 66)
  assert.equal(timerAdapter.createRequestId(), 'req_9')
  assert.equal(timerAdapter.formatElapsed(65), '01:05')
})

test('controller ports stay delegated to the page helpers', () => {
  const { page } = recordingPage()
  const flow = buildGroupSubmitFlowPageCapabilities(page, deps())
  assert.equal(flow.failureNeedsRefresh({ success: false, refresh_required: true }), true)
  assert.equal(flow.failureNeedsRefresh({ success: true }), false)
  assert.equal(flow.getGroupQuestions(), page.data.groupQuestions)

  const overviewSync = buildOverviewSyncPageCapabilities(page, deps())
  assert.equal(overviewSync.getTodayDueCount(), 5)
  assert.equal(overviewSync.getPhase(), 'reviewing')
})

test('completed review results mark home growth data for a fresh refresh', () => {
  const { page } = recordingPage()
  const result = buildGroupSubmitResultPageCapabilities(page, deps())
  const app = { globalData: {} }
  const originalGetApp = global.getApp
  global.getApp = () => app
  try {
    result.markHomeGrowthRefresh()
  } finally {
    if (originalGetApp === undefined) delete global.getApp
    else global.getApp = originalGetApp
  }
  assert.equal(typeof app.globalData.homeGrowthRefreshAfterReview, 'number')
  assert.ok(app.globalData.homeGrowthRefreshAfterReview > 0)
})

test('group reports preserve the review page and failed navigation cannot trigger a continuation', () => {
  const { page } = recordingPage()
  const result = buildGroupSubmitResultPageCapabilities(page, deps())
  const calls = []
  const oldWx = global.wx
  global.wx = {
    navigateTo: options => calls.push(['push', options]),
    redirectTo: options => calls.push(['replace', options]),
    showToast: options => calls.push(['toast', options]),
  }
  try {
    let failed = false
    result.openResultUrl('/report', true, () => { failed = true })
    assert.equal(calls[0][0], 'push')
    assert.equal(page._reviewResultPending, true)
    calls[0][1].fail()
    assert.equal(page._reviewResultPending, false)
    assert.equal(failed, true)
    assert.equal(calls[1][0], 'toast')
    failed = false
    result.openResultUrl('/final-report', false, () => { failed = true })
    assert.equal(calls[2][0], 'replace')
    calls[2][1].fail()
    assert.equal(calls[3][0], 'push')
    assert.equal(page._reviewResultPending, true)
    calls[3][1].fail()
    assert.equal(page._reviewResultPending, false)
    assert.equal(failed, true)
  } finally {
    global.wx = oldWx
  }
})

test('nav-back exit confirm uses the shared dialog selector and degrades to a toast', async () => {
  const { page } = recordingPage()
  const selectors = []
  const dialogs = []
  page.selectComponent = selector => {
    selectors.push(selector)
    return { show: options => { dialogs.push(options); return Promise.resolve(true) } }
  }
  const navBack = buildNavBackPageCapabilities(page, deps())
  assert.equal(await navBack.showConfirm({ title: 'x' }), true)
  assert.deepEqual(selectors, ['#submitConfirm'])
  assert.deepEqual(dialogs, [{ title: 'x' }])
  assert.equal(navBack.isExitConfirmPending(), false)
  navBack.setExitConfirmPending(true)
  assert.equal(navBack.isExitConfirmPending(), true)
  navBack.setExitConfirmPending(false)
  const released = []
  navBack.closeBackGuard(() => released.push('go'))
  assert.deepEqual(selectors, ['#submitConfirm', '#rootBackGuard'])
  assert.deepEqual(released, ['go'])

  const { page: missingPage } = recordingPage()
  const toasts = []
  global.wx = { showToast: options => toasts.push(options) }
  try {
    missingPage.selectComponent = () => null
    const missing = buildNavBackPageCapabilities(missingPage, deps())
    assert.equal(await missing.showConfirm({}), false)
    assert.equal(toasts.length, 1)
    const missingReleased = []
    missing.closeBackGuard(() => missingReleased.push('go'))
    assert.deepEqual(missingReleased, ['go'])
  } finally {
    delete global.wx
  }
})

test('review-today registers the confirm component the exit prompt selects', () => {
  const config = JSON.parse(fs.readFileSync(
    path.join(root, 'subpackages/study/review-today/review-today.json'), 'utf8'))
  assert.equal(
    config.usingComponents['submit-confirm'],
    '/components/submit-confirm/submit-confirm'
  )
})

test('batch estimates stay inside the picker, including long and partial batches', () => {
  const template = fs.readFileSync(
    path.join(root, 'subpackages/study/review-today/review-today.wxml'), 'utf8')
  const script = template.match(/<wxs module="batch">([\s\S]*?)<\/wxs>/)
  assert.ok(script)
  const module = { exports: {} }
  require('node:vm').runInNewContext(script[1], { module, Math })
  assert.equal(module.exports.count(0, 10), 0)
  assert.equal(module.exports.count(18, 10), 2)
  assert.equal(module.exports.count(20, 5), 4)
  assert.equal(module.exports.count(8, 10), 1)
  assert.equal(module.exports.count(10000, 10), 1000)
  assert.equal(module.exports.preview(14, 10, 7), '本组 10 道 · 约 5 分钟')
  assert.equal(module.exports.preview(14, 5, 7), '本组 5 道 · 约 3 分钟')
  assert.equal(module.exports.preview(4, 10, 2), '本组 4 道 · 约 2 分钟')
  const [overview, picker] = template.split('label="每组题数"')
  assert.ok(!overview.includes('batch.count('))
  assert.ok(picker.includes('batch.count(todayRemainingCount, item)'))
})

test('review-today.wxml renders zero budget notes and keeps the continue action reachable', () => {
  const template = fs.readFileSync(
    path.join(root, 'subpackages/study/review-today/review-today.wxml'), 'utf8')
  assert.ok(template.includes('wx:if="{{beyondRecommendedCount > 0}}"'))
  assert.ok(template.includes('今日建议先做 {{recommendedTodayCount}} 道，其余 {{beyondRecommendedCount}} 道可继续领取'))
  assert.ok(template.includes('disabled="{{todayRemainingCount <= 0 || isStarting || isContinuing}}"'))
  assert.ok(!template.includes('recommendedTodayCount > 0'))
  assert.ok(template.includes("todayCompletedCount > 0 ? '今日复习已完成'"))
})

function compiledTemplate(route) {
  const context = { window: { __webview_engine_version__: 0.02 }, console }
  require('node:vm').runInNewContext(fs.readFileSync(process.argv[2], 'utf8'), context)
  return context.$gwx(route)
}

function nodes(node) {
  return [node, ...(node.children || []).flatMap(child =>
    child && typeof child === 'object' ? nodes(child) : [])]
}

if (process.argv[2]) test('only the quiz and root page intercept native back after a report', () => {
  const render = compiledTemplate('subpackages/study/review-today/review-today.wxml')
  for (const phase of ['reviewing', 'group-result', 'overview', 'empty']) {
    for (const isRootPage of [true, false]) {
      const all = nodes(render({ phase, isRootPage, todayCompletedCount: 19, groupQuestions: [] }))
      const guards = all.filter(node => node.tag === 'wx-root-back-guard')
      assert.equal(guards.length, isRootPage || phase === 'reviewing' ? 1 : 0)
      assert.equal(all.find(node => node.tag === 'wx-premium-nav').attr['bind:back'], 'onNavBack')
    }
  }
})

if (process.argv[2]) test('overview explains the soft budget without hiding remaining tasks', () => {
  const render = compiledTemplate('subpackages/study/review-today/review-today.wxml')
  const all = nodes(render({
    phase: 'overview',
    todayDueCount: 42,
    todayRemainingCount: 42,
    recommendedTodayCount: 30,
    beyondRecommendedCount: 12,
    todayCompletedCount: 0,
    todayNewDueCount: 10,
    todayOverdueCount: 32,
    reviewBatchSize: 10,
    estimatedMinutes: 21,
    examSummaryText: '距目标考期 10 天 · 考前冲刺',
    isStarting: false,
    isContinuing: false,
  }))
  const text = all.flatMap(node => node.children || []).flat(Infinity).join(' ')

  assert.ok(text.includes('今日建议先做'))
  assert.ok(text.includes('其余'))
  assert.ok(text.includes('距目标考期 10 天'))
  assert.equal(all.find(node => node.tag === 'button' && node.attr.bindtap === 'startTodayReview').attr.disabled, false)
})

if (process.argv[2]) test('overview shows zero recommendation and keeps overflow tasks reachable', () => {
  const render = compiledTemplate('subpackages/study/review-today/review-today.wxml')
  const all = nodes(render({
    phase: 'overview',
    todayDueCount: 50,
    todayRemainingCount: 5,
    todayCompletedCount: 45,
    recommendedTodayCount: 0,
    beyondRecommendedCount: 5,
    todayNewDueCount: 0,
    todayOverdueCount: 5,
    reviewBatchSize: 10,
    estimatedMinutes: 3,
    examSummaryText: '',
    isStarting: false,
    isContinuing: false,
  }))
  const text = all.flatMap(node => node.children || []).flat(Infinity).join(' ')

  assert.ok(text.includes('今日建议先做 0 道'))
  assert.ok(text.includes('其余 5 道'))
  assert.equal(all.find(node => node.tag === 'button' && node.attr.bindtap === 'startTodayReview').attr.disabled, false)
})

if (process.argv[2]) test('completed overiew keeps the completion state without leftover recommendations', () => {
  const render = compiledTemplate('subpackages/study/review-today/review-today.wxml')
  const all = nodes(render({
    phase: 'empty',
    guestMode: false,
    todayDueCount: 50,
    todayRemainingCount: 0,
    todayCompletedCount: 50,
    recommendedTodayCount: 0,
    beyondRecommendedCount: 0,
    batch: { preview: () => '' },
    reviewBatchSize: 10,
  }))
  const text = all.flatMap(node => node.children || []).flat(Infinity).join(' ')

  assert.ok(text.includes('今日复习已完成'))
  assert.ok(text.includes('50'))
  assert.ok(!text.includes('今日建议先做'))
})

if (process.argv[2]) test('home only offers daily review while questions remain, even when recommendations rotate', () => {
  const render = compiledTemplate('pages/home/home.wxml')
  for (const primaryTaskType of ['review', 'practice']) {
    for (const pending of [0, 7]) {
      for (const hubTasks of [[], [{ key: 'due', route: 'review_today', title: '今日复习' }]]) {
        const all = nodes(render({
          primaryTaskType, studyHubAvailable: true, hubTasks, _animDueReviewCount: pending,
          guestMode: false, badgeList: [], subjectMastery: [],
        }))
        const tasks = all.filter(node => ['goReview', 'startPrimaryTask', 'openHubTask'].includes(node.attr?.bindtap))
        const review = tasks.filter(task => nodes(task).some(child => child.children?.includes('今日复习')))
        assert.equal(review.length, pending ? 1 : 0)
        if (!pending) assert.ok(!tasks.some(task => task.attr.bindtap === 'goReview'))
        if (!pending && primaryTaskType === 'review') assert.ok(!tasks.some(task => task.attr.bindtap === 'startPrimaryTask'))
        if (pending && primaryTaskType !== 'review') assert.equal(review[0].attr.bindtap, 'goReview')
        assert.ok(!tasks.some(task => task.attr['data-task-key'] === 'due'))
      }
    }
  }
})
