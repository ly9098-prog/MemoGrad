// A render key identifies immutable option content. Between renders only the
// selection booleans change, so never resend rich text or image segments.
function buildAnswerStatePatch(previous, next) {
  if (!previous || !next || !next.renderKey || previous.renderKey !== next.renderKey) {
    return { currentAnswerState: next }
  }
  const patch = {}
  appendSelections(patch, 'currentAnswerState.optionList', previous.optionList, next.optionList)
  next.blankOptionGroups.forEach((group, index) => {
    appendSelections(patch, `currentAnswerState.blankOptionGroups[${index}].options`,
      previous.blankOptionGroups[index].options, group.options)
  })
  return patch
}

function appendSelections(patch, path, previous, next) {
  next.forEach((option, index) => {
    if (Boolean(previous[index]._selected) !== Boolean(option._selected)) {
      patch[`${path}[${index}]._selected`] = Boolean(option._selected)
    }
  })
}

module.exports = { buildAnswerStatePatch }
