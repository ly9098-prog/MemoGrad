// Page capability assembly for miniprogram/subpackages/study/practice-result/index.js.
// Assemble live page ports here; the page keeps lazy controller memoisation.

const { normalizePercent } = require('./format-helpers')

function buildTrendLoadPageCapabilities(page, deps) {
  return {
    isLoadCurrent: id => page._isDashboardLoadCurrent(id),
    setData: patch => {
      page.setData(patch)
      if (typeof page._syncReportView === 'function') page._syncReportView()
    },
    requestTrends: () => page.requestApi('/api/v1/stats/trends', { days: 7 }),
    normalizePercent,
  }
}

module.exports = {
  buildTrendLoadPageCapabilities,
}
