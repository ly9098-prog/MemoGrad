const storage = require('../../../utils/storage')

// Explicit learning marks are local; neither reading nor favoriting implies mastery.
function key(id) {
  const owner = storage.currentSessionGeneration() ? storage.ownerFingerprint() : 'guest'
  return `formula_mastery_v1:${encodeURIComponent(owner || 'guest')}:${encodeURIComponent(String(id))}`
}

function read(id) {
  return id != null && storage.get(key(id)) === true
}

function write(id, mastered) {
  if (id == null) return false
  try {
    storage.setStrict(key(id), mastered === true)
    return true
  } catch (_) {
    return false
  }
}

module.exports = { read, write }
