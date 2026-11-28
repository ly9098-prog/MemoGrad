const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const root = path.join(__dirname, '../pages/home')
function fixture(options = {}) {
  let definition
  const saves = [], toasts = []
  const owner = { id: 7, nickname: '原昵称', avatar_url: 'https://example.test/avatar', is_admin: true }
  const auth = { getUser: () => owner, updateProfile: async payload => { saves.push(payload); if (options.failSave) throw Error('保存失败'); return { ...owner, nickname: payload.nickname } } }
  const controller = { exports: {} }
  const wx = { showToast: value => toasts.push(value.title), hideKeyboard() {} }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'utils/profile-sheet-controller.js'), 'utf8'), {
    module: controller, require: () => ({ get: async () => options.relation || { enabled: true, bound: false, active: false, admin: null } }), wx,
  })
  const mocks = { '../../utils/auth': auth, './utils/profile-sheet-controller': controller.exports,
    './utils/growth-page-controller': { TODAY_GOAL_TOTAL: 30 }, './utils/home-canvas': {}, './utils/guest-login-guide': {} }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'home.js'), 'utf8'), { Page: page => { definition = page },
    require: name => mocks[name], wx, setTimeout, clearTimeout, console })
  const page = { ...definition, data: structuredClone(definition.data), _alive: true, _authed: true,
    setData(patch, callback) { Object.assign(this.data, patch); if (callback) callback() },
    getDisplayName: user => user.nickname, getUserInitial: () => '原' }
  page.data.user = owner
  page._prepareProfileSheet(owner)
  return { page, saves, toasts }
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
