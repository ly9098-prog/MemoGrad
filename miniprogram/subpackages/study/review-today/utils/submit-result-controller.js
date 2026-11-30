const { buildGroupOutcome } = require('./group-submission')
const {
  buildReviewResultPayload,
  buildReviewResultUrl,
} = require('./review-result-payload-builder')

function createGroupSubmitResultController(options) {
  return {
    openResult: () => openPracticeResult(options),
    apply(input) {
      const session = options.getSession()
      // Drafts are removed only after the server confirms the immutable occurrence.
      options.clearSubmittedDraft(input.groupQuestions, input.groupResults)
      const outcome = buildGroupOutcome({
        groupResults: input.groupResults,
        groupQuestions: input.groupQuestions,
        groups: options.getGroups(),
        allGroupResults: session.allGroupResults,
        sessionTodayTaskTotalCount: session.todayTaskTotalCount,
        dataTodayDueCount: options.getTodayDueCount(),
        dataTodayCompletedCount: options.getTodayCompletedCount(),
        completedBeforeSession: session.completedBeforeSession,
        currentGroupIdx: options.getCurrentGroupIdx(),
      })
      if (outcome.failureToast) options.showToast({ title: outcome.failureToast, icon: 'none' })
      Object.assign(session, outcome.session)
      options.pauseTimer()
      session.reviewTotalElapsedMs = Math.max(
        0,
        Number(session.reviewTotalElapsedMs || 0)
      ) + Math.max(0, Number(session.timerElapsedMs || 0))
      options.setData({
        phase: 'group-result',
        ...outcome.view,
        groupResults: input.groupResults,
        submittingGroup: false,
        resultContinuing: false,
        resultContinueError: false,
        resultOpenError: false,
      })
      if (!options.isGuestMode()) {
        session.reportOpening = false
        session.pendingReviewReport = createReportPayload(session, input, outcome.view.todayRemainingCount)
        openPracticeResult(options)
      }
      return outcome
    },
  }
}

function createReportPayload(session, input, remainingCount) {
  const continueReview = remainingCount > 0
  return buildReviewResultPayload({
    groupResults: continueReview ? input.groupResults : session.allGroupResults,
    groupQuestions: continueReview ? input.groupQuestions : session.allQuestions,
    durationSec: Math.floor(Number(
      (continueReview ? session.timerElapsedMs : session.reviewTotalElapsedMs) || 0
    ) / 1000),
    reviewSessionOnly: Number(session.completedBeforeSession || 0) > 0,
    remainingCount,
  })
}

function openPracticeResult(options) {
  const session = options.getSession()
  const payload = session.pendingReviewReport
  if (!payload || session.reportOpening) return false
  options.setData({ resultOpenError: false })
  try {
    options.writeResultCache(payload)
  } catch (storageError) {
    options.setData({ resultOpenError: true })
    options.showToast({ title: '结果暂存失败，请重试打开', icon: 'none' })
    return false
  }
  const resultUrl = buildReviewResultUrl(payload)
  if (!resultUrl) { options.setData({ resultOpenError: true }); return false }
  session.reportOpening = true
  options.markHomeGrowthRefresh()
  options.openResultUrl(resultUrl, payload.review_remaining_count > 0, () => {
    session.reportOpening = false
    options.setData({ resultOpenError: true })
  })
  return true
}

module.exports = {
  createGroupSubmitResultController,
}
