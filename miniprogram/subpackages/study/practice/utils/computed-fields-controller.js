function modeLabel(mode) {
  var map = { random: '随机挑战', sequential: '顺序推进', smart: '智能推荐' }
  return map[mode] || mode || ''
}

// The gauge is a diagram of the supported count stops, not practice progress.
var countStops = [
  { count: 5, minutes: 10, ratio: 0.14, rulerLeft: 12.5 },
  { count: 10, minutes: 20, ratio: 0.36, rulerLeft: 37.5 },
  { count: 20, minutes: 40, ratio: 0.66, rulerLeft: 62.5 },
  { count: 30, minutes: 60, ratio: 0.96, rulerLeft: 87.5 },
]
var countOptions = countStops.map(function (stop) {
  var angle = Math.PI * (stop.ratio - 1)
  return Object.assign({}, stop, {
    gaugeLeft: ((150 + 138 * Math.cos(angle)) / 300 * 100).toFixed(3),
    gaugeTop: ((150 + 138 * Math.sin(angle)) / 185 * 100).toFixed(3),
  })
})
var rulerTicks = []
for (var tick = 0; tick < 37; tick++) {
  rulerTicks.push({ index: tick, major: tick % 12 === 0, mid: tick % 6 === 0 })
}

function gaugeImage(stop) {
  var ticks = ''
  for (var i = 0; i <= 48; i++) {
    var angle = -Math.PI + i / 48 * Math.PI
    var major = i % 12 === 0
    var inner = major ? 115 : 117
    var outer = major ? 124 : 122
    ticks += '<line x1="' + (150 + inner * Math.cos(angle)).toFixed(2) +
      '" y1="' + (150 + inner * Math.sin(angle)).toFixed(2) +
      '" x2="' + (150 + outer * Math.cos(angle)).toFixed(2) +
      '" y2="' + (150 + outer * Math.sin(angle)).toFixed(2) +
      '" stroke="white" stroke-opacity="' + (major ? '0.65' : '0.32') +
      '" stroke-width="' + (major ? '1.6' : '1') + '" stroke-linecap="round"/>'
  }
  var path = 'M50 150 A100 100 0 0 1 250 150'
  var progress = ''
  if (stop) {
    var pointerAngle = Math.PI * (stop.ratio - 1)
    progress = '<path d="' + path + '" fill="none" stroke="#64C48E" stroke-width="14"' +
      ' stroke-linecap="round" stroke-dasharray="' + Math.PI * 100 +
      '" stroke-dashoffset="' + Math.PI * 100 * (1 - stop.ratio) + '"/>' +
      '<circle cx="' + (150 + 100 * Math.cos(pointerAngle)).toFixed(2) +
      '" cy="' + (150 + 100 * Math.sin(pointerAngle)).toFixed(2) +
      '" r="8" fill="#64C48E" stroke="white" stroke-width="3"/>'
  }
  return 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 185">' + ticks +
    '<path d="' + path + '" fill="none" stroke="white" stroke-opacity="0.16"' +
    ' stroke-width="14" stroke-linecap="round"/>' + progress + '</svg>'
  )
}

// Cache the four diagrams and neutral automatic-count state instead of rebuilding
// SVG on every answer/progress update that shares this computed-fields controller.
var gaugeImages = { auto: gaugeImage(null) }
countStops.forEach(function (stop) { gaugeImages[stop.count] = gaugeImage(stop) })

function createComputedFieldsController(options) {
  var lastGaugeKey
  return {
    modeLabel,

    update(extras) {
      var data = {}
      data.selectedModeLabel = modeLabel(options.getSelectedMode())
      var count = Number(options.getCount() || 5)
      var minutesMap = { 5: 10, 10: 20, 20: 40 }
      data.countDisplay = count < 10 ? ('0' + count) : String(count)
      data.estimatedMinutes = minutesMap[count] || Math.max(5, count * 2)
      var gaugeKey = options.getSelectedMode() === 'sequential' ? 'auto' : count
      if (lastGaugeKey === undefined) {
        data.setupCountOptions = countOptions
        data.setupRulerTicks = rulerTicks
      }
      if (lastGaugeKey !== gaugeKey) {
        var stop = countStops.filter(function (item) { return item.count === count })[0]
        data.setupGaugeImage = gaugeImages[gaugeKey] || gaugeImages.auto
        data.setupRulerLeft = stop ? stop.rulerLeft : 12.5
        lastGaugeKey = gaugeKey
      }
      var total = options.getTotalQuestions() || 0
      var answered = options.getAnsweredCount() || 0
      data.progressPercent = total > 0 ? Math.round(answered / total * 100) : 0
      if (extras) Object.assign(data, extras)
      options.setData(data)
    },
  }
}

module.exports = {
  createComputedFieldsController,
  modeLabel,
}
