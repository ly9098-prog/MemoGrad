const assert = require('node:assert/strict')
const { test } = require('node:test')
const {
  createGroupSubmitResultController,
} = require('../subpackages/study/review-today/utils/submit-result-controller')

function createHarness(overrides = {}) {
  const state = {
    data: {
      groups: [],
      todayDueCount: 6,
      todayCompletedCount: 1,
      currentGroupIdx: 0,
    },
    session: {
      allGroupResults: [],
      todayTaskTotalCount: 6,
      completedBeforeSession: 0,
      timerElapsedMs: 0,
      reviewTotalElapsedMs: 0,
    },
    clearedDrafts: [],
    toasts: [],
    paused: false,
    setPatches: [],
    cachedResults: [],
    resultUrls: [],
    homeRefreshMarks: 0,
  }
  const controller = createGroupSubmitResultController({
    getGroups: () => state.data.groups,
    getSession: () => state.session,
    getTodayDueCount: () => state.data.todayDueCount,
    getTodayCompletedCount: () => state.data.todayCompletedCount,
    getCurrentGroupIdx: () => state.data.currentGroupIdx,
    clearSubmittedDraft: (questions, results) => { state.clearedDrafts.push({ questions, results }) },
    showToast: options => { state.toasts.push(options) },
    pauseTimer: () => { state.paused = true },
    setData: patch => { state.setPatches.push(patch); Object.assign(state.data, patch) },
    isGuestMode: () => false,
    writeResultCache: payload => { state.cachedResults.push(payload) },
    openResultUrl: (url, continueReview) => { state.resultUrls.push({ url, continueReview }) },
    markHomeGrowthRefresh: () => { state.homeRefreshMarks += 1 },
    ...overrides,
  })
  return { controller, state }
}

const question = { schedule_id: 1 }
const groupResults = [{
  schedule_id: 1,
  wasSubmitted: true,
  isCorrect: true,
  submitFailed: false,
  refreshRequired: false,
}]

test('clears confirmed drafts, updates session, and writes result view', () => {
  const { controller, state } = createHarness()
  const outcome = controller.apply({ groupQuestions: [question], groupResults })

  assert.deepEqual(state.clearedDrafts, [{ questions: [question], results: groupResults }])
  assert.deepEqual(state.toasts, [])
  assert.equal(state.paused, true)
  assert.equal(state.session.totalCorrect, 1)
  assert.equal(state.session.totalCompleted, 1)
  assert.equal(state.setPatches.length, 2)
  assert.equal(state.data.phase, 'group-result')
  assert.equal(state.data.submittingGroup, false)
  assert.equal(state.data.resultContinueError, false)
  assert.equal(state.data.todayRemainingCount, 5)
  assert.equal(outcome.view.todayRemainingCount, 5)
  assert.equal(state.cachedResults.length, 1)
  assert.equal(state.cachedResults[0].total, 1)
  assert.equal(state.cachedResults[0].review_remaining_count, 5)
  assert.equal(state.resultUrls.length, 1)
  assert.match(state.resultUrls[0].url, /^\/subpackages\/study\/practice-result\/index\?/)
  assert.equal(state.resultUrls[0].continueReview, true)
})

test('shows submission failure feedback and opens the shared result', () => {
  const { controller, state } = createHarness()
  const failed = [{
    schedule_id: 1,
    wasSubmitted: false,
    isCorrect: false,
    submitFailed: true,
    refreshRequired: true,
  }]
  state.data.todayDueCount = 1
  state.data.todayCompletedCount = 0
  state.session.todayTaskTotalCount = 1

  controller.apply({ groupQuestions: [question], groupResults: failed })

  assert.deepEqual(state.toasts, [{ title: '1 题任务已更新，将重新获取', icon: 'none' }])
  assert.equal(state.data.todayRemainingCount, 1)

  state.data.todayDueCount = 0
  state.session.todayTaskTotalCount = 0
  state.session.timerElapsedMs = 75000
  controller.apply({ groupQuestions: [question], groupResults: [] })
  assert.equal(state.cachedResults.length, 2)
  assert.equal(state.cachedResults.at(-1).partial, 1)
  assert.equal(state.resultUrls.length, 2)
  assert.match(state.resultUrls.at(-1).url, /source=review_today/)
  assert.equal(state.resultUrls.at(-1).continueReview, false)
  assert.equal(state.homeRefreshMarks, 2)
  assert.equal(state.cachedResults.at(-1).duration, 75)
})

test('final review result aggregates every group completed in the session', () => {
  const { controller, state } = createHarness()
  state.data.todayDueCount = 2
  state.session.todayTaskTotalCount = 2
  state.session.completedBeforeSession = 0
  const firstQuestion = {
    schedule_id: 1,
    question_id: 101,
    question_version_id: 11,
    occurrence_seq: 0,
    content: { text: '第一组题' },
  }
  const secondQuestion = {
    schedule_id: 2,
    question_id: 102,
    question_version_id: 12,
    occurrence_seq: 0,
    content: { text: '第二组题' },
  }

  state.session.timerElapsedMs = 30000
  controller.apply({
    groupQuestions: [firstQuestion],
    groupResults: [{
      ...firstQuestion,
      wasSubmitted: true,
      isCorrect: true,
      userAnswer: 'A',
      correctAnswer: 'A',
    }],
  })
  state.session.timerElapsedMs = 0
  state.data.currentGroupIdx = 1
  state.session.allQuestions = [secondQuestion]
  state.session.timerElapsedMs = 45000
  controller.apply({
    groupQuestions: [secondQuestion],
    groupResults: [{
      ...secondQuestion,
      wasSubmitted: true,
      isCorrect: false,
      userAnswer: 'B',
      correctAnswer: 'C',
    }],
  })

  assert.equal(state.cachedResults[0].total, 1, 'intermediate report covers the submitted group')
  assert.equal(state.cachedResults[0].duration, 30)
  const payload = state.cachedResults.at(-1)
  assert.equal(payload.total, 2)
  assert.equal(payload.correct, 1)
  assert.equal(payload.wrong, 1)
  assert.deepEqual(payload.results.map(item => item.question_id), [101, 102])
  assert.deepEqual(payload.questions.map(item => item.id), [101, 102])
  assert.equal(payload.questions[0].stem, '第一组题')
  assert.equal(payload.questions[1].stem, '第二组题')
  assert.equal(payload.subject_name, '今日复习')
  assert.equal(payload._source, 'review_today')
  assert.equal(payload.duration, 75)
  assert.equal(state.session.reviewTotalElapsedMs, 75000)
})

test('partial submissions open a shared group report while preserving retry work', () => {
  const { controller, state } = createHarness()
  controller.apply({ groupQuestions: [question], groupResults: [{
    ...groupResults[0], wasSubmitted: false, submitFailed: true, retryable: true,
  }] })
  assert.equal(state.cachedResults[0].partial, 1)
  assert.equal(state.cachedResults[0].wrong, 0)
  assert.deepEqual(state.data.groups, [[question]])
  assert.equal(state.resultUrls[0].continueReview, true)
})

test('storage failure keeps the local continuation available without resubmitting', () => {
  const { controller, state } = createHarness({ writeResultCache() { throw new Error('full') } })
  controller.apply({ groupQuestions: [question], groupResults })
  assert.equal(state.data.phase, 'group-result')
  assert.equal(state.data.submittingGroup, false)
  assert.equal(state.session.totalCompleted, 1)
  assert.equal(state.resultUrls.length, 0)
  assert.ok(state.toasts.some(toast => /结果/.test(toast.title)))
})

test('guest sessions keep their separate result and storage boundary', () => {
  const { controller, state } = createHarness({ isGuestMode: () => true })
  controller.apply({ groupQuestions: [question], groupResults })
  assert.equal(state.cachedResults.length, 0)
  assert.equal(state.resultUrls.length, 0)
})

test('opening a failed report retries the cached result without applying grading twice', () => {
  let blocked = true
  const { controller, state } = createHarness({
    writeResultCache(payload) { if (blocked) throw new Error('full'); state.cachedResults.push(payload) },
  })
  controller.apply({ groupQuestions: [question], groupResults })
  assert.equal(state.data.resultOpenError, true)
  const completed = state.session.totalCompleted
  blocked = false
  controller.openResult()
  controller.openResult()
  assert.equal(state.data.resultOpenError, false)
  assert.equal(state.session.totalCompleted, completed)
  assert.equal(state.clearedDrafts.length, 1)
  assert.equal(state.resultUrls.length, 1, 'opening is locked until navigation completes or fails')
})

test('navigation failure allows retry and never restores the old result contents', () => {
  const failures = []
  const { controller, state } = createHarness({ openResultUrl: (_url, _continue, failed) => failures.push(failed) })
  controller.apply({ groupQuestions: [question], groupResults })
  failures[0]()
  assert.equal(state.data.resultOpenError, true)
  controller.openResult()
  assert.equal(failures.length, 2)
  assert.equal(state.clearedDrafts.length, 1)
  const fs = require('node:fs'), path = require('node:path')
  const wxml = fs.readFileSync(path.join(__dirname, '../subpackages/study/review-today/review-today.wxml'), 'utf8')
  assert.ok(!wxml.includes('result-celebrate-card'))
  assert.ok(!wxml.includes('完整答题详情'))
  assert.ok(wxml.includes('retrySharedResult'))
})
