const auth = require('../../../utils/auth')
const loginGate = require('../../../utils/login-gate')
const notifications = require('../../../utils/notifications')

const LIST_ROUTE = '/subpackages/account/notifications/index'

function decodeId(value) {
  if (value == null) return ''
  let text = String(value).trim()
  try {
    text = decodeURIComponent(text)
  } catch (_) {
    return ''
  }
  return notifications.normalizeNotificationId(text)
}

function viewNotification(notification) {
  return {
    ...notification,
    sentText: notifications.formatNotificationTime(notification.sent_at),
    readAtText: notifications.formatNotificationTime(notification.read_at),
  }
}

function mergeReadResult(existing, updated) {
  const base = existing || {}
  const next = updated && typeof updated === 'object' ? updated : {}
  const merged = { ...base }
  Object.keys(next).forEach(key => {
    if (next[key] !== undefined && next[key] !== null) merged[key] = next[key]
  })
  if (next.id == null || next.id === '') merged.id = base.id
  merged.read_at = next.read_at !== undefined ? next.read_at : base.read_at
  return notifications.normalizeNotification(merged)
}

Page({
  data: {
    guestMode: false,
    loading: true,
    error: '',
    notFound: false,
    notification: null,
    bodySegments: [],
    contentBlocks: [],
    sentText: '',
    readAtText: '',
    readSubmitting: false,
    readError: false,
    unreadSubmitting: false,
  },

  onLoad(options = {}) {
    this._alive = true
    this._visible = false
    this._generation = 0
    this._readRequestSeq = 0
    this._manualUnread = false
    this._id = decodeId(options && options.id)
    if (auth.isLoggedIn()) {
      this.setData({ guestMode: false })
    } else {
      this.setData({ guestMode: true, loading: false })
    }
  },

  onShow() {
    this._alive = true
    this._visible = true
    return this._load()
  },

  onHide() {
    this._visible = false
    this._generation += 1
    this._resetReadSync()
  },

  onUnload() {
    this._alive = false
    this._visible = false
    this._generation += 1
    this._readRequestSeq = (this._readRequestSeq || 0) + 1
  },

  _showMissing() {
    this.setData({
      loading: false,
      notFound: true,
      error: '',
      notification: null,
      bodySegments: [],
      contentBlocks: [],
      sentText: '',
      readAtText: '',
      readSubmitting: false,
      readError: false,
    })
  },

  _resetReadSync() {
    this._readRequestSeq = (this._readRequestSeq || 0) + 1
    const patch = {}
    if (this.data.readSubmitting) patch.readSubmitting = false
    if (this.data.readError) patch.readError = false
    if (this.data.unreadSubmitting) patch.unreadSubmitting = false
    if (Object.keys(patch).length) this.setData(patch)
  },

  _showGuest() {
    this._generation += 1
    this._readRequestSeq = (this._readRequestSeq || 0) + 1
    this.setData({
      guestMode: true,
      loading: false,
      error: '',
      notFound: false,
      notification: null,
      bodySegments: [],
      contentBlocks: [],
      sentText: '',
      readAtText: '',
      readSubmitting: false,
      readError: false,
      unreadSubmitting: false,
    })
  },

  _detailCurrent(scope, generation) {
    return this._alive && this._visible && generation === this._generation &&
      auth.isLoggedIn() && notifications.isNotificationScopeCurrent(scope)
  },

  async _load() {
    if (!this._alive || !this._visible) return false
    if (!auth.isLoggedIn()) {
      this._showGuest()
      return false
    }
    if (!this._id) {
      this._readRequestSeq = (this._readRequestSeq || 0) + 1
      this.setData({ guestMode: false })
      this._showMissing()
      return false
    }
    this._readRequestSeq = (this._readRequestSeq || 0) + 1
    const scope = notifications.captureNotificationScope()
    const generation = ++this._generation
    this.setData({
      guestMode: false,
      loading: true,
      error: '',
      notFound: false,
      readSubmitting: false,
      readError: false,
    })
    try {
      const item = await notifications.getNotification(this._id)
      if (!this._detailCurrent(scope, generation)) return false
      await this._applyNotification(item, scope, generation)
      return true
    } catch (error) {
      if (!this._detailCurrent(scope, generation)) return false
      if (notifications.isAuthError(error)) {
        this._showGuest()
        return false
      }
      if (error && Number(error.statusCode) === 404) {
        this._showMissing()
        return false
      }
      this.setData({
        loading: false,
        error: notifications.notificationErrorMessage(error),
      })
      return false
    }
  },

  async _applyNotification(item, scope, generation) {
    if (!item || item.id === '') {
      this._showMissing()
      return false
    }
    const view = viewNotification(item)
    this.setData({
      loading: false,
      error: '',
      notFound: false,
      notification: view,
      bodySegments: notifications.parsePlainTextLinks(view.body),
      contentBlocks: notifications.formatNotificationContent(view.content),
      sentText: view.sentText,
      readAtText: view.readAtText,
      readError: false,
    })
    if (view.is_read === true || this._manualUnread) return true
    return this._markRead(view.id, scope, generation)
  },

  async _markRead(id, scope, generation) {
    if (this.data.readSubmitting || this.data.unreadSubmitting || this._manualUnread) return false
    const requestSeq = (this._readRequestSeq = (this._readRequestSeq || 0) + 1)
    this.setData({ readSubmitting: true, readError: false })
    try {
      const updated = await notifications.markNotificationRead(id)
      if (!this._readResultCurrent(scope, generation, requestSeq)) {
        return this._clearStaleRead(requestSeq)
      }
      const existing = this.data.notification
      if (!existing) {
        this.setData({ readSubmitting: false })
        return false
      }
      const view = viewNotification(mergeReadResult(existing, updated))
      this.setData({
        notification: view,
        bodySegments: notifications.parsePlainTextLinks(view.body),
        contentBlocks: notifications.formatNotificationContent(view.content),
        sentText: view.sentText,
        readAtText: view.readAtText,
        readSubmitting: false,
        readError: false,
      })
      return true
    } catch (error) {
      if (!this._readResultCurrent(scope, generation, requestSeq)) {
        return this._clearStaleRead(requestSeq)
      }
      if (notifications.isAuthError(error)) {
        this._showGuest()
        return false
      }
      this.setData({ readSubmitting: false, readError: true })
      return false
    }
  },

  _readResultCurrent(scope, generation, requestSeq) {
    return requestSeq === this._readRequestSeq && this._detailCurrent(scope, generation)
  },

  _clearStaleRead(requestSeq) {
    if (!this._alive || requestSeq !== this._readRequestSeq) return false
    if (this.data.readSubmitting) this.setData({ readSubmitting: false })
    return false
  },

  retry() {
    if (!this._alive) return Promise.resolve(false)
    return this._load()
  },

  retryMarkRead() {
    if (!this._alive || !this._visible || !this.data.notification || this.data.readSubmitting) {
      return Promise.resolve(false)
    }
    if (!auth.isLoggedIn()) {
      this._showGuest()
      return Promise.resolve(false)
    }
    const scope = notifications.captureNotificationScope()
    return this._markRead(this.data.notification.id, scope, this._generation)
  },

  async markUnread() {
    const item = this.data.notification
    if (!this._alive || !this._visible || !auth.isLoggedIn() || !item ||
        !item.is_read || this.data.readSubmitting || this.data.unreadSubmitting) return false
    const scope = notifications.captureNotificationScope()
    const generation = this._generation
    this._manualUnread = true
    this.setData({ unreadSubmitting: true })
    try {
      const updated = await notifications.markNotificationUnread(item.id)
      if (!this._detailCurrent(scope, generation)) return false
      this.setData({ notification: viewNotification(updated), readAtText: '', readError: false })
      return true
    } catch (error) {
      if (!this._detailCurrent(scope, generation)) return false
      this._manualUnread = false
      if (notifications.isAuthError(error)) this._showGuest()
      else if (typeof wx.showToast === 'function') {
        wx.showToast({ title: notifications.notificationErrorMessage(error), icon: 'none' })
      }
      return false
    } finally {
      if (this._detailCurrent(scope, generation)) this.setData({ unreadSubmitting: false })
    }
  },

  copyUrl(event) {
    const dataset = event && event.currentTarget && event.currentTarget.dataset
    const url = String(dataset && dataset.url || '').trim()
    if (!/^https?:\/\/\S+$/i.test(url)) return
    wx.setClipboardData({
      data: url,
      success: () => {
        if (typeof wx.showToast === 'function') wx.showToast({ title: '链接已复制', icon: 'none' })
      },
      fail: () => {
        if (typeof wx.showToast === 'function') wx.showToast({ title: '复制失败，请重试', icon: 'none' })
      },
    })
  },

  copyNotificationUrl(event) {
    return this.copyUrl(event)
  },

  previewImage(event) {
    const dataset = event && event.currentTarget && event.currentTarget.dataset
    const url = String(dataset && dataset.url || '').trim()
    if (!url || !this._alive) return
    const urls = (this.data.contentBlocks || [])
      .filter(block => block.type === 'image')
      .map(block => block.url)
    if (!urls.includes(url)) return
    if (typeof wx.previewImage === 'function') wx.previewImage({ current: url, urls })
  },

  goLogin() {
    const redirect = this._id
      ? `/subpackages/account/notifications/detail?id=${encodeURIComponent(this._id)}`
      : LIST_ROUTE
    loginGate.openLogin({ redirect })
  },

  backToList() {
    wx.navigateBack({
      delta: 1,
      fail: () => wx.redirectTo({ url: LIST_ROUTE }),
    })
  },
})
