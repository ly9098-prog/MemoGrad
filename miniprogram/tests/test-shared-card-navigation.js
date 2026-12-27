const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const root = path.resolve(__dirname, '..')

function load(file, globals) {
  const context = { module: { exports: {} }, ...globals }
  vm.runInNewContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file })
  return context.module.exports
}

test('shared navigation captures geometry once, guards delayed measurement, and falls back to native navigation', () => {
  const navigations = []
  let measure
  const wx = {
    navigateTo(options) { navigations.push(options) },
    createSelectorQuery() {
      return { in() { return this }, select() { return this },
        boundingClientRect(callback) { measure = callback; return this }, exec() {} }
    },
  }
  const api = load('utils/shared-card-navigation.js', {
    wx,
    require: () => ({
      navigateTo: options => wx.navigateTo({
        animationType: 'slide-in-right', animationDuration: 280, ...options,
      }),
    }),
  })
  const page = {}
  const event = { currentTarget: { id: 'card-12' } }
  api.open(page, event, '/pages/detail/index', '公式')
  api.open(page, event, '/pages/detail/index', '公式')
  assert.equal(navigations.length, 0)
  measure({ left: 12, top: 160, width: 300, height: 120 })
  assert.equal(navigations.length, 1)
  const key = navigations[0].url.split('_motion=')[1]
  assert.ok(key)
  assert.equal(navigations[0].animationDuration, 0)
  assert.equal(api.take(key).title, '公式')
  assert.equal(api.take(key), null, 'geometry cannot leak into another navigation')
  navigations[0].complete()

  let valid = true
  api.open(page, event, '/pages/detail/index?id=12', '公式', () => valid)
  valid = false
  measure({ width: 300, height: 120 })
  assert.equal(navigations.length, 1, 'changed session suppresses a late navigation')
  assert.equal(page._sharedCardOpening, false)

  api.open(page, event, '/pages/detail/index?id=12', '公式')
  page._visible = false
  measure({ width: 300, height: 120 })
  assert.equal(navigations.length, 1, 'hidden page cannot issue a late navigation')
  page._visible = true
  api.open(page, event, '/pages/detail/index?id=12', '公式')
  measure({ width: 0, height: 120 })
  assert.equal(navigations[1].url, '/pages/detail/index?id=12')
  assert.equal(navigations[1].animationType, 'slide-in-right')
  navigations[1].complete()
  api.open(page, {}, '/pages/detail/index', '')
  assert.equal(navigations[2].animationDuration, 280)
})

test('shared transition reveals existing loading UI, has finite fallbacks, and cancels stale opening geometry on resize', () => {
  const timers = new Map()
  let serial = 0, definition
  load('components/shared-card-transition/index.js', {
    require: () => ({ take: () => ({ title: '题面', rect: { left: 12, top: 80, width: 300, height: 160 } }) }),
    Component: value => { definition = value },
    wx: { getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844 }) },
    setTimeout: callback => { timers.set(++serial, callback); return serial },
    clearTimeout: id => { timers.delete(id) },
  })
  const component = { ...definition.methods, data: { ...definition.data },
    properties: { transitionKey: 'card-1' },
    setData(patch) { Object.assign(this.data, patch) } }
  const flush = () => { for (const [id, callback] of [...timers]) { timers.delete(id); callback() } }
  definition.lifetimes.attached.call(component)
  flush()
  assert.equal(component._arrived, true)
  flush()
  assert.equal(component.data.visible, false, 'slow content reveals the original loading UI; no blank blocking surface')
  component.start('card-2')
  definition.pageLifetimes.resize.call(component)
  assert.equal(component.data.visible, false)
  assert.equal(component.data.command.active, false)
  assert.equal(timers.size, 0, 'resize cancels the pending opening surface')
  definition.lifetimes.detached.call(component)
  assert.equal(timers.size, 0)
})

test('reader returns directly without shrinking a reader-page surface first', () => {
  let definition
  let currentPages = [{}, {}]
  const navigations = []
  const reLaunches = []
  let failNextNavigation = false
  const wx = {
    navigateBack(options) {
      navigations.push(options)
      if (failNextNavigation) options.fail()
    },
    reLaunch(options) { reLaunches.push(options) },
  }
  load('subpackages/formulas/reader/index.js', {
    require: () => ({}), Page: value => { definition = value }, wx, console,
    clearTimeout() {}, setTimeout: callback => { callback(); return 1 },
    getCurrentPages: () => currentPages,
  })
  let transitionReads = 0
  const page = {
    _navigatingBack: false,
    _readerAlive: true,
    selectComponent() {
      transitionReads += 1
      return { leave() { throw new Error('reader return must not run a pre-shrink animation') } }
    },
  }
  definition.goBack.call(page)
  definition.goBack.call(page)
  assert.equal(navigations.length, 1, 'overlapping back taps navigate once')
  assert.equal(Object.hasOwn(navigations[0], 'animationDuration'), false,
    'return keeps the native page animation instead of a zero-duration morph')
  assert.equal(transitionReads, 0, 'reader does not request the shared transition on return')
  assert.equal(page._navigatingBack, true)

  page._navigatingBack = false
  failNextNavigation = true
  definition.goBack.call(page)
  assert.equal(page._navigatingBack, false, 'a rejected native return releases the guard')

  currentPages = [{}]
  wx.reLaunch = options => reLaunches.push(options)
  page._navigatingBack = false
  definition.goBack.call(page)
  assert.equal(reLaunches.length, 1, 'direct entries still fall back to the library page')
})
