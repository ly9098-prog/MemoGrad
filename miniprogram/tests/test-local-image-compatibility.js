const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

const root = path.resolve(__dirname, '..')
const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp'])

test('packaged images do not require the network-only WebP decoder', () => {
  const images = []
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['tests', 'node_modules', '.git'].includes(entry.name)) continue
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (imageExtensions.has(path.extname(file).toLowerCase())) images.push(file)
    }
  }
  walk(root)
  assert.ok(images.length > 10)
  for (const file of images) {
    const bytes = fs.readFileSync(file)
    const relative = path.relative(root, file)
    assert.notEqual(path.extname(file).toLowerCase(), '.webp', relative)
    assert.ok(!(bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.toString('ascii', 8, 12) === 'WEBP'), `${relative} is WebP with a different extension`)
  }
})

test('device cover references resolve to the converted image formats', () => {
  const covers = [
    ['subpackages/exam/paper-list/index.wxml', 'subpackages/exam/paper-list/assets/answer-sheet.png'],
    ['subpackages/account/notifications/index.wxml', 'subpackages/account/notifications/flight.jpg'],
    ['subpackages/formulas/components/formula-card/index.js', 'subpackages/formulas/assets/folio/bg-celadon.jpg'],
    ['subpackages/formulas/components/formula-card/index.js', 'subpackages/formulas/assets/folio/bg-bamboo.jpg'],
  ]
  for (const [source, image] of covers) {
    const markup = fs.readFileSync(path.join(root, source), 'utf8')
    assert.doesNotMatch(markup, /\.webp\b/)
    const bytes = fs.readFileSync(path.join(root, image))
    if (image.endsWith('.png')) assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a')
    else assert.equal(bytes.toString('hex', 0, 3), 'ffd8ff')
  }
})
