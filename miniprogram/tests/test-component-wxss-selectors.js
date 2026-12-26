const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

const root = path.resolve(__dirname, '..')
const read = filename => fs.readFileSync(path.join(root, filename), 'utf8')
const components = [
  'components/question-filter-panel/index',
  'subpackages/study/components/wrong-book-meta/index',
]

function selectors(source) {
  const styles = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import\s+[^;]+;/g, '')
  return Array.from(styles.matchAll(/([^{}]+)\{/g), match => match[1].trim())
    .filter(selector => !selector.startsWith('@'))
    .flatMap(selector => selector.split(',').map(part => part.trim()))
}

function classOnly(selector) {
  if (/[#\[\]]/.test(selector)) return false
  return /^[\s>+~]*$/.test(selector
    .replace(/\.[\w-]+/g, '')
    .replace(/::?(?:host|after|before|first-child|focus-visible)\b/g, ''))
}

test('selector check rejects component-incompatible tags, ids and attributes', () => {
  for (const selector of ['.filters button.option', '.status image', '#panel', '.option[disabled]', '.scope *']) {
    assert.equal(classOnly(selector), false, selector)
  }
  for (const selector of [':host', '.filters .filter-control.option', '.option-label::after', '.group:first-child', '.summary .card-status + .open-question']) {
    assert.equal(classOnly(selector), true, selector)
  }
})

for (const component of components) {
  test(component + ' uses component-compatible selectors including reduced-motion rules', () => {
    const source = read(component + '.wxss')
    const rules = selectors(source)
    assert.ok(rules.length > 20)
    assert.deepEqual(rules.filter(selector => !classOnly(selector)), [])
    const motion = source.slice(source.indexOf('@media (prefers-reduced-motion: reduce)'))
    assert.ok(selectors(motion).length > 0)
    assert.deepEqual(selectors(motion).filter(selector => !classOnly(selector)), [])
  })
}

test('filter controls and icon targets have explicit classes in the template', () => {
  const template = read(components[0] + '.wxml')
  const buttons = Array.from(template.matchAll(/<button\b[^>]*>/g), match => match[0])
  assert.ok(buttons.length >= 10)
  for (const button of buttons) assert.match(button, /class="[^"]*\bfilter-control\b/)
  for (const name of ['close-icon', 'subject-label', 'branch-icon', 'option-label', 'option-icon', 'range-picker', 'date-chevron']) {
    assert.ok(template.includes('class="' + name + '"'), name)
  }
  assert.ok(selectors(read('styles/motion-sheet-panel.wxss')).every(classOnly))
})

test('metadata chevrons retain explicit styles without changing long-press selection', () => {
  const template = read(components[1] + '.wxml')
  for (const name of ['status-chevron', 'analysis-chevron', 'analysis-detail-chevron']) {
    assert.ok(template.includes('class="' + name + '"'), name)
  }
  assert.match(template, /class="analysis-copy" user-select="{{true}}"/)
  const page = read('subpackages/study/wrong-book/wrong-book.wxml')
  assert.match(page, /bindlongpress="onQuestionLongPress"/)
  const stems = Array.from(page.matchAll(/<text\b[^>]*class="question-title"[^>]*>/g), match => match[0])
  assert.equal(stems.length, 2)
  for (const stem of stems) assert.doesNotMatch(stem, /user-select=/)
})
