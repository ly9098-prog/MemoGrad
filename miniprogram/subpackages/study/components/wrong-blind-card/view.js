const { splitCodeLines } = require('../../utils/code-block-render')
const { computeExtraImages } = require('../../utils/question-adapter-images')
const { knowledgeTitle, questionTypeLabel } = require('../../utils/question-heading')
// Project only question content. Readonly option flags otherwise reveal answers.
function pick(source, keys) {
  var result = {}
  keys.forEach(function (key) { if (source && source[key] !== undefined) result[key] = source[key] })
  return result
}
function promptOption(option) {
  var result = pick(option, ['key', '_text', '_segments', '_html', '_needsRich'])
  result.text = option._text || ''
  result.segments = option._segments || null
  return result
}
function buildPrompt(question) {
  if (!question) return null
  var prompt = pick(question, ['id', 'question_type', 'type', 'image_url', '_renderModel', '_typeLabel'])
  prompt.content = typeof question.content === 'string' ? { text: question.content } : pick(question.content, ['text', 'stem', 'segments', 'image_url'])
  var model = prompt._renderModel || {}
  prompt.topic = knowledgeTitle(question)
  prompt.images = computeExtraImages(prompt)
  prompt.codeLines = model.mode === 'CODE' ? splitCodeLines(model.rawText) : []
  prompt.blocks = (model.blocks || []).map(function (block) {
    return Object.assign({}, block, { codeLines: block.type === 'CODE' ? splitCodeLines(block.rawText) : [] })
  })
  prompt.typeLabel = questionTypeLabel(question)
  prompt._optionList = (question._optionList || []).map(promptOption)
  prompt._blankOptionGroups = (question._blankOptionGroups || []).map(function (group) {
    return { id: group.id, options: (group.options || []).map(promptOption) }
  })
  prompt._hasBlankOptionGroups = prompt._blankOptionGroups.length > 0
  return prompt
}
function formatAnswer(answer) {
  if (answer === undefined || answer === null || answer === '') return '暂未收录'
  if (Array.isArray(answer)) return answer.map(formatAnswer).join('、')
  if (typeof answer === 'object') return Object.keys(answer).map(function (key) {
    return key + '：' + formatAnswer(answer[key])
  }).join('；')
  return String(answer)
}
module.exports = { buildPrompt, formatAnswer }
