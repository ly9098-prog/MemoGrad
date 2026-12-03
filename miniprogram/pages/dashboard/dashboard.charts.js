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
  const step = niceFraction * power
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

const sampledLabel = (list, i) => {
  if (list.length <= 7) return true
  const every = Math.ceil(list.length / 6)
  return i === 0 || i === list.length - 1 || i % every === 0
}

function _groupTrendQuestions(points, previousPoints) {
  // Keep the reference chart's generous spacing on 30/90-day ranges by
  // grouping daily data into at most seven visual columns.
  const maxGroups = 7
  const bucketSize = points.length > maxGroups ? Math.ceil(points.length / maxGroups) : 1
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
  ctx.setFontSize(9)
  ctx.setTextAlign('right')
  ctx.setTextBaseline('middle')
  for (let tick = 0; tick <= tickCount; tick++) {
    const value = scale.step * tick
    const ratio = value / scale.max
    const y = baselineY - ratio * plotH
    ctx.setStrokeStyle(tick === 0 ? 'rgba(148,163,184,.24)' : 'rgba(148,163,184,.13)')
    ctx.setLineWidth(1)
    ctx.beginPath()
    ctx.moveTo(pad.l, y)
    ctx.lineTo(w - pad.r, y)
    ctx.stroke()
    ctx.setFillStyle('#94a3b8')
    ctx.fillText(formatAxisValue(value), pad.l - 8, y)
  }
  return { pad, plotW, plotH, baselineY }
}

function _drawQuestionsBars(ctx, w, grouped, hasPrevious, scale, layout) {
  const { pad, plotW, plotH, baselineY } = layout
  const bandW = plotW / Math.max(grouped.length, 1)
  const seriesCount = hasPrevious ? 3 : 2
  const gap = Math.max(2.5, Math.min(4.5, bandW * 0.075))
  const desiredGroupW = Math.min(bandW * 0.72, 48)
  const barW = Math.max(5, Math.min(14, (desiredGroupW - gap * (seriesCount - 1)) / seriesCount))
  const groupW = barW * seriesCount + gap * (seriesCount - 1)
  grouped.forEach((item, i) => {
    const centerX = pad.l + bandW * (i + 0.5)
    ctx.setStrokeStyle('rgba(148,163,184,.10)')
    ctx.setLineWidth(1)
    ctx.beginPath()
    ctx.moveTo(centerX, pad.t)
    ctx.lineTo(centerX, baselineY)
    ctx.stroke()
    const series = [
      { value: item.correct || 0, color: '#10b981' },
      { value: item.questions || 0, color: '#94a3b8' },
    ]
    if (hasPrevious) {
      series.push({ value: item.hasPrevious ? (item.previousQuestions || 0) : 0, color: '#dbe2ea' })
    }
    const startX = centerX - groupW / 2
    series.forEach((entry, seriesIndex) => {
      const barHeight = entry.value > 0 ? Math.max(2, entry.value / scale.max * plotH) : 0
      const x = startX + seriesIndex * (barW + gap)
      const y = baselineY - barHeight
      drawTopRoundedBar(ctx, x, y, barW, barHeight, Math.min(3, barW * 0.26), entry.color)
    })
    ctx.setFillStyle('#94a3b8')
    ctx.setFontSize(9)
    ctx.setTextAlign('center')
    ctx.setTextBaseline('alphabetic')
    ctx.fillText(item.shortDate || '', centerX, baselineY + 23)
  })
}

function drawTrendQuestionsChart(ctx, w, h, points, previousPoints) {
  const grouped = _groupTrendQuestions(points, previousPoints)
  const hasPrevious = grouped.some(item => item.hasPrevious)
  const values = []
  grouped.forEach(item => {
    values.push(item.correct || 0, item.questions || 0)
    if (item.hasPrevious) values.push(item.previousQuestions || 0)
  })
  const scale = niceScale(Math.max.apply(Math, [1].concat(values)))
  const layout = _drawQuestionsYAxis(ctx, w, h, scale)
  _drawQuestionsBars(ctx, w, grouped, hasPrevious, scale, layout)
}

function drawTrendAccuracyChart(ctx, w, h, points, previousPoints) {
  // A1 palette: slate current line, emerald area fill, dashed grey previous.
  const pad = { l: 34, r: 14, t: 16, b: 30 }
  const cw = w - pad.l - pad.r
  const ch = h - pad.t - pad.b
  const count = points.length
  const step = count > 1 ? cw / (count - 1) : cw
  const vmin = 0
  const vmax = 1
  const yFor = value => pad.t + ch - (Math.max(vmin, Math.min(vmax, value)) - vmin) / (vmax - vmin) * ch

  // Grid + percentage labels.
  ctx.setStrokeStyle('rgba(148, 163, 184, 0.18)')
  ctx.setLineWidth(1)
  ctx.setFontSize(9)
  ctx.setTextAlign('left')
  ctx.setTextBaseline('middle')
  ;[1, 0.75, 0.5, 0.25].forEach((value) => {
    const y = yFor(value)
    ctx.beginPath()
    ctx.moveTo(pad.l, y)
    ctx.lineTo(w - pad.r, y)
    ctx.stroke()
    ctx.setFillStyle('#94a3b8')
    ctx.fillText(Math.round(value * 100) + '%', 2, y)
  })

  const toPoint = (p, i) => ({
    x: count > 1 ? pad.l + step * i : pad.l + cw / 2,
    y: yFor(p.accuracy || 0),
  })
  const current = points.map(toPoint)
  const previous = previousPoints.slice(0, count).map(toPoint)

  // Previous period: dashed grey line, no area fill.
  if (previous.length) {
    ctx.beginPath()
    previous.forEach((pt, i) => { if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y) })
    ctx.setStrokeStyle('#cbd5e1')
    ctx.setLineWidth(1.5)
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 4], 0)
    ctx.stroke()
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([], 0)
  }

  // Current period: emerald area fill + slate line.
  if (current.length) {
    ctx.beginPath()
    ctx.moveTo(current[0].x, pad.t + ch)
    current.forEach(pt => ctx.lineTo(pt.x, pt.y))
    ctx.lineTo(current[current.length - 1].x, pad.t + ch)
    ctx.closePath()
    const gradient = ctx.createLinearGradient(0, pad.t, 0, pad.t + ch)
    gradient.addColorStop(0, 'rgba(16, 185, 129, 0.18)')
    gradient.addColorStop(1, 'rgba(16, 185, 129, 0.02)')
    ctx.setFillStyle(gradient)
    ctx.fill()
    ctx.beginPath()
    current.forEach((pt, i) => { if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y) })
    ctx.setStrokeStyle('#0f172a')
    ctx.setLineWidth(2)
    ctx.stroke()
  }

  // Highlight the latest active point with an emerald dot.
  let activeIndex = -1
  for (let i = points.length - 1; i >= 0; i--) {
    if ((points[i].questions || 0) > 0 || (points[i].accuracy || 0) > 0) { activeIndex = i; break }
  }
  if (activeIndex >= 0 && current[activeIndex]) {
    const pt = current[activeIndex]
    ctx.beginPath()
    ctx.setFillStyle('#10b981')
    ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.setStrokeStyle('#ffffff')
    ctx.setLineWidth(2)
    ctx.stroke()
  }

  points.forEach((p, i) => {
    if (!sampledLabel(points, i)) return
    const x = count > 1 ? pad.l + step * i : pad.l + cw / 2
    ctx.setFillStyle('#94a3b8')
    ctx.setFontSize(9)
    ctx.setTextAlign('center')
    ctx.setTextBaseline('alphabetic')
    ctx.fillText(p.shortDate || '', x, pad.t + ch + 20)
  })
}

function drawTrendChart(canvasId, pageThis, points, options) {
  if (!points || !points.length) return
  const opts = options || {}
  const metric = opts.metric === 'questions' ? 'questions' : 'accuracy'
  const previousPoints = Array.isArray(opts.previousPoints) ? opts.previousPoints : []
  getCanvasRect(canvasId, pageThis).then(rect => {
    if (!rect || !rect.width || !rect.height) return
    const ctx = getCtx(canvasId, pageThis)
    if (!ctx) return
    const w = rect.width
    const h = rect.height
    ctx.clearRect(0, 0, w, h)
    if (metric === 'questions') {
      drawTrendQuestionsChart(ctx, w, h, points, previousPoints)
    } else {
      drawTrendAccuracyChart(ctx, w, h, points, previousPoints)
    }
    ctx.draw()
  })
}

module.exports = {
  drawTrendChart,
}
