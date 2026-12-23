// History has an independent loading state. Settle failures even if the
// summary fails first or the user has already switched dates.
async function requestSummary(api, endpoint, date, viewingToday) {
  const summary = api.get(endpoint, viewingToday ? {} : { date })
  let ready
  const pending = api.get('/pomodoro/history', { page: 1, page_size: 20, date })
    .then(result => {
      ready = result
      return result
    }, () => ({ historyError: true }))
  return [await summary, ready || { pending }]
}

module.exports = { requestSummary }
