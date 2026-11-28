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
  const calls = [], logins = [], timers = new Map()
  const api = { now: () => Date.now(), getErrorMessage: () => '请重试',
    post: async (url, data, requestOptions) => {
      calls.push({ url, data, requestOptions })
      if (options.post) return options.post(url, data, requestOptions)
      return url.endsWith('/lookup') ? structuredClone(preview) : { state: data.agree ? 'mini_confirmed' : 'cancelled' }
    } }
  const mocks = { '../../../utils/api': api, '../../../utils/auth': { isLoggedIn: () => loggedIn, logout: async () => { loggedIn = false } },
    '../../../utils/login-gate': { openLogin: opts => logins.push(opts) } }
  let wxLogins = 0
  vm.runInNewContext(source, { require: name => mocks[name], Page: value => { definition = value },
    wx: { login: async () => { wxLogins++; return options.login ? options.login() : { code: 'one-use' } } },
    setInterval: fn => { const key = timers.size + 1; timers.set(key, fn); return key }, clearInterval: key => timers.delete(key),
    Date, console,
  })
  const page = { ...definition, data: structuredClone(definition.data), setData(patch) { Object.assign(this.data, patch) } }
  page.onLoad(query)
  return { page, calls, logins, timers, setLoggedIn: value => { loggedIn = value }, get wxLogins() { return wxLogins } }
}

test('opening an opaque request and logging in never sends consent', async () => {
  const f = fixture({}, { scene: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].url, '/auth/admin-binding/lookup')
  assert.equal(f.wxLogins, 0)
  await f.page.agree()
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

test('consent requires checkbox and sends exactly one fresh wx proof without automatic replay', async () => {
  const f = fixture({}, { request: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  f.page.onAcknowledge({ detail: { value: ['self'] } })
  await Promise.all([f.page.agree(), f.page.agree()])
  assert.equal(f.wxLogins, 1)
  const decisions = f.calls.filter(call => call.url.endsWith('/decision'))
  assert.equal(decisions.length, 1)
  assert.equal(decisions[0].data.agree, true)
  assert.equal(decisions[0].data.code, 'one-use')
  assert.equal(decisions[0].requestOptions.retryUnauthorized, false)
  assert.equal(f.page.data.request.state, 'mini_confirmed')
  assert.match(f.page.data.result, /Web/)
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

test('a mismatched WeChat identity offers explicit re-login and preserves the locator', async () => {
  const f = fixture({ post: async () => { throw { statusCode: 403 } } }, { request: id })
  f.page.onShow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.page.data.needsLogin, true)
  await f.page.relogin()
  assert.equal(f.page.data.loggedIn, false)
  assert.match(f.logins[0].redirect, new RegExp('request=' + id + '$'))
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
    f.page.onAcknowledge({ detail: { value: ['self'] } })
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
  f.page.onAcknowledge({ detail: { value: ['self'] } })
  const deciding = f.page.agree()
  f.page.onHide(); f.page.onShow()
  finish({ code: 'discarded-one-use' })
  await deciding
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.calls.length, 2)
  assert.ok(f.calls.every(call => call.url.endsWith('/lookup')))
  assert.equal(f.page.data.acknowledged, false)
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
