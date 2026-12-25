const { cleanUiLabel } = require('./paper-list-mapper')
const { compactDuration, compactScore, percentNumber } = require('./exam-result-view')

function toDate(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatDateParts(value) {
  const date = toDate(value)
  if (!date) return { monthDay: '-- --', month: '日期未知', day: '--', time: '--:--' }
  const pad = (n) => String(n).padStart(2, '0')
  return {
    monthDay: (date.getMonth() + 1) + '/' + date.getDate(),
    month: date.getFullYear() + ' 年 ' + (date.getMonth() + 1) + ' 月',
    day: pad(date.getDate()),
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  }
}

function formatPercent(value) {
  return percentNumber(value) + '%'
}

function paperTypeLabel(type) {
  return type === 'past_exam_choice' ? '真题选择卷' : '模拟选择卷'
}

function buildPaperDisplayTitle(item) {
  const title = cleanUiLabel(item.paper_title, '选择题考试')
  const typeLabel = paperTypeLabel(item.paper_type)
  if (!title) return typeLabel
  if (title.includes(typeLabel)) return title
  if (/^\d{4}$/.test(title)) return `${title} · ${typeLabel}`
  return title
}

function normalizeSummary(summary = {}) {
  return {
    completedCount: Math.max(0, Number(summary.completed_count || 0)),
    averageScoreText: compactScore(summary.average_choice_score),
    averageTotalScoreText: compactScore(summary.average_total_choice_score),
    averageAccuracyText: formatPercent(summary.average_accuracy),
  }
}

function normalizeRows(rows) {
  return (Array.isArray(rows) ? rows : []).map((item) => {
    const date = formatDateParts(item.submitted_at || item.started_at)
    return {
      ...item,
      paperDisplayTitle: buildPaperDisplayTitle(item),
      dateMonthDay: date.monthDay,
      monthLabel: date.month,
      dayText: date.day,
      submittedTimeText: date.time,
      durationText: item.duration_sec == null ? '' : compactDuration(item.duration_sec),
      scoreText: compactScore(item.choice_score),
      totalScoreText: compactScore(item.total_choice_score),
      accuracyText: formatPercent(item.accuracy),
    }
  })
}

function buildTrend(rows) {
  const recent = rows.slice(0, 7).reverse()
  const rates = recent.map(row => percentNumber(row.accuracy))
  // Anchor the scale at zero and label the ceiling even for low-scoring attempts.
  const peak = Math.max(0, ...rates)
  const ceiling = peak ? Math.ceil(peak / 10) * 10 : 100
  return {
    ceiling,
    columns: recent.map((row, index) => ({ ...row, heightPct: rates[index] * 100 / ceiling })),
  }
}

function mergeRows(current, incoming) {
  const merged = []
  const seen = new Set()
  ;[...(Array.isArray(current) ? current : []), ...(Array.isArray(incoming) ? incoming : [])].forEach((item) => {
    const key = String(item && item.attempt_id || '')
    if (!key || seen.has(key)) return
    seen.add(key)
    merged.push(item)
  })
  return merged
}

function buildLegacyOverview(rows) {
  const list = Array.isArray(rows) ? rows : []
  const count = list.length
  const average = (getter) => {
    if (!count) return 0
    return list.reduce((sum, item) => sum + Number(getter(item) || 0), 0) / count
  }
  return {
    summary: {
      completed_count: count,
      average_choice_score: average((item) => item.choice_score),
      average_total_choice_score: average((item) => item.total_choice_score),
      average_accuracy: average((item) => item.accuracy),
    },
    items: list,
    total: count,
    has_more: false,
  }
}

module.exports = { normalizeSummary, normalizeRows, buildTrend, mergeRows, buildLegacyOverview }
