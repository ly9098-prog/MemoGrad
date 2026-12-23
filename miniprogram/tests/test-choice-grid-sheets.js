const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const root = path.resolve(__dirname, '..')

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8')
}

test('shared choice-sheet visual contract matches the review batch-size drawer', () => {
  const css = read('styles/choice-grid-sheet.wxss')

  assert.match(css, /\.mini-choice-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/)
  assert.match(css, /\.mini-choice-grid\s*\{[^}]*gap:\s*16rpx/)
  assert.match(css, /\.mini-choice-option\s*\{[^}]*min-height:\s*128rpx/)
  assert.match(css, /\.mini-choice-option\s*\{[^}]*border-radius:\s*24rpx/)
  assert.match(css, /\.mini-choice-option\.is-selected\s*\{[^}]*border-color:\s*#55C89B;[^}]*background:\s*#EAF9F4/)
  assert.match(css, /\.mini-choice-sheet-action\s*\{[^}]*min-height:\s*88rpx/)
  assert.match(css, /@media \(prefers-reduced-motion:\s*reduce\)/)
})

test('formula drawer uses the shared choice-sheet visual layer', () => {
  const markup = read('subpackages/formulas/library/index.wxml')
  const styles = read('subpackages/formulas/library/index.wxss')

  assert.match(styles, /@import\s+['"][^'"]*styles\/choice-grid-sheet\.wxss['"]/, 'formula drawer imports the shared sheet styles')
  assert.match(markup, /mini-choice-grid/, 'formula drawer keeps the shared grid class')
  assert.match(markup, /mini-choice-option/, 'formula drawer keeps the shared option class')
  assert.match(markup, /onTagSelect/, 'formula drawer preserves its selection handler')
})

test('practice subject drawer keeps its dedicated four-column-style grid and selection handlers', () => {
  const markup = read('subpackages/study/practice/practice.wxml')
  const styles = read('subpackages/study/practice/practice.wxss')

  assert.match(styles, /\.subject-options-grid\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
    'practice drawer keeps its own two-column discipline grid')
  assert.match(markup, /catchtap="chooseChildSubject"/, 'practice drawer preserves child-subject selection')
  assert.match(markup, /catchtap="chooseParentSubject"/, 'practice drawer preserves parent-scope selection')
  assert.match(markup, /catchtap="closeSubjectSheet"/, 'practice drawer preserves its close handler')
})

test('practice subject picker keeps circular horizontal swiping and stable action wiring', () => {
  const markup = read('subpackages/study/practice/practice.wxml')

  assert.match(markup, /<swiper[^>]*current="\{\{subjectSheetCurrent\}\}"/)
  assert.match(markup, /circular="\{\{subjectSheetPages\.length > 1\}\}"/)
  assert.match(markup, /autoplay="\{\{false\}\}"/)
  assert.match(markup, /display-multiple-items="1"/)
  assert.match(markup, /bindchange="toggleParentExpansion"/)
  assert.match(markup, /catchtap="chooseChildSubject"[^>]*data-subject-id="\{\{subject\.subject_id\}\}"/)
  assert.match(markup, /catchtap="chooseParentSubject"[^>]*data-subject-id="\{\{discipline\.node_id\}\}"/)
  assert.match(markup, /catchtap="closeSubjectSheet"/)
  assert.doesNotMatch(markup, /subject-sheet-confirm|data-action="confirm"/,
    'selecting a subject commits immediately; the drawer has no separate confirmation step')
})

test('wrong-detail diagnosis keeps two columns even on narrow phones', () => {
  const css = read('subpackages/study/wrong-detail/wrong-detail.wxss')
  const markup = read('subpackages/study/wrong-detail/wrong-detail.wxml')
  // The diagnosis drawer owns its compact design; shared option classes are not required.
  const gridRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector]) => /\.diagnosis-option-grid\b/.test(selector))
  assert.ok(gridRules.length > 0, 'diagnosis grid must have its own layout rule')
  assert.match(gridRules[0][2], /display:\s*grid/)
  assert.match(gridRules[0][2], /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/)
  for (const [, selector, declarations] of gridRules) {
    if (declarations.includes('grid-template-columns')) {
      assert.match(declarations, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
        `${selector.trim()} must retain two columns, including responsive overrides`)
    }
  }
  assert.match(markup, /class="diagnosis-option-grid"/)
  assert.match(markup, /bindtap="\{\{diagnosisTab === 'secondary' \? 'toggleDiagnosisSecondary' : 'selectDiagnosisPrimary'\}\}"/)
  assert.match(markup, /class="diagnosis-option [^"]*\? 'selected' : ''/)
  assert.match(markup, /aria-pressed="\{\{diagnosisTab === 'secondary' \? !!diagnosisSecondaryMap\[item\.type\] : diagnosisPrimary === item\.type\}\}"/)
  assert.match(css, /\.diagnosis-option\.selected\s*\{[^}]*border-color:[^;]+;[^}]*background:/)
  assert.match(markup, /class="diagnosis-save"[^>]*disabled="\{\{diagnosisSaving\}\}"[^>]*bindtap="saveDiagnosis"/)
})
