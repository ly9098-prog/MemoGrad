const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const source = fs.readFileSync(path.join(__dirname, '../pages/login/login.js'), 'utf8')
const loginMarkup = fs.readFileSync(path.join(__dirname, '../pages/login/login.wxml'), 'utf8')
const homeMarkup = fs.readFileSync(path.join(__dirname, '../pages/home/home.wxml'), 'utf8')
const homeSource = fs.readFileSync(path.join(__dirname, '../pages/home/home.js'), 'utf8')

function fixture(resumeOverride, options = {}) {
  let definition, completeCount = 0, resolveCount = 0, finish
  let pendingTarget, targetReady = false
  const timers = new Map(), navigations = [], wechatLogins = []
  const values = { token: 't', user: { id: 1 }, ...options.values }
  const resume = resumeOverride || {
    resolve: () => {
      resolveCount++
      if (targetReady) return Promise.resolve(pendingTarget)
      return new Promise(resolve => { finish = resolve })
    },
    complete: () => { completeCount++ },
  }
  const mocks = {
    '../../utils/auth': { isLoggedIn: () => Boolean(values.token),
      async wechatLogin({ shouldCommit }) {
        wechatLogins.push({ shouldCommit: shouldCommit() })
        if (!shouldCommit()) return
        values.token = 'wechat-session'
        values.user = { id: 1 }
      },
      checkAndRefreshToken: options.refresh || (async () => true) },
    '../../utils/api': { normalizeExpiresAt: value => value, now: () => Date.now(),
      resetRedirecting() {},
    },
    '../../utils/storage': { KEYS: { TOKEN: 'token', TOKEN_EXPIRES_AT: 'expires', USER: 'user' },
      get: key => values[key] },
    '../../utils/privacy': {
      hasAcceptedCurrentPrivacy: () => options.agreed !== false,
      savePrivacyAcceptance() {},
    },
    '../../utils/navigation': { getNavigationMetrics: () => ({}) },
    '../../utils/launch-resume': { createLoginResume: () => resume },
    '../../utils/launch-session-store': {
      userId: () => String((values.user || {}).id || ''),
    },
  }
  vm.runInNewContext(source, {
    Page: value => { definition = value },
    require: name => { assert.ok(Object.hasOwn(mocks, name), name); return mocks[name] },
    wx: { showToast() {}, reLaunch: navigation => {
      navigations.push(navigation.url)
      if (options.navigationFails) navigation.fail()
      else if (navigation.success) navigation.success()
    } },
    setTimeout: callback => { const id = timers.size + 1; timers.set(id, callback); return id },
    clearTimeout: id => timers.delete(id),
    console, Date,
  })
  const page = { ...definition, data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch) } }
  page.onLoad(options.query)
  return {
    page, values, navigations, wechatLogins,
    runTimer: () => { const [id, callback] = [...timers][0]; timers.delete(id); return callback() },
    finish: target => {
      pendingTarget = target
      targetReady = true
      if (finish) finish(target)
    },
    get resolveCount() { return resolveCount },
    get completeCount() { return completeCount },
  }
}

test('login redirects directly to resolved target only after auth and consent succeed', async () => {
  const harness = fixture()
  assert.equal(harness.page.data.entryPending, true)
  const running = harness.runTimer()
  assert.deepEqual(harness.navigations, [])
  harness.finish('/subpackages/study/practice/practice?resume=1')
  await running
  assert.deepEqual(harness.navigations, ['/subpackages/study/practice/practice?resume=1'])
  assert.equal(harness.completeCount, 1)
})

test('legacy general-account binding and email login entry points remain removed', () => {
  const appConfig = require('../app.json')
  const pages = appConfig.pages.concat((appConfig.subPackages || []).flatMap(
    group => group.pages.map(page => `${group.root}/${page}`),
  ))
  assert.doesNotMatch(pages.join('\n'), /wechat-bind|account-security|email-login/)
  assert.equal(fs.existsSync(path.join(__dirname, '../pages/wechat-bind/confirm.js')), false)
  assert.equal(fs.existsSync(path.join(__dirname, '../pages/wechat-bind/confirm.wxml')), false)
  assert.equal(fs.existsSync(path.join(__dirname, '../pages/wechat-bind/confirm.wxss')), false)
  assert.doesNotMatch(homeMarkup, /account-security-entry|账号与登录|openAccountSecurity/)
  assert.doesNotMatch(homeSource, /account-navigation|openAccountSecurity/)
  assert.equal(fs.existsSync(path.join(__dirname, '../pages/home/utils/account-navigation.js')), false)
  assert.doesNotMatch(loginMarkup, /accountMode|loginMethod|login-method-tab|email-|邮箱验证码登录|绑定邮箱|绑定微信/)
  assert.match(loginMarkup, /微信一键登录/)
  assert.match(source, /auth\.wechatLogin/)
  assert.doesNotMatch(source,
    /accountMode|onEmail|_startEmail|emailChallenge|identities\/[^']*\/bind|\/auth\/email/)
})

test('wechat one-click login still authenticates and follows the normal redirect path', async () => {
  const harness = fixture(undefined, { values: { token: '' } })
  assert.equal(harness.page.data.entryPending, false)
  await harness.page.onWechatLogin()
  assert.equal(harness.wechatLogins.length, 1)
  assert.equal(harness.wechatLogins[0].shouldCommit, true)
  assert.equal(harness.page.data.error, '')
  const running = harness.runTimer()
  harness.finish('/pages/home/home')
  await running
  assert.deepEqual(harness.navigations, ['/pages/home/home'])
})

test('login distinguishes consent failures using safe codes without exposing backend details', () => {
  const { page } = fixture(undefined, { values: { token: '' } })
  assert.match(page._loginErrorMessage({ code: 'REGISTRATION_CONSENT_REQUIRED', message: 'private value' }), /请先阅读并同意/)
  const message = page._loginErrorMessage({ code: 'REGISTRATION_CONSENT_OUTDATED', message: 'private value' })
  assert.match(message, /协议版本不一致/)
  assert.match(message, /更新小程序/)
  assert.doesNotMatch(message, /private value/)
  const invalidCode = page._loginErrorMessage({
    code: 'WECHAT_LOGIN_CODE_INVALID', message: 'private value',
  })
  assert.match(invalidCode, /凭证已失效/)
  assert.doesNotMatch(invalidCode, /private value/)
  const unavailable = page._loginErrorMessage({
    code: 'WECHAT_LOGIN_UNAVAILABLE', message: 'private value',
  })
  assert.match(unavailable, /暂不可用/)
  assert.match(unavailable, /重新点击登录/)
  assert.doesNotMatch(unavailable, /登录状态已失效|private value/)
})

test('first-time entry reveals consent and login instead of a stuck startup screen', async () => {
  const harness = fixture(undefined, { values: { token: '' }, agreed: false })
  await Promise.resolve()
  assert.equal(harness.page.data.entryPending, false)
  assert.deepEqual(harness.navigations, [])
})

test('a blocked login highlights the consent control until the user checks it', async () => {
  const { page, wechatLogins } = fixture(undefined, { values: { token: '' }, agreed: false })
  await page.onWechatLogin()
  assert.equal(page.data.highlightAgreement, true)
  assert.equal(page.data.agreed, false)
  assert.equal(wechatLogins.length, 0)
  page.onAgreementChange({ detail: { value: ['agreed'] } })
  assert.equal(page.data.highlightAgreement, false)
  assert.equal(page.data.agreed, true)
})

test('login background motion follows visibility without starting authentication or navigation', () => {
  const harness = fixture(undefined, { values: { token: '' }, agreed: false })
  assert.equal(harness.page.data.sceneMotionActive, false)
  harness.page.onShow()
  assert.equal(harness.page.data.sceneMotionActive, true)
  harness.page.onHide()
  assert.equal(harness.page.data.sceneMotionActive, false)
  harness.page.onShow()
  assert.equal(harness.page.data.sceneMotionActive, true)
  assert.equal(harness.resolveCount, 0)
  assert.deepEqual(harness.navigations, [])
  harness.page.onUnload()
  let writes = 0
  harness.page.setData = () => { writes++ }
  harness.page.onHide()
  assert.equal(writes, 0, 'destroyed pages must not receive animation updates')
})

test('login without a source stack returns to the explicit deep link including its query', async () => {
  const harness = fixture(undefined, { query: {
    redirect: '/subpackages/study/wrong-detail/wrong-detail?id=23&from=share',
  } })
  await harness.runTimer()
  assert.deepEqual(harness.navigations, [
    '/subpackages/study/wrong-detail/wrong-detail?id=23&from=share',
  ])
  assert.equal(harness.resolveCount, 0)
})

test('failed session validation reveals login without resolving personal recovery', async () => {
  const harness = fixture(undefined, { refresh: async () => false })
  await harness.runTimer()
  assert.equal(harness.page.data.entryPending, false)
  assert.equal(harness.resolveCount, 0)
  assert.deepEqual(harness.navigations, [])
})

test('resolution failure restores interactive login and allows another redirect', async () => {
  let attempts = 0
  const harness = fixture({
    resolve: async () => {
      if (++attempts === 1) throw new Error('unavailable')
      return '/pages/home/home'
    },
    complete() {},
  })
  await harness.runTimer()
  assert.equal(harness.page.data.entryPending, false)
  assert.equal(harness.page.data.loading, false)
  assert.ok(harness.page.data.error)
  harness.page._scheduleHomeRedirect(0)
  assert.equal(harness.page.data.entryPending, true)
  await harness.runTimer()
  assert.deepEqual(harness.navigations, ['/pages/home/home'])
})

test('navigation failure reveals login without consuming the recovery entry', async () => {
  const harness = fixture(undefined, { navigationFails: true })
  const running = harness.runTimer()
  harness.finish('/pages/pomodoro/pomodoro')
  await running
  assert.equal(harness.page.data.entryPending, false)
  assert.ok(harness.page.data.error)
  assert.equal(harness.completeCount, 0)
})

test('an explicit entry arriving during resolution dismisses the startup screen', async () => {
  const harness = fixture()
  const running = harness.runTimer()
  harness.finish(null)
  await running
  assert.equal(harness.page.data.entryPending, false)
  assert.deepEqual(harness.navigations, [])
  assert.equal(harness.completeCount, 0)
})

test('losing consent before the scheduled redirect restores the login controls', async () => {
  const options = {}
  const harness = fixture(undefined, options)
  options.agreed = false
  await harness.runTimer()
  assert.equal(harness.page.data.entryPending, false)
  assert.equal(harness.resolveCount, 0)
  assert.deepEqual(harness.navigations, [])
})

test('an expired local token shows the login form without silently signing in', async () => {
  const harness = fixture(undefined, {
    values: { expires: 1 },
    refresh: async () => { throw new Error('offline') },
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(harness.page.data.entryPending, false)
  assert.equal(harness.page.data.loading, false)
  assert.equal(harness.page.data.error, '')
  assert.equal(harness.resolveCount, 0)
  assert.deepEqual(harness.navigations, [])
})

test('hidden login defers redirect and retries on show without becoming stuck', async () => {
  const harness = fixture()
  const running = harness.runTimer()
  harness.page.onHide()
  harness.finish('/pages/pomodoro/pomodoro')
  await running
  assert.deepEqual(harness.navigations, [])
  assert.equal(harness.page._pendingHomeRedirect, true)
  harness.page.onShow()
  const retry = harness.runTimer()
  harness.finish('/pages/pomodoro/pomodoro')
  await retry
  assert.deepEqual(harness.navigations, ['/pages/pomodoro/pomodoro'])
})

test('unload and logout during startup cannot commit a delayed redirect', async () => {
  for (const action of [
    harness => harness.page.onUnload(),
    harness => { harness.values.token = '' },
    harness => { harness.values.user = { id: 2 } },
  ]) {
    const harness = fixture()
    const running = harness.runTimer()
    action(harness)
    harness.finish('/pages/pomodoro/pomodoro')
    await running
    assert.deepEqual(harness.navigations, [])
    assert.equal(harness.completeCount, 0)
    if (!harness.page._pageDestroyed) assert.equal(harness.page.data.entryPending, false)
  }
})

test('show while target resolution is pending coalesces redirect attempts', async () => {
  const harness = fixture()
  const running = harness.runTimer()
  harness.page.onHide()
  harness.page.onShow()
  if (harness.page._homeRedirectTimer) await harness.runTimer()
  assert.equal(harness.resolveCount, 1)
  harness.finish('/pages/home/home')
  await running
  assert.deepEqual(harness.navigations, ['/pages/home/home'])
})

test('a profile refresh for the same identity does not strand the login redirect', async () => {
  const harness = fixture()
  const running = harness.runTimer()
  harness.values.user = { id: 1, nickname: 'updated-profile' }
  harness.finish('/pages/home/home')
  await running
  assert.deepEqual(harness.navigations, ['/pages/home/home'])
})

test('experience-version login uses the real resolver after process reconstruction', async () => {
  const originalWx = global.wx
  const api = require('../utils/api')
  const originalGet = api.get
  const launchPath = require.resolve('../utils/launch-resume')
  const memory = new Map()
  const entry = { path: 'pages/login/login', scene: 1017, query: {} }
  const platform = { getLaunchOptionsSync: () => entry, getEnterOptionsSync: () => entry }
  try {
    global.wx = {
      getStorageSync: key => memory.get(key),
      setStorageSync: (key, value) => memory.set(key, structuredClone(value)),
      removeStorageSync: key => memory.delete(key),
    }
    const store = require('../utils/launch-session-store')
    for (const kind of ['practice', 'pomodoro']) {
      memory.clear()
      memory.set('token', 't')
      memory.set('user', { id: 1 })
      if (kind === 'practice') {
        store.savePractice({ requestId: 'r', batchToken: 'b', questions: [{ id: 1 }],
          currentIndex: 0, elapsedMs: 1000, answerMap: { 1: 'A' } })
      }
      api.get = async () => {
        assert.equal(kind, 'pomodoro')
        return { id: 9, status: 'paused' }
      }
      delete require.cache[launchPath]
      const resume = require(launchPath).createLoginResume(platform)
      const harness = fixture(resume)
      await harness.runTimer()
      assert.deepEqual(harness.navigations, [kind === 'practice'
        ? '/subpackages/study/practice/practice?resume=1' : '/pages/pomodoro/pomodoro'])
      if (kind === 'practice') assert.deepEqual(store.readPractice().answerMap, { 1: 'A' })
      assert.equal(await require(launchPath).createLoginResume(platform).resolve(), '/pages/home/home')
    }
  } finally {
    global.wx = originalWx
    api.get = originalGet
    delete require.cache[launchPath]
  }
})
