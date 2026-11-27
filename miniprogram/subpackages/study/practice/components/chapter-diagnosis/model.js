const { studyStrategy } = require('../../../../../utils/storage')

// IDs come from the active practice catalog, including subjects without attempts.
function buildDiagnosisSubjectOptions(raw) {
  const nodes = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) ? raw.items : [])
  const byCode = new Map()
  function visit(node) {
    if (!node || node.is_active === false) return
    const code = String(node.subject_code || node.code || '')
    const id = Number(node.subject_id == null ? node.id : node.subject_id)
    if (Number.isInteger(id) && id > 0 && !byCode.has(code)) byCode.set(code, { node, id })
    if (Array.isArray(node.children)) node.children.forEach(visit)
  }
  nodes.forEach(visit)
  return studyStrategy.SUBJECTS.filter(meta => byCode.has(meta.code)).map(meta => {
    const { node, id } = byCode.get(meta.code)
    return {
      subjectId: id,
      code: meta.code,
      label: meta.shortName,
      name: String(node.subject_name || node.display_name || node.name || meta.name),
      icon: `/assets/icons/diagnosis-subject/${meta.code.replace(/_/g, '-')}.svg`,
      selectedIcon: `/assets/icons/diagnosis-subject/${meta.code.replace(/_/g, '-')}-selected.svg`,
    }
  })
}

function clampPct(value) {
  return Math.max(0, Math.min(100, Math.round(Number(value) || 0)))
}

function nullablePct(value) {
  if (value == null || !Number.isFinite(Number(value))) return null
  return clampPct(value)
}

function ratioPct(value) {
  if (value == null || !Number.isFinite(Number(value))) return 0
  const number = Number(value)
  return clampPct(Math.abs(number) <= 1 ? number * 100 : number)
}

function buildKnowledgeDiagnosisSnapshot(raw) {
  if (!raw || typeof raw !== 'object') return null
  const recommendations = Array.isArray(raw.recommendations) ? raw.recommendations : []
  const primaryRaw = raw.primary_recommendation || recommendations[0] || null
  const report = raw.report || {}
  const primary = primaryRaw ? {
    knowledgePointId: Number(primaryRaw.knowledge_point_id) || 0,
    knowledgePointName: String(primaryRaw.knowledge_point_name || ''),
    title: String(primaryRaw.title || primaryRaw.knowledge_point_name || '章节专项'),
    reason: String(primaryRaw.reason || ''),
    actionLabel: String(primaryRaw.action_label || '开始章节专项'),
    masteryText: nullablePct(primaryRaw.mastery_score) == null ? '待建立' : `${nullablePct(primaryRaw.mastery_score)}%`,
    coverageText: `${ratioPct(primaryRaw.coverage_ratio)}%`,
    weakCount: Math.max(0, Number(primaryRaw.weak_knowledge_points) || 0),
    trainableCount: Math.max(0, Number(primaryRaw.trainable_knowledge_points) || 0),
    routeParams: primaryRaw.route_params && typeof primaryRaw.route_params === 'object' ? primaryRaw.route_params : {},
  } : null
  const accuracy = report.accuracy == null ? null : ratioPct(report.accuracy)
  return {
    subjectId: Number(raw.subject_id) || 0,
    subjectName: String(raw.subject_name || ''),
    periodDays: Number(raw.period_days || report.period_days) || 30,
    primary,
    report: {
      sessionCount: Math.max(0, Number(report.session_count) || 0),
      questionCount: Math.max(0, Number(report.question_count) || 0),
      accuracyText: accuracy == null ? '--' : `${accuracy}%`,
      practicedChapterCount: Math.max(0, Number(report.practiced_chapter_count) || 0),
      servedKnowledgePointCount: Math.max(0, Number(report.served_knowledge_point_count) || 0),
      coverageText: `${ratioPct(report.current_coverage_ratio)}%`,
      weakCount: Math.max(0, Number(report.current_weak_knowledge_points) || 0),
    },
  }
}

module.exports = { buildDiagnosisSubjectOptions, buildKnowledgeDiagnosisSnapshot }
