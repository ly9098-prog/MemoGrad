const { KF, reviewFailureNeedsRefresh } = require('./review-runner-support')
const adapter = require('../../utils/question-runner-adapter')
const { createGroupSubmitConfirmController } = require('./submit-confirm-controller')
const { createReviewStateWriter } = require('./review-active-state')
const { createSubmitConfirmPort } = require('./submit-confirm-page-adapter')

function buildGroupSubmitFlowPageCapabilities(page, deps) {
  return {
      getGroupQuestions: () => page.data.groupQuestions,
      confirm: groupQuestions => page._groupSubmitEntryController().confirm(groupQuestions),
      begin: groupQuestions => page._groupSubmitEntryController().begin(groupQuestions),
      request: input => page._groupSubmitRequestController().submit(input),
      isQuestionAnswered: (q, a) => adapter.isQuestionAnswered(q, a, KF),
      getRequestId: q => page._getReviewRequestId(q),
      buildTimingSession: () => page._buildReviewTimingSession(),
      enrichForResult: q => page._enrichForResult(q),
      failureNeedsRefresh: reviewFailureNeedsRefresh,
      applyResult: input => {
        if (page.data.phase === 'reviewing') return page._groupSubmitResultController().apply(input)
        // An exit during grading still consumes confirmed drafts, without reopening the report.
        page._clearSubmittedReviewDraft(input.groupQuestions, input.groupResults)
      },
      isPageAlive: () => page._alive,
      logError: (...args) => console.error(...args),
      showResultFailureToast: () => wx.showToast({ title: '提交失败，请重试', icon: 'none' }),
      setSubmitting: value => page.setData({ submittingGroup: value }),
  }
}

function buildGroupSubmitEntryPageCapabilities(page, deps) {
  const submitConfirm = createSubmitConfirmPort(page)
  return {
      getData: () => page.data,
      getSession: () => page._reviewSession,
      isConfirmPending: submitConfirm.isPending,
      isMasterUndoInFlight: () => page._masterUndoInFlight,
      isPageAlive: () => page._alive,
      computeAnsweredCount: (questions, answers) => adapter.computeAnsweredCount(questions, answers, KF),
      confirmController: page._groupSubmitConfirmController || (
        page._groupSubmitConfirmController = createGroupSubmitConfirmController({
          getConfirm: () => submitConfirm,
          setPending: submitConfirm.setPending,
          isPageAlive: () => page._alive,
          getPhase: () => page.data.phase,
          findUnansweredIndex: () => page.data.groupQuestions.findIndex(q => !adapter.isQuestionAnswered(q, page._reviewSession.answers, KF)),
          showQuestion: index => page._showQuestion(index),
        })
      ),
      showToast: options => wx.showToast(options),
      clearMasterUndo: () => page._clearMasterUndo(),
      setSubmitting: value => page.setData({ submittingGroup: value }),
      syncReviewSessionDay: () => page._syncReviewSessionDayIfNeeded(),
  }
}

function buildGroupSubmitRequestPageCapabilities(page, deps) {
  const { api } = deps
  return {
      postGrade: payload => api.post('/review/grade-batch', payload),
      showToast: options => wx.showToast(options),
      setSubmitting: value => page.setData({ submittingGroup: value }),
      isPageAlive: () => page._alive,
  }
}

function buildGroupSubmitResultPageCapabilities(page, deps) {
  return {
      getGroups: () => page.data.groups,
      getSession: () => page._reviewSession,
      getTodayDueCount: () => page.data.todayDueCount,
      getTodayCompletedCount: () => page.data.todayCompletedCount,
      getCurrentGroupIdx: () => page.data.currentGroupIdx,
      clearSubmittedDraft: (questions, results) => page._clearSubmittedReviewDraft(questions, results),
      showToast: options => wx.showToast(options),
      pauseTimer: () => page._pauseReviewTimer(),
      setData: createReviewStateWriter(page),
      writeResultCache: payload => wx.setStorageSync('lastPracticeResult', payload),
      openResultUrl: (url, continueReview, failed) => {
        const navigate = () => {
          page._reviewResultPending = true
          page._continueFromReport = false
          wx.navigateTo({
            url,
            events: {
              reviewReturn: startNext => { page._continueFromReport = startNext === true },
            },
            fail: () => {
              page._reviewResultPending = false
              failed()
              wx.showToast({ title: '结果页打开失败，请重试打开', icon: 'none' })
            },
          })
        }
        if (!continueReview) return wx.redirectTo({ url, fail: navigate })
        navigate()
      },
      markHomeGrowthRefresh: () => {
        const app = typeof getApp === 'function' ? getApp() : null
        if (!app) return
        app.globalData = app.globalData || {}
        app.globalData.homeGrowthRefreshAfterReview = Date.now()
      },
      isGuestMode: () => Boolean(page._guestMode),
  }
}

module.exports = {
  buildGroupSubmitFlowPageCapabilities,
  buildGroupSubmitEntryPageCapabilities,
  buildGroupSubmitRequestPageCapabilities,
  buildGroupSubmitResultPageCapabilities,
}
