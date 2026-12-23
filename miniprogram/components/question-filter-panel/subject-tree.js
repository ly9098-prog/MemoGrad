function normalizeTree(raw, seen = new Set()) {
  const nodes = Array.isArray(raw) ? raw : (raw && raw.items) || []
  return nodes.reduce((result, node) => {
    if (!node || node.is_active === false) return result
    const value = Number(node.subject_id || node.id || node.value)
    const label = node.subject_name || node.display_name || node.name || node.label
    if (!Number.isSafeInteger(value) || value <= 0 || !label || seen.has(value)) return result
    seen.add(value)
    result.push({ value, label: String(label), children: normalizeTree(node.children, seen) })
    return result
  }, [])
}

function pruneTree(tree, counts) {
  const ownCounts = new Map()
  for (const item of counts || []) {
    const id = Number(item.subject_id)
    const count = Math.max(0, Math.floor(Number(item.count) || 0))
    if (count) ownCounts.set(id, (ownCounts.get(id) || 0) + count)
  }
  function prune(nodes) {
    return nodes.reduce((result, node) => {
      const children = prune(node.children)
      const count = (ownCounts.get(node.value) || 0) + children.reduce((sum, child) => sum + child.count, 0)
      if (count) result.push({ ...node, count, children })
      return result
    }, [])
  }
  return prune(tree)
}

function selectedAncestors(tree, selected) {
  const expanded = {}
  function visit(node) {
    const contains = node.children.map(visit).some(Boolean) || node.value === Number(selected)
    if (contains && node.children.length) expanded[node.value] = true
    return contains
  }
  tree.forEach(visit)
  return expanded
}

function initialExpanded(tree, selected) {
  const expanded = selectedAncestors(tree, selected)
  if (tree.length === 1 && tree[0].children.length) expanded[tree[0].value] = true
  return expanded
}

function treeRows(tree, expanded, selected) {
  const rows = []
  const ancestors = selectedAncestors(tree, selected)
  function visit(nodes, depth, visible) {
    for (const node of nodes) {
      const isExpanded = !!expanded[node.value]
      rows.push({ value: node.value, label: node.label, count: node.count, depth,
        branch: node.children.length > 0, expanded: isExpanded, visible,
        containsSelected: !!ancestors[node.value] && node.value !== Number(selected) })
      visit(node.children, depth + 1, visible && isExpanded)
    }
  }
  visit(tree, 0, true)
  return rows
}

module.exports = { normalizeTree, pruneTree, selectedAncestors, initialExpanded, treeRows }
