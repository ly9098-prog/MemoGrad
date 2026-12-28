const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')

const root = path.resolve(__dirname, '..')
const read = filename => fs.readFileSync(path.join(root, filename), 'utf8')
const directory = 'subpackages/study/wrong-book'
const component = 'subpackages/study/components/wrong-book-meta'

test('ordinary cards remove the empty source header and keep status beside analysis', () => {
  const template = read(component + '/index.wxml')
  assert.match(template, /wx:if="{{card && hasSource}}" class="card-heading"/)
  assert.match(template, /wx:if="{{card && !hasSource}}" class="card-status/)
  assert.match(read(directory + '/wrong-book.wxml'), /has-source="{{!!question\._sourceBadge}}"/)
  const summaryStart = template.indexOf('<view class="summary">')
  const footerStatus = template.indexOf('wx:if="{{card && !hasSource}}"')
  const analysisButton = template.indexOf('class="open-question"')
  assert.ok(summaryStart < footerStatus && footerStatus < analysisButton)
})

test('high-frequency pill uses a fixed-size local flame instead of the old dot', () => {
  const template = read(directory + '/wrong-book.wxml')
  assert.match(template, /class="high-frequency-pill" aria-label="累计高频 \{\{highFrequencyCount\}\} 道"[^>]*>.*?<text>累计高频<\/text>/)
  assert.match(template, /class="high-frequency-icon" src="\/subpackages\/study\/assets\/wrong-book\/flame\.svg" mode="aspectFit" aria-hidden="true"/)
  assert.doesNotMatch(template, /high-frequency-dot/)
  assert.match(read(directory + '/wrong-book.wxss'), /\.high-frequency-icon[^}]*width: 14px; height: 16px/)
  assert.match(read('subpackages/study/assets/wrong-book/flame.svg'), /fill="#F6B358" stroke="#C74F3C"/)
})

function loadMeta() {
  let definition
  vm.runInNewContext(read(component + '/index.js'), {
    Component(value) { definition = value },
    require(request) { return require(path.resolve(root, component, request)) },
  })
  return definition
}

test('inline analysis reuses structured and math renderers without displaying raw payloads', () => {
  const { buildAnalysisSections } = require('../subpackages/study/components/wrong-book-meta/analysis-view')
  for (const value of ['', ' ', 'null', '{}', '[]', false]) assert.deepEqual(buildAnalysisSections(value), [])
  assert.equal(buildAnalysisSections('先检查边界条件。')[0].text, '先检查边界条件。')
  const sections = buildAnalysisSections(JSON.stringify({
    mistake_diagnosis: '括号匹配失败。', knowledge_patch: '需要检查栈顶。', review_task: '重新练习。',
  }))
  assert.equal(sections.length, 3)
  assert.deepEqual(sections.map(section => section.text), ['括号匹配失败。', '需要检查栈顶。', '重新练习。'])
  const math = buildAnalysisSections('由 \\(x^2+y^2\\) 可得。')[0]
  assert.equal(math.needsRich, true)
  assert.match(math.html, /\$/)
})

test('mint navigation color is opt-in and does not change other page defaults', () => {
  let definition
  vm.runInNewContext(read('components/premium-nav/premium-nav.js'), {
    Component(value) { definition = value },
    require() { return { getNavigationMetrics() {} } },
  })
  assert.equal(definition.properties.backgroundColor.value, '')
  assert.equal(definition.properties.variant.value, 'light')
  assert.match(read(directory + '/wrong-book.wxml'), /background-color="\{\{navSolid \? '#f3f6f5' : 'transparent'\}\}"/)
  assert.match(read('components/premium-nav/premium-nav.wxml'), /backgroundColor \? 'background-color: '/)
})

test('blind mode prevents inline analysis and clears an already revealed panel', () => {
  const definition = loadMeta()
  const events = []
  const instance = {
    ...definition.methods,
    data: { expanded: false, analysisExpanded: true, analysisMounted: true, blindMode: true },
    setData(patch) { Object.assign(this.data, patch) },
    triggerEvent(name) { events.push(name) },
  }
  definition.observers['blindMode, analysis'].call(instance)
  assert.equal(instance.data.analysisExpanded, false)
  assert.equal(instance.data.analysisMounted, false)
  instance.openQuestion()
  assert.deepEqual(events, ['open'])
  assert.equal(instance.data.analysisExpanded, false)
  const config = JSON.parse(read(component + '/index.json'))
  assert.equal(config.usingComponents['mp-html'], '../mp-html/index')
  const template = read(directory + '/wrong-book.wxml')
  assert.match(template, /blind-mode="{{reviewMode === 'blind'}}"/)
  assert.match(template, /bind:change="onReviewModeChange"/)
})

test('V1 hero canvas flows behind navigation and feathers below search', () => {
  const template = read(directory + '/wrong-book.wxml')
  const styles = read(directory + '/wrong-book.wxss')
  const stage = template.indexOf('<view class="top-stage">')
  const backdrop = template.indexOf('class="hero-backdrop"')
  const navigation = template.indexOf('<premium-nav')
  const overview = template.indexOf('<view wx:else class="overview-card">')
  assert.ok(stage >= 0 && stage < backdrop && backdrop < navigation && navigation < overview)
  assert.match(styles, /\.top-stage\s*\{[^}]*position: relative/)
  assert.match(styles, /\.hero-backdrop\s*\{[^}]*position: absolute;\s*inset: 0/)
  assert.match(styles, /\.hero-landscape\s*\{[^}]*right: 0;[^}]*width: 100%;\s*height: 100%;/)
  assert.match(styles, /\.hero-veil[^]*?rgba\(243, 246, 245, \.55\)[^]*?#f3f6f5/)
  assert.doesNotMatch(styles, /\.hero-art|\.hero-accents/)
  const script = read(directory + '/wrong-book.js')
  assert.match(script, /navSolid: false/)
  assert.match(script, /onPageScroll\(e\) \{[\s\S]*selectionFlow\.onPageScroll\(this, e\)/)
  assert.match(read(directory + '/utils/wrong-book-selection-flow.js'), /function onPageScroll\(pageContext, event\)[\s\S]*Number\(event\.scrollTop \|\| 0\) > 8[\s\S]*setData\(\{ navSolid \}\)/)
})

test('V1 aligns the high-frequency pill and simplifies the AI link and frosted search', () => {
  const template = read(directory + '/wrong-book.wxml')
  const styles = read(directory + '/wrong-book.wxss')
  const totalRow = template.match(/<view class="overview-total-row">([\s\S]*?)<\/view>\s*<view class="mastery-summary">/)
  assert.ok(totalRow)
  assert.match(totalRow[1], /class="overview-total"/)
  assert.match(totalRow[1], /class="high-frequency-pill"/)
  assert.match(styles, /\.overview-total-row\s*\{[^}]*align-items: center/)
  assert.doesNotMatch(styles, /\.high-frequency-pill[^}]*position: absolute/)
  assert.match(template, /class="insight-main-arrow"/)
  assert.doesNotMatch(template, /sparkles\.svg|insight-icon-image/)
  assert.match(styles, /\.page button\.insight-main\s*\{[^}]*color: #216156/)
  assert.match(styles, /\.insight-main-arrow[^}]*border-top: 1\.5px solid currentColor/)
  assert.match(styles, /\.search-bar\s*\{[^}]*background: rgba\(255, 255, 255, \.88\);[^}]*-webkit-backdrop-filter: blur\(10px\);[^}]*backdrop-filter: blur\(10px\);[^}]*box-shadow: 0 4px 16px rgba\(16, 42, 38, \.05\)/)
  assert.match(styles, /\.search-filter::before[^}]*background: rgba\(71, 100, 94, \.12\)/)
})

test('A1 surfaces carry the paper palette, rounded controls and consistent line icons', () => {
  const styles = read(directory + '/wrong-book.wxss')
  assert.doesNotMatch(styles, /z-index: -1/)
  assert.match(styles, /color: #102420;\s*font-size: 13px;\s*line-height: 1\.56/)
  const mode = read('subpackages/study/components/wrong-review-mode/index.wxss')
  assert.match(mode, /\.review-choice-surface/)
  assert.match(mode, /background: #135248; border-color: #135248/)
  assert.doesNotMatch(mode, /z-index: -1/)
  const meta = read(component + '/index.wxss')
  assert.match(meta, /\.subject-network \.subject-dot[^}]*background: #668899/)
  assert.match(meta, /\.analysis-panel[^]*?background: #f4faf7/)
  for (const icon of ['batch-manage', 'export']) {
    const svg = read('assets/images/wrong-book/' + icon + '.svg')
    assert.match(svg, /stroke-width="1\.85"/)
    assert.match(svg, /stroke-linecap="round"/)
    assert.match(svg, /stroke-linejoin="round"/)
  }
})

test('A1 uses the supplied landscape in its subpackage without stretching', () => {
  const template = read(`${directory}/wrong-book.wxml`)
  const source = template.match(/class="hero-landscape" src="([^"]+)" mode="([^"]+)"/)
  assert.ok(source)
  assert.equal(source[1], '/subpackages/study/assets/wrong-book/hero-landscape.jpg')
  assert.equal(source[2], 'aspectFill')
  assert.ok(fs.statSync(path.join(root, source[1])).size < 32 * 1024)
  assert.equal(fs.readFileSync(path.join(root, source[1])).subarray(0, 3).toString('hex'), 'ffd8ff')
  assert.doesNotMatch(template, /hero-brush-texture|scaleToFill/)
})

test('A1 keeps source and stem in card slots, preserving batch and navigation handlers', () => {
  const template = read(`${directory}/wrong-book.wxml`)
  const meta = read(`${component}/index.wxml`)
  assert.match(template, /card="{{true}}" data-id="{{question.id}}" bind:open="onQuestionTap"/)
  assert.match(template, /slot="source"/)
  assert.match(template, /slot="stem"/)
  assert.match(template, /bindlongpress="onQuestionLongPress"/)
  assert.match(template, /catchtap="onSelectControlTap"/)
  assert.match(meta, /card-status[^]*?catchtap="toggle"/)
  assert.match(meta, /open-question[^]*?catchtap="openQuestion"/)
  assert.match(meta, /analysisExpanded \? '收起解析' : '展开解析'/)
  assert.match(meta, /analysis-panel/)
  assert.match(meta, /analysisMounted && !blindMode/)
})

test('card metadata keeps records, inline analysis and full detail independent', () => {
  const definition = loadMeta()
  const events = []
  const instance = {
    data: { expanded: false, analysisExpanded: false, analysisMounted: false, blindMode: false },
    setData(patch) { Object.assign(this.data, patch) },
    triggerEvent(name) { events.push(name) },
  }
  Object.assign(instance, definition.methods)
  assert.equal(definition.options.multipleSlots, true)
  definition.methods.toggle.call(instance)
  assert.equal(instance.data.expanded, true)
  definition.methods.openQuestion.call(instance)
  assert.deepEqual(events, [])
  assert.equal(instance.data.analysisExpanded, true)
  assert.equal(instance.data.analysisMounted, true)
  assert.equal(instance.data.expanded, true)
  definition.methods.openQuestion.call(instance)
  assert.equal(instance.data.analysisExpanded, false)
  definition.methods.openDetail.call(instance)
  assert.deepEqual(events, ['open'])
  definition.methods.toggle.call(instance)
  assert.equal(instance.data.expanded, false)
})
