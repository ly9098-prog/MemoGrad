const assert = require('node:assert/strict')
const { test } = require('node:test')

function deferred() {
  let resolve
  let reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

async function withPage(kind, run) {
  const names = ['wx', 'Page', 'setTimeout', 'clearTimeout']
  const globals = names.map(name => [name, Object.getOwnPropertyDescriptor(global, name)])
  const path = require.resolve(`../subpackages/knowledge/knowledge-${kind}/index.js`)
  const cached = require.cache[path]
  const timers = new Map()
  const calls = { get: [], patches: [], titles: [], removed: [], toasts: [] }
  let definition
  let timerId = 0
  let api
  let sync
  let originals
  try {
    global.wx = {
      setNavigationBarTitle: value => calls.titles.push(value.title),
      showToast: value => calls.toasts.push(value.title),
      pageScrollTo() {},
      nextTick: callback => callback(),
    }
    global.Page = value => { definition = value }
    global.setTimeout = (callback, delay) => {
      const id = ++timerId
      timers.set(id, { callback, delay })
      return id
    }
    global.clearTimeout = id => timers.delete(id)
    api = require('../utils/api')
    sync = require('../utils/storage').knowledgePracticeSync
    originals = [api.get, api.getErrorMessage, sync.getForSubject, sync.resolveReceipt, sync.remove]
    api.get = url => { calls.get.push(url); return Promise.resolve({}) }
    api.getErrorMessage = error => error.message
    sync.getForSubject = () => []
    sync.resolveReceipt = () => false
    sync.remove = receipts => calls.removed.push(receipts)
    delete require.cache[path]
    require(path)
    const page = {
      ...definition,
      data: structuredClone(definition.data),
      setData(patch, callback) {
        calls.patches.push(patch)
        Object.assign(this.data, patch)
        if (callback) callback()
      },
    }
    if (kind === 'subject') {
      Object.assign(page, { subjectId: 10, _pageVisible: true, _expandedNodeIds: new Set() })
      page.applyView = (_reset, done) => { if (done) done() }
      page.enterPage = () => {}
    } else {
      Object.assign(page, {
        knowledgePointId: 1, _detailCache: Object.create(null),
        _detailRequests: Object.create(null), _switchToken: 0,
      })
    }
    await run({ page, definition, api, sync, calls, timers })
  } finally {
    if (originals) {
      ;[api.get, api.getErrorMessage, sync.getForSubject, sync.resolveReceipt, sync.remove] = originals
    }
    if (cached) require.cache[path] = cached
    else delete require.cache[path]
    globals.forEach(([name, descriptor]) => {
      if (descriptor) Object.defineProperty(global, name, descriptor)
      else delete global[name]
    })
  }
}

const mapPayload = name => ({
  subject: { subject_id: 10, subject_name: name },
  nodes: [],
})

function prepareOutline(page) {
  const { buildKnowledgeGroups } = require('../subpackages/knowledge/knowledge-subject/tree-groups')
  const nodes = [
    [10, null, '栈、队列和数组'], [11, 10, '基本概念'], [12, 10, '应用'],
    [13, 12, '表达式转换与求值'], [14, 13, '中缀表达式'], [15, 14, '求值步骤'],
    [16, 15, '边界条件'], [17, 16, '空表达式'],
    [20, null, '树与二叉树'], [21, 20, '基本术语'], [22, 20, '二叉树遍历'],
  ].map(([knowledge_point_id, parent_id, name]) => ({
    knowledge_point_id, parent_id, name, status: knowledge_point_id === 21 ? 'weak' : 'good', trainable_question_count: 8,
  }))
  page._groups = buildKnowledgeGroups(page._buildMapNodes({ nodes }))
  page._buildNodeById()
  page.data.subject = { subject_id: 10 }
  page._expandedNodeIds = new Set([10, 12, 13, 14, 15, 16, 20])
  page._indexLimit = 100
}

test('outline numbering survives search, status filtering and chapter scoping', async () => {
  await withPage('subject', async ({ page }) => {
    prepareOutline(page)
    const full = page._buildIndexPayload()
    const number = (payload, id) => payload.indexNodes.find(row => row.knowledge_point_id === id).indexNumber
    assert.equal(number(full, 10), '01')
    assert.equal(number(full, 12), '1.2')
    assert.equal(number(full, 20), '02')
    assert.equal(number(full, 22), '2.2')
    assert.equal(full.indexNodes.find(row => row.knowledge_point_id === 10).indexChapterMeta, '2 节 · 已建立 8/8')
    assert.equal(full.indexNodes.find(row => row.knowledge_point_id === 12).indexChapterMeta, '')
    for (const options of [
      { query: '二叉树遍历', dedicatedQuery: '二叉树遍历' },
      { filter: 'mastered' },
      { indexScopeGroupKey: '20' },
    ]) {
      const payload = page._buildIndexPayload(options)
      assert.equal(number(payload, 20), '02')
      assert.equal(number(payload, 22), '2.2')
    }
  })
})

test('section progress counts the full subtree and hides on search paths and leaves', async () => {
  await withPage('subject', async ({ page }) => {
    prepareOutline(page)
    const nodes = page._groups[0].nodes
    nodes.find(node => node.knowledge_point_id === 14).status = 'insufficient'
    nodes.find(node => node.knowledge_point_id === 17).status = 'no_data'
    const row = (payload, id) => payload.indexNodes.find(item => item.knowledge_point_id === id)
    const full = page._buildIndexPayload()
    const expected = { establishedCount: 4, subtreeTotal: 6, percent: 67 }
    assert.equal(row(full, 10).indexChapterMeta, '2 节 · 已建立 6/8')
    assert.deepEqual(row(full, 12).indexSectionProgress, expected)
    assert.equal(row(full, 11).indexSectionProgress, null)
    const section = page._buildIndexPayload({ query: '应用', dedicatedQuery: '应用' })
    assert.deepEqual(row(section, 12).indexSectionProgress, expected)
    const leaf = page._buildIndexPayload({ query: '空表达式', dedicatedQuery: '空表达式' })
    assert.equal(row(leaf, 12).indexSectionProgress, null)
    assert.equal(row(leaf, 10).indexChapterMeta, row(full, 10).indexChapterMeta)
  })
})

test('outline folding hides descendants and preserves the other chapter and deep paths', async () => {
  await withPage('subject', async ({ page }) => {
    prepareOutline(page)
    page._filteredGroups = page._groups
    const initial = page._buildIndexPayload()
    const deepest = initial.indexNodes.find(row => row.knowledge_point_id === 17)
    assert.equal(deepest.depth, 6)
    assert.equal(deepest.indexIndent, 268, 'deep nesting keeps room for a readable title')
    assert.ok(deepest.indexJointLeft < deepest.indexIndent)
    page.activateIndexNode(10)
    assert.deepEqual(page.data.indexNodes.map(row => row.knowledge_point_id), [10, 20, 21, 22])
    page.activateIndexNode(10)
    assert.deepEqual(page.data.indexNodes.map(row => row.knowledge_point_id), initial.indexNodes.map(row => row.knowledge_point_id))
    const searched = page._buildIndexPayload({ query: '空表达式', dedicatedQuery: '空表达式' })
    assert.deepEqual(searched.indexNodes.map(row => row.knowledge_point_id), [10, 12, 13, 14, 15, 16, 17])
    assert.ok(searched.indexNodes.slice(0, -1).every(row => row.indexForcedOpen))
    assert.equal(searched.indexNodes.at(-1).indexSearchTarget, true)
  })
})

test('outline continuation retains numbers and closes guides at the visible boundary', async () => {
  await withPage('subject', async ({ page }) => {
    prepareOutline(page)
    page._indexLimit = 3
    const initial = page._buildIndexPayload()
    assert.equal(initial.hasMore, true)
    assert.equal(initial.indexNodes.at(-1).indexIsLastVisible, true)
    page.loadMore()
    assert.deepEqual(page.data.indexNodes.slice(0, 3).map(row => row.indexNumber), initial.indexNodes.map(row => row.indexNumber))
    assert.equal(page.data.hasMore, false)
    assert.equal(page.data.indexNodes.at(-1).indexHasNextSibling, false)
  })
})

test('expanding the last displayed chapter reveals its children immediately', async () => {
  await withPage('subject', async ({ page }) => {
    const { buildKnowledgeGroups } = require('../subpackages/knowledge/knowledge-subject/tree-groups')
    const nodes = Array.from({ length: 13 }, (_, index) => {
      const id = (index + 1) * 100
      return [
        { knowledge_point_id: id, name: `章节${index + 1}` },
        { knowledge_point_id: id + 1, parent_id: id, name: '基本概念' },
      ]
    }).flat()
    page._groups = buildKnowledgeGroups(page._buildMapNodes({ nodes }))
    page._filteredGroups = page._groups
    page._buildNodeById()
    page.data.subject = { subject_id: 10 }
    page._indexLimit = 12
    Object.assign(page.data, page._buildIndexPayload())
    assert.equal(page.data.indexNodes.at(-1).knowledge_point_id, 1200)
    page.handleIndexRowTap({ currentTarget: { dataset: { id: 1200 } } })
    assert.ok(page.data.indexNodes.some(row => row.knowledge_point_id === 1201))
    assert.equal(page.data.indexNodes.find(row => row.knowledge_point_id === 1201).indexEntering, true)
    assert.equal(page.data.indexNodes[0].indexEntering, false)
  })
})

test('section number columns stay aligned across one and two digit section counts', async () => {
  await withPage('subject', async ({ page }) => {
    const { buildKnowledgeGroups } = require('../subpackages/knowledge/knowledge-subject/tree-groups')
    const nodes = [{ knowledge_point_id: 1, name: '线性表' }]
    for (let i = 1; i <= 12; i++) nodes.push({ knowledge_point_id: i + 1, parent_id: 1, name: `小节${i}` })
    page._groups = buildKnowledgeGroups(page._buildMapNodes({ nodes }))
    page._expandedNodeIds.add(1)
    page._indexLimit = 100
    const payload = page._buildIndexPayload()
    const first = payload.indexNodes[1]
    const last = payload.indexNodes.at(-1)
    assert.equal(last.indexNumber, '1.12')
    assert.equal(first.indexNumberWidth, 64)
    assert.equal(last.indexNumberWidth, first.indexNumberWidth)
    const search = page._buildIndexPayload({ query: '小节1', dedicatedQuery: '小节1' })
    assert.equal(search.indexNodes[1].indexNumberWidth, first.indexNumberWidth)
  })
})

test('rapid outline toggles remain reversible and do not replay animation on retained rows', async () => {
  await withPage('subject', async ({ page }) => {
    prepareOutline(page)
    page._filteredGroups = page._groups
    Object.assign(page.data, page._buildIndexPayload())
    const expected = page.data.indexNodes.map(row => row.knowledge_point_id)
    const event = { currentTarget: { dataset: { id: 10 } } }
    for (let i = 0; i < 4; i++) {
      page.handleIndexActionTap(event)
      assert.equal(page.data.indexNodes.some(row => row.knowledge_point_id === 11), false)
      page.handleIndexRowTap(event)
      assert.deepEqual(page.data.indexNodes.map(row => row.knowledge_point_id), expected)
      assert.equal(page.data.indexNodes.find(row => row.knowledge_point_id === 11).indexEntering, true)
      assert.equal(page.data.indexNodes.find(row => row.knowledge_point_id === 20).indexEntering, false)
    }
    page.data.indexNavigatingId = 22
    page.handleIndexRowTap(event)
    assert.deepEqual(page.data.indexNodes.map(row => row.knowledge_point_id), expected)
  })
})

test('subject request publishes only the newest response', async () => {
  await withPage('subject', async ({ page, api, calls }) => {
    const first = deferred()
    const second = deferred()
    api.get = url => { calls.get.push(url); return calls.get.length === 1 ? first.promise : second.promise }
    const earlier = page.loadMap()
    const later = page.loadMap()
    second.resolve(mapPayload('newest'))
    await later
    first.resolve(mapPayload('stale'))
    await earlier
    assert.deepEqual(calls.get, ['/knowledge-map/subjects/10', '/knowledge-map/subjects/10'])
    assert.equal(page.data.subject.subject_name, 'newest')
    assert.deepEqual(calls.titles, ['newest · 知识图谱'])
  })
})

test('subject hide invalidates an in-flight response', async () => {
  await withPage('subject', async ({ page, api, calls }) => {
    const pending = deferred()
    api.get = () => pending.promise
    const request = page.loadMap()
    page.onHide()
    const patchCount = calls.patches.length
    pending.resolve(mapPayload('hidden'))
    await request
    assert.equal(calls.patches.length, patchCount)
    assert.equal(calls.titles.length, 0)
  })
})

test('subject initial and background errors use distinct fields', async () => {
  await withPage('subject', async ({ page, api }) => {
    api.get = () => Promise.reject(new Error('offline'))
    await page.loadMap()
    assert.equal(page.data.error, 'offline')
    const subject = { subject_id: 10 }
    page.data.subject = subject
    page.data.error = ''
    await page.loadMap(false)
    assert.equal(page.data.subject, subject)
    assert.equal(page.data.error, '')
    assert.equal(page.data.refreshError, 'offline')
  })
})

test('subject pending receipts clear only when the direct counter resolves them', async () => {
  await withPage('subject', async ({ page, sync, calls }) => {
    const receipt = { knowledgePointId: 2, correctCount: 1, wrongCount: 1, expectedMinAttemptCount: 7 }
    sync.getForSubject = id => { assert.equal(id, 10); return [receipt] }
    sync.resolveReceipt = (value, count) => {
      assert.equal(value, receipt)
      return count >= 7
    }
    const payload = count => ({
      nodes: [{ knowledge_point_id: 2, status: 'mastered', attempt_count: count }],
    })
    const pending = page._buildMapNodes(payload(6))[0]
    assert.equal(pending.pendingSync, true)
    assert.equal(pending.status, 'insufficient')
    assert.equal(pending.attempt_count, 7)
    assert.equal(pending.accuracyText, '50%')
    assert.equal(calls.removed.length, 0)
    const current = page._buildMapNodes(payload(7))[0]
    assert.equal(current.pendingSync, false)
    assert.equal(current.status, 'mastered')
    assert.deepEqual(calls.removed, [[receipt]])
  })
})

test('background map refresh preserves the pending search draft and its debounce', async () => {
  await withPage('subject', async ({ page, api, timers }) => {
    page._loadedOnce = true
    page.data.subject = mapPayload('current').subject
    const response = deferred()
    api.get = () => response.promise
    const loading = page.loadMap()
    page.focusSearch()
    page.searchPoints({ detail: { value: 'A' } })
    response.resolve(mapPayload('updated'))
    await loading
    assert.equal(page.data.searchDraft, 'A')
    assert.equal(page.data.searchFocused, true)
    assert.equal(page.data.searchPending, true)
    const [id, task] = [...timers].find(([, task]) => task.delay === 300)
    let appliedQuery
    page._commitSearchQuery = value => { appliedQuery = value }
    timers.delete(id)
    task.callback()
    assert.equal(appliedQuery, 'A', 'the typed query still reaches the existing debounce')
  })
})

test('subject hide and unload cancel a pending branch transition', async () => {
  await withPage('subject', async ({ page, timers }) => {
    page.data.subject = { subject_id: 10, subject_name: '操作系统' }
    page.transitionLabelView({ activeGroupKey: 'process' })
    const hideTimer = [...timers.keys()][0]
    assert.ok(hideTimer)
    page.onHide()
    assert.equal(timers.has(hideTimer), false)

    page._pageVisible = true
    page.transitionLabelView({ activeGroupKey: 'memory' })
    const unloadTimer = [...timers.keys()][0]
    assert.ok(unloadTimer)
    page.onUnload()
    assert.equal(timers.has(unloadTimer), false)
  })
})

test('hiding during theme-sheet closing releases its mask and permits reopening', async () => {
  await withPage('subject', async ({ page, timers }) => {
    page.openThemeSheet()
    page.chooseThemeFromSheet({ currentTarget: { dataset: { key: 'chapter-2' } } })
    const [id, task] = [...timers].find(([, task]) => task.delay === 96)
    timers.delete(id); task.callback()
    assert.equal(page.data.themeSheetClosing, true)
    page.onHide()
    page._pageVisible = true
    assert.equal(page.data.themeSheetOpen, false)
    assert.equal(page.data.themeSheetClosing, false)
    assert.equal(page.data.themeSheetPendingKey, '__idle__')
    page.openThemeSheet()
    page.closeThemeSheet()
    assert.equal(page.data.themeSheetClosing, true)
    assert.ok([...timers.values()].some(task => task.delay === 236))
  })
})

function installSubjectView(page, definition) {
  page.applyView = definition.applyView
  page.data.subject = { subject_id: 10, subject_name: '计算机组成原理' }
  page._groups = ['计算机系统概述', '数据的表示和运算', '存储系统', '指令系统', '中央处理器', '总线'].map((name, index) => {
    const id = index * 100 + 1
    const root = { knowledge_point_id: id, name, parentId: 0, hasChildren: true, status: 'good', pathIds: [id] }
    const leaf = { knowledge_point_id: id + 1, name: `${name}考点`, parentId: id, hasChildren: false, status: 'good', pathIds: [id, id + 1] }
    return { key: `chapter-${index}`, rootId: id, name, nodes: [root, leaf], rootNode: root, descendantCount: 1 }
  })
  page._buildNodeById()
  page.applyView(false)
}

test('visiting themes keeps quick theme positions in syllabus order', async () => {
  await withPage('subject', async ({ page, definition, timers }) => {
    installSubjectView(page, definition)
    const order = page.data.quickGroupChips.map(chip => chip.key)
    assert.deepEqual(order, page._groups.slice(0, 5).map(group => group.key))
    for (const key of ['chapter-4', 'chapter-2', 'chapter-5', '']) {
      page.openGroup(key)
      for (const [id, task] of [...timers]) { timers.delete(id); task.callback() }
      assert.deepEqual(page.data.quickGroupChips.slice(0, 5).map(chip => chip.key), order, `theme visit ${key} must not move tap targets`)
      assert.equal(page.data.quickGroupChips.length, key === 'chapter-5' ? 6 : 5)
      if (key) assert.ok(page.data.quickGroupChips.some(chip => chip.key === key), 'the active theme remains visible after selection from more themes')
    }
  })
})

test('rapid theme changes publish scope, title, nodes and index together', async () => {
  await withPage('subject', async ({ page, definition, calls, timers }) => {
    installSubjectView(page, definition)
    calls.patches.length = 0
    page.openGroup('chapter-2')
    page.openGroup('chapter-4')
    page.showOverview()
    for (const [id, task] of [...timers]) { timers.delete(id); task.callback() }
    for (const patch of calls.patches.filter(patch => 'activeGroupKey' in patch)) {
      assert.ok(patch.scene, 'a scope must never appear with the previous scene')
      assert.equal(patch.scene.groupKey || '', patch.activeGroupKey)
      assert.equal(patch.indexScopeGroupKey, patch.activeGroupKey)
      assert.equal(patch.activeGroupName, patch.activeGroupKey ? page._groups.find(group => group.key === patch.activeGroupKey).name : '')
    }
    assert.equal(page.data.activeGroupKey, '')
    assert.equal(page.data.scene.focused, false)
  })
})

test('detail request shares in-flight and cached results; force bypasses both', async () => {
  await withPage('detail', async ({ page, api, calls }) => {
    const pending = deferred()
    const fresh = deferred()
    api.get = url => { calls.get.push(url); return calls.get.length === 1 ? pending.promise : fresh.promise }
    const first = page._fetchDetail(2)
    assert.equal(page._fetchDetail(2), first)
    const forced = page._fetchDetail(2, true)
    assert.notEqual(forced, first)
    assert.equal(calls.get.length, 2)
    const detail = { knowledge_point_id: 2 }
    pending.resolve(detail)
    assert.equal(await first, detail)
    assert.equal(page._detailRequests['2'], forced)
    assert.equal(page._fetchDetail(2), forced)
    fresh.resolve({ knowledge_point_id: 2, fresh: true })
    assert.equal((await forced).fresh, true)
    assert.equal((await page._fetchDetail(2)).fresh, true)
    assert.equal(calls.get.length, 2)
    assert.equal(page._detailRequests['2'], undefined)
  })
})

test('detail rejection removes the single-flight entry for retry', async () => {
  await withPage('detail', async ({ page, api }) => {
    api.get = () => Promise.reject(new Error('offline'))
    await assert.rejects(page._fetchDetail(2), /offline/)
    assert.equal(page._detailRequests['2'], undefined)
    api.get = () => Promise.resolve({ knowledge_point_id: 2 })
    assert.equal((await page._fetchDetail(2)).knowledge_point_id, 2)
  })
})

test('detail distinguishes zero mastery from missing scores and resets the parent link on navigation', async () => {
  await withPage('detail', async ({ page }) => {
    const chapter = { knowledge_point_id: 10, name: '树与二叉树' }
    const section = { knowledge_point_id: 11, name: '二叉树的遍历' }
    page._applyDetail({ ancestors: [chapter, section], status: 'weak', mastery_score: 0 })
    assert.equal(page.data.parentPoint, section)
    assert.equal(page.data.scorePercent, 0)
    assert.equal(page.data.scoreText, '0%')
    assert.equal(page.data.statusText, '薄弱')
    page._applyDetail({ ...chapter, direct_children: [section], subtree_status: 'no_data', mastery_score: 80 })
    assert.equal(page.data.parentPoint, null)
    assert.equal(page.data.scorePercent, null)
    assert.equal(page.data.statusText, '未开始')
  })
})

test('detail formats numbered syllabus paths and clears them when switching to ordinary descriptions', async () => {
  await withPage('detail', async ({ page }) => {
    const description = '408考纲节点：数据结构 > 第6章 图 > 6.1 图的基本概念 > 6.1.1 图的定义。'
    page._applyDetail({ knowledge_point_id: 1, description })
    assert.deepEqual(page.data.syllabusPath, ['数据结构', '第6章 图', '6.1 图的基本概念', '6.1.1 图的定义'])
    assert.equal(page.data.detail.description, description)
    page._applyDetail({ knowledge_point_id: 2, description: '当 x > 0 时，讨论图的性质。' })
    assert.deepEqual(page.data.syllabusPath, [])
    assert.equal(page.data.detail.description, '当 x > 0 时，讨论图的性质。')
    page._applyDetail({ knowledge_point_id: 3 })
    assert.deepEqual(page.data.syllabusPath, [])
  })
})

test('detail keeps parent subtree display and relation priority without merging scopes', async () => {
  await withPage('detail', async ({ page }) => {
    const raw = {
      knowledge_point_id: 1, status: 'mastered', mastery_score: 99, confidence: 1,
      direct_children: [{ knowledge_point_id: 2 }], subtree_status: 'weak',
      subtree_mastery_score: 23, subtree_confidence: 0.4, subtree_coverage_ratio: 1.2,
      subtree_trainable_knowledge_points: 1, trainable_question_count: 0,
      prerequisites: [{ knowledge_point_id: 3 }, { knowledge_point_id: 1 }],
      next_nodes: [{ knowledge_point_id: 3 }, { knowledge_point_id: 4 }],
      related_nodes: [{ knowledge_point_id: 4 }, { knowledge_point_id: 5 }],
      practice_route_params: { subject_id: 10, knowledge_point_id: 1 },
    }
    const result = page._normalizeDetail(raw)
    assert.equal(result.detail.display_status, 'weak')
    assert.equal(result.scoreText, '23%')
    assert.equal(result.confidenceText, '40%')
    assert.equal(result.accuracyText, '100%')
    assert.equal(result.practiceDisabled, false)
    assert.equal(result.relationCount, 6)
    assert.deepEqual(result.relationItems.map(item => [item.knowledge_point_id, item.relation_type]), [
      [3, 'prerequisite'], [4, 'next'], [5, 'related'],
    ])
    assert.equal(raw.display_status, undefined)
  })
})

test('unloaded detail relation switch cannot publish its late result', async () => {
  await withPage('detail', async ({ page, api, calls, timers }) => {
    const pending = deferred()
    api.get = () => pending.promise
    page.openRelation({ currentTarget: { dataset: { id: 2 } } })
    page.onUnload()
    const patchCount = calls.patches.length
    pending.resolve({ knowledge_point_id: 2 })
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(calls.patches.length, patchCount)
    assert.equal(page.knowledgePointId, 1)
    assert.equal(timers.size, 0)
  })
})

function routeDetail(api, first) {
  api.get = url => url.endsWith('/1')
    ? first.promise
    : Promise.resolve({ knowledge_point_id: 2, name: 'related' })
}

async function completeSwitch(page, timers) {
  page.openRelation({ currentTarget: { dataset: { id: 2 } } })
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(timers.size, 0)
  assert.equal(page.knowledgePointId, 2)
  assert.equal(page.data.detail.knowledge_point_id, 2)
}

for (const [label, showLoading, force] of [
  ['ordinary', true, false],
  ['background', false, false],
  ['forced refresh', false, true],
]) {
  test(`late ${label} detail response cannot overwrite a completed relation switch`, async () => {
    await withPage('detail', async ({ page, api, timers }) => {
      const first = deferred()
      routeDetail(api, first)
      const initialLoad = page.loadDetail(showLoading, force)
      await completeSwitch(page, timers)
      first.resolve({ knowledge_point_id: 1, name: 'original' })
      await initialLoad
      assert.equal(page.knowledgePointId, 2)
      assert.equal(page.data.detail.knowledge_point_id, 2)
      assert.equal(page.data.detail.name, 'related')
      page.onUnload()
    })
  })
}

test('late detail failure cannot show an error over a completed relation switch', async () => {
  await withPage('detail', async ({ page, api, timers }) => {
    const first = deferred()
    routeDetail(api, first)
    const initialLoad = page.loadDetail()
    await completeSwitch(page, timers)
    first.reject(new Error('offline'))
    await initialLoad
    assert.equal(page.data.error, '')
    assert.equal(page.data.loading, false)
    assert.equal(page.data.detail.knowledge_point_id, 2)
    page.onUnload()
  })
})

test('late detail response after unload publishes nothing', async () => {
  await withPage('detail', async ({ page, api, calls }) => {
    const first = deferred()
    api.get = () => first.promise
    const load = page.loadDetail(false)
    page.onUnload()
    const patches = calls.patches.length
    const titles = calls.titles.length
    first.resolve({ knowledge_point_id: 1 })
    await load
    assert.equal(calls.patches.length, patches)
    assert.equal(calls.titles.length, titles)
  })
})

test('late detail failure after unload publishes nothing', async () => {
  await withPage('detail', async ({ page, api, calls }) => {
    const first = deferred()
    api.get = () => first.promise
    const load = page.loadDetail()
    page.onUnload()
    const patches = calls.patches.length
    first.reject(new Error('offline'))
    await load
    assert.equal(calls.patches.length, patches)
  })
})

test('detail response for the still-current point is applied', async () => {
  await withPage('detail', async ({ page, api }) => {
    api.get = () => Promise.resolve({ knowledge_point_id: 1, name: 'current' })
    await page.loadDetail()
    assert.equal(page.data.detail.name, 'current')
    assert.equal(page.data.loading, false)
    api.get = () => Promise.reject(new Error('offline'))
    await page.loadDetail(true, true)
    assert.equal(page.data.error, 'offline')
  })
})

test('old-point load still applies after a failed relation switch', async () => {
  await withPage('detail', async ({ page, api, calls }) => {
    const first = deferred()
    api.get = url => url.endsWith('/1') ? first.promise : Promise.reject(new Error('offline'))
    const load = page.loadDetail(false)
    page.openRelation({ currentTarget: { dataset: { id: 2 } } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(page.knowledgePointId, 1)
    assert.deepEqual(calls.toasts, ['offline'])
    first.resolve({ knowledge_point_id: 1, name: 'original' })
    await load
    assert.equal(page.data.detail.name, 'original')
    page.onUnload()
  })
})

test('retry started during a switch leaves loading cleared once the switch publishes', async () => {
  await withPage('detail', async ({ page, api, timers }) => {
    const first = deferred()
    routeDetail(api, first)
    const retry = page.loadDetail(true, true)
    assert.equal(page.data.loading, true)
    await completeSwitch(page, timers)
    first.resolve({ knowledge_point_id: 1, name: 'original' })
    await retry
    assert.equal(page.data.loading, false)
    assert.equal(page.data.error, '')
    assert.equal(page.data.detail.knowledge_point_id, 2)
    page.onUnload()
  })
})

test('cached relation switches publish synchronously with one patch and no timer', async () => {
  await withPage('detail', async ({ page, calls, timers }) => {
    page._detailCache['2'] = { knowledge_point_id: 2, name: 'cached', mastery_score: 75 }
    page.openRelation({ currentTarget: { dataset: { id: 2 } } })
    assert.equal(page.knowledgePointId, 2)
    assert.equal(page.data.detail.name, 'cached')
    assert.equal(page.data.relationSwitching, false)
    assert.equal(calls.get.length, 0)
    assert.equal(calls.patches.length, 1)
    assert.equal(timers.size, 0)
  })
})

test('background relation prefetch is deduplicated, bounded and stops when hidden', async () => {
  await withPage('detail', async ({ page, api, calls }) => {
    const requests = []
    api.get = (url, data, options) => {
      const request = deferred()
      requests.push({ url, options, ...request })
      return request.promise
    }
    const prerequisites = Array.from({ length: 12 }, (_, index) => ({ knowledge_point_id: index + 2 }))
    page._applyDetail({ knowledge_point_id: 1, prerequisites, related_nodes: prerequisites })
    assert.equal(requests.length, 2)
    page.prefetchRelation({ currentTarget: { dataset: { id: 2 } } })
    assert.equal(requests.length, 2, 'touch reuses the proactive request')
    assert.ok(requests.every(item => item.options.suppressNetworkToast))
    for (let i = 0; i < 8; i++) {
      assert.ok(requests[i])
      requests[i].resolve({ knowledge_point_id: i + 2 })
      await new Promise(resolve => setImmediate(resolve))
      assert.ok(requests.length <= Math.min(i + 3, 8))
    }
    assert.equal(requests.length, 8)
    assert.equal(calls.patches.length, 1, 'prefetch never publishes page content')
    page._applyDetail({ knowledge_point_id: 1, next_nodes: [{ knowledge_point_id: 50 }, { knowledge_point_id: 51 }, { knowledge_point_id: 52 }] })
    assert.equal(requests.length, 10)
    page.onHide()
    requests[8].resolve({ knowledge_point_id: 50 })
    requests[9].resolve({ knowledge_point_id: 51 })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(requests.length, 10)
  })
})

test('switching uses its in-flight prefetch and queues new neighbors within two background requests', async () => {
  await withPage('detail', async ({ page, api, calls }) => {
    const requests = new Map()
    api.get = url => {
      assert.equal(requests.has(url), false)
      const request = deferred()
      requests.set(url, request)
      return request.promise
    }
    page._applyDetail({ knowledge_point_id: 1, prerequisites: [2, 3, 4].map(knowledge_point_id => ({ knowledge_point_id })) })
    page.openRelation({ currentTarget: { dataset: { id: 2 } } })
    assert.equal(page.data.relationSwitchingId, 2)
    requests.get('/knowledge-map/points/2').resolve({ knowledge_point_id: 2, next_nodes: [{ knowledge_point_id: 5 }] })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(page.knowledgePointId, 2)
    assert.equal(page.data.relationSwitching, false)
    assert.equal(requests.has('/knowledge-map/points/4'), false)
    assert.equal(requests.has('/knowledge-map/points/5'), true)
    assert.ok(page._prefetchActive <= 2)
    assert.deepEqual(calls.toasts, [])
    page.onUnload()
    requests.get('/knowledge-map/points/3').resolve({ knowledge_point_id: 3 })
    requests.get('/knowledge-map/points/5').resolve({ knowledge_point_id: 5 })
    await new Promise(resolve => setImmediate(resolve))
  })
})

test('a late prefetch cannot overwrite a newer forced refresh', async () => {
  await withPage('detail', async ({ page, api }) => {
    const old = deferred()
    const fresh = deferred()
    let count = 0
    api.get = () => ++count === 1 ? old.promise : fresh.promise
    const first = page._fetchDetail(2)
    const forced = page._fetchDetail(2, true)
    fresh.resolve({ knowledge_point_id: 2, mastery_score: 90 })
    await forced
    old.resolve({ knowledge_point_id: 2, mastery_score: 10 })
    await first
    assert.equal((await page._fetchDetail(2)).mastery_score, 90)
  })
})

test('returning to the detail page discards pre-practice neighbor cache', async () => {
  await withPage('detail', async ({ page, api, timers }) => {
    const old = deferred()
    api.get = () => old.promise
    const pending = page._fetchDetail(2)
    page._loadedOnce = true
    page._detailCache['3'] = { knowledge_point_id: 3, mastery_score: 20 }
    page.onHide()
    page.onShow()
    old.resolve({ knowledge_point_id: 2, mastery_score: 10 })
    await pending
    assert.equal(page._detailCache['2'], undefined)
    assert.equal(page._detailCache['3'], undefined)
    assert.equal(timers.size, 1)
    page.onUnload()
  })
})

test('prefetch failures stay silent and the next tap can retry', async () => {
  await withPage('detail', async ({ page, api, calls }) => {
    api.get = () => Promise.reject(new Error('offline'))
    page._applyDetail({ knowledge_point_id: 1, next_nodes: [{ knowledge_point_id: 2 }] })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls.toasts, [])
    api.get = () => Promise.resolve({ knowledge_point_id: 2 })
    page.openRelation({ currentTarget: { dataset: { id: 2 } } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(page.knowledgePointId, 2)
    assert.equal(page.data.relationSwitching, false)
  })
})

test('hiding the page cancels a pending relation switch and ignores its late failure', async () => {
  await withPage('detail', async ({ page, api, calls }) => {
    const pending = deferred()
    api.get = () => pending.promise
    page.openRelation({ currentTarget: { dataset: { id: 2 } } })
    page.onHide()
    pending.reject(new Error('offline'))
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(page.knowledgePointId, 1)
    assert.equal(page.data.relationSwitching, false)
    assert.deepEqual(calls.toasts, [])
  })
})

test('the detail cache stays bounded while retaining the displayed point', async () => {
  await withPage('detail', async ({ page, api }) => {
    api.get = url => Promise.resolve({ knowledge_point_id: Number(url.split('/').at(-1)) })
    await page._fetchDetail(1)
    for (let id = 2; id <= 40; id++) await page._fetchDetail(id)
    assert.equal(Object.keys(page._detailCache).length, 32)
    assert.equal(page._detailCache['1'].knowledge_point_id, 1)
    assert.equal(page._detailCache['40'].knowledge_point_id, 40)
  })
})
