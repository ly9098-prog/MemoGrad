const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test, afterEach } = require('node:test')

const memory = new Map()
const reads = []
const copies = []
const previews = []
const instances = []
global.wx = {
  nextTick: callback => queueMicrotask(callback),
  getStorageSync: key => memory.get(key) || '',
  setStorageSync: (key, value) => memory.set(key, value),
  removeStorageSync: key => memory.delete(key),
  getStorageInfoSync: () => ({ keys: [...memory.keys()] }),
  setClipboardData: options => copies.push(options.data),
  previewImage: options => previews.push(options),
}
let definition
global.Component = value => { definition = value }
require('../components/notification-reader/index')
const notifications = require('../utils/notifications')
const originals = { ...notifications }
const flush = async () => { for (let turn = 0; turn < 12; turn++) await Promise.resolve() }
const message = (id, read = false) => ({ id, title: '通知' + id, body: '正文 https://example.com', is_read: read, audience: 'all', sent_at: '2026-12-23T00:00:00Z', read_at: read ? '2026-12-24T00:00:00Z' : null })

function login(id = 'A') {
  memory.set('token', 'token-' + id)
  memory.set('user', { id })
}
function reader(show = true) {
  const component = {
    ...definition.methods,
    properties: { show },
    data: JSON.parse(JSON.stringify(definition.data)),
    events: [],
    visibleBody: true,
    setData(patch, callback) { Object.assign(this.data, patch); if (callback) callback() },
    triggerEvent(name, detail) { this.events.push({ name, detail }) },
    createSelectorQuery() {
      const owner = this
      return {
        select() { return this }, boundingClientRect() { return this },
        exec(callback) { callback([{ height: 100, top: owner.visibleBody ? 100 : 600, bottom: 700 }, { height: 400, top: 50, bottom: 450 }]) },
      }
    },
  }
  definition.lifetimes.attached.call(component)
  instances.push(component)
  return component
}
function setup() {
  login()
  notifications.listNotifications = async options => ({ items: options.unreadOnly ? [message(2)] : [message(3, true), message(2), message(1)], total: 3 })
  notifications.getUnreadCount = async () => 2
  notifications.getNotification = async id => message(Number(id))
  notifications.markNotificationRead = async id => { reads.push(id); return message(Number(id), true) }
}

afterEach(() => {
  for (const component of instances) definition.lifetimes.detached.call(component)
  instances.length = 0
  Object.assign(notifications, originals)
  memory.clear(); reads.length = 0; copies.length = 0
  previews.length = 0
})

test('does not request or open anything until the parent opens the reader', () => {
  setup()
  let requests = 0
  notifications.listNotifications = async () => { requests++; return { items: [] } }
  const component = reader(false)
  assert.equal(requests, 0)
  assert.deepEqual(component.data.items, [])
})

test('manual unread updates the home red dot and survives scroll and re-expansion', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  setup()
  const component = reader()
  await flush()
  context.mock.timers.tick(550)
  await flush()
  notifications.markNotificationUnread = async id => message(Number(id))
  assert.equal(await component.markUnread(), true)
  assert.equal(component.data.items[0].is_read, false)
  assert.equal(component.data.unreadCount, 2)
  const body = component.data.items[0].segments
  component.onScroll()
  context.mock.timers.tick(1000)
  await flush()
  await component.expandMessage('2')
  context.mock.timers.tick(1000)
  await flush()
  assert.deepEqual(reads, ['2'])
  assert.deepEqual(component.data.items[0].segments, body)
  assert.equal(component.data.items[0].is_read, false)
  assert.equal(component.events.at(-1).detail.count, 2)
})

test('manual unread failures and stale account responses never fake success', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  setup()
  const component = reader()
  await flush()
  context.mock.timers.tick(550)
  await flush()
  notifications.markNotificationUnread = async () => { throw new Error('offline') }
  assert.equal(await component.markUnread(), false)
  assert.equal(component.data.items[0].is_read, true)
  assert.equal(component.data.unreadCount, 1)
  let resolve
  notifications.markNotificationUnread = () => new Promise(done => { resolve = done })
  const pending = component.markUnread()
  login('B')
  resolve(message(2))
  assert.equal(await pending, false)
  assert.deepEqual(component.data.items, [])
  assert.equal(component.data.expired, true)
})

test('opens the latest unread inline and marks only after loaded body is visible', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  setup()
  const component = reader()
  await flush()
  assert.equal(component.data.expandedId, '2')
  assert.deepEqual(component.data.items.map(item => item.id), [2, 3, 1])
  assert.deepEqual(reads, [])
  assert.equal(component.data.items[0].segments[1].type, 'url')
  context.mock.timers.tick(550)
  await flush()
  assert.deepEqual(reads, ['2'])
  assert.equal(component.data.unreadCount, 1)
  assert.equal(component.data.items[0].is_read, true)
  assert.equal(component.data.items[2].is_read, false)
  assert.equal(component.events.at(-1).name, 'unreadchange')
})

test('falls back to recent history when all messages are read', async () => {
  setup()
  notifications.listNotifications = async options => ({ items: options.unreadOnly ? [] : [message(9, true)] })
  notifications.getNotification = async () => message(9, true)
  notifications.getUnreadCount = async () => 0
  const component = reader()
  await flush()
  assert.equal(component.data.expandedId, '9')
  assert.equal(component.data.items[0].segments.length, 2)
  assert.deepEqual(reads, [])
})

test('rich content blocks expose marks, links and previewable images', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  setup()
  const imageUrl = 'https://api.xzshub.top/static/notification-images/a.webp'
  const rich = {
    ...message(2),
    content: [
      { type: 'heading', level: 2, spans: [{ text: '小标题' }] },
      {
        type: 'paragraph',
        spans: [
          { text: '看 ' },
          { text: 'https://example.com/rich', marks: ['bold'] },
        ],
      },
      { type: 'image', url: imageUrl, alt: '图' },
    ],
  }
  notifications.listNotifications = async options => ({
    items: options.unreadOnly ? [rich] : [rich], total: 1,
  })
  notifications.getNotification = async () => rich
  const component = reader()
  await flush()
  const blocks = component.data.items[0].blocks
  assert.deepEqual(blocks.map(block => block.type), ['heading', 'paragraph', 'image'])
  assert.equal(blocks[1].tokens[1].url, true)
  assert.equal(blocks[1].tokens[1].className, 'is-bold')
  component.copyLink({ currentTarget: { dataset: { url: 'https://example.com/rich' } } })
  component.previewImage({ currentTarget: { dataset: { url: imageUrl } } })
  assert.deepEqual(copies, ['https://example.com/rich'])
  assert.equal(previews[0].current, imageUrl)
  assert.deepEqual(previews[0].urls, [imageUrl])
})

test('does not mark read on detail failure and supports inline retry', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  setup()
  notifications.getNotification = async () => { throw new Error('网络不可用') }
  const component = reader()
  await flush()
  context.mock.timers.tick(1000)
  assert.ok(component.data.detailError)
  assert.deepEqual(reads, [])
  notifications.getNotification = async () => message(2)
  await component.retryDetail()
  context.mock.timers.tick(550)
  await flush()
  assert.deepEqual(reads, ['2'])
})

test('closing before the sheet settles never marks the message read', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  setup()
  const component = reader()
  await flush()
  component.close()
  context.mock.timers.tick(1000)
  await flush()
  assert.deepEqual(reads, [])
  assert.equal(component.events.at(-1).name, 'close')
})

test('mask dismissal invalidates read work immediately, not after the exit animation', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  setup()
  const component = reader()
  await flush()
  component.invalidate()
  component.onScroll()
  context.mock.timers.tick(1000)
  await flush()
  assert.deepEqual(reads, [])
})

test('switching account clears old content before another inline action', async () => {
  setup()
  const component = reader()
  await flush()
  login('B')
  component.toggleMessage({ currentTarget: { dataset: { id: 1 } } })
  assert.deepEqual(component.data.items, [])
  assert.equal(component.data.expired, true)
})

test('offscreen content remains unread until scrolled into the reader viewport', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  setup()
  const component = reader()
  component.visibleBody = false
  await flush()
  context.mock.timers.tick(550)
  await flush()
  assert.deepEqual(reads, [])
  component.visibleBody = true
  component.onScroll()
  context.mock.timers.tick(550)
  await flush()
  assert.deepEqual(reads, ['2'])
})

test('read-sync failure preserves content and unread state and retries only on request', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  setup()
  let attempts = 0
  notifications.markNotificationRead = async () => { attempts++; throw new Error('同步失败') }
  const component = reader()
  await flush()
  context.mock.timers.tick(550)
  await flush()
  assert.ok(component.data.readError)
  assert.equal(component.data.unreadCount, 2)
  assert.ok(component.data.items[0].segments.length)
  component.onScroll()
  context.mock.timers.tick(1000)
  assert.equal(attempts, 1)
  notifications.markNotificationRead = async () => message(2, true)
  await component.retryRead()
  assert.equal(component.data.unreadCount, 1)
  assert.equal(component.data.readError, '')
})

test('old expanded requests cannot replace a newer message or mark it read', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  setup()
  let resolveFirst
  notifications.getNotification = id => id === '2' ? new Promise(resolve => { resolveFirst = resolve }) : Promise.resolve(message(1))
  const component = reader()
  await flush()
  await component.expandMessage('1')
  resolveFirst(message(2))
  await flush()
  context.mock.timers.tick(550)
  await flush()
  assert.equal(component.data.expandedId, '1')
  assert.deepEqual(reads, ['1'])
})

test('re-expanding during read sync neither duplicates the request nor restores stale unread state', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  setup()
  let resolveRead
  notifications.markNotificationRead = id => { reads.push(id); return new Promise(resolve => { resolveRead = resolve }) }
  const component = reader()
  await flush()
  context.mock.timers.tick(550)
  await flush()
  component.toggleMessage({ currentTarget: { dataset: { id: 2 } } })
  await component.expandMessage('2')
  context.mock.timers.tick(550)
  await flush()
  assert.deepEqual(reads, ['2'])
  resolveRead(message(2, true))
  await flush()
  await component.expandMessage('2')
  assert.equal(component.data.items[0].is_read, true)
  assert.equal(component.data.marking, false)
  assert.equal(component.data.unreadCount, 1)
})

test('hidden, detached and switched-account requests cannot apply late results', async () => {
  setup()
  for (const action of [component => definition.pageLifetimes.hide.call(component), component => definition.lifetimes.detached.call(component), () => login('B')]) {
    login()
    const pending = []
    notifications.listNotifications = () => new Promise(resolve => { pending.push(resolve) })
    const component = reader()
    action(component)
    for (const resolve of pending) resolve({ items: [message(2)] })
    await flush()
    assert.deepEqual(component.data.items, [])
    assert.deepEqual(reads, [])
  }
})

test('empty, failed and expired sessions expose recoverable states', async () => {
  setup()
  notifications.listNotifications = async () => { throw new Error('网络不可用') }
  const component = reader()
  await flush()
  assert.ok(component.data.error)
  notifications.listNotifications = async () => ({ items: [] })
  await component.loadMessages()
  assert.equal(component.data.error, '')
  assert.equal(component.data.loading, false)
  assert.deepEqual(component.data.items, [])
  memory.clear()
  await component.loadMessages()
  assert.equal(component.data.expired, true)
  assert.deepEqual(reads, [])
})

test('keeps labeled numbers together without changing text, line breaks or link targets', async () => {
  setup()
  const url = 'https://example.com/room:123456'
  const body = '欢迎加入。QQ群号：123456789。\n编号: 0012345，时间：12:30\n' + url
  notifications.getNotification = async () => ({ ...message(2, true), body })
  const component = reader()
  await flush()
  const segments = component.data.items[0].segments
  assert.equal(segments.map(segment => segment.text).join(''), body)
  assert.deepEqual(segments.filter(segment => segment.type === 'reference').map(segment => segment.text),
    ['QQ群号：123456789', '编号: 0012345'])
  assert.equal(new Set(segments.map(segment => segment.key)).size, segments.length)
  component.copyLink({ currentTarget: { dataset: { url } } })
  assert.deepEqual(copies, [url])
})

test('only copies rendered safe links and history remains an explicit action', async () => {
  setup()
  const component = reader()
  await flush()
  component.copyLink({ currentTarget: { dataset: { url: 'javascript:alert(1)' } } })
  component.copyLink({ currentTarget: { dataset: { url: 'https://example.com' } } })
  assert.deepEqual(copies, ['https://example.com'])
  component.history()
  assert.equal(component.events.at(-1).name, 'history')
})

test('reader fits short content and rejects delayed measurements after resize or dismissal', async () => {
  setup()
  const component = reader()
  await flush()
  const measurements = []
  component.createSelectorQuery = () => ({
    select(selector) { assert.equal(selector, '.reader-content'); return this },
    boundingClientRect() { return this },
    exec(callback) { measurements.push(height => callback([{ width: 390, height }])) },
  })
  component.scheduleMeasure()
  await flush()
  definition.pageLifetimes.resize.call(component)
  await flush()
  measurements[1](165.4)
  measurements[0](840)
  assert.equal(component.data.contentHeight, 166)
  component.scheduleMeasure()
  await flush()
  component.close()
  measurements[2](290)
  assert.equal(component.data.contentHeight, 166)
})

test('template uses the existing sheet, one scroll region, plain text and inline expansion', () => {
  const template = fs.readFileSync(path.join(__dirname, '../components/notification-reader/index.wxml'), 'utf8')
  assert.match(template, /<motion-sheet/)
  assert.match(template, /bind:close="close"/)
  assert.match(template, /bindtap="toggleMessage"/)
  assert.match(template, /bindtap="history"/)
  assert.equal((template.match(/<scroll-view/g) || []).length, 1)
  assert.doesNotMatch(template, /rich-text|web-view/)
  assert.match(template, /class="reader-done" bindtap="close"/)
  assert.match(template, /class="reader-close-icon"/)
  assert.match(template, /aria-label="正在加载消息"/)
  assert.match(template, /wx:if="\{\{items.length === 1\}\}" class="reader-subject"/)
  assert.match(template, /style="height: \{\{contentHeight\}\}px"/)
  assert.doesNotMatch(template, /reader-message-footnote|reader-list-end|reader-section-hint/)
  const styles = fs.readFileSync(path.join(__dirname, '../components/notification-reader/index.wxss'), 'utf8')
  assert.match(styles, /\.reader \{[^}]*max-height:/)
  assert.match(styles, /\.reader-scroll \{[^}]*flex: 0 1 auto;[^}]*min-height: 0;/)
  assert.match(styles, /\.reader-footer \{[^}]*flex-shrink: 0;/)
})
