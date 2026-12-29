const { formatMin } = require('./duration-formatter')

const LIGHT_TREND_COLORS = ['#688f82', '#087f68']
const DARK_TREND_COLORS = ['#6b9386', '#8cceb5']
const LIGHT_STYLE = {
  grid: '#e5ece8', axis: '#65766f', label: '#4c6057',
  selectedFill: '#e1f2eb', selectedText: '#08715e', empty: '#bccdc4',
}
const DARK_STYLE = {
  grid: '#2d3933', axis: '#a6b6b0', label: '#c0d0c9',
  selectedFill: '#293d35', selectedText: '#a0dfc7', empty: '#4a6054',
}

function getDuration(trend) {
  const duration = Number(trend && trend.duration_sec)
  return Number.isFinite(duration) ? Math.max(0, duration) : 0
}

function getScale(maximum) {
  const unit = maximum >= 3600 ? 3600 : maximum >= 60 ? 60 : 1
  const half = Math.max(1, maximum) / unit / 2
  const magnitude = Math.pow(10, Math.floor(Math.log10(half)))
  const step = [1, 1.5, 2, 2.5, 5, 10].find(value => value * magnitude >= half)
  return step * magnitude * unit * 2
}

function formatTick(seconds) {
  if (!seconds) return '0'
  if (seconds >= 3600) return Number((seconds / 3600).toFixed(1)) + '时'
  if (seconds >= 60) return Number((seconds / 60).toFixed(1)) + '分'
  return Number(seconds.toFixed(1)) + '秒'
}

function roundedRect(ctx, x, y, width, height, radius, roundBottom = true) {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  if (roundBottom) {
    ctx.lineTo(x + width, y + height - r)
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
    ctx.lineTo(x + r, y + height)
    ctx.quadraticCurveTo(x, y + height, x, y + height - r)
  } else {
    ctx.lineTo(x + width, y + height)
    ctx.lineTo(x, y + height)
  }
  ctx.closePath()
  ctx.fill()
}

function drawGrid(ctx, layout, style) {
  ctx.font = '10px sans-serif'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  for (let tick = 0; tick <= 2; tick++) {
    const y = layout.baseY - layout.chartH * tick / 2
    ctx.fillStyle = style.axis
    ctx.fillText(formatTick(layout.maximum * tick / 2), layout.left - 10, y)
    ctx.beginPath()
    ctx.strokeStyle = style.grid
    ctx.lineWidth = 0.5
    ctx.moveTo(layout.left, y)
    ctx.lineTo(layout.right, y)
    ctx.stroke()
  }
  ctx.textBaseline = 'alphabetic'
}

function drawTrendBar(ctx, trend, index, options) {
  const { layout, style, colors, progress, selectedIndex } = options
  const selected = index === selectedIndex
  const duration = getDuration(trend)
  const x = layout.left + layout.gap * (index + 0.5)
  const height = duration / layout.maximum * layout.chartH
  const color = colors[selected ? 1 : 0]
  ctx.fillStyle = color
  if (duration && progress > 0) {
    roundedRect(ctx, x - layout.barW / 2, layout.baseY - height * progress, layout.barW, height * progress, 6, false)
  } else if (!duration) {
    ctx.beginPath()
    ctx.strokeStyle = selected ? color : style.empty
    ctx.lineCap = 'round'
    ctx.lineWidth = 3
    ctx.moveTo(x - 4, layout.baseY - 1.5)
    ctx.lineTo(x + 4, layout.baseY - 1.5)
    ctx.stroke()
  }

  ctx.textAlign = 'center'
  ctx.font = selected ? '600 11px sans-serif' : '11px sans-serif'
  if (selected) {
    ctx.fillStyle = style.selectedFill
    roundedRect(ctx, x - layout.gap * 0.46, layout.baseY + 12, layout.gap * 0.92, 26, 8)
  }
  ctx.fillStyle = selected ? style.selectedText : style.axis
  ctx.fillText(trend._shortDate || (trend.date || '').slice(5), x, layout.baseY + 29)

  if (duration) {
    ctx.globalAlpha = Math.max(0, (progress - 0.5) * 2)
    ctx.fillStyle = selected ? style.selectedText : style.label
    const labelY = layout.baseY - height - 9
    const hours = Math.floor(duration / 3600)
    const minutes = Math.floor(duration / 60) % 60
    if (hours && minutes) {
      ctx.fillText(hours + '时', x, labelY - 14, layout.gap - 3)
      ctx.fillText(minutes + '分', x, labelY, layout.gap - 3)
    } else {
      const label = duration < 60 ? Math.floor(duration) + '秒' : formatMin(duration).replace('分钟', '分').replace('时0分', '时')
      ctx.fillText(label, x, labelY, layout.gap - 3)
    }
    ctx.globalAlpha = 1
  }
}

function renderTrendBars(ctx, options) {
  const { trends, rect, themeMode, selectedDate } = options
  if (!ctx || !rect || !(rect.width > 64) || !(rect.height > 80)) return
  const w = rect.width
  const h = rect.height
  ctx.clearRect(0, 0, w, h)
  if (!trends || !trends.length) return

  const light = themeMode === 'light'
  const colors = light ? LIGHT_TREND_COLORS : DARK_TREND_COLORS
  const style = light ? LIGHT_STYLE : DARK_STYLE
  const matchedIndex = trends.findIndex(trend => trend.date && trend.date === selectedDate)
  const selectedIndex = matchedIndex >= 0 ? matchedIndex
    : (trends.some(trend => trend.date) ? -1 : trends.length - 1)
  const maximum = Math.max(1, ...trends.map(getDuration))
  const left = 34
  const right = w - 2
  const gap = (right - left) / trends.length
  const layout = {
    left, right, gap,
    baseY: h - 44,
    chartH: h - 84,
    barW: Math.min(28, gap * 0.52),
    maximum: getScale(maximum),
  }
  const inputProgress = Number(options.progress)
  const progress = Number.isFinite(inputProgress) ? Math.max(0, Math.min(1, inputProgress)) : 1
  ctx.save()
  ctx.globalAlpha = 1
  drawGrid(ctx, layout, style)
  trends.forEach((trend, index) => drawTrendBar(ctx, trend, index, {
    layout, style, colors, progress,
    selectedIndex,
  }))
  ctx.restore()
}

module.exports = {
  renderTrendBars,
}
