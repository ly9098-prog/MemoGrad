function _getAiInsightIdleText(enabled) {
return enabled
? '自动分析已开启，进入错题本时会生成最新洞察'
: '自动分析已关闭，点击生成获取 AI 洞察'
}

function _normalizeAiDiagnosis(raw) {
if (!raw) return null
var copy = JSON.parse(JSON.stringify(raw))
var diagnosisListKeys = ['weak_points', 'strong_points', 'learning_suggestions']
for (var listKeyIndex = 0; listKeyIndex < diagnosisListKeys.length; listKeyIndex++) {
var listKey = diagnosisListKeys[listKeyIndex]
if (!Array.isArray(copy[listKey])) copy[listKey] = []
}
var diagnosisPointKeys = ['weak_points', 'strong_points']
for (var diagnosisKeyIndex = 0; diagnosisKeyIndex < diagnosisPointKeys.length; diagnosisKeyIndex++) {
var key = diagnosisPointKeys[diagnosisKeyIndex]
copy[key] = copy[key].map(function(item) {
if (!item || typeof item !== 'object') return null
var acc = item.accuracy
if (typeof acc !== 'number') acc = 0
if (acc > 1) acc = Math.min(acc, 100)
var pct = acc <= 1 ? Math.round(acc * 100) : Math.round(acc)
pct = Math.max(0, Math.min(100, pct))
var point = {
knowledge_point: String(item.knowledge_point || ''),
accuracy: acc,
_accuracyPercent: pct,
suggestion: String(item.suggestion || ''),
}
if (item.topic_id) {
point.topic_id = String(item.topic_id)
point.subject = String(item.subject || '')
point.total_wrong = Number(item.total_wrong) || 0
point.mastered = Number(item.mastered) || 0
point.evidence = Array.isArray(item.evidence) ? item.evidence.slice(0, 3) : []
}
return point
}).filter(function(item) { return item && item.knowledge_point })
}
copy.learning_suggestions = copy.learning_suggestions.filter(function(s) { return s && String(s).trim() })
return copy
}

function _hasAiDiagnosisContent(pageContext, value) {
if (!value || typeof value !== 'object') return false
const normalized = pageContext._normalizeAiDiagnosis(value)
return !!(
(normalized.summary && String(normalized.summary).trim()) ||
(normalized.weak_points && normalized.weak_points.length) ||
(normalized.strong_points && normalized.strong_points.length) ||
(normalized.learning_suggestions && normalized.learning_suggestions.length)
)
}

function _isAiDiagnosisPending(value) {
if (!value || typeof value !== 'object') return false
const status = String(value.status || value.state || value.generation_status || '').toLowerCase()
if (status === 'ready' || status === 'done') return false
const message = String(value.message || value.detail || value.summary || '').toLowerCase()
const pendingText = /正在生成|生成中|处理中|排队中|generating|processing|queued/.test(message)
return ['pending', 'processing', 'generating', 'queued', 'running'].includes(status) || value.generating === true || pendingText
}

function _buildAiInsightDetails(diagnosis, localizeText) {
const localize = typeof localizeText === 'function' ? localizeText : value => value
const data = diagnosis || {}
const weakPoints = (Array.isArray(data.weak_points) ? data.weak_points : [])
.slice(0, 3)
.map(item => ({
name: localize(String((item && item.knowledge_point) || '待识别薄弱点')),
topicId: String((item && item.topic_id) || ''),
subject: localize(String((item && item.subject) || '')),
totalWrong: item && typeof item.total_wrong === 'number' ? item.total_wrong : null,
mastered: item && typeof item.mastered === 'number' ? item.mastered : null,
evidence: ((item && Array.isArray(item.evidence)) ? item.evidence : [])
.filter(value => value && Number.isSafeInteger(Number(value.wrong_question_id)) && Number(value.wrong_question_id) > 0 && Number.isSafeInteger(Number(value.question_version_id)) && Number(value.question_version_id) > 0)
.slice(0, 3).map(value => ({
id: Number(value.wrong_question_id),
versionId: Number(value.question_version_id),
failureLabel: '近60天判错 ' + (Number(value.recorded_failures) || 0) + ' 次',
label: '近60天判错 ' + (Number(value.recorded_failures) || 0) + ' 次 · 复习 ' + (Number(value.review_attempts) || 0) + ' 次',
state: value.mastered ? '已标记掌握' : (value.due ? '到期未掌握' : '未掌握'),
})),
accuracyPercent: Number(
item && typeof item._accuracyPercent === 'number'
? item._accuracyPercent
: Math.round(Math.max(0, Math.min(1, Number((item && item.accuracy) || 0))) * 100)
),
suggestion: localize(String((item && item.suggestion) || '')),
}))
const suggestions = (Array.isArray(data.learning_suggestions) ? data.learning_suggestions : [])
.map(item => localize(String(item || '').trim()))
.filter(Boolean)
.slice(0, 3)
return {
aiInsightWeakPoints: weakPoints,
aiInsightSuggestions: suggestions,
aiInsightHasDetails: weakPoints.length > 0 || suggestions.length > 0,
}
}

module.exports = { _getAiInsightIdleText, _normalizeAiDiagnosis, _hasAiDiagnosisContent, _isAiDiagnosisPending, _buildAiInsightDetails }
