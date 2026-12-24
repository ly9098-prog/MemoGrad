const api = require('./api')
const storage = require('./storage')
const { parseServerUtc, getChinaWallParts } = require('./china-time')
const { userId } = require('./launch-session-store')

const PAGE_SIZE = 20
const BODY_LIMIT = 5000
const UNREAD_DISPLAY_MAX = 99
const BELL_ANIMATION_MS = 10000
const URL_PATTERN = /https?:\/\/[^\s<>"'，。；：！？、（）【】《》「」『』]+/gi
const TRAILING_URL_PUNCTUATION = /[.,;:!?)\]}]+$/

function nonNegativeInt(value, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0) return fallback
  return Math.floor(number)
}

function positiveInt(value, fallback) {
  const number = nonNegativeInt(value, 0)
  return number > 0 ? number : fallback
}

function normalizeNotification(raw) {
  const row = raw && typeof raw === 'object' ? raw : {}
  return {
    id: row.id == null ? '' : row.id,
    title: typeof row.title === 'string' ? row.title : '',
    body: typeof row.body === 'string' ? row.body.slice(0, BODY_LIMIT) : '',
    audience: row.audience === 'selected' ? 'selected' : 'all',
    sent_at: typeof row.sent_at === 'string' ? row.sent_at : '',
    is_read: row.is_read === true,
    read_at: typeof row.read_at === 'string' && row.read_at ? row.read_at : null,
  }
}

function normalizeNotificationPage(payload) {
  const data = payload && typeof payload === 'object' ? payload : {}
  const items = Array.isArray(data.items) ? data.items.map(normalizeNotification) : []
  const total = nonNegativeInt(data.total, items.length)
  const page = positiveInt(data.page, 1)
  const pageSize = positiveInt(data.page_size, PAGE_SIZE)
  const fallbackPages = total > 0 ? Math.ceil(total / pageSize) : 0
  const totalPages = nonNegativeInt(data.total_pages, fallbackPages)
  return { items, total, page, page_size: pageSize, total_pages: totalPages }
}

function normalizeUnreadCount(payload) {
  const raw = payload && typeof payload === 'object' ? payload.unread_count : payload
  return nonNegativeInt(raw, 0)
}

function normalizeUpdatedCount(payload) {
  const raw = payload && typeof payload === 'object' ? payload.updated_count : payload
  return nonNegativeInt(raw, 0)
}

function formatUnreadBadge(count) {
  const unread = nonNegativeInt(count, 0)
  if (unread <= 0) return ''
  return unread > UNREAD_DISPLAY_MAX ? '99+' : String(unread)
}

function normalizeNotificationId(value) {
  if (value == null) return ''
  const text = String(value).trim()
  if (!text || text.length > 64) return ''
  return /^[A-Za-z0-9_-]+$/.test(text) ? text : ''
}

function parsePlainTextLinks(body) {
  const text = String(body == null ? '' : body).slice(0, BODY_LIMIT)
  if (!text) return []
  const segments = []
  let cursor = 0
  let match
  URL_PATTERN.lastIndex = 0
  while ((match = URL_PATTERN.exec(text)) !== null) {
    let url = match[0]
    const trailing = url.match(TRAILING_URL_PUNCTUATION)
    if (trailing) url = url.slice(0, -trailing[0].length)
    if (match.index > cursor) {
      segments.push({
        key: String(segments.length),
        type: 'text',
        text: text.slice(cursor, match.index),
      })
    }
    if (url.length >= 7) {
      segments.push({ key: String(segments.length), type: 'url', text: url })
    }
    cursor = match.index + url.length
  }
  if (cursor < text.length) {
    segments.push({ key: String(segments.length), type: 'text', text: text.slice(cursor) })
  }
  return segments
}

function pad2(value) {
  return value < 10 ? '0' + value : String(value)
}

function formatNotificationTime(value) {
  if (!value) return ''
  const ms = parseServerUtc(value)
  if (!Number.isFinite(ms)) return ''
  const parts = getChinaWallParts(ms)
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)} ${pad2(parts.hour)}:${pad2(parts.minute)}`
}

function captureNotificationScope() {
  return { session: storage.currentSessionGeneration(), owner: userId() }
}

function isNotificationScopeCurrent(scope) {
  return Boolean(scope && scope.owner &&
    storage.currentSessionGeneration() === scope.session &&
    userId() === scope.owner)
}

function isReducedMotion() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getSystemSetting === 'function') {
      const setting = wx.getSystemSetting() || {}
      return setting.reduceMotion === true
    }
  } catch (_) {}
  return false
}

function isAuthError(error) {
  return Boolean(error && (error.code === 'AUTH_REQUIRED' || Number(error.statusCode) === 401))
}

function notificationErrorMessage(error) {
  if (error && Number(error.statusCode) === 404) return '消息不存在或已失效'
  const message = api.getErrorMessage(error)
  return typeof message === 'string' && message ? message : '请求失败，请稍后重试'
}

async function getUnreadCount() {
  const data = await api.get('/notifications/unread-count', {}, { suppressNetworkToast: true })
  return normalizeUnreadCount(data)
}

async function listNotifications(options = {}) {
  const page = positiveInt(options.page, 1)
  const pageSize = Math.min(100, positiveInt(options.pageSize, PAGE_SIZE))
  const data = await api.get('/notifications', {
    page,
    page_size: pageSize,
    unread_only: options.unreadOnly === true,
  }, { suppressNetworkToast: true })
  return normalizeNotificationPage(data)
}

async function getNotification(id) {
  const notificationId = normalizeNotificationId(id)
  if (!notificationId) throw new Error('消息不存在')
  const data = await api.get(
    `/notifications/${encodeURIComponent(notificationId)}`,
    {},
    { suppressNetworkToast: true },
  )
  const item = normalizeNotification(data)
  if (item.id === '') item.id = notificationId
  return item
}

async function markNotificationRead(id) {
  const notificationId = normalizeNotificationId(id)
  if (!notificationId) throw new Error('消息不存在')
  const data = await api.post(
    `/notifications/${encodeURIComponent(notificationId)}/read`,
    {},
    { suppressNetworkToast: true },
  )
  const item = normalizeNotification(data)
  if (item.id === '') item.id = notificationId
  return item
}

async function markNotificationUnread(id) {
  const notificationId = normalizeNotificationId(id)
  if (!notificationId) throw new Error('消息不存在')
  const data = await api.post(
    `/notifications/${encodeURIComponent(notificationId)}/unread`,
    {},
    { suppressNetworkToast: true },
  )
  const item = normalizeNotification(data)
  if (item.id === '') item.id = notificationId
  return item
}

async function markAllNotificationsRead() {
  const data = await api.post('/notifications/read-all', {}, { suppressNetworkToast: true })
  return normalizeUpdatedCount(data)
}

module.exports = {
  PAGE_SIZE,
  BODY_LIMIT,
  UNREAD_DISPLAY_MAX,
  BELL_ANIMATION_MS,
  normalizeNotification,
  normalizeNotificationPage,
  normalizeUnreadCount,
  normalizeUpdatedCount,
  formatUnreadBadge,
  normalizeNotificationId,
  parsePlainTextLinks,
  formatNotificationTime,
  captureNotificationScope,
  isNotificationScopeCurrent,
  isReducedMotion,
  isAuthError,
  notificationErrorMessage,
  getUnreadCount,
  listNotifications,
  getNotification,
  markNotificationRead,
  markNotificationUnread,
  markAllNotificationsRead,
}
