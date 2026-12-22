const { changedFields } = require('./stats-view-patch')

function createDeferredHistoryController(options) {
  const buildPending = (reqId, dateSeq, selectedDate, sessions, total) => ({
    reqId,
    dateSeq,
    selectedDate,
    sessions: Array.isArray(sessions) ? sessions : [],
    total: Number(total) || 0,
  })

  return {
    cancel(clearPending) {
      if (options.getTimer()) {
        options.clearTimeout(options.getTimer())
        options.setTimer(null)
      }
      if (clearPending) options.setPending(null)
    },
    queue(reqId, dateSeq, selectedDate, sessions, total) {
      this.cancel(true)
      const pending = buildPending(reqId, dateSeq, selectedDate, sessions, total)
      options.setPending(pending)
      const commit = result => {
        if (options.getPending() !== pending) return
        options.setTimer(null)
        options.setPending(null)
        if (!options.isAlive() || !options.isVisible() || reqId !== options.getRequestId() ||
            dateSeq !== options.getDateRequestSeq() || selectedDate !== options.getSelectedDate()) return
        const items = Array.isArray(result && result.items) ? result.items : []
        const patch = changedFields(options.getCurrentData(), {
          history: items.slice(0, 20).map(options.formatSession),
          historyTotal: Number(result && result.total) || 0,
          historyReady: true,
          historyError: !result || !!result.historyError,
        })
        if (Object.keys(patch).length) options.setData(patch)
      }
      if (sessions && typeof sessions.then === 'function') {
        sessions.then(commit)
      } else {
        options.setTimer(options.setTimeout(() => commit({ items: pending.sessions, total: pending.total }), 0))
      }
    },
  }
}

module.exports = {
  createDeferredHistoryController,
}
