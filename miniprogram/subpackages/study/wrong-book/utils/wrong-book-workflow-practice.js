const ANSWERABLE_TYPES = new Set(['single_choice', 'multiple_choice', 'true_false', 'multi_blank_choice', 'multi_blank_multiple_choice'])

function findExamSubject(raw) {
  const nodes = Array.isArray(raw) ? raw : (raw && raw.items) || []
  for (const node of nodes) {
    if (node.is_active === false) continue
    if (String(node.code || node.subject_code) === 'exam408') return Number(node.subject_id || node.id)
    const nested = findExamSubject(node.children)
    if (nested) return nested
  }
  return null
}

function trainableItems(items) {
  const seen = new Set()
  return items.filter(item => {
    const id = Number(item.question_id)
    if (!Number.isInteger(id) || id <= 0 || !ANSWERABLE_TYPES.has(item.question_type) || seen.has(id)) return false
    seen.add(id)
    return true
  }).slice(0, 50)
}

async function prepareRound(page, detail, requestClient) {
  if (!detail.all) return { items: trainableItems(detail.item ? [detail.item] : []), total: 1 }
  const result = await requestClient.get('/wrong-questions', { ...page._filterParams(), page: 1, page_size: 50 })
  return { items: trainableItems(result.items || []), total: Math.max(0, Number(result.total) || 0) }
}

async function confirmRound(page, round) {
  if (round.total <= round.items.length) return true
  const dialog = page.selectComponent('#actionConfirm')
  if (!dialog || typeof dialog.show !== 'function') return false
  return dialog.show({
    scenario: 'info', layout: 'minimal', hideEyebrow: true, title: `本轮重练 ${round.items.length} 题`,
    message: `当前范围共有 ${round.total} 道错题。本轮从前 50 条记录中选取可作答题目；更多错题可在「全部错题」中查看，非选择类题目可进入详情复盘。`,
    confirmText: '开始重练', cancelText: '取消',
  })
}

async function start(page, event, { requestClient, getPlatform }) {
  if (page.data.workflowLaunching || page.data.batchMode || !page._alive || page._destroyed) return
  const detail = event.detail || {}
  const requestSeq = page._listRequestSeq
  const isCurrent = () => page._alive && !page._destroyed && !page.data.batchMode && requestSeq === page._listRequestSeq
  page.setData({ workflowLaunching: true })
  try {
    const round = await prepareRound(page, detail, requestClient)
    if (!isCurrent()) return
    if (!round.items.length) {
      getPlatform().showToast({ title: '暂无可重练的选择题，可进入详情复盘', icon: 'none' })
      return
    }
    let subjectId = detail.all ? Number(page.data.selectedSubjectId) : Number(round.items[0].subject_id)
    if (!subjectId) subjectId = findExamSubject(await requestClient.get('/practice/subjects'))
    if (!isCurrent()) return
    if (!subjectId) throw new Error('暂时无法确定练习科目，请稍后重试')
    if (detail.all && !await confirmRound(page, round)) return
    if (!isCurrent()) return
    const ids = round.items.map(item => item.question_id).join(',')
    const url = `/subpackages/study/practice/practice?subject_id=${subjectId}&question_ids=${encodeURIComponent(ids)}&count=${round.items.length}&include_children=1&allow_repeat=1&autostart=1&source=wrong_book`
    await new Promise((resolve, reject) => getPlatform().navigateTo({ url, success: resolve, fail: reject }))
  } catch (error) {
    if (isCurrent()) getPlatform().showToast({ title: error.message || '重练准备失败，请重试', icon: 'none' })
  } finally {
    if (!page._destroyed) page.setData({ workflowLaunching: false })
  }
}

module.exports = { start, findExamSubject, trainableItems }
