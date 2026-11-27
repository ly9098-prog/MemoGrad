const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { spawnSync } = require('node:child_process')
const { fixture } = require('./helpers/practice-page-fixture')
const { buildDiagnosisSubjectOptions } = require('../subpackages/study/practice/components/chapter-diagnosis/model')
const { buildQuestionRequestParams } = require('../subpackages/study/practice/utils/question-batch')
const { applyBatchCredentials } = require('../subpackages/study/practice/utils/question-load-state')
const { buildSubmitSession } = require('../subpackages/study/practice/utils/submit-session-builder')
const root = path.resolve(__dirname, '..')
const filename = path.join(root, 'subpackages/study/practice/components/chapter-diagnosis/index.js')
const catalog = [{ subject_id: 900, subject_code: 'exam408', children: [
  { subject_id: 301, subject_code: 'data_structure', subject_name: '数据结构' },
  { subject_id: 302, subject_code: 'computer_organization', subject_name: '计算机组成原理' },
  { subject_id: 303, subject_code: 'operating_system', subject_name: '操作系统' },
  { subject_id: 304, subject_code: 'computer_network', subject_name: '计算机网络' },
] }]
function diagnosis(id, empty = false) {
  return { subject_id: id, subject_name: `学科${id}`, period_days: 30,
    primary_recommendation: empty ? null : { knowledge_point_id: id * 10,
      title: `章节${id}`, reason: '优先巩固薄弱章节', route_params: { count: 12, include_descendants: 1 } },
    recommendations: [], report: { session_count: 3, question_count: 12, accuracy: .75 } }
}
const tick = () => new Promise(resolve => setImmediate(resolve))
const select = subjectId => ({ currentTarget: { dataset: { subjectId } } })
function harness(subjectId = 302, subjects = catalog) {
  let definition, hold = false, fail = false, empty = false, now = 1000, nextTimer = 0, deferCallbacks = false
  const calls = [], pending = [], events = [], patches = [], navigation = [], callbacks = [], timers = new Map()
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    Component(value) { definition = value },
    require(name) {
      if (name === '../../../../../utils/api') return { async get(url, params) {
        calls.push({ url, params })
        if (fail) throw Error('network')
        if (hold) return new Promise(resolve => pending.push({ resolve, params }))
        return diagnosis(params.subject_id, empty)
      } }
      return require(path.resolve(path.dirname(filename), name))
    },
    setTimeout(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, at: now + ms }); return id },
    clearTimeout(id) { timers.delete(id) },
    Date: class extends Date { static now() { return now } },
    wx: { navigateTo: options => navigation.push(options.url) }, console: { warn() {} },
  }, { filename })
  const page = { ...definition.methods, data: { ...JSON.parse(JSON.stringify(definition.data)), subjectId, subjectTree: subjects,
    subjectsLoaded: true, subjectsLoading: false, subjectsLoadFailed: false },
    _alive: true, _visible: true, _knowledgeDiagnosisSeq: 0, _knowledgeDiagnosisCache: new Map(),
    setData(patch, cb) { patches.push(patch); Object.assign(this.data, patch); if (cb) { if (deferCallbacks) callbacks.push(cb); else cb() } },
    triggerEvent(name, detail) {
      events.push({ name, detail })
      if (name === 'subjectchange' && this.data.subjectId !== detail.subjectId) {
        this.data.subjectId = detail.subjectId; observe()
      }
    },
    createSelectorQuery() { let cb; return { select() { return this }, boundingClientRect(fn) { cb = fn; return this }, exec() { cb({ height: 245 }) } } },
  }
  const observe = () => Object.values(definition.observers)[0].call(page)
  page._observedSubjectId = subjectId
  return { page, calls, pending, events, patches, navigation, definition,
    observe, deferCallbacks(value) { deferCallbacks = value },
    flushCallback() { const cb = callbacks.shift(); assert.ok(cb); cb() },
    hold(value) { hold = value }, fail(value) { fail = value }, empty(value) { empty = value },
    advance(ms) { now += ms; for (const [id, timer] of timers) if (timer.at <= now) { timers.delete(id); timer.fn() } },
  }
}
async function choose(h, id) {
  h.page.openKnowledgeSubjectSheet()
  const promise = h.page.selectKnowledgeDiagnosisSubject(select(id))
  h.advance(180)
  return promise
}

test('uses the enabled catalog, never the aggregate root, and preserves diagnostic metrics', async () => {
  const options = buildDiagnosisSubjectOptions(catalog)
  assert.deepEqual(options.map(item => item.subjectId), [301, 302, 303, 304])
  assert.equal(buildDiagnosisSubjectOptions([{ ...catalog[0], is_active: false }]).length, 0)
  for (const item of options) for (const icon of [item.icon, item.selectedIcon]) assert.ok(fs.existsSync(root + icon))
  const aggregate = harness(900)
  await aggregate.page.loadKnowledgeDiagnosisSubjects()
  assert.equal(aggregate.calls.length, 0, 'aggregate cannot silently select a child subject')
  assert.equal(aggregate.events.length, 0)
  const h = harness(301)
  await h.page.loadKnowledgeDiagnosisSubjects()
  assert.equal(h.page.data.knowledgeDiagnosisSubjectId, 301)
  assert.equal(h.page.data.knowledgeDiagnosis.report.accuracyText, '75%')
  assert.equal(h.page.data.knowledgeDiagnosis.report.sessionCount, 3)
  assert.deepEqual(h.calls.map(item => item.url), ['/study-hub/knowledge-diagnosis'])
  const unavailable = harness(900, [{ ...catalog[0], is_active: false }])
  await unavailable.page.loadKnowledgeDiagnosisSubjects()
  assert.equal(unavailable.calls.length, 0, 'disabled catalog cannot trigger root diagnosis')
})

test('switching to the aggregate invalidates pending diagnostic callbacks and parent selection events', async () => {
  const h = harness(301)
  await h.page.loadKnowledgeDiagnosisSubjects()
  h.deferCallbacks(true)
  await choose(h, 302)
  h.page.data.subjectId = 900
  h.observe()
  const eventsBefore = h.events.length
  h.flushCallback()
  assert.equal(h.events.length, eventsBefore)
  assert.equal(h.page.data.subjectId, 900)
  assert.equal(h.page.data.knowledgeDiagnosis, null)
  const f = fixture()
  Object.assign(f.page.data, { selectedSubjectId: 900, selectedSubjectHasChildren: true, selectedMode: 'random' })
  f.page.onChapterSubjectChange({ detail: { subjectId: 301, subjectName: '数据结构' } })
  assert.equal(f.page.data.selectedSubjectId, 900, 'late component event cannot overwrite aggregate selection')
})

test('sheet selection, fast results and cached results preserve coherent content and height', async () => {
  const h = harness()
  await h.page.loadKnowledgeDiagnosisSubjects()
  const before = h.calls.length
  await choose(h, 302)
  assert.equal(h.calls.length, before)
  await choose(h, 301)
  assert.equal(h.page.data.knowledgeDiagnosis.subjectId, 301)
  assert.equal(h.page.data.knowledgeDiagnosisBodyHeight, 245)
  const cached = h.calls.length, patchStart = h.patches.length
  h.page.openKnowledgeSubjectSheet()
  const switching = h.page.selectKnowledgeDiagnosisSubject(select(302))
  assert.equal(h.page.data.knowledgeDiagnosis.subjectId, 301, 'cache hit waits for exit')
  h.advance(180)
  await switching
  assert.equal(h.page.data.knowledgeDiagnosis.subjectId, 302)
  assert.equal(h.calls.length, cached)
  assert.ok(!h.patches.slice(patchStart).some(patch => patch.knowledgeDiagnosisLoading))
  h.advance(30001)
  await choose(h, 302)
  assert.equal(h.calls.length, cached, 'current subject dismisses even after cache expiration')
})

test('late and cached requests cannot replace the latest subject or start a stale chapter', async () => {
  const h = harness()
  await h.page.loadKnowledgeDiagnosisSubjects()
  h.hold(true)
  h.page.openKnowledgeSubjectSheet()
  const first = h.page.selectKnowledgeDiagnosisSubject(select(301))
  assert.equal(h.page.data.knowledgeDiagnosis.subjectId, 302)
  h.page.startKnowledgeDiagnosisPractice()
  assert.equal(h.events.filter(event => event.name === 'start').length, 0)
  h.page.selectKnowledgeDiagnosisSubject(select(304))
  assert.equal(h.pending.length, 1, 'repeat tap during sheet exit is ignored')
  h.advance(180); await tick()
  assert.equal(h.page.data.knowledgeDiagnosis, null)
  assert.equal(h.page.data.knowledgeDiagnosisLoading, true)
  const second = h.page.selectKnowledgeDiagnosisSubject(select(304))
  h.pending[1].resolve(diagnosis(304)); await second
  h.pending[0].resolve(diagnosis(301)); await first
  assert.equal(h.page.data.knowledgeDiagnosis.subjectId, 304)
  const third = h.page.selectKnowledgeDiagnosisSubject(select(303))
  await h.page.selectKnowledgeDiagnosisSubject(select(302))
  h.pending[2].resolve(diagnosis(303)); await third
  assert.equal(h.page.data.knowledgeDiagnosis.subjectId, 302, 'cache also invalidates old response')
})

test('failure, retry, empty and mismatched responses cannot launch another subject', async () => {
  const h = harness()
  await h.page.loadKnowledgeDiagnosisSubjects()
  h.fail(true)
  await choose(h, 303)
  assert.equal(h.page.data.knowledgeDiagnosis, null)
  assert.equal(h.page.data.knowledgeDiagnosisError, '章节诊断暂不可用')
  h.page.startKnowledgeDiagnosisPractice()
  assert.equal(h.events.filter(event => event.name === 'start').length, 0)
  h.fail(false)
  await h.page.retryKnowledgeDiagnosis()
  assert.equal(h.page.data.knowledgeDiagnosis.subjectId, 303)
  h.empty(true)
  await choose(h, 301)
  assert.equal(h.page.data.knowledgeDiagnosis.primary, null)
  h.page.openKnowledgeDiagnosisMap()
  assert.equal(h.navigation.at(-1), '/subpackages/knowledge/knowledge-subject/index?subject_id=301')
  h.empty(false); h.hold(true)
  const mismatch = h.page.selectKnowledgeDiagnosisSubject(select(304))
  h.pending.at(-1).resolve(diagnosis(302)); await mismatch
  assert.equal(h.page.data.knowledgeDiagnosis, null)
  assert.equal(h.page.data.knowledgeDiagnosisError, '章节诊断暂不可用')
})

test('hide and detach invalidate requests and sheet timers; returning resumes selection', async () => {
  for (const lifecycle of ['hide', 'detached']) {
    const h = harness()
    await h.page.loadKnowledgeDiagnosisSubjects()
    h.hold(true); h.page.openKnowledgeSubjectSheet()
    const pending = h.page.selectKnowledgeDiagnosisSubject(select(301))
    if (lifecycle === 'hide') h.definition.pageLifetimes.hide.call(h.page)
    else h.definition.lifetimes.detached.call(h.page)
    const count = h.patches.length
    h.advance(180); h.pending[0].resolve(diagnosis(301)); await pending
    assert.equal(h.patches.length, count)
    assert.equal(h.page.data.knowledgeSubjectSheetVisible, false)
    assert.equal(h.page.data.knowledgeDiagnosis.subjectId, 302)
    if (lifecycle === 'hide') {
      h.hold(false)
      h.definition.pageLifetimes.show.call(h.page); await tick()
      assert.equal(h.page.data.knowledgeDiagnosis.subjectId, 301)
    }
  }
})

test('delayed view callbacks cannot notify an obsolete subject or a hidden/detached component', async () => {
  for (const lifecycle of ['switch', 'cached-switch', 'hide', 'detached']) {
    const h = harness()
    await h.page.loadKnowledgeDiagnosisSubjects()
    if (lifecycle === 'cached-switch') {
      await choose(h, 301)
      await choose(h, 302)
    }
    h.deferCallbacks(true)
    await choose(h, 301)
    const eventsBefore = h.events.length
    const patchesBefore = h.patches.length
    if (lifecycle.endsWith('switch')) {
      h.hold(true)
      h.page.data.subjectId = 304
      h.observe()
    } else if (lifecycle === 'hide') h.definition.pageLifetimes.hide.call(h.page)
    else h.definition.lifetimes.detached.call(h.page)
    h.flushCallback()
    assert.equal(h.events.length, eventsBefore, 'old callback must not send subjectchange')
    assert.equal(h.patches.slice(patchesBefore).some(patch => 'knowledgeDiagnosisBodyHeight' in patch), false)
    if (lifecycle.endsWith('switch')) {
      h.pending.at(-1).resolve(diagnosis(304)); await tick()
      h.flushCallback()
      assert.equal(h.page.data.subjectId, 304)
      assert.equal(h.page.data.knowledgeDiagnosis.subjectId, 304)
      assert.equal(h.events.at(-1).detail.subjectId, 304, 'latest callback still notifies parent')
    }
  }
})

test('catalog failure retries the real parent loader without launching or resetting selection', async () => {
  const h = harness(301, []), f = fixture()
  f.page._pageAlive = true
  f.page._subjectsRequestSeq = 0
  f.page.data.selectedSubjectId = 301
  f.page.data.selectedMode = 'sequential'
  let fail = true, launches = 0, retries = 0
  f.page.startPractice = () => { launches++ }
  f.page._launchPreset = { autostart: true }
  f.api.get = async () => { if (fail) throw Error('catalog unavailable'); return catalog }
  const parentSetData = f.page.setData.bind(f.page)
  f.page.setData = patch => {
    parentSetData(patch)
    for (const key of ['subjectTree', 'subjectsLoading', 'subjectsLoaded', 'subjectsLoadFailed']) {
      if (key in patch) h.page.data[key] = patch[key]
    }
    h.page.data.subjectId = f.page.data.selectedSubjectId || 0
    h.observe()
  }
  h.page.triggerEvent = (name, detail) => {
    if (name === 'retrysubjects') { retries++; return f.page.loadPracticeSubjects({ type: name, detail }) }
  }
  await f.page.loadPracticeSubjects()
  assert.equal(h.page.data.subjectsLoadFailed, true)
  assert.equal(h.page.data.subjectsLoading, false)
  assert.equal(h.page.data.knowledgeDiagnosisSubjectsLoaded, false, 'failed is not empty')
  assert.equal(h.calls.length, 0)
  fail = false
  await h.page.retryKnowledgeDiagnosisSubjects(); await tick()
  assert.equal(retries, 1)
  assert.equal(f.page.data.subjectsLoadFailed, false)
  assert.equal(f.page.data.subjectsLoaded, true)
  assert.equal(f.page.data.selectedSubjectId, 301)
  assert.equal(h.page.data.knowledgeDiagnosis.subjectId, 301)
  assert.equal(launches, 0)
  h.fail(true)
  await h.page.retryKnowledgeDiagnosis()
  assert.equal(h.page.data.knowledgeDiagnosisError, '章节诊断暂不可用')
  f.api.get = async () => []
  await f.page.loadPracticeSubjects({ preserveSelection: true, skipAutostart: true })
  assert.equal(h.page.data.knowledgeDiagnosisSubjectsLoaded, true)
  assert.equal(h.page.data.knowledgeDiagnosisSubjects.length, 0, 'successful empty catalog stays empty')
  assert.equal(h.page.data.knowledgeDiagnosisError, '', 'empty catalog clears the obsolete diagnosis error')
})

test('chapter launch uses current count, scoped random credentials and the existing submit mode', async () => {
  const h = harness(301), f = fixture()
  await h.page.loadKnowledgeDiagnosisSubjects()
  h.page.startKnowledgeDiagnosisPractice()
  const detail = h.events.find(event => event.name === 'start').detail
  let starts = 0
  Object.assign(f.page, { _pageAlive: true, _startPracticeController: () => ({ async start() {
    starts++; f.page.data.started = true
  } }) })
  Object.assign(f.page.data, { selectedMode: 'sequential', selectedSubjectId: 301, count: 20 })
  await f.page.startChapterPractice({ detail })
  assert.equal(starts, 1)
  const params = f.page._buildQuestionRequestParams()
  assert.equal(params.mode, 'random')
  assert.equal(params.subject_id, 301)
  assert.equal(params.count, 20, 'uses the configured question count')
  assert.equal(params.knowledge_point_id, 3010)
  assert.equal(params.include_descendants, true)
  assert.equal(params.exclude_answered, false)
  assert.equal(f.page._launchSource, 'knowledge_diagnosis')
  f.page._resetSession()
  const session = f.page._practiceSession
  applyBatchCredentials(session, { mode: 'random', batch_token: 'signed-batch', submission_request_id: 'submit' }, params.mode)
  assert.equal(session.batchMode, 'random')
  assert.equal(session.batchToken, 'signed-batch')
  const ports = f.page._submitEntryController().options
  const submitted = buildSubmitSession({ mode: ports.getBatchMode() || ports.getSelectedMode(),
    finishedAtMs: 1000, duration: 1, total: 20, answeredCount: 20 })
  assert.equal(submitted.mode, 'random', 'submission takes the signed batch mode over the UI mode')
  await f.page.startChapterPractice({ detail })
  assert.equal(starts, 1, 'duplicate start is ignored')
  for (const patch of [{ started: false, guestMode: true }, { guestMode: false, selectedMode: 'smart' },
    { selectedMode: 'sequential', selectedSubjectId: 304 },
    { selectedSubjectId: 900, selectedSubjectHasChildren: true }]) {
    Object.assign(f.page.data, patch)
    const attempt = patch.selectedSubjectHasChildren ? { diagnosis: { ...detail.diagnosis, subjectId: 900 } } : detail
    await f.page.startChapterPractice({ detail: attempt })
  }
  assert.equal(starts, 1, 'guest, switched mode and stale subject are rejected')
  assert.equal(buildQuestionRequestParams({ selectedMode: 'smart' }).mode, 'smart')
})

test('native templates move diagnosis to sequential setup and remove it from statistics', t => {
  const compiler = '/mnt/d/Code/WeixinDev/微信web开发者工具/resources/app.asar.unpacked/node_modules/wcc-exec/wcc.exe'
  if (!fs.existsSync(compiler)) return t.skip('WeChat WXML compiler is unavailable')
  const component = 'subpackages/study/practice/components/chapter-diagnosis/index.wxml'
  const practice = 'subpackages/study/practice/practice.wxml', dashboard = 'pages/dashboard/dashboard.wxml'
  const compiled = spawnSync(compiler, [component, practice, dashboard, 'utils/press-motion.wxs'], { cwd: root, encoding: 'utf8', timeout: 30000, maxBuffer: 6e6 })
  assert.equal(compiled.status, 0, compiled.stderr)
  const context = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(compiled.stdout, context)
  const flatten = node => node && typeof node === 'object' ? [node, ...(node.children || []).flatMap(flatten)] : []
  const render = (file, data) => { context.json = JSON.stringify(data); return flatten(context.$gwx(file)(vm.runInContext('JSON.parse(json)', context))) }
  const base = { entryResolved: true, started: false, selectedSubjectId: 301 }
  for (const [selectedMode, guestMode, visible] of [['sequential', false, true], ['random', false, false], ['smart', false, false], ['sequential', true, false]]) {
    const nodes = render(practice, { ...base, selectedMode, guestMode })
    assert.equal(nodes.some(node => node.tag === 'wx-chapter-diagnosis'), visible)
    if (visible) assert.equal(nodes.some(node => node.attr && node.attr.class && node.attr.class.includes('hero-start motion')), false)
  }
  const aggregateNodes = render(practice, { ...base, selectedMode: 'sequential', selectedSubjectHasChildren: true, settingsExpanded: true })
  assert.equal(aggregateNodes.some(node => node.tag === 'wx-chapter-diagnosis'), false)
  const disabledMode = aggregateNodes.find(node => node.attr && node.attr['data-mode'] === 'sequential')
  assert.equal(disabledMode.attr.ariaDisabled, true)
  assert.equal(disabledMode.attr.bindtap || '', '')
  const statNodes = render(dashboard, { pageReady: true, hero: {} })
  assert.equal(statNodes.some(node => node.attr && node.attr.id === 'knowledge-diagnosis-section'), false)
  const h = harness()
  const nodes = render(component, { ...h.page.data, knowledgeDiagnosis: { subjectId: 301, primary: { title: '树', masteryText: '75%', coverageText: '50%', weakCount: 2 }, report: { sessionCount: 3 } } })
  assert.equal(nodes.filter(node => node.attr && node.attr.bindtap === 'startKnowledgeDiagnosisPractice').length, 1)
  const byClass = (nodes, name) => nodes.some(node => node.attr && String(node.attr.class).split(' ').includes(name))
  const states = [
    { subjectsLoaded: false, subjectsLoading: true, subjectsLoadFailed: false, loading: true, error: false, empty: false },
    { subjectsLoaded: false, subjectsLoading: false, subjectsLoadFailed: true, loading: false, error: true, empty: false },
    { subjectsLoaded: true, subjectsLoading: false, subjectsLoadFailed: false, loading: false, error: false, empty: true },
  ]
  for (const state of states) {
    Object.assign(h.page.data, state, { subjectTree: [] })
    h.observe()
    const rendered = render(component, h.page.data)
    assert.equal(byClass(rendered, 'knowledge-diagnosis-loading-body'), state.loading)
    assert.equal(rendered.some(node => node.attr && node.attr.bindtap === 'retryKnowledgeDiagnosisSubjects'), state.error)
    assert.equal(byClass(rendered, 'knowledge-subject-empty'), state.empty)
  }
  const retryBinding = render(practice, { ...base, selectedMode: 'sequential', subjectsLoadFailed: true })
    .find(node => node.tag === 'wx-chapter-diagnosis')
  assert.equal(retryBinding.attr['bind:retrysubjects'], 'loadPracticeSubjects')
  const source = fs.readFileSync(path.join(root, 'pages/dashboard/dashboard.js'), 'utf8')
  assert.equal(source.includes('/study-hub/knowledge-diagnosis'), false)
  assert.equal(source.includes('knowledgeDiagnosis'), false)
})
