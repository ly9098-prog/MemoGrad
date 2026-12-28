const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test, afterEach } = require('node:test')

const memory = new Map()
const navigations = []

global.wx = {
  getStorageSync: key => (memory.has(key) ? memory.get(key) : ''),
  setStorageSync: (key, value) => memory.set(key, value),
  removeStorageSync: key => memory.delete(key),
  getStorageInfoSync: () => ({ keys: [...memory.keys()] }),
  getSystemSetting: () => ({ reduceMotion: false }),
  navigateTo: options => {
    navigations.push(options.url)
  },
  showToast() {},
}

const notifications = require('../utils/notifications')
const { notificationBellMethods } = require('../pages/home/utils/notifications-controller')
const originalGetUnreadCount = notifications.getUnreadCount

afterEach(() => {
  notifications.getUnreadCount = originalGetUnreadCount
  global.wx.getSystemSetting = () => ({ reduceMotion: false })
  navigations.length = 0
})

function loginAs(id) {
  memory.clear()
  memory.set('token', 'token-' + id)
  memory.set('user', { id })
}

function createPage({ authed = true, showSeq = 1 } = {}) {
  return {
    ...notificationBellMethods,
    data: {
      guestMode: !authed,
      notificationUnreadCount: 0,
      notificationBellAnimating: false,
      showNotificationSheet: false,
    },
    _alive: true,
    _visible: true,
    _authed: authed,
    _showSeq: showSeq,
    _notificationSeq: 0,
    _notificationOwner: '',
    _notificationBellTimer: null,
    _notificationNavigating: false,
    _bellAnimatedShowSeq: 0,
    _dismissed: 0,
    _loginCalls: 0,
    _dismissLoginGuide() {
      this._dismissed += 1
    },
    openLoginFromHome() {
      this._loginCalls += 1
    },
    setData(patch, callback) {
      Object.assign(this.data, patch)
      if (callback) callback()
    },
  }
}

test('guest bell uses the existing login path without notification requests or navigation', () => {
  memory.clear()
  let requests = 0
  notifications.getUnreadCount = async () => {
    requests += 1
    return 5
  }
  const page = createPage({ authed: false })
  page.openNotifications()
  assert.equal(page._loginCalls, 1)
  assert.equal(page._dismissed, 1)
  assert.equal(requests, 0)
  assert.deepEqual(navigations, [])
  assert.equal(page.data.notificationBellAnimating, false)
})

test('unread enters one finite ten second animation, keeps the count and click ends it immediately', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  loginAs('u1')
  notifications.getUnreadCount = async () => 120
  const page = createPage()
  await page._refreshHomeNotifications(1)
  assert.equal(page.data.notificationUnreadCount, 120)
  assert.equal(page.data.notificationBellAnimating, true)
  assert.notEqual(page._notificationBellTimer, null)
  t.mock.timers.tick(9999)
  assert.equal(page.data.notificationBellAnimating, true)
  t.mock.timers.tick(1)
  assert.equal(page.data.notificationBellAnimating, false)
  assert.equal(page._notificationBellTimer, null)

  notifications.getUnreadCount = async () => 5
  page._showSeq = 2
  await page._refreshHomeNotifications(2)
  assert.equal(page.data.notificationUnreadCount, 5)
  assert.equal(page.data.notificationBellAnimating, true)
  page.openNotifications()
  assert.equal(page.data.notificationBellAnimating, false)
  assert.equal(page._dismissed, 1)
  assert.equal(page._notificationBellTimer, null)
  assert.equal(page.data.showNotificationSheet, true)
  assert.deepEqual(navigations, [])
  page.openNotifications()
  assert.deepEqual(navigations, [])
  page.closeNotificationSheet()
  assert.equal(page.data.showNotificationSheet, false)
})

test('reader unread events update the home unread state without restarting attention animation', async () => {
  loginAs('A')
  const page = createPage()
  page.openNotifications()
  const scope = notifications.captureNotificationScope()
  page.syncNotificationSheetUnread({ detail: { count: 3, scope } })
  assert.equal(page.data.notificationUnreadCount, 3)
  assert.equal(page.data.notificationBellAnimating, false)
  loginAs('B')
  page.syncNotificationSheetUnread({ detail: { count: 9, scope } })
  assert.equal(page.data.notificationUnreadCount, 3)
  page._pauseHomeNotifications()
  assert.equal(page.data.showNotificationSheet, false)
})

test('opening the reader rejects a late home refresh and only history pushes a page', async () => {
  loginAs('A')
  let resolveCount
  notifications.getUnreadCount = () => new Promise(resolve => { resolveCount = resolve })
  const page = createPage()
  const refresh = page._refreshHomeNotifications(1)
  page.openNotifications()
  resolveCount(8)
  await refresh
  assert.equal(page.data.notificationBellAnimating, false)
  assert.deepEqual(navigations, [])
  page.openNotificationHistory()
  page.openNotificationHistory()
  assert.deepEqual(navigations, ['/subpackages/account/notifications/index'])
  assert.equal(page.data.showNotificationSheet, false)
})

test('zero unread clears the unread state and never starts an animation', async () => {
  loginAs('u1')
  notifications.getUnreadCount = async () => 0
  const page = createPage()
  await page._refreshHomeNotifications(1)
  assert.equal(page.data.notificationUnreadCount, 0)
  assert.equal(page.data.notificationBellAnimating, false)
  assert.equal(page._notificationBellTimer, null)

  notifications.getUnreadCount = async () => 3
  page._showSeq = 2
  await page._refreshHomeNotifications(2)
  assert.equal(page.data.notificationUnreadCount, 3)
  assert.equal(page.data.notificationBellAnimating, true)
  assert.notEqual(page._notificationBellTimer, null)

  notifications.getUnreadCount = async () => 0
  page._showSeq = 3
  await page._refreshHomeNotifications(3)
  assert.equal(page.data.notificationUnreadCount, 0)
  assert.equal(page.data.notificationBellAnimating, false)
  assert.equal(page._notificationBellTimer, null)
})

test('long press stops the animation without navigating or restarting for the same home entry', async () => {
  loginAs('u1')
  notifications.getUnreadCount = async () => 2
  const page = createPage()
  await page._refreshHomeNotifications(1)
  assert.equal(page.data.notificationBellAnimating, true)
  page.stopNotificationBellAnimation()
  assert.equal(page.data.notificationBellAnimating, false)
  assert.equal(page._notificationBellTimer, null)
  assert.deepEqual(navigations, [])
  await page._refreshHomeNotifications(1)
  assert.equal(page.data.notificationBellAnimating, false)
  assert.equal(page._notificationBellTimer, null)
})

test('re-entering home with unread retriggers one fresh ten second animation while same show refresh stays idle', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  loginAs('u1')
  notifications.getUnreadCount = async () => 3
  const page = createPage({ showSeq: 1 })
  await page._refreshHomeNotifications(1)
  assert.equal(page.data.notificationBellAnimating, true)
  assert.notEqual(page._notificationBellTimer, null)
  t.mock.timers.tick(10000)
  assert.equal(page.data.notificationBellAnimating, false)
  await page._refreshHomeNotifications(1)
  assert.equal(page.data.notificationBellAnimating, false)
  assert.equal(page._notificationBellTimer, null)

  page._visible = false
  page._pauseHomeNotifications()
  page._visible = true
  page._showSeq = 2
  await page._refreshHomeNotifications(2)
  assert.equal(page.data.notificationUnreadCount, 3)
  assert.equal(page.data.notificationBellAnimating, true)
  assert.notEqual(page._notificationBellTimer, null)
  t.mock.timers.tick(9999)
  assert.equal(page.data.notificationBellAnimating, true)
  t.mock.timers.tick(1)
  assert.equal(page.data.notificationBellAnimating, false)
})

test('reduced motion keeps the unread dot state but skips the bell animation', async () => {
  loginAs('u1')
  global.wx.getSystemSetting = () => ({ reduceMotion: true })
  notifications.getUnreadCount = async () => 4
  const page = createPage()
  await page._refreshHomeNotifications(1)
  assert.equal(page.data.notificationUnreadCount, 4)
  assert.equal(page.data.notificationBellAnimating, false)
  assert.equal(page._notificationBellTimer, null)
})

test('hide and unload clear timers and reject late unread responses', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  loginAs('u1')
  let resolveFirst
  notifications.getUnreadCount = () => new Promise(resolve => {
    resolveFirst = resolve
  })
  const page = createPage()
  const pending = page._refreshHomeNotifications(1)
  page._pauseHomeNotifications()
  resolveFirst(7)
  await pending
  assert.equal(page.data.notificationUnreadCount, 0)
  assert.equal(page._notificationBellTimer, null)

  notifications.getUnreadCount = async () => 3
  page._showSeq = 2
  page._visible = true
  await page._refreshHomeNotifications(2)
  assert.equal(page.data.notificationBellAnimating, true)
  assert.notEqual(page._notificationBellTimer, null)
  page._disposeHomeNotifications()
  assert.equal(page._notificationBellTimer, null)

  const secondPage = createPage({ showSeq: 1 })
  let resolveSecond
  notifications.getUnreadCount = () => new Promise(resolve => {
    resolveSecond = resolve
  })
  const secondPending = secondPage._refreshHomeNotifications(1)
  secondPage._disposeHomeNotifications()
  resolveSecond(9)
  await secondPending
  assert.equal(secondPage.data.notificationUnreadCount, 0)
})

test('account switch clears the old unread state and ignores out-of-order unread responses', async () => {
  loginAs('A')
  notifications.getUnreadCount = async () => 4
  const page = createPage()
  await page._refreshHomeNotifications(1)
  assert.equal(page.data.notificationUnreadCount, 4)

  loginAs('B')
  page._showSeq = 2
  let resolveB
  notifications.getUnreadCount = () => new Promise(resolve => {
    resolveB = resolve
  })
  const switching = page._refreshHomeNotifications(2)
  assert.equal(page.data.notificationUnreadCount, 0)
  assert.equal(page.data.notificationBellAnimating, false)
  resolveB(2)
  await switching
  assert.equal(page.data.notificationUnreadCount, 2)

  const racePage = createPage({ showSeq: 1 })
  loginAs('A')
  let resolveOld
  notifications.getUnreadCount = () => new Promise(resolve => {
    resolveOld = resolve
  })
  const oldPending = racePage._refreshHomeNotifications(1)
  loginAs('B')
  racePage._showSeq = 2
  let resolveNew
  notifications.getUnreadCount = () => new Promise(resolve => {
    resolveNew = resolve
  })
  const newPending = racePage._refreshHomeNotifications(2)
  resolveOld(5)
  await oldPending
  assert.equal(racePage.data.notificationUnreadCount, 0)
  resolveNew(2)
  await newPending
  assert.equal(racePage.data.notificationUnreadCount, 2)
  page._disposeHomeNotifications()
  racePage._disposeHomeNotifications()
})

test('home header places the countdown between separate frameless actions with generous touch targets', () => {
  const root = path.join(__dirname, '../pages/home')
  const template = fs.readFileSync(path.join(root, 'home.wxml'), 'utf8')
  const styles = fs.readFileSync(path.join(root, 'home.wxss'), 'utf8')
  const actions = styles.match(/\.home-nav-actions \{([^}]+)\}/)[1]
  const shared = styles.match(/\.notification-bell,\s*\.profile-chip \{([^}]+)\}/)[1]
  const bell = styles.match(/\.notification-bell \{([^}]+)\}/)[1]
  const profile = styles.match(/\.profile-chip \{\s*position: relative;([^}]+)\}/)[1]
  const entry = styles.match(/\n\.profile-entry \{([^}]+)\}/)[1]

  assert.match(actions, /display: flex;/)
  assert.match(actions, /align-items: center;/)
  assert.match(actions, /gap: [1-9]\d*rpx;/)
  assert.match(actions, /height: 48px;/)
  assert.doesNotMatch(actions, /grid-template/)
  assert.match(shared, /box-sizing: border-box;/)
  assert.match(shared, /min-height: 48px;/)
  assert.match(shared, /border: 0;/)
  assert.match(shared, /background: none;/)
  assert.match(shared, /box-shadow: none;/)
  assert.match(bell, /flex: none;/)
  assert.match(bell, /height: 48px;/)
  assert.match(bell, /justify-content: flex-start;/)
  assert.match(profile, /height: 48px;/)
  assert.match(profile, /justify-content: flex-end;/)
  assert.match(entry, /flex: none;/)
  assert.match(entry, /margin-left: auto;/)
  assert.ok(template.includes('class="home-nav-actions {{compactHeaderActions ? \'is-compact\' : \'\'}}"'))
  assert.ok(template.includes('--header-gradient-end: {{headerGradientEnd}}px;'))
  assert.match(styles, /var\(--header-gradient-end, 388px\)/)
  assert.match(styles, /\.home-nav-actions\.is-compact \.countdown-label/)
  assert.match(styles, /\.home-nav-actions\.is-compact \.notification-label[\s\S]*?display: none;/)
  const countdown = template.indexOf('class="editorial-countdown"')
  assert.ok(countdown > template.indexOf('class="notification-label"'))
  assert.ok(countdown < template.indexOf('class="profile-entry"'))
  assert.doesNotMatch(template.match(/<view class="home-nav-actions[^"]*"[^>]*>/)[0], /bindtap|catchtap/)
  assert.ok(template.indexOf('class="home-nav-actions ') > template.indexOf('class="brand-lockup"'))
  assert.match(styles, /\.notification-bell-pressed,\s*\.profile-chip-pressed \{\s*background: none;/)
})

test('home markup, styles and wiring expose the library bell, stop control and reduced motion', () => {
  const root = path.join(__dirname, '../pages/home')
  const template = fs.readFileSync(path.join(root, 'home.wxml'), 'utf8')
  const styles = fs.readFileSync(path.join(root, 'home.wxss'), 'utf8')
  const homeSource = fs.readFileSync(path.join(root, 'home.js'), 'utf8')
  const controllerSource = fs.readFileSync(path.join(root, 'utils/notifications-controller.js'), 'utf8')
  const sharedSource = fs.readFileSync(path.join(__dirname, '../utils/notifications.js'), 'utf8')

  assert.ok(template.includes('class="notification-bell-icon" src="/assets/icons/home-study/bell.svg"'))
  assert.ok(template.includes('class="brand-name" style="font-size: {{navBrandFontSize}}px;">MemoGrad</text>'))
  assert.ok(template.includes('class="notification-label">消息</text>'))
  assert.ok(template.includes("guestMode ? '登录' : '个人资料'"))
  assert.doesNotMatch(template, /navCompactBrand/)
  const bellIndex = template.indexOf('id="home-notification-bell"')
  const profileIndex = template.indexOf('class="profile-entry')
  assert.ok(bellIndex > 0 && bellIndex < profileIndex)
  assert.match(template, /bindtap="openNotifications"/)
  assert.match(template, /bindlongpress="stopNotificationBellAnimation"/)
  assert.match(template, /notification-bell-icon-wrap/)
  assert.match(template, /wx:if="\{\{notificationUnreadCount > 0\}\}" class="notification-dot"/)
  assert.doesNotMatch(template, /notificationBadgeText|notification-badge/)
  assert.match(styles, /\.notification-dot \{[\s\S]*?background: #D64545;/)
  assert.match(styles, /\.notification-dot \{[\s\S]*?border-radius: 50%;/)
  assert.doesNotMatch(styles, /\.notification-badge/)
  assert.match(styles, /\.home-nav-actions \{[^}]*flex: 0 0 auto;/)
  const bellRule = styles.match(/\.notification-bell-animating \.notification-bell-icon \{([^}]+)\}/)[1]
  assert.match(bellRule, /animation: notificationBellBreathe 10s ease-in-out 1;/)
  const keyframes = styles.match(/@keyframes notificationBellBreathe \{[\s\S]*?\n\}/)[0]
  assert.doesNotMatch(keyframes, /infinite/)
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.notification-bell-animating \.notification-bell-icon \{\s*animation: none !important;/)
  assert.match(homeSource, /require\('\.\/utils\/notifications-controller'\)/)
  assert.match(homeSource, /\.\.\.notificationBellMethods/)
  assert.match(homeSource, /this\._refreshHomeNotifications\(showSeq\)/)
  assert.match(homeSource, /this\._clearHomeNotifications\(\)/)
  assert.match(homeSource, /this\._pauseHomeNotifications\(\)/)
  assert.match(homeSource, /this\._disposeHomeNotifications\(\)/)
  assert.doesNotMatch(controllerSource, /setInterval/)
  assert.doesNotMatch(sharedSource, /setInterval/)
})
