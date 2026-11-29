const { getSubjectShortName } = require('../../utils/subject-meta')

const BUCKETS = {
  high: 'high', high_frequency: 'high', recent: 'recent', recent_added: 'recent',
  mastered: 'mastered', today: 'rest', today_due: 'rest', waiting: 'rest', to_consolidate: 'rest',
}

function questionView(item) {
  const raw = Number(item._masteryPercent)
  const mastery = Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 0
  const color = mastery >= 100 ? '#2E8B57' : mastery < 55 ? '#D97706' : '#1F5E43'
  const reason = item._isTodayDue ? item._taskStatusLabel : item._errorTypeLabel
  return {
    ...item,
    subjectShort: getSubjectShortName(item.subject_code),
    title: item._cleanText || '题目内容待补充',
    mastery,
    masteryLabel: item._masteryLabel || '掌握度',
    ringStyle: `background: conic-gradient(${color} ${mastery}%, #E7F3EC 0);`,
    meta: [reason, item._lastErrorLabel].filter(Boolean).join(' · '),
  }
}

function buildWorkflow(groups = []) {
  const lists = { high: [], recent: [], mastered: [], rest: [] }
  const counts = { high: 0, recent: 0, mastered: 0, rest: 0 }
  const seen = new Set()
  groups.forEach(group => {
    const key = BUCKETS[group.key] || 'rest'
    counts[key] += Math.max(0, Number(group.total) || (group.items || []).length)
    ;(group.items || []).forEach(item => {
      if (!item || item.id == null || seen.has(String(item.id))) return
      seen.add(String(item.id))
      lists[key].push(questionView(item))
    })
  })
  return { lists, counts }
}

module.exports = { buildWorkflow, questionView }
