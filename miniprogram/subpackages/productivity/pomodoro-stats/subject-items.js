const subjectDistribution = require('./subject-distribution')
const durationFormatter = require('./duration-formatter')

const DARK_SUBJECT_COLORS = ['#E49B78', '#8E9FDA', '#DCBD74', '#B59AD6', '#DA8FA4', '#79B9C9', '#A3BD7F', '#C08E78', '#887EC3', '#6DC1A6']
const LIGHT_SUBJECT_COLORS = ['#2F6B4F', '#7A9B76', '#2B8C83', '#B59A38', '#C4773B', '#D96B5F', '#6685A3', '#718C45', '#B45E46', '#876F8F']
const LIGHT_PIE_COLORS = ['#F59969', '#788BE5', '#EBC255', '#AC86D8', '#E47D99', '#5EB5CF', '#90AF65', '#BD8069', '#7063BE', '#16A589']

function getColorBySubject(subject, colors) {
  let hash = 0
  const str = subject || ''
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash)
  }
  return colors[Math.abs(hash) % colors.length]
}

function getPieSubjectColor(subject, themeMode) {
  const colors = themeMode === 'light' ? LIGHT_PIE_COLORS : DARK_SUBJECT_COLORS
  return getColorBySubject(subject, colors)
}

function getSubjectColor(subject, themeMode) {
  const colors = themeMode === 'light' ? LIGHT_SUBJECT_COLORS : DARK_SUBJECT_COLORS
  return getColorBySubject(subject, colors)
}

/**
 * Normalizes a raw subject distribution and decorates it with the view-model
 * fields used by the pie chart and detail popup.  All inputs are explicit so
 * callers remain responsible for supplying the current subject tree, theme,
 * and raw distribution.
 */
function buildSubjectItems(subjects, subjectMeta, themeMode) {
  const normalized = subjectDistribution.normalizeDistributionSubjects(subjects, subjectMeta)
  const totalDur = Math.max(1, normalized.reduce((sum, item) => sum + (Number(item.duration_sec) || 0), 0))
  return normalized.map(item => {
    const dur = Number(item.duration_sec) || 0
    const pct = dur / totalDur
    const code = item.subject_code || ''
    const subjectId = item.subject_id != null ? item.subject_id : null
    return {
      subject: subjectId != null ? subjectId : (code || 'uncategorized'),
      subject_id: subjectId,
      subject_code: code,
      duration_sec: dur,
      sessions: item.sessions || 0,
      participation_sessions: item.participation_sessions || 0,
      _label: item.subject_name || '未分类',
      _color: getPieSubjectColor(subjectId != null ? String(subjectId) : (code || '未分类'), themeMode),
      _durationText: durationFormatter.formatMin(dur),
      _durationBadgeText: durationFormatter.formatHourMinute(dur),
      _pct: pct,
      _pctText: (pct * 100).toFixed(1) + '%',
    }
  })
}

module.exports = {
  buildSubjectItems,
  getColorBySubject,
  getSubjectColor,
  getPieSubjectColor,
  DARK_SUBJECT_COLORS,
  LIGHT_SUBJECT_COLORS,
  LIGHT_PIE_COLORS,
}
