const assert = require('node:assert/strict')
const { test } = require('node:test')
const api = require('../utils/api')
const cache = require('../utils/api-read-cache')
const { KEYS } = require('../utils/storage')

test('study reads share in-flight work only within the same session, day and write revision', async t => {
  const original = global.wx
  const account = { id: 1 }
  global.wx = {
    getStorageSync: key => ({ [KEYS.TOKEN]: 'fixture', [KEYS.USER]: account })[key],
    request: ({ success }) => success({ statusCode: 200, data: {}, header: {} }),
  }
  t.after(() => { global.wx = original; cache.invalidate() })
  let now = Date.parse('2026-12-22T15:59:25Z')
  t.mock.method(Date, 'now', () => now)
  const requests = []
  const client = { get: () => new Promise((resolve, reject) => requests.push({ resolve, reject })) }
  const read = (days = 7) => cache.get(client, '/stats/dashboard-insights', { days })
  const first = read()
  assert.equal(read(), first)
  await api.post('/practice/submit', {})
  const fresh = read()
  requests[1].resolve('fresh')
  requests[0].resolve('older')
  assert.equal(await fresh, 'fresh')
  assert.equal(await read(), 'fresh')
  const otherWindow = read(30)
  requests[2].reject(new Error('offline'))
  await assert.rejects(otherWindow, /offline/)
  const retry = read(30)
  requests[3].resolve('retried')
  assert.equal(await retry, 'retried')
  now += 31000
  const expired = read()
  requests[4].resolve('expired')
  await expired
  now += 5000
  const tomorrow = read()
  account.id = 2
  const switched = read()
  requests[6].resolve('switched')
  requests[5].resolve('tomorrow')
  assert.equal(await tomorrow, 'tomorrow')
  assert.equal(await switched, 'switched')
  assert.equal(await read(), 'switched')
})
