// Pure controller for run408TeacherAction. Extracted from
// subpackages/study/wrong-detail/wrong-detail.js.

function createTeacherActionController(options) {
  return {
    run: runImpl.bind(null, options),
  }
}

async function runImpl(options, event) {
  const action = String(event.currentTarget.dataset.action || '')
  const inline = event.currentTarget.dataset.inline === true || event.currentTarget.dataset.inline === 'true'
  if (!action) return
  if (options.getAiLoading() || options.getAiRegenerating()) {
    options.showToast({ title: 'AI 复盘生成中，请稍后', icon: 'none' })
    return
  }
  if (options.getTeacherLoadingAction()) {
    if (!inline) options.setData({ teacherSheetVisible: true })
    return
  }
  if (!options.getAiAvailabilityEnabled()) {
    options.showToast({
      title: options.getAiAvailabilityMessage() || 'AI 服务暂不可用',
      icon: 'none',
    })
    return
  }
  const wq = options.getWq() || {}
  const diagnosis = options.getErrorDiagnosis() || {}
  const questionId = Number(wq.question_id || wq.questionId || 0)
  if (!questionId) {
    options.showToast({ title: '缺少题目ID', icon: 'none' })
    return
  }
  const ctx = buildRequestContext(options, wq, diagnosis, action, questionId)
  const cached = options.getCacheEntry(ctx.cacheKey)
  if (cached) {
    options.setData(buildCachedPatch(action, cached, inline))
    return
  }
  await performTeacherRequest(options, action, ctx, inline)
}

function buildRequestContext(options, wq, diagnosis, action, questionId) {
  const versionId = Number(
    diagnosis.question_version_id || diagnosis.questionVersionId ||
    wq.question_version_id || wq.questionVersionId || 0
  )
  const diagnosisId = Number(diagnosis.id || 0)
  const cacheKey = options.buildCacheKey(wq, diagnosis, action)
  const payload = { question_id: questionId, action }
  if (versionId > 0) payload.question_version_id = versionId
  if (diagnosisId > 0) payload.diagnosis_id = diagnosisId
  if (wq.wrong_answer) payload.user_answer = String(wq.wrong_answer)
  return { cacheKey, payload, sourceWqId: String(wq.id || '') }
}

function buildCachedPatch(action, cached, inline) {
  return {
    teacherLoadingAction: '', teacherLastAction: action, teacherErrorText: '',
    teacherResult: cached, teacherSheetVisible: !inline,
  }
}

async function performTeacherRequest(options, action, ctx, inline) {
  const requestSeq = options.nextRequestSequence()
  let requestPromise = options.getInflight(ctx.cacheKey)
  if (!requestPromise) {
    requestPromise = options.postTeacher(ctx.payload)
    options.setInflight(ctx.cacheKey, requestPromise)
  }
  options.setData({
    teacherLoadingAction: action, teacherLastAction: action, teacherErrorText: '',
    teacherResult: null, teacherSheetVisible: !inline,
  })
  try {
    const raw = await requestPromise
    const normalized = options.normalizeResult(raw)
    if (!normalized) throw new Error('AI 返回格式异常')
    const presented = options.presentResult(normalized)
    if (!normalized.fromFallback) options.setCacheEntry(ctx.cacheKey, presented)
    if (requestSeq !== options.getRequestSequence() || !options.isAlive()) return
    if (String((options.getWq() && options.getWq().id) || '') !== ctx.sourceWqId) {
      options.setData({ teacherLoadingAction: '' })
      return
    }
    options.setData({ teacherLoadingAction: '', teacherResult: presented })
  } catch (error) {
    if (requestSeq !== options.getRequestSequence() || !options.isAlive()) return
    const availability = options.getAvailabilityFromError(error)
    if (availability) {
      options.applyAvailability(availability)
      options.setData({
        teacherLoadingAction: '',
        teacherErrorText: availability.message || options.errorMessage(error),
      })
      return
    }
    options.setData({ teacherLoadingAction: '', teacherErrorText: options.errorMessage(error) })
  } finally {
    if (options.getInflight(ctx.cacheKey) === requestPromise) options.deleteInflight(ctx.cacheKey)
  }
}

module.exports = {
  createTeacherActionController,
}
