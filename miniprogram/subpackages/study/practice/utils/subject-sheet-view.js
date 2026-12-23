function findSubjectPath(subjectTree, subjectId) {
  for (const node of subjectTree || []) {
    if (node.is_active === false) continue
    if (Number(node.subject_id) === Number(subjectId)) return [node]
    const path = findSubjectPath(node.children, subjectId)
    if (path.length) return [node].concat(path)
  }
  return []
}

function preferredSubjectRoot(subjectTree) {
  return (subjectTree || []).find(node => String(node.subject_code || '').toLowerCase() === 'exam408') ||
    (subjectTree || [])[0]
}

function subjectSheetOption(node) {
  const hasVisibleChildren = (node.children || []).length > 0
  return {
    subject_id: Number(node.subject_id),
    display_name: node.display_name,
    has_children: node.has_children || hasVisibleChildren,
    has_visible_children: hasVisibleChildren,
    question_count: node.question_count,
  }
}

function buildSubjectSheetPage(root, subjectId) {
  const path = findSubjectPath([root], subjectId)
  const node = path[path.length - 1] || root
  const is408 = String(root.subject_code || '').toLowerCase() === 'exam408'
  const options = (node.children || []).filter(child => child.is_active !== false)
    .map(subjectSheetOption)
  return {
    root_id: root.subject_id,
    root_name: is408 && !/408/.test(root.display_name) ? `408 ${root.display_name}` : root.display_name,
    node_id: node.subject_id,
    node_name: node.display_name,
    is_root: node === root,
    back_id: path.length > 1 ? path[path.length - 2].subject_id : null,
    has_children: node.has_children || (node.children || []).length > 0,
    question_count: node.question_count,
    options,
    height: subjectSheetHeight([root]),
  }
}

function buildSubjectSheetView(subjectTree, selectedSubjectId) {
  const path = findSubjectPath(subjectTree, selectedSubjectId)
  const selected = path[path.length - 1]
  const root = path[0] || preferredSubjectRoot(subjectTree)
  const pages = (subjectTree || []).map(item => {
    const current = item === root && selected
      ? ((selected.children || []).length ? selected : path[path.length - 2])
      : item
    return buildSubjectSheetPage(item, current ? current.subject_id : item.subject_id)
  })
  return {
    subjectSheetPages: pages,
    subjectSheetHeight: subjectSheetHeight(root ? [root] : []),
    subjectSheetCurrent: Math.max(0, pages.findIndex(page => root && page.root_id === root.subject_id)),
    subjectSheetDraft: selected ? {
      subject_id: selected.subject_id,
      display_name: (selected.has_children || (selected.children || []).length) ? `${selected.display_name}（全部）` : selected.display_name,
    } : null,
  }
}

function subjectSheetHeight(subjectTree) {
  let height = 56
  const visit = (node, nested) => {
    const children = node.children || []
    const rows = Math.min(2, Math.ceil(children.length / 2))
    const gridHeight = rows ? rows * 88 + (rows - 1) * 8 + 12 : 0
    height = Math.max(height, 56 + gridHeight + (nested ? 44 : 0))
    children.forEach(child => visit(child, true))
  }
  ;(subjectTree || []).forEach(node => visit(node, false))
  return height
}

module.exports = {
  findSubjectPath,
  preferredSubjectRoot,
  buildSubjectSheetPage,
  buildSubjectSheetView,
}
