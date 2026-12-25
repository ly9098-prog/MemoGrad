const auth = require('../../utils/auth')
const notifications = require('../../utils/notifications')

function readingSegments(body) {
  const segments = []
  const labelNumber = /(^|[\s，。！？；、,;])([a-zA-Z\u4e00-\u9fff]{1,8}[：:][ \t]{0,2}\d{5,18})(?=$|[\s，。！？；、,;.!?])/g
  for (const segment of notifications.parsePlainTextLinks(body)) {
    if (segment.type === 'url') {
      segments.push({ ...segment, key: String(segments.length) })
      continue
    }
    let cursor = 0
    let match
    while ((match = labelNumber.exec(segment.text)) !== null) {
      const start = match.index + match[1].length
      if (start > cursor) {
        segments.push({ key: String(segments.length), type: 'text', text: segment.text.slice(cursor, start) })
      }
      segments.push({ key: String(segments.length), type: 'reference', text: match[2] })
      cursor = labelNumber.lastIndex
    }
    if (cursor < segment.text.length) {
      segments.push({ key: String(segments.length), type: 'text', text: segment.text.slice(cursor) })
    }
  }
  return segments
}

function present(item) {
  const { body, ...metadata } = item
  return {
    ...metadata,
    kind: item.audience === 'selected' ? '个人通知' : '系统公告',
    sentText: notifications.formatNotificationTime(item.sent_at),
    summary: body.replace(/\s+/g, ' ').slice(0, 160),
    segments: [],
    blocks: [],
  }
}

function notificationHasUrl(item, url) {
  if (!item || !url) return false
  if ((item.segments || []).some(segment => segment.type === 'url' && segment.text === url)) {
    return true
  }
  return (item.blocks || []).some(block => {
    if (block.type === 'list') {
      return (block.items || []).some(listItem =>
        (listItem.tokens || []).some(token => token.url && token.text === url))
    }
    return (block.tokens || []).some(token => token.url && token.text === url)
  })
}

Component({
  properties: {
    show: { type: Boolean, value: false, observer(value) {
      if (!this._attached) return
      if (value) this.loadMessages()
      else this.invalidate()
    } },
  },
  data: {
    contentHeight: 128,
    items: [], loading: false, error: '', expired: false, unreadCount: 0,
    expandedId: '', detailLoading: false, detailError: '', readError: '', marking: false, scrollTarget: '',
  },
  observers: {
    'items, expandedId, loading, expired, error, detailLoading, detailError, readError': function () {
      this.scheduleMeasure()
    },
  },
  lifetimes: {
    attached() {
      this._attached = true
      this._generation = 0
      this._detailSequence = 0
      if (this.properties.show) this.loadMessages()
    },
    detached() { this._attached = false; this.invalidate() },
  },
  pageLifetimes: {
    hide() { this.invalidate() },
    resize() { this.scheduleMeasure() },
  },
  methods: {
    scheduleMeasure() {
      if (!this._attached || !this.properties.show) return
      const revision = this._measureRevision = (this._measureRevision || 0) + 1
      const current = () => this._attached && this.properties.show && revision === this._measureRevision
      wx.nextTick(() => {
        if (!current()) return
        this.createSelectorQuery().select('.reader-content').boundingClientRect().exec(rows => {
          const bounds = rows[0]
          if (!current() || !bounds || !bounds.width || !bounds.height) return
          const contentHeight = Math.ceil(bounds.height)
          if (contentHeight !== this.data.contentHeight) this.setData({ contentHeight })
        })
      })
    },
    invalidate() {
      this._active = false
      this._measureRevision = (this._measureRevision || 0) + 1
      clearTimeout(this._readTimer)
      this._generation = (this._generation || 0) + 1
      this._detailSequence = (this._detailSequence || 0) + 1
    },
    current(generation) {
      if (!this._attached || !this._active || !this.properties.show || generation !== this._generation) return false
      if (!auth.isLoggedIn() || !notifications.isNotificationScopeCurrent(this._scope)) {
        this.invalidate()
        this.setData({ items: [], expandedId: '', expired: true, loading: false, detailLoading: false, marking: false })
        return false
      }
      return true
    },
    detailCurrent(generation, sequence, id) {
      return this.current(generation) && sequence === this._detailSequence && this.data.expandedId === id
    },
    publishCount(count) {
      const unreadCount = Math.max(0, Math.floor(Number(count) || 0))
      this.setData({ unreadCount })
      this.triggerEvent('unreadchange', { count: unreadCount, scope: this._scope })
    },
    showError(error, patch) {
      if (notifications.isAuthError(error) || !auth.isLoggedIn()) {
        this.invalidate()
        this.setData({ items: [], expandedId: '', expired: true, loading: false, marking: false, detailLoading: false })
        return
      }
      this.setData(patch)
    },
    async loadMessages() {
      this.invalidate()
      this._active = true
      const generation = this._generation
      this._scope = notifications.captureNotificationScope()
      this._readFlights = new Set()
      this._readResults = new Map()
      this._manualUnread = new Set()
      this.setData({ items: [], expandedId: '', loading: true, error: '', expired: false, contentHeight: 128,
        unreadCount: 0, detailError: '', readError: '', marking: false, detailLoading: false, scrollTarget: '' })
      if (!auth.isLoggedIn()) {
        this.setData({ loading: false, expired: true })
        return
      }
      try {
        const [recent, unread, count] = await Promise.all([
          notifications.listNotifications({ page: 1, pageSize: 6 }),
          notifications.listNotifications({ page: 1, pageSize: 6, unreadOnly: true }),
          notifications.getUnreadCount(),
        ])
        if (!this.current(generation)) return
        const selected = unread.items[0] || recent.items[0]
        const unreadIds = new Set(unread.items.map(item => String(item.id)))
        const rows = [...unread.items, ...recent.items.filter(item => !unreadIds.has(String(item.id)))]
        this.publishCount(count)
        this.setData({
          items: rows.map(present), loading: false,
          expandedId: selected ? String(selected.id) : '', detailLoading: Boolean(selected),
        }, () => {
          if (selected && this.current(generation)) this.expandMessage(String(selected.id))
        })
      } catch (error) {
        if (generation !== this._generation || !this._attached || !this.properties.show) return
        if (!notifications.isNotificationScopeCurrent(this._scope)) { this.close(); return }
        this.showError(error, { loading: false, error: notifications.notificationErrorMessage(error) })
      }
    },
    toggleMessage(event) {
      const id = notifications.normalizeNotificationId(event.currentTarget.dataset.id)
      if (!this.current(this._generation) || !id) return
      if (this.data.expandedId === id) {
        this._detailSequence++
        this.setData({ expandedId: '', scrollTarget: '', detailLoading: false, marking: false, detailError: '', readError: '' })
      } else this.expandMessage(id)
    },
    async expandMessage(id) {
      const generation = this._generation
      const sequence = ++this._detailSequence
      if (!this.current(generation)) return
      this.setData({ expandedId: id, detailLoading: true, detailError: '', readError: '', marking: false, scrollTarget: 'message-' + id })
      try {
        const loaded = await notifications.getNotification(id)
        if (!this.detailCurrent(generation, sequence, id)) return
        const detail = this._readResults.get(id) || loaded
        const blocks = notifications.formatNotificationContent(detail.content)
        const items = this.data.items.map(item => String(item.id) === id
          ? {
            ...present(detail),
            segments: blocks.length ? [] : readingSegments(detail.body),
            blocks,
          } : item)
        this.setData({ items, detailLoading: false }, () => {
          if (!detail.is_read) this.markWhenVisible(id, generation, sequence)
        })
      } catch (error) {
        if (!this.detailCurrent(generation, sequence, id)) return
        this.showError(error, { detailLoading: false, detailError: notifications.notificationErrorMessage(error) })
      }
    },
    retryDetail() {
      if (this.data.expandedId) return this.expandMessage(this.data.expandedId)
    },
    markWhenVisible(id, generation, sequence) {
      clearTimeout(this._readTimer)
      if (this._manualUnread && this._manualUnread.has(id)) return
      this._readTimer = setTimeout(() => {
        if (!this.detailCurrent(generation, sequence, id)) return
        const query = this.createSelectorQuery()
        query.select('.reader-body').boundingClientRect()
        query.select('.reader-scroll').boundingClientRect()
        query.exec(rows => {
          if (!this.detailCurrent(generation, sequence, id)) return
          const body = rows[0], viewport = rows[1]
          if (body && viewport && body.height > 0 && viewport.height > 0 &&
            body.bottom > viewport.top && body.top < viewport.bottom) this.syncRead(id, generation, sequence)
        })
      }, 550)
    },
    onScroll() {
      if (!this.data.detailLoading && !this.data.detailError && !this.data.readError && this.data.expandedId && !this.data.marking) {
        this.markWhenVisible(this.data.expandedId, this._generation, this._detailSequence)
      }
    },
    retryRead() {
      return this.syncRead(this.data.expandedId, this._generation, this._detailSequence)
    },
    async syncRead(id, generation, sequence) {
      if (!this.detailCurrent(generation, sequence, id) || this.data.marking) return
      if (this._manualUnread && this._manualUnread.has(id)) return
      const item = this.data.items.find(row => String(row.id) === id)
      if (!item || item.is_read) return
      if (this._readFlights.has(id)) return
      this._readFlights.add(id)
      this.setData({ marking: true, readError: '' })
      try {
        const detail = await notifications.markNotificationRead(id)
        if (!this.current(generation)) return
        this._readFlights.delete(id)
        if (detail.is_read) this._readResults.set(id, detail)
        const wasUnread = this.data.items.some(row => String(row.id) === id && !row.is_read)
        const items = this.data.items.map(row => String(row.id) === id ? { ...row, is_read: detail.is_read, read_at: detail.read_at } : row)
        this.setData({ items })
        if (wasUnread && detail.is_read) this.publishCount(this.data.unreadCount - 1)
        if (this.data.expandedId === id) this.setData({ marking: false })
      } catch (error) {
        if (!this.current(generation)) return
        this._readFlights.delete(id)
        if (this.data.expandedId !== id) return
        this.showError(error, { marking: false, readError: notifications.notificationErrorMessage(error) })
      }
    },
    async markUnread() {
      const generation = this._generation
      const id = this.data.expandedId
      if (!this.current(generation) || this.data.marking || this._readFlights.has(id)) return false
      const item = this.data.items.find(row => String(row.id) === id)
      if (!item || !item.is_read) return false
      clearTimeout(this._readTimer)
      this._manualUnread.add(id)
      this._readFlights.add(id)
      this.setData({ marking: true, readError: '' })
      try {
        const detail = await notifications.markNotificationUnread(id)
        if (!this.current(generation)) return false
        this._readResults.delete(id)
        this.setData({ items: this.data.items.map(row => String(row.id) === id
          ? { ...row, is_read: detail.is_read, read_at: detail.read_at } : row) })
        this.publishCount(this.data.unreadCount + 1)
        return true
      } catch (error) {
        if (!this.current(generation)) return false
        this._manualUnread.delete(id)
        this.showError(error, {})
        if (!notifications.isAuthError(error) && typeof wx.showToast === 'function') {
          wx.showToast({ title: '标记未读失败，请重试', icon: 'none' })
        }
        return false
      } finally {
        if (this.current(generation)) {
          this._readFlights.delete(id)
          this.setData({ marking: false })
        }
      }
    },
    copyLink(event) {
      if (!this.current(this._generation)) return
      const url = String(event.currentTarget.dataset.url || '')
      const expanded = this.data.items.find(item => String(item.id) === this.data.expandedId)
      if (!notificationHasUrl(expanded, url)) return
      wx.setClipboardData({ data: url, success() { wx.showToast({ title: '链接已复制', icon: 'success' }) } })
    },
    copyNotificationUrl(event) { this.copyLink(event) },
    previewImage(event) {
      if (!this.current(this._generation)) return
      const url = String(event.currentTarget.dataset.url || '')
      const expanded = this.data.items.find(item => String(item.id) === this.data.expandedId)
      if (!expanded) return
      const urls = (expanded.blocks || [])
        .filter(block => block.type === 'image')
        .map(block => block.url)
      if (!url || !urls.includes(url)) return
      if (typeof wx.previewImage === 'function') wx.previewImage({ current: url, urls })
    },
    close() { this.invalidate(); this.triggerEvent('close') },
    history() { this.invalidate(); this.triggerEvent('history') },
    login() { this.invalidate(); this.triggerEvent('login') },
    noop() {},
  },
})
