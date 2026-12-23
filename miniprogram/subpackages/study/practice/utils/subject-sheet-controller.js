const { buildSubjectSheetView, buildSubjectSheetPage, findSubjectPath } = require('./subject-sheet-view')

function createSubjectSheetController(options) {
  return {
    open: () => open(options),
    hide: (afterClose, completed) => hide(options, afterClose, completed),
    change: event => change(options, event),
    browse: subjectId => browse(options, subjectId),
    chooseCard: subjectId => chooseCard(options, subjectId),
    stage: subjectId => stage(options, subjectId),
  }
}

function open(options) {
  const timer = options.getCloseTimer()
  if (timer) options.clearTimeout(timer)
  options.setCloseTimer(null)
  const view = options.getSubjectTree
    ? buildSubjectSheetView(options.getSubjectTree(), options.getSelectedSubjectId()) : {}
  options.setData({ ...view, subjectSheetVisible: true, subjectSheetClosing: false })
}

function currentPage(options) {
  if (!options.isVisible() || options.isClosing()) return null
  return (options.getSheetPages() || [])[options.getCurrentIndex()] || null
}

function change(options, event) {
  if (!currentPage(options)) return
  const detail = event && event.detail || {}
  const dataset = event && event.currentTarget && event.currentTarget.dataset || {}
  const fromTab = dataset.index != null
  const index = fromTab ? Number(dataset.index) : detail.current
  // Ignore the native change echo after a tab updates current.
  if ((!fromTab && detail.source !== 'touch') || !Number.isInteger(index) || index === options.getCurrentIndex() ||
      index < 0 || index >= options.getSheetPages().length) return
  options.setData({ subjectSheetCurrent: index, subjectSheetHeight: options.getSheetPages()[index].height })
}

function browse(options, subjectId) {
  const page = currentPage(options)
  if (!page) return
  const root = options.getSubjectTree().find(node => node.subject_id === page.root_id)
  if (!root) return
  const path = findSubjectPath([root], subjectId)
  if (!path.length) return
  const pages = options.getSheetPages().slice()
  pages[options.getCurrentIndex()] = buildSubjectSheetPage(root, subjectId)
  options.setData({ subjectSheetPages: pages })
}

function chooseCard(options, subjectId) {
  const page = currentPage(options)
  const card = page && page.options.find(item => item.subject_id === Number(subjectId))
  if (!card) return
  if (card.has_visible_children) browse(options, card.subject_id)
  else stage(options, card.subject_id)
}

function stage(options, subjectId) {
  const page = currentPage(options)
  if (!page || (page.node_id !== Number(subjectId) &&
      !page.options.some(item => item.subject_id === Number(subjectId) && !item.has_visible_children))) return
  const path = findSubjectPath(options.getSubjectTree(), subjectId)
  const node = path[path.length - 1]
  if (!node || path[0].subject_id !== page.root_id) return
  const hasChildren = node.has_children || (node.children || []).length > 0
  const selected = {
    subject_id: node.subject_id,
    display_name: hasChildren ? `${node.display_name}（全部）` : node.display_name,
  }
  options.setData({ subjectSheetDraft: selected })
  options.selectSubject(node.subject_id, selected.display_name, path[0].subject_id, hasChildren)
  hide(options)
}

function hide(options, afterClose, completed = false) {
  if (!options.isVisible()) {
    if (typeof afterClose === 'function') afterClose()
    return
  }
  if (completed) {
    const timer = options.getCloseTimer()
    if (timer) options.clearTimeout(timer)
    options.setCloseTimer(null)
    if (!options.isPageAlive()) return
    options.setData({ subjectSheetVisible: false, subjectSheetClosing: false }, () => {
      if (typeof afterClose === 'function') afterClose()
    })
    return
  }
  if (options.isClosing()) return
  const timer = options.getCloseTimer()
  if (timer) options.clearTimeout(timer)
  options.setData({ subjectSheetClosing: true }, () => {
    options.setCloseTimer(options.setTimeout(() => {
      options.setCloseTimer(null)
      if (!options.isPageAlive()) return
      options.setData(
        { subjectSheetVisible: false, subjectSheetClosing: false },
        () => {
          if (typeof afterClose === 'function') afterClose()
        },
      )
    }, 520))
  })
}

module.exports = {
  createSubjectSheetController,
}
