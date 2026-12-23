const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')
const {
  buildGroupSubmitFlowPageCapabilities,
  buildGroupSubmitResultPageCapabilities,
} = require('../subpackages/study/review-today/utils/review-submit-page-adapter')

const root = path.resolve(__dirname, '..')
const pagePath = path.join(root, 'subpackages/study/review-today/review-today.js')

let definition
// The page builds controller ports inside its Node-required page adapters, so the
// harness exposes one wx stub to both the vm sandbox and the host realm.
global.wx = {}
vm.runInNewContext(fs.readFileSync(pagePath, 'utf8'), {
  Page(value) { definition = value },
  require(request) {
    if (request === '../../../utils/api') return { post: async () => ({}) }
    if (request === '../../../config' || request === '../../../utils/storage') return {}
    return require(path.resolve(path.dirname(pagePath), request))
  },
  wx: {}, console, setTimeout, clearTimeout, setInterval, clearInterval,
})

function createPage() {
  const page = Object.assign({}, definition, {
    data: {
      currentGroupIdx: 0,
      groups: [],
      todayRemainingCount: 0,
      resultTransitioning: false,
    },
    _alive: true,
    _flowRequestSeq: 0,
    _reviewSession: { answers: {}, allQuestions: [] },
    calls: [],
    setData(patch, callback) {
      Object.assign(this.data, patch)
      if (callback) callback()
    },
    _clearMasterUndo() { this.calls.push('clear-undo') },
    _syncReviewSessionDayIfNeeded() { this.calls.push('sync-day'); return true },
    _syncAnsweredFlags() { this.calls.push('sync-flags') },
    _showQuestion(index) { this.calls.push(['show', index]) },
    _startReviewTimer() { this.calls.push('start-timer') },
  })
  return page
}

test('lazily creates one next-group controller and delegates next', async () => {
  const page = createPage()
  const first = page._nextGroupController()
  const second = page._nextGroupController()

  assert.equal(first, second)
  assert.equal(page._nextGroupController(), first)
  assert.deepEqual(page.calls, [])

  assert.equal((await page.nextGroup()).status, 'complete')
  assert.deepEqual(page.calls, ['clear-undo', 'sync-day'])
  assert.equal(page.data.resultTransitioning, false)
  assert.equal(page.data.phase, 'empty')
})

test('lazily creates the retry-group controller with page ports', async () => {
  const page = createPage()
  // The accessor method exists; the cached instance is lazily created.
  assert.equal(typeof page._nextRetryGroupController, 'function')
  assert.equal(page._nextRetryGroup, undefined)

  page.data.groups = [[{ schedule_id: 1 }], [{ schedule_id: 2 }]]
  page.data.currentGroupIdx = 0
  page.data.todayRemainingCount = 1
  assert.equal((await page.nextGroup()).status, 'retry-group')
  assert.ok(page._nextRetryGroup)
  assert.deepEqual(page.calls, [
    'clear-undo',
    'sync-day',
    'sync-flags',
    ['show', 0],
    'start-timer',
  ])
  assert.equal(page.data.currentGroupIdx, 1)
  assert.equal(page.data.resultTransitioning, false)
})

test('next-group controller delegates sub-controllers to dedicated accessors', () => {
  const page = createPage()
  page._nextGroupController()
  // The sub-controllers are now wired via accessor methods, not inline IIFEs.
  const retry = page._nextRetryGroupController()
  const remote = page._nextRemoteBatchController()
  assert.ok(retry, 'retry-group controller accessor returns an instance')
  assert.ok(remote, 'remote-batch controller accessor returns an instance')
  // Cached on second call.
  assert.equal(page._nextRetryGroupController(), retry)
  assert.equal(page._nextRemoteBatchController(), remote)
})


function openGroupReport(page) {
  const previous = global.wx.navigateTo
  let events
  global.wx.navigateTo = options => { events = options.events }
  try {
    buildGroupSubmitResultPageCapabilities(page, {}).openResultUrl('/report', true, assert.fail)
    return events
  } finally {
    global.wx.navigateTo = previous
  }
}

test('back from a group report refreshes the overview without starting another batch', async () => {
  const page = createPage()
  Object.assign(page.data, { phase: 'group-result', todayRemainingCount: 14, reviewBatchSize: 5 })
  page._reviewSession.reportOpening = true
  page._setDateStr = () => {}
  page.loadTodayReviewOverview = () => page.calls.push('overview')
  page.nextGroup = () => page.calls.push('next')
  openGroupReport(page).reviewReturn(false)
  await page.onShow()
  assert.deepEqual(page.calls, ['overview'])
  assert.equal(page.data.reviewBatchSize, 5)
  assert.equal(page._reviewSession.reportOpening, false)
  assert.equal(page._reviewResultPending, false)
})

test('back after a report reaches home even with duplicate review routes or a failed pop', async t => {
  const previous = global.getCurrentPages
  t.after(() => {
    global.getCurrentPages = previous
    delete global.wx.navigateBack
    delete global.wx.reLaunch
  })
  for (const remaining of [0, 14]) {
    const page = createPage()
    page.route = 'subpackages/study/review-today/review-today'
    Object.assign(page.data, { phase: 'group-result', todayCompletedCount: 5, todayRemainingCount: remaining })
    const stack = [{ route: 'pages/home/home' }, page]
    if (!remaining) stack.splice(1, 0, { route: page.route })
    global.getCurrentPages = () => stack
    global.wx.navigateBack = ({ delta, fail }) => {
      page.calls.push(delta)
      if (!remaining) fail()
    }
    global.wx.reLaunch = ({ url }) => page.calls.push(url)
    page.selectComponent = () => null
    page._setDateStr = () => {}
    page.loadTodayReviewOverview = () => page.setData({ phase: remaining ? 'overview' : 'empty' })
    openGroupReport(page).reviewReturn(false)
    await page.onShow()
    await page.onNavBack()
    assert.deepEqual(page.calls, remaining ? [1] : [2, '/pages/home/home'])
  }
})

test('back while the next group is loading cancels the transition to the quiz', async () => {
  const page = createPage()
  Object.assign(page.data, { phase: 'group-result', todayRemainingCount: 14 })
  page.loadTodayReviewOverview = () => page.calls.push('overview')
  const transition = page.nextGroup()
  await page.onNavBack()
  assert.equal((await transition).status, 'dead')
  assert.equal(page.data.resultTransitioning, false)
  assert.deepEqual(page.calls, ['clear-undo', 'sync-day', 'overview'])
})

test('confirmed back with pending work saves the draft before refreshing the same page', async () => {
  const page = createPage()
  Object.assign(page.data, { phase: 'reviewing', todayRemainingCount: 14, groupQuestions: [{}] })
  page.selectComponent = () => ({ show: async () => true })
  page._persistReviewDraft = () => page.calls.push(['save', page.data.phase])
  page.loadTodayReviewOverview = () => page.calls.push('overview')
  await page.onNavBack()
  assert.deepEqual(page.calls, ['clear-undo', ['save', 'reviewing'], 'overview'])
  assert.equal(page.data.groupQuestions.length, 0)
  assert.equal(page._autoStartPending, false)
})

test('exiting during grading refreshes only after the server confirms the draft', async () => {
  const page = createPage()
  Object.assign(page.data, { phase: 'reviewing', todayRemainingCount: 14, submittingGroup: true })
  page.selectComponent = () => ({ show: async () => true })
  page._persistReviewDraft = () => page.calls.push('saved')
  page._clearSubmittedReviewDraft = () => page.calls.push('confirmed')
  page.loadTodayReviewOverview = () => page.calls.push('overview')
  const flow = buildGroupSubmitFlowPageCapabilities(page, {})
  let finish
  page._groupSubmitFlowController = () => ({
    submit: () => new Promise(resolve => { finish = resolve }).then(() => flow.applyResult({})),
  })
  const submitted = page.submitGroup()
  const back = page.onNavBack()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page.data.phase, 'loading')
  finish()
  await Promise.all([submitted, back])
  assert.deepEqual(page.calls, ['clear-undo', 'saved', 'confirmed', 'overview'])
  assert.equal(page._groupSubmitResult, undefined)
})

test('continuing from the shared result exposes a retry after network failure and continues without grading again', async () => {
  const page = createPage()
  page.data.phase = 'group-result'
  page.data.todayRemainingCount = 1
  openGroupReport(page).reviewReturn(true)
  page._reviewSession.reportOpening = true
  page._setDateStr = () => {}
  let requests = 0
  page._nextRemoteBatchController = () => ({ next: async () => {
    requests++
    if (requests === 1) throw new Error('offline')
    page.setData({ phase: 'reviewing', resultTransitioning: false })
    return { status: 'entered' }
  } })
  global.wx.showToast = () => {}
  page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page._reviewResultPending, false)
  assert.equal(page.data.resultContinuing, true)
  assert.equal(page.data.resultContinueError, true)
  assert.equal(page.data.resultTransitioning, false)
  assert.equal(page._groupSubmitResult, undefined)
  assert.equal((await page.nextGroup()).status, 'entered')
  assert.equal(page.data.phase, 'reviewing')
  assert.equal(page.data.resultContinueError, false)
  assert.equal(requests, 2)
})

test('day-sync failure retains an actionable continuation state', async () => {
  const page = createPage()
  page.data.phase = 'group-result'
  page._syncReviewSessionDayIfNeeded = async () => false
  assert.equal((await page.nextGroup()).status, 'sync-failed')
  assert.equal(page.data.resultContinueError, true)
  assert.equal(page.data.resultTransitioning, false)
})
