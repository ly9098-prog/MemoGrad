function normalizeReviewBatchSize(value, options) {
  var num = Number(value)
  if (isNaN(num) || num <= 0) return options.defaultBatchSize
  for (var i = 0; i < options.batchSizeOptions.length; i++) {
    if (num === options.batchSizeOptions[i]) return num
  }
  return options.defaultBatchSize
}

function createOverviewVMController(options) {
  return {
    buildVM(overview) {
      return buildOverviewVM(options, overview)
    },
  }
}

function buildExamSummary(overview) {
  const examPhase = overview.exam_phase || 'unconfigured'
  const daysToExam =
    overview.days_to_exam == null ? null : Number(overview.days_to_exam)
  const examPhaseLabels = {
    foundation: '基础阶段',
    steady: '稳态推进',
    sprint: '考前冲刺',
    expired: '考期已过',
  }
  let examSummaryText = '未设置目标考期'
  if (examPhase === 'expired') {
    examSummaryText = '考期已过 · 已回退默认预算'
  } else if (daysToExam != null) {
    examSummaryText = `距目标考期 ${daysToExam} 天 · ${examPhaseLabels[examPhase] || '复习计划'}`
  }
  return { examPhase, daysToExam, examSummaryText }
}

function buildTodayAdvice(overdue, remaining, completed) {
  if (overdue > 0) {
    return `先完成 ${overdue} 道逾期题，把最容易遗忘的内容拉回来。`
  }
  if (remaining <= 5) {
    return `只剩 ${remaining} 道，适合一次完成今天的记忆任务。`
  }
  if (completed > 0) {
    return `已经完成 ${completed} 道，继续一组就能保持复习节奏。`
  }
  return '按当前节奏完成一组，今天的复习就会更轻松。'
}

function resolveReviewBatchSize(options, overview) {
  const batchSize = normalizeReviewBatchSize(Number(overview.batch_size || 10), {
    batchSizeOptions: options.getBatchSizeOptions(),
    defaultBatchSize: options.getDefaultBatchSize(),
  })
  if (options.isUserBatchSizeSelected()) {
    return options.getCurrentUserBatchSize()
  }
  return batchSize
}

function buildOverviewVM(options, overview) {
  const due = Number(overview.today_due_count || 0)
  const completed = Number(overview.today_completed_count || 0)
  const remaining = Number(overview.today_remaining_count || 0)
  const progress = due > 0 ? Math.round((completed / due) * 100) : 0
  const overdue = Number(overview.today_overdue_count || 0)
  const recommended = Math.min(
    remaining,
    Math.max(0, Number(overview.recommended_today_count ?? 40)),
  )
  const { examPhase, daysToExam, examSummaryText } = buildExamSummary(overview)
  const todayAdviceText = buildTodayAdvice(overdue, remaining, completed)
  const batchSize = resolveReviewBatchSize(options, overview)
  return {
    todayDueCount: due,
    todayCompletedCount: completed,
    todayRemainingCount: remaining,
    todayOverdueCount: overdue,
    todayNewDueCount: Number(overview.today_new_due_count || 0),
    estimatedMinutes: Number(overview.estimated_minutes || Math.ceil(remaining * 0.5)),
    recommendedTodayCount: recommended,
    beyondRecommendedCount: Math.max(
      0,
      Number(overview.beyond_recommended_count ?? remaining - recommended),
    ),
    examPhase,
    daysToExam,
    examSummaryText,
    priorityNote: overview.priority_note || '',
    planExpired: overview.plan_expired === true,
    reviewBatchSize: batchSize,
    currentBatchNo: Number(overview.current_batch_no || 0),
    totalBatchCount: Number(overview.total_batch_count || 0),
    remainingBatchCount: Number(overview.remaining_batch_count || 0),
    todayProgressPercent: Math.min(100, Math.max(0, progress)),
    todayAdviceText,
  }
}

module.exports = {
  createOverviewVMController,
}
