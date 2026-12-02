const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')

function fixture(openAfterAttach = false, initiallyOpen = false) {
  let definition, timerId = 0
  const queries = [], ticks = [], timers = new Map(), patches = []
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,
    '../subpackages/study/components/insight-disclosure/index.js'), 'utf8'), {
    Component(value) { definition = value },
    wx: { nextTick(callback) { ticks.push(callback) } },
    setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, delay }); return id },
    clearTimeout(id) { timers.delete(id) },
  })
  const component = { ...definition.methods,
    properties: { open: initiallyOpen, layoutKey: '' }, data: { ...definition.data },
    setData(patch, callback) { patches.push(patch); Object.assign(this.data, patch); if (callback) callback() },
    createSelectorQuery() {
      const selectors = []
      return { select(selector) { selectors.push(selector); return this },
        boundingClientRect() { return this }, exec(callback) {
          assert.deepEqual(selectors, ['.disclosure-frame', '.disclosure-body'])
          queries.push(callback)
        } }
    },
  }
  definition.lifetimes.attached.call(component)
  if (openAfterAttach) {
    component.properties.open = true
    definition.properties.open.observer.call(component)
  }
  const flush = () => { while (ticks.length) ticks.shift()() }
  return { component, timers, patches, queries,
    open(value) { component.properties.open = value; definition.properties.open.observer.call(component) },
    measure(frameHeight, bodyHeight) {
      flush()
      assert.ok(queries.length, 'expected a native layout measurement')
      queries.shift()([{ height: frameHeight }, { height: bodyHeight }])
    },
    flush,
    settle() { for (const [id, timer] of [...timers]) { timers.delete(id); timer.callback() } },
    layout() { definition.properties.layoutKey.observer.call(component) },
    hide() { definition.pageLifetimes.hide.call(component) },
    show() { definition.pageLifetimes.show.call(component) },
    resize() { definition.pageLifetimes.resize.call(component) },
    detach() { definition.lifetimes.detached.call(component) },
  }
}

test('closed content stays unmounted and expansion uses its measured height without a maximum cap', () => {
  const f = fixture()
  assert.equal(f.component.data.rendered, false)
  assert.equal(f.queries.length, 0)
  f.open(true)
  assert.equal(f.component.data.rendered, true)
  assert.equal(f.component.data.height, '0px')
  f.measure(0, 5000); f.flush()
  assert.equal(f.component.data.height, '5000px')
  assert.equal(f.component.data.duration, 300)
  assert.equal([...f.timers.values()][0].delay, 340)
  f.settle()
  assert.equal(f.component.data.height, 'auto')
  assert.equal(f.component.data.rendered, true)
})

test('initially open nested content starts at intrinsic height so the parent can measure its full body', () => {
  const f = fixture(false, true)
  assert.equal(f.component.data.rendered, true)
  assert.equal(f.component.data.height, 'auto')
  assert.equal(f.component.data.duration, 0)
  assert.equal(f.queries.length, 0)
  assert.equal(f.timers.size, 0)
})

test('collapse freezes intrinsic height, keeps its body through the transition and then unmounts', () => {
  const f = fixture(true)
  f.measure(0, 800); f.flush(); f.settle()
  f.open(false)
  f.measure(800, 800)
  assert.equal(f.component.data.height, '800px')
  assert.equal(f.component.data.duration, 0)
  f.flush()
  assert.equal(f.component.data.height, '0px')
  assert.equal(f.component.data.duration, 240)
  assert.equal(f.component.data.rendered, true)
  f.settle()
  assert.equal(f.component.data.rendered, false)
})

test('rapid reversals preserve the mounted body and invalidate old completion callbacks', () => {
  const f = fixture(true)
  f.measure(0, 600); f.flush()
  const stale = [...f.timers.values()][0].callback
  f.open(false); f.measure(160, 600)
  assert.equal(f.component.data.height, '0px')
  assert.equal(f.component.data.rendered, true)
  f.open(true); f.measure(90, 700)
  assert.equal(f.component.data.height, '700px')
  const patches = f.patches.length
  stale()
  assert.equal(f.patches.length, patches)
  assert.equal(f.timers.size, 1)
  f.settle()
  assert.equal(f.component.data.height, 'auto')
  assert.equal(f.component.data.rendered, true)
})

test('stale native measurement results cannot override the newest intent', () => {
  const f = fixture(true)
  f.flush()
  const stale = f.queries.shift()
  f.open(false)
  const patches = f.patches.length
  stale([{ height: 0 }, { height: 900 }])
  assert.equal(f.patches.length, patches)
  f.measure(0, 900); f.flush(); f.settle()
  assert.equal(f.component.data.rendered, false)
})

test('layout changes during opening retarget measured content and settled content flows at auto height', () => {
  const f = fixture(true)
  f.measure(0, 200); f.flush()
  f.layout(); f.flush(); f.measure(50, 1200)
  assert.equal(f.component.data.height, '1200px')
  f.settle(); f.layout(); f.flush()
  assert.equal(f.queries.length, 0)
  f.resize(); f.measure(700, 700); f.flush(); f.settle()
  assert.equal(f.component.data.height, 'auto')
})

test('measurement failure leaves open content readable and closes without trapping content', () => {
  const f = fixture(true)
  f.flush()
  f.queries.shift()([null, null])
  assert.equal(f.component.data.height, 'auto')
  f.open(false)
  f.queries.shift()([null, null])
  assert.equal(f.component.data.rendered, false)
  assert.equal(f.timers.size, 0)
})

test('hide and detach cancel timers and reject queued measurements and native next ticks', () => {
  const f = fixture(true)
  f.measure(0, 600)
  f.hide(); f.flush()
  assert.equal(f.component.data.rendered, false)
  assert.equal(f.timers.size, 0)
  f.show(); f.measure(0, 600); f.flush()
  assert.equal(f.timers.size, 1)
  f.layout(); f.flush()
  const stale = f.queries.shift()
  f.detach()
  const patches = f.patches.length
  stale([{ height: 200 }, { height: 700 }]); f.flush(); f.settle()
  assert.equal(f.patches.length, patches)
  assert.equal(f.timers.size, 0)
})
