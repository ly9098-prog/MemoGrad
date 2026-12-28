const assert = require('node:assert/strict')
const { test } = require('node:test')
const {
  createSubjectSheetController,
} = require('../subpackages/study/practice/utils/subject-sheet-controller')

function createHarness(overrides = {}) {
  const state = {
    alive: true,
    visible: false,
    closing: false,
    closeTimer: null,
    patches: [],
    callbacks: [],
    timers: [],
    cleared: [],
  }
  const controller = createSubjectSheetController({
    getCloseTimer: () => state.closeTimer,
    setCloseTimer: timer => { state.closeTimer = timer },
    clearTimeout: timer => state.cleared.push(timer),
    setData: (patch, callback) => {
      state.patches.push(patch)
      if (callback) state.callbacks.push(callback)
    },
    isVisible: () => state.visible,
    isClosing: () => state.closing,
    isPageAlive: () => state.alive,
    setTimeout: (callback, delay) => {
      const timer = { callback, delay }
      state.timers.push(timer)
      return timer
    },
    ...overrides,
  })
  return { controller, state }
}

test('open clears a pending close timer and resets view flags', () => {
  const { controller, state } = createHarness()
  const timer = { id: 1 }
  state.closeTimer = timer

  controller.open()

  assert.deepEqual(state.cleared, [timer])
  assert.equal(state.closeTimer, null)
  assert.deepEqual(state.patches, [{ subjectSheetVisible: true, subjectSheetClosing: false }])
})

test('hide invokes callback immediately when already hidden', () => {
  const { controller, state } = createHarness()
  let called = false

  controller.hide(() => { called = true })

  assert.equal(called, true)
  assert.deepEqual(state.patches, [])
})

test('hide gives the physical close one bounded 520ms window and commits once', () => {
  const { controller, state } = createHarness()
  state.visible = true
  let called = false

  controller.hide(() => { called = true })

  assert.deepEqual(state.patches, [{ subjectSheetClosing: true }])
  state.callbacks[0]()
  assert.equal(state.timers.length, 1)
  assert.equal(state.timers[0].delay, 520)
  state.timers[0].callback()
  assert.deepEqual(state.patches[1], {
    subjectSheetVisible: false,
    subjectSheetClosing: false,
  })
  state.callbacks[1]()
  assert.equal(called, true)
})

test('a completed drag dismisses immediately without a second close timer', () => {
  const { controller, state } = createHarness()
  state.visible = true
  controller.hide(undefined, true)
  assert.equal(state.timers.length, 0)
  assert.deepEqual(state.patches, [{ subjectSheetVisible: false, subjectSheetClosing: false }])
})

test('hide is idempotent while closing and ignores page death', () => {
  const { controller, state } = createHarness()
  state.visible = true
  state.closing = true
  controller.hide()
  assert.equal(state.patches.length, 0)
  state.closing = false
  controller.hide()
  state.callbacks[0]()
  const patchCount = state.patches.length
  state.closing = true

  controller.hide()
  assert.equal(state.patches.length, patchCount)

  state.timers[0].callback()
  assert.equal(state.closeTimer, null)
  assert.equal(state.patches.length, patchCount + 1)
})

function sheetHarness() {
  const tree = require('../subpackages/study/practice/utils/subject-tree')
  const state = {
    subjectTree: tree.normalizeSubjectTree([
      { subject_id: 10, subject_code: 'math', display_name: '数学', children: [
        { subject_id: 11, display_name: '高等数学' },
      ] },
      { subject_id: 70, subject_code: 'exam408', display_name: '计算机综合', children: [
        { subject_id: 71, display_name: '数据结构', children: [{ subject_id: 72, display_name: '线性表' }] },
        { subject_id: 73, display_name: '操作系统' },
        { subject_id: 74, display_name: '计算机组成原理' },
        { subject_id: 75, display_name: '计算机网络' },
      ] },
    ]),
    data: {}, writes: [], selections: [], timers: [],
  }
  let controller
  controller = createSubjectSheetController({
    getSubjectTree: () => state.subjectTree,
    getSelectedSubjectId: () => 72,
    getSheetPages: () => state.data.subjectSheetPages,
    getCurrentIndex: () => state.data.subjectSheetCurrent,
    getCloseTimer: () => null, setCloseTimer() {}, clearTimeout() {},
    setData(patch, callback) { state.writes.push(patch); Object.assign(state.data, patch); if (callback) callback() },
    isVisible: () => state.data.subjectSheetVisible,
    isClosing: () => state.data.subjectSheetClosing,
    isPageAlive: () => true,
    setTimeout(callback, delay) { state.timers.push({ callback, delay }); return 1 },
    selectSubject: (...args) => state.selections.push(args),
  })
  controller.open()
  return { state, controller }
}

test('native swipe preserves the committed selection; programmatic, repeated and invalid events are ignored', () => {
  const { state, controller } = sheetHarness()
  assert.equal(state.data.subjectSheetPages[1].node_id, 71, 'opening restores the selected descendant path')
  const draft = state.data.subjectSheetDraft
  const before = state.writes.length
  for (const detail of [
    { current: 0, source: '' }, { current: 0, source: 'autoplay' },
    { current: 1, source: 'touch' }, { current: -1, source: 'touch' },
    { current: 9, source: 'touch' }, { current: 0.5, source: 'touch' },
    { current: '0', source: 'touch' }, {},
  ]) controller.change({ detail })
  assert.equal(state.writes.length, before)
  assert.equal(state.data.subjectSheetDraft, draft)
  controller.change({ detail: { current: 0, source: 'touch' } })
  assert.equal(state.data.subjectSheetCurrent, 0)
  assert.equal(state.data.subjectSheetDraft.subject_id, 72)
  const mathDraft = state.data.subjectSheetDraft
  const after = state.writes.length
  controller.change({ detail: { current: 0, source: 'touch' } })
  controller.change({ detail: { current: 9, source: 'touch' } })
  assert.equal(state.writes.length, after)
  assert.equal(state.data.subjectSheetDraft, mathDraft)
  assert.deepEqual(state.selections, [])
  controller.change({ detail: { current: 1, source: 'touch' } })
  assert.equal(state.data.subjectSheetCurrent, 1, 'native circular wrap can report either valid edge index')
  assert.equal(state.data.subjectSheetDraft.subject_id, 72)
})

test('cross-discipline swipe rejects offscreen selection and selects the current scope immediately', () => {
  const { state, controller } = sheetHarness()
  controller.change({ detail: { current: 0, source: 'touch' } })
  controller.stage(71)
  assert.deepEqual(state.selections, [], 'the offscreen subject cannot be committed')
  assert.equal(state.data.subjectSheetClosing, false)
  controller.stage(10)
  assert.deepEqual(state.selections, [[10, '数学（全部）', 10, true]])
  assert.equal(state.data.subjectSheetClosing, true)
})

test('browsing a branch never selects all; an explicit scope tap commits and closes once', () => {
  const { state, controller } = sheetHarness()
  controller.browse(70)
  controller.chooseCard(71)
  assert.equal(state.data.subjectSheetPages[1].node_id, 71)
  assert.equal(state.data.subjectSheetDraft.subject_id, 72)
  assert.deepEqual(state.selections, [])
  controller.browse(state.data.subjectSheetPages[1].back_id)
  assert.equal(state.data.subjectSheetPages[1].node_id, 70)
  assert.equal(state.data.subjectSheetDraft.subject_id, 72, 'returning preserves the draft')
  controller.chooseCard(71)
  controller.stage(71)
  assert.equal(state.data.subjectSheetDraft.display_name, '数据结构（全部）')
  assert.deepEqual(state.selections, [[71, '数据结构（全部）', 70, true]])
  assert.equal(state.data.subjectSheetClosing, true)
  controller.stage(71)
  assert.equal(state.selections.length, 1)
})

test('close after browsing preserves selection; foreign or disabled subjects cannot be selected', () => {
  const { state, controller } = sheetHarness()
  controller.browse(70)
  controller.chooseCard(71)
  controller.hide()
  state.timers.at(-1).callback()
  controller.open()
  assert.equal(state.data.subjectSheetDraft.subject_id, 72)
  controller.chooseCard(11)
  assert.equal(state.data.subjectSheetDraft.subject_id, 72)
  state.subjectTree = []
  controller.stage(71)
  assert.deepEqual(state.selections, [])
})

function practicePageHarness(guestMode, fetchSubjects) {
  const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm')
  const { subjectCatalogFixture } = require('./helpers/practice-page-fixture')
  const filename = path.resolve(__dirname, '../subpackages/study/practice/practice.js')
  const requests = [], timers = []
  let definition
  const catalog = subjectCatalogFixture()
  const platform = { getStorageSync: () => [], setStorageSync() {}, showToast() {} }
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    Page: value => { definition = value }, wx: platform, console,
    setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length },
    clearTimeout() {},
    require(name) {
      if (name === '../../../utils/api') return {
        createTraceId: () => 'subject-sheet-test',
        get: async (...args) => {
          requests.push(args)
          if (fetchSubjects) return fetchSubjects(...args)
          return guestMode ? { items: catalog } : catalog
        },
      }
      return require(path.resolve(path.dirname(filename), name))
    },
  }, { filename })
  const page = { ...definition, _pageAlive: true, _subjectsRequestSeq: 0,
    data: { ...JSON.parse(JSON.stringify(definition.data)), guestMode, count: 20, selectedMode: 'random' },
    setData(patch, callback) { Object.assign(this.data, patch); if (callback) callback() },
  }
  return { page, requests, timers }
}

test('opening while the catalog request is pending selects the final restored preference in the sheet', async () => {
  let resolveCatalog
  const { page } = practicePageHarness(false, () => new Promise(resolve => { resolveCatalog = resolve }))
  page.initDefaultSubject = tree => {
    page.setData({ selectedSubjectId: 81, selectedSubjectName: '高等数学', selectedSubjectHasChildren: false })
  }
  const load = page.loadPracticeSubjects({ skipAutostart: true })
  page.openSubjectSheet()
  resolveCatalog([
    { subject_id: 70, subject_code: 'exam408', display_name: '计算机综合', children: [
      { subject_id: 71, display_name: '数据结构' },
    ] },
    { subject_id: 80, subject_code: 'math', display_name: '数学', children: [
      { subject_id: 81, display_name: '高等数学' },
    ] },
  ])
  await load
  const activePage = page.data.subjectSheetPages[page.data.subjectSheetCurrent]
  assert.equal(activePage.root_id, 80)
  assert.equal(page.data.subjectSheetDraft.subject_id, 81)
  assert.equal(page.data.subjectSheetVisible, true)
})

for (const guestMode of [false, true]) {
  test(`${guestMode ? 'guest' : 'signed-in'}: real page selects IDs and scope immediately, retains count/mode, and loads only on start`, async () => {
    const { page, requests, timers } = practicePageHarness(guestMode)
    await page.loadPracticeSubjects({ skipAutostart: true })
    assert.equal(requests[0][0], guestMode ? '/guest/practice/subjects' : '/practice/subjects')
    if (guestMode) assert.equal(requests[0][2].auth, 'none')
    else assert.deepEqual(JSON.parse(JSON.stringify(requests[0][1])), { available_only: true })
    assert.equal(page.data.selectedSubjectId, 70)
    page._launchKnowledgePointId = 999
    page.openSubjectSheet()
    page.toggleParentExpansion({ detail: { current: 1, source: '' } })
    assert.equal(page.data.subjectSheetCurrent, 0, 'programmatic events cannot undo the 408 default')
    assert.equal(page.data.subjectSheetDraft.subject_id, 70)
    page.toggleParentExpansion({ detail: { current: 1, source: 'touch' } })
    assert.equal(page.data.subjectSheetDraft.subject_id, 70)
    assert.equal(page.data.selectedSubjectId, 70, 'swiping cannot change the committed practice subject')
    assert.equal(page._launchKnowledgePointId, 999)
    page.closeSubjectSheet()
    timers.at(-1).callback()
    page.openSubjectSheet()
    assert.equal(page.data.subjectSheetCurrent, 0, 'cancel and reopen restore the committed discipline')
    assert.equal(page.data.subjectSheetDraft.subject_id, 70)
    page.chooseChildSubject({ currentTarget: { dataset: { subjectId: 71 } } })
    assert.equal(page.data.selectedSubjectId, 71)
    assert.equal(page.data.subjectSheetClosing, true, 'a leaf tap selects and starts closing immediately')
    assert.equal(page.data.selectedSubjectHasChildren, false)
    assert.equal(page._launchKnowledgePointId, null, 'changing the confirmed scope clears old launch constraints')
    assert.equal(page.data.count, 20)
    assert.equal(page.data.selectedMode, 'random')
    assert.equal(requests.length, 1, 'selecting a subject never prematurely loads a question batch')
    const params = page._buildQuestionRequestParams()
    assert.equal(params.subject_id, 71)
    assert.equal(params.include_children, false)
    assert.equal(params.count, 20)
    assert.deepEqual(Array.from(page._getPracticeSubjectScopeIds(71, false)), [71])
    timers.at(-1).callback()
    page.openSubjectSheet()
    assert.equal(page.data.subjectSheetDraft.subject_id, 71)
    page.chooseParentSubject({ currentTarget: { dataset: { subjectId: 70 } } })
    assert.equal(page._buildQuestionRequestParams().include_children, true)
    assert.deepEqual(Array.from(page._getPracticeSubjectScopeIds(70, true)).sort(), [70, 71, 72, 73, 74])
    page._readPendingSubmission = () => null
    page._setPracticeUnloadGuard = () => {}
    let loads = 0
    page._loadQuestions = async () => { loads += 1 }
    const controller = page._startPracticeController()
    await controller.start()
    assert.equal(loads, 1)
  })
}

test('sheet uses reachable subject tabs and a four-tile subject grid with counts', () => {
  const fs = require('node:fs'), path = require('node:path')
  const wxml = fs.readFileSync(path.resolve(__dirname, '../subpackages/study/practice/practice.wxml'), 'utf8')
  const css = fs.readFileSync(path.resolve(__dirname, '../subpackages/study/practice/practice.wxss'), 'utf8')
  const sheet = wxml.slice(wxml.indexOf('<motion-sheet class="subject-sheet-layer'), wxml.indexOf('<view class="practice route-enter-opacity'))
  assert.match(sheet, /class="subject-root-tab /)
  assert.match(sheet, /aria-role="tab" aria-selected=/)
  assert.match(sheet, /scroll-into-view="{{'subject-root-' \+ subjectSheetCurrent}}"/)
  assert.match(sheet, /class="subject-options-grid"/)
  assert.match(sheet, /subject.question_count/)
  assert.match(sheet, /subjectsLoading/)
  assert.match(sheet, /subjectsLoadFailed/)
  assert.match(sheet, /bindtap="loadPracticeSubjects"/)
  assert.ok(!/mini-choice|subject-discipline-dot|subject-sheet-confirm/.test(sheet))
  assert.match(css, /min-height:88px/)
  assert.match(css, /font-size:max\(26rpx,14px\)/)
  assert.match(css, /subject-root-tab::after/)
  assert.match(css, /prefers-reduced-motion/)
})

test('list viewport is stable across branches and capped for long catalogs and short screens', () => {
  const { state, controller } = sheetHarness()
  const initialHeight = state.data.subjectSheetHeight
  assert.equal(initialHeight, 252)
  controller.browse(70)
  controller.chooseCard(71)
  assert.equal(state.data.subjectSheetHeight, initialHeight)
  const { buildSubjectSheetView } = require('../subpackages/study/practice/utils/subject-sheet-view')
  assert.equal(buildSubjectSheetView([{ subject_id: 1, children: [] }]).subjectSheetHeight, 56)
  const many = { subject_id: 1, children: Array.from({ length: 20 }, (_, i) => ({ subject_id: i + 2 })) }
  assert.equal(buildSubjectSheetView([many]).subjectSheetHeight, 252)
  const fs = require('node:fs'), path = require('node:path')
  const wxml = fs.readFileSync(path.resolve(__dirname, '../subpackages/study/practice/practice.wxml'), 'utf8')
  assert.match(wxml, /height: min\(\{\{subjectSheetHeight \|\| 64\}\}px, 50vh\)/)
  assert.match(wxml, /scroll-y enhanced bounces="{{false}}"/)
})

test('direct root tabs switch discipline without discarding the current selection', () => {
  const { state, controller } = sheetHarness()
  const draft = state.data.subjectSheetDraft
  controller.change({ currentTarget: { dataset: { index: 0 } } })
  assert.equal(state.data.subjectSheetCurrent, 0)
  assert.equal(state.data.subjectSheetDraft, draft)
  controller.change({ detail: { current: 0, source: '' } })
  assert.equal(state.data.subjectSheetDraft, draft)
  controller.change({ currentTarget: { dataset: { index: 50 } } })
  assert.equal(state.data.subjectSheetCurrent, 0)
})

test('compiled sheet retains circular/one-page behavior, available lists, immediate selection and empty states', {
  skip: !process.env.PRACTICE_SUBJECT_WXML && 'set PRACTICE_SUBJECT_WXML to the native WXML compiler output',
}, () => {
  const fs = require('node:fs'), vm = require('node:vm')
  const { subjectCatalogFixture } = require('./helpers/practice-page-fixture')
  const tree = require('../subpackages/study/practice/utils/subject-tree')
  const { buildSubjectSheetView } = require('../subpackages/study/practice/utils/subject-sheet-view')
  const context = vm.createContext({ window: { __webview_engine_version__: 0.02 }, console })
  vm.runInContext(fs.readFileSync(process.env.PRACTICE_SUBJECT_WXML, 'utf8'), context)
  const render = context.$gwx('subpackages/study/practice/practice.wxml')
  assert.equal(typeof render, 'function')
  const all = node => [node, ...(node.children || []).flatMap(child => child && typeof child === 'object' ? all(child) : [])]
  const byClass = (node, name) => all(node).filter(item => String((item.attr || {}).class || '').split(/\s+/).includes(name))
  const text = node => node == null ? '' : typeof node === 'object' ? (node.children || []).map(text).join('') : String(node)
  const base = { entryResolved: true, started: false, subjectSheetVisible: true }
  const initialRuler = all(render({ ...base, count: 5, selectedMode: 'random' }))
    .find(node => node.tag === 'wx-count-ruler')
  assert.ok(Array.isArray(initialRuler.attr.items), 'first render provides an Array before computed fields exist')
  assert.ok(Array.isArray(initialRuler.attr.ticks), 'first render provides typed tick data')
  assert.equal(initialRuler.attr.pointerLeft, 12.5, 'first render provides a numeric pointer position')
  const catalog = tree.normalizeSubjectTree(subjectCatalogFixture())
  const many = render({ ...base, ...buildSubjectSheetView(catalog, 71) })
  const swiper = byClass(many, 'subject-discipline-swiper')[0]
  assert.equal(swiper.attr.circular, true)
  assert.equal(swiper.attr.autoplay, false)
  assert.equal(Number(swiper.attr.displayMultipleItems), 1)
  assert.equal(byClass(many, 'subject-discipline-item').length, 4)
  const computer = byClass(many, 'subject-discipline-item')[0]
  assert.equal(byClass(computer, 'subject-option').length, 4)
  assert.equal(byClass(computer, 'subject-option').filter(option => option.attr.ariaPressed).length, 1,
    'single-selection toggles expose only the staged option as pressed')
  assert.ok(byClass(computer, 'subject-option').every(option => option.attr.ariaRole === 'button'))
  assert.equal(byClass(many, 'sheet-close-icon')[0].attr.src, '/assets/icons/mobile-controls/x.svg')
  assert.equal(byClass(computer, 'subject-option-icon').length, 0)
  assert.equal(byClass(computer, 'subject-scope-option').length, 1)
  assert.ok(text(byClass(computer, 'subject-scope-option')[0]).includes('全部计算机综合'))
  assert.equal(byClass(many, 'subject-root-tab').length, 4)
  assert.equal(byClass(many, 'subject-root-tab').filter(dot => dot.attr.class.includes('active')).length, 1)
  assert.equal(byClass(many, 'subject-sheet-footer').length, 0)
  assert.equal(byClass(many, 'subject-option-check').length, 1)
  assert.equal(byClass(many, 'subject-option-check')[0].attr.src,
    '/assets/icons/practice-subject/check.svg')
  const swiped = render({ ...base, ...buildSubjectSheetView(catalog, 71), subjectSheetCurrent: 1, subjectSheetDraft: null })
  assert.equal(byClass(swiped, 'subject-option').filter(option => option.attr.ariaPressed).length, 0)
  const single = render({ ...base, ...buildSubjectSheetView(catalog.slice(0, 1), 70) })
  assert.equal(byClass(single, 'subject-discipline-swiper')[0].attr.circular, false)
  assert.equal(byClass(single, 'subject-root-tabs').length, 0)
  assert.equal(byClass(single, 'subject-scope-check')[0].attr.src, '/assets/icons/practice-subject/check.svg')
  assert.equal(byClass(single, 'subject-option').filter(option => option.attr.ariaPressed).length, 0,
    'selecting the whole discipline never marks an individual option')
  const fresh = render({ ...base, ...buildSubjectSheetView(catalog) })
  assert.equal(byClass(fresh, 'subject-discipline-swiper')[0].attr.current, 0, 'fresh selection still opens the canonical 408 discipline')
  assert.equal(byClass(fresh, 'subject-option').filter(option => option.attr.ariaPressed).length, 0)
  assert.equal(byClass(fresh, 'subject-sheet-confirm').length, 0)
  const rawBranch = subjectCatalogFixture()
  rawBranch[1].children[0].children = [{ subject_id: 83, display_name: '微积分', children: [] }]
  const branchCatalog = tree.normalizeSubjectTree(rawBranch)
  const parent = render({ ...base, ...buildSubjectSheetView(branchCatalog, 80) })
  assert.equal(byClass(parent, 'subject-option-arrow')[0].attr.src,
    '/assets/icons/mobile-controls/chevron-right.svg')
  const branchView = buildSubjectSheetView(branchCatalog, 83)
  const branch = render({ ...base, ...branchView })
  const math = byClass(branch, 'subject-discipline-item')[branchView.subjectSheetCurrent]
  assert.equal(text(byClass(math, 'subject-discipline-title')[0]), '高等数学')
  assert.equal(byClass(math, 'subject-branch-back')[0].attr['data-subject-id'], 80)
  assert.equal(byClass(math, 'subject-branch-icon')[0].attr.src, '/assets/icons/mobile-controls/chevron-left.svg')
  assert.equal(text(byClass(math, 'subject-scope-option')[0]), '全部高等数学')
  assert.equal(text(byClass(math, 'subject-option-name')[1]), '微积分')
  const longName = '计算机系统与网络综合专项练习科目'
  const rawLong = [{ subject_id: 70, subject_code: 'exam408', display_name: '计算机综合', children: [
    { subject_id: 7000, display_name: '已停用科目', is_active: false },
    ...Array.from({ length: 9 }, (_, i) => ({ subject_id: 7001 + i, display_name: `${longName}${i}` })),
  ] }]
  const long = render({ ...base, ...buildSubjectSheetView(tree.normalizeSubjectTree(rawLong), 7009) })
  assert.equal(byClass(long, 'subject-discipline-scroll')[0].attr.scrollY, true)
  assert.equal(byClass(long, 'subject-option').length, 9, 'compact height never truncates the subject tree')
  assert.equal(byClass(long, 'subject-option').at(-1).attr['data-subject-id'], 7009)
  assert.equal(text(byClass(long, 'subject-option-name').at(-1)), `${longName}8`)
  assert.ok(!text(long).includes('已停用科目'))
  const leaf = render({ ...base, ...buildSubjectSheetView(catalog.slice(2, 3), 90) })
  assert.equal(text(byClass(leaf, 'subject-scope-option')[0]), '英语')
  assert.equal(byClass(leaf, 'subject-options-grid').length, 0)
  const empty = render({ ...base, ...buildSubjectSheetView([]) })
  assert.equal(byClass(empty, 'subject-discipline-swiper').length, 0)
  assert.equal(byClass(empty, 'subject-empty').length, 1)
  assert.equal(byClass(empty, 'subject-sheet-confirm').length, 0)

  for (const selectedMode of ['random', 'sequential', 'smart']) {
    for (const count of [5, 10, 20, 30]) {
      const computed = {}
      require('../subpackages/study/practice/utils/computed-fields-controller').createComputedFieldsController({
        getSelectedMode: () => selectedMode, getCount: () => count,
        getTotalQuestions: () => 0, getAnsweredCount: () => 0,
        setData: patch => Object.assign(computed, patch),
      }).update()
      // WCC validates array-valued component properties in its own VM realm.
      context.setupData = JSON.stringify({ ...base, ...computed, subjectSheetVisible: false, selectedMode, count, selectedSubjectId: 71 })
      const settings = render(vm.runInContext('JSON.parse(setupData)', context))
      const marks = byClass(settings, 'setting-check-icon')
      assert.equal(marks.length, 1, 'only the active mode carries a check; count selection uses the ruler')
      assert.ok(marks.every(mark => mark.attr.src === '/assets/icons/mobile-controls/check.svg'))
      const activeMode = byClass(settings, 'mode-card').find(card => card.attr.class.split(/\s+/).includes('active'))
      assert.equal(activeMode.attr['data-mode'], selectedMode)
      assert.equal(activeMode.attr.bindtap, 'chooseMode')
      assert.equal(byClass(activeMode, 'setting-check-icon').length, 1)
      const control = all(settings).find(node => node.tag === 'wx-count-ruler')
      if (selectedMode === 'sequential') {
        assert.equal(control, undefined)
        assert.match(text(byClass(settings, 'automatic-count')[0]), /章节诊断自动确定题量/)
        assert.equal(byClass(settings, 'session-count').length, 0)
      } else {
        assert.equal(control.attr.bindchange, 'setCount')
        const ruler = context.$gwx('subpackages/study/practice/components/count-ruler/index.wxml')(control.attr)
        const buttons = byClass(ruler, 'count-btn')
        assert.deepEqual(buttons.map(button => button.attr['data-count']), [5, 10, 20, 30])
        assert.ok(buttons.every(button => button.attr.bindtap === 'onChoose'))
        assert.deepEqual(buttons.filter(button => button.attr.ariaPressed).map(button => button.attr['data-count']), [count])
        assert.equal(byClass(ruler, 'ruler-pin').length, 1)
        assert.equal(text(byClass(settings, 'session-count')[0]), String(count))
        assert.equal(text(byClass(settings, 'session-duration')[0]), '约 ' + count * 2 + ' 分钟')
      }
      assert.equal(byClass(settings, 'hero-start')[0].attr.bindtap, 'startPractice', 'every mode retains the existing launch path')
      assert.equal(byClass(settings, 'hero-subject-arrow')[0].attr.src, '/assets/icons/mobile-controls/chevron-down.svg')
      assert.equal(byClass(settings, 'hero-config').length, 0, 'mode and count controls stay expanded')
    }
  }
  const preset = render({ ...base, selectedMode: 'random', count: 8, setupRulerLeft: 0 })
  const presetControl = all(preset).find(node => node.tag === 'wx-count-ruler')
  assert.equal(presetControl.attr.pointerLeft, 0)
  assert.equal(byClass(context.$gwx('subpackages/study/practice/components/count-ruler/index.wxml')(presetControl.attr), 'ruler-pin').length, 0)
  assert.equal(text(byClass(preset, 'session-count')[0]), '8')
  const guest = render({ ...base, subjectSheetVisible: false, settingsExpanded: true, guestMode: true, selectedMode: 'random', count: 5 })
  assert.equal(byClass(guest, 'mode-card-locked').length, 2)
  assert.ok(byClass(guest, 'mode-card-locked').every(card => !card.attr.bindtap))
  assert.ok(byClass(guest, 'mode-lock').every(icon => icon.attr.src === '/assets/icons/lock.svg'), 'existing guest lock images remain')
  const collapsed = render({ ...base, subjectSheetVisible: false, settingsExpanded: false })
  assert.equal(byClass(collapsed, 'panel-collapse-arrow').length, 0)
  assert.equal(byClass(collapsed, 'settings-panel').length, 1, 'legacy saved collapse state cannot hide the new controls')
  assert.equal(byClass(collapsed, 'config-chevron').length, 0)
  const error = render({ ...base, subjectSheetVisible: false, errorText: '科目加载失败' })
  assert.equal(byClass(error, 'setup-error-icon')[0].attr.src, '/assets/icons/mobile-controls/circle-exclamation-point.svg')
  assert.equal(byClass(error, 'setup-error-retry')[0].attr.bindtap, 'startPractice')
})

test('catalog reload drops a vanished setup selection while preserving an in-flight round', async () => {
  const { createPracticeSubjectLoadPageController } = require('../subpackages/study/practice/utils/practice-subject-load-page-adapter')
  for (const started of [false, true]) {
    let fallbacks = 0
    const page = {
      _pageAlive: true, _subjectsRequestSeq: 0,
      data: { guestMode: false, selectedSubjectId: 999, started },
      setData(patch) { Object.assign(this.data, patch) },
      _flattenSelectableSubjects: () => [],
      initDefaultSubject: () => { fallbacks += 1 },
    }
    await createPracticeSubjectLoadPageController(page, {
      api: { get: async () => [] }, filterSubjectTree: tree => tree,
      normalizeSubjectTree: tree => tree, wx: { showToast() {} },
    }).load({ preserveSelection: true, skipAutostart: true })
    assert.equal(fallbacks, started ? 0 : 1)
  }
})
