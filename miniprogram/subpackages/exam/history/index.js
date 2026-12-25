const api = require('../../../utils/api')
const { normalizeSummary, normalizeRows, buildTrend, mergeRows, buildLegacyOverview } = require('../utils/history-view')

const PAGE_SIZE = 20

Page({
  data: {
    loading: true,
    loadingMore: false,
    errorText: '',
    rows: [],
    trend: buildTrend([]),
    lastViewedId: 0,
    total: 0,
    hasMore: false,
    summary: normalizeSummary(),
  },

  onLoad() {
    this.loadHistory({ reset: true })
  },

  onShow() {
    if (this._navigatingAttemptId) {
      this._navigatingAttemptId = null
      return
    }
    if (this._loadedOnce && !this._historyLoading) {
      this.loadHistory({ reset: true, silent: true })
    }
  },

  onPullDownRefresh() {
    Promise.resolve(this.loadHistory({ reset: true, silent: true })).finally(() => {
      if (wx.stopPullDownRefresh) wx.stopPullDownRefresh()
    })
  },

  onReachBottom() {
    if (this.data.hasMore && !this._historyLoading) {
      this.loadHistory({ append: true })
    }
  },

  async _requestOverview(offset) {
    if (this._legacyHistoryApi) {
      const legacyRows = await api.get('/exams/history', { limit: 100 })
      return buildLegacyOverview(legacyRows)
    }

    try {
      return await api.get('/exams/history/overview', {
        limit: PAGE_SIZE,
        offset,
      })
    } catch (error) {
      // Allows a mini-program release to be deployed slightly before the API
      // release without breaking the history page.
      if (Number(error && error.statusCode) !== 404) throw error
      this._legacyHistoryApi = true
      const legacyRows = await api.get('/exams/history', { limit: 100 })
      return buildLegacyOverview(legacyRows)
    }
  },

  loadHistory(options = {}) {
    if (this._historyLoading) return this._historyLoading

    const reset = options.reset === true
    const append = options.append === true && !reset
    const offset = append ? this.data.rows.length : 0

    if (!options.silent) {
      this.setData({
        loading: !append,
        loadingMore: append,
        errorText: append ? this.data.errorText : '',
      })
    } else if (append) {
      this.setData({ loadingMore: true })
    }

    const task = (async () => {
      try {
        const payload = await this._requestOverview(offset)
        const incoming = normalizeRows(payload && payload.items)
        const rows = append ? mergeRows(this.data.rows, incoming) : incoming
        this._loadedOnce = true
        this.setData({
          loading: false,
          loadingMore: false,
          errorText: '',
          rows,
          trend: buildTrend(rows),
          total: Number(payload && payload.total) || rows.length,
          hasMore: Boolean(payload && payload.has_more),
          summary: normalizeSummary(payload && payload.summary),
        })
      } catch (error) {
        this._failedAppend = append
        this.setData({
          loading: false,
          loadingMore: false,
          errorText: api.getErrorMessage(error),
        })
      }
    })()

    this._historyLoading = task.finally(() => {
      this._historyLoading = null
    })
    return this._historyLoading
  },

  openResult(e) {
    const id = Number(e.currentTarget.dataset.id)
    if (!id || this._navigatingAttemptId) return

    this._navigatingAttemptId = id
    wx.navigateTo({
      url: `/subpackages/exam/result/index?attempt_id=${id}`,
      success: () => this.setData({ lastViewedId: id }),
      fail: () => {
        this._navigatingAttemptId = null
        wx.showToast({ title: '成绩打开失败，请重试', icon: 'none' })
      },
    })
  },

  retryLoad() {
    this.loadHistory(this._failedAppend ? { append: true } : { reset: true })
  },

  goBack() {
    wx.navigateBack({ delta: 1 })
  },
})
