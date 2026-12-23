const { toNonNegativeInt } = require('./growth-mastery')
const growthView = require('./growth-view')

function buildGrowthSnapshot(options = {}) {
  const overview = options.overview || {}
  const hub = options.hub || null
  const effectiveSubjectStats = Array.isArray(options.dashboardSubjectStats)
    ? options.dashboardSubjectStats
    : (Array.isArray(options.lastDashboardSubjectStats) ? options.lastDashboardSubjectStats : [])
  const streakDays = toNonNegativeInt(overview.consecutive_days)
  const hubTodayQuestions = hub && hub.scope_ready !== false ? hub.today_question_count : null
  const todayGoalDone = toNonNegativeInt(
    hubTodayQuestions != null ? hubTodayQuestions : overview.today_questions,
  )
  const totalQuestions = toNonNegativeInt(overview.total_questions)
  const hubReviewRemaining = hub && hub.review ? hub.review.remaining_count : null
  const dueReviewCount = toNonNegativeInt(
    hubReviewRemaining != null ? hubReviewRemaining : overview.due_review_count,
  )
  const todayGoalTotal = options.todayGoalTotal
  const levelProgress = Math.min(100, Math.round((todayGoalDone / todayGoalTotal) * 100))
  const hubDisplay = growthView.getHubDisplaySnapshot({
    hub,
    dashboardSubjectStats: effectiveSubjectStats,
  })
  // An omitted plan is still in flight. An explicit null resets its fields.
  const planDisplay = options.plan === undefined ? {} : growthView.getStudyPlanDisplaySnapshot(options.plan)
  const strategySnapshot = growthView.getStrategyPrimaryTaskSnapshot({
    studyStrategy: options.studyStrategy,
    hub,
    dueReviewCount,
    subjectMastery: hubDisplay.subjectMastery,
  })
  // Keep the promoted recommendation out of the two supporting rows.
  if (strategySnapshot && strategySnapshot.primaryTaskKey && hubDisplay.studyHubAvailable) {
    hubDisplay.hubTasks = hubDisplay.hubTasks.map(task => task.key === strategySnapshot.primaryTaskKey
      ? growthView.buildHubTaskDisplay(hub.primary_task)
      : task)
  }
  const primary = strategySnapshot || (hubDisplay.studyHubAvailable
    ? growthView.primaryTaskDetails(hub.primary_task)
    : growthView.getPrimaryTaskSnapshot({ todayGoalDone, todayGoalTotal, dueReviewCount }))
  const growth = options.growth
  return {
    snapshot: {
      studyLevel: growth ? growth.level_title || 'Lv1 起步' : growthView.getStudyLevel(totalQuestions),
      todayGoalTotal,
      _animDueReviewCount: dueReviewCount,
      ...primary,
      ...hubDisplay,
      ...planDisplay,
      dailyBoostText: (growth && growth.daily_boost) || growthView.getDailyBoostText({
        todayGoalDone,
        todayGoalTotal,
        streakDays,
      }),
    },
    targets: { streakDays, todayGoalDone, levelProgress, dueReviewCount },
  }
}

function getGrowthFallback(options = {}) {
  const { snapshot } = buildGrowthSnapshot({ todayGoalTotal: options.todayGoalTotal, plan: null })
  return { ...snapshot, _animStreakSegments: [], _animDueReviewSegments: [] }
}

module.exports = {
  buildGrowthSnapshot,
  getGrowthFallback,
}
