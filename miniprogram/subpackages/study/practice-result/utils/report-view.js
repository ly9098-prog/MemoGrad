const { readPayloadArrays, readDuration } = require('./payload-readers')
const { getChinaDate } = require('../../../../utils/china-time')
const ICON_ROOT = '/assets/icons/result-report/'
const BADGE_ICONS = { first_learn: 'sparkles', streak_7: 'flame', streak_30: 'crown' }
function nonNegative(value) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, number) : 0
}

function clockText(value) {
  const seconds = Math.round(nonNegative(value))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

function compactTime(value) {
  const seconds = Math.round(nonNegative(value))
  return Math.floor(seconds / 60) + 'm' + String(seconds % 60).padStart(2, '0') + 's'
}

function questionTimes(source) {
  const times = {}
  for (const list of Object.values(readPayloadArrays(source))) {
    ;(Array.isArray(list) ? list : []).forEach(item => {
      if (!item) return
      const id = item.question_id ?? item.questionId ?? item.id
      const value = item.used_time ?? item.usedTime ?? item.duration
      if (id != null && value != null && Number.isFinite(Number(value))) times[id] = compactTime(value)
    })
  }
  return times
}

function buildReportItems(items, source) {
  const times = questionTimes(source)
  const labels = { correct: '正确', wrong: '待订正', skipped: '已跳过', partial: '未完成' }
  return (items || []).map(item => ({
    ...item,
    reportTime: times[item.questionId] || '',
    reportStatus: item.statusLabel === '参考自查' ? '参考自查' : (labels[item.status] || '待复盘'),
    meta: [item.knowledgePoint, times[item.questionId]].filter(Boolean).join(' · '),
  }))
}

function buildCapsuleTrend(list, selectedIndex) {
  const data = (list || []).slice(-7)
  const selected = selectedIndex >= 0 && selectedIndex < data.length ? selectedIndex : data.length - 1
  const bars = data.map((item, index) => {
    const accuracy = Math.min(100, nonNegative(item.accuracy))
    const hasAnswers = nonNegative(item.questions) > 0
    return {
      key: item.date || String(index), index, date: item.date,
      day: String(item.date || '').slice(-2), dateLabel: String(item.date || '').slice(5).replace('-', '/'),
      accuracy, hasAnswers, selected: index === selected,
      height: hasAnswers ? accuracy : 0,
      label: hasAnswers ? accuracy + '%' : '无作答',
    }
  })
  return { bars, selected: bars[selected] || null }
}

function buildReportBadges(growth) {
  return (Array.isArray(growth.badges) ? growth.badges : []).filter(Boolean).map((badge, index) => {
    const key = badge.key || String(index)
    const icon = BADGE_ICONS[key] || (/question|count|total/.test(key) ? 'layers' : 'award')
    return {
      ...badge, key, progress: Math.min(100, nonNegative(badge.progress)),
      icon: ICON_ROOT + icon + (badge.unlocked ? '-white' : '') + '.svg',
    }
  })
}

function buildReportView(data, source, now) {
  source = source || {}
  const date = getChinaDate(0, nonNegative(source._createdAt) || now)
  const duration = nonNegative(data.durationSeconds ?? readDuration(source))
  const items = buildReportItems(data.reviewItems, source)
  const trend = buildCapsuleTrend(data.trendData, data.reportTrendIndex)
  const badges = buildReportBadges(data.growth || {})
  const primaryBadges = badges.filter(badge => !badge.unlocked).slice(0, 4)
  const extraBadges = badges.filter(badge => !primaryBadges.some(primary => primary.key === badge.key))
  const visibleBadges = data.reportBadgesExpanded ? primaryBadges.concat(extraBadges) : primaryBadges; const submitted = nonNegative(data.correctCount) + nonNegative(data.wrongCount)
  return {
    date: date.slice(5).replace('-', '/'),
    duration: clockText(duration), average: submitted > 0 && duration > 0 ? compactTime(duration / submitted) : '—',
    items, filteredItems: items.filter(item => data.questionFilter === 'all' || !data.questionFilter || item.status === data.questionFilter),
    distributionWidth: items.length > 12 ? items.length * 48 : 0,
    trendBars: trend.bars, selectedTrend: trend.selected,
    badges, primaryBadges, extraBadges, visibleBadges,
    hiddenBadgeCount: badges.length - primaryBadges.length, extraBadgesHeight: extraBadges.length ? Math.ceil(extraBadges.length / 2) * 168 + (Math.ceil(extraBadges.length / 2) - 1) * 20 : 0,
    totalExp: nonNegative((data.growth || {}).total_exp).toLocaleString('en-US'),
    compactExp: nonNegative((data.growth || {}).total_exp) >= 1000
      ? (nonNegative((data.growth || {}).total_exp) / 1000).toFixed(1).replace(/\.0$/, '') + 'k'
      : String(nonNegative((data.growth || {}).total_exp)),
    selectedBadgeKey: visibleBadges.some(badge => badge.key === data.selectedBadgeKey) ? data.selectedBadgeKey : (primaryBadges[0] && primaryBadges[0].key) || (visibleBadges[0] && visibleBadges[0].key) || '',
    total: nonNegative(data.totalCount), completed: submitted,
    title: data.guestMode ? '本组体验完成' : data.isReviewResult
      ? (data.reviewRemainingCount > 0 ? '本组复习完成' : (data.reviewSessionOnly ? '本次复习完成' : '今日复习完成'))
      : '本组练习完成',
    nextLabel: data.guestMode ? '再体验一组' : data.isReviewResult
      ? (data.reviewRemainingCount > 0 ? '继续复习' : '返回首页') : '继续下一组',
  }
}

function buildNextPracticeUrl(input) {
  const subjectId = Number(input.subjectId)
  const params = ['fresh=1']
  if (Number.isInteger(subjectId) && subjectId > 0) {
    params.push('subject_id=' + subjectId, 'autostart=1', 'count=' + Math.max(1, Math.min(50, Math.round(nonNegative(input.count)) || 10)))
    params.push('subject_name=' + encodeURIComponent(input.subjectName || ''))
    if (['random', 'smart', 'sequential'].includes(input.mode)) params.push('mode=' + input.mode)
    if (input.includeChildren) params.push('include_children=1')
    if (input.knowledgePointId > 0) {
      params.push('knowledge_point_id=' + Number(input.knowledgePointId), 'include_descendants=' + (input.includeDescendants ? '1' : '0'))
    }
    if (input.source) params.push('source=' + encodeURIComponent(input.source))
    if (input.returnTo) params.push('return_to=' + encodeURIComponent(input.returnTo))
  }
  return '/subpackages/study/practice/practice?' + params.join('&')
}

module.exports = { buildReportView, buildCapsuleTrend, buildNextPracticeUrl, clockText }
