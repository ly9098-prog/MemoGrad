async function allowInsightDetails(page, { requestClient, getPlatform }) {
const sequence = page._aiDiagnosisRequestId
const toggleSequence = page._aiInsightToggleSeq
try {
const result = await requestClient.get('/stats/ai-diagnosis/access')
if (!page._alive || page._destroyed || sequence !== page._aiDiagnosisRequestId || toggleSequence !== page._aiInsightToggleSeq) return false
if (result && result.allowed === true) return true
page._aiDiagnosisRequestId++
page._aiDiagnosisPromise = null
page._aiDiagnosisPollPromise = null
page.setData({ aiDiagnosis: null, aiInsightText: '', aiInsightWeakPoints: [],
aiInsightSuggestions: [], aiInsightHasDetails: false, aiInsightExpanded: false,
aiDiagnosisLoading: false, aiDiagnosisRefreshing: false, aiDiagnosisCacheTimeLabel: '' })
getPlatform().showToast({ title: '考试进行中，交卷后可查看洞察', icon: 'none' })
} catch (_) {
if (page._alive && !page._destroyed && toggleSequence === page._aiInsightToggleSeq) getPlatform().showToast({ title: '暂无法确认洞察访问状态，请重试', icon: 'none' })
}
return false
}

async function toggleAiInsight(pageContext, { getPlatform, requestClient }) {
const sequence = ++pageContext._aiInsightToggleSeq
if (pageContext.data.aiInsightExpanded || pageContext._aiInsightOpening) {
pageContext._aiInsightOpening = false
pageContext.setData({ aiInsightExpanded: false })
return
}
pageContext._aiInsightOpening = true
const allowed = await allowInsightDetails(pageContext, { getPlatform, requestClient })
if (sequence !== pageContext._aiInsightToggleSeq) return
pageContext._aiInsightOpening = false
if (!allowed) return
pageContext.setData({ aiInsightExpanded: true })
if (!pageContext.data.aiDiagnosis && (pageContext.data.aiDiagnosisLoading || pageContext.data.aiDiagnosisRefreshing)) {
getPlatform().showToast({ title: 'AI 正在分析，请稍候', icon: 'none' })
return
}
if (!pageContext.data.aiDiagnosis) {
getPlatform().showLoading({ title: '正在生成洞察', mask: false })
try {
const diagnosis = await pageContext.ensureAiDiagnosis({ force: false })
if (!pageContext._alive || pageContext._destroyed) return
if (!diagnosis) {
getPlatform().showToast({ title: '暂未生成有效洞察', icon: 'none' })
return
}
} finally {
getPlatform().hideLoading()
}
}
}

function refreshAiDiagnosis(pageContext, { getPlatform }) {
if (pageContext._aiDiagnosisPromise || pageContext.data.aiDiagnosisRefreshing || pageContext.data.aiDiagnosisLoading) {
getPlatform().showToast({ title: pageContext.data.aiDiagnosisRefreshing ? '正在更新中...' : '正在分析中...', icon: 'none' })
return
}
if (pageContext._aiStatsLoaded) {
var total = (pageContext.data.stats || {}).total
if (total === 0) {
getPlatform().showToast({ title: '暂无错题数据', icon: 'none' })
return
}
}
pageContext.ensureAiDiagnosis({ force: true })
}

function toggleAiInsightMethods(pageContext) {
pageContext.setData({ aiInsightShowMethods: !pageContext.data.aiInsightShowMethods })
}

function toggleAiInsightPoint(pageContext, event) {
const index = Number(event && event.currentTarget && event.currentTarget.dataset.index)
if (!Number.isSafeInteger(index) || index < 0 || index >= pageContext.data.aiInsightWeakPoints.length) return
pageContext.setData({ aiInsightOpenIndex: pageContext.data.aiInsightOpenIndex === index ? -1 : index })
}

async function onAiFeedback(pageContext, { requestClient, getPlatform }, event) {
const helpful = event && event.currentTarget && event.currentTarget.dataset.rating === 'helpful'
const types = ['分析不准确', '遗漏薄弱点', '建议不合理', '其他问题']
const index = helpful ? 0 : await pageContext._showAppOptions({ title: '反馈这次分析', items: types })
if (index < 0) return
const feedbackType = helpful ? '分析有帮助' : (types[index] || '其他问题')
try {
await requestClient.post('/ai/feedback', { source: 'wrong_book', feedback_type: feedbackType })
getPlatform().showToast({ title: '反馈已提交，感谢您的帮助', icon: 'success' })
} catch (_) {
getPlatform().showToast({ title: '反馈提交失败，请稍后重试', icon: 'none' })
}
}

module.exports = { toggleAiInsight, toggleAiInsightMethods, toggleAiInsightPoint, refreshAiDiagnosis, onAiFeedback }
