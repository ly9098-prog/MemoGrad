const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const root = path.resolve(__dirname, '../../subpackages/study/practice')
const FACTORIES = {
  "./utils/recent-subject-controller": "createRecentSubjectController",
  "./utils/subject-sheet-controller": "createSubjectSheetController",
  "./utils/subject-selection-controller": "createSubjectSelectionController",
  "./utils/launch-return-controller": "createLaunchReturnController",
  "./utils/exit-guard-controller": "createExitGuardController",
  "./utils/exit-request-controller": "createExitRequestController",
  "./utils/paused-confirm-controller": "createPausedConfirmController",
  "./utils/submitted-result-controller": "createSubmittedResultController",
  "./utils/submit-success-controller": "createSubmitSuccessController",
  "./utils/submit-flow-controller": "createSubmitFlowController",
  "./utils/start-practice-controller": "createStartPracticeController",
  "./utils/image-warm-controller": "createImageWarmController",
  "./utils/submission-lock-controller": "createSubmissionLockController",
  "./utils/answer-interaction-controller": "createPracticeAnswerInteractionController",
  "./utils/question-display-controller": "createPracticeQuestionDisplayController",
  "./utils/computed-fields-controller": "createComputedFieldsController",
  "./utils/answer-feedback-controller": "createAnswerFeedbackController",
  "./utils/render-invariant-controller": "createRenderInvariantController",
  "./utils/question-timer-controller": "createQuestionTimerController",
  "./utils/question-load-controller": "createQuestionLoadController",
  "./utils/pending-submission-controller": "createPendingSubmissionController",
  "./utils/self-heal-controller": "createSelfHealController",
  "./utils/submit-error-controller": "createSubmitErrorController",
  "./utils/submit-entry-controller": "createSubmitEntryController"
}

function fixture(sourcePath = process.env.PRACTICE_PAGE_SOURCE) {
  const calls = [], instances = [], cache = new Map()
  let definition
  const api = { now: () => 1234, createTraceId: () => 'trace' }
  const config = { DEV: false, enableMathImage: false }
  const stubs = {
    '../../../../utils/storage': {
      get: key => context.wx.getStorageSync(key),
      set: (key, value) => context.wx.setStorageSync(key, value),
      ownerFingerprint: () => String((context.wx.getStorageSync('user') || {}).id || ''),
    },
    './cold-resume-controller': {
      userId: () => '', persist() {}, schedule() {}, restore: () => false, clear() {}, hasPending: () => false,
    },
    '../../../utils/api': api, '../../../config': config,
    '../../../utils/launch-session-store': { saveGuestResult: () => true },
    '../../../utils/login-gate': { promptLogin: async options => { calls.push(['login', options]); return false } },
    '../../../utils/debug': { debugLog() {}, saveDebugSnapshot() {}, shouldDebugQuestion: () => false },
    '../utils/stem-render': { setRenderGuardPage: name => calls.push(['guard', name]), resetRenderGuard: () => calls.push(['resetGuard']) },
    '../utils/question-runner-adapter': {}, '../utils/question-image-cache': {},
  }
  stubs['./answer-timing-collector'] = { create: () => null, record() {}, exportTimings: () => ({}) }
  const platform = new Proxy({}, { get: (object, key) => key in object ? object[key] : (...args) => { calls.push([key, ...args]); return undefined } })
  const context = vm.createContext({ Page: value => { definition = value }, wx: platform,
    console: { warn: (...args) => calls.push(['warn', ...args]), error: (...args) => calls.push(['error', ...args]), log: (...args) => calls.push(['log', ...args]) },
    Date: { now: () => 1000 }, Math, Promise, getCurrentPages: () => [],
    setTimeout: (fn, delay) => { calls.push(['timeout', fn, delay]); return 11 },
    clearTimeout: id => calls.push(['clearTimeout', id]), setInterval, clearInterval,
  })
  function load(filename) {
    if (cache.has(filename)) return cache.get(filename).exports
    const module = { exports: {} }; cache.set(filename, module)
    const required = request => {
      if (Object.hasOwn(stubs, request)) return stubs[request]
      if (Object.hasOwn(FACTORIES, request)) return { [FACTORIES[request]]: options => {
        const instance = { type: FACTORIES[request], options }
        if (request === './utils/exit-guard-controller') {
          Object.assign(instance, load(path.join(root, 'utils/exit-guard-controller.js')).createExitGuardController(options))
        }
        instances.push(instance); return instance
      } }
      const resolved = require.resolve(path.resolve(path.dirname(filename), request))
      if (!resolved.startsWith(path.resolve(root, '..') + path.sep)) throw Error('Unexpected dependency: ' + request)
      return load(resolved)
    }
    const input = filename === path.join(root, 'practice.js') && sourcePath ? sourcePath : filename
    vm.runInContext('(function(require,module,exports) {\n' + fs.readFileSync(input, 'utf8') + '\n})', context, { filename })(required, module, module.exports)
    return module.exports
  }
  load(path.join(root, 'practice.js'))
  const page = Object.assign({}, definition, { data: JSON.parse(JSON.stringify(definition.data)),
    setData(patch, callback) { calls.push(['setData', patch]); Object.assign(this.data, patch); if (callback) callback() },
  })
  return { page, methods: definition, calls, instances, stubs, api, config, context, platform }
}

// Public catalog response shape. IDs are deliberately synthetic: exam408 is a
// product code, never a numeric-ID contract. Mirrors the enabled API fields.
function subjectCatalogFixture() {
  const leaf = (id, code, name, parentId, order) => ({
    subject_id: id, subject_code: code, product_code: code,
    display_name: name, subject_name: name, parent_id: parentId,
    level: parentId == null ? 1 : 2, sort_order: order, children: [],
  })
  return [
    { ...leaf(70, 'exam408', '计算机综合', null, 0), children: [
      leaf(71, 'data_structure', '数据结构', 70, 10),
      leaf(72, 'computer_organization', '计算机组成原理', 70, 20),
      leaf(73, 'operating_system', '操作系统', 70, 30),
      leaf(74, 'computer_network', '计算机网络', 70, 40),
    ] },
    { ...leaf(80, 'math', '数学', null, 50), children: [
      leaf(81, 'advanced_math', '高等数学', 80, 10),
      leaf(82, 'linear_algebra', '线性代数', 80, 20),
    ] },
    leaf(90, 'english', '英语', null, 60),
    leaf(100, 'politics', '政治', null, 70),
  ]
}

module.exports = { fixture, FACTORIES, subjectCatalogFixture }
