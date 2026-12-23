const { currentSessionGeneration } = require('./storage')
const { getChinaDate } = require('./china-time')

// Only the explicitly opted-in home and report reads share this short-lived map.
const TTL_MS = 30000
let scope = ''
let entries = new Map()

function invalidate() {
  entries = new Map()
}

function current() {
  const session = currentSessionGeneration()
  const next = session && !session.startsWith(':') ? session + '/' + getChinaDate() : ''
  if (scope !== next) {
    scope = next
    invalidate()
  }
  return scope ? entries : null
}

function get(client, url, params, reads = current()) {
  if (!reads) return client.get(url, params)
  const { refresh, ...query } = params || {}
  const key = url + JSON.stringify(query)
  const cached = reads.get(key)
  if (!refresh && cached && Date.now() < cached.expires) return cached.promise

  // A late completion can only update its original entry, even after logout,
  // a study submission, a manual refresh or a change of business day.
  const entry = { expires: Infinity }
  entry.promise = client.get(url, params).then(value => {
    entry.expires = value == null ? 0 : Date.now() + TTL_MS
    return value
  }, error => {
    if (reads.get(key) === entry) reads.delete(key)
    throw error
  })
  reads.set(key, entry)
  return entry.promise
}

module.exports = { get, current, invalidate }
