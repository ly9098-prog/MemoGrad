const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')

const directory = path.resolve(__dirname, '../subpackages/productivity/pomodoro-stats/components/history-preview')
const template = fs.readFileSync(path.join(directory, 'index.wxml'), 'utf8')
let definition
vm.runInNewContext(fs.readFileSync(path.join(directory, 'index.js'), 'utf8'), {
  Component(value) { definition = value },
})

function fixture(count = 8, total = count) {
  const instance = {
    data: { ...definition.data, items: [], total: 0, date: '', theme: 'light' },
    ...definition.methods,
    setData(patch) {
      const previousDate = this.data.date
      Object.assign(this.data, patch)
      if (Object.hasOwn(patch, 'date')) {
        definition.properties.date.observer.call(this, patch.date, previousDate)
      }
      if (['items', 'total', 'expanded'].some(key => Object.hasOwn(patch, key))) {
        definition.observers['items, total, expanded'].call(this)
      }
    },
  }
  instance.setData({
    items: Array.from({ length: count }, (_, index) => ({ record_key: 'record-' + index })),
    total,
    date: '2026-12-25',
  })
  return instance
}

test('preview renders only the first three records without changing source order or items', () => {
  const instance = fixture()
  assert.equal(instance.data.visibleItems.length, 3)
  assert.equal(instance.data.hiddenCount, 5)
  assert.equal(instance.data.recordCount, 8)
  assert.equal(instance.data.expanded, false)
  assert.equal(instance.data.items.length, 8)
  assert.equal(instance.data.visibleItems[0], instance.data.items[0])
})

test('native disclosure button expands and collapses the loaded rows', () => {
  const instance = fixture()
  instance.toggleExpanded()
  assert.equal(instance.data.expanded, true)
  assert.equal(instance.data.visibleItems.length, 8)
  instance.toggleExpanded()
  assert.equal(instance.data.expanded, false)
  assert.equal(instance.data.visibleItems.length, 3)
  assert.match(template, /class="history-toggle" bindtap="toggleExpanded"\s+hover-class="history-toggle-pressed" aria-expanded="\{\{expanded\}\}"/)
  assert.match(template, /wx:for="\{\{visibleItems\}\}" wx:key="record_key"/)
})

test('empty and short lists do not expand or show a meaningless hidden count', () => {
  for (const count of [0, 1, 3]) {
    const instance = fixture(count)
    instance.toggleExpanded()
    assert.equal(instance.data.expanded, false)
    assert.equal(instance.data.visibleItems.length, count)
    assert.equal(instance.data.hiddenCount, 0)
  }
  assert.match(template, /<button wx:if="\{\{hiddenCount > 0\}\}"/)
})

test('same-day refresh preserves expansion while another date resets it', () => {
  const instance = fixture()
  instance.toggleExpanded()
  instance.setData({ items: instance.data.items.slice(0, 6), date: instance.data.date })
  assert.equal(instance.data.expanded, true)
  assert.equal(instance.data.visibleItems.length, 6)
  instance.setData({ date: '2026-12-24' })
  assert.equal(instance.data.expanded, false)
  assert.equal(instance.data.visibleItems.length, 3)
})

test('shrinking and malformed data cannot leave stale rows or negative counts', () => {
  const instance = fixture()
  instance.toggleExpanded()
  instance.setData({ items: instance.data.items.slice(0, 2), total: 2 })
  assert.equal(instance.data.visibleItems.length, 2)
  assert.equal(instance.data.hiddenCount, 0)
  instance.setData({ items: null, total: NaN })
  assert.equal(instance.data.visibleItems.length, 0)
  assert.equal(instance.data.recordCount, 0)
})

test('server totals exceeding the loaded page are disclosed without claiming all records', () => {
  const instance = fixture(20, 58)
  assert.equal(instance.data.recordCount, 58)
  assert.equal(instance.data.truncated, true)
  instance.toggleExpanded()
  assert.equal(instance.data.visibleItems.length, 20)
  assert.match(template, /当前仅载入最近 \{\{items.length\}\} 条记录/)
  assert.doesNotMatch(template, /全部记录/)
  instance.setData({ total: -10 })
  assert.equal(instance.data.recordCount, 20)
  assert.equal(instance.data.truncated, false)
})

test('page registers the local component and retains cross-day, empty and failure states', () => {
  const pageDirectory = path.resolve(directory, '../..')
  const configuration = JSON.parse(fs.readFileSync(path.join(pageDirectory, 'index.json'), 'utf8'))
  const markup = fs.readFileSync(path.join(pageDirectory, 'index.wxml'), 'utf8')
  assert.equal(configuration.usingComponents['history-preview'], './components/history-preview/index')
  assert.match(markup, /<history-preview items="\{\{history\}\}" total="\{\{historyTotal\}\}" date="\{\{selectedDate\}\}" theme="\{\{themeMode\}\}">/)
  assert.match(markup, /含上一统计日开始的学习时长/)
  assert.match(markup, /wx:elif="\{\{historyError\}\}"/)
  assert.match(markup, /wx:elif="\{\{history.length === 0\}\}"/)
})
