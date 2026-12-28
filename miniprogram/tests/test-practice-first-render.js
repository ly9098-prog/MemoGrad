const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { spawnSync } = require('node:child_process')
const { test } = require('node:test')
const lifecycle = require('../subpackages/study/practice/utils/practice-lifecycle-flow')
const launch = require('../subpackages/study/practice/utils/practice-launch-flow')
const preset = require('../subpackages/study/practice/utils/launch-preset')
const { createStartPracticeController } = require('../subpackages/study/practice/utils/start-practice-controller')

test('knowledge launch publishes the runner subject and count during onLoad', () => {
  const page = {
    data: { count: 5, selectedMode: 'random', started: false },
    setData(patch) { Object.assign(this.data, patch) },
    _parseLaunchPreset: () => ({ source: 'knowledge_map', autostart: true,
      subjectId: 7, knowledgePointId: 2, subjectName: '数据结构', mode: 'random', count: 10 }),
    _resetSession() {}, _initCustomNavigation() {}, _updateComputedFields() {},
    _exitGuardController: () => ({ syncVisibility() {} }),
  }
  lifecycle.onLoad(page, {}, { fastLaunchPresetView: preset.fastLaunchPresetView,
    resetRenderGuard() {}, setRenderGuardPage() {} })
  assert.equal(page.data.launchingPreset, true)
  assert.equal(page.data.selectedSubjectId, 7)
  assert.equal(page.data.selectedSubjectName, '数据结构')
  assert.equal(page.data.count, 10)
  assert.equal(page.data.started, false, 'recovery and batch validation precede starting a session')
})

test('practice consumes a shared-card transition key before the first runner render', () => {
  const page = {
    data: { count: 5, selectedMode: 'random', started: false },
    setData(patch) { Object.assign(this.data, patch) },
    _parseLaunchPreset: () => ({ source: 'home', autostart: true, subjectId: 7,
      includeChildren: true, mode: 'random', count: 5 }),
    _resetSession() {}, _initCustomNavigation() {}, _updateComputedFields() {},
    _exitGuardController: () => ({ syncVisibility() {} }),
  }
  lifecycle.onLoad(page, { _motion: 'card-42' }, {
    fastLaunchPresetView: preset.fastLaunchPresetView,
    resetRenderGuard() {},
    setRenderGuardPage() {},
  })
  assert.equal(page.data.sharedCardKey, 'card-42')
  assert.match(
    fs.readFileSync(path.resolve(__dirname, '../subpackages/study/practice/practice.wxml'), 'utf8'),
    /<shared-card-transition transition-key="\{\{sharedCardKey\}\}" \/>/,
  )
})

test('fast launch can request questions before the view acknowledges its setup render', async () => {
  const callbacks = []
  const page = {
    data: { selectedMode: 'random', count: 5 },
    _launchPreset: { subjectId: 7, autostart: true, mode: 'random', count: 10 },
    setData(patch, callback) {
      Object.assign(this.data, patch)
      if (callback) callbacks.push(callback)
    },
    _updateComputedFields() {}, _queueRememberSubject() {},
  }
  assert.equal(await launch._applyFastLaunchPreset(page, preset), true)
  assert.equal(page.data.selectedSubjectId, 7)
  assert.equal(callbacks.length, 0, 'the request proceeds without a setData render callback')
})

test('declining pending submission recovery leaves fast launch on setup without prompting twice', async () => {
  let prompts = 0
  let loads = 0
  const subjectLoads = []
  const page = {
    data: { launchingPreset: true, started: false, loading: false },
    _pageAlive: true,
    _coldResumeRequested: false,
    _fastLaunchEligible: true,
    setData(patch) { Object.assign(this.data, patch) },
    _offerPendingSubmissionRecovery: async () => { prompts++; return false },
    _readPendingSubmission: () => ({ requestId: 'pending' }),
    _applyFastLaunchPreset: async () => true,
    startPractice: async () => {
      loads++
      await createStartPracticeController({
        isLoading: () => page.data.loading,
        isSubmitting: () => false,
        readPendingSubmission: () => page._readPendingSubmission(),
        offerPendingSubmissionRecovery: () => page._offerPendingSubmissionRecovery(),
      }).start()
    },
    loadPracticeSubjects: options => { subjectLoads.push(options); return Promise.resolve() },
  }
  await lifecycle.onReady(page, { config: { DEV: false }, getConsole: () => console, getDate: () => Date })
  assert.equal(prompts, 1)
  assert.equal(loads, 0, 'an unresolved recovery prompt must stop automatic practice start')
  assert.equal(page.data.launchingPreset, false)
  assert.deepEqual(subjectLoads, [{ skipAutostart: true, preserveSelection: true, silent: true }])
})

test('clearing a pending submission allows fast launch to request its questions once', async () => {
  let pending = { requestId: 'blocked' }
  let prompts = 0
  let questionLoads = 0
  const page = {
    data: { launchingPreset: true, started: false, loading: false, selectedSubjectId: 7 },
    _pageAlive: true,
    _coldResumeRequested: false,
    _fastLaunchEligible: true,
    setData(patch) { Object.assign(this.data, patch) },
    _offerPendingSubmissionRecovery: async () => {
      prompts++
      pending = null
      return false
    },
    _readPendingSubmission: () => pending,
    _applyFastLaunchPreset: async () => true,
    loadPracticeSubjects: () => Promise.resolve(),
  }
  const controller = createStartPracticeController({
    isLoading: () => page.data.loading,
    isSubmitting: () => false,
    readPendingSubmission: () => page._readPendingSubmission(),
    offerPendingSubmissionRecovery: () => page._offerPendingSubmissionRecovery(),
    getSelectedSubjectId: () => page.data.selectedSubjectId,
    createTraceId: () => 'launch-test',
    setSubmittedResultPayload() {}, resetSession() {}, setTraceId() {},
    setData: patch => page.setData(patch),
    setUnloadGuard() {}, flushPendingRecentSubject() {},
    loadQuestions: async () => {
      questionLoads++
      page.setData({ launchingPreset: false, loading: false })
    },
  })
  page.startPractice = () => controller.start()
  await lifecycle.onReady(page, { config: { DEV: false }, getConsole: () => console, getDate: () => Date })
  assert.equal(prompts, 1)
  assert.equal(questionLoads, 1)
  assert.equal(page.data.started, true)
  assert.equal(page.data.launchingPreset, false)
  assert.equal(page.data.loading, false)
})

test('fast launch releases its loading view if start returns without starting a session', async () => {
  const page = {
    data: { launchingPreset: true, started: false, loading: false },
    _pageAlive: true,
    _coldResumeRequested: false,
    _fastLaunchEligible: true,
    setData(patch) { Object.assign(this.data, patch) },
    _offerPendingSubmissionRecovery: async () => false,
    _readPendingSubmission: () => null,
    _applyFastLaunchPreset: async () => true,
    startPractice: async () => {},
    loadPracticeSubjects: () => Promise.resolve(),
  }
  await lifecycle.onReady(page, { config: { DEV: false }, getConsole: () => console, getDate: () => Date })
  assert.equal(page.data.launchingPreset, false)
  assert.equal(page.data.started, false)
})

test('native-compiled practice mounts one loading runner and fills it when questions arrive', t => {
  const artifact = process.env.PRACTICE_WXML_ARTIFACT
  const compiler = '/mnt/d/Code/WeixinDev/微信web开发者工具/resources/app.asar.unpacked/node_modules/wcc-exec/wcc.exe'
  if (!artifact && !fs.existsSync(compiler)) return t.skip('WeChat WXML compiler is unavailable')
  let source
  if (artifact) source = fs.readFileSync(artifact, 'utf8')
  else {
    const compiled = spawnSync(compiler, [
      'subpackages/study/practice/practice.wxml',
      'utils/press-motion.wxs', 'utils/motion-physics.wxs',
    ], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 30000 })
    assert.equal(compiled.status, 0, compiled.stderr || String(compiled.error || ''))
    source = compiled.stdout
  }
  const context = vm.createContext({ window: { __webview_engine_version__: 0.02 }, console })
  vm.runInContext(source, context)
  const render = context.$gwx('subpackages/study/practice/practice.wxml')
  const all = node => [node, ...(node.children || []).flatMap(child =>
    child && typeof child === 'object' ? all(child) : [])]
  const byClass = (node, name) => all(node).filter(item =>
    String((item.attr || {}).class || '').split(/\s+/).includes(name))
  const initial = render({ entryResolved: false })
  assert.ok(all(initial).some(item => item.tag === 'wx-practice-placeholder'),
    'the initial view has a readable placeholder before onLoad updates cross the bridge')
  const runner = node => all(node).find(item => item.tag === 'wx-quiz-runner')
  const launch = { entryResolved: true, launchingPreset: true, started: false,
    selectedSubjectName: '数据结构', count: 10, totalQuestions: 0 }
  const entry = render(launch)
  assert.ok(runner(entry), 'the runner mounts before the network response')
  assert.equal(runner(entry).attr.loading, true)
  assert.equal(runner(entry).attr.totalCount, 10)
  assert.equal(runner(entry).attr.subjectName, '数据结构')
  assert.equal(runner(entry).attr.submitDisabled, true)
  assert.equal(runner(entry).attr.nextDisabled, true)
  assert.equal(byClass(entry, 'setup').length, 0)
  assert.equal(byClass(entry, 'loading-wrap').length, 0)
  assert.ok(runner(render({ ...launch, started: true, loading: true })),
    'question loading retains the mounted runner')
  const loaded = runner(render({ ...launch, started: true, launchingPreset: false,
    loading: false, totalQuestions: 8, currentQuestion: { id: 21 }, submitted: false }))
  assert.equal(loaded.attr.loading, false)
  assert.equal(loaded.attr.totalCount, 8)
  assert.equal(loaded.attr.submitDisabled, false)
  const failed = render({ ...launch, launchingPreset: false, started: false, errorText: '加载失败' })
  assert.equal(runner(failed), undefined)
  assert.equal(byClass(failed, 'setup').length, 1, 'failed loads retain setup and retry')
  for (const state of [
    { launchingPreset: true },
    { launchingPreset: false, started: false, errorText: '加载失败' },
    { launchingPreset: false, started: false, errorText: '暂无可练题目' },
  ]) {
    const direct = render({ ...launch, directEntry: true, ...state })
    assert.ok(runner(direct), 'direct entry keeps the runner for loading, errors and empty batches')
    assert.equal(byClass(direct, 'setup').length, 0)
    assert.equal(runner(direct).attr.errorText, state.errorText)
  }
})

test('heavy runner injection waits for use and retains a visible, dismissible placeholder', () => {
  const directory = path.resolve(__dirname, '../subpackages/study/practice')
  const config = JSON.parse(fs.readFileSync(path.join(directory, 'practice.json'), 'utf8'))
  assert.equal(config.componentPlaceholder['quiz-runner'], 'practice-placeholder')
  const placeholderPath = path.resolve(directory, config.usingComponents['practice-placeholder'])
  const script = fs.readFileSync(placeholderPath + '.js', 'utf8')
  assert.doesNotMatch(script, /require\(/)
  let definition
  vm.runInNewContext(script, { Component(value) { definition = value } })
  const events = []
  definition.methods.goBack.call({ triggerEvent: name => events.push(name) })
  assert.deepEqual(events, ['exit'])
  const markup = fs.readFileSync(placeholderPath + '.wxml', 'utf8')
  assert.match(markup, /正在准备练习/)
  assert.match(markup, /bindtap="goBack"/)
  assert.match(markup, /<image class="placeholder-back-icon"/)
  const styles = fs.readFileSync(placeholderPath + '.wxss', 'utf8')
  assert.match(styles, /\.placeholder-back-icon\s*\{[^}]*width: 22px; height: 22px;/)
  assert.doesNotMatch(styles, /\.placeholder-back\s+image\b/)
  const pageMarkup = fs.readFileSync(path.join(directory, 'practice.wxml'), 'utf8')
  assert.doesNotMatch(pageMarkup, /route-enter-task/)
})
