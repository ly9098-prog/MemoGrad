const { buildSubjectMastery, toNonNegativeInt } = require('./growth-mastery')

function getStudyPlanDisplaySnapshot(plan) {
  if (!plan || !plan.configured || !plan.plan) {
    return {
      studyPlanConfigured: false,
      planDaysRemaining: 0,
      planPhaseLabel: '',
      planTargetDateText: '',
      planTodayText: '尚未设置长期计划',
      planWeeklyText: '',
      planProgressPercent: 0,
      planPrimaryText: '设置目标日期后，自动组织复习、弱项、新题与真题选择题',
    }
  }
  const countdown = plan.countdown || {}
  const weekly = plan.weekly || {}
  const today = plan.today || {}
  const allocations = Array.isArray(today.allocations) ? today.allocations : []
  const primary = allocations.find(item => item && item.category === today.primary_category) || null
  const targetDate = String(countdown.target_date || plan.plan.target_date || '')
  return {
    studyPlanConfigured: true,
    planDaysRemaining: toNonNegativeInt(countdown.days_remaining),
    planPhaseLabel: String(countdown.phase_label || ''),
    planTargetDateText: targetDate,
    planTodayText: today.is_rest_day
      ? '本周目标已达成，今天建议轻量复盘'
      : `今日 ${toNonNegativeInt(today.completed_minutes)} / ${toNonNegativeInt(today.target_minutes)} 分钟`,
    planWeeklyText: `本周 ${toNonNegativeInt(weekly.active_days)} / ${toNonNegativeInt(weekly.target_days)} 天`,
    planProgressPercent: Math.max(0, Math.min(100, toNonNegativeInt(today.completion_percent))),
    planPrimaryText: primary && primary.title
      ? String(primary.title)
      : '今天的计划已完成或暂无强制任务',
  }
}

const TASK_TYPES = {
  review: { label: '错题复习', icon: 'clock-circle' },
  weakness: { label: '弱项强化', icon: 'fire' },
  hard_questions: { label: '难题重练', icon: 'thunderbolt' },
  knowledge_path: { label: '知识路径', icon: 'flag' },
  knowledge_chapter: { label: '章节专项', icon: 'folder-open' },
  smart_practice: { label: '智能练习', icon: 'bulb' },
  strategy_progress: { label: '听课', icon: 'hourglass' },
  maintenance: { label: '巩固练习', icon: 'book' },
}

function taskType(task) {
  const type = TASK_TYPES[task.task_type] || { label: '今日任务', icon: 'flag' }
  return { label: type.label, iconSrc: '/assets/icons/home-study/' + type.icon + '.png' }
}

function taskEstimate(task) {
  const count = toNonNegativeInt(task.estimated_question_count)
  const minutes = toNonNegativeInt(task.estimated_minutes)
  const parts = []
  if (count > 0) parts.push(count + ' 题')
  if (minutes > 0) parts.push(minutes + ' 分钟')
  return parts.length ? '约 ' + parts.join(' · ') : ''
}

function buildHubTaskDisplay(task) {
  const meta = taskType(task)
  return {
    key: task.key,
    eyebrow: meta.label,
    iconSrc: meta.iconSrc,
    title: task.title || '继续学习',
    metaText: task.completed_today ? '今日已完成' : taskEstimate(task),
    completedToday: Boolean(task.completed_today),
    route: task.route || '',
    routeParams: task.route_params || {},
  }
}

function getHubDisplaySnapshot(options = {}) {
  const hub = options.hub
  const dashboardSubjectStats = options.dashboardSubjectStats
  const subjectMastery = buildSubjectMastery({
    hubSubjectMastery: hub && Array.isArray(hub.subject_mastery) ? hub.subject_mastery : [],
    dashboardSubjectStats,
  })
  const available = !!(hub && hub.scope_ready !== false && hub.primary_task)
  if (!available) return { studyHubAvailable: false, hubTasks: [], subjectMastery }

  const allTasks = Array.isArray(hub.tasks) ? hub.tasks : []
  const primaryKey = hub.primary_task.key
  // The primary task is shown separately above the two additional recommendations.
  const displayTasks = allTasks
    .filter(task => task && task.key !== primaryKey)
    .slice(0, 2)
    .map(buildHubTaskDisplay)
  return { studyHubAvailable: true, hubTasks: displayTasks, subjectMastery }
}

function getPrimaryTaskSnapshot(options = {}) {
  const todayGoalDone = options.todayGoalDone || 0
  const todayGoalTotal = options.todayGoalTotal || 0
  const dueReviewCount = options.dueReviewCount || 0
  const remainingCount = Math.max(0, todayGoalTotal - todayGoalDone)
  const base = {
    primaryTaskKey: '',
    primaryTaskRoute: '',
    primaryTaskParams: {},
    primaryTaskIcon: '/assets/icons/home-study/flag.png',
  }
  if (dueReviewCount > 0) {
    return {
      ...base,
      primaryTaskType: 'review',
      primaryTaskIcon: '/assets/icons/home-study/clock-circle.png',
      primaryTaskKicker: '到期复习',
      primaryTaskTitle: `先复习 ${dueReviewCount} 道到期错题`,
      primaryTaskDesc: '这些错题已进入复习窗口。先巩固记忆，再开始新练习，效率会更高。',
      primaryTaskAction: '开始今日复习',
    }
  }
  if (remainingCount > 0) {
    return {
      ...base,
      primaryTaskType: 'practice',
      primaryTaskKicker: '今日目标',
      primaryTaskTitle: `完成剩余 ${remainingCount} 道练习`,
      primaryTaskDesc: `今天已完成 ${todayGoalDone} 道练习。保持稳定节奏即可，不必一次全部做完。`,
      primaryTaskAction: '开始练习',
    }
  }
  return {
    ...base,
    primaryTaskType: 'complete',
    primaryTaskKicker: '目标已完成',
    primaryTaskTitle: '今天的核心任务已完成',
    primaryTaskDesc: '节奏已经守住。可以用少量新题保持手感，也可以安心结束今天的学习。',
    primaryTaskAction: '再练一组',
  }
}

function primaryTaskDetails(task) {
  const type = taskType(task)
  const title = task.title || '继续今日学习'
  const estimate = taskEstimate(task)
  const detail = task.completed_today ? '今日已完成' : estimate
  return {
    primaryTaskKey: task.key || '',
    primaryTaskType: task.task_type || 'practice',
    primaryTaskIcon: type.iconSrc,
    primaryTaskKicker: detail ? type.label + ' · ' + detail : type.label,
    primaryTaskTitle: task.task_type === 'strategy_progress' ? title.replace(/^(启动|推进)/, '') : title,
    primaryTaskDesc: task.reason || '',
    primaryTaskAction: task.completed_today ? '再练一次' : (task.action_label || '开始学习'),
    primaryTaskRoute: task.route || '',
    primaryTaskParams: task.route_params || {},
  }
}

// Explicit strategy injection keeps this pure view layer independent of storage.
function getStrategyPrimaryTaskSnapshot(options = {}) {
  const studyStrategy = options.studyStrategy
  if (!studyStrategy || typeof studyStrategy.buildNextBestAction !== 'function') return null
  try {
    const task = studyStrategy.buildNextBestAction({
      dueReviewCount: options.dueReviewCount,
      hub: options.hub,
      subjectMastery: options.subjectMastery,
    })
    if (!task || !task.route) return null
    return primaryTaskDetails(task)
  } catch (error) {
    console.warn('[HOME_STRATEGY_NBA] unavailable', error)
    return null
  }
}

function getStudyLevel(totalQuestions) {
  if (totalQuestions >= 1000) return 'Lv5 上岸冲刺'
  if (totalQuestions >= 500) return 'Lv4 高效进阶'
  if (totalQuestions >= 200) return 'Lv3 刷题达人'
  if (totalQuestions >= 50) return 'Lv2 坚持者'
  return 'Lv1 起步'
}

function getDailyBoostText(options = {}) {
  const remaining = Math.max(0, (options.todayGoalTotal || 0) - (options.todayGoalDone || 0))
  if (remaining === 0) return '今日目标已经完成。稳定结束，比临时加量更有利于长期坚持。'
  if ((options.streakDays || 0) >= 7) {
    return `你已经连续学习 ${options.streakDays} 天。再完成 ${remaining} 题，就能守住今天的节奏。`
  }
  return `不需要追求一次做完；先完成一组，再决定是否继续。今天还剩 ${remaining} 题。`
}

module.exports = {
  getStudyPlanDisplaySnapshot,
  buildHubTaskDisplay,
  getHubDisplaySnapshot,
  primaryTaskDetails,
  getStrategyPrimaryTaskSnapshot,
  getPrimaryTaskSnapshot,
  getDailyBoostText,
  getStudyLevel,
}
