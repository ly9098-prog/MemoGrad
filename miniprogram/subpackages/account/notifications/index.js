const auth = require('../../../utils/auth')
const loginGate = require('../../../utils/login-gate')
const notifications = require('../../../utils/notifications')

const SUMMARY_LENGTH = 90
const LIST_ROUTE = '/subpackages/account/notifications/index'

function viewItem(item) {
  const preview = Array.from(item.body.replace(/\s+/g, ' ').trim()).slice(0, SUMMARY_LENGTH).join('')
  return {
    id: item.id,
    title: item.title,
    is_read: item.is_read,
    targeted: item.audience === 'selected',
    preview: preview === item.title ? '' : preview,
    sentText: notifications.formatNotificationTime(item.sent_at),
  }
}

function mergeItems(existing, incoming) {
  const seen = new Set(existing.map(item => String(item.id)))
  const merged = existing.slice()
  incoming.forEach(item => {
    const key = String(item.id)
    if (seen.has(key)) return
    seen.add(key)
    merged.push(item)
  })
  return merged
}

function filterFromEvent(event) {
  const dataset = event && event.currentTarget && event.currentTarget.dataset
  const filter = dataset ? dataset.filter : ''
  return ['all', 'unread'].includes(filter) ? filter : ''
}

function notificationIdFromEvent(event) {
  const dataset = event && event.currentTarget && event.currentTarget.dataset
  return notifications.normalizeNotificationId(dataset ? dataset.id : '')
}

function clearedListState() {
  return {
    items: [],
    total: 0,
    page: 1,
    totalPages: 0,
    hasMore: false,
    loading: false,
    loadingMore: false,
    hasLoaded: false,
    error: '',
    loadMoreError: false,
    markAllBusy: false,
    unreadCount: 0,
    unreadBadge: '',
    unreadBusyId: '',
  }
}

Page({
  data: { guestMode: true, filter: 'all', ...clearedListState() },

  onLoad() {
    this._alive = true
    this._visible = false
    this._generation = 0
    this._owner = ''
    this._navigating = false
    this._markAllSeq = 0
    this._pendingFilter = ''
    const loggedIn = auth.isLoggedIn()
    this.setData({ guestMode: !loggedIn })
  },

  onShow() {
    this._alive = true
    this._visible = true
    this._navigating = false
    const reset = {}
    if (this.data.loadingMore) reset.loadingMore = false
    if (this.data.markAllBusy) reset.markAllBusy = false
    if (this.data.unreadBusyId) reset.unreadBusyId = ''
    if (Object.keys(reset).length) this.setData(reset)
    if (!auth.isLoggedIn()) {
      this._showGuest()
      return Promise.resolve(false)
    }
    return this._loadFirstPage()
  },

  onHide() { this._visible = false; this._generation += 1; this._markAllSeq = (this._markAllSeq || 0) + 1 },

  onUnload() { this._alive = false; this._visible = false; this._generation += 1; this._markAllSeq = (this._markAllSeq || 0) + 1 },

  onPullDownRefresh() {
    if (!auth.isLoggedIn()) {
      this._showGuest()
      if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh()
      return Promise.resolve(false)
    }
    const finish = () => {
      if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh()
    }
    return this._loadFirstPage().then(finish, finish)
  },

  onReachBottom() { return this.loadMore() },

  _showGuest() {
    this._generation += 1
    this._owner = ''
    this.setData({
      guestMode: true,
      ...clearedListState(),
    })
  },

  _isCurrent(scope, generation) {
    return this._alive && this._visible && generation === this._generation &&
      auth.isLoggedIn() && notifications.isNotificationScopeCurrent(scope)
  },

  _syncOwner(scope) {
    if (scope.owner === this._owner) return false
    this._owner = scope.owner
    this.setData(clearedListState())
    return true
  },

  _applyFirstPage(pageData, unreadCount) {
    const unread = notifications.normalizeUnreadCount(unreadCount)
    this.setData({
      items: pageData.items.map(viewItem),
      total: pageData.total,
      page: pageData.page,
      totalPages: pageData.total_pages,
      hasMore: pageData.page < pageData.total_pages,
      loading: false,
      hasLoaded: true,
      error: '',
      loadMoreError: false,
      unreadCount: unread,
      unreadBadge: notifications.formatUnreadBadge(unread),
    })
  },

  async _loadFirstPage() {
    if (!this._alive || !this._visible) return false
    if (!auth.isLoggedIn()) {
      this._showGuest()
      return false
    }
    const scope = notifications.captureNotificationScope()
    const generation = ++this._generation
    this._syncOwner(scope)
    const pendingFilter = this._pendingFilter
    const unreadOnly = (pendingFilter || this.data.filter) === 'unread'
    this.setData({ guestMode: false, loading: !pendingFilter, loadingMore: false, error: '', loadMoreError: false, unreadBusyId: '' })
    try {
      const [pageData, unreadCount] = await Promise.all([
        notifications.listNotifications({ page: 1, pageSize: notifications.PAGE_SIZE, unreadOnly }),
        notifications.getUnreadCount(),
      ])
      if (!this._isCurrent(scope, generation)) return false
      this._pendingFilter = ''
      this._applyFirstPage(pageData, unreadCount)
      return true
    } catch (error) {
      if (!this._isCurrent(scope, generation)) return false
      if (notifications.isAuthError(error)) {
        this._showGuest()
        return false
      }
      this._pendingFilter = ''
      this.setData({
        loading: false,
        hasLoaded: true,
        error: notifications.notificationErrorMessage(error),
      })
      return false
    }
  },

  retry() {
    if (!auth.isLoggedIn()) {
      this._showGuest()
      return Promise.resolve(false)
    }
    return this._loadFirstPage()
  },

  switchFilter(event) {
    const filter = filterFromEvent(event)
    if (!filter || filter === this.data.filter || this.data.markAllBusy || this.data.unreadBusyId) return Promise.resolve(false)
    if (!auth.isLoggedIn()) {
      this._showGuest()
      return Promise.resolve(false)
    }
    this._pendingFilter = filter
    this.setData({ filter, error: '', loadMoreError: false })
    return this._loadFirstPage()
  },

  async loadMore() {
    if (!this._alive || !this._visible || this.data.loading || this.data.loadingMore ||
        this.data.unreadBusyId || !this.data.hasMore || !auth.isLoggedIn()) return false
    const scope = notifications.captureNotificationScope()
    const generation = this._generation
    const nextPage = this.data.page + 1
    const unreadOnly = this.data.filter === 'unread'
    this.setData({ loadingMore: true, loadMoreError: false })
    try {
      const pageData = await notifications.listNotifications({
        page: nextPage,
        pageSize: notifications.PAGE_SIZE,
        unreadOnly,
      })
      if (!this._isCurrent(scope, generation)) return false
      this.setData({
        items: mergeItems(this.data.items, pageData.items.map(viewItem)),
        total: pageData.total,
        page: pageData.page,
        totalPages: pageData.total_pages,
        hasMore: pageData.page < pageData.total_pages,
        loadingMore: false,
      })
      return true
    } catch (error) {
      if (!this._isCurrent(scope, generation)) return false
      if (notifications.isAuthError(error)) {
        this._showGuest()
        return false
      }
      this.setData({ loadingMore: false, loadMoreError: true })
      return false
    }
  },

  async markAllRead() {
    if (!this._alive || !this._visible || this.data.markAllBusy || this.data.unreadBusyId) return false
    if (!auth.isLoggedIn()) {
      this._showGuest()
      return false
    }
    const scope = notifications.captureNotificationScope()
    const generation = this._generation
    const requestSeq = (this._markAllSeq = (this._markAllSeq || 0) + 1)
    this.setData({ markAllBusy: true })
    let succeeded = false
    try {
      await notifications.markAllNotificationsRead()
      if (!this._isCurrent(scope, generation) || requestSeq !== this._markAllSeq) return false
      succeeded = true
      await this._loadFirstPage()
    } catch (error) {
      if (!this._isCurrent(scope, generation) || requestSeq !== this._markAllSeq) return false
      if (notifications.isAuthError(error)) {
        this._showGuest()
        return false
      }
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: notifications.notificationErrorMessage(error), icon: 'none' })
      }
    } finally {
      if (requestSeq === this._markAllSeq && this._alive && this._visible && auth.isLoggedIn() &&
          notifications.isNotificationScopeCurrent(scope)) {
        this.setData({ markAllBusy: false })
      }
    }
    if (requestSeq === this._markAllSeq && succeeded && this._alive && this._visible && auth.isLoggedIn() &&
        notifications.isNotificationScopeCurrent(scope)) {
      if (typeof wx.showToast === 'function') wx.showToast({ title: '已全部标记为已读', icon: 'none' })
    }
    return succeeded
  },

  async markUnread(event) {
    const id = notificationIdFromEvent(event)
    if (!this._alive || !this._visible || !auth.isLoggedIn() || !id ||
        this.data.loading || this.data.loadingMore || this.data.markAllBusy || this.data.unreadBusyId) return false
    const item = this.data.items.find(row => String(row.id) === id)
    if (!item || !item.is_read) return false
    const scope = notifications.captureNotificationScope()
    const generation = this._generation
    this.setData({ unreadBusyId: id })
    try {
      await notifications.markNotificationUnread(id)
      if (!this._isCurrent(scope, generation)) return false
      const count = this.data.unreadCount + 1
      this.setData({
        items: this.data.items.map(row => String(row.id) === id ? { ...row, is_read: false } : row),
        unreadCount: count, unreadBadge: notifications.formatUnreadBadge(count),
      })
      return true
    } catch (error) {
      if (!this._isCurrent(scope, generation)) return false
      if (notifications.isAuthError(error)) this._showGuest()
      else if (typeof wx.showToast === 'function') {
        wx.showToast({ title: notifications.notificationErrorMessage(error), icon: 'none' })
      }
      return false
    } finally {
      if (this._isCurrent(scope, generation)) this.setData({ unreadBusyId: '' })
    }
  },

  openDetail(event) {
    if (!this._alive || !this._visible) return
    if (!auth.isLoggedIn()) {
      this._showGuest()
      return
    }
    const id = notificationIdFromEvent(event)
    if (!id || this._navigating || this.data.unreadBusyId) return
    this._navigating = true
    wx.navigateTo({
      url: `/subpackages/account/notifications/detail?id=${encodeURIComponent(id)}`,
      fail: () => {
        this._navigating = false
      },
    })
  },

  goLogin() {
    loginGate.openLogin({ redirect: LIST_ROUTE })
  },
})
