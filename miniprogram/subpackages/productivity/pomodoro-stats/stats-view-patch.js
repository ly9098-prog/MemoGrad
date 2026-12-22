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

module.exports = { changedFields }
