/**
 * Pure exam result formatting and label rules shared by the result page.
 */

function clamp(value, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, n))
}

function percentNumber(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.round(clamp(n <= 1 ? n * 100 : n, 0, 100))
}

function compactDuration(sec) {
  const total = Math.max(0, Math.round(Number(sec) || 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad2 = n => String(n).padStart(2, '0')
  return h > 0 ? `${pad2(h)}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`
}

function compactScore(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  if (Math.abs(n - Math.round(n)) < 0.001) return String(Math.round(n))
  return n.toFixed(1).replace(/\.0$/, '')
}

function normalizeName(value, fallback) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  return text || fallback || '未命名知识点'
}

function shortName(value, maxLength = 8) {
  const text = normalizeName(value, '')
  if (text.length <= maxLength) return text
  return `${text.slice(0, Math.max(2, maxLength - 1))}…`
}

function masteryTag(accuracyPct) {
  const pct = clamp(accuracyPct, 0, 100)
  if (pct >= 85) return { label: '优秀', tone: 'excellent' }
  if (pct >= 70) return { label: '良好', tone: 'good' }
  return { label: '待提升', tone: 'weak' }
}

function encouragement(scoreRatePct, accuracyPct) {
  const value = Math.max(scoreRatePct, accuracyPct)
  if (value >= 90) return '状态很棒！'
  if (value >= 80) return '表现不错！'
  if (value >= 60) return '继续保持！'
  return '再接再厉！'
}

function encouragementTail(wrongCount, unansweredCount) {
  const wrong = Math.max(0, Number(wrongCount) || 0)
  const unanswered = Math.max(0, Number(unansweredCount) || 0)
  if (wrong > 0) return '，继续查漏补缺'
  if (unanswered > 0) return `，还有 ${unanswered} 道题未作答`
  return '，继续保持！'
}

module.exports = {
  clamp,
  percentNumber,
  compactDuration,
  compactScore,
  normalizeName,
  shortName,
  masteryTag,
  encouragement,
  encouragementTail,
}
