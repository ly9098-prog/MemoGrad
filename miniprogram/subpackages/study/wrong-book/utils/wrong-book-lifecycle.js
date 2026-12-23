function onLoad(pageContext, options, { settings, safeDecodeURIComponent }) {
pageContext._destroyed = false
if (options && String(options.guest) === '1') {
pageContext._guestMode = true
pageContext.setData({ guestMode: true, loading: false, list: [], stats: { total: 0 }, contentEntered: true })
return
}
pageContext._statsRequestSeq = 0
pageContext._subjectsRequestSeq = 0
pageContext._taskFlowRequestSeq = 0
pageContext._loadedFilterKey = null
pageContext._detailChangedSinceLoad = false
pageContext._batchMasterUndoInFlight = false
pageContext.setData({ enableMathImage: settings.enableMathImage || false, loading: true, contentEntered: false })
pageContext._syncDateFilter()
const pendingDays = Number(options && options.pending_days)
if ([7, 30, 90].includes(pendingDays)) {
  pageContext.setData({ pendingDays, activeView: 'all' })
}
const subjectId = options && options.subject_id != null ? Number(options.subject_id) : null
const topic = safeDecodeURIComponent(options && options.topic, '')
if (subjectId && Number.isFinite(subjectId)) {
pageContext.setData({ selectedSubjectId: subjectId })
}
if (topic) {
  const pointId = Number(options.knowledge_point_id)
  const reportTopic = options.from === 'report' ? {
    pointId: Number.isSafeInteger(pointId) && pointId > 0 ? pointId : null,
    unmasteredOnly: String(options.unmastered_only) === '1',
  } : null
  pageContext.setData({ selectedTopic: topic, reportTopic, activeView: 'all' })
}
pageContext._updateFilterCount()
pageContext._checkExportCapability()
pageContext._restoreAiAutoSetting()
pageContext._restoreAiDiagnosisFromCache()
}

function onReady(pageContext) {
if (pageContext._guestMode) return
pageContext._ready = true
pageContext.loadSubjects()
pageContext._loadPage()
}

function onShow(pageContext) {
pageContext._alive = true
if (pageContext._guestMode) return
pageContext._syncDateFilter()
if (pageContext.data.batchMode) pageContext._showBatchCapsuleAndRefreshTimer()
if (!pageContext._ready) return
const filterKey = JSON.stringify(pageContext._filterParams())
if (!pageContext.data.loading && !pageContext._detailChangedSinceLoad && pageContext._loadedFilterKey === filterKey) {
pageContext._checkAiDiagnosis()
return
}
pageContext._detailChangedSinceLoad = false
Promise.all([
pageContext.loadStats(),
pageContext.loadList(true),
]).then(() => {
if (pageContext._alive && !pageContext._destroyed) return pageContext._checkAiDiagnosis()
})
}

function onHide(pageContext, { searchFlow: search }) {
search.cancelSearch(pageContext)
pageContext.setData({ keyword: search.normalizeSearch(pageContext.data.searchInput), searchPending: false })
pageContext._alive = false
pageContext._aiInsightToggleSeq++
pageContext._aiInsightOpening = false
pageContext._detailOpenSeq = (pageContext._detailOpenSeq || 0) + 1
pageContext._aiDiagnosisResumePending = !!(pageContext.data.aiDiagnosisLoading || pageContext.data.aiDiagnosisRefreshing)
pageContext._aiDiagnosisRequestId++
pageContext._aiDiagnosisPromise = null
pageContext._aiDiagnosisPollPromise = null
pageContext.setData({ aiDiagnosisLoading: false, aiDiagnosisRefreshing: false, detailOpening: false, aiInsightExpanded: false })
pageContext._clearBatchCapsuleIdleTimer()
}

function onUnload(pageContext, { searchFlow: search }) {
search.cancelSearch(pageContext)
pageContext._alive = false
pageContext._aiInsightToggleSeq++
pageContext._aiInsightOpening = false
pageContext._destroyed = true
pageContext._exportCapabilityRequestId++
pageContext._statsRequestSeq++
pageContext._subjectsRequestSeq++
pageContext._taskFlowRequestSeq++
pageContext._listRequestSeq++
pageContext._aiDiagnosisRequestId++
pageContext._clearBatchCapsuleIdleTimer()
if (pageContext._selectionPulseTimer) {
clearTimeout(pageContext._selectionPulseTimer)
pageContext._selectionPulseTimer = null
}
if (pageContext._aiAutoSwitchTimer) {
clearTimeout(pageContext._aiAutoSwitchTimer)
pageContext._aiAutoSwitchTimer = null
}
pageContext._batchMasterUndoInFlight = false
pageContext._clearBatchMasterUndo(true)
}

module.exports = { onLoad, onReady, onShow, onHide, onUnload }
