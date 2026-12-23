const assert = require('node:assert/strict')
const { test } = require('node:test')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
let definition
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../subpackages/study/practice/components/count-ruler/index.js'), 'utf8'), {
  Component: value => { definition = value },
})

function harness(value = 10) {
  const events = []
  const component = {
    data: { value, disabled: false, items: [5, 10, 20, 30].map(count => ({ count })) },
    triggerEvent: (name, detail) => events.push({ name, count: detail.count }),
    ...definition.methods,
  }
  return { component, events }
}
function touch(x, y = 0, end = false) {
  const point = { clientX: x, clientY: y }
  return { touches: end ? [] : [point], changedTouches: [point] }
}
function swipe(component, dx, dy = 0) {
  component.onTouchStart(touch(100, 100))
  component.onTouchMove(touch(100 + dx, 100 + dy))
  component.onTouchEnd(touch(100 + dx, 100 + dy, true))
}
test('horizontal swipes choose one adjacent count and stop at the ruler ends', () => {
  const { component, events } = harness()
  swipe(component, -80)
  assert.equal(events.at(-1).count, 20)
  swipe(component, 80)
  assert.equal(events.at(-1).count, 5)
  component.data.value = 30
  swipe(component, -80)
  component.data.value = 5
  swipe(component, 80)
  assert.equal(events.length, 2)
})
test('a custom preset can move to an adjacent manual stop in either direction', () => {
  const { component, events } = harness(8)
  swipe(component, -80)
  swipe(component, 80)
  assert.deepEqual(events.map(event => event.count), [10, 5])
})

test('scrolls, diagonals, short drags and a vertical gesture that later turns are ignored', () => {
  const { component, events } = harness()
  for (const [dx, dy] of [[4, 2], [20, 0], [50, 70], [40, 35]]) swipe(component, dx, dy)
  component.onTouchStart(touch(100, 100))
  component.onTouchMove(touch(100, 120))
  component.onTouchEnd(touch(0, 120, true))
  assert.equal(events.length, 0)
})
test('cancelled, multitouch, disabled and stale-value gestures never change the count', () => {
  const { component, events } = harness()
  component.onTouchStart(touch(100))
  component.onTouchCancel()
  component.onTouchEnd(touch(0, 0, true))
  component.onTouchStart(touch(100))
  component.onTouchMove({ touches: [{ clientX: 80, clientY: 0 }, { clientX: 90, clientY: 0 }] })
  component.onTouchEnd(touch(0, 0, true))
  component.data.disabled = true
  swipe(component, -80)
  component.data.disabled = false
  component.onTouchStart(touch(100))
  component.data.value = 20
  component.onTouchEnd(touch(0, 0, true))
  assert.equal(events.length, 0)
})
test('swipe suppresses a trailing tap but the next deliberate tap still works', () => {
  const { component, events } = harness()
  const choose = count => component.onChoose({ currentTarget: { dataset: { count } } })
  swipe(component, -80)
  choose(30)
  assert.equal(events.length, 1)
  component.onTouchStart(touch(100))
  component.onTouchEnd(touch(100, 0, true))
  choose(30)
  assert.equal(events.at(-1).count, 30)
  choose(42)
  component.data.disabled = true
  choose(5)
  assert.equal(events.length, 2)
})

const motion = { exports: {} }
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../subpackages/study/practice/components/count-ruler/ruler-motion.wxs'), 'utf8'), { module: motion })
function motionHarness() {
  const { component, events } = harness()
  const state = {}, styles = [], calls = []
  const owner = {
    getState: () => state,
    selectComponent: () => ({ setStyle: style => styles.push(style) }),
    callMethod: (name, event) => { calls.push(name); component[name](event) },
  }
  motion.exports.sync(37.5, 0, owner)
  const start = () => motion.exports.start({ ...touch(100, 100), instance: { getBoundingClientRect: () => ({ width: 320 }) } }, owner)
  return { owner, state, styles, calls, events, start }
}
test('view-layer motion follows the finger without per-frame business bridge calls and settles once', () => {
  const { owner, styles, calls, events, start } = motionHarness()
  start()
  motion.exports.move(touch(60, 100), owner)
  assert.equal(styles.at(-1).transform, 'translateX(50%)')
  assert.equal(styles.at(-1).transition, 'none')
  motion.exports.move(touch(40, 100), owner)
  assert.equal(styles.at(-1).transform, 'translateX(56.25%)')
  assert.equal(calls.filter(name => name === 'onTouchMove').length, 1)
  assert.equal(events.length, 0)
  motion.exports.end(touch(40, 100, true), owner)
  assert.equal(styles.at(-1).transform, 'translateX(62.5%)')
  assert.equal(styles.at(-1).transition, '')
  assert.equal(events.length, 1)
  assert.equal(events[0].count, 20)
})
test('view-layer cancellation and vertical scroll restore the committed pointer', () => {
  const { owner, styles, events, start } = motionHarness()
  start()
  motion.exports.move(touch(60, 100), owner)
  motion.exports.cancel({}, owner)
  assert.equal(styles.at(-1).transform, 'translateX(37.5%)')
  start()
  motion.exports.move(touch(100, 125), owner)
  motion.exports.end(touch(0, 125, true), owner)
  assert.equal(styles.at(-1).transform, 'translateX(37.5%)')
  assert.equal(events.length, 0)
})

test('view-layer updates interrupt drags and clamp feedback at both ends', () => {
  const { owner, styles, events, start } = motionHarness()
  motion.exports.sync(87.5, 37.5, owner)
  start()
  motion.exports.move(touch(0, 100), owner)
  assert.equal(styles.at(-1).transform, 'translateX(87.5%)')
  motion.exports.sync(12.5, 87.5, owner)
  motion.exports.end(touch(0, 100, true), owner)
  assert.equal(styles.at(-1).transform, 'translateX(12.5%)')
  start()
  motion.exports.move(touch(180, 100), owner)
  assert.equal(styles.at(-1).transform, 'translateX(12.5%)')
  motion.exports.disable(true, false, owner)
  motion.exports.end(touch(180, 100, true), owner)
  assert.equal(events.length, 0)
})
