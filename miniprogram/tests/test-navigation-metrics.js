const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function fixture(wx) {
  const module = { exports: {} }
  const read = name => fs.readFileSync(path.resolve(__dirname, '..', name), 'utf8')
  vm.runInNewContext(read('utils/navigation.js'), { wx, module })
  let definition
  vm.runInNewContext(read('components/premium-nav/premium-nav.js'), {
    Component(value) { definition = value }, require: () => module.exports,
  })
  const c = { ...definition.methods, data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch) } }
  return { c, definition, metrics: module.exports.getNavigationMetrics }
}

test('shared navigation metrics keep the header, title bounds and resize consistent', () => {
  let status = 59
  const f = fixture({ getWindowInfo: () => ({ statusBarHeight: status, windowWidth: 393 }),
    getMenuButtonBoundingClientRect: () => ({ top: status + 6, height: 32, left: 294, right: 381, width: 87 }) })
  f.definition.lifetimes.attached.call(f.c)
  assert.equal(f.c.data.navHeight, 103)
  assert.equal(f.c.data.contentHeight, 44)
  assert.equal(f.c.data.menuRight, 12)
  assert.equal(f.c.data.menuWidth, 87)
  assert.equal(f.metrics().navRightPadding, 107)
  status = 44
  f.definition.pageLifetimes.resize.call(f.c)
  assert.equal(f.c.data.navHeight, 88)
})

test('missing or throwing device APIs share the same navigation fallback', () => {
  for (const wx of [{}, { getWindowInfo() { throw Error('unavailable') },
    getMenuButtonBoundingClientRect() { throw Error('unavailable') } }]) {
    const f = fixture(wx)
    f.definition.lifetimes.attached.call(f.c)
    assert.equal(f.c.data.navHeight, f.metrics().navHeight)
    assert.equal(f.c.data.contentHeight, 44)
    assert.equal(f.c.data.menuWidth, 88)
  }
})
