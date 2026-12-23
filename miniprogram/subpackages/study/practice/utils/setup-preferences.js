const storage = require('../../../../utils/storage')

const KEY = 'practice_setup_preferences_v1:'
const MODES = ['random', 'sequential', 'smart']
const COUNTS = [5, 10, 20, 30]

function owner(page) {
  return page.data.guestMode ? 'guest' : `user:${storage.ownerFingerprint()}`
}

function initialize(page) {
  page._setupPreferenceOwner = owner(page)
  const saved = storage.get(KEY + encodeURIComponent(page._setupPreferenceOwner))
  page._savedSetupPreferences = saved && saved.owner === page._setupPreferenceOwner ? saved : null
  const preferences = page._savedSetupPreferences
  if (!preferences) return
  page.setData({
    selectedMode: !page.data.guestMode && MODES.includes(preferences.mode) ? preferences.mode : 'random',
    count: COUNTS.includes(preferences.count) ? preferences.count : 5,
  })
}

function restoreSubject(page, subjectTree) {
  if (page._setupPreferenceOwner !== owner(page)) return
  const saved = page._savedSetupPreferences
  const selected = saved && page._flattenSelectableSubjects(subjectTree).find(
    item => Number(item.subject_id) === saved.subjectId,
  )
  const patch = selected ? {
    selectedSubjectId: selected.subject_id,
    selectedSubjectName: selected.display_name,
    selectedSubjectHasChildren: Boolean(selected.has_children),
    expandedSubjectId: selected.parent_subject_id || selected.subject_id,
  } : {}
  if ((selected ? selected.has_children : page.data.selectedSubjectHasChildren) && page.data.selectedMode === 'sequential') {
    patch.selectedMode = 'random'
  }
  page.setData(patch, () => page._updateComputedFields())
}

function save(page) {
  if (page._setupPreferenceOwner !== owner(page)) return
  const subjectId = Number(page.data.selectedSubjectId)
  if (!Number.isSafeInteger(subjectId) || subjectId <= 0) return
  const preferences = {
    owner: page._setupPreferenceOwner,
    subjectId,
    mode: !page.data.guestMode && MODES.includes(page.data.selectedMode) ? page.data.selectedMode : 'random',
    count: COUNTS.includes(page.data.count) ? page.data.count : 5,
  }
  page._savedSetupPreferences = preferences
  storage.set(KEY + encodeURIComponent(page._setupPreferenceOwner), preferences)
}

function reconcileSubjects(page) {
  if (!page.data.subjectsLoaded) return
  const tree = page.data.subjectTree || []
  const available = page._flattenSelectableSubjects(tree)
  const selected = available.find(item => Number(item.subject_id) === Number(page.data.selectedSubjectId))
  if (!selected) {
    page.initDefaultSubject(tree)
    return
  }
  const recent = (page.data.recentSubjects || []).map(item =>
    available.find(subject => Number(subject.subject_id) === Number(item.subject_id)),
  ).filter(Boolean)
  page.setData({
    selectedSubjectName: selected.display_name,
    selectedSubjectHasChildren: Boolean(selected.has_children),
    expandedSubjectId: selected.parent_subject_id || selected.subject_id,
    selectedMode: selected.has_children && page.data.selectedMode === 'sequential' ? 'random' : page.data.selectedMode,
    recentSubjects: page._decorateRecentSubjects(recent),
  }, () => page._updateComputedFields())
}

module.exports = { initialize, restoreSubject, save, reconcileSubjects }
