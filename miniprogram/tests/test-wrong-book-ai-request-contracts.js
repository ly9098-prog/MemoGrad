const assert = require('node:assert/strict')
const { test } = require('node:test')
const { fixture, deferred, flush } = require('./helpers/wrong-book-ai-request-fixture')
const plain = value => JSON.parse(JSON.stringify(value))

test('AI diagnosis check keeps destroyed/stats-loaded guards before empty-count cache clearing', async () => {
  const f = fixture(), old = { summary: 'old' }
  f.page.data.aiDiagnosis = old; f.page.data.stats = { total: 0 }
  f.page._destroyed = true
  assert.equal(await f.page._checkAiDiagnosis(), null); assert.equal(f.calls.length, 0)
  f.page._destroyed = false
  assert.equal(await f.page._checkAiDiagnosis(), old); assert.equal(f.calls.length, 0)
  f.page._aiStatsLoaded = true
  f.page._getUserId = () => 'user'
  await f.page._checkAiDiagnosis()
  assert.equal(f.calls[0][0], 'clearCache'); assert.equal(f.calls[0][1], 'user')
  assert.equal(f.page.data.aiDiagnosis, null)
  assert.deepEqual(Object.keys(f.calls[1][1]), [
    'aiDiagnosis', 'aiDiagnosisLoading', 'aiDiagnosisRefreshing', 'aiDiagnosisCacheTimeLabel',
    'aiDiagnosisCacheStale', 'aiDiagnosisError', 'aiInsightExpanded', 'aiInsightHasDetails',
    'aiInsightWeakPoints', 'aiInsightSuggestions',
  ])
  f.calls.length = 0
  await f.page._checkAiDiagnosis()
  assert.deepEqual(plain(f.calls), [['setData', { aiDiagnosisLoading: false }]])
})

test('AI diagnosis check uses strict zero and current non-awaited analysis result', async () => {
  const f = fixture(), result = { summary: 'result' }
  f.page._aiStatsLoaded = true; f.page.data.stats = { total: '0' }
  f.page.ensureAiDiagnosis = function (options) {
    assert.equal(this, f.page); assert.deepEqual(plain(options), { background: true, refreshOnChange: true })
    return Promise.resolve(result)
  }
  assert.equal(await f.page._checkAiDiagnosis(), null)
  f.page.data.autoAiInsightEnabled = true
  assert.equal(await f.page._checkAiDiagnosis(), result)
})

test('ensure gives strict-zero stats guard precedence over existing promise and force', async () => {
  const f = fixture(), result = { summary: 'in-flight' }
  f.page._aiStatsLoaded = true; f.page.data.stats = { total: 0 }
  f.page._aiDiagnosisPromise = Promise.resolve(result)
  f.page._requestAiDiagnosis = () => assert.fail('unexpected request')
  assert.equal(await f.page.ensureAiDiagnosis({ force: true }), null)
  f.page.data.stats.total = '0'
  assert.equal(await f.page.ensureAiDiagnosis({ force: true }), result)
})

test('ensure force passes only force while existing foreground data bypasses cache reads', async () => {
  const f = fixture(), old = { summary: 'old' }
  f.page.data.aiDiagnosis = old
  f.page._requestAiDiagnosis = function (options) {
    assert.equal(this, f.page); assert.deepEqual(plain(options), { force: true }); return Promise.resolve('forced')
  }
  assert.equal(await f.page.ensureAiDiagnosis({ force: true, refresh: true, background: true }), 'forced')
  f.aiCache.isExpired = () => assert.fail('unexpected expiry')
  assert.equal(await f.page.ensureAiDiagnosis({}), old)
})

test('ensure missing or stale data requests background without source-change refresh', async () => {
  for (const mode of ['missing', 'flag', 'expired']) {
    const f = fixture(), old = { summary: 'old' }
    f.page.data.aiDiagnosis = mode === 'missing' ? null : old
    f.page.data.aiDiagnosisCacheStale = mode === 'flag'
    f.aiCache.isExpired = function (time, diagnosis) {
      assert.equal(this, f.aiCache); assert.equal(mode, 'expired'); assert.equal(diagnosis, old); return true
    }
    f.page._buildAiDiagnosisSourceSignature = () => assert.fail('unexpected signature')
    f.page._requestAiDiagnosis = function (options) {
      assert.equal(this, f.page); assert.deepEqual(plain(options), { background: true, refresh: false, automatic: false }); return 'request'
    }
    assert.equal(await f.page.ensureAiDiagnosis({ background: true }), 'request')
  }
})

test('ensure source-signature mismatch preserves refresh-on-change/cooldown short-circuit and current cache receiver', async () => {
  for (const refreshOnChange of [false, true]) for (const canRefresh of [false, true]) {
    const f = fixture(), old = { summary: 'old' }
    f.page.data.aiDiagnosis = old; f.page._aiDiagnosisCachedAt = 12
    f.page._buildAiDiagnosisSourceSignature = () => 'current'
    f.page._getUserId = () => 'user'
    f.aiCache.restore = function (user) { assert.equal(this, f.aiCache); assert.equal(user, 'user'); return { signature: 'old' } }
    f.aiCache.canRefresh = function (time) { assert.equal(this, f.aiCache); assert.equal(time, 12); assert.equal(refreshOnChange, false); return canRefresh }
    f.page._requestAiDiagnosis = options => {
      assert.deepEqual(plain(options), { background: true, refresh: true, automatic: refreshOnChange }); return 'refresh'
    }
    assert.equal(await f.page.ensureAiDiagnosis({ background: true, refreshOnChange }), refreshOnChange || canRefresh ? 'refresh' : old)
  }
})

test('request setup captures existing-data state and assigns the current executor promise after patch', async () => {
  for (const hasData of [false, true]) {
    const f = fixture(), pending = deferred(), options = { force: true }
    f.page.data.aiDiagnosis = hasData ? { summary: 'old' } : null
    f.page._aiDiagnosisRequestId = 4
    f.page._executeAiDiagnosisRequest = function (opts, hadData, id) {
      assert.equal(this, f.page); assert.equal(opts, options); assert.equal(hadData, hasData); assert.equal(id, 5)
      assert.equal(f.page.data[hasData ? 'aiDiagnosisRefreshing' : 'aiDiagnosisLoading'], true)
      return pending.promise
    }
    const work = f.page._requestAiDiagnosis(options)
    assert.equal(f.page._aiDiagnosisPromise, pending.promise)
    pending.resolve('result'); assert.equal(await work, 'result')
  }
  const f = fixture(), error = Error('patch')
  f.page.setData = () => { throw error }
  await assert.rejects(f.page._requestAiDiagnosis(null), value => value === error)
  assert.equal(f.page._aiDiagnosisRequestId, 1); assert.equal(f.page._aiDiagnosisPromise, null)
})

test('executor resolves current application helper after await and clears promise before adopting its return', async () => {
  const f = fixture(), fetch = deferred(), application = deferred(), diagnosis = { summary: 'new' }
  f.page._aiDiagnosisRequestId = 3
  f.page._fetchAiDiagnosisData = () => fetch.promise
  const work = f.page._executeAiDiagnosisRequest({}, false, 3)
  const newer = Promise.resolve('newer')
  f.page._aiDiagnosisPromise = newer
  f.page._applyAiDiagnosisResult = function (raw, hasData) {
    assert.equal(this, f.page); assert.equal(raw, diagnosis); assert.equal(hasData, false)
    return application.promise
  }
  fetch.resolve(diagnosis); await flush()
  assert.equal(f.page._aiDiagnosisPromise, null)
  let done = false; work.then(() => { done = true }); await flush(); assert.equal(done, false)
  application.resolve('applied'); assert.equal(await work, 'applied')
})

test('executor stale/hidden results return current data without clearing a newer request', async () => {
  for (const stale of [false, true]) {
    const f = fixture(), fetch = deferred(), current = { summary: 'current' }
    f.page._fetchAiDiagnosisData = () => fetch.promise
    f.page._applyAiDiagnosisResult = () => assert.fail('unexpected apply')
    const work = f.page._executeAiDiagnosisRequest({}, false, 0)
    if (stale) f.page._aiDiagnosisRequestId++
    else f.page._alive = false
    const newer = Promise.resolve('newer')
    f.page.data.aiDiagnosis = current; f.page._aiDiagnosisPromise = newer
    fetch.resolve({ summary: 'late' })
    assert.equal(await work, current); assert.equal(f.page._aiDiagnosisPromise, stale ? newer : null)
  }
})

test('executor catches fetch/application errors using current handler and clears promise when handler throws', async () => {
  for (const throwsHandler of [false, true]) {
    const f = fixture(), error = Error('fetch'), handlerError = Error('handler'), options = {}
    f.page._fetchAiDiagnosisData = async () => { throw error }
    f.page._handleAiDiagnosisError = function (e, opts, hasData, id) {
      assert.equal(this, f.page); assert.equal(e, error); assert.equal(opts, options); assert.equal(hasData, true); assert.equal(id, 2)
      if (throwsHandler) throw handlerError
      return 'handled'
    }
    const work = f.page._executeAiDiagnosisRequest(options, true, 2)
    if (throwsHandler) await assert.rejects(work, value => value === handlerError)
    else assert.equal(await work, 'handled')
    assert.equal(f.page._aiDiagnosisPromise, null)
  }
})

test('fetch requests a background job or read-only poll and returns the immediate response', async () => {
  for (const options of [{}, { force: true }, { refresh: true }, { pollOnly: true }]) {
    const f = fixture(), request = deferred(), pending = { status: 'pending' }
    f.page._aiDiagnosisRequestId = 7
    f.api.get = function (path, params, opts) {
      assert.equal(this, f.api); assert.equal(path, '/stats/ai-diagnosis')
      assert.deepEqual(plain(params), options.pollOnly ? { poll_only: true }
        : (options.force || options.refresh ? { background: true, refresh: true } : { background: true }))
      assert.deepEqual(plain(opts), { timeout: 55000 }); return request.promise
    }
    const work = f.page._fetchAiDiagnosisData(options, 7)
    f.page._pollAiDiagnosis = () => assert.fail('initial request must not wait for AI')
    request.resolve(pending); assert.equal(await work, pending)
  }
  const f = fixture()
  f.api.get = async () => ({ status: 'pending', detail: 'still pending' })
  f.page._pollAiDiagnosis = async value => value
  assert.equal((await f.page._fetchAiDiagnosisData({}, 0)).status, 'pending')
})

test('manual generation displays immediate content then applies the AI result without another click', async () => {
  const f = fixture(), completion = deferred()
  const local = { summary: '即时洞察', generated: false, status: 'pending', learning_suggestions: ['先复盘错题'] }
  const final = { summary: '完整洞察', generated: true, status: 'ready', learning_suggestions: ['练习链表'] }
  f.api.get = async url => url === '/stats/ai-diagnosis/access' ? { allowed: true } : local
  f.page._pollAiDiagnosis = () => completion.promise
  f.page.data.stats = { total: 2 }
  const immediate = await f.page.ensureAiDiagnosis({ force: true })
  assert.equal(immediate.summary, '即时洞察')
  assert.equal(f.page.data.aiDiagnosisRefreshing, true)
  assert.equal(f.page.data.aiDiagnosisLoading, false)
  assert.equal(f.page.data.autoAiInsightEnabled, false)
  await f.page.toggleAiInsight()
  assert.equal(f.page.data.aiInsightExpanded, true)
  completion.resolve(final)
  await f.page._aiDiagnosisPollPromise
  assert.equal(f.page.data.aiDiagnosis.summary, '完整洞察')
  assert.equal(f.page.data.aiDiagnosisRefreshing, false)
  assert.equal(f.page.data.aiInsightExpanded, true)
})

test('poll failure retains the immediate content and returning to the page only reads the existing job', async () => {
  const f = fixture(), completion = deferred()
  f.api.get = async () => ({ summary: '即时洞察', generated: false, status: 'pending' })
  f.page._pollAiDiagnosis = () => completion.promise
  await f.page.ensureAiDiagnosis({ force: true })
  completion.reject(new Error('network'))
  await f.page._aiDiagnosisPollPromise
  assert.equal(f.page.data.aiDiagnosis.summary, '即时洞察')
  assert.equal(f.page.data.aiDiagnosisRefreshing, false)
  f.page._aiStatsLoaded = true; f.page.data.stats = { total: 1 }
  const params = []
  f.api.get = async (url, query) => { params.push(plain(query)); return { summary: '完整洞察', status: 'ready' } }
  await f.page._checkAiDiagnosis()
  assert.deepEqual(params, [{ poll_only: true }])
  assert.equal(f.page.data.aiDiagnosis.summary, '完整洞察')
})

test('manual default does not start analysis when stats finish loading', async () => {
  const f = fixture()
  f.page._aiStatsLoaded = true; f.page.data.stats = { total: 8 }
  f.api.get = () => assert.fail('manual mode must not invoke AI on entry')
  assert.equal(await f.page._checkAiDiagnosis(), null)
})

test('manual mode resumes user jobs but never resumes a disabled automatic job', async () => {
  for (const automatic of [false, true]) {
    const f = fixture(), cached = { summary: '生成中', status: 'pending' }
    f.page._aiStatsLoaded = true; f.page.data.stats = { total: 2 }
    f.page.data.aiDiagnosis = cached; f.page.data.autoAiInsightEnabled = false
    f.page._aiDiagnosisAutomatic = automatic; f.page._aiDiagnosisResumePending = true
    let requests = 0
    f.page._requestAiDiagnosis = options => { requests++; assert.equal(options.pollOnly, true); return 'resumed' }
    assert.equal(await f.page._checkAiDiagnosis(), automatic ? cached : 'resumed')
    assert.equal(requests, automatic ? 0 : 1)
  }
})

test('a temporary poll network failure automatically recovers without resubmitting generation', async () => {
  const f = fixture(), queries = []
  f.page._delay = async () => {}
  f.api.get = async (url, query) => {
    queries.push(plain(query))
    if (queries.length === 1) throw new Error('network')
    return { summary: '完整洞察', generated: true, status: 'ready' }
  }
  const result = await f.page._pollAiDiagnosis({ status: 'pending' }, 0)
  assert.equal(result.summary, '完整洞察')
  assert.deepEqual(queries, [{ poll_only: true }, { poll_only: true }])
})

test('returning to a hidden manual job resumes polling and rejects the previous page request', async () => {
  const f = fixture(), oldPoll = deferred(), requests = []
  f.page._aiStatsLoaded = true; f.page._ready = true; f.page.data.stats = { total: 2 }
  f.api.get = async (url, query) => {
    requests.push(plain(query))
    return requests.length === 1
      ? { summary: '即时洞察', status: 'pending', generated: false }
      : { summary: '当前完整洞察', status: 'ready', generated: true }
  }
  f.page._pollAiDiagnosis = () => oldPoll.promise
  await f.page.ensureAiDiagnosis({ force: true })
  const previous = f.page._aiDiagnosisPollPromise
  f.page.onHide()
  f.page.onShow()
  await flush()
  assert.equal(f.page.data.aiDiagnosis.summary, '当前完整洞察')
  assert.deepEqual(requests, [{ background: true, refresh: true }, { poll_only: true }])
  oldPoll.resolve({ summary: '过期响应', status: 'ready' })
  await previous
  assert.equal(f.page.data.aiDiagnosis.summary, '当前完整洞察')
})

test('poll covers the bounded job lifetime without submitting new generation requests', async () => {
  const f = fixture(), pending = { status: 'pending' }, delays = []
  f.page._delay = function (ms) { assert.equal(this, f.page); delays.push(ms); return Promise.resolve() }
  let requests = 0
  f.api.get = function (path, params, options) {
    assert.equal(this, f.api); assert.equal(path, '/stats/ai-diagnosis')
    assert.deepEqual(plain(params), { poll_only: true }); assert.deepEqual(plain(options), { timeout: 55000 })
    requests++
    return Promise.resolve(pending)
  }
  assert.equal(await f.page._pollAiDiagnosis(pending, 0), pending)
  assert.equal(requests, 36); assert.equal(delays.reduce((sum, ms) => sum + ms, 0), 90000)
})

test('poll checks sequence/alive only after delay and resolves API method live before each request', async () => {
  for (const stale of [false, true]) {
    const f = fixture(), delay = deferred(), pending = { status: 'pending' }
    f.page._delay = () => delay.promise
    f.api.get = () => assert.fail('unexpected request')
    const work = f.page._pollAiDiagnosis(pending, 0)
    if (stale) f.page._aiDiagnosisRequestId++
    else f.page._alive = false
    delay.resolve(); assert.equal(await work, null)
  }
  const f = fixture(), delay = deferred(), result = { summary: 'done' }
  f.page._delay = () => delay.promise
  const work = f.page._pollAiDiagnosis({ status: 'pending' }, 0)
  f.api.get = function () { assert.equal(this, f.api); return Promise.resolve(result) }
  delay.resolve(); assert.equal(await work, result)
})

test('delay uses the exact requested timeout and resolves only after the scheduled callback', async () => {
  const f = fixture()
  let done = false
  const work = f.page._delay(123).then(() => { done = true })
  const [id, timer] = [...f.timers][0]
  assert.equal(timer.delay, 123); await flush(); assert.equal(done, false)
  f.fire(id); await work; assert.equal(done, true)
})

test('result application uses current normalizer/content/commit and retains old or empty fallback patches', () => {
  const f = fixture(), raw = {}, normalized = {}, committed = {}
  f.page._normalizeAiDiagnosis = function (value) { assert.equal(this, f.page); assert.equal(value, raw); return normalized }
  f.page._hasAiDiagnosisContent = value => { assert.equal(value, normalized); return true }
  f.page._commitAiDiagnosisContent = value => { assert.equal(value, normalized); return committed }
  assert.equal(f.page._applyAiDiagnosisResult(raw, false), committed)
  f.page._hasAiDiagnosisContent = () => false
  const current = { summary: 'old' }; f.page.data.aiDiagnosis = current
  assert.equal(f.page._applyAiDiagnosisResult(raw, true), current)
  assert.deepEqual(plain(f.calls.at(-1)[1]), { aiDiagnosisLoading: false, aiDiagnosisRefreshing: false })
  assert.equal(f.page._applyAiDiagnosisResult(raw, false), current)
  f.page.data.aiDiagnosis = null
  assert.equal(f.page._applyAiDiagnosisResult(raw, false), null)
  assert.equal(f.page.data.aiDiagnosisError, true)
})

test('AI error handling logs before guards, preserves old data and only force+hasData toasts', () => {
  for (const alive of [false, true]) for (const hasData of [false, true]) for (const force of [false, true]) {
    const f = fixture(), old = { summary: 'old' }, error = { message: 9 }
    f.page.data.aiDiagnosis = hasData ? old : null; f.page._alive = alive
    const value = f.page._handleAiDiagnosisError(error, { force }, hasData, 0)
    assert.equal(f.calls[0][0], 'error')
    assert.equal(value, hasData ? old : null)
    assert.equal(f.calls.some(c => c[0] === 'toast'), alive && hasData && force)
    if (alive && hasData && force) assert.equal(f.calls.at(-1)[1].title, '更新失败，请稍后重试')
  }
})

test('insight toggle collapse precedes access check and available data opens without generation', async () => {
  const f = fixture()
  f.page.data.aiInsightExpanded = true; f.page.data.aiDiagnosisLoading = true
  await f.page.toggleAiInsight(); assert.equal(f.page.data.aiInsightExpanded, false)
  await f.page.toggleAiInsight(); assert.equal(f.calls.at(-1)[0], 'toast')
  assert.equal(f.page.data.aiInsightExpanded, true)
  await f.page.toggleAiInsight()
  f.page.data.aiDiagnosisLoading = false; f.page.data.aiDiagnosis = { summary: 'cached' }
  f.page.ensureAiDiagnosis = () => assert.fail('unexpected request')
  await f.page.toggleAiInsight(); assert.equal(f.page.data.aiInsightExpanded, true)
})

test('insight generation releases loading and ignores late results after leaving the page', async () => {
  for (const outcome of ['value', 'empty', 'reject']) {
    const f = fixture(), request = deferred(), error = Error('analysis')
    f.page.ensureAiDiagnosis = function (opts) { assert.equal(this, f.page); assert.deepEqual(plain(opts), { force: false }); return request.promise }
    const work = f.page.toggleAiInsight()
    await flush()
    assert.equal(f.calls[0][0], 'getApi')
    assert.equal(f.calls[2][0], 'loading')
    assert.equal(f.page.data.aiInsightExpanded, true)
    const patchCount = f.calls.filter(c => c[0] === 'setData').length
    f.context.wx.hideLoading = () => f.calls.push(['lateHide'])
    f.page._alive = false; f.page._destroyed = true
    if (outcome === 'reject') request.reject(error)
    else request.resolve(outcome === 'value' ? { summary: 'result' } : null)
    if (outcome === 'reject') await assert.rejects(work, value => value === error)
    else await work
    assert.ok(f.calls.some(c => c[0] === 'lateHide'))
    assert.equal(f.page.data.aiInsightExpanded, true)
    assert.equal(f.calls.filter(c => c[0] === 'setData').length, patchCount)
    assert.equal(f.calls.some(c => c[0] === 'toast'), false)
  }
})

test('insight settings open before initial generation and late completion preserves a user collapse', async () => {
  const f = fixture(), request = deferred()
  f.page.ensureAiDiagnosis = () => request.promise
  const work = f.page.toggleAiInsight()
  await flush()
  assert.equal(f.page.data.aiInsightExpanded, true)
  await f.page.toggleAiInsight()
  assert.equal(f.page.data.aiInsightExpanded, false)
  request.resolve({ summary: 'result' })
  await work
  assert.equal(f.page.data.aiInsightExpanded, false)
})

test('refresh guards preserve busy-text priority, strict zero and non-awaited force dispatch', () => {
  const f = fixture()
  f.page._aiDiagnosisPromise = Promise.resolve()
  f.page.data.aiDiagnosisRefreshing = true
  f.page.refreshAiDiagnosis(); assert.equal(f.calls.at(-1)[1].title, '正在更新中...')
  f.page._aiDiagnosisPromise = null; f.page.data.aiDiagnosisRefreshing = false
  f.page._aiStatsLoaded = true; f.page.data.stats.total = 0
  f.page.refreshAiDiagnosis(); assert.equal(f.calls.at(-1)[1].title, '暂无错题数据')
  f.page.data.stats.total = '0'
  f.page.ensureAiDiagnosis = function (opts) { assert.equal(this, f.page); assert.deepEqual(plain(opts), { force: true }); f.calls.push(['ensure']); return new Promise(() => {}) }
  assert.equal(f.page.refreshAiDiagnosis(), undefined); assert.deepEqual(f.calls.at(-1), ['ensure'])
})

test('feedback keeps cancellation/fallback type, API receiver and success toast failures inside catch', async () => {
  for (const index of [-1, 1, 9]) {
    const f = fixture(), options = deferred()
    f.page._showAppOptions = input => { assert.equal(input.title, '反馈这次分析'); assert.equal(input.items.length, 4); return options.promise }
    const work = f.page.onAiFeedback()
    f.api.post = function (path, payload) {
      assert.equal(this, f.api); assert.equal(path, '/ai/feedback')
      assert.deepEqual(plain(payload), { source: 'wrong_book', feedback_type: index === 1 ? '遗漏薄弱点' : '其他问题' })
      f.calls.push(['post']); return Promise.resolve()
    }
    options.resolve(index); await work
    assert.equal(f.calls.some(c => c[0] === 'post'), index >= 0)
  }
  const f = fixture()
  f.page._showAppOptions = async () => 0
  f.context.wx.showToast = options => {
    if (options.icon === 'success') throw Error('toast')
    f.calls.push(['failureToast', options])
  }
  await f.page.onAiFeedback()
  assert.equal(f.calls.at(-1)[1].title, '反馈提交失败，请稍后重试')
})

test('helpful feedback persists through the existing endpoint without opening the problem picker', async () => {
  const f = fixture()
  f.page._showAppOptions = () => assert.fail('positive feedback should not ask for a problem')
  f.api.post = async function (url, payload) {
    assert.equal(this, f.api)
    assert.equal(url, '/ai/feedback')
    assert.deepEqual(plain(payload), { source: 'wrong_book', feedback_type: '分析有帮助' })
    f.calls.push(['positiveFeedback'])
  }
  const event = { currentTarget: { dataset: { rating: 'helpful' } } }
  await f.page.onAiFeedback(event)
  assert.equal(f.calls.some(call => call[0] === 'positiveFeedback'), true)
  assert.equal(f.calls.at(-1)[1].icon, 'success')
  f.api.post = async () => { throw Error('offline') }
  await f.page.onAiFeedback(event)
  assert.equal(f.calls.at(-1)[1].title, '反馈提交失败，请稍后重试')
})

test('A1 disclosure changes only local presentation and validates topic indices', () => {
  const f = fixture()
  f.page.data.aiInsightWeakPoints = [{ topicId: 'kp:1' }, { topicId: 'kp:2' }]
  const event = index => ({ currentTarget: { dataset: { index } } })
  assert.equal(f.page.data.aiInsightShowMethods, true)
  assert.equal(f.page.data.aiInsightOpenIndex, 0)
  f.page.toggleAiInsightMethods()
  assert.equal(f.page.data.aiInsightShowMethods, false)
  f.page.toggleAiInsightMethods()
  assert.equal(f.page.data.aiInsightShowMethods, true)
  f.page.toggleAiInsightPoint(event('0'))
  assert.equal(f.page.data.aiInsightOpenIndex, -1)
  f.page.toggleAiInsightPoint(event('1'))
  assert.equal(f.page.data.aiInsightOpenIndex, 1)
  const patches = f.calls.length
  for (const index of [-1, 2, 'bad', 0.5]) f.page.toggleAiInsightPoint(event(index))
  f.page.toggleAiInsightPoint()
  assert.equal(f.calls.length, patches)
  assert.equal(f.page.data.autoAiInsightEnabled, false)
  assert.equal(f.page.data.aiInsightExpanded, false)
})

test('double tapping during the access check cancels expansion and stale approvals cannot reopen it', async () => {
  const f = fixture(), first = deferred(), latest = deferred()
  f.page.data.aiDiagnosis = { summary: 'cached' }
  const checks = [first, latest]
  f.api.get = () => checks.shift().promise
  const opening = f.page.toggleAiInsight()
  assert.equal(f.page._aiInsightOpening, true)
  await f.page.toggleAiInsight()
  assert.equal(f.page._aiInsightOpening, false)
  assert.equal(f.page.data.aiInsightExpanded, false)
  const reopening = f.page.toggleAiInsight()
  first.resolve({ allowed: true }); await opening
  assert.equal(f.page.data.aiInsightExpanded, false)
  assert.equal(f.page._aiInsightOpening, true)
  latest.resolve({ allowed: true }); await reopening
  assert.equal(f.page.data.aiInsightExpanded, true)
  assert.equal(f.page._aiInsightOpening, false)
})

test('leaving the page invalidates pending expansion even after returning before the approval', async () => {
  const f = fixture(), check = deferred()
  f.page.data.aiDiagnosis = { summary: 'cached' }
  f.api.get = () => check.promise
  const opening = f.page.toggleAiInsight()
  f.page.onHide()
  f.page._alive = true
  check.resolve({ allowed: true }); await opening
  assert.equal(f.page.data.aiInsightExpanded, false)
  assert.equal(f.page._aiInsightOpening, false)
})

test('cancelled access failures cannot clear a newer insight or show a stale error toast', async () => {
  for (const rejected of [false, true]) {
    const f = fixture(), first = deferred(), latest = deferred()
    const diagnosis = { summary: 'keep the current insight' }
    f.page.data.aiDiagnosis = diagnosis
    const checks = [first, latest]
    f.api.get = () => checks.shift().promise
    const opening = f.page.toggleAiInsight()
    await f.page.toggleAiInsight()
    const reopening = f.page.toggleAiInsight()
    if (rejected) first.reject(Error('offline'))
    else first.resolve({ allowed: false })
    await opening
    assert.equal(f.page.data.aiDiagnosis, diagnosis)
    assert.equal(f.calls.some(call => call[0] === 'toast'), false)
    latest.resolve({ allowed: true }); await reopening
    assert.equal(f.page.data.aiInsightExpanded, true)
  }
})


test('re-enabling auto resumes a fresh pending job instead of treating its summary as completed cache', async () => {
  const f = fixture(), pending = { summary: '即时洞察', status: 'pending', generated: false }
  f.page._aiStatsLoaded = true; f.page.data.stats = { total: 2 }
  f.page.data.aiDiagnosis = pending; f.page._aiDiagnosisAutomatic = true
  let queries = []
  f.api.get = async (_, query) => { queries.push(plain(query)); return { summary: '完整洞察', status: 'ready', generated: true } }
  await f.page.ensureAiDiagnosis({ background: true, refreshOnChange: true })
  assert.deepEqual(queries, [{ poll_only: true }])
  assert.equal(f.page._aiDiagnosisAutomatic, true)
  assert.equal(f.page.data.aiDiagnosis.summary, '完整洞察')
})
