const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const source = fs.readFileSync(path.join(__dirname, '../utils/auth.js'), 'utf8')

function fixture({ confirm = true, shouldCommit, expectedUserId } = {}) {
  const calls = [], modals = [], writes = []
  let proofs = 0
  const target = { exports: {} }
  const mocks = {
    './api': { post: async (url, body) => {
      calls.push(body)
      if (!body.allow_detached_registration) throw { statusCode: 409, code: 'WECHAT_IDENTITY_DETACHED' }
      return { access_token: 'fixture', refresh_token: 'fixture-refresh', expires_at: 2000000000, user: { id: 8 } }
    }, normalizeExpiresAt: value => value },
    './storage': { KEYS: { TOKEN: 'token', USER: 'user' }, get: () => null, setStrict: (...args) => writes.push(args) },
    '../config': {}, './privacy': {},
  }
  vm.runInNewContext(source, { require: name => mocks[name], module: target,
    wx: { login: async () => ({ code: `proof-${++proofs}` }), showModal: async options => { modals.push(options); return { confirm } } } })
  return { login: () => target.exports.wechatLogin({ shouldCommit, expectedUserId }), calls, modals, writes }
}

test('old WeChat never silently becomes a new empty account; cancellation writes no credentials', async () => {
  const f = fixture({ confirm: false })
  await assert.rejects(f.login, /已取消创建新账号/)
  assert.equal(f.calls.length, 1)
  assert.equal(f.modals.length, 1)
  assert.match(f.modals[0].content, /原学习记录/)
  assert.equal(f.writes.length, 0)
})

test('explicit fresh-account confirmation uses another wx proof and saves only the new owner', async () => {
  const f = fixture()
  assert.equal((await f.login()).id, 8)
  assert.equal(f.calls.length, 2)
  assert.equal(f.calls[1].allow_detached_registration, true)
  assert.notEqual(f.calls[0].code, f.calls[1].code)
  assert.ok(f.writes.some(([key, value]) => key === 'user' && value.id === 8))
})

test('post-binding session renewal must not offer a new-account registration', async () => {
  const f = fixture({ expectedUserId: 7 })
  await assert.rejects(f.login, { code: 'WECHAT_IDENTITY_DETACHED' })
  assert.equal(f.modals.length, 0)
  assert.equal(f.calls.length, 1)
  assert.equal(f.writes.length, 0)
})

test('leaving login during the confirmation cancels the request and session write', async () => {
  let checks = 0
  const f = fixture({ shouldCommit: () => ++checks < 3 })
  assert.equal(await f.login(), null)
  assert.equal(f.calls.length, 1)
  assert.equal(f.writes.length, 0)
})
