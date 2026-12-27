/**
 * Pure exam result knowledge and subject metric builders,
 * including the detailed rows rendered by the result page.
 */

const {
  clamp,
  percentNumber,
  normalizeName,
  masteryTag,
} = require('./exam-result-format')

const RADAR_SIZE = 5

function firstWrongIdByQuestion(question) {
  const id = Number(question && question.wrong_question_id)
  return Number.isFinite(id) && id > 0 ? id : 0
}

function buildKnowledgeMetrics(result, knowledgeDetails) {
  var questions = Array.isArray(result && result.questions) ? result.questions : []
  var metrics = (knowledgeDetails || buildKnowledgeDetails(result)).slice(0, RADAR_SIZE)
  var usedNames = new Set(metrics.map(function(item) { return item.name }))
  fillSubjectBreakdown(metrics, usedNames, result, questions)
  fillOverallAndFallback(metrics, result)
  return metrics.slice(0, RADAR_SIZE)
}

function buildKnowledgeDetails(result) {
  const questions = Array.isArray(result && result.questions) ? result.questions : []
  const stats = sortAndSliceMetrics(buildKnowledgeStats(questions), Infinity)
  const details = stats.length ? stats : buildSubjectDetails(result, questions)
  return details.map(decorateMetric)
}

function decorateMetric(item) {
  const tag = item.answeredCount === 0
    ? { label: '未作答', tone: 'unknown' }
    : masteryTag(item.accuracyPct)
  return { ...item, tagLabel: tag.label, tagTone: tag.tone }
}

function buildSubjectDetails(result, questions) {
  const subjectBreakdown = Array.isArray(result && result.subject_breakdown) ? result.subject_breakdown : []
  const seen = new Set()
  const details = []
  subjectBreakdown.forEach(function(subject, index) {
    const item = buildSubjectMetric(subject, index, questions)
    if (item.questionCount <= 0 || seen.has(item.name)) return
    seen.add(item.name)
    details.push(item)
  })
  return details
}

function buildKnowledgeStats(questions) {
  var stats = new Map()
  questions.forEach(function(question) {
    var names = Array.isArray(question && question.knowledge_points)
      ? Array.from(new Set(question.knowledge_points.map(function(name) { return normalizeName(name, "") }).filter(Boolean)))
      : []
    names.forEach(function(name) {
      var item = stats.get(name)
      if (!item) { item = { name: name, questionCount: 0, correctCount: 0, answeredCount: 0, unansweredCount: 0, wrongQuestionId: 0, source: "knowledge" }; stats.set(name, item) }
      item.questionCount += 1
      if (question.status === "correct") item.correctCount += 1
      if (question.status === 'correct' || question.status === 'wrong') item.answeredCount += 1
      else item.unansweredCount += 1
      if (!item.wrongQuestionId && question.status !== "correct") item.wrongQuestionId = firstWrongIdByQuestion(question)
    })
  })
  return stats
}

function sortAndSliceMetrics(stats, limit = RADAR_SIZE) {
  var metrics = Array.from(stats.values()).map(function(item) {
    return Object.assign({}, item, { accuracyPct: item.questionCount ? Math.round(item.correctCount / item.questionCount * 100) : 0 })
  })
  metrics.sort(function(a, b) {
    if (b.questionCount !== a.questionCount) return b.questionCount - a.questionCount
    if (b.accuracyPct !== a.accuracyPct) return b.accuracyPct - a.accuracyPct
    return a.name.localeCompare(b.name, "zh-CN")
  })
  return metrics.slice(0, limit)
}

function answerCounts(summary) {
  if (summary.answered_count == null) return {}
  const answeredCount = clamp(summary.answered_count, 0, Number(summary.question_count || 0))
  return { answeredCount, unansweredCount: Number(summary.question_count || 0) - answeredCount }
}

function fillSubjectBreakdown(metrics, usedNames, result, questions) {
  var subjectBreakdown = Array.isArray(result && result.subject_breakdown) ? result.subject_breakdown : []
  for (var index = 0; index < subjectBreakdown.length && metrics.length < RADAR_SIZE; index += 1) {
    var item = buildSubjectMetric(subjectBreakdown[index], index, questions)
    if (usedNames.has(item.name)) continue
    metrics.push(item)
    usedNames.add(item.name)
  }
}

function buildSubjectMetric(subject, index, questions) {
  const row = subject || {}
  const name = normalizeName(row.subject_name, '科目' + (index + 1))
  const matchingWrong = questions.find(function(question) {
    return normalizeName(question && question.subject_name, '') === name &&
      question && question.status !== 'correct' && firstWrongIdByQuestion(question)
  })
  return {
    name,
    questionCount: Number(row.question_count || 0),
    correctCount: Number(row.correct_count || 0),
    ...answerCounts(row),
    accuracyPct: percentNumber(row.accuracy),
    wrongQuestionId: firstWrongIdByQuestion(matchingWrong),
    source: 'subject',
  }
}

function fillOverallAndFallback(metrics, result) {
  var overallAccuracy = percentNumber(result && result.accuracy)
  if (metrics.length < RADAR_SIZE) {
    var questions = Array.isArray(result && result.questions) ? result.questions : []
    const firstWrong = questions.find(q => q && q.status === 'wrong' && firstWrongIdByQuestion(q))
    metrics.push({
      name: '综合表现',
      questionCount: Number(result && result.question_count || 0),
      correctCount: Number(result && result.correct_count || 0),
      ...answerCounts(result || {}),
      accuracyPct: overallAccuracy,
      wrongQuestionId: firstWrongIdByQuestion(firstWrong),
      source: 'overall',
    })
  }
  while (metrics.length < RADAR_SIZE) {
    var index = metrics.length + 1
    metrics.push({ name: "暂无数据 " + index, questionCount: 0, correctCount: 0, accuracyPct: 0, wrongQuestionId: 0, source: "fallback" })
  }
}

module.exports = {
  RADAR_SIZE,
  firstWrongIdByQuestion,
  buildKnowledgeMetrics,
  buildKnowledgeDetails,
  buildKnowledgeStats,
  sortAndSliceMetrics,
}
