const auth = require('../../../utils/auth')
const notifications = require('../../../utils/notifications')
const pageNavigation = require('../../../utils/page-navigation')

const NOTIFICATIONS_ROUTE = '/subpackages/account/notifications/index'

const notificationBellMethods = {
  _clearNotificationBellTimer() {
    clearTimeout(this._notificationBellTimer)
    this._notificationBellTimer = null
  },

  _stopNotificationBellAnimation() {
    this._clearNotificationBellTimer()
    if (this.data.notificationBellAnimating) this.setData({ notificationBellAnimating: false })
  },

  stopNotificationBellAnimation() {
    if (!this._alive) return
    this._stopNotificationBellAnimation()
  },

  _clearHomeNotifications() {
    this._clearNotificationBellTimer()
    this._notificationSeq = (this._notificationSeq || 0) + 1
    this._bellAnimatedShowSeq = 0
    this._notificationOwner = ''
    const patch = {}
    if (this.data.showNotificationSheet) patch.showNotificationSheet = false
    if (this.data.notificationUnreadCount !== 0) patch.notificationUnreadCount = 0
    if (this.data.notificationBellAnimating) patch.notificationBellAnimating = false
    if (Object.keys(patch).length) this.setData(patch)
  },

  _pauseHomeNotifications() {
    this._clearNotificationBellTimer()
    this._notificationSeq = (this._notificationSeq || 0) + 1
    this._notificationNavigating = false
    if (this.data.notificationBellAnimating) this.setData({ notificationBellAnimating: false })
    if (this.data.showNotificationSheet) this.setData({ showNotificationSheet: false })
  },

  _disposeHomeNotifications() {
    this._clearNotificationBellTimer()
    this._notificationSeq = (this._notificationSeq || 0) + 1
    this._notificationNavigating = false
    this._bellAnimatedShowSeq = 0
  },

  _notificationRequestCurrent(seq, scope, showSeq) {
    return this._alive && this._visible && seq === this._notificationSeq &&
      showSeq === this._showSeq && auth.isLoggedIn() &&
      notifications.isNotificationScopeCurrent(scope)
  },

  async _refreshHomeNotifications(showSeq) {
    if (!this._alive || !this._visible || !this._authed || this.data.guestMode || !auth.isLoggedIn()) {
      this._clearHomeNotifications()
      return 0
    }
    const scope = notifications.captureNotificationScope()
    if (this._notificationOwner && this._notificationOwner !== scope.owner) {
      this._clearHomeNotifications()
    }
    const seq = ++this._notificationSeq
    try {
      const count = await notifications.getUnreadCount()
      if (!this._notificationRequestCurrent(seq, scope, showSeq)) return 0
      this._applyHomeUnreadCount(count, showSeq, scope)
      return count
    } catch (error) {
      if (!this._notificationRequestCurrent(seq, scope, showSeq)) return 0
      if (notifications.isAuthError(error)) this._clearHomeNotifications()
      return 0
    }
  },

  _applyHomeUnreadCount(count, showSeq, scope) {
    const unread = Math.max(0, Math.floor(Number(count) || 0))
    const reduced = notifications.isReducedMotion()
    const canAnimate = unread > 0 && !reduced && this._bellAnimatedShowSeq !== showSeq
    const patch = { notificationUnreadCount: unread }
    this._notificationOwner = scope.owner
    if (!unread || reduced) {
      this._clearNotificationBellTimer()
      patch.notificationBellAnimating = false
    } else if (canAnimate) {
      this._bellAnimatedShowSeq = showSeq
      this._clearNotificationBellTimer()
      patch.notificationBellAnimating = true
    }
    this.setData(patch, () => {
      if (canAnimate && unread > 0) this._startNotificationBellTimer(showSeq, scope)
    })
  },

  _startNotificationBellTimer(showSeq, scope) {
    this._clearNotificationBellTimer()
    if (!this._alive || !this._visible || showSeq !== this._showSeq) return
    if (!notifications.isNotificationScopeCurrent(scope)) return
    this._notificationBellTimer = setTimeout(() => {
      this._notificationBellTimer = null
      if (!this._alive || !this._visible || showSeq !== this._showSeq) return
      if (!notifications.isNotificationScopeCurrent(scope)) return
      if (this.data.notificationBellAnimating) this.setData({ notificationBellAnimating: false })
    }, notifications.BELL_ANIMATION_MS)
  },

  openNotifications() {
    if (!this._alive) return
    this._dismissLoginGuide()
    this._stopNotificationBellAnimation()
    if (!this._authed || this.data.guestMode || !auth.isLoggedIn()) {
      this.openLoginFromHome()
      return
    }
    if (this.data.showNotificationSheet) return
    this._notificationSeq = (this._notificationSeq || 0) + 1
    this._bellAnimatedShowSeq = this._showSeq
    this.setData({ showNotificationSheet: true })
  },

  closeNotificationSheet() {
    this.setData({ showNotificationSheet: false })
  },

  syncNotificationSheetUnread(event) {
    if (!this._alive || !this._visible || !auth.isLoggedIn()) return
    const detail = event && event.detail
    if (!detail || !notifications.isNotificationScopeCurrent(detail.scope)) return
    this._notificationSeq = (this._notificationSeq || 0) + 1
    this._notificationOwner = detail.scope.owner
    this._bellAnimatedShowSeq = this._showSeq
    this._stopNotificationBellAnimation()
    this.setData({
      notificationUnreadCount: detail.count,
    })
  },

  loginFromNotifications() {
    this.closeNotificationSheet()
    this.openLoginFromHome()
  },

  openNotificationHistory() {
    if (!this._alive || !this._visible || this._notificationNavigating) return
    if (!auth.isLoggedIn()) return this.loginFromNotifications()
    this._notificationNavigating = true
    this.closeNotificationSheet()
    pageNavigation.open(this, null, NOTIFICATIONS_ROUTE, {
      fail: () => {
        this._notificationNavigating = false
        wx.showToast({ title: '暂时无法打开，请重试', icon: 'none' })
      },
    })
  },
}

module.exports = { NOTIFICATIONS_ROUTE, notificationBellMethods }
