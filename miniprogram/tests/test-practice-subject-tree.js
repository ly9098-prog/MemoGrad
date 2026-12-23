const assert = require('node:assert/strict')
const { test } = require('node:test')
const {
  normalizeSubjectTree,
  flattenSelectableSubjects,
  subjectMark,
  subjectIconMeta,
  decorateRecentSubjects,
  findParentSubjectId,
  subjectHasChildren,
  getPracticeSubjectScopeIds,
} = require('../subpackages/study/practice/utils/subject-tree')
const {
  buildSubjectSheetView,
  buildSubjectSheetPage,
} = require('../subpackages/study/practice/utils/subject-sheet-view')

const rawTree = [
  {
    id: 408,
    name: '计算机综合',
    code: 'exam408',
    parent_id: null,
    level: 1,
    sort_order: 1,
    children: [
      { subject_id: 2, display_name: '数据结构', parent_id: 408, level: 2, sort_order: 2, children: [] },
      { subject_id: 1, display_name: '组成原理', parent_id: 408, level: 2, sort_order: 1, children: [] },
      { subject_id: 9, display_name: '停用科目', parent_id: 408, level: 2, is_active: false, children: [] },
    ],
  },
  { subject_id: 20, display_name: '线性代数', parent_id: 19, level: 2, sort_order: 2 },
  { subject_id: 21, display_name: '高等数学', parent_id: 19, level: 2, sort_order: 1 },
]

function buildTree() {
  return normalizeSubjectTree(rawTree)
}

test('normalizes aliases, sorting, orphan children and presentation fields', () => {
  const tree = buildTree()
  assert.deepEqual(tree.map(item => item.subject_id), [21, 408, 20])
  const computerRoot = tree.find(item => item.subject_id === 408)
  assert.deepEqual(computerRoot.children.map(item => item.subject_id), [1, 2])
  assert.equal(computerRoot.flat_children.length, 2)
  assert.equal(computerRoot.descendant_count, 2)
  assert.deepEqual(computerRoot.flat_children[0], {
    subject_id: 1,
    display_name: '组成原理',
    raw_display_name: '组成原理',
    parent_id: 408,
    level: 2,
    has_children: false,
    depth: 1,
    indent_rpx: 0,
  })
  assert.equal(computerRoot.icon_type, 'computer')
  assert.equal(computerRoot.icon_mark, '')
  assert.equal(computerRoot.icon_src, '/assets/icons/practice-subject/monitor.svg')
  assert.deepEqual(normalizeSubjectTree([]), [])
})

test('flattens children before roots and preserves aggregate labels', () => {
  const tree = buildTree()
  const available = flattenSelectableSubjects(tree)
  assert.deepEqual(available.map(item => item.subject_id), [21, 1, 2, 408, 20])
  assert.deepEqual(available.find(item => item.subject_id === 408), {
    subject_id: 408,
    display_name: '计算机综合（全部）',
    parent_subject_id: 408,
    has_children: true,
  })
  assert.deepEqual(flattenSelectableSubjects(null), [])
})

test('builds subject marks and icons without page state', () => {
  assert.equal(subjectMark('数据结构'), '</>')
  assert.equal(subjectMark('高等数学'), 'Σ')
  assert.equal(subjectMark('英语'), 'A')
  assert.equal(subjectMark('政治'), '政')
  assert.equal(subjectMark(''), '·')
  assert.deepEqual(subjectIconMeta('计算机', 'data_structure'), {
    type: 'computer',
    mark: '',
    src: '/assets/icons/practice-subject/monitor.svg',
  })
  assert.equal(subjectIconMeta('高等数学').src, '/assets/icons/practice-subject/code-xml.svg')
  assert.equal(subjectIconMeta('未知').src, '')
})

test('decorates recent subjects and resolves tree relationships', () => {
  const tree = buildTree()
  const recent = decorateRecentSubjects([
    { subject_id: 2, display_name: '数据结构', parent_subject_id: 408, has_children: true },
    { subject_id: 408, display_name: '计算机综合', parent_subject_id: 408, has_children: true },
  ], id => subjectHasChildren(id, tree))
  assert.deepEqual(recent, [
    {
      subject_id: 2,
      display_name: '数据结构',
      parent_subject_id: 408,
      has_children: true,
      mark: '</>',
      icon_src: '/assets/icons/practice-subject/code-xml.svg',
      scope_label: '全部范围',
    },
    {
      subject_id: 408,
      display_name: '计算机综合',
      parent_subject_id: 408,
      has_children: true,
      mark: '</>',
      icon_src: '/assets/icons/practice-subject/code-xml.svg',
      scope_label: '全部范围',
    },
  ])
  assert.equal(findParentSubjectId(2, tree), 408)
  assert.equal(findParentSubjectId(408, tree), 408)
  assert.equal(findParentSubjectId(99, tree), null)
  assert.equal(subjectHasChildren(2, tree), false)
  assert.equal(subjectHasChildren(408, tree), true)
  assert.equal(subjectHasChildren(99, tree), false)
})

test('resolves direct and descendant practice scopes', () => {
  const tree = buildTree()
  assert.deepEqual(getPracticeSubjectScopeIds(2, false, tree), [2])
  assert.deepEqual(getPracticeSubjectScopeIds(408, true, tree), [408, 2, 1])
  assert.deepEqual(getPracticeSubjectScopeIds(99, true, tree), [])
  assert.deepEqual(getPracticeSubjectScopeIds(0, true, tree), [])
})

test('sheet defaults to the exam408 code, never a hard-coded subject id, and shows only direct children', () => {
  const tree = normalizeSubjectTree([
    { subject_id: 408, subject_code: 'math', display_name: '数学', sort_order: 0 },
    { subject_id: 71, subject_code: 'exam408', display_name: '计算机综合', sort_order: 1, children: [
      { subject_id: 72, display_name: '数据结构', subject_code: 'data_structure', children: [
        { subject_id: 73, display_name: '线性表' },
      ] },
      { subject_id: 74, display_name: '计算机组成原理' },
      { subject_id: 75, display_name: '操作系统' },
      { subject_id: 76, display_name: '计算机网络' },
      { subject_id: 77, display_name: '已停用', is_active: false },
    ] },
  ])
  const view = buildSubjectSheetView(tree)
  assert.equal(view.subjectSheetCurrent, 1)
  assert.match(view.subjectSheetPages[1].root_name, /408/)
  assert.deepEqual(view.subjectSheetPages[1].options.map(item => item.subject_id), [72, 74, 75, 76])
  assert.equal(view.subjectSheetHeight, 252)
  const nested = buildSubjectSheetPage(tree[1], 72)
  assert.equal(nested.node_id, 72)
  assert.equal(nested.back_id, 71)
  assert.deepEqual(nested.options.map(item => item.subject_id), [73])
  assert.equal(nested.has_children, true)
  const restored = buildSubjectSheetView(tree, 73)
  assert.equal(restored.subjectSheetCurrent, 1)
  assert.equal(restored.subjectSheetPages[1].node_id, 72)
  assert.equal(restored.subjectSheetDraft.subject_id, 73)
})

test('sheet height follows enabled child rows and keeps larger catalogs scrollable', () => {
  const [root] = normalizeSubjectTree([{ subject_id: 70, display_name: '综合科目', children: [
    { subject_id: 71, display_name: '可用科目' },
    { subject_id: 72, display_name: '已停用', is_active: false },
  ] }])
  assert.equal(buildSubjectSheetView([root]).subjectSheetHeight, 156)
  assert.equal(buildSubjectSheetPage(root, 71).options.length, 0)
  root.children = Array.from({ length: 9 }, (_, i) => ({ subject_id: 80 + i, display_name: `科目${i}` }))
  const long = buildSubjectSheetPage(root, 70)
  assert.equal(buildSubjectSheetView([root]).subjectSheetHeight, 252, 'the grid viewport stops at two rows')
  assert.equal(long.options.length, 9, 'remaining subjects stay reachable in the native scroll-view')
})

test('available counts survive normalization and pruned parent subjects remain aggregate scopes', () => {
  const tree = normalizeSubjectTree([{ subject_id: 1, display_name: '计算机综合', question_count: 5, has_children: true, children: [] }])
  assert.equal(tree[0].question_count, 5)
  assert.equal(subjectHasChildren(1, tree), true)
  assert.equal(flattenSelectableSubjects(tree)[0].has_children, true)
  assert.equal(flattenSelectableSubjects(tree)[0].display_name, '计算机综合（全部）')
  const guest = normalizeSubjectTree([{ subject_id: 1, trial_question_count: 1, children: [
    { subject_id: 2, trial_question_count: 3 },
  ] }])
  assert.equal(guest[0].question_count, 4)
  assert.equal(guest[0].children[0].question_count, 3)
  const page = buildSubjectSheetView(guest).subjectSheetPages[0]
  assert.equal(page.question_count, 4)
  assert.equal(page.options[0].question_count, 3)
})

test('a parent with only directly assigned questions remains an aggregate option with no empty branch', () => {
  const tree = normalizeSubjectTree([{ subject_id: 1, display_name: '计算机综合', question_count: 3,
    has_children: true, children: [] }])
  const page = buildSubjectSheetView(tree).subjectSheetPages[0]
  assert.equal(page.has_children, true)
  assert.equal(page.options.length, 0)
  const { createSubjectSheetController } = require('../subpackages/study/practice/utils/subject-sheet-controller')
  const selected = []
  const state = { tree, data: {} }
  const controller = createSubjectSheetController({
    getSubjectTree: () => state.tree, getSelectedSubjectId: () => null,
    getSheetPages: () => state.data.subjectSheetPages, getCurrentIndex: () => 0,
    getCloseTimer: () => null, setCloseTimer() {}, clearTimeout() {},
    setData: patch => Object.assign(state.data, patch),
    isVisible: () => state.data.subjectSheetVisible, isClosing: () => state.data.subjectSheetClosing,
    isPageAlive: () => true, setTimeout: () => 1,
    selectSubject: (...args) => selected.push(args),
  })
  controller.open()
  controller.stage(1)
  assert.deepEqual(selected, [[1, '计算机综合（全部）', 1, true]])
})
