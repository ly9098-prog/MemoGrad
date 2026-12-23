/**
 * Dashboard 408 projection regression.
 *
 * dashboard-insights refreshes the subject rows after dashboard-v2 has already
 * rendered them. The view-model must stay idempotent across that second build,
 * otherwise subject codes disappear and both 408 score surfaces collapse to 0.
 */
/* eslint-disable no-console */
const assert = require('assert')
const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const model = require(path.join(root, 'pages/dashboard/dashboard.model'))

function source(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8')
}

const rawSubjects = {
  items: [
    { subject_id: 1, subject_code: 'data_structure', subject_name: '数据结构', label: '数据结构', total_questions: 530, correct_count: 374, wrong_count: 156, accuracy: 0.7057, total_duration_sec: 5000 },
    { subject_id: 2, subject_code: 'computer_organization', subject_name: '计算机组成原理', label: '计算机组成原理', total_questions: 333, correct_count: 227, wrong_count: 106, accuracy: 0.6817, total_duration_sec: 4000 },
    { subject_id: 3, subject_code: 'operating_system', subject_name: '操作系统', label: '操作系统', total_questions: 491, correct_count: 352, wrong_count: 139, accuracy: 0.7169, total_duration_sec: 5000 },
    { subject_id: 4, subject_code: 'computer_network', subject_name: '计算机网络', label: '计算机网络', total_questions: 138, correct_count: 104, wrong_count: 34, accuracy: 0.7536, total_duration_sec: 2000 },
  ],
}
rawSubjects.strongest = rawSubjects.items[3]
rawSubjects.weakest = rawSubjects.items[1]
const hero = model.buildHero({
  total_questions: 1492,
  total_correct: 1057,
  total_wrong: 435,
  accuracy: 0.7084,
  today_questions: 45,
  today_correct: 31,
  today_accuracy: 0.69,
  today_duration_sec: 2352,
  consecutive_days: 4,
  due_review_count: 0,
})

const first = model.buildSubjects(rawSubjects)
const firstConversion = model.buildSubjectConversion(first)
assert.strictEqual(firstConversion.estTotal, 107)
assert.strictEqual(firstConversion.coveredCount, 4)
assert.deepStrictEqual(firstConversion.items.map(item => item.accuracyPct), [71, 68, 72, 75])

// This is the exact shape produced by _applyInsights when it enriches the
// already-rendered dashboard rows and calls buildSubjects a second time.
const second = model.buildSubjects({
  items: first.items,
  strongest: first.strongest,
  weakest: first.weakest,
  totalQuestions: first.totalQuestions,
})
const secondConversion = model.buildSubjectConversion(second)
assert.strictEqual(secondConversion.estTotal, 107)
assert.strictEqual(secondConversion.coveredCount, 4)
assert.deepStrictEqual(secondConversion.items.map(item => item.code), [
  'data_structure',
  'computer_organization',
  'operating_system',
  'computer_network',
])
assert.ok(second.items.every(item => item.subjectCode && item.subjectName))
assert.strictEqual(second.weakest, '计算机组成原理')

assert.strictEqual(secondConversion.scorePct, 71.3)
assert.strictEqual(secondConversion.scoreCaption, '/ 150')
for (const item of secondConversion.items) {
  assert.ok(fs.existsSync(path.join(root, item.icon)), 'missing subject icon ' + item.icon)
}
const perfect = model.buildSubjects({ items: rawSubjects.items.map(item => ({ ...item, accuracy: 1 })) })
assert.strictEqual(model.buildSubjectConversion(perfect).scorePct, 100)
assert.strictEqual(model.buildDailyGoal(hero, 30).donePct, 100)
assert.strictEqual(model.buildDailyGoal({ ...hero, todayQuestions: 0 }, 30).donePct, 0)

const partial = model.buildSubjects({ items: [
  rawSubjects.items[0],
  { ...rawSubjects.items[1], total_questions: 0, accuracy: 0 },
] })
assert.strictEqual(model.buildSubjectConversion(partial).scoreCaption, '已练 1/4 科')
assert.strictEqual(model.buildSubjectConversion(partial).hasScore, false)
assert.strictEqual(partial.itemsByWeak.length, 1)
assert.strictEqual(partial.focusItem.subjectCode, 'data_structure')
assert.strictEqual(model.buildWeakTop3(null, partial).items.length, 1)

// No data must stay an honest empty state, not a fabricated score.
const emptyConversion = model.buildSubjectConversion(model.buildSubjects({ items: [] }))
assert.strictEqual(emptyConversion.estTotal, 0)
assert.strictEqual(emptyConversion.coveredCount, 0)
assert.strictEqual(emptyConversion.hasScore, false)
assert.strictEqual(emptyConversion.scorePct, 0)
assert.strictEqual(emptyConversion.scoreCaption, '已练 0/4 科')

const insights = model.buildInsights({
  weak_topic_ranking: {
    data_available: true,
    items: [{
      knowledge_point_id: 7,
      name: 'IEEE 754标准的浮点数',
      subject_id: 2,
      subject_code: 'computer_organization',
      subject_name: '计算机组成原理',
      mastery_score: 0,
      wrong_count: 7,
      recent_wrong_count: 1,
    }, {
      knowledge_point_id: 8,
      name: 'TCP/IP协议分层',
      subject_id: 4,
      subject_code: 'computer_network',
      subject_name: '计算机网络',
      mastery_score: 20,
      wrong_count: 3,
      recent_wrong_count: 2,
    }],
  },
})
const weak = model.buildWeakTop3(insights, second)
assert.strictEqual(weak.items[0].name, 'IEEE 754 标准的浮点数')
assert.strictEqual(weak.items[0].rawName, 'IEEE 754标准的浮点数')
assert.strictEqual(weak.items[0].subjectLabel, '计组')
assert.strictEqual(weak.items[0].detailText, '累计错 7 · 近期错 1')
assert.strictEqual(weak.items[1].name, 'TCP/IP 协议分层')
assert.strictEqual(weak.items[1].subjectLabel, '计网')

const matrix = model.buildCauseMatrix({
  total_errors: 3,
  by_subject: [{
    subject_id: 2,
    subject_code: 'computer_organization',
    subject_name: '计算机组成原理',
    type_counts: { knowledge_gap: 3 },
  }],
})
assert.strictEqual(matrix.rows[0].name, '计组')
const causeStats = model.buildCauseMatrix({
  total_errors: 10,
  by_type: [
    { type: 'knowledge_gap', count: 6 },
    { type: 'memory_error', count: 2 },
    { type: 'careless', count: 2 },
  ],
  changes: [
    { type: 'knowledge_gap', delta: -8 },
    { type: 'memory_error', delta: -1 },
    { type: 'careless', delta: 2 },
  ],
})
assert.strictEqual(causeStats.chips[0].deltaIcon, '/assets/icons/dashboard/trending-down-emerald.svg')
assert.strictEqual(causeStats.chips[2].deltaIcon, '/assets/icons/dashboard/trending-up-orange.svg')
assert.strictEqual(causeStats.chips[0].deltaText, undefined)
assert.strictEqual(causeStats.chips[0].deltaIconActive, undefined)

const wxml = source('pages/dashboard/dashboard.wxml')
const modelSource = source('pages/dashboard/dashboard.model.js')
const wxss = source('pages/dashboard/dashboard.wxss')
for (const icon of [
  'chevron-right-slate.svg',
  'chevron-right-dark.svg',
  'chevron-right-orange.svg',
  'chevron-right-emerald.svg',
]) {
  assert.ok(wxml.includes(`/assets/icons/dashboard/${icon}`), `dashboard should use ${icon}`)
  assert.ok(fs.existsSync(path.join(root, `assets/icons/dashboard/${icon}`)), `missing ${icon}`)
}
for (const icon of [
  'trending-down-emerald.svg',
  'trending-up-orange.svg',
]) {
  assert.ok(modelSource.includes(`/assets/icons/dashboard/${icon}`), `cause chips should use ${icon}`)
  assert.ok(fs.existsSync(path.join(root, `assets/icons/dashboard/${icon}`)), `missing ${icon}`)
}
assert.ok(!/line-icon icon-chevron/.test(wxml), 'dashboard arrows must use the Lucide SVG assets')
assert.ok(wxml.includes('class="score-scale"'))
assert.ok(wxml.includes('class="score-marker"'))
assert.ok(wxml.includes('{{a1.conversion.scoreCaption}}'))
assert.ok(wxml.includes('class="a1-chip-trend"'), 'cause chips must render trend icons instead of text arrows')
assert.ok(!wxml.includes('deltaText'))
assert.ok(/\.deep-analysis-chevron\s*\{[^}]*transform:\s*rotate\(90deg\)/.test(wxss))
assert.ok(wxss.includes('.a1-cause-chip.is-active .a1-chip-trend'))
assert.ok(wxml.includes('data-topic="{{item.rawName}}"'), 'weak-topic rows must keep the raw name')
assert.ok(wxml.includes('已覆盖 {{a1.conversion.coveredCount}}/{{a1.conversion.totalCount}} 科'))

console.log('dashboard 408 subject projection regression checks passed')
