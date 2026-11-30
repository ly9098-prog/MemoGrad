/**
 * Pure format helpers for practice result page,
 * extracted from practice-result/index.js.
 */

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/**
 * Normalize a percentage value: 0-1 floats are scaled to 0-100,
 * other numbers are clamped to 0-100.
 */
function normalizePercent(value) {
  var n = Number(value)
  if (!Number.isFinite(n)) return 0
  if (n >= 0 && n <= 1) return Math.round(n * 100)
  return Math.round(clamp(n, 0, 100))
}

module.exports = { normalizePercent }
