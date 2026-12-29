const digitRevealGate = require('../../utils/digit-reveal-gate')
const api = require('../../utils/api')
const studyReads = require('../../utils/api-read-cache')
const model = require('./dashboard.model')
const charts = require('./dashboard.charts')
const trendInteraction = require('./utils/trend-interaction')
const { getChinaDate, parseServerUtc } = require('../../utils/china-time')
const storage = require('../../utils/storage')
const { studyStrategy } = storage
const numberReveal = require('../../utils/number-reveal')
const { getExamCountdownSnapshot } = require('../../utils/exam-countdown')
const { getNavigationMetrics } = require('../../utils/navigation')
const pageNavigation = require('../../utils/page-navigation')

const DASHBOARD_AI_HTTP_TIMEOUT_MS = 55000
const DASHBOARD_AI_SUCCESS_COOLDOWN_MS = 60000
const DASHBOARD_AI_FALLBACK_COOLDOWN_MS = 15000
const calendarWeeks = new WeakMap()

function clampPct(value) {
  return Math.max(0, Math.min(100, Math.round(Number(value) || 0)))
}

function normalizeSubjectAnalysis(raw) {
  if (Array.isArray(raw)) return { items: raw }
  if (!raw || typeof raw !== 'object') return raw
  if (Array.isArray(raw.items)) return raw
  if (Array.isArray(raw.subject_stats)) return { ...raw, items: raw.subject_stats }
  return raw
}

function choiceBudgetItemsFromSubjects(subjects) {
  return subjects && Array.isArray(subjects.items) ? subjects.items : []
}

// The two daily series are canvas inputs. Only the summary is bound in WXML.
function trendSummary(trend) {
  if (!trend) return null
  const { points, previousPoints, ...summary } = trend
  return summary
}

function buildChoiceBudgetWithFallback(subjects, fallbackStats) {
  const primaryItems = choiceBudgetItemsFromSubjects(subjects)
  const fallbackItems = Array.isArray(fallbackStats) ? fallbackStats : []
  // dashboard-v2 is authoritative for a subject once it has actual attempts and a
  // usable accuracy. Legacy subject_stats only fills a missing/zero placeholder, so
  // first-seen deduplication no longer lets stale fallback data mask primary rows.
  const fallbackByCode = new Map()
  fallbackItems.forEach((item) => {
    const code = studyStrategy.subjectCodeFromItem(item)
    if (code && !fallbackByCode.has(code)) fallbackByCode.set(code, item)
  })
  const primaryCodes = new Set(primaryItems.map(item => studyStrategy.subjectCodeFromItem(item)).filter(Boolean))
  const filledItems = primaryItems.slice()
  fallbackByCode.forEach((item, code) => {
    if (!primaryCodes.has(code)) filledItems.push(item)
  })
  return studyStrategy.buildChoiceLossBudget(filledItems)
}

const buildSpeedMetrics = (speed) => {
  const correctSec = speed ? Number(speed.avgTimeCorrectSec || 0) : 0
  const wrongSec = speed ? Number(speed.avgTimeWrongSec || 0) : 0
  const hasSpeedData = correctSec > 0 && wrongSec > 0
  const speedMax = Math.max(correctSec, wrongSec, 1)
  const speedDiff = Math.abs(wrongSec - correctSec)
  const slower = wrongSec > correctSec ? '答错' : '答对'
  return {
    correctSec: Math.round(correctSec * 10) / 10,
    wrongSec: Math.round(wrongSec * 10) / 10,
    hasSpeedData,
    correctWidth: clampPct(correctSec / speedMax * 100),
    wrongWidth: clampPct(wrongSec / speedMax * 100),
    speedRatioText: hasSpeedData ? `答错耗时是答对的 ${(wrongSec / correctSec).toFixed(1)} 倍` : '',
    speedDiffText: speedDiff < 0.05 ? '两者平均用时相同' : `${slower}时平均多用 ${speedDiff.toFixed(1)} 秒`,
    speedConclusion: hasSpeedData ? speed.conclusion : '积累答对和答错的用时记录后，可查看耗时对比。',
  }
}

function buildMemoryCompare(reviewRisk, speed) {
  const highForget = reviewRisk ? (reviewRisk.highForgetCount || 0) : 0
  const stuck = reviewRisk ? (reviewRisk.stuckQuestions || 0) : 0
  const pseudo = reviewRisk ? (reviewRisk.pseudoMasteredCount || 0) : 0
  const riskTotal = highForget + stuck + pseudo
  const riskEntries = [
    { key: 'stuck', value: stuck, priority: 3 },
    { key: 'highForget', value: highForget, priority: 2 },
    { key: 'pseudo', value: pseudo, priority: 1 },
  ].sort((a, b) => b.value - a.value || b.priority - a.priority)
  const primaryRisk = riskEntries[0].value > 0 ? riskEntries[0].key : 'none'
  let riskLabel = reviewRisk ? '风险较低' : '暂无复习记录'
  if (stuck >= 8 || riskTotal >= 12) riskLabel = '需要优先处理'
  else if (riskTotal > 0) riskLabel = '建议持续复盘'
  return {
    highForget, stuck, pseudo, primaryRisk, riskLabel,
    topTopics: reviewRisk ? reviewRisk.topTopics : [],
    ...buildSpeedMetrics(speed),
  }
}

function buildDiagnosis({ hero, trend, insights, subjects }, memoryCompare) {
  const repeatWrong = insights && insights.repeatWrong
  const consistency = insights && insights.weeklyConsistency
  const weakest = subjects && subjects.focusItem
  if (repeatWrong && repeatWrong.repeatRatePct >= 40) {
    return { title: '重做反复答错的题', action: 'wrong' }
  }
  if (memoryCompare.stuck >= 5) {
    return { title: '复习长期未掌握的错题', action: 'wrong' }
  }
  if (weakest && weakest.accuracyPct < 50) {
    return { title: `复习${weakest.shortName}错题`, action: 'subject' }
  }
  if (trend && trend.totalQuestions && consistency && consistency.activeDays <= 2) {
    return { title: '今天先练一组', action: 'practice' }
  }
  if (hero && hero.dueReviewCount) {
    return { title: `复习到期的 ${hero.dueReviewCount} 道题`, action: 'review' }
  }
  if (!trend || !trend.totalQuestions) return null
  if (weakest && weakest.wrongCount) {
    return { title: `复习${weakest.shortName}错题`, action: 'subject' }
  }
  return { title: '继续练习', action: 'practice' }
}

function buildDeepAnalysisState(source) {
  const reviewRisk = source.reviewRisk || null
  const insights = source.insights || null
  const speed = insights && insights.speedAccuracy
  const memoryCompare = buildMemoryCompare(reviewRisk, speed)
  const diagnosis = buildDiagnosis(source, memoryCompare)
  return { deepDiagnosis: diagnosis, memoryCompare }
}

Page({
  ...trendInteraction.methods,
  data: {
    guestMode: false,
    navElevated: false,
    // 三种独立加载状态
    initialLoading: true,
    backgroundRefreshing: false,
    error: null,
    pageReady: false,

    hero: null,
    a1: null,
    selectedCause: 'all',
    showBudgetPanel: false,
    showEstimateDetails: false,
    scoreTicks: Array.from({ length: 26 }, (_, index) => index * 4),
    _animConsecutiveDays: 0,
    _animConsecutiveSegments: [],
    _animTodayQuestions: 0,
    _animTodayQuestionsSegments: [],
    trend: null,
    trendPlot: null,
    trendProbe: null,
    trendError: null,
    subjects: null,
    choiceLossBudget: studyStrategy.buildChoiceLossBudget([]),
    reviewRisk: null,
    growth: null,
    yearly: null,

    // UI state
    trendDays: 7,
    _activeTabDays: 7,
    trendLoading: false,
    trendMetric: 'accuracy',
    analysisOpen: { subjects: false, memory: false, ai: false },
    deepDiagnosis: null,
    memoryCompare: buildMemoryCompare(null, null),
    yearlyLoading: false,
    yearlyError: false,
    yearlyHeatmapWeeks: [],

    // LLM analysis
    llmAnalysis: null,
    llmAnalysisLoading: false,
    llmAnalysisError: null,
    llmAnalysisGeneratedAt: null,
    llmAnalysisDays: null,

    _hasData: false,

    // Diagnosis insights

  },

  _alive: false,
  _visible: false,
  _forceRefreshOnNextShow: false,
  _dashboardSeq: 0,
  _trendSeq: 0,
  _yearlySeq: 0,
  _trendDrawSeq: 0,
  _trendHistory: null,
  _estimate: null,
  _lastLoadAt: 0,
  _loadPromise: null,
  _chartsCancelled: false,
  _trendHash: '',
  _insightSeq: 0,
  _errorDiagnosisSeq: 0,
  _insightRetryTimer: null,
  _insights: null,
  _errorDiagnosisStats: null,

  onLoad(options) {
    this._guestMode = Boolean(options && String(options.guest) === '1')
    this._todayGoalTotal = this._readTodayGoal()
    const countdown = getExamCountdownSnapshot()
    this._examDays = countdown.examCountdownDays
    this._examLabel = countdown.examCountdownLabel
    if (this._guestMode) this.setData({
      guestMode: true, initialLoading: false, error: null, pageReady: true, hero: null,
    })
  },

  _readTodayGoal() {
    const goalOptions = [10, 20, 30, 50]
    const stored = Number(storage.get('home_today_goal_total'))
    return goalOptions.indexOf(stored) >= 0 ? stored : 30
  },

  // 任一数据源异步更新后都可以重算，保证视图始终与最新数据一致。
  _assembleA1(hero, subjects, insights, errorStats) {
    if (!hero) return null
    const dailyGoal = model.buildDailyGoal(hero, this._todayGoalTotal)
    const conversion = model.buildSubjectConversion(subjects, this._estimate)
    const weak = model.buildWeakTop3(insights, subjects)
    const matrix = model.buildCauseMatrix(errorStats)
    return {
      examDays: this._examDays || 0,
      examLabel: this._examLabel || '考研倒计时',
      dailyGoal,
      conversion,
      weak,
      matrix,
    }
  },

  goBack() {
    wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/home/home' }) })
  },

  onReady() {
    digitRevealGate.resume(this, true)
  },

  onShow() {
    if (this._guestMode) return
    const session = storage.currentSessionGeneration()
    if (this._session !== undefined && this._session !== session) {
      wx.reLaunch({ url: '/pages/home/home' })
      return
    }
    this._session = session
    this._alive = true
    this._visible = true
    digitRevealGate.resume(this)

    var forceRefresh = this._forceRefreshOnNextShow
    this._forceRefreshOnNextShow = false

    if (!this.data.pageReady) {
      this.loadDashboard({ mode: 'initial' })
      return
    }

    if (this._chartsCancelled) {
      this._chartsCancelled = false
      this._scheduleTrendDraw()
    }
    if (forceRefresh) {
      this.loadDashboard({ mode: 'silent' })
      return
    }

    var now = Date.now()
    // 30s debounce: avoid rapid background refreshes
    if (now - this._lastLoadAt < 30000 && this._reportReads === studyReads.current()) {
      if (!this._insights) this.loadInsights()
      if (!this._errorDiagnosisStats) this.loadErrorDiagnosisStats()
      this._loadYearlyHeatmap()
      return
    }

    this.loadDashboard({ mode: 'background' })
  },

  onHide() {
    this.onTrendInspectCancel()
    this._visible = false
    digitRevealGate.suspend(this)
    this._chartsCancelled = true
    this._dashboardSeq++
    this._trendSeq++
    this._yearlySeq++
    this._insightSeq++
    this._errorDiagnosisSeq++
    this._loadPromise = null  // 页面隐藏后使当前加载失效，允许下一次 onShow 发起新请求
    clearTimeout(this._insightRetryTimer)
    this._insightRetryTimer = null
    this._trendDrawSeq++
    numberReveal.finish(this)
    // Requests invalidated above will intentionally skip their completion
    // handlers, so clear transient loading flags here to avoid a stuck spinner
    // when the page is shown again within the normal refresh debounce window.
    this.setData({
      backgroundRefreshing: false,
      trendLoading: false,
      _activeTabDays: this.data.trendDays,
      yearlyLoading: false,
    })
  },

  onUnload() {
    this.onTrendInspectCancel()
    this._alive = false
    digitRevealGate.clear(this)
    this._visible = false
    this._dashboardSeq++
    this._trendSeq++
    this._yearlySeq++
    this._insightSeq++
    this._errorDiagnosisSeq++
    this._loadPromise = null
    clearTimeout(this._insightRetryTimer)
    this._insightRetryTimer = null
    this._trendDrawSeq++
    numberReveal.clear(this)
  },

  onPullDownRefresh() {
    if (this._guestMode) {
      wx.stopPullDownRefresh()
      return
    }
    this.loadDashboard({ mode: 'refresh' }).finally(() => {
      wx.stopPullDownRefresh()
    })
  },

  onPageScroll(e) {
    this.onTrendInspectCancel()
    const elevated = (e && e.scrollTop > 8) || false
    if (elevated !== this.data.navElevated) this.setData({ navElevated: elevated })
  },

  async loadDashboard({ mode = 'initial' } = {}) {
    if (this._guestMode) return null
    if (!this._alive || !this._visible) return null
    // Dedup concurrent loads
    if (this._loadPromise) return this._loadPromise
    const hasExistingData = this.data.pageReady && this.data.hero
    const seq = ++this._dashboardSeq
    if (mode === 'initial' && !hasExistingData && !this.data.initialLoading) {
      this.setData({ initialLoading: true, error: null })
    } else if (mode === 'background') {
      this.setData({ backgroundRefreshing: true })
    }
    // silent: no visual change
    if (mode === 'refresh' || mode === 'silent') studyReads.invalidate()
    const loadPromise = this._runDashboardLoad(seq, mode, hasExistingData)
    this._loadPromise = loadPromise
    // Start independent reads immediately. Commit enrichments only once the
    // matching overview is ready, even when the auxiliary responses win.
    this.loadErrorDiagnosisStats(loadPromise)
    this.loadInsights(0, null, loadPromise)
    try {
      return await loadPromise
    } finally {
      // A request invalidated by onHide may finish after a new onShow request
      // has already started. Never let the old request clear the new promise.
      if (this._loadPromise === loadPromise) this._loadPromise = null
    }
  },

  async _runDashboardLoad(seq, mode, hasExistingData) {
    try {
      const reads = studyReads.current()
      const res = await studyReads.get(api, '/stats/dashboard-v2', {
        // One 90-day series and its previous period cover all three filters.
        trend_days: 90,
        include_yearly_summary: true,
        include_growth: true,
        include_adaptive: false,
        include_subjects: true,
      }, reads)
      if (!this._alive || !this._visible || seq !== this._dashboardSeq || !this._sameSession()) return null
      this._reportReads = reads
      this._lastLoadAt = Date.now()
      this._processDashboard(res, mode)
      this._fetchLegacySubjectStats(res, seq)
      return res
    } catch (e) {
      console.error('[dashboard] load failed', e)
      if (!this._alive || !this._visible || seq !== this._dashboardSeq) return null
      if (!hasExistingData) {
        this.setData({ initialLoading: false, error: '学习数据加载失败' })
      } else {
        // Keep existing data, just show toast
        this.setData({ backgroundRefreshing: false })
        wx.showToast({ title: '刷新失败', icon: 'none' })
      }
      return null
    }
  },

  _sameSession() {
    return this._session === undefined || this._session === storage.currentSessionGeneration()
  },

  async _fetchLegacySubjectStats(res, seq) {
    // dashboard-v2 is the primary source. Only an actual contract gap warrants
    // the legacy endpoint; users who have practiced 1-3 subjects must not trigger
    // a compatibility request on every dashboard load.
    const subjectsResponse = res && res.subjects
    const totalQuestions = Math.max(0, Number(res && res.overview && res.overview.total_questions) || 0)
    const hasSubjectContract = Boolean(
      subjectsResponse && (
        (Array.isArray(subjectsResponse) && subjectsResponse.length) ||
        (!Array.isArray(subjectsResponse) && Array.isArray(subjectsResponse.items) && subjectsResponse.items.length)
      )
    )
    if (totalQuestions > 0 && !hasSubjectContract) {
      try {
        const legacyDashboard = await api.get('/stats/dashboard')
        if (!this._alive || !this._visible || seq !== this._dashboardSeq || !this._sameSession()) return
        const rows = legacyDashboard && legacyDashboard.subject_stats
        if (!Array.isArray(rows) || !rows.length || choiceBudgetItemsFromSubjects(this.data.subjects).length) return
        const subjects = model.buildSubjects({ items: rows })
        this.setData({
          subjects,
          choiceLossBudget: buildChoiceBudgetWithFallback(subjects, rows),
          a1: this._assembleA1(this.data.hero, subjects, this._insights, this._errorDiagnosisStats),
          ...buildDeepAnalysisState({ ...this.data, subjects, insights: this._insights }),
        })
      } catch (fallbackError) {
        console.warn('[dashboard] choice loss budget fallback unavailable', fallbackError)
      }
    }
  },

  async loadErrorDiagnosisStats(overviewReady) {
    if (!this._alive || !this._visible) return
    const seq = ++this._errorDiagnosisSeq
    try {
      const raw = await studyReads.get(api, '/wrong-questions/diagnosis/stats', {
        window_days: this.data.trendDays || 7,
      })
      if (overviewReady && !await overviewReady) return
      if (!this._alive || !this._visible || seq !== this._errorDiagnosisSeq || !this._sameSession()) return
      this.setData(this._buildErrorDiagnosisPayload(raw))
    } catch (e) {
      if (!this._alive || !this._visible || seq !== this._errorDiagnosisSeq) return
      console.warn('[dashboard] error diagnosis stats unavailable', e)
    }
  },

  _buildErrorDiagnosisPayload(raw) {
    this._errorDiagnosisStats = raw
    return { 'a1.matrix': model.buildCauseMatrix(raw) }
  },

  async loadInsights(retryCount = 0, requestSeq = null, overviewReady = null) {
    if (!this._alive || !this._visible) return
    let seq = requestSeq
    if (retryCount === 0 || seq == null) {
      clearTimeout(this._insightRetryTimer)
      this._insightRetryTimer = null
      seq = ++this._insightSeq
    }
    try {
      const res = await studyReads.get(api, '/stats/dashboard-insights', {
        days: this.data.trendDays,
        include_subjects: true,
        include_topics: true,
      })
      if (overviewReady && !await overviewReady) return
      if (!this._alive || !this._visible || seq !== this._insightSeq || !this._sameSession()) return
      this._applyInsights(res)
    } catch (e) {
      if (overviewReady && !await overviewReady) return
      console.error('[dashboard] insights load failed', e)
      if (!this._alive || !this._visible || seq !== this._insightSeq) return
      this._retryInsights(retryCount, seq)
    }
  },

  _retryInsights(retryCount, seq) {
    if (retryCount < 2) {
      clearTimeout(this._insightRetryTimer)
      this._insightRetryTimer = setTimeout(() => {
        this._insightRetryTimer = null
        if (!this._alive || !this._visible || seq !== this._insightSeq) return
        this.loadInsights(retryCount + 1, seq)
      }, 2000)
      return
    }
  },

  _buildEnrichedSubjectMap(res) {
    const enrichedMap = {}
    // Enrich subjects with input_output data
    if (res && res.input_output && res.input_output.items) {
      res.input_output.items.forEach(item => {
        const sid = item.subject_id != null ? item.subject_id : item.subject
        if (sid == null) return
        enrichedMap[sid] = {
          weak_topics: [],
          suggestion: item.suggestion,
          repeat_wrong_count: 0,
          status_label: item.efficiency_label,
        }
      })
    }
    // Merge weak topics from weak_topic_ranking into enriched map
    if (res && res.weak_topic_ranking && res.weak_topic_ranking.items) {
      res.weak_topic_ranking.items.forEach(t => {
        const sid = t.subject_id != null ? t.subject_id : t.subject
        if (sid == null) return
        if (!enrichedMap[sid]) {
          enrichedMap[sid] = { weak_topics: [], suggestion: '', repeat_wrong_count: 0, status_label: '' }
        }
        if (!enrichedMap[sid].weak_topics) enrichedMap[sid].weak_topics = []
        if (enrichedMap[sid].weak_topics.length < 3) {
          enrichedMap[sid].weak_topics.push({ name: t.name })
        }
      })
    }
    return enrichedMap
  },

  _applyInsights(res) {
    const insights = model.buildInsights(res)
    this._insights = insights
    const enrichedMap = this._buildEnrichedSubjectMap(res)
    // Re-build subjects with enriched data and refresh the diagnosis view-model.
    // Prefer fresh subject rows returned by dashboard-insights when present;
    // otherwise enrich the already-rendered dashboard subject rows.
    let nextSubjects = this.data.subjects
    const insightSubjectAnalysis = normalizeSubjectAnalysis(res && res.subjects)
    if (insightSubjectAnalysis && Array.isArray(insightSubjectAnalysis.items) && insightSubjectAnalysis.items.length) {
      nextSubjects = model.buildSubjects(insightSubjectAnalysis, enrichedMap)
    } else if (this.data.subjects && this.data.subjects.items) {
      nextSubjects = model.buildSubjects(
        { items: this.data.subjects.items, strongest: this.data.subjects.strongest, weakest: this.data.subjects.weakest, totalQuestions: this.data.subjects.totalQuestions },
        enrichedMap
      )
    }
    const currentChoiceBudget = this.data.choiceLossBudget || studyStrategy.buildChoiceLossBudget([])
    const insightChoiceBudget = buildChoiceBudgetWithFallback(nextSubjects, [])
    const nextChoiceLossBudget = insightChoiceBudget.coveredSubjects >= currentChoiceBudget.coveredSubjects
      ? insightChoiceBudget
      : currentChoiceBudget
    const deepState = buildDeepAnalysisState({
      hero: this.data.hero,
      trend: this.data.trend,
      subjects: nextSubjects,
      reviewRisk: this.data.reviewRisk,
      insights,
    })
    this.setData({
      subjects: nextSubjects,
      choiceLossBudget: nextChoiceLossBudget,
      'a1.weak': model.buildWeakTop3(insights, nextSubjects),
      'a1.conversion': model.buildSubjectConversion(nextSubjects, this._estimate),
      ...deepState,
    })
  },

  onResize() {
    this.onTrendInspectCancel()
    this._trendSize = null
    this._scheduleTrendDraw()
  },

  _buildPlot(trend, metric = this.data.trendMetric) {
    if (!trend || !trend.totalQuestions || !this._trendSize) return null
    const { width, height } = this._trendSize
    return charts.buildTrendPlot(trend, metric, width, height)
  },

  _queryTrendRect(callback) {
    wx.createSelectorQuery().in(this).select('.trend-plot').boundingClientRect(callback).exec()
  },

  // Measure only the empty plotting area. Subsequent switches commit the new
  // geometry and the matching summary together, without a second render pass.
  _scheduleTrendDraw() {
    const seq = ++this._trendDrawSeq
    if (!this._alive || !this._visible || !this._chartTrend || !this._chartTrend.totalQuestions) return
    if (this._trendSize && this.data.trendPlot) return
    wx.createSelectorQuery().in(this).select('.trend-plot').boundingClientRect(rect => {
      if (!this._alive || !this._visible || seq !== this._trendDrawSeq) return
      if (!rect || !rect.width || !rect.height) return
      this._trendSize = { width: rect.width, height: rect.height }
      this.setData({ trendPlot: this._buildPlot(this._chartTrend) })
    }).exec()
  },

  _processDashboard(res, mode = 'initial', choiceSubjectStats = []) {
    const models = this._buildDashboardModels(res, choiceSubjectStats)
    const canRedrawTrend = this._trendSignatureChanged(models.trend)
    this._commitDashboard(models, mode, canRedrawTrend)
  },

  _buildDashboardModels(res, choiceSubjectStats) {
    const hero = model.buildHero(res.overview)
    this._estimate = res.exam408_estimate || null
    const series = res.trends
    this._trendHistory = series && series.days === 90 && series.points && series.points.length === 90
      ? (series.previous_points || []).concat(series.points)
      : null
    const trend = model.selectTrendWindow(this._trendHistory, this.data.trendDays)
      || model.buildTrends(series)
    let subjects = model.buildSubjects(normalizeSubjectAnalysis(res.subjects))
    // If dashboard-v2 did not expose subject analysis, keep the dashboard
    // useful by building the same subject view-model from legacy subject_stats.
    if ((!subjects || !subjects.items || !subjects.items.length) && choiceSubjectStats.length) {
      subjects = model.buildSubjects({ items: choiceSubjectStats })
    }
    const choiceLossBudget = buildChoiceBudgetWithFallback(subjects, choiceSubjectStats)
    const reviewRisk = model.buildReviewRisk(res.review_risk)
    const growth = model.buildGrowth(res.growth)
    const yearly = model.buildYearly(res.yearly_summary)
    this._calendar = res.yearly_summary || null
    const deepState = buildDeepAnalysisState({
      hero, trend, subjects, reviewRisk,
      insights: this._insights,
    })
    const a1 = this._assembleA1(hero, subjects, this._insights, this._errorDiagnosisStats)
    return {
      hero, trend, subjects, choiceLossBudget, reviewRisk, growth, yearly,
      a1,
      hasData: (hero.totalQuestions || 0) > 0,
      deepState,
    }
  },

  _trendSignature(trend) {
    if (!trend) return ''
    const series = [trend.points, trend.previousPoints || []]
      .map(list => list.map(p => [p.date, p.questions, p.correct, p.accuracy].join(',')).join('|'))
      .join('::')
    return [series, trend.previousTotalQuestions, trend.previousActiveDays,
      trend.previousAvgAccuracy, trend.previousAvgAccuracyPct].join('::')
  },

  _trendSignatureChanged(trend) {
    const signature = this._trendSignature(trend)
    if (signature === this._trendHash) return false
    this._trendHash = signature
    return true
  },

  _commitDashboard(models, mode, canRedrawTrend) {
    this.onTrendInspectCancel()
    const { hero, trend, subjects, choiceLossBudget, reviewRisk, growth, yearly, deepState, a1 } = models
    const sequence = this._dashboardSeq
    // Invalidate a pending calendar request before committing a newer report.
    this._yearlySeq++
    this._chartTrend = trend
    this.setData({
      yearlyLoading: false,
      ...(canRedrawTrend || mode === 'initial' ? { trendPlot: this._buildPlot(trend) } : {}),
      hero, trend: trendSummary(trend), subjects, choiceLossBudget, reviewRisk, growth, yearly,
      _animTodayQuestions: hero.todayQuestions || 0,
      _animConsecutiveDays: hero.consecutiveDays || 0,
      a1: a1 || null,
      ...deepState,
      initialLoading: false,
      backgroundRefreshing: false,
      pageReady: true,
      error: null,
      _hasData: models.hasData,
    }, () => {
      if (!this._alive || !this._visible || sequence !== this._dashboardSeq) return
      if (trend && (mode === 'initial' || canRedrawTrend)) this._scheduleTrendDraw()
      this._startNumberReveal(models)
      this._loadYearlyHeatmap()
    })
  },

  _startNumberReveal(models) {
    if (!this._alive || !this._visible) return
    const hero = models.hero
    numberReveal.start(this, {
      canStart: () => true,
      fields: [
        { name: '_animTodayQuestions', segmentsKey: '_animTodayQuestionsSegments', selector: '._animTodayQuestionsSegments' },
        { name: '_animConsecutiveDays', segmentsKey: '_animConsecutiveSegments', selector: '._animConsecutiveSegments' },
      ],
      to: {
        _animTodayQuestions: hero.todayQuestions || 0,
        _animConsecutiveDays: hero.consecutiveDays || 0,
      },
      durations: {
        _animTodayQuestions: 600,
        _animConsecutiveDays: 600,
      },
    })
  },

  // ── Trend ──
  onTrendMetric(e) {
    const metric = e.currentTarget.dataset.metric
    if (!metric || metric === this.data.trendMetric) return
    this.onTrendInspectCancel()
    this.setData({ trendMetric: metric, trendPlot: this._buildPlot(this._chartTrend, metric) }, () => this._scheduleTrendDraw())
  },

  onTrendTab(e) {
    const days = parseInt(e.currentTarget.dataset.days, 10)
    if (![7, 30, 90].includes(days) || days === this.data._activeTabDays) return
    this._loadTrendData(days)
  },

  async _loadTrendData(days) {
    this.onTrendInspectCancel()
    const seq = ++this._trendSeq
    try {
      let trend = model.selectTrendWindow(this._trendHistory, days)
      if (!trend) {
        this.setData({ _activeTabDays: days, trendLoading: true, trendError: null })
        const res = await api.get('/stats/dashboard-v2', {
          trend_days: days,
          include_yearly_summary: false,
          include_growth: false,
          include_adaptive: false,
        })
        if (!this._alive || !this._visible || seq !== this._trendSeq) return
        trend = model.buildTrends(res.trends)
      }
      this._trendHash = this._trendSignature(trend)
      this._chartTrend = trend
      clearTimeout(this._insightRetryTimer)
      this._errorDiagnosisStats = null
      this._insights = null
      this.setData({
        trend: trendSummary(trend),
        trendPlot: this._buildPlot(trend),
        'a1.weak': model.buildWeakTop3(null, this.data.subjects),
        'a1.matrix': model.buildCauseMatrix(null),
        selectedCause: 'all',
        ...buildDeepAnalysisState({ ...this.data, trend }),
        trendLoading: false,
        trendError: null,
        trendDays: days,
        _activeTabDays: days,
      }, () => {
        if (!this._alive || !this._visible || seq !== this._trendSeq) return
        this._scheduleTrendDraw()
      })
      // setData updates this.data synchronously. Invalidate previous requests
      // immediately, before the view layer finishes committing the new period.
      this.loadErrorDiagnosisStats()
      this.loadInsights()
    } catch (e) {
      console.error('[dashboard] trend load failed', e)
      if (!this._alive || !this._visible || seq !== this._trendSeq) return
      this._failedTrendDays = days
      this.setData({ trendLoading: false, _activeTabDays: this.data.trendDays, trendError: days + ' 天趋势加载失败' })
    }
  },

  onRetryTrend() {
    const days = this._failedTrendDays || this.data.trendDays
    this._loadTrendData(days)
  },

  onToggleAnalysis(e) {
    const { section } = e.currentTarget.dataset
    const { analysisOpen } = this.data
    if (typeof analysisOpen[section] !== 'boolean') return
    const open = !analysisOpen[section]
    this.setData({ analysisOpen: { ...analysisOpen, [section]: open } }, () => {
      if (open) this._revealAnalysis(section)
    })
  },

  // 展开过程中外层还在变高，按内层完整内容计算滚动距离，并保留标题。
  _revealAnalysis(section) {
    if (!this._visible || !this.data.analysisOpen[section]) return
    const query = this.createSelectorQuery()
    const selector = '#analysis-' + section
    query.select(selector + ' .analysis-heading').boundingClientRect()
    query.select(selector + ' .analysis-panel').boundingClientRect()
    query.selectViewport().scrollOffset()
    query.exec(([heading, panel, viewport]) => {
      if (!heading || !panel || !viewport || !this._visible || !this.data.analysisOpen[section]) return
      const { windowHeight, screenHeight, safeArea } = wx.getWindowInfo()
      const bottomInset = safeArea ? screenHeight - safeArea.bottom : 0
      const overflow = panel.bottom + bottomInset + 12 - windowHeight
      const shift = Math.min(overflow, heading.top - getNavigationMetrics().navHeight)
      if (shift > 0) {
        const reduced = wx.getSystemSetting && wx.getSystemSetting().reduceMotion
        wx.pageScrollTo({ scrollTop: viewport.scrollTop + shift, duration: reduced ? 0 : 300 })
      }
    })
  },

  // ── Yearly heatmap ──
  async _loadYearlyHeatmap() {
    const { yearly, _hasData, yearlyLoading } = this.data
    if (!this._alive || !this._visible || !_hasData || !yearly || yearlyLoading) return
    const today = getChinaDate()
    const calendar = this._calendar
    const counts = calendar && calendar.end_date === today && Array.isArray(calendar.daily_questions)
      && calendar.daily_questions.length === 365 ? calendar.daily_questions : null
    const key = counts || [today, yearly.activeDays, yearly.totalQuestions, yearly.bestDayText].join(':')
    if (this._heatmapKey === key && !this.data.yearlyError) return
    const seq = ++this._yearlySeq
    if (!counts) this.setData({ yearlyLoading: true, yearlyError: false })
    try {
      const points = !counts && yearly.activeDays ? await studyReads.get(api, '/stats/trends', { days: 365 }) : []
      if (!this._alive || !this._visible || seq !== this._yearlySeq || !this._sameSession()) return
      const weeks = this._buildHeatmapWeeks(points, counts)
      this._heatmapKey = key
      this.setData({ yearlyLoading: false, yearlyError: false, yearlyHeatmapWeeks: weeks })
    } catch (e) {
      if (!this._alive || !this._visible || seq !== this._yearlySeq) return
      console.error('[dashboard] yearly heatmap load failed', e)
      this.setData({ yearlyLoading: false, yearlyError: true })
    }
  },

  _buildHeatmapWeeks(trends, counts) {
    if (counts && calendarWeeks.has(counts)) return calendarWeeks.get(counts)
    const byDate = {}
    ;(trends || []).forEach(t => { if (t && t.date) byDate[t.date] = t })
    const cells = []
    const now = Date.now()
    for (let i = 364; i >= 0; i--) {
      const date = getChinaDate(-i, now)
      const src = byDate[date] || {}
      const q = counts ? counts[364 - i] : src.questions || 0
      cells.push({ date, questions: q, heatClass: q === 0 ? '' : q <= 5 ? 'lv1' : q <= 15 ? 'lv2' : q <= 30 ? 'lv3' : 'lv4' })
    }
    const weeks = []
    for (let i = 0; i < cells.length; i += 7) {
      weeks.push({ key: 'w' + i, days: cells.slice(i, i + 7) })
    }
    if (counts) calendarWeeks.set(counts, weeks)
    return weeks
  },

  // ── LLM Analysis ──
  onGenerateLlmAnalysis() {
    if (this.data.llmAnalysisLoading) return

    // 正常 AI 结果限制一分钟重复生成；本地降级结果允许更快重试模型。
    if (this.data.llmAnalysisGeneratedAt) {
      const generatedAt = parseServerUtc(this.data.llmAnalysisGeneratedAt)
      const elapsed = Number.isFinite(generatedAt) ? Date.now() - generatedAt : Infinity
      const isFallback = this.data.llmAnalysis && this.data.llmAnalysis.generated === false
      const cooldown = isFallback ? DASHBOARD_AI_FALLBACK_COOLDOWN_MS : DASHBOARD_AI_SUCCESS_COOLDOWN_MS
      if (elapsed >= 0 && elapsed < cooldown) {
        wx.showToast({
          title: isFallback ? '刚刚已生成数据诊断，请稍后重试 AI' : '刚刚已生成分析，可稍后再试',
          icon: 'none',
        })
        return
      }
    }

    this.setData({ llmAnalysisLoading: true, llmAnalysisError: null })
    this._doLlmAnalysis()
  },

  async _doLlmAnalysis() {
    const days = this.data.trendDays
    try {
      const res = await api.post('/stats/dashboard-llm-analysis', {
        trend_days: days,
      }, { timeout: DASHBOARD_AI_HTTP_TIMEOUT_MS })
      if (!this._alive) return
      this.setData({
        llmAnalysis: res,
        llmAnalysisDays: days,
        llmAnalysisLoading: false,
        llmAnalysisError: null,
        llmAnalysisGeneratedAt: res.generated_at || new Date().toISOString(),
      })
    } catch (e) {
      console.error('[dashboard] LLM analysis failed', e)
      if (!this._alive) return
      const message = e && typeof e.message === 'string' && e.message.trim()
        ? e.message.trim()
        : 'AI 分析生成失败，请稍后重试'
      if (this.data.llmAnalysis) {
        // A retry must not discard an already usable data diagnosis / previous
        // analysis merely because the provider is temporarily unavailable.
        this.setData({ llmAnalysisLoading: false, llmAnalysisError: null })
        wx.showToast({ title: 'AI 重试失败，已保留当前诊断', icon: 'none' })
      } else {
        this.setData({ llmAnalysisLoading: false, llmAnalysisError: message })
      }
    }
  },

  onRetryLlmAnalysis() {
    if (this.data.llmAnalysisLoading) return

    const isFallback = this.data.llmAnalysis && this.data.llmAnalysis.generated === false
    if (isFallback && this.data.llmAnalysisGeneratedAt) {
      const generatedAt = parseServerUtc(this.data.llmAnalysisGeneratedAt)
      const elapsed = Number.isFinite(generatedAt) ? Date.now() - generatedAt : Infinity
      if (elapsed >= 0 && elapsed < DASHBOARD_AI_FALLBACK_COOLDOWN_MS) {
        wx.showToast({ title: '刚刚已尝试 AI，请稍后再试', icon: 'none' })
        return
      }
    }

    this.setData({ llmAnalysisError: null, llmAnalysisLoading: true })
    this._doLlmAnalysis()
  },

  onClearLlmAnalysis() {
    this.setData({ llmAnalysis: null, llmAnalysisError: null, llmAnalysisGeneratedAt: null, llmAnalysisDays: null })
  },

  _showAppOptions(opts) {
    const dialog = this.selectComponent('#appDialog')
    if (!dialog || typeof dialog.showOptions !== 'function') return Promise.resolve(-1)
    return dialog.showOptions(opts || {})
  },

  async onLlmFeedback() {
    const types = ['内容有误', '建议不准确', '其他问题']
    const index = await this._showAppOptions({ title: '反馈这次分析', items: types })
    if (index < 0) return
    const feedbackType = types[index] || '其他问题'
    try {
      await api.post('/ai/feedback', { source: 'dashboard', feedback_type: feedbackType })
      wx.showToast({ title: '反馈已提交，感谢您的帮助', icon: 'success' })
    } catch (_) {
      wx.showToast({ title: '反馈提交失败，请稍后重试', icon: 'none' })
    }
  },

  // ── Navigation ──
  goTo(url, opts, event) {
    var self = this
    pageNavigation.open(this, event, url, {
      fail: function() {
        if (opts && opts.refreshOnReturn) self._forceRefreshOnNextShow = false
        wx.showToast({ title: '跳转失败', icon: 'none' })
      },
    })
  },

  onToggleEstimate() {
    this.setData({ showEstimateDetails: !this.data.showEstimateDetails })
  },

  onEstimateHelp() {
    const { projected, questions, hasScore } = this.data.a1.conversion
    const lines = ['累计正确率包含重复作答。']
    if (projected && questions > 0) {
      lines.push(`408 预估分只看 ${questions} 道题的首次作答。近期作答的额外权重每 30 天减半。`)
      lines.push('为减小波动，假设每科多答对、答错各一题，再按考纲分值折算求和。')
    } else if (!projected) {
      lines.push('408 预估分按各科累计正确率和考纲分值折算，包含重复作答。')
    }
    if (!hasScore) lines.push('四科都练过后显示预估总分。')
    this.selectComponent('#appDialog').show({
      title: '分数怎么算？',
      message: lines.join('\n\n'),
      scenario: 'info',
      confirmText: '知道了',
      showCancel: false,
      hideIcon: true,
      hideEyebrow: true,
      hideAccent: true,
      maskClose: true,
    })
  },

  onToggleBudget() {
    this.setData({ showBudgetPanel: !this.data.showBudgetPanel })
  },

  onSelectCause(e) {
    const cause = e.currentTarget.dataset.cause
    if (!cause) return
    this.setData({ selectedCause: this.data.selectedCause === cause ? 'all' : cause })
  },

  onWeakTap(e) {
    const ds = e.currentTarget.dataset
    if (ds.inBook === false || ds.inBook === 'false') return
    const hasTopic = ds.hasTopic === true || ds.hasTopic === 'true'
    if (hasTopic && ds.topic) {
      this.goTopicWrongBook(e)
      return
    }
    if (ds.subjectId != null && ds.subjectId !== '') {
      this.goSubjectWrongBook(e)
      return
    }
    this.goWrongBook(e)
  },

  goReview(event) {
    this._forceRefreshOnNextShow = true
    this.goTo('/subpackages/study/review-today/review-today', { refreshOnReturn: true }, event)
  },

  goPractice(event) {
    if (this._guestMode) {
      pageNavigation.open(this, event, '/subpackages/study/practice/practice?guest=1', { motionTitle: '继续练习' })
      return
    }
    this._forceRefreshOnNextShow = true
    pageNavigation.open(this, event, '/subpackages/study/practice/practice', { motionTitle: '继续练习' })
  },

  goPendingDiagnoses() {
    this._forceRefreshOnNextShow = true
    this.goTo('/subpackages/study/wrong-book/wrong-book?pending_days=' + this.data.trendDays, { refreshOnReturn: true })
  },

  goWrongBook(event) {
    if (this._guestMode) {
      pageNavigation.open(this, event, '/subpackages/study/wrong-book/wrong-book?guest=1')
      return
    }
    this.goTo('/subpackages/study/wrong-book/wrong-book')
  },

  goSubjectWrongBook(e) {
    const subjectId = e.currentTarget.dataset.subjectId
    if (subjectId == null || subjectId === '') return
    this.goTo('/subpackages/study/wrong-book/wrong-book?subject_id=' + encodeURIComponent(subjectId))
  },

  goTopicWrongBook(e) {
    const { topic, subjectId, knowledgePointId, unmasteredOnly } = e.currentTarget.dataset
    if (!topic) return
    const params = ['topic=' + encodeURIComponent(topic), 'from=report']
    if (Number(knowledgePointId) > 0) {
      params.push('knowledge_point_id=' + encodeURIComponent(knowledgePointId))
    } else if (Number(subjectId) > 0) {
      params.push('subject_id=' + encodeURIComponent(subjectId))
    }
    if (unmasteredOnly === true || unmasteredOnly === 'true') params.push('unmastered_only=1')
    this._forceRefreshOnNextShow = true
    this.goTo('/subpackages/study/wrong-book/wrong-book?' + params.join('&'), { refreshOnReturn: true })
  },

  goAnalysisAction(e) {
    const type = e.currentTarget.dataset.type
    if (type === 'review') this.goReview(e)
    else if (type === 'subject') this.onWeakTap(e)
    else if (type === 'wrong') this.goWrongBook(e)
    else this.goPractice(e)
  },

  onRetry() {
    if (this._guestMode) return
    this.loadDashboard({ mode: 'initial' })
  },
})
