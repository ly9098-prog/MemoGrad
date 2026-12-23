const studyReads = require('../../../utils/api-read-cache')

async function fetchGrowthResponses(apiClient, options = {}) {
  if (!apiClient || typeof apiClient.get !== 'function') {
    throw new TypeError('growth API client must expose get()')
  }
  const refresh = options.refresh === true
  if (refresh) studyReads.invalidate()
  const reads = studyReads.current()
  const get = (url, params) => studyReads.get(apiClient, url, params, reads)
  const dashboardRequest = get('/stats/dashboard', refresh ? { compact: true, refresh: true } : { compact: true })
  const hubRequest = get('/study-hub/overview').catch(error => {
    console.warn('加载智能学习中心失败，回退基础首页', error)
    return null
  })
  const plan = get('/study-plan/overview').catch(error => {
    console.warn('加载长期学习计划失败', error)
    return null
  })
  const [dashboard, hub] = await Promise.all([dashboardRequest, hubRequest])
  const embedded = dashboard && dashboard.growth
  if (options.onOverview) options.onOverview({ dashboard, hub, growth: embedded })
  // Older servers ignore compact and return growth through a separate route.
  const growth = embedded || await get('/stats/growth', refresh ? { refresh: true } : undefined).catch(() => null)
  return { dashboard, hub, growth, plan: await plan }
}

function isGrowthStale(options = {}) {
  return !(
    options.alive &&
    options.visible &&
    options.requestSeq === options.growthSeq &&
    options.showSeq === options.currentShowSeq
  )
}

function reviewRemainingCount(responses = {}) {
  const hub = responses.hub
  if (hub && hub.scope_ready !== false && hub.review) {
    const remaining = Number(hub.review.remaining_count)
    if (Number.isFinite(remaining)) return remaining
  }
  const overview = responses.dashboard && responses.dashboard.overview
  const fallback = Number(overview && overview.due_review_count)
  return Number.isFinite(fallback) ? fallback : 0
}

function needsReviewCompletionRetry(responses) {
  return reviewRemainingCount(responses) > 0
}

module.exports = { fetchGrowthResponses, isGrowthStale, needsReviewCompletionRetry }
