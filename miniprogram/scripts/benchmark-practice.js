/* Offline benchmark of the real Page, runner and synchronous storage adapter.
 * Usage: node scripts/benchmark-practice.js [path/to/miniprogram]
 * This measures JS handlers and serialized payloads, not WeChat frame latency.
 */
const path = require('node:path')
const { performance } = require('node:perf_hooks')
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'))
const memory = new Map([['user', { id: 9 }], ['token', 'benchmark']])
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value))
let metrics = {}
let pageDefinition
let runnerDefinition
let component

global.wx = {
  getStorageSync(key) { metrics.storageReads++; return clone(memory.get(key)) },
  setStorageSync(key, value) { metrics.storageWrites++; memory.set(key, clone(value)) },
  removeStorageSync: key => memory.delete(key),
  getPerformance: () => ({ now: () => performance.now() }),
  showToast() {}, pageScrollTo() {},
}
global.Page = definition => { pageDefinition = definition }
global.Component = definition => { runnerDefinition = definition }
global.getCurrentPages = () => []
require(path.join(root, 'config')).DEV = false
const api = require(path.join(root, 'utils/api'))
require(path.join(root, 'subpackages/study/practice/practice'))
require(path.join(root, 'subpackages/study/components/quiz-runner/quiz-runner'))

function resetMetrics() {
  metrics = { pageWrites: 0, pageBytes: 0, runnerWrites: 0, runnerBytes: 0,
    storageReads: 0, storageWrites: 0 }
}

function applyPatch(data, patch) {
  for (const [field, value] of Object.entries(patch)) {
    const keys = field.replace(/\[(\d+)\]/g, '.$1').split('.')
    let target = data
    for (const key of keys.slice(0, -1)) target = target[key]
    target[keys.at(-1)] = value
  }
}

function record(layer, patch) {
  metrics[layer + 'Bytes'] += Buffer.byteLength(JSON.stringify(patch))
  metrics[layer + 'Writes']++
}

function runner() {
  const data = clone(runnerDefinition.data)
  for (const [key, property] of Object.entries(runnerDefinition.properties)) data[key] = clone(property.value)
  const result = { ...runnerDefinition.methods, data,
    setData(patch, callback) { record('runner', patch); applyPatch(data, patch); if (callback) callback() },
    triggerEvent() {},
  }
  runnerDefinition.created.call(result)
  return result
}

function updateRunner(patch) {
  let observe = false
  for (const [field, value] of Object.entries(patch)) {
    const property = field.split(/[.[]/)[0]
    const mapped = property === 'currentAnswerState' ? 'answerState' : property
    if (!Object.hasOwn(runnerDefinition.properties, mapped)) continue
    applyPatch(component.data, { [field.replace(property, mapped)]: clone(value) })
    if (property === 'currentQuestion' || property === 'currentAnswerState') observe = true
  }
  if (observe) runnerDefinition.observers['currentQuestion, answerState'].call(
    component, component.data.currentQuestion, component.data.answerState)
}

async function main() {
  resetMetrics()
  component = runner()
  const page = { ...pageDefinition, data: clone(pageDefinition.data),
    setData(patch, callback) {
      record('page', patch)
      applyPatch(this.data, patch)
      updateRunner(patch)
      if (callback) callback()
    },
  }
  page._warmQuestionImages = () => {}
  page._startTimer = () => {}
  page._clearTimer = () => {}
  page._offerPendingSubmissionRecovery = async () => false
  page._readPendingSubmission = () => null
  const questions = Array.from({ length: 30 }, (_, index) => ({
    id: index + 101, question_version_id: index + 201, subject_id: 7, question_type: 'single_choice',
    content: { text: '给定一个序列，请选择满足条件的表达式。'.repeat(40) },
    options: Object.fromEntries(['A', 'B', 'C', 'D'].map(key =>
      [key, ('$\frac{n(n+1)}{2}$，' + key + ' 项说明。').repeat(12)])),
  }))
  api.get = async route => route === '/practice/subjects'
    ? [{ subject_id: 7, display_name: '科目' }]
    : { questions, batch_token: 'batch', submission_request_id: 'request', mode: 'random' }
  page.onLoad({ subject_id: '7', count: '30', mode: 'random', autostart: '1', direct: '1',
    source: 'knowledge_map', knowledge_point_id: '8' })
  await page.onReady()
  if (!page.data.currentQuestion) throw new Error('benchmark failed to load the question batch')
  const entry = { ...metrics }
  for (let i = 0; i < 20; i++) page.selectOption({ detail: { option: ['A', 'B', 'C', 'D'][i % 4] } })
  resetMetrics()
  const samples = []
  for (let i = 0; i < 300; i++) {
    const start = performance.now()
    page.selectOption({ detail: { option: ['A', 'B', 'C', 'D'][i % 4] } })
    samples.push(performance.now() - start)
  }
  const hotPath = { ...metrics }
  const flushStart = performance.now()
  page.onHide()
  const flushMs = performance.now() - flushStart
  const flushStorageWrites = metrics.storageWrites - hotPath.storageWrites
  page._resetPracticeStateAfterExit()
  page.onUnload()
  runnerDefinition.lifetimes.detached.call(component)
  samples.sort((a, b) => a - b)
  console.log(JSON.stringify({ node: process.version, batchSize: 30, selections: samples.length,
    entry, hotPath, meanHandlerMs: samples.reduce((a, b) => a + b, 0) / samples.length,
    p50HandlerMs: samples[Math.floor(samples.length * 0.5)],
    p95HandlerMs: samples[Math.floor(samples.length * 0.95)],
    flushMs, flushStorageWrites }, null, 2))
}

main().catch(error => { console.error(error); process.exitCode = 1 })
