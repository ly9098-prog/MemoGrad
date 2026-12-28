const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')
const { applyDataPatch } = require('./helpers/set-data-patch')

const root = path.resolve(__dirname, '..')
const pageSource = fs.readFileSync(path.join(root, 'subpackages/formulas/library/index.js'), 'utf8')
const template = fs.readFileSync(path.join(root, 'subpackages/formulas/library/index.wxml'), 'utf8')
const styles = fs.readFileSync(path.join(root, 'subpackages/formulas/library/index.wxss'), 'utf8')
const plain = value => JSON.parse(JSON.stringify(value))

function fixture(request) {
  let definition
  const session = {}
  vm.runInNewContext(pageSource, {
    Page(value) { definition = value },
    console,
    clearTimeout,
    setTimeout,
    require(name) {
      if (name.endsWith('/api')) return { request }
      if (name.endsWith('/auth')) return { isLoggedIn: () => false }
      if (name.endsWith('formula-reader-state')) {
        return { sessionIdentity: () => session, sameSession: value => value === session }
      }
      if (name.endsWith('formula-render-cache')) {
        return { createRenderCache: () => ({ get() {}, set(key, value) { return value } }) }
      }
      if (name.endsWith('formula-content')) return {}
      if (name.endsWith('mp-html-parser')) return class Parser {}
      if (name.endsWith('katex/index')) return class LatexPlugin {}
      if (name.endsWith('formula-graph')) return {}
      if (name.endsWith('shared-card-navigation')) return {}
      if (name.endsWith('china-time')) return {}
      return {}
    },
  })
  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch, callback) {
      applyDataPatch(this.data, patch)
      if (callback) callback.call(this)
    },
  }
  return page
}

test('opening the subject sheet loads one shared catalog count for every library', async () => {
  const requests = []
  const page = fixture(async (method, url, params, options) => {
    requests.push({ method, url, params, options })
    return {
      items: [
        { code: 'elementary_math', name: '初等数学', available_count: 26 },
        { code: 'math2_high_math', name: '高等数学', available_count: 212 },
        { code: 'math2_linear_algebra', name: '线性代数', available_count: 142 },
        { code: 'exam408', name: '408计算机综合', available_count: 86 },
      ],
    }
  })

  page.toggleSubjectPicker()
  assert.equal(page.data.showSubjectPicker, true)
  await new Promise(resolve => setImmediate(resolve))

  assert.deepEqual(plain(requests), [{
    method: 'GET',
    url: '/formulas/catalog',
    params: {},
    options: { auth: 'optional' },
  }])
  assert.deepEqual(plain(page.data.subjects.map(subject => [subject.code, subject.count])), [
    ['math', 238],
    ['math2_linear_algebra', 142],
    ['exam408', 86],
  ])
  assert.equal(page.data.activeSubject, 'math')
  assert.equal(page.data.subjects[0].active, true)

  page.toggleSubjectPicker()
  page.toggleSubjectPicker()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(requests.length, 1, 'reopening reuses the loaded subject counts')
})

test('catalog refreshes keep loaded subject counts while updating active state', async () => {
  let response = { items: [] }
  const page = fixture(async () => response)
  Object.assign(page.data, {
    activeSubject: 'math2_linear_algebra',
    subjects: [
      { code: 'math', name: '数学', active: false, count: 238 },
      { code: 'math2_linear_algebra', name: '线性代数', active: true, count: 142 },
      { code: 'exam408', name: '计算机综合', active: false, count: 86 },
    ],
  })
  page.loadFormulas = () => {}
  response = {
    items: [{
      code: 'math2_linear_algebra',
      name: '线性代数',
      available_count: 999,
      children: [],
    }],
  }

  await page.loadCatalog()
  assert.deepEqual(plain(page.data.subjects.map(subject => subject.count)), [238, 142, 86])
  assert.deepEqual(plain(page.data.subjects.map(subject => subject.active)), [false, true, false])
  assert.equal(page.data.activeSubjectName, '线性代数')
})

test('subject sheet markup and scoped styles reproduce the rounded editorial picker', () => {
  assert.match(template, /<motion-sheet[^>]*show="\{\{showSubjectPicker\}\}"[^>]*corner-radius="16"[^>]*handle-color="#D9E5E1"[^>]*background="#F5F8F7"/)
  assert.match(template, /class="fl-subject-sheet-title">选择学科<\/text>/)
  assert.match(template, /class="fl-subject-sheet-subtitle">切换当前速记卡库<\/text>/)
  assert.match(template, /class="fl-subject-sheet-close"[^>]*bindtap="toggleSubjectPicker"[^>]*role="button"/)
  assert.match(template, /class="fl-subject-option-ordinal">\{\{index < 9 \? '0' : ''\}\}\{\{index \+ 1\}\}<\/text>/)
  assert.match(template, /class="fl-subject-current" wx:if="\{\{s\.active\}\}">当前<\/text>/)
  assert.match(template, /class="fl-subject-option-count" wx:if="\{\{!s\.active && s\.count >= 0\}\}">\{\{s\.count\}\}<\/text>/)
  assert.match(template, /class="fl-subject-option-check" wx:if="\{\{s\.active\}\}"[^>]*src="\/assets\/icons\/mobile-controls\/check\.svg"/)
  assert.match(template, /class="fl-subject-option[\s\S]*?bindtap="onSubjectChange"/)

  assert.match(styles, /\.fl-subject-sheet-head\s*\{[^}]*margin: 0 20px;[^}]*border-bottom: 1px solid rgba\(19, 37, 31, \.08\)/)
  assert.match(styles, /\.fl-subject-sheet-title\s*\{[^}]*color: #13251F;[^}]*font-size: 20px;[^}]*line-height: 28px/)
  assert.match(styles, /\.fl-subject-option\s*\{[^}]*min-height: 51px;[^}]*padding: 0 20px/)
  assert.match(styles, /\.fl-subject-option\.active\s*\{\s*background: #E9F2EE;\s*\}/)
  assert.match(styles, /\.fl-subject-option-ordinal\s*\{[^}]*color: #879892;[^}]*font-family: Georgia,[^}]*font-style: italic/)
  assert.match(styles, /\.fl-subject-current\s*\{[^}]*border-radius: 4px;[^}]*background: rgba\(58, 111, 91, \.10\)/)
  assert.match(styles, /\.fl-subject-option-count\s*\{[^}]*color: #82938D;[^}]*font-variant-numeric: tabular-nums/)
})
