function filterCount(data) {
  const { selectedSubjectId, selectedErrorType, selectedTopic, dateFrom, dateTo, pendingDays } = data
  return [selectedSubjectId, selectedErrorType, selectedTopic, dateFrom || dateTo, pendingDays].filter(Boolean).length
}

function _updateFilterCount(pageContext) {
  pageContext.setData({ filterCount: filterCount(pageContext.data) })
}

function _hasFilters(pageContext) {
  return filterCount(pageContext.data) > 0 || !!pageContext.data.keyword
}

function _syncDateFilter(pageContext, { requestClient, rangeHelper }) {
const now = requestClient.now()
const patch = {}
if (pageContext.data.selectedDatePreset !== 'custom') {
Object.assign(patch, rangeHelper.presetRange(pageContext.data.selectedDatePreset, now))
}
const changed = {}
Object.keys(patch).forEach(key => {
if (pageContext.data[key] !== patch[key]) changed[key] = patch[key]
})
if (Object.keys(changed).length > 0) pageContext.setData(changed)
}

function _filterParams(pageContext) {
  const { pendingDays, selectedSubjectId, selectedErrorType, selectedTopic, reportTopic, dateFrom, dateTo } = pageContext.data
  // Report statistics span the learner's subjects. Resetting returns to the 408 book.
  const params = pendingDays || reportTopic ? {} : { product_scope: 'exam408' }
  if (pendingDays) params.pending_days = pendingDays
  if (selectedSubjectId) params.subject_id = selectedSubjectId
  if (selectedErrorType) params.error_type = selectedErrorType
  if (pageContext.data.keyword) params.keyword = pageContext.data.keyword
  if (selectedTopic) {
    params.topic = selectedTopic
    if (reportTopic && reportTopic.pointId) params.knowledge_point_id = reportTopic.pointId
    if (reportTopic && reportTopic.unmasteredOnly) params.unmastered_only = true
  }
  if (dateFrom) params.date_from = dateFrom
  if (dateTo) params.date_to = dateTo
  return params
}

function toggleFilter(pageContext) {
  if (pageContext.data.showFilter) {
    pageContext.setData({ showFilter: false })
    return
  }
  pageContext._syncDateFilter()
  const data = pageContext.data
  if (!data.subjectsLoading) pageContext.loadSubjects()
  const { selectedSubjectId, selectedErrorType, selectedTopic, reportTopic,
    selectedDatePreset, dateFrom, dateTo, pendingDays } = data
  pageContext.setData({
    showFilter: !data.showFilter,
    filterDraft: { selectedSubjectId, selectedErrorType, selectedTopic, reportTopic: reportTopic || null,
      selectedDatePreset, dateFrom, dateTo, pendingDays: pendingDays || null },
  })
}

function updateFilters(pageContext, patch) {
  if (pageContext.data.showFilter) {
    pageContext.setData({ filterDraft: { ...pageContext.data.filterDraft, ...patch } })
  } else {
    pageContext._beginFilterReload(patch)
  }
}

function applyFilters(pageContext) {
  const { showFilter, filterDraft } = pageContext.data
  if (!showFilter || !filterDraft) return
  const changed = Object.keys(filterDraft).some(key => (pageContext.data[key] ?? null) !== filterDraft[key])
  const stale = pageContext._loadedFilterKey && pageContext._loadedFilterKey !== JSON.stringify(pageContext._filterParams())
  if (changed || stale) pageContext._beginFilterReload({ ...filterDraft, showFilter: false })
  else pageContext.setData({ showFilter: false })
}

function selectSubject(pageContext, e) {
  const val = e.detail.value
  const subjectId = (val === '' || val == null) ? null : Number(val)
  updateFilters(pageContext, { selectedSubjectId: subjectId })
}

function selectErrorType(pageContext, e) {
  updateFilters(pageContext, { selectedErrorType: e.detail.value, pendingDays: null })
}

function onDateFilterChange(pageContext, e) {
  const range = e.detail || {}
  updateFilters(pageContext, { selectedDatePreset: range.preset || '', dateFrom: range.dateFrom || '', dateTo: range.dateTo || '' })
}

function retryList(pageContext) {
return pageContext.loadList(pageContext.data.list.length === 0)
}

function clearTopic(pageContext) {
  updateFilters(pageContext, { selectedTopic: '', reportTopic: null })
}

function loadMore(pageContext) {
if (pageContext.data.loading || pageContext.data.searchPending || !pageContext.data.hasMore) return
pageContext.loadList()
}

function normalizeSearch(value) {
  return String(value || '').slice(0, 100).trim().replace(/\s+/g, ' ')
}

function cancelSearch(pageContext) {
  if (pageContext._searchTimer != null) clearTimeout(pageContext._searchTimer)
  pageContext._searchTimer = null
}

function commitSearch(pageContext, value) {
  cancelSearch(pageContext)
  if (!pageContext._alive || pageContext._destroyed) return
  const keyword = normalizeSearch(value)
  if (keyword === (pageContext.data.keyword || '') && pageContext._loadedFilterKey === JSON.stringify(pageContext._filterParams())) {
    pageContext.setData({ searchPending: false, loading: false })
    return
  }
  pageContext._beginFilterReload({ keyword, searchPending: false })
}

function onSearchInput(pageContext, event) {
  const value = String(event.detail.value || '').slice(0, 100)
  const keyword = normalizeSearch(value)
  pageContext.setData({ searchInput: value })
  if (!pageContext.data.searchPending && keyword === (pageContext.data.keyword || '')) return
  cancelSearch(pageContext)
  pageContext._listRequestSeq++
  pageContext._taskFlowRequestSeq++
  pageContext.setData({ searchPending: true, loading: true, listError: '',
    selectedIds: [], selectedIdMap: {}, selectedCount: 0, allVisibleSelected: false })
  if (event.detail.isComposing) return
  if (!keyword) return commitSearch(pageContext, value)
  pageContext._searchTimer = setTimeout(() => commitSearch(pageContext, value), 300)
}

function onSearchConfirm(pageContext, event) {
  const value = event.detail.value == null ? pageContext.data.searchInput : event.detail.value
  pageContext.setData({ searchInput: String(value || '').slice(0, 100) })
  commitSearch(pageContext, value)
}

function clearSearch(pageContext) {
  onSearchInput(pageContext, { detail: { value: '' } })
}

function resetFilters(pageContext) {
  const reset = {
    selectedSubjectId: null,
    selectedErrorType: '',
    selectedTopic: '',
    reportTopic: null,
    selectedDatePreset: '',
    pendingDays: null,
    dateFrom: '',
    dateTo: '',
  }
  if (!pageContext.data.showFilter) reset.filterCount = 0
  updateFilters(pageContext, reset)
}

module.exports = { _updateFilterCount, _hasFilters, _syncDateFilter, _filterParams, toggleFilter, applyFilters, selectSubject, selectErrorType, onDateFilterChange, retryList, clearTopic, loadMore, resetFilters, onSearchInput, onSearchConfirm, clearSearch, cancelSearch, normalizeSearch }
