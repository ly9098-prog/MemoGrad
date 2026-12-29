const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { spawnSync } = require('node:child_process')
const { test } = require('node:test')
const teacher = require('../utils/ai-teacher-408')

const root = path.resolve(__dirname, '..')
const compiler = process.env.WECHAT_WCC || '/mnt/d/Code/WeixinDev/微信web开发者工具/resources/app.asar.unpacked/node_modules/wcc-exec/wcc.exe'
const statsFile = 'subpackages/productivity/pomodoro-stats/index.wxml'
const examFile = 'subpackages/exam/result/index.wxml'
const flat = node => node && typeof node === 'object' ? [node, ...(node.children || []).flatMap(flat)] : []
const has = (node, name) => String(node.attr?.class || '').split(/\s+/).includes(name)
const text = node => typeof node === 'object' ? (node.children || []).map(text).join('') : String(node)

test('device template contracts also run on CI without the native compiler', () => {
  const stats = fs.readFileSync(path.join(root, statsFile), 'utf8')
  assert.match(stats, /class="chart-mode-pane trend[^\n]*chart-mode-pane-active/)
  assert.match(stats, /wx:if="\{\{!trendHasData\}\}"/)
  assert.match(stats, /近 7 日暂无专注记录/)
  const exam = fs.readFileSync(path.join(root, examFile), 'utf8')
  assert.equal((exam.match(/<motion-sheet\s/g) || []).length, 1)
  assert.match(exam, /<picker[^>]*bindchange="selectTeacherQuestion"/)
  assert.match(exam, /<fit-scroll[^>]*content="[^"\n]*teacherActionsExpanded/)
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
    teacherPrimaryActions: teacher.PRIMARY_ACTIONS, teacherMoreActions: teacher.MORE_ACTIONS }
  for (const state of [{}, { teacherActionsExpanded: true }, { teacherLoading: true },
    { teacherErrorText: '网络暂不可用' }, { teacherResult: { title: '本题核心考点', summary: '复盘结论', sections: [], knowledgePoints: [] } },
    { teacherActionsExpanded: true, teacherResult: { title: '本题核心考点', summary: '复盘结论', sections: [], knowledgePoints: [] } }]) {
    const tree = render(examFile, { ...base, ...state })
    const nodes = flat(tree)
    assert.equal(nodes.filter(node => node.tag === 'wx-motion-sheet').length, 1)
    assert.equal(nodes.filter(node => node.tag === 'wx-fit-scroll').length, 1)
    assert.equal(nodes.find(node => node.tag === 'wx-fit-scroll').attr.content[3], !!state.teacherActionsExpanded,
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
    }
    if (state.teacherErrorText) assert.equal(nodes.find(node => has(node, 'teacher-retry')).attr.bindtap, 'retry408Teacher')
    if (state.teacherResult) assert.ok(text(tree).includes('复盘结论'))
  }
})
