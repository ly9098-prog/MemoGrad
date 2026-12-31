const test = require('node:test')
const assert = require('node:assert/strict')
const {
  buildReviewResultPayload,
  buildReviewResultUrl,
} = require('../subpackages/study/review-today/utils/review-result-payload-builder')
const { normalizeReviewQuestion } = require('../subpackages/study/review-today/utils/review-runner-support')

const groupQuestions = [
  { question_id: 11, question_version_id: 3, content: { text: '题目甲' }, options: { A: '1' }, question_type: 'single', knowledge_points: ['线性表'] },
  { question_id: 12, question_version_id: 4, content: { text: '题目乙' }, options: { A: '2' }, question_type: 'single' },
  { question_id: 13, question_version_id: 5, content: { text: '题目丙' }, options: null, question_type: 'blank' },
]

const groupResults = [
  { question_id: 11, question_version_id: 3, schedule_id: 1, occurrence_seq: 0, wasSubmitted: true, isCorrect: true, userAnswer: 'A', correctAnswer: 'A' },
  { question_id: 12, question_version_id: 4, schedule_id: 2, occurrence_seq: 1, wasSubmitted: true, isCorrect: false, userAnswer: 'B', correctAnswer: 'C', wrongQuestionId: 71 },
  { question_id: 13, question_version_id: 5, schedule_id: 3, occurrence_seq: 2, wasSubmitted: false, isCorrect: false, userAnswer: '', correctAnswer: '' },
]

test('maps review results onto the practice-result cache contract', () => {
  const payload = buildReviewResultPayload({ groupResults, groupQuestions, durationSec: 125.6, now: 1700000000000, random: 0.5 })
  assert.equal(payload.correct, 1)
  assert.equal(payload.wrong, 1)
  assert.equal(payload.skipped, 1)
  assert.equal(payload.partial, 0)
  assert.equal(payload.total, 3)
  assert.equal(payload.duration, 126)
  assert.match(payload._cacheKey, /^pr_1700000000000_[0-9a-z]{2,8}$/)
  assert.equal(payload._createdAt, 1700000000000)
  assert.equal(payload.results.length, 3)
  assert.equal(payload.questions.length, 3)
  assert.equal(payload.results[0].status, 'correct')
  assert.equal(payload.results[0].wrong_question_id, null)
  assert.equal(payload.results[1].status, 'wrong')
  assert.equal(payload.results[1].wrong_question_id, 71)
  assert.equal(payload.results[2].status, 'skipped')
  assert.equal(payload.questions[0].id, 11)
  assert.equal(payload.questions[0].stem, '题目甲')
  assert.deepEqual(payload.questions[0].knowledge_points, ['线性表'])
  assert.deepEqual(payload.questions[1].knowledge_points, [])
  assert.equal(payload.subject_name, '今日复习')
  assert.equal(payload._source, 'review_today')
})

test('failed submissions keep their slot without fake correctness', () => {
  const payload = buildReviewResultPayload({
    groupResults: [{ question_id: 9, wasSubmitted: true, submitFailed: true, isCorrect: false, userAnswer: 'A', correctAnswer: 'B' }],
    groupQuestions: [{ question_id: 9, question_version_id: 1, content: { text: '题' } }],
    now: 1,
    random: 0.2,
  })
  assert.equal(payload.results[0].status, 'partial')
  assert.equal(payload.correct, 0)
  assert.equal(payload.wrong, 0)
  assert.equal(payload.partial, 1)
})

test('total counts every normalized status and excludes absent results', () => {
  const payload = buildReviewResultPayload({
    groupResults: [...groupResults, null, undefined,
      { question_id: 14, wasSubmitted: true, submitFailed: true, isCorrect: true }],
    now: 1,
    random: 0.2,
  })
  assert.equal(payload.total, 4)
  assert.equal(payload.total, payload.results.length)
  assert.equal(payload.total, payload.correct + payload.wrong + payload.skipped + payload.partial)
  assert.deepEqual(payload.results.map(item => item.status), ['correct', 'wrong', 'skipped', 'partial'])
  const empty = buildReviewResultPayload({ groupResults: [null, undefined], now: 1, random: 0.2 })
  assert.equal(empty.total, 0)
  assert.equal(buildReviewResultUrl(empty), '')
})

test('builds the redirect url with the cache key and review source', () => {
  const payload = buildReviewResultPayload({ groupResults, groupQuestions, durationSec: 10, now: 1700000000000, random: 0.5 })
  const url = buildReviewResultUrl(payload)
  assert.ok(url.startsWith('/subpackages/study/practice-result/index?'))
  assert.ok(url.includes('&total=3'))
  assert.ok(url.includes(`&_ck=${payload._cacheKey}`))
  assert.ok(url.includes('&source=review_today'))
  assert.ok(url.includes('&review_session_only=0'))
  assert.ok(url.includes(encodeURIComponent('今日复习')))
  assert.equal(buildReviewResultUrl(null), '')
})

test('marks results as session-only when review work was completed earlier today', () => {
  const payload = buildReviewResultPayload({
    groupResults,
    groupQuestions,
    reviewSessionOnly: true,
    now: 1700000000000,
    random: 0.5,
  })
  assert.equal(payload.review_session_only, true)
  assert.ok(buildReviewResultUrl(payload).includes('&review_session_only=1'))
})

test('carries remaining tasks to the shared group result without claiming the day is complete', () => {
  const payload = buildReviewResultPayload({
    groupResults, groupQuestions, remainingCount: 12, now: 1, random: 0.5,
  })
  assert.equal(payload.review_remaining_count, 12)
  assert.ok(buildReviewResultUrl(payload).includes('&review_remaining_count=12'))
  assert.equal(buildReviewResultPayload({ groupResults, remainingCount: -2 }).review_remaining_count, 0)
})

test('uses enriched cumulative results when older group question payloads are unavailable', () => {
  const payload = buildReviewResultPayload({
    groupResults: [
      {
        question_id: 21,
        question_version_id: 31,
        schedule_id: 41,
        occurrence_seq: 3,
        content: { text: '来自第一组的结果快照' },
        wasSubmitted: true,
        isCorrect: true,
        userAnswer: 'A',
        correctAnswer: 'A',
      },
      {
        question_id: 22,
        question_version_id: 32,
        schedule_id: 42,
        occurrence_seq: 4,
        content: { text: '来自最后一组的结果快照' },
        wasSubmitted: true,
        isCorrect: false,
        userAnswer: 'B',
        correctAnswer: 'D',
      },
    ],
    groupQuestions: [{
      question_id: 22,
      question_version_id: 32,
      schedule_id: 42,
      occurrence_seq: 4,
      content: { text: '最后一组题目元数据' },
    }],
    now: 2,
    random: 0.25,
  })
  assert.deepEqual(payload.questions.map(item => item.id), [21, 22])
  assert.equal(payload.questions[0].stem, '来自第一组的结果快照')
  assert.equal(payload.questions[1].stem, '最后一组题目元数据')
})

test('does not let an empty KP list hide a populated legacy KP field', () => {
  const payload = buildReviewResultPayload({
    groupResults: [{ question_id: 31, question_version_id: 41, schedule_id: 51, wasSubmitted: true, isCorrect: true }],
    groupQuestions: [{
      question_id: 31,
      question_version_id: 41,
      schedule_id: 51,
      content: { text: '题目' },
      knowledge_points: [],
      knowledgePoints: ['栈的基本概念'],
    }],
    now: 3,
    random: 0.3,
  })
  assert.deepEqual(payload.questions[0].knowledge_points, ['栈的基本概念'])
})

test('ignores dirty and placeholder KP values when a legacy field is populated', () => {
  const payload = buildReviewResultPayload({
    groupResults: [{ question_id: 32, question_version_id: 42, schedule_id: 52, wasSubmitted: true, isCorrect: true }],
    groupQuestions: [{
      question_id: 32,
      question_version_id: 42,
      schedule_id: 52,
      content: { text: '题目' },
      knowledge_points: ['', '未标注知识点'],
      knowledgePoints: ' 栈的基本概念 ',
    }],
    now: 3,
    random: 0.3,
  })
  assert.deepEqual(payload.questions[0].knowledge_points, ['栈的基本概念'])
})

test('keeps backend knowledge points through review-question normalization', () => {
  const question = normalizeReviewQuestion({
    question_id: 33,
    question_version_id: 43,
    schedule_id: 53,
    content: { text: '题目' },
    knowledge_points: ['操作系统'],
    algorithm_version: 'retention_v2',
    review_stage: 'maintenance',
    priority_reason: '逾期优先',
  })
  const payload = buildReviewResultPayload({
    groupResults: [{ question_id: 33, question_version_id: 43, schedule_id: 53, wasSubmitted: true, isCorrect: true }],
    groupQuestions: [question],
    now: 4,
    random: 0.4,
  })
  assert.deepEqual(payload.questions[0].knowledge_points, ['操作系统'])
  assert.equal(question.algorithm_version, 'retention_v2')
  assert.equal(question.review_stage, 'maintenance')
  assert.equal(question.priority_reason, '逾期优先')
})

test('keeps populated legacy KP fields through review-question normalization', () => {
  const question = normalizeReviewQuestion({
    question_id: 34,
    question_version_id: 44,
    schedule_id: 54,
    content: { text: '题目' },
    knowledge_points: [],
    knowledge_point_name: '网络协议',
  })
  const payload = buildReviewResultPayload({
    groupResults: [{ question_id: 34, question_version_id: 44, schedule_id: 54, wasSubmitted: true, isCorrect: true }],
    groupQuestions: [question],
    now: 5,
    random: 0.5,
  })
  assert.deepEqual(payload.questions[0].knowledge_points, ['网络协议'])
})
