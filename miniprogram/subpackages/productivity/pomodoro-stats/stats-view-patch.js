const { formatMin } = require('./duration-formatter')

// The API returns fresh objects even when a refresh has no new records.
// Only compare the small, JSON-serializable view lists (at most 20 history rows).
function changedFields(current, patch) {
  const changed = {}
  for (const key of Object.keys(patch)) {
    const next = patch[key]
    const previous = current[key]
    if (next === previous) continue
    if (Array.isArray(next) && Array.isArray(previous) && next.length === previous.length &&
        JSON.stringify(next) === JSON.stringify(previous)) continue
    changed[key] = next
  }
  return changed
}

// Use the same seconds as the pie, rounding only after all slices are added.
function buildDistributionPatch(options, rawSubjects) {
  const subjects = options.buildSubjectItems(rawSubjects)
  const totalSeconds = subjects.reduce((sum, item) => sum + (Number(item.duration_sec) || 0), 0)
  return {
    subjects,
    distributionHasData: options.hasDistributionData(subjects),
    distributionDurationText: formatMin(totalSeconds),
  }
}

module.exports = { changedFields, buildDistributionPatch }
