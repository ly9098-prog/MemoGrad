const { animatePieFrames } = require('./pie-animation-controller')

function createStartAnimationsController(options) {
  return {
    start(reqId) {
      const isCurrent = () => options.isAlive() && options.isVisible() &&
        reqId === options.getRequestId() && options.getChartMode() === 'pie'
      if (!isCurrent()) return
      const duration = options.getRawTodayDurationSec()
      options.setData(options.getDurationDisplayPatch(options.formatMin(duration), { reveal: true }))
      if (!options.getSubjectCount()) return
      options.setAnimActive(true)
      options.setFinalDrawn(false)
      options.incrementPieLabelToken()
      animatePieFrames(options, () => isCurrent() && options.getAnimActive(), options.setRafId, () => {
        options.setFinalDrawn(true)
        options.setAnimActive(false)
      })
    },
  }
}

module.exports = { createStartAnimationsController }
