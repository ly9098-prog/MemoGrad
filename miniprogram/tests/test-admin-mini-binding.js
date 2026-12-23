const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const source = fs.readFileSync(path.join(__dirname, '../subpackages/account/admin-binding/index.js'), 'utf8')
const id = 'a'.repeat(32)
const preview = { request_id: id, state: 'pending', expires_at: new Date(Date.now() + 300000).toISOString(),
  account: { id: 7, nickname: '学习账号' }, admin: { name: '编辑', username: 'editor', role: '编辑' } }

function fixture(options = {}, query = {}) {
  let definition, loggedIn = options.loggedIn !== false
  const calls = [], logins = [], timers = new Map(), polls = new Map()
  let nextTimer = 0, renewals = 0, homes = 0
  const api = { now: () => Date.now(), getErrorMessage: () => '请重试',
    post: async (url, data, requestOptions) => {
      calls.push({ url, data, requestOptions })
      if (options.post) return options.post(url, data, requestOptions)
      if (url.endsWith('/lookup')) return structuredClone(preview)
      if (url.endsWith('/status')) return { ...structuredClone(preview), state: 'mini_confirmed' }
      return { request_id: id, expires_at: preview.expires_at, state: data.agree ? 'mini_confirmed' : 'cancelled', status_token: data.agree ? 'b'.repeat(64) : null }
    } }
  const mocks = { '../../../utils/api': api, '../../../utils/auth': { isLoggedIn: () => loggedIn, logout: async () => { loggedIn = false },
    wechatLogin: async opts => { renewals++; return options.renew ? options.renew(opts) : { id: 7, role: 'editor' } } },
    '../../../utils/login-gate': { openLogin: opts => logins.push(opts), goHome: () => homes++ } }
  let wxLogins = 0
  vm.runInNewContext(source, { require: name => mocks[name], Page: value => { definition = value },
    wx: { login: async () => { wxLogins++; return options.login ? options.login() : { code: 'one-use' } } },
    setInterval: fn => { const key = ++nextTimer; timers.set(key, fn); return key }, clearInterval: key => timers.delete(key),
    setTimeout: (fn, delay) => { const key = ++nextTimer; polls.set(key, { fn, delay }); return key }, clearTimeout: key => polls.delete(key),
    Date, console,
  })
  const page = { ...definition, data: structuredClone(definition.data), setData(patch) { Object.assign(this.data, patch) } }
  page.onLoad(query)
  return { page, calls, logins, timers, polls, setLoggedIn: value => { loggedIn = value },
    get renewals() { return renewals }, get homes() { return homes }, get wxLogins() { return wxLogins } }
}

test('opening an opaque request and logging in never sends consent', async () => {
  const f = fixture({}, { scene: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].url, '/auth/admin-binding/lookup')
  assert.equal(f.wxLogins, 0)
  assert.equal(f.calls.length, 1)
  f.page.onUnload()
  assert.equal(f.timers.size, 0)
})

test('short code survives explicit login and restored cold launch', async () => {
  const f = fixture({ loggedIn: false })
  f.page.onShow()
  f.page.onCodeInput({ detail: { value: 'abcde-23456' } })
  await f.page.lookup()
  assert.match(f.logins[0].redirect, /request=ABCDE23456$/)
  assert.equal(f.calls.length, 0)
  const restored = fixture({}, { request: 'ABCDE23456' })
  restored.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(restored.calls[0].data.locator, 'ABCDE23456')
  assert.equal(restored.wxLogins, 0)
  f.page.onUnload(); restored.page.onUnload()
})

test('one explicit confirmation sends exactly one fresh wx proof without automatic replay', async () => {
  const f = fixture({}, { request: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  await Promise.all([f.page.agree(), f.page.agree()])
  assert.equal(f.wxLogins, 1)
  const decisions = f.calls.filter(call => call.url.endsWith('/decision'))
  assert.equal(decisions.length, 1)
  assert.equal(decisions[0].data.agree, true)
  assert.equal(decisions[0].data.code, 'one-use')
  assert.equal(decisions[0].requestOptions.retryUnauthorized, false)
  assert.equal(f.page.data.request.state, 'mini_confirmed')
  assert.equal(f.polls.size, 1)
  await f.page.reject()
  assert.equal(f.page.data.request.state, 'cancelled')
  f.page.onUnload()
})

test('hidden page ignores late responses and cannot complete consent', async () => {
  let finish
  const f = fixture({ post: () => new Promise(resolve => { finish = resolve }) }, { request: id })
  f.page.onShow()
  f.page.onHide()
  finish(preview)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.page.data.request, null)
  assert.equal(f.wxLogins, 0)
})

test('request failures are recoverable without echoing raw backend detail', async () => {
  const f = fixture({ post: async () => { throw { statusCode: 409, message: 'internal SQL details' } } })
  f.page.onShow()
  f.page.onCodeInput({ detail: { value: 'ABCDE23456' } })
  await f.page.lookup()
  assert.match(f.page.data.error, /重新生成/)
  assert.doesNotMatch(f.page.data.error, /SQL/)
  f.page.onCodeInput({ detail: { value: 'BCDEF23456' } })
  await f.page.lookup()
  assert.equal(f.calls[1].data.locator, 'BCDEF23456')
  f.page.onUnload()
})

for (const statusCode of [401, 409, 503]) {
  test(`HTTP ${statusCode} never replays confirmation and only learner 401 clears auth`, async () => {
    const requestSource = fs.readFileSync(path.join(__dirname, '../utils/api-request.js'), 'utf8')
    const { ApiError, safeHttpMessage, extractErrorCode } = require('../utils/api-error')
    let sends = 0, refreshes = 0, clears = 0
    const modules = {
      './api-error': { ApiError, safeHttpMessage, extractErrorCode, getResponseHeader: () => '', safeErrorMeta: () => ({}), summarizeResponseData: () => ({}) },
      './api-correlation': { generateCorrelationId: () => 'req_fixture', normalizeCorrelationId: () => 'tr_fixture', extractTraceId: () => '', stripTraceId: value => value },
      './api-transport': { rawRequest: async () => { sends++; return { statusCode, data: {}, header: {} } } },
      './api-clock': { updateServerClock() {} },
      './api-auth': { ensureValidToken: async () => true, buildHeader: () => ({}), skipProactiveRefresh: () => false,
        forceRefreshToken: async () => { refreshes++; return 'new-token' }, clearAuthAndRedirect: () => { clears++ } },
      './debug': { debugLog() {}, saveDebugSnapshot() {} },
      './api-read-cache': { invalidate() {} },
    }
    const target = { exports: {} }
    vm.runInNewContext(requestSource, { require: name => modules[name], module: target, Date,
      wx: { showToast() {} } })
    await assert.rejects(() => target.exports.request('POST', '/auth/admin-binding/decision',
      { code: 'one-use' }, { retryUnauthorized: false }), { statusCode })
    assert.equal(sends, 1)
    assert.equal(refreshes, 0)
    assert.equal(clears, statusCode === 401 ? 1 : 0)
  })
}

test('explicit re-login replaces the stack and returns home rather than the binding page', async () => {
  const f = fixture({ post: async () => { throw { statusCode: 403 } } }, { request: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.page.data.needsLogin, true)
  await f.page.relogin()
  assert.equal(f.logins[0].redirect, '/pages/home/home')
  assert.equal(f.logins[0].replace, true)
  assert.equal(f.wxLogins, 0)
  f.page.onUnload()
})

test('quick hide/show during lookup reads fresh state once and resumes countdown', async () => {
  let finish
  let reads = 0
  const f = fixture({ post: () => ++reads === 1
    ? new Promise(resolve => { finish = resolve })
    : Promise.resolve({ ...structuredClone(preview), state: 'mini_confirmed' }) }, { request: id })
  f.page.onShow()
  f.page.onHide(); f.page.onShow()
  f.page.onHide(); f.page.onShow()
  assert.equal(f.calls.length, 1)
  finish(preview)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.calls.length, 2)
  assert.equal(f.page.data.request.state, 'mini_confirmed')
  assert.equal(f.page.data.busy, false)
  assert.equal(f.timers.size, 1)
  assert.equal(f.wxLogins, 0)
  f.page.onUnload()
  assert.equal(f.timers.size, 0)
})

for (const agree of [true, false]) {
  test(`quick hide/show during ${agree ? 'consent' : 'rejection'} recovers state without replay`, async () => {
    let finish, state = 'pending'
    const f = fixture({ post: (url) => url.endsWith('/lookup')
      ? Promise.resolve({ ...structuredClone(preview), state })
      : new Promise(resolve => { finish = resolve }) }, { request: id })
    f.page.onShow()
    await new Promise(resolve => setImmediate(resolve))
    const deciding = f.page.decide(agree)
    await new Promise(resolve => setImmediate(resolve))
    f.page.onHide(); f.page.onShow()
    state = agree ? 'mini_confirmed' : 'cancelled'
    finish({ state })
    await deciding
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(f.page.data.request.state, state)
    assert.equal(f.page.data.busy, false)
    assert.equal(f.calls.filter(call => call.url.endsWith('/lookup')).length, 2)
    assert.equal(f.calls.filter(call => call.url.endsWith('/decision')).length, 1)
    assert.equal(f.wxLogins, 1)
    assert.equal(f.timers.size, agree ? 1 : 0)
    f.page.onUnload()
  })
}

test('hide/show while wx.login is pending reloads without sending stale consent', async () => {
  let finish
  const f = fixture({ login: () => new Promise(resolve => { finish = resolve }) }, { request: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  const deciding = f.page.agree()
  f.page.onHide(); f.page.onShow()
  finish({ code: 'discarded-one-use' })
  await deciding
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.calls.length, 2)
  assert.ok(f.calls.every(call => call.url.endsWith('/lookup')))
  assert.equal(f.page.data.busy, false)
  assert.equal(f.timers.size, 1)
  f.page.onUnload()
})

test('unload cancels a queued foreground recovery', async () => {
  let finish
  const f = fixture({ post: () => new Promise(resolve => { finish = resolve }) }, { request: id })
  f.page.onShow()
  f.page.onHide(); f.page.onShow()
  f.page.onUnload()
  finish(preview)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.calls.length, 1)
  assert.equal(f.page.data.request, null)
  assert.equal(f.timers.size, 0)
})

test('a failed foreground recovery stops and permits an explicit retry', async () => {
  let fail, reads = 0
  const f = fixture({ post: () => {
    reads++
    if (reads === 1) return new Promise((resolve, reject) => { fail = reject })
    if (reads === 2) return Promise.reject({ statusCode: 503 })
    return Promise.resolve(structuredClone(preview))
  } }, { request: id })
  f.page.onShow()
  f.page.onHide(); f.page.onShow()
  fail({ statusCode: 503 })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(reads, 2)
  assert.equal(f.page.data.busy, false)
  assert.match(f.page.data.error, /服务暂不可用/)
  assert.equal(f.timers.size, 0)
  await f.page.lookup()
  assert.equal(reads, 3)
  assert.equal(f.page.data.error, '')
  assert.equal(f.timers.size, 1)
  f.page.onUnload()
})

test('Web completion is polled without bearer auth and updates the original account session', async () => {
  let state = 'mini_confirmed', renewalOptions
  const f = fixture({ post: async (url) => {
    if (url.endsWith('/lookup')) return structuredClone(preview)
    if (url.endsWith('/decision')) return { ...structuredClone(preview), state, status_token: 'c'.repeat(64) }
    return { request_id: id, state, expires_at: preview.expires_at }
  }, renew: async opts => { renewalOptions = opts; return { id: 7, role: 'editor' } } }, { request: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.calls[0].requestOptions, undefined)
  await f.page.agree()
  assert.equal(f.polls.size, 1)
  state = 'bound'
  const poll = [...f.polls.values()][0]
  poll.fn()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.page.data.request.state, 'bound')
  assert.equal(f.page.data.sessionUpdated, true)
  const request = f.calls.find(call => call.url.endsWith('/status'))
  assert.equal(request.requestOptions.auth, 'none')
  assert.equal(request.data.status_token, 'c'.repeat(64))
  assert.equal(f.renewals, 1)
  assert.equal(renewalOptions.expectedUserId, 7)
  assert.equal(renewalOptions.shouldCommit(), true)
  assert.equal(f.polls.size, 0)
  assert.equal(f.timers.size, 0)
  f.page.goHome()
  assert.equal(f.homes, 1)
  f.page.onUnload()
  assert.equal(renewalOptions.shouldCommit(), false)
})

test('background status polling pauses, foreground reads immediately, transient errors back off', async () => {
  let fail = true
  const f = fixture({ post: async url => {
    if (url.endsWith('/status')) {
      if (fail) throw { statusCode: 503 }
      return { request_id: id, state: 'cancelled', expires_at: preview.expires_at }
    }
    return { ...structuredClone(preview), state: 'mini_confirmed', status_token: 'd'.repeat(64) }
  } }, { request: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.polls.size, 1)
  f.page.onHide()
  assert.equal(f.polls.size, 0)
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.page.data.syncError, true)
  assert.equal([...f.polls.values()][0].delay, 4000)
  fail = false
  ;[...f.polls.values()][0].fn()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.page.data.request.state, 'cancelled')
  assert.equal(f.polls.size, 0)
  f.page.onUnload()
})

test('failed post-binding session update offers home login without restoring a completed request', async () => {
  const f = fixture({ post: async () => ({ ...structuredClone(preview), state: 'bound' }),
    renew: async () => { throw new Error('offline') } }, { request: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.page.data.needsLogin, true)
  await f.page.relogin()
  assert.equal(f.logins[0].redirect, '/pages/home/home')
  assert.equal(f.logins[0].replace, true)
  assert.equal(f.polls.size, 0)
  f.page.onUnload()
})

test('safe lookup retries once with the refreshed token after an access-token 401', async () => {
  const requestSource = fs.readFileSync(path.join(__dirname, '../utils/api-request.js'), 'utf8')
  const { ApiError, safeHttpMessage, extractErrorCode } = require('../utils/api-error')
  const sent = []
  let refreshes = 0, clears = 0
  const modules = {
    './api-error': { ApiError, safeHttpMessage, extractErrorCode, getResponseHeader: () => '', safeErrorMeta: () => ({}), summarizeResponseData: () => ({}) },
    './api-correlation': { generateCorrelationId: () => 'req_fixture', normalizeCorrelationId: () => 'tr_fixture', extractTraceId: () => '', stripTraceId: value => value },
    './api-transport': { rawRequest: async (method, url, data, header) => {
      sent.push({ method, url, data, header: { ...header } })
      return { statusCode: sent.length === 1 ? 401 : 200, data: preview, header: {} }
    } },
    './api-clock': { updateServerClock() {} },
    './api-auth': { ensureValidToken: async () => true, buildHeader: () => ({ Authorization: 'Bearer old' }), skipProactiveRefresh: () => false,
      forceRefreshToken: async () => { refreshes++; return 'fresh' }, clearAuthAndRedirect: () => { clears++ } },
    './debug': { debugLog() {}, saveDebugSnapshot() {} },
      './api-read-cache': { invalidate() {} },
  }
  const target = { exports: {} }
  vm.runInNewContext(requestSource, { require: name => modules[name], module: target, Date, wx: { showToast() {} } })
  const result = await target.exports.request('POST', '/auth/admin-binding/lookup', { locator: id })
  assert.equal(result.request_id, id)
  assert.equal(refreshes, 1)
  assert.equal(clears, 0)
  assert.equal(sent.length, 2)
  assert.equal(sent[0].header.Authorization, 'Bearer old')
  assert.equal(sent[1].header.Authorization, 'Bearer fresh')
})

test('a decision response arriving while hidden keeps only its read receipt for foreground recovery', async () => {
  let finish
  const f = fixture({ post: async url => {
    if (url.endsWith('/lookup')) return structuredClone(preview)
    if (url.endsWith('/decision')) return new Promise(resolve => { finish = resolve })
    return { request_id: id, state: 'bound', expires_at: preview.expires_at }
  } }, { request: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  const decision = f.page.agree()
  await new Promise(resolve => setImmediate(resolve))
  f.page.onHide()
  finish({ request_id: id, state: 'mini_confirmed', status_token: 'a'.repeat(64) })
  await decision
  f.setLoggedIn(false)
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.page.data.request.state, 'bound')
  assert.equal(f.page.data.sessionUpdated, true)
  assert.equal(f.calls.filter(call => call.url.endsWith('/lookup')).length, 1)
  assert.equal(f.calls.filter(call => call.url.endsWith('/decision')).length, 1)
  f.page.onUnload()
})

test('session renewal interrupted by hide/show resumes once without repeating consent', async () => {
  let finish, attempts = 0
  const f = fixture({ post: async () => ({ ...structuredClone(preview), state: 'bound' }),
    renew: async opts => {
      attempts++
      if (attempts === 1) return new Promise(resolve => { finish = () => resolve(opts.shouldCommit() ? { id: 7 } : null) })
      return { id: 7 }
    } }, { request: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  f.page.onHide(); f.page.onShow()
  finish()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(attempts, 2)
  assert.equal(f.page.data.sessionUpdated, true)
  assert.equal(f.calls.filter(call => call.url.endsWith('/decision')).length, 0)
  f.page.onUnload()
})

test('automatic role renewal cannot overwrite the session with a different WeChat account', async () => {
  const authSource = fs.readFileSync(path.join(__dirname, '../utils/auth.js'), 'utf8')
  let writes = 0
  const mocks = {
    './api': { post: async () => ({ user: { id: 8, nickname: '另一账号' }, access_token: 'different' }) },
    './storage': { KEYS: {}, setStrict: () => writes++, get: () => null },
    '../config': {}, './privacy': {},
  }
  const target = { exports: {} }
  vm.runInNewContext(authSource, { require: name => mocks[name], module: target, wx: { login: async () => ({ code: 'fresh' }) } })
  await assert.rejects(() => target.exports.wechatLogin({ expectedUserId: 7 }), /学习账号不一致/)
  assert.equal(writes, 0)
})

test('six-cell code confirms in one explicit action and updates the original session', async () => {
  const f = fixture({ post: async (url, data) => url.endsWith('/lookup') ? structuredClone(preview)
    : { ...structuredClone(preview), state: 'bound', status_token: 'b'.repeat(64) } })
  f.page.onShow()
  f.page.onCodeInput({ detail: { value: 'ab23cd' } })
  assert.equal(f.page.data.codeReady, true)
  assert.equal(f.page.data.codeSlots.join(''), 'AB23CD')
  await Promise.all([f.page.bind(), f.page.bind()])
  assert.equal(f.calls.filter(c => c.url.endsWith('/lookup')).length, 1)
  assert.equal(f.calls.filter(c => c.url.endsWith('/decision')).length, 1)
  assert.equal(f.page.data.request.state, 'bound')
  assert.equal(f.page.data.sessionUpdated, true)
  assert.equal(f.renewals, 1)
  assert.equal(f.polls.size, 0)
  f.page.onUnload()
})

test('opening a new short-code redirect only previews, without auto consent', async () => {
  const f = fixture({}, { request: 'AB23CD' })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.calls[0].data.locator, 'AB23CD')
  assert.equal(f.wxLogins, 0)
  f.page.onUnload()
})

test('direct confirmation completed in background resumes bound state and role update', async () => {
  let complete
  const f = fixture({ post: async (url) => url.endsWith('/lookup') ? structuredClone(preview)
    : new Promise(resolve => { complete = resolve }) })
  f.page.onShow()
  f.page.onCodeInput({ detail: { value: 'AB23CD' } })
  const operation = f.page.bind()
  while (!complete) await new Promise(resolve => setImmediate(resolve))
  f.page.onHide()
  complete({ ...structuredClone(preview), state: 'bound', status_token: 'b'.repeat(64) })
  await operation
  assert.equal(f.renewals, 0)
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.page.data.request.state, 'bound')
  assert.equal(f.renewals, 1)
  f.page.onUnload()
})

test('ordinary user preview requires explicit account unification consent before fresh WeChat proof', async () => {
  const f = fixture({ post: async (url, data) => {
    if (url.endsWith('/lookup')) return { ...structuredClone(preview), admin: null, kind: 'user', web_user: { name: 'Web用户' }, consent: '统一账号说明' }
    return { ...structuredClone(preview), admin: null, kind: 'user', state: 'bound', status_token: 'c'.repeat(64) }
  } })
  f.page.onShow()
  f.page.onCodeInput({ detail: { value: '234ABC' } })
  await f.page.bind()
  assert.equal(f.calls.length, 1)
  assert.equal(f.wxLogins, 0)
  assert.equal(f.page.data.request.kind, 'user')
  await f.page.agree()
  assert.equal(f.wxLogins, 0)
  assert.match(f.page.data.error, /选择双端共用的昵称/)
  f.page.chooseNickname({ detail: { value: 'web' } })
  await f.page.agree()
  assert.equal(f.wxLogins, 1)
  assert.equal(f.calls.filter(call => call.url.endsWith('/decision')).length, 1)
  assert.equal(f.page.data.request.web_user.name, 'Web用户')
  assert.equal(f.page.data.sessionUpdated, true)
  const decision = f.calls.find(call => call.url.endsWith('/decision'))
  assert.equal(decision.data.nickname_source, 'web')
  assert.equal(decision.data.consent_version, '2026-11-29.2')
  f.page.onUnload()
})

for (const code of ['ACCOUNT_REMERGE_FORBIDDEN', 'ACCOUNT_IDENTITY_CONFLICT', 'ACCOUNT_SETTINGS_CONFLICT', 'ACCOUNT_LEARNING_STATE_CONFLICT']) {
  test(`binding safely explains ${code} without arbitrary server text`, async () => {
    const f = fixture({ post: async () => { throw { code, statusCode: 409, message: 'private SQL' } } })
    f.page.onShow(); f.page.onCodeInput({ detail: { value: '234ABC' } })
    await f.page.lookup()
    assert.doesNotMatch(f.page.data.error, /SQL|重新生成/)
    assert.ok(f.page.data.error.length > 10)
    f.page.onUnload()
  })
}
