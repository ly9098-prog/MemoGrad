// Layout only: render all primitives in the page stacking context.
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
    })
  }
  return grouped
}

const round = n => Math.round(n * 100) / 100

function accuracyPlot(plot, points, previous, width, height) {
  const step = width / Math.max(1, points.length - 1)
  const x = i => points.length === 1 ? width / 2 : round(step * i)
  plot.ticks = [0, 25, 50, 75, 100].map(value => ({ label: value + '%', bottom: value }))
  const intervals = Math.min(points.length - 1, 6, Math.floor(width / 38))
  for (let i = 0; i <= intervals; i++) {
    const index = intervals ? Math.round(i * (points.length - 1) / intervals) : 0
    plot.labels.push({ x: x(index), text: points[index].shortDate })
  }
  function series(list, prior) {
    let last = null
    const active = list.map((p, i) => p.questions > 0
      ? { x: x(i), id: (prior ? 'p' : 'c') + i, y: round(height * Math.max(0, Math.min(1, p.accuracy || 0))), prior }
      : null)
    active.forEach((point, i) => {
      if (!point) return
      last = point
      const next = active[i + 1]
      if ((!prior && points.length <= 7) || (!active[i - 1] && !next)) plot.dots.push(point)
      if (!next) return // An inactive day breaks both the line and its fill.
      const dx = next.x - point.x
      const dy = point.y - next.y
      plot.lines.push({ ...point, length: round(Math.hypot(dx, dy)), angle: round(Math.atan2(dy, dx) * 180 / Math.PI) })
      if (!prior) plot.fills.push({ x: point.x, width: dx, left: height - point.y, right: height - next.y })
    })
    if (!prior && last) {
      last.latest = true
      if (!plot.dots.includes(last)) plot.dots.push(last)
    }
  }
  series(previous.slice(0, points.length), true)
  series(points, false)
}

function questionsPlot(plot, trend, width, height) {
  const groups = _groupTrendQuestions(trend.points, trend.previousPoints, trend.questionGroupDays)
  const prior = groups.some(g => g.previousQuestions > 0)
  const scale = niceScale(Math.max(...groups.map(g => Math.max(g.questions, g.correct, g.previousQuestions))))
  for (let i = 0; i <= 3; i++) {
    const value = scale.step * i
    plot.ticks.push({ label: formatAxisValue(value), bottom: round(100 * value / scale.max) })
  }
  const band = width / groups.length
  const gap = Math.min(4, band * .08)
  const barWidth = Math.min(14, (band * .8 - gap * (prior ? 2 : 1)) / (prior ? 3 : 2))
  groups.forEach((group, i) => {
    const center = band * (i + .5)
    const keys = prior ? ['correct', 'questions', 'previousQuestions'] : ['correct', 'questions']
    keys.forEach((key, j) => {
      if (!group[key]) return
      const x = center + (j - (keys.length - 1) / 2) * (barWidth + gap)
      plot.bars.push({ key, x: round(x - barWidth / 2), width: round(barWidth), height: Math.max(2, round(group[key] / scale.max * height)) })
    })
    if ((groups.length - 1 - i) % Math.ceil(39 / band) === 0) plot.labels.push({ x: round(center), text: group.shortDate })
  })
}

function buildTrendPlot(trend, metric, width, height) {
  const plot = { ticks: [], labels: [], lines: [], dots: [], fills: [], bars: [] }
  if (metric === 'questions') questionsPlot(plot, trend, width, height)
  else accuracyPlot(plot, trend.points, trend.previousPoints, width, height)
  return plot
}

module.exports = { buildTrendPlot }
