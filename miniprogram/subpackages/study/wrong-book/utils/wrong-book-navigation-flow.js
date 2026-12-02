async function _checkExportCapability(pageContext, { settings, exportClient }) {
const requestId = ++pageContext._exportCapabilityRequestId
pageContext.setData({
exportAvailable: false,
exportCapabilityChecked: false,
exportUnavailableText: '当前导出功能不可用',
})
if (settings.WRONG_BOOK_EXPORT_ENABLED !== true) {
pageContext.setData({
exportCapabilityChecked: true,
exportUnavailableText: '当前导出功能不可用',
})
return
}
try {
const capability = await exportClient.getCapabilities()
if (requestId !== pageContext._exportCapabilityRequestId) return
const available = !!(
capability &&
capability.export_enabled === true &&
capability.pdf_enabled === true
)
pageContext.setData({
exportAvailable: available,
exportCapabilityChecked: true,
exportUnavailableText: available
? ''
: exportClient.getExportCapabilityErrorMessage(null, capability),
})
} catch (error) {
if (requestId !== pageContext._exportCapabilityRequestId) return
pageContext.setData({
exportAvailable: false,
exportCapabilityChecked: true,
exportUnavailableText: exportClient.getExportCapabilityErrorMessage(error),
})
}
}

function goBack({ getPlatform }) {
getPlatform().navigateBack({ fail: () => getPlatform().reLaunch({ url: '/pages/home/home' }) })
}

function navigationGroup(page, id) {
if (page.data.activeView === 'all') return 'all'
const workflow = page.selectComponent && page.selectComponent('#mistakeWorkflow')
return workflow && workflow.getNavigationGroup ? workflow.getNavigationGroup(id) : ''
}

async function _navigateToDetail(page, id, { getPlatform, requestClient }) {
if (!page._alive || page._destroyed || page.data.detailOpening || page.data.workflowLaunching || page.data.batchMode) return
id = Number(id)
if (!Number.isSafeInteger(id) || id <= 0) return
const group = navigationGroup(page, id)
if (!group) return
page._syncDateFilter()
const params = { ...page._filterParams(), group }, view = page.data.activeView
const seq = page._listRequestSeq
const token = page._detailOpenSeq = (page._detailOpenSeq || 0) + 1
const control = page.selectComponent && page.selectComponent('#wrongBookMode')
const getMode = () => control && control.getMode() === 'blind' ? 'blind' : 'read'
const isCurrent = () => page._alive && !page._destroyed && !page.data.batchMode &&
  token === page._detailOpenSeq && seq === page._listRequestSeq && page.data.activeView === view && navigationGroup(page, id) === group &&
  JSON.stringify(params) === JSON.stringify({ ...page._filterParams(), group })
page.setData({ detailOpening: true })
try {
const result = await requestClient.get('/wrong-questions/navigation', params)
if (!isCurrent()) return
const ids = Array.from(new Set((result.ids || []).map(Number).filter(value => Number.isSafeInteger(value) && value > 0)))
const idx = ids.indexOf(id)
if (idx < 0) {
getPlatform().showToast({ title: '该题已移出当前分组，请刷新列表', icon: 'none' })
return
}
// Persist only after the complete scope is available; never degrade to a preview queue.
getPlatform().setStorageSync('wrong_detail_nav', { ids, source: 'wrong-book', group, ts: Date.now() })
await new Promise((resolve, reject) => getPlatform().navigateTo({
url: `/subpackages/study/wrong-detail/wrong-detail?id=${id}&idx=${idx}&source=wrong-book&mode=${getMode()}`,
  events: {
  wrongBookChanged() { page._detailChangedSinceLoad = true },
  },
success: resolve, fail: reject,
}))
} catch (error) {
if (isCurrent()) getPlatform().showToast({ title: '打开错题组失败，请重试', icon: 'none' })
} finally {
if (!page._destroyed && token === page._detailOpenSeq) page.setData({ detailOpening: false })
}
}

function onExportSelected(pageContext, { getPlatform, getApplication }) {
if (!pageContext.data.exportAvailable) {
getPlatform().showToast({
title: pageContext.data.exportUnavailableText || '当前导出功能不可用',
icon: 'none',
})
return
}
const ids = (pageContext.data.selectedIds || []).map(id => {
const n = Number(id)
return Number.isFinite(n) ? n : null
}).filter(Boolean)
if (!ids.length) {
getPlatform().showToast({ title: '请先选择错题', icon: 'none' })
return
}
if (ids.length > 100) {
getPlatform().showToast({ title: '单次最多选择 100 道，请调整筛选条件后重试。', icon: 'none' })
return
}
const app = getApplication()
const gd = app.getGlobalData()
gd.exportSelectedIds = ids
getPlatform().navigateTo({ url: '/subpackages/export/export-config/export-config' })
}

function onViewExportRecords({ getPlatform }) {
getPlatform().navigateTo({ url: '/subpackages/export/export-records/export-records' })
}

function goDetail(pageContext, e) {
pageContext._navigateToDetail(e.currentTarget.dataset.id)
}

function openInsightEvidence(page, event, { getPlatform }) {
const id = Number(event.currentTarget.dataset.id)
if (!page._alive || page._destroyed || page.data.batchMode || page.data.detailOpening) return
const points = page.data.aiInsightWeakPoints || []
const evidence = points.flatMap(point => point.evidence || []).find(item => item.id === id)
if (!Number.isSafeInteger(id) || id <= 0 || !evidence || !Number.isSafeInteger(evidence.versionId) || evidence.versionId <= 0) return
page.setData({ detailOpening: true })
getPlatform().navigateTo({
url: `/subpackages/study/wrong-detail/wrong-detail?id=${id}&source=ai-insight&question_version_id=${evidence.versionId}&mode=blind`,
events: { wrongBookChanged() { page._detailChangedSinceLoad = true } },
fail() { getPlatform().showToast({ title: '打开代表题失败，请重试', icon: 'none' }) },
complete() { if (!page._destroyed) page.setData({ detailOpening: false }) },
})
}

module.exports = { _checkExportCapability, goBack, _navigateToDetail, onExportSelected, onViewExportRecords, goDetail, openInsightEvidence }
