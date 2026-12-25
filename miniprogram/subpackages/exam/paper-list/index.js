const api = require('../../../utils/api')
const examAttemptCache = require('../utils/exam-attempt-cache')
const { selectPapers, paperRenderSignature } = require('../utils/paper-search')
const { buildPapers, startDialog } = require('../utils/paper-list-mapper')
const { createPaperListLoadController } = require('../utils/paper-list-load-controller')
const { createPaperCancelResumeController } = require('../utils/paper-cancel-resume-controller')

Page({
  data: {
    loading: true,
    errorText: '',
    papers: [],
    visiblePapers: [],
    filter: 'all',
    filters: [
      { id: 'all', label: '全部' },
      { id: 'past', label: '真题' },
      { id: 'mock', label: '模拟' },
      { id: 'done', label: '已做' },
    ],
    searchInput: '',
    activeQuery: '',
    searchFocused: false,
    startingId: 0,
    cancellingAttemptId: 0,
    suggestedPaperId: 0,
  },

  onLoad(options = {}) {
    this._pageAlive = true
    this._loadGeneration = 0
    const suggestedPaperId = Number(options.suggested_paper_id) || 0
    this.setData({ suggestedPaperId })
    this.loadPapers()
  },

  onShow() {
    if (this._navigationLocked) {
      this._navigationLocked = false
      this.setData({ startingId: 0 })
    }
    if (!this._loadedOnce) return
    clearTimeout(this._resumeRefreshTimer)
    this._resumeRefreshTimer = setTimeout(() => {
      this._resumeRefreshTimer = null
      this.loadPapers({ silent: true, force: true })
    }, 180)
  },

  onUnload() {
    this._pageAlive = false
    this._loadGeneration = (this._loadGeneration || 0) + 1
    clearTimeout(this._resumeRefreshTimer)
  },

  async loadPapers(options = {}) {
    return this._paperListLoadController().load(options)
  },

  _paperListLoadController() {
    if (!this._paperListLoad) {
      this._paperListLoad = createPaperListLoadController({
        nextGeneration: () => {
          this._loadGeneration = (this._loadGeneration || 0) + 1
          return this._loadGeneration
        },
        getGeneration: () => this._loadGeneration,
        isPageAlive: () => this._pageAlive,
        wasLoadedOnce: () => !!this._loadedOnce,
        markLoadedOnce: () => { this._loadedOnce = true },
        getErrorText: () => this.data.errorText,
        setData: data => this.setData(data),
        getPapers: () => api.get('/exams/papers'),
        getErrorMessage: error => api.getErrorMessage(error),
        showToast: options => wx.showToast(options),
        buildPapers: rows => buildPapers(rows, this.data.suggestedPaperId),
        commitPapers: (papers, commitOptions) => this._commitPapers(papers, commitOptions),
      })
    }
    return this._paperListLoad
  },

  _commitPapers(papers, options = {}) {
    const query = this.data.activeQuery
    const nextSignature = paperRenderSignature(papers)

    if (options.silent && nextSignature === this._paperRenderSignature) return

    this._paperRenderSignature = nextSignature
    this.setData({
      papers,
      visiblePapers: selectPapers(papers, query, this.data.filter),
      loading: false,
      errorText: '',
    })
  },

  _applySearch(searchInput, filter, searchFocused) {
    const activeQuery = searchInput.trim()
    const visiblePapers = selectPapers(this.data.papers, activeQuery, filter)
    this.setData({ searchInput, activeQuery, filter, visiblePapers, searchFocused })
  },

  selectFilter(e) {
    const filter = e.currentTarget.dataset.filter
    if (filter !== this.data.filter) this._applySearch(this.data.searchInput, filter, false)
  },

  onSearchInput(e) {
    this._applySearch(e.detail.value, this.data.filter, true)
  },

  onSearchConfirm() {
    if (wx.hideKeyboard) wx.hideKeyboard()
  },

  onSearchFocus() {
    if (!this.data.searchFocused) this.setData({ searchFocused: true })
  },

  onSearchBlur() {
    if (this.data.searchFocused) this.setData({ searchFocused: false })
  },

  clearSearch(e = {}) {
    const reset = e.currentTarget && e.currentTarget.dataset.reset
    this._applySearch('', reset ? 'all' : this.data.filter, !reset)
  },

  retryLoad() {
    this.loadPapers()
  },

  _showAppDialog(opts) {
    const dialog = this.selectComponent('#appDialog')
    if (!dialog || typeof dialog.show !== 'function') return Promise.resolve(false)
    return dialog.show(opts || {})
  },

  async openPaper(e) {
    const id = Number(e.currentTarget.dataset.id)
    const paper = this.data.visiblePapers.find(item => Number(item.id) === id)
    if (!paper || this._navigationLocked || this.data.startingId || this.data.cancellingAttemptId) return

    const runner = '/subpackages/exam/exam-runner/index?attempt_id='
    if (paper.canResume) {
      this.setData({ startingId: id })
      return this._navigate(runner + paper.latest_attempt_id)
    }

    const confirmed = await this._showAppDialog(startDialog(paper))
    if (!confirmed || !this._pageAlive || this.data.startingId || this._navigationLocked) return
    const current = this.data.papers.find(item => Number(item.id) === id)
    if (!current || current.canResume) {
      wx.showToast({ title: '作答状态已变化，请重新确认', icon: 'none' })
      return
    }
    this.setData({ startingId: id })
    try {
      const attempt = await api.post(`/exams/papers/${id}/attempts`, {
        request_id: api.createRequestId(),
      })
      if (this._pageAlive) this._navigate(runner + attempt.id, attempt.id)
    } catch (error) {
      if (!this._pageAlive) return
      this.setData({ startingId: 0 })
      wx.showToast({ title: api.getErrorMessage(error), icon: 'none' })
    }
  },

  _navigate(url, createdId) {
    this._navigationLocked = true
    wx.navigateTo({
      url,
      fail: () => {
        if (!this._pageAlive) return
        this._navigationLocked = false
        const id = this.data.startingId
        if (createdId) {
          // Ignore older refreshes so a retry resumes the newly created attempt.
          clearTimeout(this._resumeRefreshTimer)
          this._loadGeneration += 1
          this._commitPapers(this.data.papers.map(item => Number(item.id) === id
            ? { ...item, canResume: true, latest_attempt_id: createdId, latest_attempt_status: 'in_progress' }
            : item))
        }
        this.setData({ startingId: 0 })
        wx.showToast({ title: '页面打开失败，请重试', icon: 'none' })
      },
    })
  },

  _optimisticallyClearResume(paperId, attemptId) {
    const papers = this.data.papers.map((item) => {
      if (Number(item.id) !== Number(paperId)) return item
      if (Number(item.latest_attempt_id) !== Number(attemptId)) return item
      return {
        ...item,
        canResume: false,
        latest_attempt_id: null,
        latest_attempt_status: 'abandoned',
      }
    })
    this._commitPapers(papers)
  },

  _clearCancelledAttemptCache(attemptId) {
    examAttemptCache.clearPendingAttempt(attemptId)
  },

  async _reconcileCancelledAttemptCache(attemptId) {
    try {
      const attempt = await api.get(
        `/exams/attempts/${attemptId}`,
        {},
        { timeout: 10000, suppressNetworkToast: true }
      )
      const status = attempt && attempt.status
      // A clock-expired attempt can still be stored as in_progress until the
      // atomic submit arrives with locally pending answers. Never discard that
      // cache based only on the paper-list's virtual "expired" presentation.
      if (status === 'abandoned' || status === 'submitted' || status === 'expired') {
        this._clearCancelledAttemptCache(attemptId)
      }
      return status || ''
    } catch (_) {
      // When state cannot be confirmed, preserving the draft is safer than
      // deleting potentially unsynchronised final answers.
      return ''
    }
  },

  async cancelResume(e) {
    return this._paperCancelResumeController().cancel(e)
  },

  _paperCancelResumeController() {
    if (!this._paperCancelResume) {
      this._paperCancelResume = createPaperCancelResumeController({
        getStartingId: () => this.data.startingId || this._navigationLocked,
        getCancellingAttemptId: () => this.data.cancellingAttemptId,
        setCancellingAttemptId: value => this.setData({ cancellingAttemptId: value }),
        isPageAlive: () => this._pageAlive,
        findPaper: paperId => this.data.papers.find(item => Number(item.id) === paperId),
        refreshAfterStateMismatch: () =>
          this.loadPapers({ silent: true, force: true, suppressErrorToast: true }),
        confirmCancel: () => this._showAppDialog({
          scenario: 'danger',
          title: '取消本次作答？',
          message: '当前未提交的作答进度将被放弃，之后会从头开始；本次不会生成考试记录。',
          confirmText: '取消本次',
          cancelText: '继续作答',
          maskClose: false,
        }),
        abandonAttempt: attemptId => api.post(`/exams/attempts/${attemptId}/abandon`),
        clearAttemptCache: attemptId => this._clearCancelledAttemptCache(attemptId),
        optimisticallyClearResume: (paperId, attemptId) =>
          this._optimisticallyClearResume(paperId, attemptId),
        refreshAfterCancel: () =>
          this.loadPapers({ silent: true, force: true, suppressErrorToast: true }),
        reconcileAttemptCache: attemptId => this._reconcileCancelledAttemptCache(attemptId),
        getErrorMessage: error => api.getErrorMessage(error),
        showToast: options => wx.showToast(options),
      })
    }
    return this._paperCancelResume
  },

  goHistory() {
    if (this._navigationLocked || this.data.startingId || this.data.cancellingAttemptId) return
    this._navigate('/subpackages/exam/history/index')
  },

  goBack() {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
    if (pages && pages.length > 1) {
      wx.navigateBack({ delta: 1 })
      return
    }
    wx.reLaunch({ url: '/pages/home/home' })
  },
})
