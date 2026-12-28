const { getSubjectShortName } = require('../../utils/subject-meta')

const BUCKETS = {
  high: 'high', high_frequency: 'high', recent: 'recent', recent_added: 'recent',
  mastered: 'mastered',
}

const SUBJECT_TONES = {
  computer_organization: 'is-orange',
  computer_network: 'is-blue',
  data_structure: 'is-green',
  operating_system: 'is-purple',
}

function questionView(item) {
  const raw = Number(item._masteryPercent)
  const mastery = Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 0
  const complete = mastery === 100
  const color = complete ? '#2E8B57' : mastery < 55 ? '#D97706' : '#1F5E43'
  const reason = item._isTodayDue ? item._taskStatusLabel : item._errorTypeLabel
  const dateLabel = item._lastErrorLabel && item._lastErrorLabel !== '待记录'
    ? item._lastErrorLabel
    : (item._timeLabel || '')
  const reasonLabel = item._errorTypeLabel && item._errorTypeLabel !== '未知' ? item._errorTypeLabel : '错因未分类'
  return {
    ...item,
    subjectShort: getSubjectShortName(item.subject_code),
    subjectTone: SUBJECT_TONES[item.subject_code] || 'is-muted',
    title: item._cleanText || '题目内容待补充',
    mastery,
    complete,
    masteryLabel: item._masteryLabel || '掌握度',
    ringStyle: `background: conic-gradient(${color} ${mastery}%, #E7F3EC 0);`,
    reasonLabel,
    dateLabel,
    meta: [reason, item._lastErrorLabel].filter(Boolean).join(' · '),
  }
}

function buildWorkflow(groups = []) {
  const lists = { high: [], recent: [], mastered: [] }
  const counts = { high: 0, recent: 0, mastered: 0 }
  const seen = new Set()
  groups.forEach(group => {
    const key = BUCKETS[group.key]
    if (!Object.prototype.hasOwnProperty.call(lists, key)) return
    counts[key] += Math.max(0, Number(group.total) || (group.items || []).length)
    ;(group.items || []).forEach(item => {
      if (!item || item.id == null || seen.has(String(item.id))) return
      seen.add(String(item.id))
      lists[key].push(questionView(item))
    })
  })
  return { lists, counts }
}

module.exports = { buildWorkflow }
