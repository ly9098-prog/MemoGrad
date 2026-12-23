const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const model = require('../pages/dashboard/dashboard.model')

function makeDashboard(api, charts) {
  const filename = require.resolve('../pages/dashboard/dashboard')
  const localRequire = createRequire(filename)
  let page
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    Page(definition) { page = definition },
    require(name) {
      if (name === '../../utils/api') return api
      if (name === './dashboard.charts' && charts) return charts
      return localRequire(name)
    },
    clearTimeout,
  })
  page.data.hero = model.buildHero({ total_questions: 20 })
  return Object.assign(page, {
    _alive: true,
    _visible: true,
    setData(patch, callback) {
      for (const [path, value] of Object.entries(patch)) {
        if (path.startsWith('a1.')) {
          if (!this.data.a1) this.data.a1 = {}
          this.data.a1[path.slice(3)] = value
        } else this.data[path] = value
      }
      if (callback) callback()
    },
    _scheduleTrendDraw: charts ? page._scheduleTrendDraw : () => {},
  })
}

test('growth keeps one level label and caps progress at level five', () => {
  const progressing = model.buildGrowth({ level: 4, level_title: 'Lv4 高效进阶', level_progress_pct: 72 })
  assert.equal(progressing.levelTitle, '高效进阶')
  assert.equal(progressing.isMaxLevel, false)
  assert.equal(progressing.levelProgressPct, 72)
  const full = model.buildGrowth({ level: 5, level_title: 'Lv.5 上岸冲刺', level_progress_pct: 0 })
  assert.equal(full.levelTitle, '上岸冲刺')
  assert.equal(full.isMaxLevel, true)
  assert.equal(full.levelProgressPct, 100)
})

test('the yearly calendar loads on report commit and ignores stale responses after a refresh', async () => {
  const { getChinaDate } = require('../utils/china-time')
  const requests = []
  const page = makeDashboard({
    get(url, params) {
      assert.equal(url, '/stats/trends')
      assert.equal(params.days, 365)
      return new Promise(resolve => requests.push(resolve))
    },
  })
  page._startNumberReveal = () => {}
  const commit = total => page._commitDashboard({
    hasData: true, hero: page.data.hero, yearly: { activeDays: 1, totalQuestions: total },
  }, 'refresh', false)
  commit(2)
  commit(36)
  requests[1]([{ date: getChinaDate(), questions: 36 }])
  requests[0]([{ date: getChinaDate(), questions: 2 }])
  await new Promise(resolve => setImmediate(resolve))
  const days = page.data.yearlyHeatmapWeeks.flatMap(week => week.days)
  assert.equal(days.length, 365)
  assert.equal(days.at(-1).questions, 36)
  commit(36)
  assert.equal(requests.length, 2)
})

test('report starts independent reads together and reuses the embedded calendar', async () => {
  const { getChinaDate } = require('../utils/china-time')
  const calls = []
  let resolveOverview
  const page = makeDashboard({
    get(url) {
      calls.push(url)
      if (url === '/stats/dashboard-v2') return new Promise(resolve => { resolveOverview = resolve })
      if (url === '/wrong-questions/diagnosis/stats') return Promise.resolve({ pending_question_count: 4 })
      return Promise.resolve({ weekly_consistency: { data_available: true, active_days: 6 } })
    },
  })
  page._startNumberReveal = () => {}
  const ready = page.loadDashboard()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.length, 3)
  assert.equal(page.data.a1, null)
  resolveOverview({
    overview: { total_questions: 12, today_questions: 12 },
    subjects: [{ subject_code: 'data_structure', total_questions: 12 }],
    yearly_summary: { active_days: 1, total_questions: 12, end_date: getChinaDate(),
      daily_questions: [...Array(364).fill(0), 12] },
  })
  await ready
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page.data.yearlyHeatmapWeeks.at(-1).days.at(-1).questions, 12)
  assert.equal(page.data._animTodayQuestions, 12)
  assert.equal(page.data.a1.matrix.pendingCount, 4)
  assert.equal(page._insights.weeklyConsistency.activeDays, 6)
  assert.equal(calls.length, 3)
})

test('report topics open the entire filtered book and clear the point and mastery constraints together', async () => {
  const { fixture } = require('./helpers/wrong-book-lifecycle-fixture')
  const report = makeDashboard({})
  let route
  report.goTo = url => { route = url }
  const topic = 'TCP/IP & 100% 命中率'
  const weak = model.buildWeakTop3(model.buildInsights({
    weak_topic_ranking: { data_available: true, items: [
      { knowledge_point_id: 17, name: topic, subject_id: 4, in_book: true },
      { knowledge_point_id: 18, name: '已移除', in_book: false },
    ] },
  }), null).items
  report.onWeakTap({ currentTarget: { dataset: weak[1] } })
  assert.equal(route, undefined)
  for (const [handler, dataset, expected] of [
    ['goTopicWrongBook', { topic, knowledgePointId: 17, unmasteredOnly: true },
      { topic, knowledge_point_id: 17, unmastered_only: true }],
    ['onWeakTap', { ...weak[0], topic: weak[0].rawName }, { topic, knowledge_point_id: 17 }],
    ['onWeakTap', { topic, subjectId: 4, hasTopic: true }, { topic, subject_id: 4 }],
  ]) {
    route = undefined
    report[handler]({ currentTarget: { dataset } })
    const { page, methods } = fixture()
    page._updateFilterCount = methods._updateFilterCount
    const query = route.split('?')[1]
    page.onLoad(Object.fromEntries(query.split('&').map(pair => pair.split('='))))
    assert.equal(page.data.activeView, 'all')
    assert.deepEqual({ ...page._filterParams() }, expected)
    page.clearTopic()
    assert.deepEqual({ ...page._filterParams() }, expected.subject_id
      ? { product_scope: 'exam408', subject_id: 4 } : { product_scope: 'exam408' })
    page.resetFilters()
    assert.equal(page.data.filterCount, 0)
  }
})

test('pending diagnosis opens the matching all-questions view and follows the selected period', async () => {
  const { fixture } = require('./helpers/wrong-book-lifecycle-fixture')
  const report = makeDashboard({})
  const matrix = model.buildCauseMatrix({ total_errors: 9, unknown_count: 7, pending_question_count: 3 })
  assert.equal(matrix.pendingCount, 3)
  assert.equal(matrix.barSegments.find(segment => segment.key === 'unknown').pct, 77.8)
  assert.equal(model.buildCauseMatrix({ total_errors: 9, unknown_count: 7 }).pendingCount, 0)
  for (const days of [7, 30, 90]) {
    report.data.trendDays = days
    let url
    report.goTo = route => { url = route }
    report.goPendingDiagnoses()
    assert.equal(report._forceRefreshOnNextShow, true)
    assert.equal(url, '/subpackages/study/wrong-book/wrong-book?pending_days=' + days)
    const { page, methods, stubs } = fixture()
    page._updateFilterCount = methods._updateFilterCount
    page.onLoad(Object.fromEntries(new URLSearchParams(url.split('?')[1])))
    assert.equal(page.data.activeView, 'all')
    assert.equal(page.data.filterCount, 1)
    assert.equal(page._hasFilters(), true)
    assert.deepEqual({ ...page._filterParams() }, { pending_days: days })
    const calls = []
    const api = stubs['../../../utils/api']
    api.get = async (path, params) => {
      calls.push([path, { ...params }])
      return { items: [], total: 0, total_pages: 0 }
    }
    page._alive = true
    page._buildAnalysis = () => ({})
    page._syncSelectionState = () => {}
    await methods.loadList.call(page, true)
    assert.deepEqual(calls, [
      ['/wrong-questions', { page: 1, page_size: 20, pending_days: days }],
      ['/wrong-questions/task-flow', { preview_size: 3, pending_days: days }],
    ])
    page.resetFilters()
    assert.equal(page.data.filterCount, 0)
    assert.deepEqual({ ...page._filterParams() }, { product_scope: 'exam408' })
  }
})

test('only the latest period updates the trend, weak points and error matrix', async () => {
  const requests = new Map()
  const periods = []
  const page = makeDashboard({
    get(url, params) {
      if (url === '/stats/dashboard-v2') {
        return new Promise(resolve => requests.set(params.trend_days, resolve))
      }
      periods.push([url, params.days || params.window_days])
      return {}
    },
  })
  const older = page._loadTrendData(30)
  const newer = page._loadTrendData(90)
  requests.get(90)({ trends: { days: 90, points: [{ questions: 5 }] } })
  await newer
  requests.get(30)({ trends: { days: 30, points: [{ questions: 2 }] } })
  await older
  assert.equal(page.data.trendDays, 90)
  assert.equal(page.data.trend.totalQuestions, 5)
  assert.deepEqual(periods, [['/wrong-questions/diagnosis/stats', 90], ['/stats/dashboard-insights', 90]])
})

test('a failed tab switch keeps the visible series and retries the requested period', async () => {
  const api = { get() { throw new Error('offline') } }
  const page = makeDashboard(api)
  const previous = model.buildTrends({ points: [{ questions: 12 }] })
  page.data.trend = previous
  await page._loadTrendData(30)
  assert.equal(page.data.trend, previous)
  assert.equal(page.data._activeTabDays, 7)
  assert.match(page.data.trendError, /30/)
  let retried
  api.get = (url, params) => {
    if (url === '/stats/dashboard-v2') {
      retried = params.trend_days
      return { trends: { days: retried, points: [{ questions: 7 }] } }
    }
    return {}
  }
  page.onRetryTrend()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(retried, 30)
  assert.equal(page.data.trendDays, 30)
  assert.equal(page.data.trendError, null)
})

test('accuracy draws a real zero and leaves an inactive day blank', async () => {
  const markers = new Map()
  const lines = []
  const ctx = new Proxy({
    arc(x, y) { markers.set(x, y) },
    lineTo(x, y) { lines.push([x, y]) },
    createLinearGradient() { return { addColorStop() {} } },
  }, { get: (target, key) => target[key] || (() => {}) })
  const query = {
    in() { return this }, select() { return this }, exec() {},
    boundingClientRect(callback) { callback({ width: 300, height: 200 }); return this },
  }
  const chart = { exports: {} }
  const filename = require.resolve('../pages/dashboard/dashboard.charts')
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module: chart,
    wx: { createSelectorQuery: () => query, createCanvasContext: () => ctx },
  })
  chart.exports.drawTrendChart('trend-chart', {}, [
    { questions: 1, accuracy: 0 }, { questions: 0 }, { questions: 2, accuracy: 1 },
  ])
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual([...markers], [[38, 170], [282, 16]])
  assert.equal(lines.length, 5, 'only horizontal gridlines should be drawn')
})

test('late canvas callbacks cannot swap the old metric over a newer selection', () => {
  const draws = []
  const page = makeDashboard({}, {
    drawTrendChart(id, _page, _points, options) { draws.push({ id, ...options }) },
  })
  page._chartTrend = model.buildTrends({ points: [{ questions: 12 }] })
  page._scheduleTrendDraw()
  page.onTrendMetric({ currentTarget: { dataset: { metric: 'questions' } } })
  assert.equal(page.data.visibleChart, 0)
  assert.equal(draws[1].id, 'trend-chart-1')
  assert.equal(draws[1].metric, 'questions')
  draws[0].onDrawn()
  assert.equal(page.data.visibleChart, 0)
  draws[1].onDrawn()
  assert.equal(page.data.visibleChart, 1)
  page._scheduleTrendDraw()
  assert.equal(draws[2].id, 'trend-chart-0')
  page._visible = false
  draws[2].onDrawn()
  assert.equal(page.data.visibleChart, 1)
})

test('local filters slice adjacent periods without reloading the dashboard or changing the estimate', async () => {
  const requests = []
  const page = makeDashboard({ get(url) { requests.push(url); return {} } })
  const history = Array.from({ length: 180 }, (_, index) => ({
    questions: index + 1, correct: index, accuracy: index / (index + 1),
  }))
  const subjects = ['data_structure', 'computer_organization', 'operating_system', 'computer_network']
  const models = page._buildDashboardModels({
    overview: { total_questions: 20, accuracy: 0.8 },
    subjects: [{ subject_code: 'data_structure', total_questions: 10, accuracy: 0.9 }],
    trends: { days: 90, points: history.slice(90), previous_points: history.slice(0, 90) },
    exam408_estimate: {
      questions: 20, total: 76,
      items: subjects.map((code, index) => ({
        subject_code: code, questions: 5, estimated_rate: 0.5,
        points: [23, 23, 18, 12][index], full_points: [45, 45, 35, 25][index],
      })),
    },
  }, [])
  assert.equal(models.trend.days, 7)
  assert.equal(models.hero.totalAccuracyPct, 80)
  assert.equal(models.a1.conversion.items[0].accuracyPct, 90)
  assert.equal(models.a1.conversion.items[0].est, 23)
  assert.equal(models.trend.points[0].questions, 174)
  page._startNumberReveal = () => {}
  page._commitDashboard(models, 'initial', true)
  for (const days of [30, 90, 7]) {
    await page._loadTrendData(days)
    const { a1 } = page.data
    const trend = page._chartTrend
    assert.equal(page.data.trend.totalQuestions, trend.totalQuestions)
    assert.equal(page.data.trend.points, undefined)
    assert.equal(page.data.trend.previousPoints, undefined)
    assert.equal(trend.points.length, days)
    assert.equal(trend.previousPoints.length, days)
    assert.equal(trend.previousPoints.at(-1).questions, 180 - days)
    assert.equal(trend.points[0].questions, 181 - days)
    assert.equal(a1.conversion.estTotal, 76)
    assert.equal(a1.conversion.projected, true)
  }
  assert.ok(!requests.includes('/stats/dashboard-v2'))
})
