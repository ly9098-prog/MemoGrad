const answers = require('../../utils/answer')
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
  // Preserve adapter inputs for image/math options when blank groups are enriched.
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
// Derive feedback only after a deliberate choice. Stored wrong answers never participate.
function choiceFeedback(question, prompt, key, groupId) {
  const groups = prompt._blankOptionGroups || []
  const options = groupId ? (groups.find(group => String(group.id) === String(groupId)) || {}).options : prompt._optionList
  if (!options || !options.some(option => option.key === key)) return null
  const original = groupId ? ((question._blankOptionGroups || []).find(group => String(group.id) === String(groupId)) || {}).options : question._optionList
  const answer = groupId ? answers.normalizeBlankAnswer(question.answer, groups.map(group => group.id))[groupId] : question.answer
  const standard = groupId ? answers.normalizeSlotValue(answer).split(',')
    : answers.isTrueFalseType(question.question_type) ? [answers.normalizeTrueFalseAnswer(answer)] : answers.normalizeChoiceAnswer(answer)
  const correct = options.filter(option => {
    const source = (original || []).find(item => item.key === option.key)
    return source && source._isCorrect === true || standard.includes(option.key)
  }).map(option => option.key)
  if (!correct.length) return null
  const decorated = options.map(option => Object.assign({}, option, {
    feedback: correct.includes(option.key) ? 'correct' : option.key === key ? 'wrong' : '',
    feedbackLabel: correct.includes(option.key) ? '正确答案' : option.key === key ? '本次选择错误' : '',
  }))
  return {
    prompt: Object.assign({}, prompt, groupId
      ? { _blankOptionGroups: groups.map(group => String(group.id) === String(groupId) ? Object.assign({}, group, { options: decorated }) : group) }
      : { _optionList: decorated }),
  }
}
module.exports = { buildPrompt, formatAnswer, choiceFeedback }
