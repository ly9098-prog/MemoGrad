const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test, afterEach } = require('node:test')

const memory = new Map()
const calls = []
const navigations = []
const toasts = []
const clipboard = []
const loginRedirects = []

global.wx = {
  getStorageSync: key => (memory.has(key) ? memory.get(key) : ''),
  setStorageSync: (key, value) => memory.set(key, value),
  removeStorageSync: key => memory.delete(key),
  getStorageInfoSync: () => ({ keys: [...memory.keys()] }),
  getSystemSetting: () => ({ reduceMotion: false }),
  navigateTo: options => {
    navigations.push(options.url)
  },
  navigateBack: () => {
    navigations.push('back')
  },
  redirectTo: options => {
    navigations.push('redirect:' + options.url)
  },
  showToast: options => {
    toasts.push(options.title)
  },
  setClipboardData: options => {
    clipboard.push(options.data)
    if (options.success) options.success()
  },
  stopPullDownRefresh: () => {
    calls.push({ name: 'stopPullDownRefresh' })
  },
}

const loginGate = require('../utils/login-gate')
const notifications = require('../utils/notifications')

const originals = {
  list: notifications.listNotifications,
  unread: notifications.getUnreadCount,
  markAll: notifications.markAllNotificationsRead,
  get: notifications.getNotification,
  markRead: notifications.markNotificationRead,
  markUnread: notifications.markNotificationUnread,
  openLogin: loginGate.openLogin,
}

afterEach(() => {
  notifications.listNotifications = originals.list
  notifications.getUnreadCount = originals.unread
  notifications.markAllNotificationsRead = originals.markAll
  notifications.getNotification = originals.get
  notifications.markNotificationRead = originals.markRead
  notifications.markNotificationUnread = originals.markUnread
  loginGate.openLogin = originals.openLogin
  memory.clear()
  calls.length = 0
  navigations.length = 0
  toasts.length = 0
  clipboard.length = 0
  loginRedirects.length = 0
})

function loginAs(id) {
  memory.clear()
  memory.set('token', 'token-' + id)
  memory.set('user', { id })
}

function logout() {
  memory.delete('token')
  memory.delete('user')
}

function notification(id, title, isRead, extra = {}) {
  return {
    id,
    title,
    body: '正文 ' + id,
    audience: 'all',
    sent_at: '2026-12-23T06:30:00Z',
    is_read: isRead,
    read_at: isRead ? '2026-12-23T07:00:00Z' : null,
    ...extra,
  }
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

function settle() {
  return new Promise(resolve => setImmediate(resolve))
}

function installHandlers(handlers = {}) {
  notifications.listNotifications = async (...args) => {
    calls.push({ name: 'list', args })
    if (handlers.list) return handlers.list(...args)
    throw new Error('unexpected list')
  }
  notifications.getUnreadCount = async (...args) => {
    calls.push({ name: 'unread', args })
    if (handlers.unread) return handlers.unread(...args)
    throw new Error('unexpected unread')
  }
  notifications.markAllNotificationsRead = async (...args) => {
    calls.push({ name: 'markAll', args })
    if (handlers.markAll) return handlers.markAll(...args)
    throw new Error('unexpected markAll')
  }
  notifications.getNotification = async (...args) => {
    calls.push({ name: 'get', args })
    if (handlers.get) return handlers.get(...args)
    throw new Error('unexpected get')
  }
  notifications.markNotificationRead = async (...args) => {
    calls.push({ name: 'markRead', args })
    if (handlers.markRead) return handlers.markRead(...args)
    throw new Error('unexpected markRead')
  }
  notifications.markNotificationUnread = async (...args) => {
    calls.push({ name: 'markUnread', args })
    if (handlers.markUnread) return handlers.markUnread(...args)
    throw new Error('unexpected markUnread')
  }
  loginGate.openLogin = options => {
    calls.push({ name: 'login' })
    loginRedirects.push(options || {})
  }
}

function loadDefinition(relative) {
  let definition
  global.Page = value => {
    definition = value
  }
  const resolved = require.resolve(relative)
  delete require.cache[resolved]
  require(resolved)
  return definition
}

function makePage(kind) {
  const relative = kind === 'list'
    ? '../subpackages/account/notifications/index'
    : '../subpackages/account/notifications/detail'
  const definition = loadDefinition(relative)
  return {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch, callback) {
      Object.assign(this.data, patch)
      if (callback) callback()
    },
  }
}

function names() {
  return calls.map(call => call.name)
}

test('list can mark a read message unread in place without navigating or reloading', async () => {
  loginAs('A')
  installHandlers({
    list: () => ({ items: [notification(1, '通知', true)], total: 1, page: 1, page_size: 20, total_pages: 1 }),
    unread: () => 0,
    markUnread: () => notification(1, '通知', false),
  })
  const page = makePage('list')
  page.onLoad()
  await page.onShow()
  assert.equal(await page.markUnread({ currentTarget: { dataset: { id: 1 } } }), true)
  assert.equal(page.data.items[0].is_read, false)
  assert.equal(page.data.unreadCount, 1)
  assert.equal(page.data.unreadBusyId, '')
  assert.equal(names().filter(name => name === 'list').length, 1)
  assert.deepEqual(navigations, [])
})

test('detail manual unread keeps content and cannot auto-read itself again', async () => {
  loginAs('A')
  installHandlers({
    get: () => notification(1, '通知', true),
    markUnread: () => notification(1, '通知', false),
  })
  const page = makePage('detail')
  page.onLoad({ id: 1 })
  await page.onShow()
  assert.equal(await page.markUnread(), true)
  assert.equal(page.data.notification.is_read, false)
  assert.equal(page.data.notification.body, '正文 1')
  assert.equal(page.data.readAtText, '')
  assert.equal(await page.retryMarkRead(), false)
  assert.equal(names().filter(name => name === 'markRead').length, 0)
})

test('late mark-unread results cannot leak into a different mini account', async () => {
  loginAs('A')
  const pending = deferred()
  installHandlers({
    list: () => ({ items: [notification(1, '通知', true)], total: 1, page: 1, total_pages: 1 }),
    unread: () => 0, markUnread: () => pending.promise,
  })
  const page = makePage('list')
  page.onLoad()
  await page.onShow()
  const action = page.markUnread({ currentTarget: { dataset: { id: 1 } } })
  loginAs('B')
  pending.resolve(notification(1, '通知', false))
  assert.equal(await action, false)
  assert.equal(page.data.items[0].is_read, true)
  assert.equal(page.data.unreadCount, 0)
})

test('guest list and detail pages show login actions without sensitive requests', async () => {
  installHandlers()
  logout()
  const list = makePage('list')
  list.onLoad()
  await list.onShow()
  assert.equal(list.data.guestMode, true)
  assert.deepEqual(list.data.items, [])
  assert.deepEqual(names(), [])
  list.goLogin()
  assert.equal(loginRedirects[0].redirect, '/subpackages/account/notifications/index')

  const detail = makePage('detail')
  detail.onLoad({ id: '42' })
  await detail.onShow()
  assert.equal(detail.data.guestMode, true)
  assert.equal(detail.data.loading, false)
  assert.equal(calls.filter(call => ['list', 'unread', 'get', 'markRead'].includes(call.name)).length, 0)
  detail.goLogin()
  assert.equal(loginRedirects[1].redirect, '/subpackages/account/notifications/detail?id=42')
})

test('returning from login reveals compact, plain-text message summaries', async () => {
  const page = makePage('list')
  page.onLoad()
  await page.onShow()
  assert.equal(page.data.guestMode, true)
  loginAs('reader')
  installHandlers({
    list: () => ({
      items: [
        notification(3, '提醒', false, { body: '  第一行\n 第二行  ', audience: 'selected' }),
        notification(2, '一条通知', true, { body: '一条通知' }),
        notification(1, '公告', true, { body: '🔔'.repeat(500) }),
      ],
      total: 3, page: 1, total_pages: 1,
    }),
    unread: () => 1,
  })
  await page.onShow()
  assert.equal(page.data.guestMode, false)
  const [targeted, duplicate, long] = page.data.items
  assert.equal(targeted.preview, '第一行 第二行')
  assert.equal(targeted.targeted, true)
  assert.equal(duplicate.preview, '')
  assert.equal(long.preview, '🔔'.repeat(90))
  assert.equal(Object.hasOwn(long, 'body'), false)
  assert.deepEqual(names(), ['list', 'unread'])
})

test('detail renders rich notification blocks while keeping legacy segments available', async () => {
  loginAs('u1')
  const rich = {
    ...notification(43, '富文本', true),
    content: [
      { type: 'paragraph', spans: [{ text: '正文', marks: ['bold'] }] },
      {
        type: 'image',
        url: 'https://api.xzshub.top/static/notification-images/a.webp',
        alt: '图',
      },
    ],
  }
  installHandlers({ get: () => rich })
  const page = makePage('detail')
  page.onLoad({ id: '43' })
  await page.onShow()
  assert.deepEqual(page.data.contentBlocks.map(block => block.type), ['paragraph', 'image'])
  assert.equal(page.data.contentBlocks[0].tokens[0].className, 'is-bold')
  assert.ok(page.data.bodySegments.length > 0)
})

test('list loads descending pages, unread count and paginated more results', async () => {
  loginAs('u1')
  installHandlers({
    list: options => {
      if (options.page === 1) {
        return {
          items: [notification(10, '新消息', false), notification(9, '旧消息', true)],
          total: 3,
          page: 1,
          page_size: 20,
          total_pages: 2,
        }
      }
      return {
        items: [notification(8, '更旧', true)],
        total: 3,
        page: 2,
        page_size: 20,
        total_pages: 2,
      }
    },
    unread: () => 2,
  })
  const page = makePage('list')
  page.onLoad()
  await page.onShow()
  assert.deepEqual(calls.find(call => call.name === 'list').args[0], {
    page: 1,
    pageSize: 20,
    unreadOnly: false,
  })
  assert.equal(calls.filter(call => call.name === 'unread').length, 1)
  assert.deepEqual(page.data.items.map(item => item.id), [10, 9])
  assert.equal(page.data.items[0].sentText, '2026-12-23 14:30')
  assert.equal(page.data.total, 3)
  assert.equal(page.data.unreadBadge, '2')
  assert.equal(page.data.hasMore, true)

  await page.loadMore()
  assert.deepEqual(calls.at(-1).args[0], { page: 2, pageSize: 20, unreadOnly: false })
  assert.deepEqual(page.data.items.map(item => item.id), [10, 9, 8])
  assert.equal(page.data.hasMore, false)
  const listCount = calls.filter(call => call.name === 'list').length
  await page.loadMore()
  assert.equal(calls.filter(call => call.name === 'list').length, listCount)

  calls.length = 0
  installHandlers({
    list: () => ({
      items: [notification(10, '新消息', false)],
      total: 1,
      page: 1,
      page_size: 20,
      total_pages: 1,
    }),
    unread: () => 1,
  })
  await page.switchFilter({ currentTarget: { dataset: { filter: 'unread' } } })
  assert.equal(page.data.filter, 'unread')
  assert.deepEqual(calls.find(call => call.name === 'list').args[0], {
    page: 1,
    pageSize: 20,
    unreadOnly: true,
  })
  assert.deepEqual(page.data.items.map(item => item.id), [10])
  assert.equal(page.data.hasMore, false)

  page.openDetail({ currentTarget: { dataset: { id: 10 } } })
  assert.deepEqual(navigations, ['/subpackages/account/notifications/detail?id=10'])
  page.openDetail({ currentTarget: { dataset: { id: 10 } } })
  assert.deepEqual(navigations, ['/subpackages/account/notifications/detail?id=10'])
})

test('filter changes keep the current rows until the new results arrive', async () => {
  loginAs('u1')
  const filtered = deferred()
  let unreadOnly = false
  installHandlers({
    list: options => {
      if (options.unreadOnly) {
        unreadOnly = true
        return filtered.promise
      }
      return {
        items: [notification(10, '未读消息', false), notification(9, '已读消息', true)],
        total: 2, page: 1, total_pages: 1,
      }
    },
    unread: () => 1,
  })
  const page = makePage('list')
  page.onLoad()
  await page.onShow()
  const switching = page.switchFilter({ currentTarget: { dataset: { filter: 'unread' } } })
  assert.equal(unreadOnly, true)
  assert.equal(page.data.filter, 'unread')
  assert.equal(page.data.loading, false)
  assert.deepEqual(page.data.items.map(item => item.id), [10, 9])
  filtered.resolve({
    items: [notification(10, '未读消息', false)],
    total: 1, page: 1, total_pages: 1,
  })
  await switching
  assert.deepEqual(page.data.items.map(item => item.id), [10])
})

test('list exposes loading failure retry and empty states', async () => {
  loginAs('u1')
  let attempts = 0
  installHandlers({
    list: () => {
      attempts += 1
      if (attempts === 1) throw new Error('network down')
      return { items: [], total: 0, page: 1, page_size: 20, total_pages: 0 }
    },
    unread: () => 0,
  })
  const page = makePage('list')
  page.onLoad()
  await page.onShow()
  assert.equal(page.data.loading, false)
  assert.equal(page.data.hasLoaded, true)
  assert.equal(page.data.error, '请求失败，请稍后重试')
  assert.deepEqual(page.data.items, [])
  await page.retry()
  assert.equal(attempts, 2)
  assert.equal(page.data.error, '')
  assert.deepEqual(page.data.items, [])
  assert.equal(page.data.unreadBadge, '')
})

test('mark all read posts then reloads list and unread count from the backend', async () => {
  loginAs('u1')
  let listCalls = 0
  let unreadCalls = 0
  installHandlers({
    list: () => {
      listCalls += 1
      return {
        items: [notification(1, '未读消息', listCalls > 1)],
        total: 1,
        page: 1,
        page_size: 20,
        total_pages: 1,
      }
    },
    unread: () => {
      unreadCalls += 1
      return unreadCalls > 1 ? 0 : 1
    },
    markAll: () => 1,
  })
  const page = makePage('list')
  page.onLoad()
  await page.onShow()
  assert.equal(page.data.items[0].is_read, false)
  await page.markAllRead()
  assert.equal(calls.filter(call => call.name === 'markAll').length, 1)
  assert.equal(listCalls, 2)
  assert.equal(unreadCalls, 2)
  assert.equal(page.data.items[0].is_read, true)
  assert.equal(page.data.unreadCount, 0)
  assert.equal(page.data.markAllBusy, false)
  assert.ok(toasts.includes('已全部标记为已读'))
})

test('failed mark all read keeps server state and reports a safe error', async () => {
  loginAs('u1')
  installHandlers({
    list: () => ({
      items: [notification(1, '未读消息', false)],
      total: 1,
      page: 1,
      page_size: 20,
      total_pages: 1,
    }),
    unread: () => 1,
    markAll: () => {
      throw new Error('write failed')
    },
  })
  const page = makePage('list')
  page.onLoad()
  await page.onShow()
  await page.markAllRead()
  assert.equal(page.data.items[0].is_read, false)
  assert.equal(page.data.markAllBusy, false)
  assert.ok(toasts.includes('请求失败，请稍后重试'))
})

test('list rejects hidden and old-account responses before applying data', async () => {
  loginAs('A')
  const first = deferred()
  installHandlers({
    list: () => first.promise,
    unread: () => 1,
  })
  const hiddenPage = makePage('list')
  hiddenPage.onLoad()
  const hiddenLoad = hiddenPage.onShow()
  hiddenPage.onHide()
  first.resolve({
    items: [notification(1, 'A 消息', false)],
    total: 1,
    page: 1,
    page_size: 20,
    total_pages: 1,
  })
  await hiddenLoad
  assert.deepEqual(hiddenPage.data.items, [])

  loginAs('A')
  const oldResponse = deferred()
  const newResponse = deferred()
  let request = 0
  installHandlers({
    list: () => {
      request += 1
      return request === 1 ? oldResponse.promise : newResponse.promise
    },
    unread: () => 0,
  })
  const page = makePage('list')
  page.onLoad()
  const oldLoad = page.onShow()
  loginAs('B')
  const newLoad = page.onShow()
  oldResponse.resolve({
    items: [notification(1, 'A 消息', false)],
    total: 1,
    page: 1,
    page_size: 20,
    total_pages: 1,
  })
  await oldLoad
  assert.deepEqual(page.data.items, [])
  newResponse.resolve({
    items: [notification(2, 'B 消息', false)],
    total: 1,
    page: 1,
    page_size: 20,
    total_pages: 1,
  })
  await newLoad
  assert.deepEqual(page.data.items.map(item => item.id), [2])
})

test('detail loads first then marks unread read and renders safe copyable links', async () => {
  loginAs('u1')
  const body = '查看 https://example.com/a 和 <b>标签</b>'
  installHandlers({
    get: () => notification(42, '通知标题', false, { body }),
    markRead: () => notification(42, '通知标题', true, {
      body,
      read_at: '2026-12-23T08:00:00Z',
    }),
  })
  const page = makePage('detail')
  page.onLoad({ id: '42' })
  await page.onShow()
  assert.deepEqual(names(), ['get', 'markRead'])
  assert.equal(calls[0].args[0], '42')
  assert.equal(String(calls[1].args[0]), '42')
  assert.equal(page.data.notification.is_read, true)
  assert.equal(page.data.notification.read_at, '2026-12-23T08:00:00Z')
  assert.equal(page.data.readAtText, '2026-12-23 16:00')
  const urlSegments = page.data.bodySegments.filter(segment => segment.type === 'url')
  assert.deepEqual(urlSegments.map(segment => segment.text), ['https://example.com/a'])
  assert.ok(page.data.bodySegments.some(segment => segment.text.includes('<b>标签</b>')))

  page.copyUrl({ currentTarget: { dataset: { url: 'https://example.com/a' } } })
  assert.deepEqual(clipboard, ['https://example.com/a'])
  assert.ok(toasts.includes('链接已复制'))
  assert.deepEqual(navigations, [])
  page.copyUrl({ currentTarget: { dataset: { url: 'javascript:alert(1)' } } })
  assert.deepEqual(clipboard, ['https://example.com/a'])
})

test('already read history loads without posting and preserves read_at', async () => {
  loginAs('u1')
  installHandlers({
    get: () => notification(42, '历史消息', true, { read_at: '2026-12-22T00:00:00Z' }),
    markRead: () => {
      throw new Error('must not mark read')
    },
  })
  const page = makePage('detail')
  page.onLoad({ id: '42' })
  await page.onShow()
  assert.deepEqual(names(), ['get'])
  assert.equal(page.data.notification.is_read, true)
  assert.equal(page.data.notification.read_at, '2026-12-22T00:00:00Z')
})

test('failed detail loads never post read and retry completes the flow', async () => {
  loginAs('u1')
  let attempts = 0
  installHandlers({
    get: () => {
      attempts += 1
      if (attempts === 1) throw new Error('network down')
      return notification(42, '重试消息', false)
    },
    markRead: () => notification(42, '重试消息', true, {
      read_at: '2026-12-23T08:00:00Z',
    }),
  })
  const page = makePage('detail')
  page.onLoad({ id: '42' })
  await page.onShow()
  assert.equal(page.data.error, '请求失败，请稍后重试')
  assert.equal(calls.filter(call => call.name === 'markRead').length, 0)
  await page.retry()
  assert.equal(attempts, 2)
  assert.equal(calls.filter(call => call.name === 'markRead').length, 1)
  assert.equal(page.data.error, '')
  assert.equal(page.data.notification.is_read, true)
})

test('missing detail shows not found without posting read', async () => {
  loginAs('u1')
  installHandlers({
    get: () => {
      const error = new Error('missing')
      error.statusCode = 404
      throw error
    },
  })
  const page = makePage('detail')
  page.onLoad({ id: '404' })
  await page.onShow()
  assert.equal(page.data.notFound, true)
  assert.equal(page.data.error, '')
  assert.equal(calls.filter(call => call.name === 'markRead').length, 0)
})

test('failed read sync keeps unread server state and retry uses the server response', async () => {
  loginAs('u1')
  let markAttempts = 0
  installHandlers({
    get: () => notification(42, '未读消息', false),
    markRead: () => {
      markAttempts += 1
      if (markAttempts === 1) throw new Error('write failed')
      return notification(42, '未读消息', true, { read_at: '2026-12-23T08:00:00Z' })
    },
  })
  const page = makePage('detail')
  page.onLoad({ id: '42' })
  await page.onShow()
  assert.equal(page.data.notification.is_read, false)
  assert.equal(page.data.readError, true)
  assert.equal(page.data.readSubmitting, false)
  await page.retryMarkRead()
  assert.equal(markAttempts, 2)
  assert.equal(page.data.notification.is_read, true)
  assert.equal(page.data.readError, false)
})

test('hiding during read sync resets submitting so re-show marks read and retry works', async () => {
  loginAs('u1')
  let resolveFirstRead
  let reads = 0
  installHandlers({
    get: () => notification(42, '未读消息', false),
    markRead: () => {
      reads += 1
      if (reads === 1) {
        return new Promise(resolve => {
          resolveFirstRead = resolve
        })
      }
      if (reads === 2) throw new Error('temporary read failure')
      return notification(42, '未读消息', true, { read_at: '2026-12-23T08:00:00Z' })
    },
  })
  const page = makePage('detail')
  page.onLoad({ id: '42' })
  const firstShow = page.onShow()
  await settle()
  assert.equal(page.data.readSubmitting, true)
  assert.equal(reads, 1)
  page.onHide()
  assert.equal(page.data.readSubmitting, false)
  resolveFirstRead(notification(42, '未读消息', true, { read_at: '2026-12-23T09:00:00Z' }))
  await firstShow
  assert.equal(page.data.readSubmitting, false)
  assert.equal(page.data.notification.is_read, false)

  await page.onShow()
  assert.equal(reads, 2)
  assert.equal(page.data.readSubmitting, false)
  assert.equal(page.data.readError, true)
  assert.equal(page.data.notification.is_read, false)
  await page.retryMarkRead()
  assert.equal(reads, 3)
  assert.equal(page.data.readError, false)
  assert.equal(page.data.notification.is_read, true)
  assert.equal(page.data.notification.read_at, '2026-12-23T08:00:00Z')
})

test('a stale read response cannot clear or overwrite the current read request', async () => {
  loginAs('u1')
  let resolveOldRead
  let resolveNewRead
  let reads = 0
  installHandlers({
    get: () => notification(42, '未读消息', false),
    markRead: () => {
      reads += 1
      return new Promise(resolve => {
        if (reads === 1) resolveOldRead = resolve
        else resolveNewRead = resolve
      })
    },
  })
  const page = makePage('detail')
  page.onLoad({ id: '42' })
  const firstShow = page.onShow()
  await settle()
  assert.equal(page.data.readSubmitting, true)
  page.onHide()
  assert.equal(page.data.readSubmitting, false)
  const secondShow = page.onShow()
  await settle()
  assert.equal(reads, 2)
  assert.equal(page.data.readSubmitting, true)
  resolveOldRead(notification(42, '未读消息', true, { read_at: '2026-12-23T09:00:00Z' }))
  await firstShow
  assert.equal(page.data.readSubmitting, true)
  assert.equal(page.data.notification.read_at, null)
  resolveNewRead(notification(42, '未读消息', true, { read_at: '2026-12-23T08:00:00Z' }))
  await secondShow
  assert.equal(page.data.readSubmitting, false)
  assert.equal(page.data.notification.is_read, true)
  assert.equal(page.data.notification.read_at, '2026-12-23T08:00:00Z')
})

test('detail rejects late hidden and old-account responses without marking old messages read', async () => {
  loginAs('A')
  const hiddenResponse = deferred()
  installHandlers({
    get: () => hiddenResponse.promise,
  })
  const hiddenPage = makePage('detail')
  hiddenPage.onLoad({ id: '42' })
  const hiddenLoad = hiddenPage.onShow()
  hiddenPage.onHide()
  hiddenResponse.resolve(notification(42, 'A 未读', false))
  await hiddenLoad
  assert.equal(hiddenPage.data.notification, null)
  assert.equal(names().filter(name => name === 'markRead').length, 0)

  loginAs('A')
  const oldResponse = deferred()
  installHandlers({
    get: () => oldResponse.promise,
  })
  const page = makePage('detail')
  page.onLoad({ id: '42' })
  const oldLoad = page.onShow()
  loginAs('B')
  oldResponse.resolve(notification(42, 'A 未读', false))
  await oldLoad
  assert.equal(page.data.notification, null)
  assert.equal(names().filter(name => name === 'markRead').length, 0)
})

test('notification pages are registered and avoid unsafe rendering or polling', () => {
  const miniRoot = path.join(__dirname, '..')
  const app = JSON.parse(fs.readFileSync(path.join(miniRoot, 'app.json'), 'utf8'))
  const account = app.subPackages.find(item => item.name === 'account')
  assert.ok(account.pages.includes('notifications/index'))
  assert.ok(account.pages.includes('notifications/detail'))
  for (const name of ['index', 'detail']) {
    for (const extension of ['js', 'json', 'wxml', 'wxss']) {
      assert.ok(fs.existsSync(path.join(miniRoot, 'subpackages/account/notifications', name + '.' + extension)))
    }
  }
  const listTemplate = fs.readFileSync(path.join(miniRoot, 'subpackages/account/notifications/index.wxml'), 'utf8')
  const detailTemplate = fs.readFileSync(path.join(miniRoot, 'subpackages/account/notifications/detail.wxml'), 'utf8')
  const listSource = fs.readFileSync(path.join(miniRoot, 'subpackages/account/notifications/index.js'), 'utf8')
  const detailSource = fs.readFileSync(path.join(miniRoot, 'subpackages/account/notifications/detail.js'), 'utf8')
  assert.match(listTemplate, /全部/)
  assert.match(listTemplate, /未读/)
  assert.match(listTemplate, /全部已读/)
  assert.match(listTemplate, /重试/)
  assert.match(listTemplate, /暂无消息/)
  assert.match(detailTemplate, /decode="\{\{false\}\}"/)
  assert.match(detailTemplate, /catchtap="copyUrl"/)
  for (const template of [listTemplate, detailTemplate]) {
    assert.doesNotMatch(template, /web-view|rich-text|mp-html/)
    assert.doesNotMatch(template, /删除/)
    assert.match(template, /标为未读/)
  }
  for (const source of [listSource, detailSource]) {
    assert.doesNotMatch(source, /setInterval|setTimeout/)
    assert.doesNotMatch(source, /web-view|rich-text|mp-html/)
    assert.doesNotMatch(source, /删除/)
    assert.match(source, /markNotificationUnread/)
  }
  assert.doesNotMatch(detailSource, /navigateTo/)
})
