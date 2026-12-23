/**
 * Dashboard data model — formatting, view-model construction, insights.
 * Extracted from dashboard.js to keep page logic lean.
 */

const { getSubjectName, getSubjectShortName, normalizeSubjectCode } = require('./utils/subject-meta')

/** Subject palette (stable per index hash) */
const SUBJECT_COLORS = ['#4F7FFF', '#22C55E', '#F59E0B', '#EF4444', '#8B5CF6', '#06B6D4']

function subjectLabel(code) {
  return getSubjectName(code)
}

function subjectShortLabel(code) {
  return normalizeSubjectCode(code) ? getSubjectShortName(code) : ''
}

/**
 * Display-only typography for Latin/Chinese mixed knowledge-point names.
 * Keeps database values untouched while making names such as
 * "IEEE 754标准的浮点数" read as "IEEE 754 标准的浮点数".
 */
function formatKnowledgePointName(value) {
  return String(value || '')
    .trim()
    .replace(/([A-Za-z0-9])([\u4e00-\u9fff])/g, '$1 $2')
    .replace(/([\u4e00-\u9fff])([A-Za-z0-9])/g, '$1 $2')
    .replace(/\s+/g, ' ')
}

function fmtDuration(sec) {
  const s = Math.max(0, sec || 0)
  if (s < 60) return s + '秒'
  const m = Math.floor(s / 60)
  if (m < 60) return s % 60 ? m + '分' + s % 60 + '秒' : m + '分钟'
  const h = Math.floor(m / 60)
  return h + '时' + (m % 60 > 0 ? m % 60 + '分' : '')
}

function accuracyPct(v) {
  return Math.round((v || 0) * 100)
}

function accuracyClass(v) {
  const pct = accuracyPct(v)
  return pct >= 70 ? 'green' : pct >= 40 ? 'orange' : 'red'
}

/**
 * Build hero view-model from dashboard-v2 overview.
 */
function buildHero(ov) {
  if (!ov) return null
  return {
    todayQuestions: ov.today_questions || 0,
    todayCorrect: ov.today_correct || 0,
    todayAccuracy: accuracyPct(ov.today_accuracy),
    todayDurationText: fmtDuration(ov.today_duration_sec || 0),
    todayDurationSec: Math.max(0, Number(ov.today_duration_sec) || 0),
    totalAccuracy: ov.accuracy || 0,
    totalAccuracyPct: accuracyPct(ov.accuracy),
    consecutiveDays: ov.consecutive_days || 0,
    dueReviewCount: ov.due_review_count || 0,
    totalQuestions: ov.total_questions || 0,
    totalCorrect: ov.total_correct || 0,
    totalWrong: ov.total_wrong || 0,
  }
}

/**
 * Build trends view-model.
 */
const normalizeTrendPoint = p => ({
  date: p.date,
  shortDate: (p.date || '').slice(5),
  questions: p.questions || 0,
  correct: p.correct || 0,
  accuracy: p.accuracy || 0,
  accuracyPct: accuracyPct(p.accuracy),
  accuracyClass: accuracyClass(p.accuracy),
})

const computeAvgAccuracy = (points) => {
  const q = points.reduce((sum, p) => sum + p.questions, 0)
  const c = points.reduce((sum, p) => sum + p.correct, 0)
  return q > 0 ? c / q : 0
}

const buildTrendComparison = (avgPct, previousAvgPct, hasPrevious) => {
  const accuracyDelta = avgPct - previousAvgPct
  let accuracyCompareText = '等待上周期数据'
  let accuracyCompareClass = 'neutral'
  if (hasPrevious) {
    if (accuracyDelta > 0) {
      accuracyCompareText = `较上周期 +${accuracyDelta} 个百分点`
      accuracyCompareClass = 'up'
    } else if (accuracyDelta < 0) {
      accuracyCompareText = `较上周期 ${accuracyDelta} 个百分点`
      accuracyCompareClass = 'down'
    } else {
      accuracyCompareText = '与上周期持平'
    }
  }
  return { accuracyCompareText, accuracyCompareClass }
}

const buildQuestionsComparison = (totalQuestions, previousTotalQuestions, hasPrevious) => {
  let questionsCompareText = '等待上周期数据'
  let questionsCompareClass = 'neutral'
  if (hasPrevious) {
    if (previousTotalQuestions > 0) {
      const changePct = Math.round((totalQuestions - previousTotalQuestions) / previousTotalQuestions * 100)
      if (changePct > 0) {
        questionsCompareText = `较上周期 +${changePct}%`
        questionsCompareClass = 'up'
      } else if (changePct < 0) {
        questionsCompareText = `较上周期 ${changePct}%`
        questionsCompareClass = 'down'
      } else {
        questionsCompareText = '与上周期持平'
      }
    } else if (totalQuestions > 0) {
      questionsCompareText = '本周期开始产生学习记录'
      questionsCompareClass = 'up'
    } else {
      questionsCompareText = '两周期均暂无做题记录'
    }
  }
  return { questionsCompareText, questionsCompareClass }
}

const buildTrendStatusTitle = (totalQuestions, avgPct, activeDays) => {
  let statusTitle = '正在积累学习数据'
  if (totalQuestions > 0) {
    if (avgPct >= 85 && activeDays >= 4) statusTitle = '状态很稳，继续保持'
    else if (avgPct >= 70) statusTitle = '节奏不错，稳步提升'
    else if (avgPct >= 50) statusTitle = '正在进入状态'
    else if (activeDays <= 2) statusTitle = '需要重新找回节奏'
    else statusTitle = '基础还需要巩固'
  }
  return statusTitle
}

// Dashboard v2 already returns adjacent daily series. Keep the 180 days in
// the logic layer and send only the selected window across the view bridge.
function selectTrendWindow(history, days) {
  if (!history || history.length < days) return null
  return buildTrends({
    days,
    points: history.slice(-days),
    previous_points: history.length >= 2 * days ? history.slice(-2 * days, -days) : [],
  })
}

function buildTrends(tr) {
  if (!tr || !tr.points || !tr.points.length) return null
  const points = tr.points.map(normalizeTrendPoint)
  const previousPoints = (tr.previous_points || []).map(normalizeTrendPoint)
  const totalQuestions = tr.total_questions != null
    ? tr.total_questions
    : points.reduce((sum, p) => sum + p.questions, 0)
  const activeDays = tr.active_days != null
    ? tr.active_days
    : points.filter(p => p.questions > 0).length
  const avgAccuracy = tr.avg_accuracy != null ? tr.avg_accuracy : computeAvgAccuracy(points)
  const avgPct = accuracyPct(avgAccuracy)
  const previousTotalQuestions = tr.previous_total_questions != null
    ? tr.previous_total_questions
    : previousPoints.reduce((sum, p) => sum + p.questions, 0)
  const previousActiveDays = tr.previous_active_days != null
    ? tr.previous_active_days
    : previousPoints.filter(p => p.questions > 0).length
  const previousAvgAccuracy = tr.previous_avg_accuracy != null ? tr.previous_avg_accuracy : computeAvgAccuracy(previousPoints)
  const previousAvgPct = accuracyPct(previousAvgAccuracy)
  const hasPrevious = previousPoints.length > 0
  const { accuracyCompareText, accuracyCompareClass } = buildTrendComparison(avgPct, previousAvgPct, hasPrevious)
  const { questionsCompareText, questionsCompareClass } = buildQuestionsComparison(totalQuestions, previousTotalQuestions, hasPrevious)
  const statusTitle = buildTrendStatusTitle(totalQuestions, avgPct, activeDays)
  const accuracyDelta = avgPct - previousAvgPct
  return {
    days: tr.days || 7,
    questionGroupDays: Math.ceil(points.length / 7),
    points,
    previousPoints,
    totalQuestions,
    activeDays,
    avgAccuracy,
    avgAccuracyPct: avgPct,
    previousTotalQuestions,
    previousActiveDays,
    previousAvgAccuracy,
    previousAvgAccuracyPct: previousAvgPct,
    hasPrevious,
    accuracyDelta,
    accuracyCompareText,
    accuracyCompareClass,
    questionsCompareText,
    questionsCompareClass,
    summary: tr.summary || '',
    statusTitle,
  }
}

/**
 * Build subjects view-model from SubjectAnalysisV2.
 * Enriched with weak topics, avg time, suggestion when insights data available.
 */
const buildSubjectItem = (s, i, enrichedMap) => {
  const acc = s.accuracy || 0
  // This builder is intentionally idempotent: `_applyInsights` rebuilds the
  // subject rows from an already-built view-model. Accept both the API's
  // snake_case fields and the view-model's camelCase fields so a refresh cannot
  // erase subject codes and zero out the 408 conversion.
  const subjectId = s.subject_id != null
    ? s.subject_id
    : (s.subjectId != null ? s.subjectId : (s.id != null ? s.id : null))
  const subjectCode = s.subject_code || s.subjectCode || s.subject || ''
  const subjectName = s.subject_name || s.subjectName || s.label || ''
  const label = s.label || subjectName || subjectLabel(subjectCode)
  const enriched = (enrichedMap && (subjectId != null ? enrichedMap[subjectId] : enrichedMap[subjectCode])) || {}
  const totalQuestions = s.total_questions != null ? s.total_questions : (s.totalQuestions || 0)
  const correctCount = s.correct_count != null ? s.correct_count : (s.correctCount || 0)
  const wrongCount = s.wrong_count != null ? s.wrong_count : (s.wrongCount || 0)
  const totalDurationSec = s.total_duration_sec != null ? s.total_duration_sec : (s.totalDurationSec || 0)
  const avgTime = totalDurationSec > 0 && totalQuestions > 0
    ? Math.round(totalDurationSec / totalQuestions)
    : (s.avgTimeSec || 0)
  const baseWeakTopics = enriched.weak_topics || s.weakTopics || []
  return {
    subject_id: subjectId,
    subjectId,
    subject: subjectCode,
    subjectCode,
    subjectName,
    shortName: subjectShortLabel(subjectCode) || label,
    label,
    totalQuestions,
    correctCount,
    wrongCount,
    accuracy: acc,
    accuracyPct: accuracyPct(acc),
    accuracyClass: accuracyClass(acc),
    accuracyColor: acc >= 0.7 ? '#22C55E' : acc >= 0.4 ? '#F59E0B' : '#EF4444',
    color: s.color || SUBJECT_COLORS[i % SUBJECT_COLORS.length],
    totalDurationSec,
    durationText: fmtDuration(totalDurationSec),
    avgTimeSec: avgTime,
    avgTimeText: avgTime > 0 ? '均时' + avgTime + 's' : '',
    weakTopics: baseWeakTopics.slice(0, 3).map(w => w.name || w),
    suggestion: enriched.suggestion || s.suggestion || '',
    repeatWrongCount: enriched.repeat_wrong_count || s.repeatWrongCount || 0,
    statusLabel: enriched.status_label || s.statusLabel || '',
  }
}

const resolveSubjectLabel = (entry) => {
  if (typeof entry === 'string') return entry
  if (!entry) return null
  const code = entry.subject_code || entry.subjectCode || entry.subject
  return entry.subject_name || entry.subjectName || entry.label || (code ? subjectLabel(code) : null)
}

function buildSubjects(sa, enrichedMap) {
  if (!sa || !sa.items || !sa.items.length) return null
  const items = sa.items.map((s, i) => buildSubjectItem(s, i, enrichedMap))
  const itemsByWeak = items.filter(item => item.totalQuestions > 0).sort((a, b) => {
    if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy
    return b.wrongCount - a.wrongCount
  })
  return {
    items,
    itemsByWeak,
    focusItem: itemsByWeak[0] || null,
    strongest: resolveSubjectLabel(sa.strongest),
    weakest: resolveSubjectLabel(sa.weakest),
    totalQuestions: sa.total_questions != null
      ? sa.total_questions
      : (sa.totalQuestions != null ? sa.totalQuestions : items.reduce((sum, item) => sum + item.totalQuestions, 0)),
  }
}

/**
 * Build review risk view-model.
 */
function buildReviewRisk(rr) {
  if (!rr) return null
  const total = (rr.high_forget_count || 0) + (rr.stuck_questions || 0) + (rr.pseudo_mastered_count || 0)
  return {
    hasRisk: total > 0,
    riskFree: total === 0,
    highForgetCount: rr.high_forget_count || 0,
    stuckQuestions: rr.stuck_questions || 0,
    pseudoMasteredCount: rr.pseudo_mastered_count || 0,
    topTopics: (rr.top_topics || []).slice(0, 5).map(item => ({
      ...item,
      key: (item.knowledge_point_id || 0) + ':' + item.topic,
    })),
  }
}

/**
 * The growth API may already prefix the title with the level.
 */
function buildGrowth(g) {
  if (!g) return null
  const level = Math.min(5, Math.max(1, Number(g.level) || 1))
  return {
    level,
    isMaxLevel: level === 5,
    levelTitle: String(g.level_title || '').replace(/^\s*lv\.?\s*\d+\s*/i, '').trim(),
    levelProgressPct: level === 5 ? 100 : Math.min(100, Math.max(0, Number(g.level_progress_pct) || 0)),
    streakTitle: g.streak_title || '',
    featuredBadges: (g.featured_badges || []).slice(0, 3),
  }
}

/**
 * Build yearly summary view-model.
 */
function buildYearly(ys) {
  if (!ys) return null
  return {
    activeDays: ys.active_days || 0,
    totalQuestions: ys.total_questions || 0,
    bestDayText: ys.best_day_text || '暂无记录',
  }
}

// ──────────────────────────────────────────────
// Report view models
// ──────────────────────────────────────────────

// 408 全卷科目分值（总分 150）。这是考纲固定权重，用于把各科正确率折算成
// 预估分；只对已有作答数据的科目计入，避免用 0 分污染整体估计。
const SUBJECT_FULL_SCORES = {
  data_structure: 45,
  computer_organization: 45,
  operating_system: 35,
  computer_network: 25,
}
// 错因聚合到三种可读类别，固定三列：不会 / 遗忘 / 粗心。
// 每个原始 error_type 只归属一个类别，避免同一错误被重复计数。
const CAUSE_BUCKETS = [
  { key: 'buhui', label: '不会', color: '#23836f', types: ['knowledge_gap', 'concept_confusion', 'reasoning_error'] },
  { key: 'yiwang', label: '遗忘', color: '#6897c3', types: ['memory_error'] },
  { key: 'cuxin', label: '粗心', color: '#ed9959', types: ['careless', 'calculation_error', 'misread', 'time_pressure'] },
]
const CAUSE_TYPE_TO_BUCKET = CAUSE_BUCKETS.reduce((map, bucket) => {
  bucket.types.forEach(type => { map[type] = bucket.key })
  return map
}, {})

/**
 * Daily practice goal derived from the user's home goal setting.
 * Returns null when there is no hero yet.
 */
function buildDailyGoal(hero, goalTotal) {
  if (!hero) return null
  const goal = Number(goalTotal) > 0 ? Number(goalTotal) : 30
  const done = Math.max(0, Number(hero.todayQuestions) || 0)
  const remaining = Math.max(0, goal - done)
  return {
    goal,
    done,
    remaining,
    donePct: goal > 0 ? Math.min(100, Math.round((done / goal) * 100)) : 0,
    achieved: remaining === 0,
    ctaLabel: done === 0 ? '开始练习' : remaining > 0 ? '继续练习' : '再练一组',
  }
}

function subjectIcon(code) {
  const key = normalizeSubjectCode(code)
  return SUBJECT_FULL_SCORES[key] ? '/assets/icons/home-mastery/' + key.replace(/_/g, '-') + '.svg' : ''
}

// A server estimate, including an explicit empty one, takes precedence over
// cumulative accuracy. Old API responses can still show their raw conversion.
function buildSubjectConversion(subjects, estimate) {
  const projected = !!estimate && Array.isArray(estimate.items)
  const subjectsByCode = new Map(((subjects && subjects.items) || []).map(row => [row.subjectCode, row]))
  const items = Object.keys(SUBJECT_FULL_SCORES).map(code => {
    const subject = subjectsByCode.get(code)
    const hasAccuracy = Boolean(subject && subject.totalQuestions > 0)
    const accuracy = hasAccuracy ? Math.max(0, Math.min(1, Number(subject.accuracy) || 0)) : 0
    const projection = projected && estimate.items.find(item => item.subject_code === code)
    const hasData = projected ? Boolean(projection && projection.questions > 0) : hasAccuracy
    const full = projection ? projection.full_points : SUBJECT_FULL_SCORES[code]
    return {
      code,
      name: getSubjectName(code),
      icon: subjectIcon(code),
      full,
      est: projection ? projection.points : Math.round(full * accuracy),
      hasAccuracy,
      accuracyPct: accuracyPct(accuracy),
      hasData,
    }
  })
  const covered = items.filter(item => item.hasData)
  const complete = covered.length === items.length
  const total = projected ? estimate.total : covered.reduce((sum, item) => sum + item.est, 0)
  const hasScore = complete && Number.isFinite(total)
  const attempted = items.filter(item => item.hasAccuracy)
  const weakest = attempted.length > 1
    ? attempted.sort((a, b) => a.accuracyPct - b.accuracyPct)[0]
    : null
  items.forEach(item => { item.isWeakest = item === weakest })
  return {
    items,
    projected,
    questions: projected ? estimate.questions : 0,
    estTotal: hasScore ? total : 0,
    hasScore,
    scorePct: hasScore ? Math.round(total * 1000 / 150) / 10 : 0,
    scoreCaption: hasScore ? '/ 150' : '已练 ' + covered.length + '/' + items.length + ' 科',
    coveredCount: covered.length,
    totalCount: items.length,
  }
}

const pctOf = (value, total) => (total > 0 ? Math.round((value / total) * 1000) / 10 : 0)

/**
 * 错因 × 科目分布矩阵。
 * 数据来自 /wrong-questions/diagnosis/stats：by_type（全局错因）、
 * by_subject[].type_counts（每科每错因）、unknown_count（未分类次数）。
 */
function buildCauseMatrix(stats) {
  if (!stats) {
    return {
      hasData: false, chips: [], rows: [], barSegments: [], unknownCount: 0, pendingCount: 0, totalErrors: 0,
      bucketTotals: { buhui: 0, yiwang: 0, cuxin: 0 },
    }
  }
  const byType = stats.by_type || []
  const changes = stats.changes || []

  const bucketTotals = { buhui: 0, yiwang: 0, cuxin: 0 }
  const bucketDelta = { buhui: 0, yiwang: 0, cuxin: 0 }
  byType.forEach((item) => {
    const bucket = CAUSE_TYPE_TO_BUCKET[item.type]
    if (bucket) bucketTotals[bucket] += Number(item.count || 0)
  })
  changes.forEach((item) => {
    const bucket = CAUSE_TYPE_TO_BUCKET[item.type]
    if (bucket) bucketDelta[bucket] += Number(item.delta || 0)
  })

  const chips = CAUSE_BUCKETS.map((bucket) => {
    const delta = bucketDelta[bucket.key] || 0
    const deltaDown = delta < 0
    return {
      key: bucket.key,
      label: bucket.label,
      color: bucket.color,
      count: bucketTotals[bucket.key],
      deltaAbs: Math.abs(delta),
      deltaIcon: delta === 0 ? '' : (deltaDown
        ? '/assets/icons/dashboard/trending-down-emerald.svg'
        : '/assets/icons/dashboard/trending-up-orange.svg'),
      deltaTone: delta < 0 ? 'good' : delta > 0 ? 'bad' : 'flat',
    }
  })

  const rows = (stats.by_subject || [])
    .map((subject) => {
      const typeCounts = subject.type_counts || {}
      const buckets = { buhui: 0, yiwang: 0, cuxin: 0 }
      Object.keys(typeCounts).forEach((type) => {
        const bucket = CAUSE_TYPE_TO_BUCKET[type]
        if (bucket) buckets[bucket] += Number(typeCounts[type] || 0)
      })
      const total = buckets.buhui + buckets.yiwang + buckets.cuxin
      let maxKey = 'buhui'
      let maxVal = -1
      ;['buhui', 'yiwang', 'cuxin'].forEach((key) => {
        if (buckets[key] > maxVal) { maxVal = buckets[key]; maxKey = key }
      })
      return {
        subjectId: subject.subject_id,
        name: subjectShortLabel(subject.subject_code)
          || subject.subject_name
          || subjectLabel(subject.subject_code)
          || '其他',
        buhui: buckets.buhui,
        yiwang: buckets.yiwang,
        cuxin: buckets.cuxin,
        total,
        maxKey,
      }
    })
    .filter(row => row.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 6)

  const totalErrors = Number(stats.total_errors || 0)
  const unknownCount = Number(stats.unknown_count || 0)
  const barSegments = []
  CAUSE_BUCKETS.forEach((bucket) => {
    const count = bucketTotals[bucket.key]
    if (count > 0) barSegments.push({ key: bucket.key, color: bucket.color, pct: pctOf(count, totalErrors) })
  })
  if (unknownCount > 0) barSegments.push({ key: 'unknown', color: '#dce6e1', pct: pctOf(unknownCount, totalErrors) })

  const classifiedTotal = bucketTotals.buhui + bucketTotals.yiwang + bucketTotals.cuxin
  return {
    hasData: totalErrors > 0 && (classifiedTotal > 0 || unknownCount > 0),
    chips,
    rows,
    barSegments,
    unknownCount,
    // Historical errors are occurrences. Only the server knows which
    // distinct questions still have an editable, unclassified diagnosis.
    pendingCount: Number(stats.pending_question_count || 0),
    totalErrors,
    classifiedTotal,
    bucketTotals,
  }
}

/**
 * 薄弱考点 Top 3：优先使用 insights 的知识点排行，缺失时回退到科目短板。
 */
function buildWeakTop3(insights, subjects) {
  const weak = insights && insights.weakTopics
  let items = []
  if (weak && Array.isArray(weak.items) && weak.items.length) {
    items = weak.items.slice(0, 3).map((topic, index) => ({
      rankText: `0${index + 1}`,
      name: formatKnowledgePointName(topic.name),
      rawName: topic.rawName || topic.name,
      knowledgePointId: topic.knowledgePointId,
      inBook: topic.inBook,
      unmasteredOnly: topic.unmasteredOnly,
      subjectLabel: subjectShortLabel(topic.subjectCode) || topic.subjectLabel || '知识点',
      metricPct: Math.min(100, Math.max(0, Math.round(topic.masteryScore || 0))),
      detailText: `累计错 ${topic.wrongCount || 0} · 近期错 ${topic.recentWrongCount || 0}`,
      subjectId: topic.subjectId != null ? topic.subjectId : '',
      hasTopic: true,
    }))
  } else if (subjects && Array.isArray(subjects.itemsByWeak) && subjects.itemsByWeak.length) {
    items = subjects.itemsByWeak.slice(0, 3).map((subject, index) => ({
      rankText: `0${index + 1}`,
      name: formatKnowledgePointName(subject.label),
      rawName: subject.label,
      subjectLabel: subject.shortName || subject.label || '最需加强的科目',
      metricPct: subject.accuracyPct,
      detailText: `累计 ${subject.totalQuestions || 0} 题 · 错 ${subject.wrongCount || 0} 道`,
      subjectId: subject.subjectId != null ? subject.subjectId : '',
      hasTopic: false,
    }))
  }
  return { items, hasData: items.length > 0 }
}

module.exports = {
  buildHero,
  buildTrends,
  selectTrendWindow,
  buildSubjects,
  buildReviewRisk,
  buildGrowth,
  buildYearly,
  buildInsights,
  buildDailyGoal,
  buildSubjectConversion,
  buildCauseMatrix,
  buildWeakTop3,
}

// ──────────────────────────────────────────────
// Dashboard insights (刷题诊断) builders
// ──────────────────────────────────────────────

/**
 * Top-level insight aggregator. Returns null when no actionable data.
 */
function buildInsights(data) {
  if (!data) return null
  const hasAny = Object.values(data).some(v => v && v.data_available !== false)
  if (!hasAny) return null
  return {
    weeklyConsistency: buildWeeklyConsistency(data.weekly_consistency),
    weakTopics: buildWeakTopics(data.weak_topic_ranking),
    repeatWrong: buildRepeatWrong(data.repeat_wrong_analysis),
    speedAccuracy: buildSpeedAccuracy(data.speed_accuracy),
  }
}

function buildWeeklyConsistency(wc) {
  if (!wc || !wc.data_available) return null
  const score = wc.score || 0
  return {
    score,
    displayScore: Math.round(score),
    label: wc.label || '数据不足',
    activeDays: wc.active_days || 0,
    days: wc.days || 7,
    totalQuestions: wc.total_questions || 0,
    dayBreakdown: wc.day_breakdown || [],
    scoreColor: score >= 80 ? '#22C55E' : score >= 60 ? '#4F7FFF' : '#F59E0B',
  }
}

function buildWeakTopics(wt) {
  if (!wt || !wt.data_available || !wt.items || !wt.items.length) return null
  const items = wt.items.map((t, i) => ({
    knowledgePointId: t.knowledge_point_id || null,
    inBook: t.in_book !== false,
    unmasteredOnly: !!t.unmastered_only,
    name: formatKnowledgePointName(t.name),
    rawName: t.name,
    subjectCode: t.subject_code || t.subjectCode || t.subject || '',
    subject: t.subject || '',
    subjectId: t.subject_id != null ? t.subject_id : (t.subject || null),
    subjectLabel: t.subject_label || t.subject_name || t.subject || '',
    masteryScore: Math.round(t.mastery_score || 0),
    attemptCount: t.attempt_count || 0,
    wrongCount: t.wrong_count || 0,
    recentWrongCount: t.recent_wrong_count || 0,
    dueReviewCount: t.due_review_count || 0,
    lastPracticedAt: t.last_practiced_at,
    rank: i + 1,
    rankColor: i === 0 ? '#EF4444' : i === 1 ? '#F59E0B' : i === 2 ? '#4F7FFF' : '#8EA0BA',
    masteryClass: t.mastery_score < 30 ? 'danger' : t.mastery_score < 50 ? 'warning' : 'primary',
  }))
  return { items, totalCount: items.length }
}

function buildRepeatWrong(rw) {
  if (!rw || !rw.data_available) return null
  return {
    dataAvailable: true,
    repeatWrongCount: rw.repeat_wrong_count || 0,
    totalWrongCount: rw.total_wrong_count || 0,
    repeatRate: rw.repeat_rate || 0,
    repeatRatePct: Math.round((rw.repeat_rate || 0) * 100),
    isHigh: !!rw.is_high,
    statusLabel: rw.status_label || '较低',
    topRepeatTopics: (rw.top_repeat_topics || []).slice(0, 5),
  }
}

function buildSpeedAccuracy(sa) {
  if (!sa || !sa.data_available) return null
  let conclusion = ''
  switch (sa.overall_status) {
    case 'knowledge_gap':
      conclusion = '知识点不熟，建议回归教材巩固理解'
      break
    case 'hasty':
      conclusion = '审题不稳，建议放慢速度仔细审题'
      break
    case 'unfamiliar':
      conclusion = '解法不熟，建议多做同类题目巩固'
      break
    default:
      conclusion = '速度正常，继续保持'
  }
  return {
    dataAvailable: true,
    overallStatus: sa.overall_status || 'normal',
    overallLabel: sa.overall_label || '速度正常',
    conclusion,
    avgTimeCorrectSec: sa.avg_time_correct_sec || 0,
    avgTimeWrongSec: sa.avg_time_wrong_sec || 0,
    fastWrongCount: sa.fast_wrong_count || 0,
    slowWrongCount: sa.slow_wrong_count || 0,
    bySubject: (sa.by_subject || []).map(s => ({
      subject: s.subject_code || s.subject || '',
      subjectLabel: s.subject_name || s.subject_code || s.subject_label || s.subject || '',
      avgTimeCorrectSec: s.avg_time_correct_sec || 0,
      avgTimeWrongSec: s.avg_time_wrong_sec || 0,
      questions: s.questions || 0,
      statusLabel: s.status_label || '',
    })),
  }
}
