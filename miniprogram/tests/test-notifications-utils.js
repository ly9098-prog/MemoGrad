const assert = require('node:assert/strict')
const { test } = require('node:test')

const memory = new Map()
global.wx = {
  getStorageSync: key => (memory.has(key) ? memory.get(key) : ''),
  setStorageSync: (key, value) => memory.set(key, value),
  removeStorageSync: key => memory.delete(key),
  getStorageInfoSync: () => ({ keys: [...memory.keys()] }),
  getSystemSetting: () => ({ reduceMotion: false }),
}

const api = require('../utils/api')
const storage = require('../utils/storage')
const notifications = require('../utils/notifications')

test('notification normalization pins the contract and caps body at 5000 characters', () => {
  const item = notifications.normalizeNotification({
    id: 7,
    title: '系统通知',
    body: 'a'.repeat(6000),
    audience: 'selected',
    sent_at: '2026-12-23T06:30:00Z',
    is_read: 1,
    read_at: '2026-12-23T07:00:00Z',
    ignored: 'value',
  })
  assert.deepEqual(Object.keys(item), ['id', 'title', 'body', 'content', 'audience', 'sent_at', 'is_read', 'read_at'])
  assert.equal(item.id, 7)
  assert.equal(item.body.length, 5000)
  assert.equal(item.content, null)
  assert.equal(item.audience, 'selected')
  assert.equal(item.is_read, false)
  assert.equal(item.read_at, '2026-12-23T07:00:00Z')

  const fallback = notifications.normalizeNotification({
    audience: 'other',
    is_read: true,
    read_at: '',
  })
  assert.equal(fallback.audience, 'all')
  assert.equal(fallback.is_read, true)
  assert.equal(fallback.read_at, null)
  assert.equal(fallback.title, '')
  assert.equal(fallback.body, '')
})

test('rich content normalization keeps safe blocks and formats token marks', () => {
  const raw = [
    { type: 'heading', level: 3, spans: [{ text: '标题' }] },
    {
      type: 'paragraph',
      spans: [
        { text: '加粗', marks: ['bold', 'bold', 'unknown'] },
        { text: ' 看 ' },
        { text: 'https://example.com/a。', marks: ['italic'] },
      ],
    },
    {
      type: 'list',
      ordered: true,
      items: [[{ text: '一' }], [{ text: '  ' }], [{ text: '二', marks: ['underline'] }]],
    },
    { type: 'image', url: 'https://api.xzshub.top/static/notification-images/a.webp', alt: ' 图 ' },
    { type: 'image', url: 'javascript:alert(1)' },
  ]
  const content = notifications.normalizeNotificationContent(raw)
  assert.equal(content.length, 4)
  assert.deepEqual(content[0], { type: 'heading', level: 3, spans: [{ text: '标题', marks: [] }] })
  assert.deepEqual(content[1].spans[0], { text: '加粗', marks: ['bold'] })
  assert.equal(content[2].items.length, 2)
  assert.deepEqual(content[3], {
    type: 'image',
    url: 'https://api.xzshub.top/static/notification-images/a.webp',
    alt: '图',
  })

  const formatted = notifications.formatNotificationContent(content)
  assert.equal(formatted[0].level, 3)
  assert.equal(formatted[0].tokens[0].text, '标题')
  assert.deepEqual(formatted[1].tokens.map(token => [token.text, token.url, token.className]), [
    ['加粗', false, 'is-bold'],
    [' 看 ', false, ''],
    ['https://example.com/a', true, 'is-italic'],
    ['。', false, 'is-italic'],
  ])
  assert.deepEqual(formatted[2].items.map(item => item.marker), ['1.', '2.'])
  assert.deepEqual(notifications.collectNotificationImageUrls(content), [
    'https://api.xzshub.top/static/notification-images/a.webp',
  ])
  assert.equal(notifications.normalizeNotificationContent([{ type: 'image', url: 'javascript:alert(1)' }]), null)
  assert.deepEqual(notifications.formatNotificationContent(null), [])
})

test('page and count normalization stay bounded and provide pagination fallbacks', () => {
  const page = notifications.normalizeNotificationPage({
    items: [{ id: 1 }],
    total: 45,
    page: 2,
    page_size: 20,
  })
  assert.deepEqual(Object.keys(page), ['items', 'total', 'page', 'page_size', 'total_pages'])
  assert.equal(page.total_pages, 3)
  assert.equal(page.items.length, 1)
  assert.equal(notifications.normalizeNotificationPage(null).items.length, 0)
  assert.equal(notifications.normalizeUnreadCount({ unread_count: 12 }), 12)
  assert.equal(notifications.normalizeUnreadCount({ unread_count: -3 }), 0)
  assert.equal(notifications.normalizeUpdatedCount({ updated_count: 4 }), 4)
  assert.equal(notifications.formatUnreadBadge(0), '')
  assert.equal(notifications.formatUnreadBadge(1), '1')
  assert.equal(notifications.formatUnreadBadge(99), '99')
  assert.equal(notifications.formatUnreadBadge(100), '99+')
  assert.equal(notifications.formatUnreadBadge(100000), '99+')
})

test('plain text link parsing preserves content and only marks http or https URLs', () => {
  const body = '第一行 https://example.com/a?b=1，第二行 http://test.cn/x. 结束'
  const segments = notifications.parsePlainTextLinks(body)
  assert.deepEqual(segments.map(segment => segment.type), ['text', 'url', 'text', 'url', 'text'])
  assert.equal(segments.map(segment => segment.text).join(''), body)
  assert.deepEqual(segments.filter(segment => segment.type === 'url').map(segment => segment.text), [
    'https://example.com/a?b=1',
    'http://test.cn/x',
  ])

  const html = '<b>通知</b> javascript:alert(1) https://safe.example/p'
  const htmlSegments = notifications.parsePlainTextLinks(html)
  assert.equal(htmlSegments.map(segment => segment.text).join(''), html)
  assert.deepEqual(htmlSegments.filter(segment => segment.type === 'url').map(segment => segment.text), [
    'https://safe.example/p',
  ])
  assert.ok(htmlSegments.some(segment => segment.type === 'text' && segment.text.includes('<b>通知</b>')))
  assert.deepEqual(notifications.parsePlainTextLinks(''), [])
  assert.equal(notifications.parsePlainTextLinks('x'.repeat(6000))[0].text.length, 5000)
})

test('time formatting and identifier validation are defensive', () => {
  assert.equal(notifications.formatNotificationTime('2026-12-23T06:30:00Z'), '2026-12-23 14:30')
  assert.equal(notifications.formatNotificationTime(null), '')
  assert.equal(notifications.normalizeNotificationId(42), '42')
  assert.equal(notifications.normalizeNotificationId('  id_1  '), 'id_1')
  assert.equal(notifications.normalizeNotificationId('../secret'), '')
  assert.equal(notifications.normalizeNotificationId(''), '')
})

test('API wrappers call the notification contract endpoints with authenticated api defaults', async () => {
  const calls = []
  const originalGet = api.get
  const originalPost = api.post
  api.get = async (url, data, options) => {
    calls.push({ method: 'GET', url, data, options })
    if (url === '/notifications/unread-count') return { unread_count: 6 }
    if (url === '/notifications') {
      return { items: [{ id: 1 }], total: 1, page: 2, page_size: 100, total_pages: 1 }
    }
    if (url === '/notifications/42') {
      return { id: 42, title: '详情', body: '正文', audience: 'all', sent_at: '', is_read: true, read_at: null }
    }
    throw new Error('unexpected ' + url)
  }
  api.post = async (url, data, options) => {
    calls.push({ method: 'POST', url, data, options })
    if (url === '/notifications/read-all') return { updated_count: 3 }
    if (url === '/notifications/42/read') {
      return { id: 42, title: '详情', body: '正文', audience: 'all', sent_at: '', is_read: true, read_at: '2026-12-23T08:00:00Z' }
    }
    if (url === '/notifications/42/unread') {
      return { id: 42, title: '详情', body: '正文', is_read: false, read_at: null }
    }
    throw new Error('unexpected ' + url)
  }
  try {
    assert.equal(await notifications.getUnreadCount(), 6)
    const page = await notifications.listNotifications({ page: 2, pageSize: 500, unreadOnly: true })
    assert.equal(page.page_size, 100)
    assert.equal((await notifications.getNotification(42)).id, 42)
    assert.equal((await notifications.markNotificationRead('42')).is_read, true)
    const unread = await notifications.markNotificationUnread('42')
    assert.equal(unread.is_read, false)
    assert.equal(unread.read_at, null)
    assert.equal(await notifications.markAllNotificationsRead(), 3)
    await assert.rejects(notifications.getNotification('../bad'), /消息不存在/)
    assert.deepEqual(calls.map(call => `${call.method} ${call.url}`), [
      'GET /notifications/unread-count',
      'GET /notifications',
      'GET /notifications/42',
      'POST /notifications/42/read',
      'POST /notifications/42/unread',
      'POST /notifications/read-all',
    ])
    assert.deepEqual(calls[1].data, { page: 2, page_size: 100, unread_only: true })
    assert.deepEqual(calls[2].data, {})
    assert.deepEqual(calls[3].data, {})
    assert.deepEqual(calls[4].data, {})
    assert.ok(calls.every(call => call.options.suppressNetworkToast === true))
  } finally {
    api.get = originalGet
    api.post = originalPost
  }
})

test('session scope fences old accounts and reduced motion follows system settings', () => {
  memory.clear()
  storage.clearSession({ preservePrivacyAcceptance: false })
  memory.set('token', 'token-a')
  memory.set('user', { id: 101 })
  const first = notifications.captureNotificationScope()
  assert.equal(notifications.isNotificationScopeCurrent(first), true)
  memory.set('token', 'token-b')
  memory.set('user', { id: 202 })
  assert.equal(notifications.isNotificationScopeCurrent(first), false)
  const second = notifications.captureNotificationScope()
  assert.equal(notifications.isNotificationScopeCurrent(second), true)
  memory.delete('token')
  assert.equal(notifications.isNotificationScopeCurrent(second), false)

  global.wx.getSystemSetting = () => ({ reduceMotion: true })
  assert.equal(notifications.isReducedMotion(), true)
  global.wx.getSystemSetting = () => ({ reduceMotion: false })
  assert.equal(notifications.isReducedMotion(), false)
})
