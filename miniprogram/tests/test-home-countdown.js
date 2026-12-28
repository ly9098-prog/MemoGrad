const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const vm = require('node:vm')
const { getExamCountdownSnapshot } = require('../utils/exam-countdown')
const { getStudyPlanDisplaySnapshot } = require('../pages/home/utils/growth-view')
const at = value => getExamCountdownSnapshot(Date.parse(value))

test('the official upcoming exam is available without a study plan or network request', () => {
  assert.deepEqual(at('2026-11-29T20:00:00Z'), {
    examCountdownDays: 19,
    examCountdownDate: '2026-12-19',
    examCountdownLabel: '考研倒计时',
    examCountdownOngoing: false,
  })
  assert.ok(getExamCountdownSnapshot().examCountdownDate)
})

test('personal study plans cannot reset or replace the national exam countdown', () => {
  const automatic = at('2026-11-30T00:00:00Z')
  for (const plan of [null, { configured: false }, {
    configured: true, plan: { target_date: '2025-12-20' }, countdown: { days_remaining: 0 },
  }]) {
    assert.deepEqual({ ...automatic, ...getStudyPlanDisplaySnapshot(plan) }.examCountdownDays, 19)
    assert.equal(Object.hasOwn(getStudyPlanDisplaySnapshot(plan), 'examCountdownDate'), false)
  }
  const personal = getStudyPlanDisplaySnapshot({ configured: true, plan: {}, countdown: { days_remaining: 49 } })
  assert.equal(personal.planDaysRemaining, 49)
})

test('countdown changes at China midnight irrespective of the device timezone', () => {
  assert.equal(at('2026-11-29T15:59:59Z').examCountdownDays, 20)
  assert.equal(at('2026-11-29T16:00:00Z').examCountdownDays, 19)
  assert.equal(at('2026-12-18T15:59:59Z').examCountdownDays, 1)
  assert.equal(at('2026-12-18T16:00:00Z').examCountdownOngoing, true)
})

test('both exam days stay on the current cycle, then roll forward automatically', () => {
  for (const now of ['2026-12-19T00:00:00Z', '2026-12-20T15:59:59Z']) {
    const value = at(now)
    assert.equal(value.examCountdownDate, '2026-12-19')
    assert.equal(value.examCountdownDays, 0)
    assert.equal(value.examCountdownOngoing, true)
  }
  const next = at('2026-12-20T16:00:00Z')
  assert.equal(next.examCountdownDate, '2027-12-18')
  assert.equal(next.examCountdownDays, 362)
  assert.equal(next.examCountdownOngoing, false)
  assert.equal(next.examCountdownLabel, '考研 · 预计')
})

test('an unannounced future date remains an estimate through new year and leap years', () => {
  for (const year of [2027, 2028, 2029, 2030, 2031, 2032]) {
    const value = at(`${year}-01-01T00:00:00Z`)
    const date = new Date(value.examCountdownDate + 'T00:00:00Z')
    assert.equal(value.examCountdownLabel, '考研 · 预计')
    assert.equal(date.getUTCDay(), 6)
    assert.equal(date.getUTCMonth(), 11)
    assert.ok(date.getUTCDate() >= 18 && date.getUTCDate() <= 24)
    assert.ok(value.examCountdownDays > 0)
  }
})

function homeHarness() {
  let definition, id = 0, now = Date.parse('2026-11-29T15:59:59Z')
  const timers = new Map()
  const mocks = {
    '../../utils/auth': {}, '../../utils/user-avatar': {},
    '../../utils/page-navigation': { open() {} },
    '../../utils/exam-countdown': require('../utils/exam-countdown'),
    '../../utils/china-time': require('../utils/china-time'),
    './utils/profile-sheet-controller': {}, './utils/guest-login-guide': {},
    './utils/growth-page-controller': { clearGrowthLifecycleTimers() {} },
    './utils/notifications-controller': { notificationBellMethods: {
      _clearHomeNotifications() {},
      _pauseHomeNotifications() {},
      _disposeHomeNotifications() {},
      _refreshHomeNotifications: async () => 0,
    } },
  }
  const clock = { Date: { now: () => now },
    setTimeout: (callback, delay) => { timers.set(++id, { callback, delay }); return id },
    clearTimeout: timer => timers.delete(timer),
  }
  const controller = { exports: {} }
  vm.runInNewContext(fs.readFileSync(require.resolve('../pages/home/utils/exam-countdown-controller'), 'utf8'), {
    ...clock, module: controller,
    require: name => require(name.replace('../../../utils/', '../utils/')),
  })
  mocks['./utils/exam-countdown-controller'] = controller.exports
  vm.runInNewContext(fs.readFileSync(require.resolve('../pages/home/home'), 'utf8'), {
    require: name => { assert.ok(mocks[name], name); return mocks[name] },
    ...clock,
    Page: value => { definition = value },
  })
  const page = { ...definition, data: { ...definition.data }, _alive: true, _visible: true,
    _pauseLoginGuide() {}, setData(patch) { Object.assign(this.data, patch) },
  }
  return { page, timers, advance: value => { now = Date.parse(value) } }
}

test('visible home refreshes silently at midnight and cancels its timer when hidden or unloaded', () => {
  const { page, timers, advance } = homeHarness()
  page._refreshExamCountdown()
  assert.equal(page.data.examCountdownDays, 20)
  assert.equal(page.data.chinaDate, '2026-11-29')
  assert.equal(timers.size, 1)
  const timer = timers.get(page._examCountdownTimer)
  assert.equal(timer.delay, 1050)
  advance('2026-11-29T16:00:00Z')
  timer.callback()
  assert.equal(page.data.examCountdownDays, 19)
  assert.equal(page.data.chinaDate, '2026-11-30')
  assert.equal(timers.size, 1)
  page.onHide()
  assert.equal(timers.size, 0)
  assert.equal(page._examCountdownTimer, null)
  page._visible = true
  advance('2026-12-21T00:00:00Z')
  page._refreshExamCountdown()
  assert.equal(page.data.examCountdownDate, '2027-12-18')
  page.onUnload()
  assert.equal(timers.size, 0)
  timer.callback()
  assert.equal(timers.size, 0)
})

if (process.argv[2]) {
  const context = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), context)
  const render = context.$gwx('pages/home/home.wxml')
  const nodes = node => [node, ...(node.children || []).flatMap(child => child && typeof child === 'object' ? nodes(child) : [])]
  const has = (node, name) => String(node.attr && node.attr.class || '').split(/\s+/).includes(name)
  const text = node => typeof node === 'object' ? (node.children || []).map(text).join('') : String(node || '')
  test('native home displays countdown, exam days and next cycle without an action or setup state', () => {
    for (const [date, expected] of [
      ['2026-11-30T00:00:00Z', '考研倒计时19天'],
      ['2026-12-20T00:00:00Z', '考研倒计时考试中'],
      ['2026-12-21T00:00:00Z', '考研 · 预计362天'],
    ]) {
      for (const guestMode of [false, true]) {
        const dateStr = '12月29日 · 周二'
        const all = nodes(render({ ...at(date), dateStr, guestMode, hubTasks: [], subjectMastery: [] }))
        const actions = all.find(n => has(n, 'home-nav-actions'))
        const counter = actions.children.find(n => has(n, 'editorial-countdown'))
        assert.equal(all.filter(n => has(n, 'editorial-countdown')).length, 1)
        assert.equal(text(all.find(n => has(n, 'dayline'))), dateStr)
        assert.equal(counter.tag, 'wx-view')
        assert.equal(counter.attr.bindtap, undefined)
        assert.equal(counter.attr['hover-class'], undefined)
        assert.equal(text(counter), expected)
        assert.doesNotMatch(text(counter), /设置|更新|调整|查看/)
      }
    }
  })
}
