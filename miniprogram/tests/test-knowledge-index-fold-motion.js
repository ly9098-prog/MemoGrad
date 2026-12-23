const assert = require('node:assert/strict')
const { test } = require('node:test')
const { IndexFoldMotion } = require('../subpackages/knowledge/knowledge-subject/index-fold-motion')

const rows = ids => ids.map(knowledge_point_id => ({ knowledge_point_id, indexEntering: true }))
const rects = (ids, heights = []) => ids.map((id, i) => ({ id: `knowledge-index-slot-${id}`, height: heights[i] || 52, opacity: 1 }))

function withMotion(ids, run) {
  const names = ['wx', 'setTimeout', 'clearTimeout']
  const originals = names.map(name => [name, Object.getOwnPropertyDescriptor(global, name)])
  const pending = []
  const timers = new Map()
  let timerId = 0
  const page = {
    data: { indexNodes: rows(ids), indexRenderNodes: null },
    setData(patch, callback) {
      for (const [key, value] of Object.entries(patch)) {
        const field = key.match(/^indexRenderNodes\[(\d+)\]\.indexFoldStyle$/)
        if (field) this.data.indexRenderNodes[Number(field[1])].indexFoldStyle = value
        else this.data[key] = value
      }
      if (callback) callback()
    },
  }
  global.wx = {
    createSelectorQuery() {
      return {
        in() { return this }, selectAll() { return this },
        fields() { return this }, boundingClientRect() { return this },
        exec(callback) { pending.push(callback) },
      }
    },
  }
  global.setTimeout = (callback, delay) => {
    const id = ++timerId
    timers.set(id, { callback, delay })
    return id
  }
  global.clearTimeout = id => timers.delete(id)
  const motion = new IndexFoldMotion(page)
  const measure = data => {
    assert.ok(pending.length)
    pending.shift()([data])
  }
  const tick = () => {
    assert.ok(timers.size)
    const [id, timer] = timers.entries().next().value
    timers.delete(id)
    timer.callback()
  }
  try { run({ page, motion, pending, timers, measure, tick }) }
  finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(global, name, descriptor)
      else delete global[name]
    }
  }
}

test('expansion measures actual row heights, then restores automatic layout without replaying entry', () => {
  withMotion([10, 20], ({ page, motion, measure, tick, timers }) => {
    motion.update({ indexNodes: rows([10, 11, 12, 20]) })
    measure(rects([10, 20]))
    assert.match(page.data.indexRenderNodes[1].indexFoldStyle, /height:0px;opacity:0/)
    measure(rects([10, 11, 12, 20], [68, 52, 91, 80]))
    assert.equal([...timers.values()][0].delay, 16)
    tick()
    assert.match(page.data.indexRenderNodes[2].indexFoldStyle, /height:91px;opacity:1/)
    tick()
    assert.equal(page.data.indexRenderNodes, null)
    assert.ok(page.data.indexNodes.every(row => row.indexEntering === false))
  })
})

test('collapse retains descendants for the exit and removes them after their height reaches zero', () => {
  withMotion([10, 11, 12, 20], ({ page, motion, measure, tick }) => {
    motion.update({ indexNodes: rows([10, 20]) })
    measure(rects([10, 11, 12, 20]))
    assert.deepEqual(page.data.indexNodes.map(row => row.knowledge_point_id), [10, 20])
    assert.deepEqual(page.data.indexRenderNodes.map(row => row.knowledge_point_id), [10, 11, 12, 20])
    measure(rects([10, 11, 12, 20]))
    tick()
    assert.match(page.data.indexRenderNodes[1].indexFoldStyle, /height:0px;opacity:0/)
    assert.equal(page.data.indexRenderNodes[1].indexFoldLeaving, true)
    tick()
    assert.equal(page.data.indexRenderNodes, null)
  })
})

test('rapid reversal preserves the running transition until its new target is ready', () => {
  withMotion([10, 11, 20], ({ page, motion, measure, tick, timers }) => {
    motion.update({ indexNodes: rows([10, 20]) })
    measure(rects([10, 11, 20]))
    measure(rects([10, 11, 20]))
    tick()
    const runningStyle = page.data.indexRenderNodes[1].indexFoldStyle
    const oldCleanup = [...timers.values()][0].callback
    motion.update({ indexNodes: rows([10, 11, 20]) })
    measure(rects([10, 11, 20], [68, 23, 68]))
    assert.equal(page.data.indexRenderNodes[1].indexFoldStyle, runningStyle,
      'a stale bridge measurement must not freeze or rewind the rendered row')
    assert.equal(page.data.indexRenderNodes[1].indexFoldLeaving, undefined)
    oldCleanup()
    assert.ok(page.data.indexRenderNodes)
    measure(rects([10, 11, 20], [68, 78, 68]))
    tick()
    assert.match(page.data.indexRenderNodes[1].indexFoldStyle, /height:78px;opacity:1/)
    tick()
    assert.equal(page.data.indexNodes.length, 3)
  })
})

test('native nextTick starts the measured transition without a fixed frame delay', () => {
  withMotion([10, 20], ({ page, motion, measure, timers }) => {
    let nextFrame
    global.wx.nextTick = callback => { nextFrame = callback }
    motion.update({ indexNodes: rows([10, 11, 20]) })
    measure(rects([10, 20]))
    measure(rects([10, 11, 20], [68, 74, 68]))
    assert.equal(timers.size, 0)
    assert.match(page.data.indexRenderNodes[1].indexFoldStyle, /height:0px/)
    nextFrame()
    assert.match(page.data.indexRenderNodes[1].indexFoldStyle, /height:74px;opacity:1/)
    assert.equal(timers.size, 1)
  })
})

test('a queued native frame is discarded after the fold is cancelled', () => {
  withMotion([10, 20], ({ page, motion, measure, timers }) => {
    let nextFrame
    global.wx.nextTick = callback => { nextFrame = callback }
    motion.update({ indexNodes: rows([10, 11, 20]) })
    measure(rects([10, 20]))
    measure(rects([10, 11, 20]))
    motion.cancel(true)
    nextFrame()
    assert.equal(page.data.indexRenderNodes, null)
    assert.equal(timers.size, 0)
  })
})

test('a stale measurement cannot overwrite a newer fold or search result', () => {
  withMotion([10, 20], ({ page, motion, pending, measure }) => {
    motion.update({ indexNodes: rows([10, 11, 20]) })
    const stale = pending.shift()
    motion.update({ indexNodes: rows([10, 20, 21]) })
    stale([rects([10, 20])])
    assert.equal(page.data.indexRenderNodes, null)
    measure(rects([10, 20]))
    motion.cancel()
    page.setData({ indexNodes: rows([99]), indexRenderNodes: null })
    measure(rects([10, 20, 21]))
    assert.deepEqual(page.data.indexNodes.map(row => row.knowledge_point_id), [99])
  })
})

test('hiding or resizing can settle the logical state while invalidating all scheduled work', () => {
  withMotion([10, 11, 20], ({ page, motion, measure, tick, timers }) => {
    motion.update({ indexNodes: rows([10, 20]) })
    measure(rects([10, 11, 20]))
    measure(rects([10, 11, 20]))
    tick()
    page._pageVisible = false
    motion.cancel(true)
    assert.equal(timers.size, 0)
    assert.equal(page.data.indexRenderNodes, null)
    assert.deepEqual(page.data.indexNodes.map(row => row.knowledge_point_id), [10, 20])
  })
})

test('missing native measurements fall back to usable content', () => {
  withMotion([10], ({ page, motion, measure, timers }) => {
    motion.update({ indexNodes: rows([10, 11]) })
    measure(rects([10]))
    measure([])
    assert.equal(page.data.indexRenderNodes, null)
    assert.equal(page.data.indexNodes.length, 2)
    assert.equal(timers.size, 0)
  })
})

test('the load-more footer collapses with the final page instead of disappearing before rows enter', () => {
  withMotion([10], ({ page, motion, measure, tick }) => {
    page.data.hasMore = true
    motion.update({ indexNodes: rows([10, 11]), hasMore: false })
    measure(rects([10, 0], [68, 60]))
    assert.equal(page.data.indexMoreVisible, true)
    assert.match(page.data.indexMoreStyle, /height:60px/)
    measure(rects([10, 11, 0], [68, 52, 60]))
    tick()
    assert.match(page.data.indexMoreStyle, /height:0px;opacity:0/)
    tick()
    assert.equal(page.data.indexMoreVisible, false)
    assert.equal(page.data.indexMoreStyle, '')
    assert.equal(page.data.hasMore, false)
  })
})

test('a returning load-more footer retargets its running exit without freezing an old measurement', () => {
  withMotion([10], ({ page, motion, measure, tick }) => {
    page.data.hasMore = true
    motion.update({ indexNodes: rows([10, 11]), hasMore: false })
    measure(rects([10, 0], [68, 60]))
    measure(rects([10, 11, 0], [68, 52, 60]))
    tick()
    const runningStyle = page.data.indexMoreStyle
    motion.update({ indexNodes: rows([10]), hasMore: true })
    measure(rects([10, 11, 0], [68, 52, 23]))
    assert.equal(page.data.indexMoreStyle, runningStyle)
    measure(rects([10, 11, 0], [68, 52, 60]))
    tick()
    assert.match(page.data.indexMoreStyle, /height:60px;opacity:1/)
    tick()
    assert.equal(page.data.hasMore, true)
    assert.equal(page.data.indexMoreStyle, '')
  })
})
