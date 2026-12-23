function createLoadCommitController(options) {
  const renderPieAfterCommit = context => renderPieAfterCommitImpl(options, context)
  return {
    commit: (viewState, context) => commitImpl(options, renderPieAfterCommit, viewState, context),
  }
}

function renderPieAfterCommitImpl(options, context) {
  options.initCanvases(() => {
    if (!options.isAlive() || !options.isVisible() || options.getChartMode() !== 'pie') return
    if (context.reqId !== options.getRequestId() || context.dateSeq !== options.getDateRequestSeq()) return
    if (context.willAnimate) options.startAnimations(context.reqId)
    else options.renderPie(1, true)
  })
}

function commitImpl(options, renderPieAfterCommit, viewState, context) {
  options.setDisplayTodayDurationSec(viewState.selectedDurationSec)
  options.setDaySubjectsRaw(viewState.subjectBreakdown)
  options.setRawTodayDuration(viewState.selectedDurationSec)
  options.setRawWeekDuration(context.weekDurationSec)
  const onCommitted = () => commitCallback(options, renderPieAfterCommit, viewState, context)
  if (Object.keys(viewState.dataPatch).length) options.setData(viewState.dataPatch, onCommitted)
  else onCommitted()
}

function commitCallback(options, renderPieAfterCommit, viewState, context) {
  if (!options.isAlive() || !options.isVisible() ||
      context.reqId !== options.getRequestId() || context.dateSeq !== options.getDateRequestSeq()) return
  const pending = context.effectiveHistory && context.effectiveHistory.pending
  if (pending || context.willAnimate) {
    options.queueDeferredHistory(
      context.reqId, context.dateSeq, context.effectiveDate, pending || viewState.daySessions,
      context.historyTotal || (context.effectiveHistory && context.effectiveHistory.total) || 0
    )
  }
  const cumulativeStartDate = options.getCumulativeStartDate()
  if (options.isCumulativeCustomized() && cumulativeStartDate) {
    options.refreshCumulativeSummary(cumulativeStartDate, true)
  }
  if (!context.displayDaySubjects) {
    // Week/month/custom distributions follow the new daily anchor.
    options.loadDistributionForPeriod(options.getDistributionPeriod(), !context.willAnimate && !viewState.background)
  }
  if (options.getChartMode() === 'bar' && options.isBarMounted() && !viewState.skipTrend) {
    // This branch can only run after the user has explicitly mounted the bar.
    options.initTrendCanvas(() => options.renderTrendBars(1))
  } else if (context.displayDaySubjects && options.getChartMode() === 'pie' && !viewState.skipPie) {
    renderPieAfterCommit(context)
  }
}

module.exports = {
  createLoadCommitController,
}
