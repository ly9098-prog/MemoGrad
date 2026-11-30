const { buildAiRichText } = require('./ai-math-render')
const { presentTeacherResult } = require('../../../utils/teacher-presentation')

function prepareTeacherMath(result) {
  if (!result || typeof result !== 'object') return result
  const rich = value => buildAiRichText(value)
  const next = Object.assign({}, result, {
    summaryRich: rich(result.summary),
    sections: (result.sections || []).map(section => Object.assign({}, section, {
      headingRich: rich(section.heading),
      richPoints: (section.points || []).map((point, index) => ({ key: String(index), ...rich(point) })),
    })),
    knowledgePoints: (result.knowledgePoints || []).map(point => Object.assign({}, point, {
      nameRich: rich(point.name), relationRich: rich(point.relationText || point.relation),
      hintRich: rich(point.learningHint || point.masteryHint),
      relationItems: (point.relationItems || []).map(item => Object.assign({}, item, { valueRich: rich(item.value) })),
    })),
  })
  if (result.practiceQuestion) {
    const q = result.practiceQuestion
    next.practiceQuestion = Object.assign({}, q, {
      stemRich: rich(q.stem), answerRich: rich(q.answer), analysisRich: rich(q.analysis),
      options: (q.options || []).map(option => Object.assign({}, option, { textRich: rich(option.text) })),
    })
  }
  return next
}
module.exports = {
  prepareTeacherMath,
  presentTeacherResult: normalized => prepareTeacherMath(presentTeacherResult(normalized)),
}
