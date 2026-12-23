/**
 * v6 targeted regression checks for dashboard/study-plan/pomodoro refinements.
 * Static checks only: no WeChat runtime or backend required.
 */
/* eslint-disable no-console */
const assert = require('assert')
const fs = require('fs')
const path = require('path')

function source(rel) {
  return fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8')
}

function assertBalancedBlocks(css, label) {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')
  let depth = 0
  for (const ch of stripped) {
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      assert.ok(depth >= 0, `${label}: unmatched closing brace`)
    }
  }
  assert.strictEqual(depth, 0, `${label}: unclosed block`)
}

// 1) Dashboard: goal, score and trends precede the subject and error breakdowns.
const dashboardWxml = source('pages/dashboard/dashboard.wxml')
const dashboardWxss = source('pages/dashboard/dashboard.wxss')
const premiumNavWxss = source('components/premium-nav/premium-nav.wxss')
const dashboardJs = source('pages/dashboard/dashboard.js')
const dashboardCharts = source('pages/dashboard/dashboard.charts.js')
assertBalancedBlocks(dashboardWxss, 'dashboard.wxss')
assertBalancedBlocks(premiumNavWxss, 'premium-nav.wxss')
assert.ok(dashboardWxml.includes('class="a1-hero"'))
assert.ok(dashboardWxml.includes('score-scale'))
assert.ok(dashboardWxml.includes('goal-track'))
assert.ok(dashboardWxml.includes('学习趋势'))
assert.ok(dashboardWxml.indexOf('学习趋势') < dashboardWxml.indexOf('408 科目折算分'))
assert.ok(dashboardWxml.includes('错因分布'))
assert.ok(dashboardWxml.includes("'薄弱考点' : '待加强科目'"))
assert.ok(dashboardWxml.includes('408 科目折算分'))
assert.ok(dashboardWxml.includes('选择题失分预算'))
assert.ok(dashboardWxss.includes('.a1-hero'))
assert.ok(dashboardWxss.includes('.a1-matrix'))
assert.ok(dashboardWxml.includes('a1-budget-wrap'))
assert.ok(dashboardWxss.includes('.a1-budget-wrap.is-open'))
assert.ok(dashboardWxml.includes('总题量'))
assert.ok(dashboardJs.includes('_assembleA1'))
assert.ok(!dashboardJs.includes('heroCardMode'))
assert.ok(!dashboardJs.includes('errorDiagnosisLoading'))
assert.ok(!dashboardJs.includes('buildAdaptive'))
assert.ok(!dashboardCharts.includes('drawScoreRing'))
assert.ok(!dashboardWxml.includes('hero-card-deck'))
assert.ok(!dashboardJs.includes('_heroCardSwapTimer'))

// 2) Study plan: daily question target is restored and shares the home storage key.
const planWxml = source('subpackages/plan/index.wxml')
const planJs = source('subpackages/plan/index.js')
const homeGrowthController = source('pages/home/utils/growth-page-controller.js')
assert.ok(planWxml.includes('每日目标题数'))
assert.ok(planWxml.includes('{{questionGoalOptions[questionGoalIndex]}} 题'))
assert.ok(planWxml.includes('bindchange="onQuestionGoalChange"'))
assert.ok(planWxml.includes('theme="mint"'))
assert.ok(planWxml.includes('variant="mint"'))
assert.ok(planWxml.includes('class="plan-intro"'))
assert.ok(planWxml.includes('/assets/icons/study-plan/calendar-days.svg'))
assert.ok(planWxml.includes('/assets/icons/study-plan/clock-3.svg'))
assert.ok(planWxml.includes('/assets/icons/mobile-controls/chevron-right.svg'))
assert.ok(!planWxml.includes('PLAN YOUR STUDY'))
assert.ok(!planWxml.includes('PLAN SETTINGS'))
assert.ok(!planWxml.includes('408 STRATEGY'))
assert.ok(!planWxml.includes('DYNAMIC MIX'))
assert.ok(!planWxml.includes('setting-icon-'))
assert.ok(!planWxml.includes('plan-hero-step-total'))
assert.ok(!planWxml.includes('plan-overview-bg-art'))
assert.ok(!planWxml.includes('smart-study-curve'))
assert.ok(planJs.includes("const QUESTION_GOAL_OPTIONS = [10, 20, 30, 50]"))
assert.ok(planJs.includes("const QUESTION_GOAL_KEY = 'home_today_goal_total'"))
assert.ok(homeGrowthController.includes("const TODAY_GOAL_KEY = 'home_today_goal_total'"))
assert.ok(planJs.includes('storage.set(QUESTION_GOAL_KEY, value)'))
assert.ok(planJs.includes('this._syncQuestionGoalFromStorage()'))

// 3-6) Pomodoro: divider-heading direction, centered task types, denser/larger subject circles,
// and an explicit dark palette for the subject launcher module.
const pomodoroWxml = source('pages/pomodoro/pomodoro.wxml')
const pomodoroWxss = source('pages/pomodoro/pomodoro.wxss')
const headingCount = (pomodoroWxml.match(/class="control-section-title"/g) || []).length
assert.strictEqual(headingCount, 3)
assert.ok(pomodoroWxml.includes('<text class="control-section-text">选择科目</text>'))
assert.ok(pomodoroWxml.includes('<text class="control-section-text">任务类型</text>'))
assert.ok(pomodoroWxml.includes('<text class="control-section-text">时长</text>'))
assert.ok(!pomodoroWxml.includes('——任务类型——'))
assert.ok(!pomodoroWxml.includes('——时长——'))
assert.ok(!pomodoroWxml.includes('<scroll-view class="task-type-scroll"'), 'task types should not depend on horizontal scroll centering')
assert.ok(/\.task-type-row\s*\{[\s\S]*justify-content:\s*center;/.test(pomodoroWxss))
assert.ok(/\.subj-icon-wrap\s*\{[\s\S]*width:\s*104rpx;[\s\S]*height:\s*104rpx;/.test(pomodoroWxss))
assert.ok(/\.subj-grid\s*\{[\s\S]*row-gap:\s*6rpx;/.test(pomodoroWxss))
assert.ok(pomodoroWxss.includes('.theme-dark .subj-icon-wrap'))
assert.ok(pomodoroWxss.includes('.theme-dark .subj-card.active .subj-icon-wrap'))
assert.ok(pomodoroWxss.includes('.theme-dark .subj-card.active .subj-name'))

console.log('v6 targeted UI regression checks passed')
