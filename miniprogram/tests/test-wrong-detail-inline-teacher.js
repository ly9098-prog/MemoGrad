const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createTeacherActionController } = require('../subpackages/study/wrong-detail/utils/teacher-action-controller')
function fixture() {
  const data = { teacherLoadingAction: '', teacherResult: null, teacherSheetVisible: false }, cache = new Map(), inflight = new Map(), calls = []
  let sequence = 0, alive = true, question = { id: 7, question_id: 20, wrong_answer: 'B' }
  const options = {
    getAiLoading: () => false, getAiRegenerating: () => false,
    getTeacherLoadingAction: () => data.teacherLoadingAction,
    getAiAvailabilityEnabled: () => true, getAiAvailabilityMessage: () => '',
    getWq: () => question, getErrorDiagnosis: () => ({ id: 3, question_version_id: 9 }),
    setData: patch => { calls.push(patch); Object.assign(data, patch) }, showToast: value => calls.push(value),
    buildCacheKey: (q, d, a) => q.id + ':' + a,
    getCacheEntry: key => cache.get(key), setCacheEntry: (key, value) => cache.set(key, value),
    getInflight: key => inflight.get(key), setInflight: (key, p) => inflight.set(key, p), deleteInflight: key => inflight.delete(key),
    nextRequestSequence: () => ++sequence, getRequestSequence: () => sequence,
    isAlive: () => alive, postTeacher: async payload => { calls.push({ payload }); return { summary: '真实解析' } },
    normalizeResult: value => value, presentResult: value => value, errorMessage: error => error.message,
    getAvailabilityFromError: () => null, applyAvailability: value => calls.push(value),
  }
  return { data, cache, inflight, calls, options, controller: createTeacherActionController(options),
    switchQuestion() { question = { id: 8, question_id: 21 }; sequence++; Object.assign(data, { teacherLoadingAction: '', teacherLastAction: '', teacherResult: null }) },
    unload() { alive = false } }
}
const tap = (action = 'core_concept', inline = true) => ({ currentTarget: { dataset: { action, inline } } })
test('inline request commits the real result and cache without opening a sheet', async () => {
  const f = fixture(); await f.controller.run(tap())
  assert.equal(f.data.teacherSheetVisible, false)
  assert.equal(f.data.teacherLastAction, 'core_concept')
  assert.equal(f.data.teacherResult.summary, '真实解析')
  assert.deepEqual(f.calls.find(c => c.payload).payload, { question_id: 20, action: 'core_concept', question_version_id: 9, diagnosis_id: 3, user_answer: 'B' })
  assert.equal(f.inflight.size, 0)
  const count = f.calls.filter(c => c.payload).length
  f.data.teacherResult = null; await f.controller.run(tap())
  assert.equal(f.data.teacherResult.summary, '真实解析')
  assert.equal(f.data.teacherSheetVisible, false)
  assert.equal(f.calls.filter(c => c.payload).length, count)
})
test('inline busy state does not open a sheet; existing modal callers still do', async () => {
  const f = fixture(); f.data.teacherLoadingAction = 'core_concept'
  await f.controller.run(tap()); assert.equal(f.calls.length, 0)
  await f.controller.run(tap('core_concept', false)); assert.equal(f.data.teacherSheetVisible, true)
  f.data.teacherLoadingAction = ''; await f.controller.run(tap('core_concept', false))
  assert.equal(f.data.teacherSheetVisible, true)
  await f.controller.run(tap('core_concept', 'true')); assert.equal(f.data.teacherSheetVisible, false)
})
test('failed inline request supports retry and does not cache a failure or fallback', async () => {
  const f = fixture(); f.options.postTeacher = async () => { throw new Error('网络中断') }
  await f.controller.run(tap())
  assert.equal(f.data.teacherErrorText, '网络中断'); assert.equal(f.data.teacherSheetVisible, false)
  assert.equal(f.data.teacherLoadingAction, ''); assert.equal(f.cache.size, 0)
  f.options.postTeacher = async () => ({ summary: '恢复后的讲解', fromFallback: true })
  await f.controller.run(tap()); assert.equal(f.data.teacherErrorText, '')
  assert.equal(f.data.teacherResult.summary, '恢复后的讲解'); assert.equal(f.cache.size, 0)
})
test('late inline responses cannot replace the next question or update an unloaded page', async () => {
  for (const change of ['switchQuestion', 'unload']) {
    const f = fixture(); let finish
    f.options.postTeacher = () => new Promise(resolve => { finish = resolve })
    const pending = f.controller.run(tap()); f[change](); const count = f.calls.length
    finish({ summary: '上一题的讲解' }); await pending
    assert.equal(f.calls.length, count); assert.equal(f.data.teacherResult, null)
    assert.equal(f.inflight.size, 0)
  }
})
