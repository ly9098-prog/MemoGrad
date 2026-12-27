const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const root = path.join(__dirname, '../pages/home')
function fixture(options = {}) {
  let definition
  const saves = [], toasts = [], logins = [], reads = [], unlinks = [], renewals = [], modals = [], navigations = []
  let loggedIn = options.loggedIn !== false
  const owner = { id: 7, nickname: '原昵称', avatar_url: 'https://example.test/avatar', is_admin: true }
  const auth = { syncCurrentUser: async () => owner,
    wechatLogin: async opts => { renewals.push(opts); assert.equal(opts.expectedUserId, owner.id); if (opts.shouldCommit()) return owner }, isLoggedIn: () => loggedIn, getUser: () => owner, updateProfile: async payload => { saves.push(payload); if (options.failSave) throw Error('保存失败'); return { ...owner, nickname: payload.nickname } } }
  const controller = { exports: {} }
  const wx = { showToast: value => toasts.push(value.title), hideKeyboard() {},
    login: async () => ({ code: 'fresh-wx-proof' }), navigateTo: value => navigations.push(value),
    showModal: async value => { modals.push(value); return options.modal ? options.modal() : { confirm: options.confirm !== false } } }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'utils/profile-sheet-controller.js'), 'utf8'), {
    module: controller, require: name => ({
      '../../../utils/auth': auth,
      '../../../utils/page-navigation': { open: (_page, _event, url) => wx.navigateTo({ url }) },
      '../../../utils/user-avatar': require('../utils/user-avatar'),
      '../../../utils/login-gate': { openLogin: value => logins.push(value) },
      '../../../utils/api': { post: async (url, payload) => {
        unlinks.push({ url, payload })
        if (options.unlink) return options.unlink(payload)
        const relation = options.relation
        if (payload.kind === 'user') relation.user_bound = false
        else relation.bound = false
        return { reauthentication_required: payload.kind === 'user' }
      }, get: async () => {
        reads.push('current')
        if (options.read) return options.read(() => { loggedIn = false })
        return options.relation || { enabled: true, bound: false, active: false, admin: null }
      } },
    })[name], wx, clearTimeout,
  })
  const mocks = { '../../utils/user-avatar': require('../utils/user-avatar'), '../../utils/auth': auth, './utils/profile-sheet-controller': controller.exports,
    '../../utils/page-navigation': { open() {} },
    './utils/exam-countdown-controller': { getExamCountdownSnapshot: () => ({}), examCountdownMethods: {} },
    './utils/growth-page-controller': { TODAY_GOAL_TOTAL: 30 }, './utils/guest-login-guide': {},
    './utils/notifications-controller': { notificationBellMethods: {} } }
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
  return { page, saves, toasts, logins, reads, unlinks, renewals, modals, navigations }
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

const action = kind => ({ currentTarget: { dataset: { kind } } })
const linked = () => ({ enabled: false, user_binding_enabled: false, user_bound: true, bound: true, active: true,
  admin: { name: '管理员' }, user_link_key: 'a'.repeat(64), admin_link_key: 'b'.repeat(64) })

test('both associations produce separate unlink rows even when new binding is disabled', async () => {
  const f = fixture({ relation: linked() }); await flush()
  assert.deepEqual(Array.from(f.page.data.profileBindingRows, row => row.kind), ['user', 'admin'])
  await f.page.onProfileBindingAction(action('admin'))
  assert.equal(f.unlinks[0].payload.kind, 'admin')
  assert.equal(f.unlinks[0].payload.link_key, 'b'.repeat(64))
  assert.equal(f.unlinks[0].payload.code, 'fresh-wx-proof')
  assert.equal(f.renewals.length, 0)
  assert.equal(f.page.data.profileBinding.user_bound, true)
  assert.equal(f.page.data.profileBinding.bound, false)
  assert.equal(f.page.data.profileBindingBusy, false)
})

test('ordinary unlink silently renews the same WeChat owner and refreshes visible state', async () => {
  const f = fixture({ relation: linked() }); await flush()
  await f.page.onProfileBindingAction(action('user'))
  assert.match(f.modals[0].content, /保留微信登录及全部学习记录/)
  assert.equal(f.renewals.length, 1)
  assert.equal(f.page.data.profileBinding.user_bound, false)
  assert.equal(f.page.data.profileBinding.bound, true)
  assert.equal(f.logins.length, 0)
  assert.equal(f.toasts.at(-1), '已解除关联')
})

test('cancel leaves both associations intact and never requests a proof or unlink', async () => {
  const f = fixture({ relation: linked(), confirm: false }); await flush()
  await f.page.onProfileBindingAction(action('user'))
  assert.equal(f.unlinks.length, 0)
  assert.equal(f.renewals.length, 0)
  assert.equal(f.page.data.profileBinding.user_bound, true)
  assert.equal(f.page.data.profileBindingBusy, false)
})

test('pending confirmation blocks repeated taps, save and sheet dismissal', async () => {
  let resolveModal
  const f = fixture({ relation: linked(), modal: () => new Promise(resolve => { resolveModal = resolve }) }); await flush()
  const first = f.page.onProfileBindingAction(action('user'))
  await f.page.onProfileBindingAction(action('admin'))
  f.page.closeProfileSheet()
  await f.page.finishProfileEditing()
  assert.equal(f.modals.length, 1)
  assert.equal(f.page.data.showProfileSheet, true)
  assert.equal(f.saves.length, 0)
  resolveModal({ confirm: true }); await first
  assert.equal(f.unlinks.length, 1)
})

test('failed unlink retains state and re-reads authoritative status', async () => {
  const f = fixture({ relation: linked(), unlink: async () => { throw Error('网络异常') } }); await flush()
  await f.page.onProfileBindingAction(action('user'))
  assert.equal(f.page.data.profileBinding.user_bound, true)
  assert.equal(f.page.data.profileBindingBusy, false)
  assert.equal(f.reads.length, 2)
  assert.equal(f.renewals.length, 0)
})

test('unbound state navigates to binding and cannot trigger unlink by forged dataset', async () => {
  const f = fixture(); await flush()
  assert.equal(f.page.data.profileBindingRows[0].kind, 'new')
  await f.page.onProfileBindingAction(action('user'))
  assert.equal(f.unlinks.length, 0)
  await f.page.onProfileBindingAction(action('new'))
  assert.equal(f.navigations.length, 1)
  assert.equal(f.modals.length, 0)
})

test('unloaded sheet cannot submit after a delayed confirmation', async () => {
  let resolveModal
  const f = fixture({ relation: linked(), modal: () => new Promise(resolve => { resolveModal = resolve }) }); await flush()
  const first = f.page.onProfileBindingAction(action('user'))
  f.page._alive = false
  resolveModal({ confirm: true }); await first
  assert.equal(f.unlinks.length, 0)
})

test('profile sheet state conditions are WXML expressions rather than truthy strings', () => {
  const markup = fs.readFileSync(path.join(root, 'home.wxml'), 'utf8')
  for (const [, expression] of markup.matchAll(/wx:(?:if|elif)="([^"]+)"/g)) {
    assert.match(expression, /^\{\{[\s\S]*\}\}$/, 'WXML conditions must evaluate runtime state')
  }
})
