const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const root = path.join(__dirname, '../pages/home')
function fixture(options = {}) {
  let definition
  const saves = [], toasts = [], logins = [], reads = []
  let loggedIn = options.loggedIn !== false
  const owner = { id: 7, nickname: '原昵称', avatar_url: 'https://example.test/avatar', is_admin: true }
  const auth = { isLoggedIn: () => loggedIn, getUser: () => owner, updateProfile: async payload => { saves.push(payload); if (options.failSave) throw Error('保存失败'); return { ...owner, nickname: payload.nickname } } }
  const controller = { exports: {} }
  const wx = { showToast: value => toasts.push(value.title), hideKeyboard() {} }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'utils/profile-sheet-controller.js'), 'utf8'), {
    module: controller, require: name => ({
      '../../../utils/auth': auth,
      '../../../utils/login-gate': { openLogin: value => logins.push(value) },
      '../../../utils/api': { get: async () => {
        reads.push('current')
        if (options.read) return options.read(() => { loggedIn = false })
        return options.relation || { enabled: true, bound: false, active: false, admin: null }
      } },
    })[name], wx, clearTimeout,
  })
  const mocks = { '../../utils/auth': auth, './utils/profile-sheet-controller': controller.exports,
    './utils/growth-page-controller': { TODAY_GOAL_TOTAL: 30 }, './utils/home-canvas': {}, './utils/guest-login-guide': {} }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'home.js'), 'utf8'), { Page: page => { definition = page },
    require: name => mocks[name], wx, setTimeout, clearTimeout, console })
  const page = { ...definition, data: structuredClone(definition.data), _alive: true, _authed: true,
    setData(patch, callback) { Object.assign(this.data, patch); if (callback) callback() },
    getDisplayName: user => user.nickname, getUserInitial: () => '原',
    _validateHomeSession: async function () { this._authed = loggedIn },
    _applyHomeBasePatch: function () { this.setData({ guestMode: !this._authed, user: this._authed ? owner : {} }) },
    _dismissLoginGuide() {}, }
  page.data.user = owner
  page._prepareProfileSheet(owner)
  return { page, saves, toasts, logins, reads }
}

test('done submits the current native-input draft before closing the sheet', async () => {
  const f = fixture()
  f.page.onProfileNicknameInput({ detail: { value: '林深见鹿' } })
  assert.equal(f.page.data.profileNicknameCount, 4)
  assert.equal(f.page.data.profileNickname, '原昵称')
  await f.page.finishProfileEditing()
  assert.equal(f.saves.length, 1)
  assert.equal(f.saves[0].nickname, '林深见鹿')
  assert.equal(f.page.data.showProfileSheet, false)
})

test('save failure keeps the edited draft and sheet available for retry', async () => {
  const f = fixture({ failSave: true })
  f.page.onProfileNicknameInput({ detail: { value: '新的昵称' } })
  await f.page.finishProfileEditing()
  assert.equal(f.page.data.showProfileSheet, true)
  assert.equal(f.page.data.profileSaveState, 'error')
  assert.equal(f.page.data.profileNickname, '新的昵称')
})

test('empty nickname is rejected and Unicode count follows user characters', async () => {
  const f = fixture()
  f.page.onProfileNicknameInput({ detail: { value: '🌿学习' } })
  assert.equal(f.page.data.profileNicknameCount, 3)
  f.page.onProfileNicknameInput({ detail: { value: '' } })
  await f.page.finishProfileEditing()
  assert.equal(f.saves.length, 0)
  assert.equal(f.page.data.showProfileSheet, true)
  assert.equal(f.toasts.at(-1), '请填写昵称')
})

test('Web authorization comes from the real relation, not is_admin', async () => {
  const f = fixture()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.page.data.user.is_admin, true)
  assert.equal(f.page.data.profileBinding.bound, false)
})

test('late authorization response cannot update a closed sheet', async () => {
  const f = fixture()
  f.page.closeProfileSheet()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.page.data.profileBinding, null)
})

const flush = () => new Promise(resolve => setImmediate(resolve))

test('revoked session becomes an explicit login state and cannot retry or save', async () => {
  const f = fixture({ read: async expire => {
    expire()
    throw Object.assign(new Error('expired'), { code: 'AUTH_REQUIRED', statusCode: 401 })
  } })
  await flush()
  assert.equal(f.page.data.profileSessionExpired, true)
  assert.equal(f.page.data.profileBindingError, false)
  assert.equal(f.page.data.guestMode, true)
  assert.equal(f.page._authed, false)
  assert.equal(f.logins.length, 0)
  await f.page.loadProfileBinding()
  await f.page.finishProfileEditing()
  assert.equal(f.reads.length, 1)
  assert.equal(f.saves.length, 0)
  f.page.reloginProfileSheet()
  assert.equal(f.page.data.showProfileSheet, false)
  assert.equal(f.logins.length, 1)
  assert.equal(f.logins[0].redirect, '/pages/home/home')
  assert.equal(f.logins[0].replace, true)
})

test('no stored session never calls protected current and login remains cancellable', async () => {
  const f = fixture({ loggedIn: false })
  await flush()
  assert.equal(f.reads.length, 0)
  assert.equal(f.page.data.profileSessionExpired, true)
  f.page.closeProfileSheet()
  f.page.reloginProfileSheet()
  assert.equal(f.logins.length, 0)
})

test('a network failure keeps the profile draft and retry can recover', async () => {
  let reads = 0
  const f = fixture({ read: async () => {
    if (++reads === 1) throw Object.assign(new Error('offline'), { statusCode: 0 })
    return { enabled: true, bound: false }
  } })
  await flush()
  assert.equal(f.page.data.profileBindingError, true)
  assert.equal(f.page.data.profileSessionExpired, false)
  assert.equal(f.page.data.profileNickname, '原昵称')
  await f.page.loadProfileBinding()
  assert.equal(f.page.data.profileBindingError, false)
  assert.equal(f.page.data.profileBinding.bound, false)
})

test('late terminal auth error after closing cannot reopen the sheet or erase UI', async () => {
  let rejectRead
  const f = fixture({ read: () => new Promise((_, reject) => { rejectRead = reject }) })
  f.page.closeProfileSheet()
  rejectRead(Object.assign(new Error('expired'), { code: 'AUTH_REQUIRED', statusCode: 401 }))
  await flush()
  assert.equal(f.page.data.profileSessionExpired, false)
  assert.equal(f.page.data.showProfileSheet, false)
  assert.equal(f.logins.length, 0)
})
