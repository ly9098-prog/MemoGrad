const { normalizeAiAnalysisPayload } = require('../../utils/ai-analysis-normalizer')
const { buildAiRichText } = require('../../utils/ai-math-render')

function buildAnalysisSections(value) {
  const source = typeof value === 'string' ? value.trim() : ''
  if (!source || /^(null|undefined|true|false|\[\]|\{\})$/i.test(source)) return []
  const normalized = normalizeAiAnalysisPayload(source)
  if (normalized.formatError) return []
  return [
    { key: 'mistake_diagnosis', title: '解析要点' },
    { key: 'knowledge_patch', title: '相关知识' },
    { key: 'review_task', title: '巩固建议' },
  ].filter(section => normalized[section.key])
    .map(section => ({ ...section, ...buildAiRichText(normalized[section.key]) }))
}

module.exports = { buildAnalysisSections }
