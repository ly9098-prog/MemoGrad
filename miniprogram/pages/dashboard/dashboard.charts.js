/**
 * Dashboard chart drawing utilities.
 * All canvas operations centralized here for consistency and DPR support.
 */

/**
 * Get canvas 2d context safely, checking node existence.
 * Returns null if canvas not found.
 */
function getCtx(canvasId, pageThis) {
  try {
    const ctx = wx.createCanvasContext(canvasId, pageThis)
    return ctx
  } catch (e) {
    console.warn('[charts] createCanvasContext failed:', canvasId, e)
    return null
  }
}

/**
 * Get canvas dimensions via SelectorQuery.
 */
function getCanvasRect(canvasId, pageThis) {
  return new Promise(resolve => {
    const query = wx.createSelectorQuery().in(pageThis)
    query.select('#' + canvasId).boundingClientRect(rect => {
      resolve(rect)
    }).exec()
  })
}

// ──────────────────────────────────────────────
// Trend chart (bars + accuracy line)
// ──────────────────────────────────────────────
const formatAxisValue = value => {
  const n = Math.max(0, Number(value) || 0)
  if (n >= 10000) return (n / 10000).toFixed(n % 10000 === 0 ? 0 : 1) + 'w'
  if (n >= 1000) return (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1) + 'k'
  return String(Math.round(n))
}

const niceScale = maxValue => {
  const rawMax = Math.max(1, Number(maxValue) || 0)
  const roughStep = rawMax / 3
  const exponent = Math.floor(Math.log10(Math.max(roughStep, 0.0001)))
  const power = Math.pow(10, exponent)
  const fraction = roughStep / power
  let niceFraction = 1
  if (fraction <= 1) niceFraction = 1
  else if (fraction <= 2) niceFraction = 2
  else if (fraction <= 5) niceFraction = 5
  else niceFraction = 10
  const step = Math.max(1, niceFraction * power)
  return {
    step,
    max: Math.max(step * 3, Math.ceil(rawMax / step) * step),
  }
}

const drawTopRoundedBar = (ctx, x, y, width, height, radius, fillStyle) => {
  if (height <= 0 || width <= 0) return
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  ctx.beginPath()
  ctx.moveTo(x, y + height)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  ctx.lineTo(x + width, y + height)
  ctx.closePath()
  ctx.setFillStyle(fillStyle)
  ctx.fill()
}

function _groupTrendQuestions(points, previousPoints, bucketSize) {
  const grouped = []
  for (let startIndex = 0; startIndex < points.length; startIndex += bucketSize) {
    const currentSlice = points.slice(startIndex, startIndex + bucketSize)
    const previousSlice = previousPoints.slice(startIndex, startIndex + bucketSize)
    const lastPoint = currentSlice[currentSlice.length - 1] || {}
    grouped.push({
      shortDate: lastPoint.shortDate || '',
      questions: currentSlice.reduce((sum, item) => sum + (item.questions || 0), 0),
      correct: currentSlice.reduce((sum, item) => sum + (item.correct || 0), 0),
      previousQuestions: previousSlice.reduce((sum, item) => sum + (item.questions || 0), 0),
      hasPrevious: previousSlice.length > 0,
    })
  }
  return grouped
}

function _drawQuestionsYAxis(ctx, w, h, scale) {
  const pad = { l: 38, r: 8, t: 12, b: 34 }
  const plotW = Math.max(1, w - pad.l - pad.r)
  const plotH = Math.max(1, h - pad.t - pad.b)
  const baselineY = pad.t + plotH
  const tickCount = 3
  ctx.setFontSize(11)
  ctx.setTextAlign('right')
  ctx.setTextBaseline('middle')
  for (let tick = 0; tick <= tickCount; tick++) {
    const value = scale.step * tick
    const ratio = value / scale.max
    const y = baselineY - ratio * plotH
    ctx.setStrokeStyle(tick === 0 ? '#cedfd7' : '#e6efeb')
    ctx.setLineWidth(1)
    ctx.beginPath()
    ctx.moveTo(pad.l, y)
    ctx.lineTo(w - pad.r, y)
    ctx.stroke()
    ctx.setFillStyle('#657e74')
    ctx.fillText(formatAxisValue(value), pad.l - 8, y)
  }
  return { pad, plotW, plotH, baselineY }
}

function _drawQuestionsBars(ctx, w, grouped, hasPrevious, scale, layout) {
  const { pad, plotW, plotH, baselineY } = layout
  const bandW = plotW / Math.max(grouped.length, 1)
  const labelStep = Math.ceil(39 / bandW)
  const seriesCount = hasPrevious ? 3 : 2
  const gap = Math.max(2.5, Math.min(4.5, bandW * 0.075))
  const desiredGroupW = Math.min(bandW * 0.72, 48)
  const barW = Math.max(5, Math.min(14, (desiredGroupW - gap * (seriesCount - 1)) / seriesCount))
  const groupW = barW * seriesCount + gap * (seriesCount - 1)
  grouped.forEach((item, i) => {
    const centerX = pad.l + bandW * (i + 0.5)
    const series = [
      { value: item.correct || 0, color: '#21846c' },
      { value: item.questions || 0, color: '#89bfae' },
    ]
    if (hasPrevious) {
      series.push({ value: item.hasPrevious ? (item.previousQuestions || 0) : 0, color: '#d5dfda' })
    }
    const startX = centerX - groupW / 2
    series.forEach((entry, seriesIndex) => {
      const barHeight = entry.value > 0 ? Math.max(2, entry.value / scale.max * plotH) : 0
      const x = startX + seriesIndex * (barW + gap)
      const y = baselineY - barHeight
      drawTopRoundedBar(ctx, x, y, barW, barHeight, Math.min(3, barW * 0.26), entry.color)
    })
    if ((grouped.length - 1 - i) % labelStep !== 0) return
    ctx.setFillStyle('#657e74')
    ctx.setFontSize(11)
    ctx.setTextAlign('center')
    ctx.setTextBaseline('alphabetic')
    ctx.fillText(item.shortDate || '', centerX, baselineY + 23)
  })
}

function drawTrendQuestionsChart(ctx, w, h, points, previousPoints, groupDays) {
  const grouped = _groupTrendQuestions(points, previousPoints, groupDays)
  const hasPrevious = grouped.some(item => item.previousQuestions > 0)
  const values = []
  grouped.forEach(item => {
    values.push(item.correct || 0, item.questions || 0)
    if (item.hasPrevious) values.push(item.previousQuestions || 0)
  })
  const scale = niceScale(Math.max.apply(Math, [1].concat(values)))
  const layout = _drawQuestionsYAxis(ctx, w, h, scale)
  _drawQuestionsBars(ctx, w, grouped, hasPrevious, scale, layout)
}

function drawAccuracyPoint(ctx, point, color, radius) {
  ctx.beginPath()
  ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
  ctx.setFillStyle(color)
  ctx.fill()
  ctx.setStrokeStyle('#fff')
  ctx.setLineWidth(1.5)
  ctx.stroke()
}

// Keep gaps between study days. A day without attempts has no accuracy.
function drawAccuracySeries(ctx, points, baseline, previous) {
  const color = previous ? '#9bafa6' : '#16745c'
  const gradient = ctx.createLinearGradient(0, 0, 0, baseline)
  gradient.addColorStop(0, 'rgba(42, 170, 127, .23)')
  gradient.addColorStop(1, 'rgba(42, 170, 127, .01)')
  const isolated = []
  if (previous && ctx.setLineDash) ctx.setLineDash([5, 4], 0)
  for (let start = 0; start < points.length; start++) {
    if (!points[start]) continue
    let end = start
    while (points[end + 1]) end++
    if (start === end) {
      isolated.push(points[start])
      continue
    }
    ctx.beginPath()
    ctx.moveTo(points[start].x, points[start].y)
    for (let i = start + 1; i <= end; i++) ctx.lineTo(points[i].x, points[i].y)
    ctx.setStrokeStyle(color)
    ctx.setLineWidth(previous ? 1.5 : 2.5)
    ctx.stroke()
    if (!previous) {
      ctx.lineTo(points[end].x, baseline)
      ctx.lineTo(points[start].x, baseline)
      ctx.closePath()
      ctx.setFillStyle(gradient)
      ctx.fill()
    }
    start = end
  }
  if (previous && ctx.setLineDash) ctx.setLineDash([], 0)
  const active = points.filter(Boolean)
  const markers = !previous && points.length <= 7 ? active : isolated
  markers.forEach(point => drawAccuracyPoint(ctx, point, color, 3.5))
  if (!previous && active.length) drawAccuracyPoint(ctx, active[active.length - 1], color, 4.5)
}

function drawTrendAccuracyChart(ctx, w, h, points, previousPoints) {
  const left = 38
  const right = w - 18
  const baseline = h - 30
  const yFor = value => baseline - Math.max(0, Math.min(1, value)) * (baseline - 16)
  const xFor = i => points.length === 1 ? (right + left) / 2 : left + (right - left) * i / (points.length - 1)
  ctx.setStrokeStyle('#e1ebe6')
  ctx.setLineWidth(1)
  ctx.setFontSize(11)
  ctx.setTextAlign('left')
  ctx.setTextBaseline('middle')
  ctx.setFillStyle('#657e74')
  for (const pct of [100, 75, 50, 25, 0]) {
    const y = yFor(pct / 100)
    ctx.beginPath()
    ctx.moveTo(left, y)
    ctx.lineTo(right, y)
    ctx.stroke()
    ctx.fillText(pct + '%', 0, y)
  }
  const intervals = Math.min(points.length - 1, 6, Math.floor((right - left) / 38))
  ctx.setTextAlign('center')
  for (let label = 0; label <= intervals; label++) {
    const index = intervals ? Math.round(label * (points.length - 1) / intervals) : 0
    ctx.fillText(points[index].shortDate || '', xFor(index), baseline + 20)
  }
  const toPoint = (point, index) => point.questions > 0
    ? { x: xFor(index), y: yFor(point.accuracy || 0) }
    : null
  if (previousPoints.length) drawAccuracySeries(ctx, previousPoints.slice(0, points.length).map(toPoint), baseline, true)
  drawAccuracySeries(ctx, points.map(toPoint), baseline, false)
}

function drawTrendChart(canvasId, pageThis, points, options) {
  if (!points || !points.length) return
  const opts = options || {}
  const metric = opts.metric === 'questions' ? 'questions' : 'accuracy'
  const previousPoints = Array.isArray(opts.previousPoints) ? opts.previousPoints : []
  getCanvasRect(canvasId, pageThis).then(rect => {
    if (opts.isCurrent && !opts.isCurrent()) return
    if (!rect || !rect.width || !rect.height) return
    const ctx = getCtx(canvasId, pageThis)
    if (!ctx) return
    const w = rect.width
    const h = rect.height
    ctx.clearRect(0, 0, w, h)
    if (metric === 'questions') {
      drawTrendQuestionsChart(ctx, w, h, points, previousPoints, opts.questionGroupDays || 1)
    } else {
      drawTrendAccuracyChart(ctx, w, h, points, previousPoints)
    }
    ctx.draw(false, opts.onDrawn)
  })
}

module.exports = {
  drawTrendChart,
}
