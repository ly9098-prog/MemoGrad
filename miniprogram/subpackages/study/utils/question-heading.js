function knowledgeTitle(question) {
  const q = question || {}
  const rawPoints = q.knowledge_points || q.knowledgePoints
  const points = Array.isArray(rawPoints) ? rawPoints : []
  const point = points.find(item => item && (typeof item === 'string' || item.name || item.title))
  const title = [q.knowledge_point_name, q.knowledgePointName,
    typeof point === 'string' ? point : point && (point.name || point.title), q.topic, q.title]
    .find(value => typeof value === 'string' && value.trim()) || ''
  return title.trim()
}
function questionTypeLabel(question, compact) {
  const q = question || {}
  const type = q.question_type || q.type
  const typeLabel = ({ multiple_choice: '多选题', true_false: '判断题', judgement: '判断题',
    fill_blank: '填空题', subjective: '主观题', multi_blank_choice: '多空单选', multi_blank_multiple_choice: '多空多选' })[type] || '单选题'
  return !compact && /^multi_blank_/.test(type || '') ? typeLabel + '题' : typeLabel
}
function questionHeading(question) {
  return { title: knowledgeTitle(question) || '这道题，重新弄懂', typeLabel: questionTypeLabel(question, true) }
}
module.exports = { questionHeading, questionTypeLabel, knowledgeTitle }
