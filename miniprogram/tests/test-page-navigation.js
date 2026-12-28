const assert = require('node:assert/strict')
const { test, afterEach } = require('node:test')
const pageNavigation = require('../utils/page-navigation')
const routeTransition = require('../utils/route-transition')
const sharedCard = require('../utils/shared-card-navigation')

const originalWx = global.wx

afterEach(() => {
  if (originalWx === undefined) delete global.wx
  else global.wx = originalWx
})

test('native forward navigation uses one consistent slide duration', () => {
  const calls = []
  global.wx = { navigateTo: options => calls.push(options) }

  routeTransition.navigateTo({ url: '/subpackages/study/practice/practice' })

  assert.deepEqual(calls, [{
    url: '/subpackages/study/practice/practice',
    animationType: 'slide-in-right',
    animationDuration: 280,
  }])
})

test('formula card entry morphs from its measured geometry and keeps navigation callbacks', () => {
  const calls = []
  global.wx = {
    createSelectorQuery() {
      return {
        in() { return this },
        select() { return this },
        boundingClientRect(callback) { this.callback = callback; return this },
        exec() { this.callback({ left: 20, top: 120, width: 310, height: 148 }) },
      }
    },
    navigateTo(options) { calls.push(options) },
  }
  const page = { _pageAlive: true, _visible: true }
  const events = []

  pageNavigation.open(page, { currentTarget: { id: 'formula-card' } }, '/subpackages/formulas/reader/index?id=1', {
    motionTitle: '今日练习',
    success: () => events.push('success'),
    complete: () => events.push('complete'),
  })

  assert.equal(calls.length, 1)
  assert.equal(calls[0].animationType, 'fade-in')
  assert.equal(calls[0].animationDuration, 0)
  const key = calls[0].url.split('_motion=')[1]
  assert.ok(key)
  const transition = sharedCard.take(key)
  assert.equal(transition.title, '今日练习')
  assert.deepEqual(transition.rect, { left: 20, top: 120, width: 310, height: 148 })
  assert.ok(transition.createdAt > 0)
  calls[0].success()
  calls[0].complete()
  assert.deepEqual(events, ['success', 'complete'])
  assert.equal(page._sharedCardOpening, false)
})

test('practice entries keep native navigation without waiting for geometry or opening a blank cover', () => {
  const calls = []
  const events = []
  global.wx = {
    createSelectorQuery() { throw new Error('practice entry must not wait for layout') },
    navigateTo(options) { calls.push(options) },
  }
  const page = { _pageAlive: true, _visible: true }
  for (const suffix of ['', '?direct=1&autostart=1']) {
    const url = '/subpackages/study/practice/practice' + suffix
    pageNavigation.open(page, { currentTarget: { id: 'home-primary-task' } }, url, {
      motionTitle: '强化 TCP 的连接管理',
      success: () => events.push('success'),
      complete: () => events.push('complete'),
    })
    const request = calls.at(-1)
    assert.equal(request.url, url)
    assert.equal(request.animationType, 'slide-in-right')
    assert.equal(request.animationDuration, 280)
    request.success()
    request.complete()
    assert.equal(page._sharedCardOpening, false)
  }
  assert.deepEqual(events, ['success', 'complete', 'success', 'complete'])
  page._visible = false
  pageNavigation.open(page, { currentTarget: { id: 'home-primary-task' } }, '/subpackages/study/practice/practice', {
    motionTitle: '练习',
  })
  assert.equal(calls.length, 2)
})

test('page navigation falls back to the shared native slide without card geometry', () => {
  const calls = []
  global.wx = { navigateTo: options => calls.push(options) }

  pageNavigation.open({}, { currentTarget: { id: 'unused' } }, '/pages/dashboard/dashboard', {
    motionTitle: '学习报告',
  })

  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, '/pages/dashboard/dashboard')
  assert.equal(calls[0].animationType, 'slide-in-right')
  assert.equal(calls[0].animationDuration, 280)
})
