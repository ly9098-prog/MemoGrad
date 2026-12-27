const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const root = path.resolve(__dirname, '..')
const read = filename => fs.readFileSync(path.join(root, filename), 'utf8')
const styles = read('pages/pomodoro/atmosphere.wxss')
const template = read('pages/pomodoro/pomodoro.wxml')

test('timer owns its backdrop without a main-package dependency on stats subpackage assets', () => {
  assert.match(template, /class="timer-atmosphere atmosphere-\{\{phase\}\}" aria-hidden="true"/)
  assert.match(template, /src="\/assets\/images\/pomodoro\/quiet-landscape-\{\{themeMode\}\}\.svg"/)
  assert.doesNotMatch(template, /subpackages\/productivity\/pomodoro-stats\/assets/)
  assert.match(styles, /\.timer-atmosphere\s*\{[^}]*position:\s*absolute;[^}]*pointer-events:\s*none/)
  for (const theme of ['light', 'dark']) {
    const filename = path.join(root, 'assets/images/pomodoro', `quiet-landscape-${theme}.svg`)
    const svg = fs.readFileSync(filename, 'utf8')
    assert.match(svg, /viewBox="0 0 750 760"/)
    assert.doesNotMatch(svg, /<script|<image|<foreignObject|https?:\/\/(?!www\.w3\.org\/2000\/svg)/)
    assert.ok(fs.statSync(filename).size < 5 * 1024)
  }
})

test('backdrop has both themes, quieter running state and no animation or canvas-ancestor transforms', () => {
  assert.match(styles, /\.page\.theme-dark\s*\{[^}]*--atmosphere-base:/)
  assert.match(styles, /\.atmosphere-running\s*\{\s*opacity:\s*\.32/)
  assert.match(styles, /\.atmosphere-break\s*\{\s*opacity:\s*\.65/)
  assert.doesNotMatch(styles, /\btransform:|\bfilter:|\banimation:|\btransition:|@keyframes/)
  const pageStyles = read('pages/pomodoro/pomodoro.wxss')
  assert.match(pageStyles, /@import '\.\/atmosphere.wxss';/)
  assert.match(pageStyles, /\.page-inner\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*1/)
  assert.ok(template.indexOf('timer-atmosphere') < template.indexOf('page-inner'))
  assert.match(template, /<cover-view wx:if="\{\{showEndConfirm\}\}"/)
})
