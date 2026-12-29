const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const model = require('../pages/dashboard/dashboard.model')
const { buildTrendPlot } = require('../pages/dashboard/dashboard.charts')
const { smoothSegments } = require('../pages/dashboard/utils/trend-accuracy')
const { trendProbe } = require('../pages/dashboard/utils/trend-interaction')

function makeDashboard(api, wx) {
  const filename = require.resolve('../pages/dashboard/dashboard')
  const localRequire = createRequire(filename)
  let page
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    Page(definition) { page = definition },
    require(name) {
      if (name === '../../utils/api') return api
      return localRequire(name)
    },
    wx,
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
    _scheduleTrendDraw: wx ? page._scheduleTrendDraw : () => {},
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

test('accuracy bridges inactive days without a zero observation and marks the last point once', () => {
  const { buildTrendPlot } = require('../pages/dashboard/dashboard.charts')
  const trend = model.buildTrends({ points: [
    { questions: 1, accuracy: 0 }, { questions: 0 }, { questions: 2, accuracy: 1 },
  ] })
  const plot = buildTrendPlot(trend, 'accuracy', 244, 154)
  assert.deepEqual(plot.dots.map(p => [p.x, p.y]), [[244, 154]])
  const svg = decodeURIComponent(plot.image.split(',')[1])
  assert.match(svg, /M0 154L244 0/)
  assert.match(svg, /stroke-dasharray="3 3"/)
  assert.doesNotMatch(svg, /fill="url/)
})

test('metric switches replace geometry atomically and reject stale layout callbacks', () => {
  const pending = []
  const page = makeDashboard({}, { createSelectorQuery() { return {
    in() { return this }, select() { return this }, exec() {},
    boundingClientRect(callback) { pending.push(callback); return this },
  } } })
  const points = [{ questions: 12, correct: 6 }, { questions: 4, correct: 3 }]
  page._chartTrend = model.buildTrends({ points, previous_points: points })
  page._scheduleTrendDraw()
  const switchTo = metric => page.onTrendMetric({ currentTarget: { dataset: { metric } } })
  switchTo('questions')
  pending[1]({ width: 244, height: 154 })
  pending[0]({ width: 120, height: 90 })
  assert.equal(page.data.trendPlot.bars.length, 6)
  assert.equal(page.data.trendPlot.image, '')
  switchTo('accuracy')
  assert.equal(page.data.trendPlot.bars.length, 0)
  assert.match(decodeURIComponent(page.data.trendPlot.image.split(',')[1]), /C/)
  assert.equal(page.data.trendPlot.reference.label, '上期均值 56%')
  assert.equal(page.data.trendPlot.dots.at(-1).x, 244)
  assert.equal(pending.length, 2)

})

// Static template guards prevent native-layer regressions; they cannot prove
// compositing or accessibility behavior on a real WeChat device.
test('trend template avoids native canvas and gives the chart one accessible summary', () => {
  const markup = fs.readFileSync(require('node:path').join(__dirname, '../pages/dashboard/dashboard.wxml'), 'utf8')
  assert.doesNotMatch(markup, /<canvas\b|canvas-id=|chart-layer/)
  const plot = markup.match(/<view class="trend-plot"[^>]+>/)[0]
  assert.match(plot, /aria-role="img"/)
  for (const field of ['trendDays', 'trendMetric', 'trend.avgAccuracyPct', 'trend.totalQuestions', 'trend.activeDays', 'trend.accuracyCompareText', 'trend.questionsCompareText']) {
    assert.ok(plot.includes(field), 'accessible summary needs ' + field)
  }
  const primitives = markup.split('\n').filter(line => line.includes('wx:for="{{trendPlot.'))
  assert.equal(primitives.length, 4)
  assert.ok(primitives.every(line => line.includes('aria-hidden="true"')))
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

test('previous reference preserves the weighted comparison mean, including an observed zero', () => {
  const points = [{ questions: 1, accuracy: 1, correct: 1 }]
  const previous = [{ questions: 1, correct: 1 }, { questions: 99, correct: 0 }, { questions: 0 }]
  const trend = model.buildTrends({ points, previous_points: previous })
  const plot = buildTrendPlot(trend, 'accuracy', 240, 100)
  assert.equal(trend.previousAvgAccuracyPct, 1)
  assert.equal(plot.reference.label, '上期均值 1%')
  assert.match(decodeURIComponent(plot.image), /M0 99H240/)
  const explicit = model.buildTrends({ points, previous_points: previous, previous_avg_accuracy: .4242 })
  const explicitPlot = buildTrendPlot(explicit, 'accuracy', 240, 100)
  assert.equal(explicitPlot.reference.label, '上期均值 42%')
  assert.match(decodeURIComponent(explicitPlot.image), /M0 57.58H240/)
  for (const previous_points of [[], [{ questions: 0 }]]) {
    const empty = buildTrendPlot(model.buildTrends({ points, previous_points }), 'accuracy', 240, 100)
    assert.equal(empty.reference, null)
    assert.doesNotMatch(decodeURIComponent(empty.image), /stroke-dasharray="4 4"/)
  }
  const zero = buildTrendPlot(model.buildTrends({ points, previous_points: [{ questions: 4, correct: 0 }] }), 'accuracy', 240, 100)
  assert.equal(zero.reference.label, '上期均值 0%')
})

test('monotone cubic curves remain within every pair of observations without overshoot', () => {
  const samples = [[0, 100, 0, 100], [50, 50, 50], [0, 5, 95, 100], [100, 1, 0, 80],
    Array.from({ length: 90 }, (_, index) => (index * 47) % 101)]
  for (const values of samples) {
    const segments = smoothSegments(values.map((y, index) => ({ x: index * 3, y })))
    assert.equal(segments.length, values.length - 1)
    for (const segment of segments) {
      let previous = segment.start.y
      for (let step = 0; step <= 100; step++) {
        const time = step / 100
        const inverse = 1 - time
        const value = inverse ** 3 * segment.start.y + 3 * inverse ** 2 * time * segment.first.y
          + 3 * inverse * time ** 2 * segment.second.y + time ** 3 * segment.end.y
        assert.ok(value >= Math.min(segment.start.y, segment.end.y) - 1e-8)
        assert.ok(value <= Math.max(segment.start.y, segment.end.y) + 1e-8)
        assert.ok((value - previous) * (segment.end.y - segment.start.y) >= -1e-8)
        previous = value
      }
    }
  }
  assert.deepEqual(smoothSegments([]), [])
  assert.deepEqual(smoothSegments([{ x: 0, y: 1 }]), [])
})

test('7/30/90-day plots bridge only bounded gaps and retain exact per-date hit testing', () => {
  for (const days of [7, 30, 90]) {
    const points = Array.from({ length: days }, (_, index) => ({
      date: new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
      questions: index === 1 || index === 2 || index === days - 2 ? 1 : 0,
      correct: index === 1 ? 0 : 1, accuracy: index === 1 ? 0 : 1,
    }))
    const trend = model.buildTrends({ points, previous_points: points })
    const original = JSON.stringify(trend)
    const plot = buildTrendPlot(trend, 'accuracy', 270, 160)
    const svg = decodeURIComponent(plot.image)
    assert.equal((svg.match(/stroke-dasharray="3 3"/g) || []).length, 1)
    assert.equal((svg.match(/stroke-dasharray="4 4"/g) || []).length, 1)
    assert.equal(plot.dots.length, 1)
    assert.equal(plot.dots[0].x, Math.round(270 * (days - 2) / (days - 1) * 1000) / 1000)
    assert.match(svg, /linearGradient/)
    assert.match(svg, /C/)
    for (let index = 0; index < days; index++) {
      const probe = trendProbe(trend, 270, 160, 270 * index / (days - 1))
      assert.equal(probe.index, index)
      assert.equal(probe.date, points[index].date)
      assert.equal(probe.active, points[index].questions > 0)
      assert.equal(probe.label, points[index].questions ? `正确率 ${points[index].accuracy * 100}%` : '当日无练习')
      assert.ok(probe.left >= 0 && probe.left + probe.width <= 270)
      if (!probe.active) assert.equal(probe.y, null)
    }
    assert.equal(JSON.stringify(trend), original)
    assert.equal(trendProbe(trend, 270, 160, -20).index, 0)
    assert.equal(trendProbe(trend, 270, 160, 300).index, days - 1)
  }
})

test('single/empty plots have no invented curves or extrapolated observations', () => {
  for (const accuracy of [0, 1, -.5, 1.5]) {
    const trend = model.buildTrends({ points: [{ date: '2026-12-29', questions: 1, accuracy }] })
    const plot = buildTrendPlot(trend, 'accuracy', 200, 100)
    assert.equal(plot.dots.length, 1)
    assert.equal(plot.dots[0].x, 100)
    assert.ok(plot.dots[0].y >= 0 && plot.dots[0].y <= 100)
    assert.doesNotMatch(decodeURIComponent(plot.image), /<path/)
  }
  const inactive = model.buildTrends({ points: Array.from({ length: 90 }, () => ({ questions: 0 })) })
  const empty = buildTrendPlot(inactive, 'accuracy', 200, 100)
  assert.deepEqual(empty.dots, [])
  assert.doesNotMatch(decodeURIComponent(empty.image), /<path/)
  assert.equal(trendProbe(inactive, 200, 100, 75).label, '当日无练习')
  assert.equal(trendProbe(inactive, 0, 100, 75), null)
})

test('previous aggregate changes invalidate geometry even with unchanged daily observations', () => {
  const page = makeDashboard({})
  const trend = model.buildTrends({ points: [{ questions: 1, accuracy: .5 }] })
  assert.equal(page._trendSignatureChanged(trend), true)
  assert.equal(page._trendSignatureChanged(trend), false)
  for (const field of ['previousTotalQuestions', 'previousActiveDays', 'previousAvgAccuracy', 'previousAvgAccuracyPct']) {
    const updated = { ...trend, [field]: (trend[field] || 0) + 1 }
    assert.equal(page._trendSignatureChanged(updated), true, field)
    assert.equal(page._trendSignatureChanged(updated), false, field)
    page._trendSignatureChanged(trend)
  }
})

function inspectionPage() {
  const pending = []
  const page = makeDashboard({ get: () => ({}) }, { createSelectorQuery() { return {
    in() { return this }, select() { return this }, exec() {},
    boundingClientRect(callback) { pending.push(callback); return this },
  } } })
  page._scheduleTrendDraw = () => {}
  page._chartTrend = model.buildTrends({ points: [
    { date: '2026-12-27', questions: 1, accuracy: 0 },
    { date: '2026-12-28', questions: 0 },
    { date: '2026-12-29', questions: 1, accuracy: 1 },
  ] })
  page._trendSize = { width: 200, height: 100 }
  return { page, pending, rect: { left: 20, top: 50, width: 200, height: 100 } }
}

test('touch inspection clears on release, cancellation, scroll and stale measurement', () => {
  const { page, pending, rect } = inspectionPage()
  const event = (clientX, clientY = 75) => ({ touches: [{ clientX, clientY }] })
  page.onTrendInspectStart(event(20))
  pending.shift()(rect)
  assert.equal(page.data.trendProbe.label, '正确率 0%')
  page.onTrendInspectMove(event(120))
  assert.equal(page.data.trendProbe.label, '当日无练习')
  page.onTrendInspectEnd()
  assert.equal(page.data.trendProbe, null)
  page.onTrendInspectStart(event(20))
  page.onTrendInspectCancel()
  pending.shift()(rect)
  assert.equal(page.data.trendProbe, null)
  page.onTrendInspectStart(event(120))
  pending.shift()(rect)
  page.onTrendInspectMove(event(121, 100))
  assert.equal(page.data.trendProbe, null)
  page.onTrendInspectTap({ detail: { x: 120 } })
  assert.equal(pending.length, 0)
})

test('tap inspection expires and clears immediately on metric/period/lifecycle changes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { page, pending, rect } = inspectionPage()
  const show = () => {
    page.onTrendInspectStart({ touches: [{ clientX: 120, clientY: 75 }] })
    pending.shift()(rect)
    page.onTrendInspectEnd()
    page.onTrendInspectTap({ detail: { x: 120 } })
    pending.shift()(rect)
    assert.ok(page.data.trendProbe)
  }
  show()
  t.mock.timers.tick(1800)
  assert.equal(page.data.trendProbe, null)
  show()
  page.onTrendMetric({ currentTarget: { dataset: { metric: 'questions' } } })
  assert.equal(page.data.trendProbe, null)
  page.data.trendMetric = 'accuracy'
  for (const days of [30, 90, 7]) {
    show()
    await page._loadTrendData(days)
    assert.equal(page.data.trendProbe, null)
    page._chartTrend = model.buildTrends({ points: [{ questions: 1, accuracy: .5 }] })
  }
  show()
  page.onPageScroll({ scrollTop: 10 })
  assert.equal(page.data.trendProbe, null)
  show()
  page.onHide()
  assert.equal(page.data.trendProbe, null)
  page.onUnload()
  t.mock.timers.tick(2000)
  assert.equal(page.data.trendProbe, null)
})
