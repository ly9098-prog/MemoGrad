// Client observations only: no answer history, platform calls or per-question requests.
const { monotonicNow } = require('./monotonic-clock')

function sample(state, wallNow, monoNow) {
  const wall = wallNow(), mono = monoNow()
  if (!Number.isFinite(wall) || !Number.isFinite(mono)) throw new Error('invalid clock')
  if (state.wall != null && (wall < state.wall || (state.mono != null &&
    Math.abs((wall - state.wall) - (mono - state.mono)) > 5000))) {
    state.clockStatus = 'clock_anomaly'
  }
  state.wall = wall
  state.mono = mono
  return new Date(wall).toISOString()
}

function create(wallNow = Date.now, monoNow = monotonicNow) {
  try {
    const state = { version: 1, sequence: 0, entries: {}, clockStatus: 'client_reported' }
    sample(state, wallNow, monoNow)
    return state
  } catch (_) { return null }
}

function record(state, before, after, wallNow = Date.now, monoNow = monotonicNow) {
  if (!state || state.disabled) return
  try {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const previous = before[key] || '', next = after[key] || ''
      if (previous === next) continue
      const timestamp = sample(state, wallNow, monoNow)
      state.sequence += 1
      if (!Number.isSafeInteger(state.sequence)) throw new Error('sequence overflow')
      if (!state.entries[key] && String(next).trim()) {
        state.entries[key] = { first_answered_at: timestamp, first_answer_seq: state.sequence }
      }
      if (state.entries[key]) {
        state.entries[key].last_answered_at = timestamp
        state.entries[key].last_answer_seq = state.sequence
      }
    }
  } catch (_) { state.disabled = true }
}

function exportTimings(state, wallNow = Date.now, monoNow = monotonicNow) {
  if (!state || state.disabled) return {}
  try {
    sample(state, wallNow, monoNow)
    const result = {}
    for (const [key, entry] of Object.entries(state.entries)) {
      result[key] = { version: 1, ...entry, clock_status: state.clockStatus }
    }
    return result
  } catch (_) { state.disabled = true; return {} }
}

function restore(saved, answerMap = {}) {
  // Missing state identifies an old draft: disable for its entire remaining batch.
  try {
    if (!saved || saved.disabled || saved.version !== 1 ||
      !Number.isSafeInteger(saved.sequence) || saved.sequence < 0 ||
      !['client_reported', 'clock_anomaly'].includes(saved.clockStatus) ||
      !Number.isFinite(saved.wall) || !saved.entries || typeof saved.entries !== 'object' ||
      Array.isArray(saved.entries)) return null
    if (Object.entries(answerMap || {}).some(([key, value]) =>
      String(value || '').trim() && !saved.entries[key])) return null
    const state = JSON.parse(JSON.stringify(saved))
    for (const entry of Object.values(state.entries)) {
      if (!entry || Object.keys(entry).sort().join(',') !==
        'first_answer_seq,first_answered_at,last_answer_seq,last_answered_at' ||
        typeof entry.first_answered_at !== 'string' || typeof entry.last_answered_at !== 'string' ||
        new Date(entry.first_answered_at).toISOString() !== entry.first_answered_at ||
        new Date(entry.last_answered_at).toISOString() !== entry.last_answered_at) return null
      if (!Number.isSafeInteger(entry.first_answer_seq) || entry.first_answer_seq < 1 ||
        !Number.isSafeInteger(entry.last_answer_seq) ||
        entry.last_answer_seq < entry.first_answer_seq || entry.last_answer_seq > state.sequence ||
        !Number.isFinite(Date.parse(entry.first_answered_at)) ||
        !Number.isFinite(Date.parse(entry.last_answered_at)) ||
        (state.clockStatus === 'client_reported' &&
          Date.parse(entry.last_answered_at) < Date.parse(entry.first_answered_at))) return null
    }
    state.mono = null // A new process has a different monotonic origin.
    return state
  } catch (_) { return null }
}

module.exports = { create, record, exportTimings, restore }
