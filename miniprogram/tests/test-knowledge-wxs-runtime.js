// Execute the installed WXML compiler's WXS output, including its real globals.
// This is a compiler-runtime check; it does not emulate the WeChat WebView.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { spawnSync } = require('node:child_process')
const { test } = require('node:test')

test('native-compiled graph WXS loads and pans without invented runtime globals', t => {
  const artifact = process.env.KNOWLEDGE_WXML_ARTIFACT
  const compiler = '/mnt/d/Code/WeixinDev/微信web开发者工具/resources/app.asar.unpacked/node_modules/wcc-exec/wcc.exe'
  if (!artifact && !fs.existsSync(compiler)) return t.skip('WeChat WXML compiler is unavailable')
  let source
  if (artifact) source = fs.readFileSync(artifact, 'utf8')
  else {
    const compiled = spawnSync(compiler, [
      'subpackages/knowledge/knowledge-subject/index.wxml',
      'subpackages/knowledge/knowledge-subject/graph-motion.wxs',
    ], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 30000 })
    assert.equal(compiled.status, 0, compiled.stderr || String(compiled.error || ''))
    source = compiled.stdout
  }
  const marker = "f_['subpackages/knowledge/knowledge-subject/index.wxml']['graphMotion']();"
  assert.ok(source.includes(marker), 'artifact must include the graph WXS module')
  const diagnostics = []
  const context = {
    window: { __webview_engine_version__: 0.02 },
    console: { log: value => diagnostics.push(String(value)), error: value => diagnostics.push(String(value)) },
  }
  vm.createContext(context)
  // Capture the module where the compiler itself initializes it. Its own library
  // supplies Math/getDate; no fake getMath or other WXS built-ins are injected.
  vm.runInContext(source.replace(marker, 'globalThis.graphModule = ' + marker), context)
  const render = vm.runInContext("$gwx('subpackages/knowledge/knowledge-subject/index.wxml')", context)
  assert.deepEqual(diagnostics, [], 'WXS module initialization must not log a swallowed error')
  const motion = context.graphModule
  assert.equal(typeof motion.nv_sync, 'function')

  // Compiler properties are namespaced nv_. Adapt only the host view API/data;
  // arithmetic, arrays, dates and the WXS module run in the compiled VM.
  const encode = value => {
    if (!value || typeof value !== 'object') return value
    if (Array.isArray(value)) return Object.assign(value.map(encode), { nv_length: value.length })
    return Object.fromEntries(Object.entries(value).map(([key, item]) => ['nv_' + key, encode(item)]))
  }
  const decode = value => {
    if (!value || typeof value !== 'object') return value
    if (Array.isArray(value)) return Array.from(value, decode)
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key.replace(/^nv_/, ''), decode(item)]))
  }
  const state = {}, frames = [], calls = [], styles = []
  const stage = { nv_setStyle: value => styles.push(decode(value)) }
  const viewport = {
    nv_getBoundingClientRect: () => encode({ left: 0, top: 0, width: 365, height: 343 }),
    nv_addClass() {}, nv_removeClass() {},
  }
  const owner = {
    nv_getState: () => state,
    nv_selectComponent: selector => selector === '.atlas-stage' ? stage : viewport,
    nv_selectAllComponents: () => [],
    nv_requestAnimationFrame: callback => frames.push(callback),
    nv_callMethod: (name, args) => calls.push({ name, args: decode(args) }),
  }
  motion.nv_sync(encode({
    revision: 1, active: true, width: 365, height: 343, min: 0.4, max: 2,
    camera: { x: -100, y: -150, scale: 0.8 }, nodes: [], edges: [],
  }), null, owner)
  frames.splice(0).forEach(callback => callback())
  const event = (x, y, type) => encode({ type, touches: x == null ? [] : [{ clientX: x, clientY: y }] })
  motion.nv_start(event(100, 100, 'touchstart'), owner)
  motion.nv_move(event(125, 135, 'touchmove'), owner)
  frames.splice(0).forEach(callback => callback())
  assert.equal(calls.length, 0, 'dragging stays in the view layer')
  motion.nv_end(event(null, null, 'touchcancel'), owner)
  assert.deepEqual(calls, [{
    name: 'commitGraphMotion',
    args: { revision: 1, sequence: 1, gestureEpoch: 1, camera: { x: -75, y: -115, scale: 0.8 }, node: null },
  }])
  assert.match(styles.at(-1).transform, /translate3d\(-75px,-115px,0\)/)

  for (const kind of ['core', 'group', 'point']) {
    for (const jitter of [false, true]) {
      const tapState = {}, tapCalls = []
      const tapOwner = { ...owner, nv_getState: () => tapState,
        nv_callMethod: (name, args) => tapCalls.push({ name, args: decode(args) }) }
      const nodeId = kind === 'core' ? 'core' : kind + ':2'
      motion.nv_sync(encode({
        revision: 1, active: true, min: 0.4, max: 2, width: 365, height: 343,
        camera: { x: -100, y: -150, scale: 0.8 },
        nodes: [{ id: nodeId, cx: 300, cy: 300, r: 24 }], edges: [],
      }), null, tapOwner)
      const nodeEvent = encode({ type: 'touchstart', touches: [{ clientX: 140, clientY: 90 }],
        currentTarget: { dataset: { nodeId, kind, id: 2, key: 'tree' } } })
      assert.equal(motion.nv_start(nodeEvent, tapOwner), false)
      if (jitter) motion.nv_move(event(142, 91, 'touchmove'), tapOwner)
      motion.nv_end(event(null, null, 'touchend'), tapOwner)
      motion.nv_tap(nodeEvent, tapOwner)
      assert.deepEqual(tapCalls, [{ name: 'onGraphNodeTap',
        args: { currentTarget: { dataset: { nodeId, kind, id: 2, key: 'tree' } } } }])
    }
  }
  const draggedState = {}, draggedCalls = []
  const draggedOwner = { ...owner, nv_getState: () => draggedState,
    nv_callMethod: (name, args) => draggedCalls.push({ name, args: decode(args) }) }
  motion.nv_sync(encode({ revision: 1, active: true, min: 0.4, max: 2, width: 365, height: 343,
    camera: { x: -100, y: -150, scale: 0.8 }, nodes: [{ id: 'point:2', cx: 300, cy: 300, r: 24 }], edges: [] }), null, draggedOwner)
  const draggedNodeEvent = encode({ type: 'touchstart', touches: [{ clientX: 140, clientY: 90 }],
    currentTarget: { dataset: { nodeId: 'point:2', kind: 'point', id: 2, key: 'tree' } } })
  motion.nv_start(draggedNodeEvent, draggedOwner)
  motion.nv_move(event(150, 100, 'touchmove'), draggedOwner)
  motion.nv_end(event(null, null, 'touchend'), draggedOwner)
  motion.nv_tap(draggedNodeEvent, draggedOwner)
  assert.equal(draggedCalls.some(call => call.name === 'onGraphNodeTap'), false,
    'a node drag must not become a synthesized or native tap')
  const page = { loading: false, subject: { subject_name: '数据结构' },
    scene: { nodes: [{ id: 'point:2', kind: 'point', pointId: 2 }], edges: [] },
    filters: [{ id: 'all', count: 1 }], stats: {}, chapterGraduation: {},
    graphLabelVisibility: {}, graphLabelLayouts: {} }
  const tree = render(page)
  const all = node => [node, ...(node.children || []).flatMap(child =>
    child && typeof child === 'object' ? all(child) : [])]
  const nodes = all(tree)
  const config = require('../subpackages/knowledge/knowledge-subject/index.json')
  assert.notEqual(config.disableScroll, true)
  assert.equal(config.enablePullDownRefresh, false)
  assert.equal(config.enablePassiveEvent, false)
  assert.equal(nodes.some(node => node.attr?.id === 'atlas-scroll'), false)
  assert.equal(nodes.some(node => node.attr?.bindtap === 'refreshSubject'), false)
  const viewportNode = nodes.find(node => node.attr?.id === 'atlas-viewport')
  assert.equal(nodes.some(node => node.tag === 'wx-scroll-view' && all(node).includes(viewportNode)), false,
    'the graph must use native page scrolling without a scroll-view ancestor')
  const node = all(viewportNode).find(child => child.attr?.['data-node-id'] === 'point:2')
  const start = node.attr['$wxs:catchtouchstart']
  assert.equal(start, motion.nv_start)
  assert.equal(viewportNode.attr['$wxs:bindtouchstart'], start)
  const move = viewportNode.attr['$wxs:catchtouchmove']
  const end = viewportNode.attr['$wxs:bindtouchend']
  assert.equal(viewportNode.attr['$wxs:bindtouchcancel'], end)
  draggedCalls.length = 0
  assert.equal(start(draggedNodeEvent, draggedOwner), false)
  assert.equal(move(event(140, 93, 'touchmove'), draggedOwner), false)
  assert.equal(move(event(140, 122, 'touchmove'), draggedOwner), false)
  end(encode({ type: 'touchend', touches: [], changedTouches: [{ clientX: 140, clientY: 130 }] }), draggedOwner)
  assert.deepEqual(draggedCalls.map(call => call.name), ['commitGraphMotion'])
  assert.equal(draggedCalls[0].args.node.cy, 362.5)
  const sheet = all(render({ ...page, themeSheetOpen: true }))
  const pageMeta = sheet.find(item => item.tag === 'wx-page-meta')
  assert.equal(pageMeta.attr.pageStyle, 'overflow: hidden;')
  const unlocked = nodes.find(item => item.tag === 'wx-page-meta')
  assert.equal(unlocked.attr.pageStyle, '')

  const focused = all(render({ ...page, scene: { ...page.scene, focused: true, title: '排序',
    focusNodeId: 2, parentFocusId: 1, page: 0, pageCount: 2 } }))
  const hasClass = (node, name) => String(node.attr?.class || '').split(/\s+/).includes(name)
  const header = focused.find(item => hasClass(item, 'graph-card-head'))
  const back = all(header).find(item => hasClass(item, 'graph-back'))
  const detail = all(header).find(item => hasClass(item, 'chapter-link'))
  assert.equal(back.attr['data-graph-action'], 'onGraphNodeTap')
  assert.equal(back.attr['data-kind'], 'core')
  assert.equal(back.attr.ariaLabel, '切换到上一级图谱')
  assert.equal(detail.attr.bindtap, 'openPoint')
  assert.equal(detail.attr['data-id'], 2)
  assert.equal(detail.attr.ariaLabel, '打开排序章节详情')
  const title = all(header).find(item => hasClass(item, 'graph-card-title'))
  assert.ok(!all(detail).includes(title), 'the title and the explicit detail action have separate hit areas')
  assert.equal(all(header).some(item => hasClass(item, 'graph-page-navigation')), false)
  const toolbar = focused.find(item => hasClass(item, 'graph-toolbar'))
  assert.ok(all(toolbar).some(item => hasClass(item, 'graph-page-navigation')))

  const indexRow = {
    knowledge_point_id: 2, depth: 1, name: '排序', hasChildren: true, contextOnly: false,
    indexExpandable: true, indexForcedOpen: true, indexExpanded: true, indexSelected: false,
    indexActionText: '查看', indexAriaAction: '在图谱中查看', indexMetaText: '1 个子节点',
    indexNumber: '', indexNumberWidth: 0, indexIndent: 0, indexAncestorGuides: [],
    indexJointLeft: 0, indexChildStemLeft: 0, indexSectionProgress: null,
    indexChapterMeta: '', matchedAlias: '', indexSearchTarget: true, indexIsLastVisible: true,
  }
  const textOf = item => typeof item === 'string'
    ? item
    : (item.children || []).map(textOf).join('')
  for (const [changes, indexQuery, query, expected] of [
    [{}, '', '排序', '查看'],
    [{ matched: true }, '排序', '', '查看'],
    [{ contextOnly: true, indexActionText: '路径' }, '', '排序', '路径'],
    [{ indexForcedOpen: false, indexActionText: '收起' }, '', '', '收起'],
    [{ indexForcedOpen: false, indexExpanded: false, indexActionText: '展开' }, '', '', '展开'],
    [{ hasChildren: false, indexExpandable: false, indexSelected: true, indexActionText: '已定位' }, '', '', '已定位'],
  ]) {
    const indexed = all(render({
      ...page, indexCount: 1, indexQuery, query, indexNodes: [{ ...indexRow, ...changes }],
      indexRenderNodes: null, indexNavigatingId: 0,
    }))
    const action = indexed.find(item => hasClass(item, 'index-action'))
    assert.equal(textOf(action).trim(), expected)
  }
})
