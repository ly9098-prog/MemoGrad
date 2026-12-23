function createSubjectSelectionController(options) {
  return {
    select: (subjectId, subjectName, expandedSubjectId, hasChildren) => select(options, subjectId, subjectName, expandedSubjectId, hasChildren),
    chooseRecent: event => chooseRecent(options, event),
    chooseParent: event => chooseParent(options, event),
    toggleExpansion: event => toggleExpansion(options, event),
    chooseChild: event => chooseChild(options, event),
    chooseMode: event => chooseMode(options, event),
    setCount: event => setCount(options, event),
  }
}

function dataset(event) {
  return (event && event.currentTarget && event.currentTarget.dataset) || {}
}

function select(options, subjectId, subjectName, expandedSubjectId, hasChildren) {
  const id = Number(subjectId)
  if (!id || !subjectName) return
  if (Number(options.getSelectedSubjectId()) !== id) options.clearLaunchOverrides()
  const resolvedHasChildren = hasChildren != null
    ? Boolean(hasChildren)
    : options.subjectHasChildren(id)
  const patch = {
    selectedSubjectId: id,
    selectedSubjectName: subjectName,
    selectedSubjectHasChildren: resolvedHasChildren,
  }
  if (resolvedHasChildren && options.getSelectedMode() === 'sequential') patch.selectedMode = 'random'
  if (expandedSubjectId != null) {
    patch.expandedSubjectId = Number(expandedSubjectId)
  } else if (resolvedHasChildren) {
    patch.expandedSubjectId = id
  }
  options.queueRememberSubject(id, subjectName)
  options.setData(patch, patch.selectedMode ? options.updateComputedFields : undefined)
}

function chooseRecent(options, event) {
  const ds = dataset(event)
  const subjectId = Number(ds.subjectId)
  const subjectName = ds.subjectName
  const hasChildren = ds.hasChildren === true || ds.hasChildren === 'true'
  if (!subjectId || !subjectName) return
  const parentId = options.findParentSubjectId(subjectId)
  select(options, subjectId, subjectName, parentId || subjectId, hasChildren)
}

function chooseParent(options, event) {
  const ds = dataset(event)
  if (options.isSheetVisible && options.isSheetVisible()) return options.stageSheetSubject(ds.subjectId)
  const subjectId = Number(ds.subjectId)
  const subjectName = ds.subjectName
  const hasChildren = ds.hasChildren === true || ds.hasChildren === 'true'
  if (!subjectId || !subjectName) return
  const selectedName = hasChildren ? `${subjectName}（全部）` : subjectName
  select(options, subjectId, selectedName, undefined, hasChildren)
}

function toggleExpansion(options, event) {
  if (options.isSheetVisible && options.isSheetVisible()) {
    return dataset(event).index != null || (event && event.detail && event.detail.current != null)
      ? options.changeSheetDiscipline(event)
      : options.browseSheetSubject(dataset(event).subjectId)
  }
  const subjectId = Number(dataset(event).subjectId)
  if (!subjectId) return
  const next = options.getExpandedSubjectId() === subjectId ? null : subjectId
  options.setData({ expandedSubjectId: next })
}

function chooseChild(options, event) {
  const ds = dataset(event)
  if (options.isSheetVisible && options.isSheetVisible()) {
    return options.chooseSheetCard(ds.subjectId)
  }
  const subjectId = Number(ds.subjectId)
  const subjectName = ds.subjectName
  const hasChildren = ds.hasChildren === true || ds.hasChildren === 'true'
  if (!subjectId || !subjectName) return
  select(options, subjectId, subjectName, options.findParentSubjectId(subjectId), hasChildren)
}

function chooseMode(options, event) {
  const mode = dataset(event).mode
  if (options.isGuest && options.isGuest() && mode !== 'random') return
  if (mode === 'sequential' && options.subjectHasChildren(options.getSelectedSubjectId())) return
  if (String(options.getSelectedMode() || '') !== String(mode || '')) {
    options.clearLaunchOverrides()
  }
  options.setData({ selectedMode: mode }, options.updateComputedFields)
}

function setCount(options, event) {
  if (options.getSelectedMode() === 'sequential') return
  const count = Number(event && event.detail && event.detail.count != null ? event.detail.count : dataset(event).count)
  if (![5, 10, 20, 30].includes(count)) return
  if (Number(options.getCount()) !== count) {
    options.clearLaunchOverrides()
  }
  options.setData({ count }, options.updateComputedFields)
}

module.exports = { createSubjectSelectionController }
