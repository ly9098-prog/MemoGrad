/**
 * Pure exam result view builders shared by the result page,
 * extracted from subpackages/exam/result/index.js.
 */

const {
  clamp,
  percentNumber,
  compactDuration,
  compactScore,
  normalizeName,
  shortName,
  masteryTag,
  encouragement,
  encouragementTail,
} = require('./exam-result-format')
const {
  RADAR_SIZE,
  firstWrongIdByQuestion,
  buildKnowledgeMetrics,
  buildKnowledgeDetails,
  buildKnowledgeStats,
  sortAndSliceMetrics,
} = require('./exam-result-knowledge')

const RADAR_ANGLES = [-90, -18, 54, 126, 198]

function buildRadar(items) {
  const center = 50
  const maxRadius = 42.5
  const points = []
  const radarItems = (items || []).slice(0, RADAR_SIZE).map((item, index) => {
    const angleDeg = RADAR_ANGLES[index]
    const angle = angleDeg * Math.PI / 180
    const ratio = clamp(item.accuracyPct, 0, 100) / 100
    const radius = maxRadius * ratio
    const x = center + Math.cos(angle) * radius
    const y = center + Math.sin(angle) * radius
    const tag = item.source === 'fallback' ? { label: '无数据', tone: 'unknown' }
      : item.answeredCount === 0 ? { label: '未作答', tone: 'unknown' } : masteryTag(item.accuracyPct)
    points.push(`${x.toFixed(2)}% ${y.toFixed(2)}%`)
    return {
      ...item,
      index,
      displayName: shortName(item.name),
      axisName: shortName(item.name, 6),
      tagLabel: tag.label,
      tagTone: tag.tone,
      pointX: x,
      pointY: y,
      pointStyle: `left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;`,
    }
  })
  const radarEdges = radarItems.map((item, index) => {
    const next = radarItems[(index + 1) % radarItems.length]
    const x1 = Number(item.pointX)
    const y1 = Number(item.pointY)
    const x2 = Number(next.pointX)
    const y2 = Number(next.pointY)
    const dx = x2 - x1
    const dy = y2 - y1
    const length = Math.sqrt(dx * dx + dy * dy)
    const angle = Math.atan2(dy, dx) * 180 / Math.PI
    return {
      index,
      style: `left:${x1.toFixed(2)}%;top:${y1.toFixed(2)}%;width:${length.toFixed(2)}%;transform:rotate(${angle.toFixed(2)}deg);`,
    }
  })
  return {
    radarItems,
    radarEdges,
    radarPolygonStyle: `clip-path:polygon(${points.join(',')});-webkit-clip-path:polygon(${points.join(',')});`,
  }
}

function buildScoreRing(ratePct) {
  const rate = clamp(ratePct, 0, 100)
  if (rate <= 0 || rate >= 100) {
    return { showScoreRingCaps: false, scoreRingEndStyle: '' }
  }
  const angle = (-90 + rate * 3.6) * Math.PI / 180
  const radius = 46.3
  const x = 50 + Math.cos(angle) * radius
  const y = 50 + Math.sin(angle) * radius
  return {
    showScoreRingCaps: true,
    scoreRingEndStyle: `left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;`,
  }
}

function buildTopItems(metrics) {
  return (metrics || [])
    .filter(item => item && item.source !== 'fallback' && item.answeredCount !== 0)
    .slice()
    .sort((a, b) => {
      if (b.accuracyPct !== a.accuracyPct) return b.accuracyPct - a.accuracyPct
      if (b.questionCount !== a.questionCount) return b.questionCount - a.questionCount
      return a.name.localeCompare(b.name, 'zh-CN')
    })
    .slice(0, 3)
    .map((item, index) => ({
      ...item,
      rank: index + 1,
      displayName: shortName(item.name, 12),
      progressPct: clamp(item.accuracyPct, 0, 100),
    }))
}

function collectWrongIds(result) {
  const ids = []
  const seen = new Set()
  ;(Array.isArray(result && result.questions) ? result.questions : []).forEach((question) => {
    const id = firstWrongIdByQuestion(question)
    if (!id || seen.has(id)) return
    seen.add(id)
    ids.push(id)
  })
  return ids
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
  firstWrongIdByQuestion,
  buildKnowledgeMetrics,
  buildKnowledgeDetails,
  buildKnowledgeStats,
  sortAndSliceMetrics,
  buildRadar,
  buildScoreRing,
  buildTopItems,
  collectWrongIds,
}
