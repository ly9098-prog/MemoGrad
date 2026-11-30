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
