const digitRevealGate = require('../../../utils/digit-reveal-gate')
const api = require('../../../utils/api')
const storage = require('../../../utils/storage')
const growthAnimation = require('./growth-animation')
const numberReveal = require('../../../utils/number-reveal')
const growthClient = require('./growth-client')
const growthSnapshot = require('./growth-snapshot')
const { getStudyPlanDisplaySnapshot } = require('./growth-view')
const auth = require('../../../utils/auth')
const loginGate = require('../../../utils/login-gate')
const { createLoginResume } = require('../../../utils/launch-resume')
const { userId } = require('../../../utils/launch-session-store')
const { getChinaWallParts } = require('../../../utils/china-time')
const pageNavigation = require('../../../utils/page-navigation')

const { studyStrategy } = storage
const TODAY_GOAL_TOTAL = 30
const TODAY_GOAL_KEY = 'home_today_goal_total'
const GOAL_OPTIONS = [10, 20, 30, 50]

const growthPageMethods = {
  onReady() {
    digitRevealGate.resume(this, true)
  },

  _resumeNumberReveal() {
    digitRevealGate.resume(this)
  },

  async _validateHomeSession() {
    const valid = auth.isLoggedIn() && await auth.checkAndRefreshToken()
    this._authed = Boolean(valid && auth.isLoggedIn())
    const owner = this._authed ? userId() : ''
    if (this._authed && this._homeOwner === owner) return
    this._homeOwner = owner
    numberReveal.clear(this)
    this._growthSeq += 1
    this._clearAnimTimer()
    this._hasGrowthSnapshot = false
    this._lastDashboardSubjectStats = []
    this._growthTargets = { streakDays: 0, todayGoalDone: 0, levelProgress: 0 }
  },

  _requireLogin(content) {
    if (this._authed) return true
    loginGate.promptLogin({
      content: content || '该功能会保存你的学习记录。可以先浏览体验，需要时再登录。',
    })
    return false
  },

  openLoginFromHome() {
    loginGate.openLogin()
  },

  startGuestTrial(event) {
    pageNavigation.open(this, event, '/subpackages/study/practice/practice?guest=1&fresh=1', { motionTitle: '游客体验' })
  },

  _guestBasePatch() {
    return {
      guestMode: true,
      user: {},
      studyLevel: '游客',
      subjectMastery: [],
      displayName: '游客',
      userInitial: '游',
      primaryTaskTitle: '先体验随机练习',
      primaryTaskDesc: '交卷后可看解析，练习结果仅保存在本机。',
      primaryTaskAction: '开始体验',
      missionText: '登录后可解锁顺序练习、智能推荐和学习记录。',
    }
  },

  async _maybeResumeColdLaunch() {
    if (this._resumeAttempted) return
    this._resumeAttempted = true
    const resume = createLoginResume()
    const owner = userId()
    try {
      if (!await auth.checkAndRefreshToken()) return
      const target = await resume.resolve()
      if (!auth.isLoggedIn() || owner !== userId()) return
      if (!target || target === '/pages/home/home') {
        resume.complete()
        return
      }
      if (!this._alive || !this._visible) return
      wx.reLaunch({ url: target, success: () => resume.complete() })
    } catch (_) {
      if (auth.isLoggedIn() && owner === userId()) resume.complete()
    } finally {
      this._resumeAttempted = false
    }
  },

  getDisplayName(user) {
    const name = user && (user.nickName || user.nickname || user.name)
    const normalized = name ? String(name).trim().slice(0, 8) : ''
    return normalized || '研究生'
  },

  getUserInitial(user) {
    const name = this.getDisplayName(user)
    return name ? name.slice(0, 1) : '研'
  },

  getGreeting() {
    const h = getChinaWallParts(Date.now()).hour
    if (h < 6) return '夜深了'
    if (h < 9) return '早上好'
    if (h < 12) return '上午好'
    if (h < 14) return '中午好'
    if (h < 18) return '下午好'
    return '晚上好'
  },

  goStudyPlan(event) {
    pageNavigation.open(this, event, `/subpackages/plan/index${this.data.guestMode ? '?guest=1' : ''}`)
  },

  getDateStr() {
    const d = getChinaWallParts(Date.now())
    const week = ['日', '一', '二', '三', '四', '五', '六']
    return `${d.month}月${d.day}日 · 周${week[d.weekday]}`
  },
  async loadGrowthSnapshot(showSeq = this._showSeq, options = {}) {
    if (!this._alive || !this._visible) return
    const requestSeq = ++this._growthSeq
    const session = storage.currentSessionGeneration()
    const stale = () => this._isGrowthStale(requestSeq, showSeq) || session !== storage.currentSessionGeneration()
    this._clearAnimTimer()
    try {
      const showOverview = responses => {
        if (!stale()) this._applyGrowthResponses(responses, requestSeq)
      }
      const showFirst = responses => {
        if (options.refreshAfterReview && growthClient.needsReviewCompletionRetry(responses)) return
        showOverview(responses)
      }
      let growthResponses = await this._fetchGrowthResponses(options.refreshAfterReview, showFirst)
      if (stale()) return
      if (options.refreshAfterReview && growthClient.needsReviewCompletionRetry(growthResponses)) {
        await new Promise(resolve => setTimeout(resolve, 320))
        if (stale()) return
        growthResponses = await this._fetchGrowthResponses(true, showOverview)
        if (stale()) return
      }
      const { dashboard, growth, plan } = growthResponses
      const patch = getStudyPlanDisplaySnapshot(plan)
      if (growth && !(dashboard && dashboard.growth)) {
        patch.studyLevel = growth.level_title || 'Lv1 起步'
        if (growth.daily_boost) patch.dailyBoostText = growth.daily_boost
      }
      if (Object.keys(patch).some(key => this.data[key] !== patch[key])) this.setData(patch)
    } catch (error) {
      if (stale()) return
      console.error('加载成长数据失败', error)
    }
  },

  _fetchGrowthResponses(refreshAfterReview = false, onOverview) {
    return growthClient.fetchGrowthResponses(this._growthApi || api, {
      refresh: refreshAfterReview === true,
      onOverview,
    })
  },

  _takeReviewGrowthRefresh() {
    const app = typeof getApp === 'function' ? getApp() : null
    if (!app || !app.globalData || !app.globalData.homeGrowthRefreshAfterReview) return false
    app.globalData.homeGrowthRefreshAfterReview = 0
    return true
  },

  _isGrowthStale(requestSeq, showSeq) {
    return growthClient.isGrowthStale({
      alive: this._alive,
      visible: this._visible,
      requestSeq,
      showSeq,
      growthSeq: this._growthSeq,
      currentShowSeq: this._showSeq,
    })
  },

  _applyGrowthResponses(responses, requestSeq) {
    const dashboard = responses.dashboard || {}
    const overview = dashboard.overview || {}
    const dashboardSubjectStats = Array.isArray(dashboard.subject_stats)
      ? dashboard.subject_stats
      : []
    const snapshot = this.buildGrowthSnapshot({
      overview,
      growth: responses.growth || null,
      hub: responses.hub,
      plan: responses.plan,
      dashboardSubjectStats,
    })
    // Show the actual totals on first paint. Subsequent changes can count up.
    if (!this._hasGrowthSnapshot) {
      snapshot._animGoalDone = this._growthTargets.todayGoalDone
      snapshot._animLevelProgress = this._growthTargets.levelProgress
      snapshot._animStreakDays = this._growthTargets.streakDays
    }
    this._hasGrowthSnapshot = true
    this.setData(snapshot, () => {
      if (this._alive && this._visible && requestSeq === this._growthSeq) {
        this._animateNumbers()
      }
    })
  },

  _animateNumbers() {
    growthAnimation.start(this)
    numberReveal.start(this, {
      fields: [
        { name: '_animDueReviewCount', segmentsKey: '_animDueReviewSegments', selector: '._animDueReviewSegments' },
        { name: '_animStreakDays', segmentsKey: '_animStreakSegments', selector: '._animStreakSegments' },
      ],
      to: {
        _animDueReviewCount: this._growthTargets.dueReviewCount,
        _animStreakDays: this._growthTargets.streakDays || 0,
      },
      durations: numberReveal.DEFAULT_DURATIONS,
    })
  },

  _clearAnimTimer() {
    growthAnimation.clear(this)
  },

  getGrowthFallback() {
    return growthSnapshot.getGrowthFallback({
      todayGoalTotal: this.getStoredTodayGoal(),
    })
  },

  buildGrowthSnapshot(options = {}) {
    const opts = options || {}
    if (Array.isArray(opts.dashboardSubjectStats)) {
      this._lastDashboardSubjectStats = opts.dashboardSubjectStats
    }
    const result = growthSnapshot.buildGrowthSnapshot({
      ...opts,
      todayGoalTotal: this.getStoredTodayGoal(),
      lastDashboardSubjectStats: this._lastDashboardSubjectStats,
      studyStrategy,
    })
    this._growthTargets = result.targets
    return result.snapshot
  },

  getStoredTodayGoal() {
    const stored = Number(storage.get(TODAY_GOAL_KEY))
    return GOAL_OPTIONS.includes(stored) ? stored : TODAY_GOAL_TOTAL
  },

}

function clearGrowthLifecycleTimers(page) {
  if (page._alive) digitRevealGate.suspend(page)
  else digitRevealGate.clear(page)
  growthAnimation.clear(page)
  if (page._alive) numberReveal.finish(page)
  else numberReveal.clear(page)
}

module.exports = {
  TODAY_GOAL_TOTAL,
  clearGrowthLifecycleTimers,
  growthPageMethods,
}
