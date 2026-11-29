const assert = require('node:assert/strict')
const { test } = require('node:test')
const { getStudyPlanDisplaySnapshot } = require('../pages/home/utils/growth-view')

const now = Date.parse('2026-11-29T20:00:00Z') // November 30 in China.
const plan = (target, countdown = {}) => ({ configured: true, plan: { target_date: target }, countdown })
const snapshot = value => getStudyPlanDisplaySnapshot(value, now)

test('home countdown derives future days from the target when server days are absent, zero or stale', () => {
  for (const days_remaining of [undefined, null, 0, 49]) {
    const result = snapshot(plan('2026-12-21', { days_remaining }))
    assert.equal(result.planCountdownState, 'ready')
    assert.equal(result.planCountdownDays, 21)
  }
})

test('today and expired target dates have distinct states without a misleading zero-day value', () => {
  for (const [target, state] of [['2026-11-30', 'today'], ['2026-11-29', 'expired']]) {
    const result = snapshot(plan(target, { days_remaining: 0 }))
    assert.equal(result.planCountdownState, state)
    assert.equal(result.planCountdownDays, null)
  }
})

test('missing plan, missing countdown and invalid calendar dates never invent a zero-day countdown', () => {
  for (const value of [null, { configured: false }, plan(''), plan('bad'), plan('2026-02-31')]) {
    const result = snapshot(value)
    assert.equal(result.planCountdownState, 'unset')
    assert.equal(result.planCountdownDays, null)
  }
})

test('invalid countdown date falls back to the plan date, and older responses can supply known positive days', () => {
  const valid = snapshot(plan('2026-12-21', { target_date: '2026-02-31' }))
  assert.equal(valid.planCountdownDays, 21)
  assert.equal(snapshot(plan('', { days_remaining: '12' })).planCountdownDays, 12)
  for (const days_remaining of ['', null, -2, Infinity, 'bad']) {
    assert.equal(snapshot(plan('', { days_remaining })).planCountdownState, 'unset')
  }
})

test('countdown changes at the China calendar boundary regardless of the device timezone', () => {
  const target = plan('2026-11-30')
  const before = getStudyPlanDisplaySnapshot(target, Date.parse('2026-11-29T15:59:59Z'))
  const after = getStudyPlanDisplaySnapshot(target, Date.parse('2026-11-29T16:00:00Z'))
  assert.equal(before.planCountdownDays, 1)
  assert.equal(after.planCountdownState, 'today')
})

if (process.argv[2]) {
  const fs = require('node:fs'), vm = require('node:vm')
  const context = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), context)
  const render = context.$gwx('pages/home/home.wxml')
  const nodes = node => [node, ...(node.children || []).flatMap(child => child && typeof child === 'object' ? nodes(child) : [])]
  const has = (node, name) => String(node.attr && node.attr.class || '').split(/\s+/).includes(name)
  const text = node => typeof node === 'object' ? (node.children || []).map(text).join('') : String(node || '')
  test('native home renders real days, today, expired and unset states with the existing plan action', () => {
    const cases = [
      [plan('2026-12-21'), '21天'], [plan('2026-11-30'), '就在今天'],
      [plan('2026-11-29'), '更新日期'], [plan(''), '设置日期'],
    ]
    for (const [value, expected] of cases) {
      const all = nodes(render({ ...snapshot(value), hubTasks: [], badgeList: [], subjectMastery: [] }))
      const button = all.find(n => has(n, 'editorial-countdown'))
      assert.equal(button.attr.bindtap, 'goStudyPlan')
      assert.equal(text(button), '考研倒计时' + expected)
    }
  })
}
