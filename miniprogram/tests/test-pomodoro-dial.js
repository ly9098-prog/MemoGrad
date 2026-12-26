const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')

const source = fs.readFileSync(path.join(__dirname, '../pages/pomodoro/components/pomodoro-dial/index.js'), 'utf8')

function createDial({ deferReady = false } = {}) {
  let definition
  let now = 0
  let nextFrame = 0
  let completeReady
  const frames = new Map()
  const strokes = []
  const context = {
    scale() {}, clearRect() { strokes.length = 0 }, beginPath() {}, fill() {},
    save() {}, restore() {}, translate() {}, rotate() {}, moveTo() {}, lineTo() {},
    arc(...args) { this.arcArgs = args },
    stroke() { strokes.push({ color: this.strokeStyle, cap: this.lineCap, arc: this.arcArgs }) },
  }
  const canvas = {
    getContext: () => context,
    requestAnimationFrame(callback) { frames.set(++nextFrame, callback); return nextFrame },
    cancelAnimationFrame(id) { frames.delete(id) },
  }
  vm.runInNewContext(source, {
    Component(value) { definition = value },
    Date: { now: () => now },
    wx: { getWindowInfo: () => ({ pixelRatio: 2 }) },
  })
  const dial = {
    properties: Object.fromEntries(Object.entries(definition.properties).map(([key, value]) => [key, value.value])),
    ...definition.methods,
    setData() { throw new Error('Animation must stay off the setData bridge') },
    createSelectorQuery() {
      return {
        select() { return this }, fields() { return this },
        exec(callback) {
          completeReady = () => callback([{ node: canvas, width: 108, height: 108 }])
          if (!deferReady) completeReady()
        },
      }
    },
  }
  definition.lifetimes.ready.call(dial)
  return {
    dial, canvas, strokes, frames,
    ready: () => completeReady(),
    update(patch) {
      Object.assign(dial.properties, patch)
      definition.observers['minutes, theme, adjusting'].call(dial)
    },
    advance(ms) {
      now += ms
      const pending = [...frames.values()]
      frames.clear()
      pending.forEach(callback => callback())
    },
    hide: () => definition.pageLifetimes.hide.call(dial),
    show: () => definition.pageLifetimes.show.call(dial),
    detach: () => definition.lifetimes.detached.call(dial),
  }
}

test('idle dial renders a rounded progress arc at native pixel density', () => {
  const { dial, canvas, strokes } = createDial()
  assert.equal(canvas.width, 216)
  assert.equal(canvas.height, 216)
  const arc = strokes.find(stroke => stroke.color === '#279676')
  assert.equal(arc.cap, 'round')
  assert.ok(Math.abs(arc.arc[4] - arc.arc[3] - Math.PI * 2 * 25 / 60) < 1e-10)
  assert.equal(dial._minutes, 25)
})

test('preset transitions interpolate and finish exactly at the requested duration', () => {
  const harness = createDial()
  harness.update({ minutes: 50 })
  assert.equal(harness.dial._minutes, 25)
  const values = []
  for (let frame = 0; frame < 17; frame++) {
    harness.advance(16)
    values.push(harness.dial._minutes)
  }
  assert.ok(values.every((value, index) => index === 0 || value >= values[index - 1]))
  assert.ok(values[0] > 25 && values[0] < 50)
  assert.equal(values.at(-1), 50)
  assert.equal(harness.frames.size, 0)
})

test('rapid slider reversals start at the visible position and keep one frame scheduled', () => {
  const harness = createDial()
  harness.update({ minutes: 120, adjusting: true })
  harness.advance(32)
  const visible = harness.dial._minutes
  harness.update({ minutes: 5 })
  assert.equal(harness.dial._minutes, visible)
  assert.equal(harness.frames.size, 1)
  harness.advance(16)
  assert.ok(harness.dial._minutes < visible && harness.dial._minutes > 5)
  harness.advance(110)
  assert.equal(harness.dial._minutes, 5)
  assert.equal(harness.frames.size, 0)
})

test('crossing sixty minutes preserves a full arc and continuous needle angle', () => {
  const harness = createDial()
  harness.update({ minutes: 59 })
  harness.advance(260)
  harness.update({ minutes: 61 })
  harness.advance(130)
  assert.ok(harness.dial._minutes > 60 && harness.dial._minutes < 61)
  const arc = harness.strokes.find(stroke => stroke.color === '#279676')
  assert.equal(arc.arc[4] - arc.arc[3], Math.PI * 2)
  harness.advance(130)
  assert.equal(harness.dial._minutes, 61)
})

test('theme changes preserve animation and zero duration has no progress dot', () => {
  const harness = createDial()
  harness.update({ minutes: 0 })
  harness.advance(80)
  const visible = harness.dial._minutes
  harness.update({ theme: 'dark' })
  assert.equal(harness.dial._minutes, visible)
  assert.equal(harness.frames.size, 1)
  assert.ok(harness.strokes.some(stroke => stroke.color === '#78c9a8'))
  harness.advance(260)
  assert.equal(harness.strokes.some(stroke => stroke.color === '#78c9a8'), false)
})

test('hiding and detaching cancel animation, showing restores the latest duration', () => {
  const harness = createDial()
  harness.update({ minutes: 50 })
  harness.hide()
  assert.equal(harness.frames.size, 0)
  harness.update({ minutes: 90 })
  harness.show()
  assert.equal(harness.dial._minutes, 90)
  harness.update({ minutes: 25 })
  harness.detach()
  assert.equal(harness.frames.size, 0)
  assert.equal(harness.dial._canvas, null)
  const deferred = createDial({ deferReady: true })
  deferred.detach()
  deferred.ready()
  assert.equal(deferred.dial._canvas, null)
})
