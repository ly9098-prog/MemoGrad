const { easeOutCubic } = require('./view-helpers')
const RISE_MS = 180

// Keep ordinary charts readable from the first paint. For dense charts the
// legend is already visible, so stagger the extra text work after the rise.
function animatePieFrames(options, isCurrent, setFrame, finish) {
  const inlineLabels = options.getSubjectCount() <= 9
  const node = options.getPieCanvasNode()
  const raf = node && node.requestAnimationFrame
    ? callback => node.requestAnimationFrame(callback)
    : callback => options.setTimeout(callback, 16)
  const start = options.now()
  options.renderPie(0, inlineLabels)
  const tick = () => {
    if (!isCurrent()) return
    const elapsed = Math.max(0, options.now() - start)
    if (elapsed >= RISE_MS) {
      options.renderPie(1, inlineLabels)
      setFrame(null)
      finish()
      if (!inlineLabels) options.revealPieLabelsIncrementally()
      return
    }
    options.renderPie(easeOutCubic(elapsed / RISE_MS), inlineLabels)
    setFrame(raf(tick))
  }
  setFrame(raf(tick))
}

function createPieAnimationController(options) {
  return {
    animate() {
      if (!options.getPieCtx() || !options.getPieRect() || !options.getSubjectCount() ||
          !options.isAlive() || !options.isVisible() || options.getChartMode() !== 'pie') return
      options.incrementPieAnimationToken()
      options.incrementPieLabelToken()
      options.setPieDateRafId(null)
      // Filter/date updates keep the existing extrusion. The loading opacity
      // transition provides feedback while the first-entry rise stays separate.
      const inlineLabels = options.getSubjectCount() <= 9
      options.renderPie(1, inlineLabels)
      if (!inlineLabels) options.revealPieLabelsIncrementally()
    },
  }
}

module.exports = { createPieAnimationController, animatePieFrames }
