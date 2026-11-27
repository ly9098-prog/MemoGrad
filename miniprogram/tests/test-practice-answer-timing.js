const { test } = require('node:test')
const assert = require('node:assert/strict')
const base = '../subpackages/study/practice/utils/'
const collector = require(base + 'answer-timing-collector')
const { buildSubmitAnswers } = require(base + 'submit-session-builder')
const { buildSubmissionSnapshot } = require(base + 'submission-snapshot-builder')

function fixture() {
  let wall = Date.parse('2026-11-27T00:00:00Z'), mono = 10, map = {}
  const state = collector.create(() => wall, () => mono)
  return {
    state,
    change(next, ms = 0, wallDelta = ms) {
      wall += wallDelta; mono += ms
      collector.record(state, map, next, () => wall, () => mono)
      map = next
    },
    timings: () => collector.exportTimings(state, () => wall, () => mono),
  }
}

test('first interaction, revisits, clearing, same value and same-millisecond order', () => {
  const f = fixture()
  f.change({ 1: 'A' })
  f.change({ 1: 'A', 2: 'B' })
  f.change({ 1: 'A', 2: 'B' })
  f.change({ 2: 'B' }, 1000)
  f.change({ 1: 'C', 2: 'B' }, 1000)
  const timing = f.timings()
  assert.equal(f.state.sequence, 4)
  assert.equal(timing[1].first_answer_seq, 1)
  assert.equal(timing[2].first_answer_seq, 2)
  assert.equal(timing[1].last_answer_seq, 4)
  assert.equal(timing[1].first_answered_at, timing[2].first_answered_at)
  assert.equal(timing[1].last_answered_at, '2026-11-27T00:00:02.000Z')
  assert.deepEqual(Object.keys(f.state.entries[1]).sort(), [
    'first_answer_seq', 'first_answered_at', 'last_answer_seq', 'last_answered_at',
  ])
})

test('partial multi-blank starts timing; completed-only builder omits unfinished questions', () => {
  const f = fixture()
  f.change({ 1: '{"a":"A"}', 2: 'B' })
  f.change({ 1: '{"a":"A","b":"C"}', 2: 'B' }, 1000)
  const answers = buildSubmitAnswers({ completedQuestions: [{ id: 1 }],
    answerMap: { 1: '{"a":"A","b":"C"}' }, answerTimings: f.timings() })
  assert.equal(answers.length, 1)
  assert.equal(answers[0].answer_timing.first_answer_seq, 1)
  assert.equal(answers[0].answer_timing.last_answer_seq, 3)
})

test('clock reversal or >5-second delta difference taints every answer and stays sticky', () => {
  for (const jump of [-1000, 10001]) {
    const f = fixture()
    f.change({ 1: 'A' })
    f.change({ 1: 'B', 2: 'C' }, 1000, jump)
    f.change({ 1: 'C', 2: 'C' }, 1000)
    assert.equal(f.timings()[1].clock_status, 'clock_anomaly')
    assert.equal(f.timings()[2].clock_status, 'clock_anomaly')
  }
  const f = fixture()
  f.change({ 1: 'A' }, 60000) // Matching background elapsed time isn't a wall jump.
  assert.equal(f.timings()[1].clock_status, 'client_reported')
})

test('cold restore retains first observation and sequence with a fresh monotonic origin', () => {
  const f = fixture()
  f.change({ 1: 'A' }, 1000)
  const restored = collector.restore(JSON.parse(JSON.stringify(f.state)))
  collector.record(restored, { 1: 'A' }, { 1: 'B' },
    () => Date.parse('2026-11-27T01:00:00Z'), () => 1)
  const result = collector.exportTimings(restored,
    () => Date.parse('2026-11-27T01:00:00Z'), () => 1)
  assert.equal(result[1].first_answer_seq, 1)
  assert.equal(result[1].last_answer_seq, 2)
  assert.equal(result[1].clock_status, 'client_reported')
  assert.equal(f.state.sequence, 1)
})

test('old, corrupt or failed collectors omit metadata without breaking submission', () => {
  for (const saved of [undefined, {}, { version: 1, sequence: -1 }]) {
    const state = collector.restore(saved)
    collector.record(state, {}, { 1: 'A' })
    assert.deepEqual(collector.exportTimings(state), {})
  }
  const f = fixture()
  collector.record(f.state, {}, { 1: 'A' }, () => NaN, () => 1)
  assert.deepEqual(f.timings(), {})
  assert.equal(collector.create(() => { throw new Error('clock') }), null)
})

test('submission snapshot isolates answer and timing mutations for identical retries', () => {
  const f = fixture()
  f.change({ 1: 'A' })
  const answers = buildSubmitAnswers({ completedQuestions: [{ id: 1 }],
    answerMap: { 1: 'A' }, answerTimings: f.timings() })
  const snapshot = buildSubmissionSnapshot({ answers, session: { duration_sec: 1 },
    skippedQuestionIds: [], partialQuestionIds: [] })
  assert.ok(Object.isFrozen(snapshot.answers))
  assert.ok(Object.isFrozen(snapshot.answers[0].answer_timing))
  const serialized = JSON.stringify(snapshot)
  answers[0].answer_timing.last_answer_seq = 99
  answers[0].user_answer = 'B'
  f.change({ 1: 'B' }, 1000)
  assert.equal(JSON.stringify(snapshot), serialized)
  assert.deepEqual(JSON.parse(serialized).answers, snapshot.answers)
})


test('clock delta threshold is strict and corrupt cold metadata disables collection', () => {
  const f = fixture()
  f.change({ 1: 'A' }, 1000, 6000)
  assert.equal(f.timings()[1].clock_status, 'client_reported')
  f.change({ 1: 'B' }, 1000, 6001)
  assert.equal(f.timings()[1].clock_status, 'clock_anomaly')
  const saved = JSON.parse(JSON.stringify(f.state))
  saved.entries[1].answer = 'must not become a historical answer log'
  assert.equal(collector.restore(saved), null)
  assert.equal(collector.restore({ ...f.state, entries: 4 }), null)
  assert.equal(collector.restore({ ...f.state, entries: {} }, { 1: 'A' }), null)
  const empty = fixture()
  empty.change({ 1: ' ' })
  assert.deepEqual(empty.timings(), {})
})
