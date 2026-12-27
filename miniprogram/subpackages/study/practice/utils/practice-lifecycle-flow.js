const coldResume = require('./cold-resume-controller')
const answerTiming = require('./answer-timing-collector')
const setupPreferences = require('./setup-preferences')

function onLoad(page, options, dependencies) {
const { fastLaunchPresetView, resetRenderGuard, setRenderGuardPage } = dependencies
page._pageAlive = true
page._visible = true
page.setData({ guestMode: Boolean(options && String(options.guest) === '1'), sharedCardKey: options && options._motion ? String(options._motion) : '' })
setupPreferences.initialize(page)
if (page.data.guestMode && String(options.fresh) === '1') coldResume.clear(page)
page._coldResumeRequested = Boolean(options && String(options.resume) === '1')
page._coldResumeOwner = coldResume.userId()
page._coldResumeCreatedAt = undefined
page._subjectsRequestSeq = 0
page._questionsRequestSeq = 0
page._exitConfirmInFlight = false
page._systemBackPromptQueued = false
page._systemBackRearming = false
page._systemBackRearmTimer = null
page._returnNavigationLocked = false
page._launchPreset = page.data.guestMode ? null : page._parseLaunchPreset(options || {})
page.setData({ directEntry: Boolean(page._launchPreset && options && String(options.direct) === '1') })
page._fastLaunchEligible = Boolean(
page._launchPreset &&
page._launchPreset.autostart &&
page._launchPreset.subjectId &&
(page._launchPreset.includeChildren || page._launchPreset.knowledgePointId) &&
page._launchPreset.mode !== 'sequential'
)
page.setData({
entryResolved: true,
launchingPreset: Boolean(page.data.directEntry || page._fastLaunchEligible),
...(page._fastLaunchEligible ? fastLaunchPresetView(page._launchPreset, page.data.selectedMode, page.data.count) : {}),
})
page._launchKnowledgePoint = ''
page._launchKnowledgePointId = null
page._launchIncludeDescendants = false
page._launchQuestionIds = ''
page._launchAllowRepeat = false
page._launchSource = ''
page._launchPlanToken = ''
page._launchReturnTo = page.data.directEntry ? page._launchPreset.returnTo || '' : ''
page._resetSession()
page._pendingResultUrl = ''
page._submittedResultPayload = null
setRenderGuardPage('practice')
resetRenderGuard()
page._initCustomNavigation()
page._updateComputedFields()
page._exitGuardController().syncVisibility()
}

function onUnload(page, dependencies) {
const { getClearTimeout, resetRenderGuard } = dependencies
page._pageAlive = false
coldResume.persist(page)
if (page._practiceSession) page._practiceSession.exitGuardActive = false
page._exitConfirmInFlight = false
page._systemBackPromptQueued = false
page._systemBackRearming = false
if (page._systemBackRearmTimer) {
getClearTimeout()(page._systemBackRearmTimer)
page._systemBackRearmTimer = null
}
page._subjectsRequestSeq++
page._questionsRequestSeq++
resetRenderGuard()
page._clearTimer()
if (page._feedbackTimer) {
getClearTimeout()(page._feedbackTimer)
page._feedbackTimer = null
}
if (page._subjectSheetCloseTimer) {
getClearTimeout()(page._subjectSheetCloseTimer)
page._subjectSheetCloseTimer = null
}
}

function _resetSession(page) {
page._coldResumeCreatedAt = undefined
page._practiceSession = {
traceId: '',
safeModeActive: false,
answerMap: {},
answerTimingState: page.data.guestMode ? null : answerTiming.create(),
answeredFlags: {},
correctCount: 0,
comboCount: 0,
elapsedSec: 0,
activeStartedMonoMs: 0,
startedAtMs: 0,
questionTimeMap: {},
currentQuestionStartedMonoMs: 0,
requestId: '',
recommendationRequestId: '',
batchToken: '',
batchMode: '',
knowledgeScope: null,
submissionSnapshot: null,
backgroundMs: 0,
_backgroundStartedMonoMs: null,
_timingPauseActive: false,
optionKeys: [],
questionRenderCache: Object.create(null),
exitGuardActive: false,
exitGuardMessage: '',
}
}

async function onReady(page, dependencies) {
const { config, getConsole, getDate } = dependencies
if (config.DEV) getConsole().log('[LAYER6_ONREADY]', getDate().now())
page.setData({ enableMathImage: config.enableMathImage || false })
if (page.data.guestMode) {
  coldResume.restore(page)
  await page.loadPracticeSubjects({ skipAutostart: true, preserveSelection: page.data.started })
  return
}
if (page._coldResumeRequested && coldResume.hasPending()) page._coldResumeRequested = false
const recoveryHandled = await page._offerPendingSubmissionRecovery()
if (recoveryHandled || !page._pageAlive) {
if (page.data.launchingPreset) page.setData({ launchingPreset: false })
return
}
if (coldResume.restore(page)) {
if (page.data.started && page._pageAlive) {
page.loadPracticeSubjects({ skipAutostart: true, preserveSelection: true, silent: true }).catch(() => {})
}
return
}
if (page._fastLaunchEligible) {
const applied = await page._applyFastLaunchPreset()
if (applied && page._pageAlive) {
if (page._readPendingSubmission()) {
if (page.data.launchingPreset) page.setData({ launchingPreset: false,
...(page.data.directEntry ? { errorText: '有待确认的交卷，请先处理后重试' } : {}) })
page.loadPracticeSubjects({ skipAutostart: true, preserveSelection: true, silent: true }).catch(() => {})
return
}
await page.startPractice()
if (page._pageAlive && page.data.launchingPreset && !page.data.started) page.setData({ launchingPreset: false })
if (page._pageAlive) {
page.loadPracticeSubjects({ skipAutostart: true, preserveSelection: true, silent: true }).catch(() => {})
}
return
}
}
if (page.data.launchingPreset && !page.data.directEntry) page.setData({ launchingPreset: false })
await page.loadPracticeSubjects()
if (page._pageAlive && page.data.directEntry && !page.data.started) {
page.setData({ launchingPreset: false, errorText: page.data.errorText || '练习暂时无法开始，请重试' })
}
}

function _initCustomNavigation(page, dependencies) {
const { getMath, getPlatform } = dependencies
try {
const windowInfo = getPlatform().getWindowInfo ? getPlatform().getWindowInfo() : {}
const statusBarHeight = Number(windowInfo.statusBarHeight || 20)
let navBarHeight = 44
if (getPlatform().getMenuButtonBoundingClientRect) {
const capsule = getPlatform().getMenuButtonBoundingClientRect()
if (capsule && capsule.height && capsule.top) {
navBarHeight = (capsule.top - statusBarHeight) * 2 + capsule.height
}
}
page.setData({
statusBarHeight: getMath().max(20, statusBarHeight),
navBarHeight: getMath().max(40, navBarHeight),
})
} catch (e) {
page.setData({ statusBarHeight: 20, navBarHeight: 44 })
}
}

function _resetPracticeStateAfterExit(page) {
  coldResume.clear(page)
  page._resetSession()
  page._pendingResultUrl = ''
  page._submittedResultPayload = null
  page._launchPreset = null
  page._fastLaunchEligible = false
  page._launchKnowledgePoint = ''
  page._launchKnowledgePointId = null
  page._launchIncludeDescendants = false
  page._launchQuestionIds = ''
  page._launchAllowRepeat = false
  page._launchSource = ''
  page._launchPlanToken = ''
  if (!page.data.directEntry) page._launchReturnTo = ''
  page.setData({
    started: false,
    loading: false,
    launchingPreset: false,
    submitting: false,
    submitted: false,
    questions: [],
    currentQuestion: null,
    currentAnswerState: null,
    currentIndex: 0,
    totalQuestions: 0,
    answeredCount: 0,
    progressPercent: 0,
    elapsedText: '00:00',
    errorText: '',
    feedbackVisible: false,
    guestNotice: '',
  })
  setupPreferences.reconcileSubjects(page)
}

function _getCurrentUserId(page, dependencies) {
const { getPlatform } = dependencies
try {
const user = getPlatform().getStorageSync('user')
if (!user || typeof user !== 'object') return ''
const candidates = [user.id, user.user_id, user.openid]
for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
const candidate = candidates[candidateIndex]
if (candidate === undefined || candidate === null) continue
const value = String(candidate).trim()
if (value) return value
}
return ''
} catch (_) {
return ''
}
}

function _pendingSubmissionStorageKey(page, dependencies) {
const { PRACTICE_PENDING_SUBMISSION_KEY_PREFIX } = dependencies
const userId = page._getCurrentUserId()
return userId ? `${PRACTICE_PENDING_SUBMISSION_KEY_PREFIX}:${userId}` : ''
}

function _fmt(page, sec, dependencies) {
const { getMath } = dependencies
const s = getMath().max(0, sec || 0)
const m = getMath().floor(s / 60)
const ss = s % 60
return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
}

module.exports = { onLoad, onUnload, _resetSession, onReady, _initCustomNavigation, _resetPracticeStateAfterExit, _getCurrentUserId, _pendingSubmissionStorageKey, _fmt }
