const assert = require('node:assert/strict')
const { test } = require('node:test')
const { renderTrendBars } = require('../subpackages/productivity/pomodoro-stats/trend-chart')

function createContext(log) {
  let currentPath = []
  const saved = []
  return {
    globalAlpha: 1,
    save() { saved.push({ globalAlpha: this.globalAlpha, fillStyle: this.fillStyle }) },
    restore() { Object.assign(this, saved.pop()) },
    beginPath() { currentPath = [] },
    closePath() { currentPath.push(['closePath']) },
    moveTo(...args) { currentPath.push(['moveTo', ...args]) },
    lineTo(...args) { currentPath.push(['lineTo', ...args]) },
    quadraticCurveTo(...args) { currentPath.push(['quadraticCurveTo', ...args]) },
    stroke() { log.push({ type: 'stroke', path: currentPath.slice(), color: this.strokeStyle, width: this.lineWidth }) },
    fill() { log.push({ type: 'fill', path: currentPath.slice(), color: this.fillStyle }) },
    clearRect(...args) { log.push({ type: 'clearRect', args }) },
    fillText(text, x, y, maxWidth) {
      log.push({ type: 'text', text, x, y, maxWidth, color: this.fillStyle, alpha: this.globalAlpha })
    },
  }
}

function render(options = {}) {
  const log = []
  const ctx = createContext(log)
  renderTrendBars(ctx, {
    trends: [
      { date: '2026-12-16', duration_sec: 420, _shortDate: '12-16' },
      { date: '2026-12-17', duration_sec: 1800, _shortDate: '12-17' },
      { date: '2026-12-18', duration_sec: 0, _shortDate: '12-18' },
    ],
    rect: { width: 320, height: 224 },
    progress: 1,
    themeMode: 'light',
    selectedDate: '2026-12-17',
    ...options,
  })
  return { ctx, log }
}

function bars(log) {
  return log.filter(item => item.type === 'fill' && ['#688f82', '#087f68', '#6b9386', '#8cceb5'].includes(item.color))
}

function barHeight(bar) {
  const baseY = Math.max(...bar.path.filter(step => step[0] === 'lineTo').map(step => step[2]))
  const top = bar.path.find(step => step[0] === 'quadraticCurveTo')[2]
  return baseY - top
}

test('draws rounded bars, three scaled grid lines, and compact duration labels', () => {
  const { log } = render()
  assert.equal(log[0].type, 'clearRect')
  assert.equal(log.filter(item => item.type === 'stroke' && item.width === 0.5).length, 3)
  assert.equal(bars(log).length, 2)
  assert.ok(bars(log).every(bar => bar.path.filter(step => step[0] === 'quadraticCurveTo').length === 2))
  for (const text of ['0', '15分', '30分', '7分', '30分', '12-16', '12-17', '12-18']) {
    assert.ok(log.some(item => item.type === 'text' && item.text === text), text)
  }
})

test('highlights the actual selected date with a coordinated bar and date background', () => {
  const { log } = render()
  assert.equal(bars(log)[0].color, '#688f82')
  assert.equal(bars(log)[1].color, '#087f68')
  assert.equal(log.filter(item => item.type === 'fill' && item.color === '#e1f2eb').length, 1)
  const selectedLabel = log.find(item => item.type === 'text' && item.text === '12-17')
  assert.equal(selectedLabel.color, '#08715e')
})

test('uses the dark palette for bars and labels', () => {
  const { log } = render({ themeMode: 'dark' })
  assert.deepEqual(bars(log).map(bar => bar.color), ['#6b9386', '#8cceb5'])
  assert.ok(log.some(item => item.type === 'text' && item.text === '12-17' && item.color === '#a0dfc7'))
})

test('zero duration uses a small baseline dash and preserves its selected date', () => {
  const { log } = render({ selectedDate: '2026-12-18' })
  assert.equal(bars(log).some(bar => bar.color === '#087f68'), false)
  assert.ok(log.some(item => item.type === 'stroke' && item.width === 3 && item.color === '#087f68'))
  assert.equal(log.some(item => item.type === 'text' && item.text === '0分'), false)
})

test('legacy trends without full dates highlight the last entry', () => {
  const { log } = render({ trends: [{ duration_sec: 1800, _shortDate: '12-22' }] })
  assert.equal(bars(log)[0].color, '#087f68')
  assert.ok(log.some(item => item.type === 'text' && item.text === '12-22'))
})

test('a date outside the last seven days does not falsely highlight today', () => {
  const { log } = render({ selectedDate: '2026-11-01' })
  assert.ok(bars(log).every(bar => bar.color === '#688f82'))
  assert.equal(log.some(item => item.type === 'fill' && item.color === '#e1f2eb'), false)
})

test('grows bars proportionally and fades labels before the final frame', () => {
  const half = render({ progress: 0.75 })
  const full = render({ progress: 1 })
  assert.ok(Math.abs(barHeight(bars(half.log)[1]) / barHeight(bars(full.log)[1]) - 0.75) < 1e-10)
  assert.equal(half.log.find(item => item.type === 'text' && item.text === '30分' && item.maxWidth).alpha, 0.5)
  assert.equal(half.ctx.globalAlpha, 1)
})

test('clamps progress and keeps geometry finite for malformed duration values', () => {
  const hidden = render({ progress: -1 })
  assert.equal(bars(hidden.log).length, 0)
  assert.deepEqual(bars(render({ progress: 2 }).log), bars(render({ progress: 1 }).log))
  const { log } = render({ trends: [
    { duration_sec: -20 }, { duration_sec: Infinity }, { duration_sec: 'bad' }, { duration_sec: '600' },
  ] })
  assert.equal(bars(log).length, 1)
  for (const item of log) {
    for (const step of item.path || []) assert.ok(step.slice(1).every(Number.isFinite))
  }
})

test('supports seconds and multi-hour sessions without negative or overlapping columns', () => {
  for (const duration of [10, 59, 3600, 86340]) {
    const { log } = render({
      rect: { width: 256, height: 200 },
      trends: Array.from({ length: 7 }, (_, index) => ({ duration_sec: duration, _shortDate: '12-' + (16 + index) })),
    })
    assert.equal(bars(log).length, 7)
    assert.ok(bars(log).every(bar => barHeight(bar) > 0 && barHeight(bar) <= 116))
    assert.ok(log.filter(item => item.type === 'text' && item.maxWidth).every(item => item.maxWidth > 0))
  }
})

test('clears stale pixels when an empty trend array arrives', () => {
  const { log } = render({ trends: [] })
  assert.deepEqual(log, [{ type: 'clearRect', args: [0, 0, 320, 224] }])
})

test('ignores a missing context or invalid canvas dimensions', () => {
  for (const rect of [null, { width: 0, height: 100 }, { width: 100, height: 0 }]) {
    assert.deepEqual(render({ rect }).log, [])
  }
  assert.doesNotThrow(() => renderTrendBars(null, { trends: [], rect: null }))
})
