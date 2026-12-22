const { formatMin } = require('./duration-formatter')

const LIGHT_TREND_COLORS = ['#2F6B4F']
const DARK_TREND_COLORS = ['#94D4BF']

function drawGrid(ctx, layout, palette) {
  const { w, padL, padR, padT, chartH } = layout
  for (let i = 0; i <= 3; i++) {
    const y = padT + chartH * (1 - i / 3)
    ctx.beginPath()
    ctx.strokeStyle = palette.grid
    ctx.lineWidth = 0.5
    ctx.moveTo(padL, y)
    ctx.lineTo(w - padR, y)
    ctx.stroke()
  }
}

function drawBaseline(ctx, layout, palette) {
  const { w, padL, padR, padT, chartH } = layout
  ctx.beginPath()
  ctx.strokeStyle = palette.baseline
  ctx.lineWidth = 1
  ctx.moveTo(padL, padT + chartH)
  ctx.lineTo(w - padR, padT + chartH)
  ctx.stroke()
}

function drawTrendBar(ctx, trend, index, options) {
  const { layout, palette, progress, color } = options
  const x = layout.padL + layout.gap * (index + 0.5)
  const baseY = layout.padT + layout.chartH
  const duration = Math.max(0, Number(trend.duration_sec) || 0)
  const height = duration / layout.maxDur * layout.chartH * progress
  const top = baseY - Math.max(2, height)
  ctx.fillStyle = duration ? color : palette.pendingBar
  ctx.fillRect(x - layout.barW / 2, top, layout.barW, Math.max(2, height))
  ctx.fillStyle = palette.dateText
  ctx.font = '11px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(trend._shortDate || '', x, baseY + 20)
  if (duration && progress === 1) {
    ctx.fillStyle = palette.badgeText
    ctx.fillText(formatMin(duration), x, top - 8, layout.gap - 2)
  }
}

function renderTrendBars(ctx, options) {
  const { trends, rect, progress, themeMode, palette } = options
  if (!trends || !trends.length) return
  if (!ctx || !rect || !rect.width) return

  const trendColors = themeMode === 'light' ? LIGHT_TREND_COLORS : DARK_TREND_COLORS
  const w = rect.width
  const h = rect.height
  const padL = 0
  const padR = 0
  const padT = 24
  const padB = 32
  const chartH = h - padT - padB
  const barW = Math.min(32, w / trends.length * 0.5)
  const gap = w / trends.length
  const layout = {
    w,
    padL,
    padR,
    padT,
    chartH,
    barW,
    gap,
    maxDur: Math.max.apply(Math, [1].concat(trends.map(trend => trend.duration_sec || 0))),
  }
  const barOptions = { layout, palette, progress, color: trendColors[0] }

  ctx.clearRect(0, 0, w, h)
  drawGrid(ctx, layout, palette)
  drawBaseline(ctx, layout, palette)
  trends.forEach((trend, index) => drawTrendBar(ctx, trend, index, barOptions))
}

module.exports = {
  DARK_TREND_COLORS,
  LIGHT_TREND_COLORS,
  renderTrendBars,
}
