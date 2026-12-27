function modeLabel(mode) {
  var map = { random: '随机挑战', sequential: '顺序推进', smart: '智能推荐' }
  return map[mode] || mode || ''
}

const countOptions = [5, 10, 20, 30].map(count => ({ count, minutes: count * 2 }))
const rulerTicks = Array.from({ length: 37 }, (_, index) => ({
  index,
  major: index % 12 === 0,
  mid: index % 6 === 0,
}))

function createComputedFieldsController(options) {
  let lastCount
  return {
    modeLabel,

    update(extras) {
      const count = Number(options.getCount() || 5)
      const total = options.getTotalQuestions() || 0
      const answered = options.getAnsweredCount() || 0
      const data = {
        selectedModeLabel: modeLabel(options.getSelectedMode()),
        countDisplay: count < 10 ? '0' + count : String(count),
        estimatedMinutes: Math.max(5, count * 2),
        progressPercent: total > 0 ? Math.round(answered / total * 100) : 0,
      }
      if (lastCount === undefined) {
        data.setupCountOptions = countOptions
        data.setupRulerTicks = rulerTicks
      }
      if (lastCount !== count) {
        // A preset can request an exact count between the four manual stops.
        const index = countOptions.findIndex(item => item.count === count)
        data.setupRulerLeft = index < 0 ? 0 : (index + 0.5) * 100 / countOptions.length
        lastCount = count
      }
      if (extras) Object.assign(data, extras)
      const current = options.getData ? options.getData() : {}
      const patch = Object.fromEntries(Object.entries(data).filter(([key, value]) => current[key] !== value))
      if (Object.keys(patch).length) options.setData(patch)
    },
  }
}

module.exports = {
  createComputedFieldsController,
  modeLabel,
}
