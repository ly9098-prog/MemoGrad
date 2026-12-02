async function loadData(page, wqId) {
    var loadSeq = ++page._aiRequestId
    page._resetAiLoadingState()
    page._aiResult = null
    page.setData(page._loadDataInitialPatch())
    page._diagnosisRequestSeq++
    page._teacherRequestSeq++
    try {
      const wq = await page._fetchDetail(wqId)
      if (loadSeq !== page._aiRequestId || !page._alive) return
      if (!wq) throw new Error('not found')
      if (page._wqCache) page._wqCache[wqId] = { data: wq, ts: Date.now() }
      const data = page._buildLoadedDataPatch(wq, wqId, loadSeq)
      if (!data) return
      page.setData(data)
      page._prefetchWrongQuestion(page.data.currentIdx - 1)
      page._prefetchWrongQuestion(page.data.currentIdx + 1)
      page._refreshDiagnosisFromServer(wqId, wq.error_diagnosis)
      if (page._refreshAiAvailability) page._refreshAiAvailability({ silent: true })
      page._checkLoadedRenderInvariant(data)
    } catch (e) {
      page._handleLoadDataError(e, loadSeq)
    }
  }

function _loadDataInitialPatch() {
    return {
      blindRevealed: false, loading: true, errorText: '', aiFallback: false, aiErrorText: '',
      aiRetryable: true, aiRequested: false, aiFromCache: false,
      aiFromQuestionAnalysis: false, masterConfirmVisible: false,
      unmasterConfirmVisible: false, moreMenuVisible: false,
      removeConfirmVisible: false, masterSubmitting: false,
      removeSubmitting: false, diagnosisSheetVisible: false,
      diagnosisSaving: false, diagnosisSyncing: false,
    }
  }

function _buildLoadedDataPatch(page, wq, wqId, loadSeq, { _processWqData, _generationMarker }) {
    const raw = _processWqData(wq, page.data.safeModeActive)
    const currentQuestion = Object.assign({}, wq, {
      _optionList: raw._optionList, _optionKeys: raw._optionKeys,
      _opts: raw._opts, _blankOptionGroups: raw._blankOptionGroups,
      _hasBlankOptionGroups: raw._hasBlankOptionGroups, _renderModel: raw._renderModel,
    })
    var totalQ = page.data.totalQuestions || 1
    var wrongQuestions = []
    for (var wi = 0; wi < totalQ; wi++) wrongQuestions.push({ _answered: true })
    page._currentWqId = wqId
    page._diagnosisRequestSeq++
    page._teacherRequestSeq++
    page._errorTypeLabelText = raw.errorTypeLabelText
    page._aiGenerationMarker = _generationMarker(wq)
    page._aiResult = null
    var data = page._buildLoadedDataFields(wq, currentQuestion, wrongQuestions, raw, totalQ)
    page._applyPreferredAnalysisToData(data, wq)
    if (loadSeq !== page._aiRequestId || !page._alive) return null
    return data
  }

function _buildLoadedDataFields(page, wq, currentQuestion, wrongQuestions, raw, totalQ, { _isWqMastered, errorDiagnosis }) {
    return {
      wq, currentQuestion, wrongQuestions, blindRevealed: false,
      runnerProgressPercent: totalQ > 0 ? Math.round((page.data.currentIdx + 1) / totalQ * 100) : 0,
      subjectLabelText: raw.subjectLabelText, loading: false, aiLoading: false,
      errorText: '', aiCards: null, aiRequested: false, aiFromCache: false,
      aiFromQuestionAnalysis: false, aiFallback: false, aiErrorText: '', aiRetryable: true,
      isCurrentMastered: _isWqMastered(wq), masterSubmitting: false, removeSubmitting: false,
      errorDiagnosis: errorDiagnosis.normalizeDiagnosis(wq.error_diagnosis),
      nextErrorAction: errorDiagnosis.buildNextAction(wq, errorDiagnosis.normalizeDiagnosis(wq.error_diagnosis)),
      diagnosisSyncing: false, teacherLoadingAction: '', teacherLastAction: '',
      teacherResult: null, teacherSheetVisible: false, teacherErrorText: '',
      aiAvailabilityChecking: !page._previewGuest, aiAvailabilityEnabled: false,
      aiAvailabilityStatus: 'checking', aiAvailabilityReason: 'checking',
      aiAvailabilityMessage: page._previewGuest ? '登录后可使用 AI 追问' : '正在检查 AI 服务',
    }
  }

function _applyPreferredAnalysisToData(page, data, wq, { _resolvePreferredAnalysis, _hasAiContent, _normalizeAiResult }) {
    var preferredAnalysis = _resolvePreferredAnalysis(wq)
    if (!preferredAnalysis) return
    var preferredNormalized = preferredAnalysis.normalized
    data.aiRequested = true
    if (_hasAiContent(preferredNormalized)) {
      page._aiResult = preferredNormalized
      data.aiCards = _normalizeAiResult(page._aiResult)
      data.aiFromCache = preferredAnalysis.source === 'ai'
      data.aiFromQuestionAnalysis = preferredAnalysis.source === 'question'
      data.aiFallback = false
      data.aiErrorText = ''
    } else {
      page._aiResult = null
      data.aiCards = null
      data.aiFromCache = false
      data.aiFromQuestionAnalysis = false
      data.aiFallback = true
      data.aiErrorText = preferredNormalized && preferredNormalized.formatError
        ? 'AI 返回格式异常，请重新生成' : 'AI 分析结果为空，请重新生成'
    }
  }

function _checkLoadedRenderInvariant(page, data) {
    const checkModel = data.currentQuestion && data.currentQuestion._renderModel
    if (checkModel) {
      page._checkRenderInvariant(checkModel)
      page._recordRenderTrace(checkModel.renderTrace)
    }
  }

function _handleLoadDataError(page, e, loadSeq) {
    if (loadSeq !== page._aiRequestId || !page._alive) return
    console.error('加载错题详情失败', e)
    page._aiResult = null
    page.setData({
      loading: false, errorText: page._insightVersionId ? '分析依据已变更或暂不可用，请返回错题本更新洞察' : (page.data.questionPreview ? '题目暂不可用，请返回结果页重试' : '错题不存在或已被移除'), wq: null,
      aiLoading: false, aiFallback: false,
    })
  }

function _prefetchWrongQuestion(page, idx) {
if (idx < 0 || idx >= page.data.questionIds.length) return
var wqId = page.data.questionIds[idx]
if (!wqId) return
var cached = page._wqCache[wqId]
if (cached && Date.now() - cached.ts < 300000) return
var requestStartedAt = Date.now()
var self = page
page._fetchDetail(wqId).then(function(wq) {
if (!wq || !self._alive || !self._wqCache) return
var latest = self._wqCache[wqId]
if (latest && Number(latest.ts || 0) >= requestStartedAt) return
self._wqCache[wqId] = { data: wq, ts: Date.now() }
}).catch(function() {})
}

function fetchDetail(page, id, client) {
  if (page._insightVersionId) {
    const version = page._insightVersionId
    return client.get(`/stats/ai-diagnosis/evidence/${id}`, { question_version_id: version }).then(question => {
      if (!question || Number(question.id) !== Number(id) || Number(question.question_version_id) !== version) throw new Error('Insight evidence changed')
      return question
    })
  }
  if (!page.data.questionPreview) return client.get(`/wrong-questions/${id}`)
  const snapshot = page._previewItems && page._previewItems.get(Number(id))
  if (!snapshot) throw new Error('Question outside preview group')
  const version = Number(snapshot.question_version_id) || 0
  const request = page._previewGuest ? Promise.resolve(snapshot)
    : client.get(`/questions/${id}/detail`, version > 0 ? { question_version_id: version } : {})
  return request.then(question => {
    if (!question || Number(question.id) !== Number(id)) throw new Error('Mismatched question')
    return { ...question, id: Number(id), question_id: Number(id),
      question_version_id: question.question_version_id || snapshot.question_version_id, wrong_answer: snapshot.wrong_answer }
  })
}

module.exports = { fetchDetail, loadData, _loadDataInitialPatch, _buildLoadedDataPatch, _buildLoadedDataFields, _applyPreferredAnalysisToData, _checkLoadedRenderInvariant, _handleLoadDataError, _prefetchWrongQuestion }
