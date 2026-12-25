/**
 * Route parameter decoding utilities.
 *
 * Safe wrappers for decodeURIComponent that never throw on malformed input.
 * Use these in onLoad instead of raw decodeURIComponent to prevent white
 * screens from corrupted share links or deep links.
 */

/**
 * Safely decode a URI component. Returns fallback (or the raw value) on error.
 *
 * Handles:
 *   - Malformed % sequences: "bad%", "%E4%B8" (truncated), "%%"
 *   - Double-encoded sequences: "100%25"
 *   - Already-decoded UTF-8 fragments: "%E9%AB%98" → valid
 *   - Non-string types: null, undefined, objects, numbers
 */
function safeDecodeURIComponent(value, fallback) {
  if (typeof value !== 'string') return arguments.length >= 2 ? fallback : ''
  try {
    return decodeURIComponent(value)
  } catch (_) {
    // URIError: malformed URI sequence — return raw value as fallback
    return arguments.length >= 2 ? fallback : value
  }
}

module.exports = {
  safeDecodeURIComponent: safeDecodeURIComponent,
}
