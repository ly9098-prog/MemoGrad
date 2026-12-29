const { requestSummary } = require('./summary-request')
const { shiftDate } = require('./date-utils')

async function requestOverview(api, date, viewingToday, isCurrent = () => true) {
  const [overview, history] = await requestSummary(api, '/pomodoro/statistics-overview', date, viewingToday)
  const end = overview.daily_summary && overview.daily_summary.date || date
  const dates = Array.from({ length: 7 }, (_, index) => shiftDate(end, index - 6))
  const byDate = new Map((overview.trends || []).map(item => [item.date, item]))
  // An older API anchors trends to today. Reuse its overlapping days and fetch
  // only missing daily summaries, with at most two requests in flight. Once the
  // API is updated the selected-date overview already contains all seven days.
  if (overview.daily_summary && overview.daily_summary.date) {
    byDate.set(end, overview.daily_summary)
  }
  const missing = dates.filter(day => !byDate.has(day))
  for (let offset = 0; offset < missing.length && isCurrent(); offset += 2) {
    await Promise.all(missing.slice(offset, offset + 2).map(async day => {
      const summary = await api.get('/pomodoro/daily-summary', { date: day })
      byDate.set(day, { ...summary, date: day })
    }))
  }
  return [{ ...overview, trends: dates.map(day => byDate.get(day)).filter(Boolean) }, history]
}

module.exports = { requestOverview }
