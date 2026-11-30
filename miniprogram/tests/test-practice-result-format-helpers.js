const assert = require('node:assert/strict')
const { test } = require('node:test')
const { normalizePercent } = require('../subpackages/study/practice-result/utils/format-helpers')

test('normalizePercent: scales 0-1 to 0-100', () => {
  assert.equal(normalizePercent(0.75), 75)
})

test('normalizePercent: clamps 0-100 values', () => {
  assert.equal(normalizePercent(50), 50)
  assert.equal(normalizePercent(150), 100)
  assert.equal(normalizePercent(-10), 0)
})

test('normalizePercent: returns 0 for non-finite', () => {
  assert.equal(normalizePercent(NaN), 0)
  assert.equal(normalizePercent(Infinity), 0)
})
