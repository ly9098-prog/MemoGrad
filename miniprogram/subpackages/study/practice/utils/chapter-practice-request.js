function chapterError(message) {
  const error = new Error(message)
  error.practiceMessage = message
  return error
}

function isCurrent(page, context) {
  return page._pageAlive && page._visible !== false &&
    page._questionsRequestSeq === context.seq &&
    (page._chapterDiagnosisEpoch || 0) === context.epoch &&
    page.data.selectedMode === 'sequential' && !page.data.guestMode &&
    !page.data.selectedSubjectHasChildren &&
    Number(page.data.selectedSubjectId) === context.subjectId &&
    Number(page.data.count) === context.count
}

async function requestChapterPractice(page, api) {
  if (page.data.guestMode || page.data.selectedSubjectHasChildren) {
    throw chapterError('请先选择单门学科后使用顺序推进')
  }
  const context = {
    seq: page._questionsRequestSeq, epoch: page._chapterDiagnosisEpoch || 0,
    subjectId: Number(page.data.selectedSubjectId), count: Number(page.data.count),
  }
  let diagnosis
  try {
    diagnosis = await api.get('/study-hub/knowledge-diagnosis', { subject_id: context.subjectId, days: 30 })
  } catch (error) {
    throw chapterError('章节推荐暂不可用，请重试')
  }
  if (!isCurrent(page, context)) throw chapterError('练习设置已变更，请重新开始')
  const primary = diagnosis && (diagnosis.primary_recommendation || (diagnosis.recommendations || [])[0])
  const knowledgePointId = Number(primary && primary.knowledge_point_id)
  if (Number(diagnosis && diagnosis.subject_id) !== context.subjectId) {
    throw chapterError('章节推荐学科不匹配，请重试')
  }
  if (!primary) throw chapterError('当前学科暂无可推荐章节，请选择其他学科或练习模式')
  if (!Number.isInteger(knowledgePointId) || knowledgePointId <= 0) {
    throw chapterError('章节推荐暂不可用，请重试')
  }
  const params = primary.route_params || {}
  const count = Number(params.count)
  if (!Number.isSafeInteger(count) || count < 1 || count > 50) {
    throw chapterError('章节推荐题量无效，请重试')
  }
  page._clearLaunchOverridesForManualConfig()
  page._launchKnowledgePointId = knowledgePointId
  page._launchIncludeDescendants = params.include_descendants === true || Number(params.include_descendants) === 1
  page._launchAllowRepeat = true
  page._launchSource = 'knowledge_diagnosis'
  const response = await api.get('/practice/questions', { ...page._buildQuestionRequestParams(), count })
  if (!isCurrent(page, context)) throw chapterError('练习设置已变更，请重新开始')
  return response
}

module.exports = { requestChapterPractice }
