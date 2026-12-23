const api = require('../../../utils/api');
const { knowledgePracticeSync } = require('../../../utils/storage');
const errorDiagnosis = require('../utils/error-diagnosis');
const { hasDetailedPracticePayload: _hasDetailedPayload, readSummaryFromOptions: _readSummaryFromOptions } = require('./utils/payload-readers');
const { isPayloadRequestValid: _isPayloadRequestValid, extractCreatedAtFromCacheKey } = require('./utils/cache-validation');
const { buildReviewItem: _buildReviewItem, normalizeReviewItem: _normalizeReviewItem } = require('./utils/review-item-builder');
const { normalizeGrowthProfile: _normalizeGrowthProfile } = require('./utils/growth-helpers');
const { buildRecoveredResultPayload: _buildRecoveredResultPayload } = require('./utils/recovered-payload-builder');
const { normalizePracticeReturnRoute: _normalizePracticeReturnRoute, safeDecodeJson: _safeDecodeJson } = require('./utils/route-helpers');
const aiTeacher408 = require('../../../utils/ai-teacher-408');
const { safeDecodeURIComponent } = require('../utils/route-params');
const { formatMathPreviewText, formatAnswerPreview, normalizeReviewStatus, pad2, getQuestionTitle, normalizeKpList } = require('./utils/review-preview-format');
const { buildReviewAnalysisView } = require('./utils/review-analysis-view');
const {
  applyPracticePayloadOrchestration,
} = require('./utils/practice-payload-mapper');
const { createTrendLoadController } = require('./utils/trend-load-controller');
const { createReview408TeacherController } = require('./utils/review-408-teacher-controller');
const { createBatchDiagnosisController } = require('./utils/batch-diagnosis-controller');
const { createBackNavigationController } = require('./utils/back-navigation-controller');
const {
  buildPracticePayloadPageState,
  buildPracticePayloadPageCapabilities,
} = require('./utils/practice-result-payload-page-adapter');
const { buildBatchDiagnosisPageCapabilities } = require('./utils/practice-result-diagnosis-page-adapter');
const { buildTrendLoadPageCapabilities } = require('./utils/practice-result-trend-page-adapter');
const { buildReview408TeacherPageCapabilities } = require('./utils/practice-result-teacher-page-adapter');
const { buildBackNavigationPageCapabilities } = require('./utils/practice-result-navigation-page-adapter');
const { openResultWrongDetail, openResultCorrectDetail } = require('./utils/practice-result-wrong-detail-page-adapter');
const { readGuestResult } = require('../../../utils/launch-session-store');
const { createReportPageMethods } = require('./utils/report-page-methods');
const RESULT_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const PRACTICE_PENDING_SUBMISSION_KEY_PREFIX = 'practice_pending_submission_v1';
const PRACTICE_PENDING_SUBMISSION_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_GROWTH = {
total_exp: 0,
level: 1,
level_title: '起步',
levelTitle: '起步',
level_progress_pct: 0,
exp_current: 0,
exp_to_next: 200,
streak_days: 0,
streak_title: '',
daily_boost: '',
badges: []
};
function normalizePracticeReturnRoute(value) { return _normalizePracticeReturnRoute(value) }
function safeDecodeJson(value) { return _safeDecodeJson(value) }
function normalizeGrowthProfile(raw) { return _normalizeGrowthProfile(raw) }
Page({
...createReportPageMethods({ api, wx }),
data: {
report: {},
durationSeconds: 0,
reportTrendIndex: -1,
selectedBadgeKey: '',
reportScrollTarget: '',
reportStatusBarHeight: 20,
reportNavigationHeight: 44,
reportCapsuleInset: 12,
guestMode: false,
questionFilter: 'all',
subjectName: '',
correctCount: 0,
wrongCount: 0,
skippedCount: 0,
partialCount: 0,
partialLabel: '未完成',
totalCount: 0,
accuracyPct: 0,
reviewItems: [],
filteredReviewItems: [],
wrongReviewItems: [],
batchDiagnosisMode: false,
batchSelectedMap: {},
batchSelectedCount: 0,
batchSelectableCount: 0,
batchDiagnosisSaving: false,
trendData: [],
trendSummary: '近 7 天',
trendLoading: true,
trendAvailable: false,
growth: DEFAULT_GROWTH,
growthAvailable: false,
unlockedBadgeCount: 0,
reviewDialogVisible: false,
reviewDialog: {
title: '',
questionTitle: '',
status: '',
statusLabel: '',
userAnswer: '',
correctAnswer: '',
analysisSections: [],
analysisFormatError: false,
questionId: 0,
questionVersionId: 0,
diagnosisId: 0
},
teacherActions: aiTeacher408.ACTIONS,
teacherAction: '',
teacherLoading: false,
teacherResult: null,
teacherErrorText: '',
teacherSheetVisible: false,
teacherChoosingAction: false,
heroTopPaddingPx: 28
},
onLoad(options) {
this._pageAlive = true;
this._resultVisible = false;
this._diagnosisRefreshSeq = 0;
this._returnTo = normalizePracticeReturnRoute((options || {}).return_to);
this._launchSource = String((options || {}).source || '').trim().slice(0, 32);
this._launchSubjectId = Number((options || {}).subject_id) || 0;
this._launchKnowledgePointId = Number((options || {}).knowledge_point_id) || 0;
this._practiceRequestId = safeDecodeURIComponent((options || {})._rid, '').trim().slice(0, 128);
this._navigationLocked = false;
this._sessionPayload = null;
this._dashboardLoadId = 0;
this._teacherRequestSeq = 0;
this._teacherCache = Object.create(null);
this._teacherInflight = Object.create(null);
this.measureSafeNavigation();
if (String((options || {}).guest) === '1') {
  this._bootGuestResult();
  return;
}
this.bindEventChannel();
const rawOptionPayload = this.readPayloadFromOptions(options || {});
const optionPayload = rawOptionPayload && this._isPayloadRequestValid(rawOptionPayload, this._practiceRequestId)
? rawOptionPayload
: null;
const cachePayload = optionPayload ? null : this.readPayloadFromCache(options || {});
const primaryPayload = optionPayload || cachePayload;
const summaryPayload = primaryPayload ? null : this.readSummaryFromOptions(options || {});
this.applyPracticePayload(primaryPayload || summaryPayload || {});
const requestId = String(this._practiceRequestId || '').trim();
if (primaryPayload && this._hasDetailedPracticePayload(primaryPayload)) {
if (requestId) this._clearPendingSubmission(requestId);
} else if (requestId) {
this.recoverSubmittedResult(options || {});
}
this.loadDashboardData();
},
onUnload() {
this._pageAlive = false;
this._diagnosisRefreshSeq++;
this._dashboardLoadId++;
this._teacherRequestSeq++;
this._teacherInflight = null;
},
onShow() {
this._navigationLocked = false;
this._resultVisible = true;
this.refreshWrongDiagnoses();
},
_bootGuestResult() {
this._guestMode = true;
this._returnTo = '/pages/home/home';
const payload = readGuestResult();
this.setData({
guestMode: true,
partialLabel: '参考自查',
});
if (!payload) {
wx.showToast({ title: '体验结果已过期，请重新试做', icon: 'none' });
wx.reLaunch({ url: '/pages/home/home' });
return;
}
this.applyPracticePayload(payload);
},
onHide() {
this._resultVisible = false;
this._diagnosisRefreshSeq++;
},
async refreshWrongDiagnoses() {
if (this._guestMode) return;
if (!this._pageAlive || this.data.batchDiagnosisSaving) return;
const seq = this._diagnosisRefreshSeq = (this._diagnosisRefreshSeq || 0) + 1;
const ids = [...new Set((this.data.wrongReviewItems || [])
.map(item => Number(item.wrongQuestionId)).filter(id => Number.isInteger(id) && id > 0))];
if (!ids.length) return;
const diagnoses = new Map();
let cursor = 0;
const isCurrent = () => this._pageAlive && seq === this._diagnosisRefreshSeq;
// Fetch only the diagnosis contract, with bounded concurrency for long result lists.
const worker = async () => {
while (cursor < ids.length && isCurrent()) {
const id = ids[cursor++];
try {
const raw = await api.get(`/wrong-questions/${id}/diagnosis`, {}, { suppressNetworkToast: true });
const diagnosis = errorDiagnosis.normalizeDiagnosis(raw);
if (diagnosis && isCurrent()) diagnoses.set(id, diagnosis);
} catch (_) {
// A failed refresh must not erase an already-recorded diagnosis.
}
}
};
await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker));
if (!isCurrent() || !diagnoses.size || this.data.batchDiagnosisSaving) return;
const update = list => (list || []).map(item => {
const diagnosis = diagnoses.get(Number(item.wrongQuestionId));
return diagnosis ? Object.assign({}, item, {
errorDiagnosis: diagnosis,
errorDiagnosisLabel: diagnosis.primaryLabel,
}) : item;
});
// Preserve current filters, batch selections and the rest of the result dashboard.
this.setData({
reviewItems: update(this.data.reviewItems),
filteredReviewItems: update(this.data.filteredReviewItems),
wrongReviewItems: update(this.data.wrongReviewItems),
});
},
bindEventChannel() {
try {
const channel = this.getOpenerEventChannel && this.getOpenerEventChannel();
if (!channel || !channel.on) return;
const eventNames = [
'practiceResult',
'practice-result',
'result',
'submitResult',
'sessionResult'
];
eventNames.forEach(name => {
channel.on(name, payload => {
if (payload && typeof payload === 'object' &&
this._isPayloadRequestValid(payload, this._practiceRequestId)) {
this.applyPracticePayload(payload);
if (this._practiceRequestId && this._hasDetailedPracticePayload(payload)) {
this._clearPendingSubmission(this._practiceRequestId);
}
}
});
});
} catch (e) {}
},
_hasDetailedPracticePayload(payload) {
return _hasDetailedPayload(payload);
},
readPayloadFromOptions(options) {
const keys = ['payload', 'result', 'data', 'session', 'practiceResult'];
for (let keyIndex = 0; keyIndex < keys.length; keyIndex++) {
const key = keys[keyIndex];
if (!options[key]) continue;
if (typeof options[key] === 'object') return options[key];
const parsed = safeDecodeJson(options[key]);
if (parsed) return parsed;
}
return null;
},
readSummaryFromOptions(options) {
return _readSummaryFromOptions(options);
},
_getCurrentUserId() {
try {
const user = wx.getStorageSync('user');
if (!user || typeof user !== 'object') return '';
const candidates = [user.id, user.user_id, user.openid];
for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
const candidate = candidates[candidateIndex];
if (candidate === undefined || candidate === null) continue;
const value = String(candidate).trim();
if (value) return value;
}
return '';
} catch (_) {
return '';
}
},
_isPayloadRequestValid(value, expectedRequestId) {
return _isPayloadRequestValid(value, expectedRequestId);
},
_isResultCacheValid(value, expectedCacheKey, expectedRequestId) {
if (!value || typeof value !== 'object') return false;
if (expectedCacheKey && String(value._cacheKey || '') !== expectedCacheKey) return false;
if (!this._isPayloadRequestValid(value, expectedRequestId)) return false;
const currentUserId = this._getCurrentUserId();
const cachedUserId = value._userId === undefined || value._userId === null ? '' : String(value._userId);
if (cachedUserId && (!currentUserId || cachedUserId !== currentUserId)) return false;
let createdAt = Number(value._createdAt || 0);
if (!(createdAt > 0)) createdAt = extractCreatedAtFromCacheKey(value._cacheKey);
if (createdAt > 0 && Date.now() - createdAt > RESULT_CACHE_MAX_AGE_MS) return false;
return true;
},
readPayloadFromCache(options) {
const expectedCacheKey = options && options._ck ? String(options._ck) : '';
const expectedRequestId = safeDecodeURIComponent((options || {})._rid, '').trim().slice(0, 128);
const keys = [
'practiceResult',
'practice_result',
'lastPracticeResult',
'practiceSessionResult'
];
for (let keyIndex = 0; keyIndex < keys.length; keyIndex++) {
const key = keys[keyIndex];
try {
const value = wx.getStorageSync(key);
if (value && typeof value === 'object' && this._isResultCacheValid(value, expectedCacheKey, expectedRequestId)) return value;
const parsed = safeDecodeJson(value);
if (parsed && this._isResultCacheValid(parsed, expectedCacheKey, expectedRequestId)) return parsed;
} catch (e) {}
}
return null;
},
_pendingSubmissionStorageKey() {
const userId = this._getCurrentUserId();
return userId ? `${PRACTICE_PENDING_SUBMISSION_KEY_PREFIX}:${userId}` : '';
},
_readPendingSubmissionForRecovery(requestId) {
const key = this._pendingSubmissionStorageKey();
if (!key || !requestId) return null;
try {
const item = wx.getStorageSync(key);
if (!item || item.version !== 1 || !item.submission) return null;
if (String(item.submission.requestId || '') !== String(requestId)) return null;
const freshnessAt = Number(item.updatedAt) || Number(item.createdAt) || 0;
if (!freshnessAt || Date.now() - freshnessAt > PRACTICE_PENDING_SUBMISSION_TTL_MS) return null;
return item;
} catch (_) {
return null;
}
},
_clearPendingSubmission(requestId) {
const key = this._pendingSubmissionStorageKey();
if (!key) return;
try {
const item = wx.getStorageSync(key);
if (!item || !item.submission || String(item.submission.requestId || '') === String(requestId || '')) {
wx.removeStorageSync(key);
}
} catch (_) {}
},
  _buildRecoveredResultPayload(submission, submitResult, options) {
    return _buildRecoveredResultPayload(submission, submitResult, String((options || {})._ck || ""));
  },
async recoverSubmittedResult(options) {
const requestId = String(this._practiceRequestId || safeDecodeURIComponent((options || {})._rid, '')).trim();
const pending = this._readPendingSubmissionForRecovery(requestId);
if (!pending || !pending.submission || !this._pageAlive) {
wx.showToast({ title: '详细复盘数据暂无法恢复', icon: 'none' });
return;
}
const submission = pending.submission;
const payload = {
answers: submission.answers || [],
skipped_question_ids: submission.skippedQuestionIds || [],
session: submission.session || null,
_traceId: submission.traceId || '',
};
if (!submission.batchToken) {
wx.showToast({ title: '恢复凭据已失效，请重新进入练习', icon: 'none' });
return;
}
payload.batch_token = submission.batchToken;
try {
const submitResult = await api.post('/practice/batch-submit', payload);
if (!this._pageAlive) return;
const recovered = this._buildRecoveredResultPayload(submission, submitResult || {}, options || {});
let cached = false;
try {
wx.setStorageSync('lastPracticeResult', recovered);
cached = true;
} catch (storageError) {
console.warn('恢复结果后写入本地缓存失败', storageError);
}
this.applyPracticePayload(recovered);
if (cached) this._clearPendingSubmission(requestId);
} catch (e) {
if (!this._pageAlive) return;
console.error('恢复已提交练习结果失败', e);
wx.showToast({ title: '详细复盘恢复失败，可稍后重试', icon: 'none' });
}
},
  applyPracticePayload(payload) {
    const result = this._practicePayloadController().apply(payload)
    this._syncReportView()
    return result
  },

  _practicePayloadController() {
    if (!this._practicePayloadCtl) {
      this._practicePayloadCtl = {
        apply: payload => applyPracticePayloadOrchestration(
          payload, this._practicePayloadPorts(), this._practicePageState()
        ),
      }
    }
    return this._practicePayloadCtl
  },

  _practicePageState() {
    return buildPracticePayloadPageState(this)
  },

  _practicePayloadPorts() {
    if (!this._practicePayloadPortsCached) {
      this._practicePayloadPortsCached = buildPracticePayloadPageCapabilities(this, {
        knowledgePracticeSync,
      });
    }
    return this._practicePayloadPortsCached;
  },
buildReviewItem(question, result, answer, index) {
  return _buildReviewItem(question, result, answer, index, { normalizeReviewStatus, pad2, getQuestionTitle, formatAnswerPreview, formatMathPreviewText, normalizeKpList });
},
normalizeReviewItem(item, index) {
  return _normalizeReviewItem(item, index, { normalizeReviewStatus, pad2, getQuestionTitle, formatAnswerPreview, formatMathPreviewText, normalizeKpList });
},
_showAppOptions(opts) {
const dialog = this.selectComponent('#appDialog');
if (!dialog || typeof dialog.showOptions !== 'function') return Promise.resolve(-1);
return dialog.showOptions(opts || {});
},
onWrongRowTap(e) {
if (this.data.batchDiagnosisMode) this.toggleBatchWrong(e);
else return this.openQuestionDetail(e);
},
toggleBatchDiagnosisMode() {
if (this.data.batchDiagnosisSaving) return;
const next = !this.data.batchDiagnosisMode;
this.setData({
batchDiagnosisMode: next,
batchSelectedMap: {},
batchSelectedCount: 0,
});
},
toggleBatchWrong(e) {
if (!this.data.batchDiagnosisMode || this.data.batchDiagnosisSaving) return;
const wqId = Number(e.currentTarget.dataset.wqid || 0);
if (!wqId) return;
const selected = Object.assign({}, this.data.batchSelectedMap || {});
if (selected[wqId]) delete selected[wqId];
else selected[wqId] = true;
this.setData({
batchSelectedMap: selected,
batchSelectedCount: Object.keys(selected).length,
});
},
toggleSelectAllWrong() {
if (!this.data.batchDiagnosisMode || this.data.batchDiagnosisSaving) return;
const rows = (this.data.wrongReviewItems || []).filter(item => Number(item.wrongQuestionId) > 0);
const allSelected = rows.length > 0 && rows.every(item => (this.data.batchSelectedMap || {})[Number(item.wrongQuestionId)]);
const selected = {};
if (!allSelected) rows.forEach(item => { selected[Number(item.wrongQuestionId)] = true; });
this.setData({
batchSelectedMap: selected,
batchSelectedCount: Object.keys(selected).length,
});
},
  async applyBatchDiagnosis() {
    return this._batchDiagnosisController().apply()
  },

  _batchDiagnosisController() {
    if (!this._batchDiagnosis) {
      this._batchDiagnosis = createBatchDiagnosisController(
        buildBatchDiagnosisPageCapabilities(this, { api })
      )
    }
    return this._batchDiagnosis
  },
async loadDashboardData() {
if (!this._pageAlive) return;
if (this._guestMode) return;
const loadId = ++this._dashboardLoadId;
await Promise.allSettled([
this.loadTrends(loadId),
this.loadGrowth(loadId)
]);
},
_isDashboardLoadCurrent(loadId) {
return this._pageAlive && loadId === this._dashboardLoadId;
},
  async loadTrends(loadId = this._dashboardLoadId) {
    return this._trendLoadController().load(loadId)
  },

  _trendLoadController() {
    if (!this._trendLoad) {
      this._trendLoad = createTrendLoadController(
        buildTrendLoadPageCapabilities(this, {})
      )
    }
    return this._trendLoad
  },
async loadGrowth(loadId = this._dashboardLoadId) {
if (!this._isDashboardLoadCurrent(loadId)) return;
let resolved = null;
const embedded = normalizeGrowthProfile(
this._sessionPayload && (
this._sessionPayload.growth ||
this._sessionPayload.growth_profile ||
this._sessionPayload.growthProfile ||
(this._sessionPayload.stats && this._sessionPayload.stats.growth)
)
);
if (embedded) resolved = embedded;
try {
const raw = await this.requestApi('/api/v1/stats/growth');
if (!this._isDashboardLoadCurrent(loadId)) return;
const growth = normalizeGrowthProfile(raw);
if (growth) resolved = growth;
} catch (e) {}
if (!resolved || (resolved.total_exp === 0 && this.data.totalCount > 0)) {
try {
const dashboard = await this.requestApi('/api/v1/stats/dashboard-v2', {
trend_days: 7,
include_yearly_summary: false,
include_growth: true,
include_adaptive: false
});
if (!this._isDashboardLoadCurrent(loadId)) return;
const growth = normalizeGrowthProfile(dashboard && dashboard.growth);
if (growth && (growth.total_exp > 0 || !resolved)) resolved = growth;
} catch (e) {}
}
if (!resolved || !this._isDashboardLoadCurrent(loadId)) {
if (this._isDashboardLoadCurrent(loadId)) this.setData({ growthAvailable: false });
return;
}
const unlockedBadgeCount = (resolved.badges || []).filter(item => item && item.unlocked).length;
this.setData({
growth: resolved,
growthAvailable: true,
unlockedBadgeCount
});
this._syncReportView();
},
requestApi(path, data = {}) {
const normalizedPath = String(path || '').replace(/^\/api\/v1(?=\/|$)/, '') || '/'
return api.get(normalizedPath, data)
},
switchQuestionFilter(e) {
const key = e.currentTarget.dataset.key || 'all';
if (key === this.data.questionFilter) return;
let filteredReviewItems = this.data.reviewItems;
if (key === 'correct') filteredReviewItems = filteredReviewItems.filter(item => item.status === 'correct');
if (key === 'wrong') filteredReviewItems = filteredReviewItems.filter(item => item.status === 'wrong');
if (key === 'skipped') filteredReviewItems = filteredReviewItems.filter(item => item.status === 'skipped');
if (key === 'partial') filteredReviewItems = filteredReviewItems.filter(item => item.status === 'partial');
this.setData({
questionFilter: key,
filteredReviewItems,
batchDiagnosisMode: false,
batchSelectedMap: {},
batchSelectedCount: 0,
});
this._syncReportView();
},
openQuestionDetail(e) {
const id = e.currentTarget.dataset.id;
const target = this.data.reviewItems.find(item => String(item.questionId) === String(id));
if (!target) return;
if (target.status === 'correct') return openResultCorrectDetail(this, target, wx);
if (!this._guestMode && target.status === 'wrong') {
return openResultWrongDetail(this, { api }, target);
} else {
const statusLabel = target.statusLabel === '参考自查' ? '参考自查'
: (target.status === 'partial' ? '未完成'
  : (target.status === 'skipped' ? '已跳过' : '未答对'));
const title = target.statusLabel === '参考自查' ? '参考题复盘'
: (target.status === 'partial'
? '未完成题复盘'
: (target.status === 'skipped' ? '跳过题复盘' : '题目复盘'));
const analysisView = buildReviewAnalysisView(target.analysis);
this._teacherRequestSeq++;
this.setData({
reviewDialogVisible: true,
teacherSheetVisible: false,
teacherLoading: false,
teacherChoosingAction: false,
teacherResult: null,
teacherErrorText: '',
reviewDialog: {
title,
questionTitle: target.title || '',
status: target.status,
statusLabel,
userAnswer: target.userAnswer || '未作答',
correctAnswer: target.correctAnswer || '-',
analysisSections: analysisView.sections,
analysisFormatError: analysisView.formatError,
questionId: Number(target.questionId || 0),
questionVersionId: Number(target.questionVersionId || 0),
diagnosisId: target.errorDiagnosis ? Number(target.errorDiagnosis.id || 0) : 0
}
});
}
},
_teacherCacheKey(dialog, action) {
const d = dialog || {};
return [
Number(d.questionId || 0),
Number(d.questionVersionId || 0),
Number(d.diagnosisId || 0),
String(action || ''),
String(d.userAnswer || ''),
].join('|');
},
open408TeacherFromReview() {
const dialog = this.data.reviewDialog || {};
if (!dialog.questionId) return;
const action = dialog.status === 'correct' ? 'explain_correct' : 'core_concept';
this.run408TeacherFromReview(action);
},
select408TeacherAction(e) {
const action = String(e.currentTarget.dataset.action || '');
if (action) return this.run408TeacherFromReview(action, { refresh: true });
},
  async run408TeacherFromReview(action, options) {
    if (this._guestMode || !aiTeacher408.ACTION_BY_KEY[action]) return
    if (!this.data.teacherLoading) this.setData({ teacherAction: action, teacherChoosingAction: false })
    return this._review408TeacherController().run(action, options)
  },

retry408Teacher() {
if (this.data.teacherLoading || !(this.data.teacherErrorText || (this.data.teacherResult && this.data.teacherResult.fromFallback))) return;
return this.run408TeacherFromReview(this.data.teacherAction, { refresh: true });
},
show408TeacherActions() {
if (this.data.teacherLoading) return;
this.setData({ teacherChoosingAction: true, teacherErrorText: '' });
},
cancel408TeacherActions() {
this.setData({ teacherChoosingAction: false });
},

  _review408TeacherController() {
    if (!this._review408Teacher) {
      this._review408Teacher = createReview408TeacherController(
        buildReview408TeacherPageCapabilities(this, { api })
      )
    }
    return this._review408Teacher
  },
close408Teacher() {
this.setData({ teacherSheetVisible: false });
},
closeReviewDialog() {
if (!this.data.reviewDialogVisible && !this.data.teacherSheetVisible) return;
this.setData({ reviewDialogVisible: false, teacherSheetVisible: false });
},
stopPropagation() {},
noop() {},
navigateToWrongDetail(wrongQuestionId) {
    if (this._guestMode) return
if (!wrongQuestionId || this._navigationLocked) return;
const normalizedCurrentId = Number(wrongQuestionId);
const ids = [];
const seen = new Set();
(this.data.wrongReviewItems || []).forEach(item => {
const id = Number(item && item.wrongQuestionId);
if (!Number.isFinite(id) || id <= 0 || seen.has(id)) return;
seen.add(id);
ids.push(id);
});
if (Number.isFinite(normalizedCurrentId) && normalizedCurrentId > 0 && !seen.has(normalizedCurrentId)) {
ids.unshift(normalizedCurrentId);
}
const currentIdx = Math.max(0, ids.indexOf(normalizedCurrentId));
try {
wx.setStorageSync('wrong_detail_nav', {
ids,
ts: Date.now(),
source: 'practice-result'
});
} catch (e) {
console.warn('保存答题结果错题导航上下文失败', e);
}
this._navigationLocked = true;
wx.navigateTo({
url: `/subpackages/study/wrong-detail/wrong-detail?id=${encodeURIComponent(wrongQuestionId)}&idx=${currentIdx}&source=practice-result`,
fail: () => {
this._navigationLocked = false;
if (this._pageAlive) {
wx.showToast({ title: '暂时无法打开题目详情', icon: 'none' });
}
}
});
},
  handleBack() {
    if (this.data.isReviewResult) return this._leaveReviewReport(false)
    return this._backNavigationController().back()
  },
  continueReview() {
    return this._leaveReviewReport(true)
  },
  _restoreResultBackGuard() {
    const guard = this.selectComponent && this.selectComponent('#resultBackGuard')
    if (guard && typeof guard.restoreGuard === 'function') guard.restoreGuard()
  },
  _leaveReviewReport(startNextGroup) {
    if (this._navigationLocked) return
    const navigate = () => {
      const navigation = this._backNavigationController()
      if (!(this.data.reviewRemainingCount > 0)) return navigation.back('/pages/home/home')
      const channel = this.getOpenerEventChannel && this.getOpenerEventChannel()
      if (channel && typeof channel.emit === 'function') channel.emit('reviewReturn', startNextGroup)
      const overview = '/subpackages/study/review-today/review-today'
      navigation.back(startNextGroup ? overview + '?autostart=1' : overview)
    }
    const guard = this.selectComponent && this.selectComponent('#resultBackGuard')
    if (guard) return guard.navigateOut(navigate)
    navigate()
  },
  repeatGuestPractice() {
    return this._backNavigationController().repeatGuest()
  },
  _backNavigationController() {
    if (!this._backNavigation) {
      this._backNavigation = createBackNavigationController(
        buildBackNavigationPageCapabilities(this, {})
      )
    }
    return this._backNavigation
  },
});
