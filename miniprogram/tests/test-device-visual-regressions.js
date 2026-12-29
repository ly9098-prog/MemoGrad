const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { spawnSync } = require('node:child_process')
const { createRequire } = require('node:module')
const { test } = require('node:test')
const teacher = require('../utils/ai-teacher-408')
const disclosure = require('../subpackages/exam/utils/teacher-disclosure')

test('exam disclosure stages mount/measure/frame, cancels races and removes collapsed height', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = []
  const page = { ...disclosure.methods, _pageAlive: true,
    data: { ...disclosure.emptyState(), teacherSheetVisible: true },
    setData(patch, callback) { Object.assign(this.data, patch); if (callback) callback() },
    _measureTeacherExtra(callback) { pending.push(callback) },
  }
  page.toggleTeacherActions()
  assert.equal(page.data.teacherExtraMounted, true)
  assert.equal(page.data.teacherExtraVisible, false)
  pending.shift()({ height: 180.5 })
  t.mock.timers.tick(16)
  assert.equal(page.data.teacherExtraHeight, 181)
  assert.equal(page.data.teacherExtraVisible, true)
  page.toggleTeacherActions()
  assert.equal(page.data.teacherExtraHeight, 0)
  assert.equal(page.data.teacherExtraVisible, false)
  t.mock.timers.tick(40)
  assert.equal(page.data.teacherExtraHeight, 0)
  page.toggleTeacherActions()
  pending.shift()({ height: 210 })
  t.mock.timers.tick(16)
  assert.equal(page.data.teacherExtraHeight, 210)
  t.mock.timers.tick(200)
  assert.equal(page.data.teacherExtraMounted, true)
  page.toggleTeacherActions()
  t.mock.timers.tick(234)
  assert.equal(page.data.teacherExtraMounted, false)
  assert.equal(page.data.teacherExtraHeight, 0)
  page.toggleTeacherActions()
  page.resetTeacherDisclosure()
  pending.shift()({ height: 300 })
  t.mock.timers.tick(300)
  assert.equal(page.data.teacherExtraMounted, false)
  page.toggleTeacherActions()
  pending.shift()({ height: 200 })
  page._clearTeacherExtraTimers()
  page._pageAlive = false
  t.mock.timers.tick(500)
  assert.equal(page.data.teacherExtraHeight, 200)
})

const root = path.resolve(__dirname, '..')
const compiler = process.env.WECHAT_WCC || '/mnt/d/Code/WeixinDev/微信web开发者工具/resources/app.asar.unpacked/node_modules/wcc-exec/wcc.exe'
const statsFile = 'subpackages/productivity/pomodoro-stats/index.wxml'
const examFile = 'subpackages/exam/result/index.wxml'
const flat = node => node && typeof node === 'object' ? [node, ...(node.children || []).flatMap(flat)] : []
const has = (node, name) => String(node.attr?.class || '').split(/\s+/).includes(name)
const text = node => typeof node === 'object' ? (node.children || []).map(text).join('') : String(node)

function examPageData(definitionOnly = false) {
  const filename = path.join(root, 'subpackages/exam/result/index.js')
  let definition
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    require: createRequire(filename), getApp: () => ({ getAiTeacher: () => teacher }),
    Page(value) { definition = value },
  })
  return definitionOnly ? definition : definition.data
}

test('exam page cancels pending content animation on question/action/close/hide/resize/unload', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const page = examPageData(true)
  page.data = structuredClone(page.data)
  page._pageAlive = true
  page._teacherRequestSeq = 0
  page.data.reviewQuestions = [{ questionId: 2, position: 2 }]
  page.setData = function(patch, callback) { Object.assign(this.data, patch); if (callback) callback() }
  const pending = []
  page._measureTeacherExtra = callback => pending.push(callback)
  page._exam408TeacherController = () => ({ run: async () => ({}) })
  for (const cleanup of [() => page._selectQuestion(0), () => page.close408Teacher(),
    () => page.onHide(), () => page.onResize(), () => page.run408Teacher('core_concept')]) {
    page.data.teacherSheetVisible = true
    page.toggleTeacherActions()
    await cleanup()
    pending.shift()({ height: 190 })
    t.mock.timers.tick(500)
    assert.equal(page.data.teacherExtraHeight, 0)
    assert.equal(page.data.teacherExtraMounted, false)
  }
  page.data.teacherSheetVisible = true
  page.toggleTeacherActions()
  pending.shift()({ height: 190 })
  page.onUnload()
  t.mock.timers.tick(500)
  assert.equal(page.data.teacherExtraHeight, 0)
})

test('exam review uses scoped library icons and overrides native mini-button layout', () => {
  const actions = examPageData().teacherPrimaryActions
  assert.deepEqual(Array.from(actions, item => item.action), teacher.PRIMARY_ACTIONS.map(item => item.action))
  actions.forEach((item, index) => {
    assert.equal(item.label, teacher.PRIMARY_ACTIONS[index].label)
    assert.equal(item.shortLabel, teacher.PRIMARY_ACTIONS[index].shortLabel)
    assert.ok(item.icon.startsWith('/assets/icons/exam-review/'))
    const icon = fs.readFileSync(path.join(root, item.icon), 'utf8')
    assert.match(icon, /stroke-width="1.8"/)
    assert.match(icon, /stroke="#49645A"/)
  })
  const styles = fs.readFileSync(path.join(root, 'subpackages/exam/result/ai-review-sheet.wxss'), 'utf8')
  assert.match(styles, /clip-path 260ms cubic-bezier\(\.22,\.61,\.36,1\)/)
  assert.match(styles, /transition-duration: 200ms, 100ms, 200ms/)
  assert.match(styles, /translateY\(8px\)/)
  assert.match(styles, /prefers-reduced-motion: reduce/)
  const row = styles.match(/\.teacher-sheet \.ai-deep-actions \.ai-deep-action \{([^}]+)\}/)[1]
  for (const rule of ['display: flex', 'justify-content: flex-start', 'text-align: left', 'min-height: 56px', 'gap: 12px']) assert.ok(row.includes(rule), rule)
})

test('device template contracts also run on CI without the native compiler', () => {
  const stats = fs.readFileSync(path.join(root, statsFile), 'utf8')
  assert.match(stats, /class="chart-mode-pane trend[^\n]*chart-mode-pane-active/)
  assert.match(stats, /wx:if="\{\{!trendHasData\}\}"/)
  assert.match(stats, /近 7 日暂无专注记录/)
  const exam = fs.readFileSync(path.join(root, examFile), 'utf8')
  assert.equal((exam.match(/<motion-sheet\s/g) || []).length, 1)
  assert.match(exam, /<picker[^>]*bindchange="selectTeacherQuestion"/)
  assert.match(exam, /<fit-scroll[^>]*content="[^"\n]*teacherExtraHeight/)
  assert.match(exam, /bindtap="close408Teacher"/)
})

test('native templates keep the trend/empty state visible and the exam actions operable', t => {
  if (!fs.existsSync(compiler)) return t.skip('WeChat WXML compiler is unavailable')
  const compiled = spawnSync(compiler, [statsFile, examFile,
    'components/ai-teacher-content/content.wxml', 'components/ai-teacher-content/actions.wxml'],
  { cwd: root, encoding: 'utf8', timeout: 30000, maxBuffer: 4e6 })
  assert.equal(compiled.status, 0, compiled.stderr)
  const context = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(compiled.stdout, context)
  const render = (file, data) => {
    context.fixtureJSON = JSON.stringify(data)
    return context.$gwx(file)(vm.runInContext('JSON.parse(fixtureJSON)', context))
  }
  for (const date of ['2026-12-29', '2026-12-28', '2026-11-01']) {
    for (const trendHasData of [true, false]) {
      const tree = render(statsFile, { contentReady: true, chartMode: 'bar', barCanvasMounted: true,
        trendHasData, selectedDate: date, trends: [{ date: '2026-12-29', duration_sec: 1500 }] })
      const nodes = flat(tree)
      const trend = nodes.find(node => has(node, 'trend'))
      assert.ok(has(trend, 'chart-mode-pane-active'), 'the selected pane must be visible, including its empty state')
      assert.equal(nodes.filter(node => has(node, 'chart-mode-pane-active')).length, 1)
      assert.equal(text(trend).includes('近 7 日暂无专注记录'), !trendHasData)
    }
  }

  const base = { teacherSheetVisible: true, reviewQuestionIndex: 0, teacherActionsExpanded: false,
    reviewQuestions: [{ questionId: 2, position: 2, title: '第 2 题 · 未作答' }],
    teacherPrimaryActions: examPageData().teacherPrimaryActions, teacherMoreActions: teacher.MORE_ACTIONS }
  for (const state of [{}, { teacherActionsExpanded: true }, { teacherLoading: true },
    { teacherErrorText: '网络暂不可用' }, { teacherResult: { title: '本题核心考点', summary: '复盘结论', sections: [], knowledgePoints: [] } },
    { teacherActionsExpanded: true, teacherResult: { title: '本题核心考点', summary: '复盘结论', sections: [], knowledgePoints: [] } }]) {
    const tree = render(examFile, { ...base, ...state, teacherExtraMounted: !!state.teacherActionsExpanded,
      teacherExtraVisible: !!state.teacherActionsExpanded, teacherExtraHeight: state.teacherActionsExpanded ? 200 : 0 })
    const nodes = flat(tree)
    assert.equal(nodes.filter(node => node.tag === 'wx-motion-sheet').length, 1)
    if (!state.teacherLoading) {
      assert.equal(nodes.filter(node => has(node, 'teacher-extra-body')).length, state.teacherActionsExpanded ? 1 : 0)
      assert.equal(nodes.find(node => has(node, 'teacher-extra-transition')).attr.style, 'height:' + (state.teacherActionsExpanded ? 200 : 0) + 'px;')
    }
    assert.equal(nodes.filter(node => node.tag === 'wx-fit-scroll').length, 1)
    assert.equal(nodes.find(node => node.tag === 'wx-fit-scroll').attr.content[3], state.teacherActionsExpanded ? 200 : 0,
      'expanding more directions must resize the reader even after a result is shown')
    const head = nodes.find(node => has(node, 'teacher-sheet-head'))
    const picker = flat(head).find(node => node.tag === 'wx-picker')
    assert.equal(picker.attr.bindchange, 'selectTeacherQuestion')
    assert.ok(text(head).includes('第 2 题 · 未作答'))
    assert.equal(flat(head).find(node => has(node, 'teacher-sheet-close')).attr.bindtap, 'close408Teacher')
    const primary = nodes.find(node => has(node, 'ai-deep-actions'))
    if (state.teacherLoading) {
      assert.equal(primary, undefined)
      assert.ok(picker.attr.disabled)
    } else {
      const buttons = flat(primary).filter(node => node.tag === 'wx-button')
      assert.deepEqual(buttons.map(node => node.attr['data-action']),
        ['explain_options', 'core_concept', 'explain_correct', 'connect_knowledge'])
      assert.ok(buttons.every(node => node.attr.bindtap === 'select408TeacherAction'))
      assert.ok(buttons.every(node => node.attr.size === 'mini'), 'avoid native fixed-width default buttons')
      assert.equal(nodes.find(node => has(node, 'ai-deep-more')).attr.bindtap, 'toggleTeacherActions')
      assert.equal(nodes.find(node => has(node, 'ai-deep-more-arrow-icon')).attr.src, '/assets/icons/exam-review/chevron-down.svg')
    }
    if (state.teacherErrorText) assert.equal(nodes.find(node => has(node, 'teacher-retry')).attr.bindtap, 'retry408Teacher')
    if (state.teacherResult) assert.ok(text(tree).includes('复盘结论'))
  }
})
