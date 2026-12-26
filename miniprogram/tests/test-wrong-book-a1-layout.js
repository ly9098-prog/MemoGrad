const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')

const root = path.resolve(__dirname, '..')
const read = filename => fs.readFileSync(path.join(root, filename), 'utf8')
const directory = 'subpackages/study/wrong-book'
const component = 'subpackages/study/components/wrong-book-meta'

test('A1 uses the supplied landscape in its subpackage without stretching', () => {
  const template = read(`${directory}/wrong-book.wxml`)
  const source = template.match(/class="hero-landscape" src="([^"]+)" mode="([^"]+)"/)
  assert.ok(source)
  assert.equal(source[1], '/subpackages/study/assets/wrong-book/hero-landscape.jpg')
  assert.equal(source[2], 'aspectFill')
  assert.ok(fs.statSync(path.join(root, source[1])).size < 150 * 1024)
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
  assert.match(meta, /aria-label="打开错题详情与解析"/)
})

test('card metadata keeps record disclosure separate from opening the original detail flow', () => {
  let definition
  vm.runInNewContext(read(`${component}/index.js`), { Component(value) { definition = value } })
  const events = []
  const instance = {
    data: { expanded: false },
    setData(patch) { Object.assign(this.data, patch) },
    triggerEvent(name) { events.push(name) },
  }
  assert.equal(definition.options.multipleSlots, true)
  definition.methods.toggle.call(instance)
  assert.equal(instance.data.expanded, true)
  definition.methods.openQuestion.call(instance)
  assert.deepEqual(events, ['open'])
  assert.equal(instance.data.expanded, true)
  definition.methods.toggle.call(instance)
  assert.equal(instance.data.expanded, false)
})
