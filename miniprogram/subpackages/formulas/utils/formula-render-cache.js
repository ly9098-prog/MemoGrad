// Pure rendered content only: never cache API responses or account learning state.
// Weight is serialized UTF-16 code units, not an estimate of JavaScript heap size.
function createRenderCache(maxEntries, maxWeight) {
  const entries = new Map()
  let weight = 0
  function remove(key) {
    const entry = entries.get(key)
    if (!entry) return
    weight -= entry.weight
    entries.delete(key)
  }
  return {
    get(key) {
      const entry = entries.get(key)
      if (!entry) return undefined
      entries.delete(key)
      entries.set(key, entry)
      return entry.value
    },
    set(key, value) {
      // Oversized/unsupported content still renders, but must not evict the cache.
      let cost
      try { cost = key.length + JSON.stringify(value).length } catch (_) { return value }
      remove(key)
      if (cost > maxWeight || maxEntries < 1) return value
      while (entries.size >= maxEntries || weight + cost > maxWeight) {
        remove(entries.keys().next().value)
      }
      entries.set(key, { value, weight: cost })
      weight += cost
      return value
    },
    clear() { entries.clear(); weight = 0 },
    get size() { return entries.size },
    get weight() { return weight },
  }
}

module.exports = { createRenderCache }
