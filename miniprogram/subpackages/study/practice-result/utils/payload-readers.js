/**
 * Pure helpers for reading practice result payloads from options/cache,
 * extracted from practice-result/index.js.
 */

/**
 * Check whether a payload contains detailed practice results.
 */
function hasDetailedPracticePayload(payload) {
  var source = payload && payload.data && typeof payload.data === 'object'
    ? payload.data
    : payload
  if (!source || typeof source !== 'object') return false
  return (Array.isArray(source.results) && source.results.length > 0) ||
    (Array.isArray(source.submitResults) && source.submitResults.length > 0) ||
    (Array.isArray(source.resultList) && source.resultList.length > 0)
}

/**
 * Read summary fields from URL/options parameters.
 * Returns null if no summary keys are present.
 */
function readSummaryFromOptions(options) {
  var keys = ['correct', 'wrong', 'skipped', 'partial', 'total', 'duration', 'subject_id', 'subject_name']
  if (!keys.some(function(key) { return options[key] !== undefined && options[key] !== null && options[key] !== '' })) return null
  var subjectName = options.subject_name || ''
  if (typeof subjectName === 'string') {
    try { subjectName = decodeURIComponent(subjectName) } catch (_) {}
  }
  return {
    total_correct: Number(options.correct) || 0,
    total_wrong: Number(options.wrong) || 0,
    total_skipped: Number(options.skipped) || 0,
    total_partial: Number(options.partial) || 0,
    total: Math.max(0, Number(options.total) || 0),
    duration: Math.max(0, Number(options.duration) || 0),
    subject_id: options.subject_id != null ? Number(options.subject_id) : null,
    subject_name: subjectName,
    ...(options.source === 'review_today' ? {
      _source: 'review_today',
      review_session_only: options.review_session_only === '1',
      review_remaining_count: Math.max(0, Number(options.review_remaining_count) || 0),
    } : {}),
  }
}

function readPayloadArrays(source) {
  const pick = keys => {
    for (const key of keys) if (Array.isArray(source[key])) return source[key]
    return []
  }
  return { questions: pick(['questions', 'questionList']),
    results: pick(['results', 'submitResults', 'resultList']),
    answers: pick(['answers', 'answerList']) }
}

function readDuration(source) {
  for (const key of ['used_time', 'usedTime', 'duration', 'durationSec', 'elapsed']) {
    if (source[key] != null && Number.isFinite(Number(source[key]))) return Math.max(0, Number(source[key]))
  }
  return readPayloadArrays(source).answers.reduce((sum, item) => {
    const value = Number(item && (item.used_time ?? item.usedTime))
    return sum + (Number.isFinite(value) ? Math.max(0, value) : 0)
  }, 0)
}

module.exports = { hasDetailedPracticePayload, readSummaryFromOptions, readPayloadArrays, readDuration }
