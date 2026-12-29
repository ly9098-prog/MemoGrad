const assert = require('node:assert/strict')
const { test } = require('node:test')
const { requestOverview } = require('../subpackages/productivity/pomodoro-stats/overview-request')
const { shiftDate } = require('../subpackages/productivity/pomodoro-stats/date-utils')
const { buildDateViewState } = require('../subpackages/productivity/pomodoro-stats/date-view-state')

const windowFor = end => Array.from({ length: 7 }, (_, index) => ({
  date: shiftDate(end, index - 6), duration_sec: index * 60,
}))

function client(end, trendEnd = end) {
  const calls = []
  let concurrent = 0, maximum = 0
  return {
    calls,
    maximum: () => maximum,
    async get(url, params) {
      calls.push({ url, params })
      if (url.endsWith('history')) return { items: [], total: 0 }
      if (url.endsWith('statistics-overview')) return {
        daily_summary: { date: end, duration_sec: 360 }, trends: windowFor(trendEnd),
      }
      assert.equal(url, '/pomodoro/daily-summary')
      concurrent++; maximum = Math.max(maximum, concurrent)
      await new Promise(resolve => setImmediate(resolve))
      concurrent--
      return { date: params.date, duration_sec: 42, sessions: 1 }
    },
  }
}

test('selected-date overview includes seven consecutive days across year and month boundaries', async () => {
  for (const end of ['2026-12-29', '2026-01-02', '2026-03-01']) {
    const api = client(end)
    const [overview] = await requestOverview(api, end, false)
    assert.deepEqual(overview.trends.map(item => item.date), windowFor(end).map(item => item.date))
    assert.equal(api.calls.length, 2, 'new API uses one overview and one history request')
    assert.equal(overview.trends.at(-1).duration_sec, 360)
  }
})

test('older APIs reuse the overlap and only fetch missing days with bounded concurrency', async () => {
  for (const [end, missing] of [['2026-12-28', 1], ['2026-11-01', 6]]) {
    const api = client(end, '2026-12-29')
    const [overview] = await requestOverview(api, end, false)
    assert.deepEqual(overview.trends.map(item => item.date), windowFor(end).map(item => item.date))
    assert.equal(api.calls.filter(call => call.url.endsWith('daily-summary')).length, missing)
    assert.ok(api.maximum() <= 2)
    assert.equal(overview.trends.at(-1).duration_sec, 360)
  }
})

test('a replaced date stops additional compatibility reads and errors are never converted to zeros', async () => {
  const api = client('2026-11-01', '2026-12-29')
  await requestOverview(api, '2026-11-01', false, () => false)
  assert.equal(api.calls.length, 2)
  const broken = client('2026-11-01', '2026-12-29')
  const get = broken.get.bind(broken)
  broken.get = (url, params) => url.endsWith('daily-summary')
    ? Promise.reject(new Error('offline')) : get(url, params)
  await assert.rejects(requestOverview(broken, '2026-11-01', false), /offline/)
})

test('date view commits trend values and empty state together', () => {
  const base = {
    summary: {}, showDayDistribution: false, effectiveDate: '2026-12-20', todayDate: '2026-12-29',
    formatMin: () => '', formatSelectedDurationLabel: () => '', formatPieDateLabel: () => '',
    hasCrossDayBleedInSubjects: () => false, formatSession: value => value,
    hasDistributionData: items => items.some(item => item.duration_sec > 0),
  }
  for (const duration_sec of [0, 900]) {
    const trends = windowFor(base.effectiveDate).map(item => ({ ...item, duration_sec }))
    const { dataPatch } = buildDateViewState({ ...base, trends })
    assert.equal(dataPatch.trends, trends)
    assert.equal(dataPatch.trendHasData, duration_sec > 0)
  }
})
