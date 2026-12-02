function onLoad(page, options) {
    page._initWrongDetailState()
    page._initWrongDetailFromOptions(options)
  }

function _initWrongDetailState(page, { setRenderGuardPage }) {
    setRenderGuardPage('wrong-detail')
    page._alive = true
    page._aiRequestId = 0
    page._currentWqId = null
    page._aiGenerationMarker = ''
    page._switching = false
    page._navigationSeq = 0
    page._contentTransitionStartedAt = 0
    page._contentTransitionDirection = ''
    page._teacherRequestSeq = 0
    page._diagnosisRequestSeq = 0
    page._teacherCache = Object.create(null)
    page._teacherInflight = Object.create(null)
    page._wqCache = {}
    page._switchMaskTimer = null
    page._contentTransitionTimer = null
    page._switchWatchdogTimer = null
    page._masterUndoTimer = null
    page._masterAdvanceTimer = null
    page._removeBackTimer = null
    page._masterUndoInFlight = false
    page._pendingMasterUndo = null
    if (page._initAiAvailabilityState) page._initAiAvailabilityState()
  }

function _initWrongDetailFromOptions(page, options) {
    page._wrongBookEventChannel = null
    if (options && ['wrong-book', 'ai-insight'].includes(options.source) && page.getOpenerEventChannel) {
      try {
        page._wrongBookEventChannel = page.getOpenerEventChannel()
      } catch (_) {}
    }
    page._notifyWrongBookChanged = function () {
      const channel = page._wrongBookEventChannel
      try {
        if (channel && channel.emit) channel.emit('wrongBookChanged')
      } catch (_) {}
    }
    const currentId = Number(options.id)
    if (!Number.isFinite(currentId) || currentId <= 0) {
      page.setData({ loading: false, errorText: '错题ID无效', wq: null })
      return
    }
    const questionIds = page._resolveQuestionIds(options, currentId)
    const currentIdx = questionIds.indexOf(currentId)
    if (page.data.questionPreview && !questionIds.length) {
      page.setData({ loading: false, errorText: '题目预览已过期，请返回结果页重新打开', wq: null })
      return
    }
    page.setData({
      blindTestMode: options.mode === 'blind', blindRevealed: false,
      questionIds,
      currentIdx: currentIdx >= 0 ? currentIdx : 0,
      totalQuestions: questionIds.length,
    })
    page.loadData(currentId)
  }

function _resolveQuestionIds(page, options, currentId, deps) {
    let questionIds = []
    if (options && options.source === 'ai-insight') {
      page.setData({ questionPreview: true, insightPreview: true, teacherPrimaryActions: [], teacherMoreActions: [] })
      const versionId = Number(options.question_version_id)
      if (!Number.isSafeInteger(versionId) || versionId <= 0) return []
      page._insightVersionId = versionId
      return [currentId]
    }
    if (options && options.source === 'practice-result-correct') {
      page.setData({ questionPreview: true })
      try {
        const nav = deps.platform.getStorageSync('correct_detail_nav')
        const age = Date.now() - Number(nav && nav.ts)
        if (!nav || !Array.isArray(nav.items) || !(age >= 0 && age < 1800000)) return []
        const items = nav.items.filter(item => item && item.status === 'correct' && Number.isInteger(item.id) && item.id > 0)
        if (!items.some(item => item.id === currentId)) return []
        page._previewItems = new Map(items.map(item => [item.id, item]))
        page._previewGuest = nav.guest === true
        return Array.from(page._previewItems.keys())
      } catch (_) { return [] }
    }
    try {
      if (options.source === 'wrong-book' || options.source === 'practice-result' || options.source === 'exam-result') {
        const nav = deps.platform.getStorageSync('wrong_detail_nav')
        if (nav && Array.isArray(nav.ids) && Date.now() - Number(nav.ts || 0) < 30 * 60 * 1000) {
          const normalized = nav.ids.map(Number).filter(Number.isFinite)
          const sourceMatches = !nav.source || nav.source === options.source
          if (sourceMatches && normalized.includes(currentId)) questionIds = normalized
        }
      }
    } catch (_) {}
    if (!questionIds.length) questionIds = [currentId]
    return questionIds
  }

function onShow(page, { resumeAvailability }) {
resumeAvailability()
}

function onHide(page, { pauseAvailability }) {
pauseAvailability()
}

function onUnload(page, { resetRenderGuard }) {
page._alive = false
page._aiRequestId++
page._teacherRequestSeq++
page._diagnosisRequestSeq++
if (page._switchMaskTimer) {
clearTimeout(page._switchMaskTimer)
page._switchMaskTimer = null
}
if (page._contentTransitionTimer) {
clearTimeout(page._contentTransitionTimer)
page._contentTransitionTimer = null
}
if (page._switchWatchdogTimer) {
clearTimeout(page._switchWatchdogTimer)
page._switchWatchdogTimer = null
}
if (page._removeBackTimer) {
clearTimeout(page._removeBackTimer)
page._removeBackTimer = null
}
page._clearMasterUndo()
page._wqCache = null
page._teacherCache = null
page._teacherInflight = null
if (page._clearAiAvailabilityState) page._clearAiAvailabilityState()
page._aiGenerationMarker = ''
resetRenderGuard()
}


function onBlindReveal(page, event) {
  if (!event || !event.detail) return
  if (!page._alive || page._switching || !page.data.blindTestMode ||
    !page.data.wq || String(event.detail.id) !== String(page.data.wq.id)) return
  page.setData({ blindRevealed: event.detail.revealed === true })
}
module.exports = { onBlindReveal, onLoad, _initWrongDetailState, _initWrongDetailFromOptions, _resolveQuestionIds, onShow, onHide, onUnload }
