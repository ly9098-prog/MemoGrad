const round = value => Math.round(value * 1000) / 1000
const clamp = value => Math.max(0, Math.min(1, Number(value) || 0))

function smoothSegments(points) {
  if (points.length < 2) return []
  const slopes = points.slice(1).map((point, index) =>
    (point.y - points[index].y) / (point.x - points[index].x))
  const tangents = points.map((point, index) => {
    if (index === 0) return slopes[0]
    if (index === points.length - 1) return slopes[index - 1]
    const before = slopes[index - 1]
    const after = slopes[index]
    if (before * after <= 0) return 0
    const left = point.x - points[index - 1].x
    const right = points[index + 1].x - point.x
    const firstWeight = 2 * right + left
    const secondWeight = right + 2 * left
    return (firstWeight + secondWeight) / (firstWeight / before + secondWeight / after)
  })
  return points.slice(1).map((end, index) => {
    const start = points[index]
    const third = (end.x - start.x) / 3
    return { start, end,
      first: { x: start.x + third, y: start.y + third * tangents[index] },
      second: { x: end.x - third, y: end.y - third * tangents[index + 1] } }
  })
}

function curvePath(points) {
  const position = point => `${round(point.x)} ${round(point.y)}`
  return `M${position(points[0])}` + smoothSegments(points).map(segment =>
    `C${position(segment.first)} ${position(segment.second)} ${position(segment.end)}`).join('')
}

function buildAccuracyPlot(plot, trend, width, height) {
  const points = trend.points
  if (!points.length) return
  const x = index => points.length === 1 ? width / 2 : width * index / (points.length - 1)
  plot.ticks = [0, 25, 50, 75, 100].map(value => ({ label: value + '%', bottom: value }))
  const intervals = Math.max(0, Math.min(points.length - 1, 6, Math.floor(width / 38)))
  for (let index = 0; index <= intervals; index++) {
    const day = intervals ? Math.round(index * (points.length - 1) / intervals) : 0
    plot.labels.push({ x: round(x(day)), text: points[day].shortDate })
  }
  const active = points.map((point, index) => point.questions > 0
    ? { x: x(index), y: height * (1 - clamp(point.accuracy)), index } : null)
  const parts = accuracyPaths(active, height)
  if (trend.previousTotalQuestions > 0 && trend.previousActiveDays > 0 && Number.isFinite(trend.previousAvgAccuracy)) {
    const mean = clamp(trend.previousAvgAccuracy)
    const y = round(height * (1 - mean))
    parts.push(`<path d="M0 ${y}H${round(width)}" fill="none" stroke="#9aaea6" stroke-width="1" stroke-dasharray="4 4"/>`)
    plot.reference = { label: `上期均值 ${trend.previousAvgAccuracyPct}%`,
      top: round(Math.max(0, Math.min(height - 16, y - 18))) }
  }
  const last = active.filter(Boolean).pop()
  if (last) plot.dots.push({ id: 'latest', x: round(last.x), y: round(height - last.y), latest: true })
  plot.imageWidth = round(width + 6)
  plot.imageHeight = round(height + 6)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${plot.imageWidth}" height="${plot.imageHeight}" viewBox="-3 -3 ${plot.imageWidth} ${plot.imageHeight}"><defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2aaa7f" stop-opacity=".2"/><stop offset="1" stop-color="#2aaa7f" stop-opacity=".015"/></linearGradient></defs>${parts.join('')}</svg>`
  plot.image = 'data:image/svg+xml,' + encodeURIComponent(svg)
}

function accuracyPaths(active, height) {
  const parts = []
  let run = []
  let last = null
  const flush = () => {
    if (run.length > 1) {
      const path = curvePath(run)
      parts.push(`<path d="${path}L${round(run[run.length - 1].x)} ${height}L${round(run[0].x)} ${height}Z" fill="url(#area)"/>`)
      parts.push(`<path d="${path}" fill="none" stroke="#1c805e" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`)
    }
    run = []
  }
  active.forEach(point => {
    if (!point) return flush()
    if (last && point.index > last.index + 1) {
      parts.push(`<path d="M${round(last.x)} ${round(last.y)}L${round(point.x)} ${round(point.y)}" fill="none" stroke="rgba(28,128,94,0.38)" stroke-width="1.3" stroke-dasharray="3 3"/>`)
    }
    run.push(point)
    last = point
  })
  flush()
  return parts
}

module.exports = { buildAccuracyPlot, smoothSegments }
