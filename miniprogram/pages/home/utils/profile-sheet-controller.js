const api = require('../../../utils/api')
const auth = require('../../../utils/auth')
const loginGate = require('../../../utils/login-gate')
const pageNavigation = require('../../../utils/page-navigation')
const { userAvatar } = require('../../../utils/user-avatar')

function bindingRows(state) {
  if (!state) return []
  const rows = []
  if (state.user_bound) rows.push({ kind: 'user', title: 'Web 学习账号', caption: '已互通 · 使用同一份学习记录', connected: true })
  if (state.bound) rows.push({ kind: 'admin', title: 'Web 管理端', caption: state.active ? '已关联 · ' + (state.admin && state.admin.name || '管理员') : '已关联 · 管理账号已停用', connected: !!state.active })
  if (!rows.length) rows.push({ kind: 'new', title: 'Web 账号', caption: '输入 Web 关联码，连接本人账号', connected: false })
  return rows
}

const profileSheetMethods = {
  openAdminBinding() {
    if (this.data.profileSaving || this.data.profileBindingBusy) return
    this.closeProfileSheet()
    pageNavigation.open(this, null, '/subpackages/account/admin-binding/index')
  },
  _prepareProfileSheet(user) {
    this._profileNicknameDirty = false
    this.setData({ showProfileSheet: true, profileNickname: this._getProfileNickname(user),
      profileNicknameCount: Array.from(this._getProfileNickname(user)).length,
      profileAvatarPreview: userAvatar(user), profileAvatarPath: '', profileSaveState: '',
      profileNicknameFocus: false, profileSessionExpired: false, profileBinding: null, profileBindingRows: [], profileBindingError: false, profileBindingBusy: false })
    void this.loadProfileBinding()
  },
  async loadProfileBinding() {
    if (!this._alive || !this.data.showProfileSheet || this.data.profileSessionExpired) return
    const sequence = this._profileBindingSequence = (this._profileBindingSequence || 0) + 1
    this.setData({ profileBindingError: false })
    if (!auth.isLoggedIn()) { await this._expireProfileSession(sequence); return }
    try {
      const state = await api.get('/auth/admin-binding/current', {}, { suppressNetworkToast: true })
      if (this._alive && this.data.showProfileSheet && sequence === this._profileBindingSequence) {
        this.setData({ profileBinding: state, profileBindingRows: bindingRows(state) })
      }
    } catch (error) {
      if (!this._alive || !this.data.showProfileSheet || sequence !== this._profileBindingSequence) return
      if (error && (error.code === 'AUTH_REQUIRED' || error.statusCode === 401) && !auth.isLoggedIn()) {
        await this._expireProfileSession(sequence)
      } else this.setData({ profileBindingError: true })
    }
  },
  async onProfileBindingAction(event) {
    if (this.data.profileSaving || this.data.profileBindingBusy || this.data.profileSessionExpired || !this.data.showProfileSheet) return
    if (this.data.profileBindingError) { await this.loadProfileBinding(); return }
    const state = this.data.profileBinding
    if (!state) return
    const kind = event.currentTarget.dataset.kind
    if (kind === 'new' && !state.bound && !state.user_bound) {
      if (state.enabled || state.user_binding_enabled) this.openAdminBinding()
      return
    }
    if (!['user', 'admin'].includes(kind) || !(kind === 'user' ? state.user_bound : state.bound)) return
    const linkKey = state[kind + '_link_key']
    if (!linkKey) { wx.showToast({ title: '请刷新关联状态后重试', icon: 'none' }); await this.loadProfileBinding(); return }
    const ownerId = auth.getUser().id
    const sequence = this._profileBindingSequence
    const current = () => this._alive && this.data.showProfileSheet && sequence === this._profileBindingSequence && String(auth.getUser().id) === String(ownerId)
    this.setData({ profileBindingBusy: true })
    clearTimeout(this._profileAutoSaveTimer)
    let unlinked = false
    try {
      const result = await wx.showModal({ title: kind === 'user' ? '解除 Web 登录关联？' : '解除管理端关联？',
        content: kind === 'user' ? '移除当前账号的邮箱、密码和 GitHub 登录方式，保留微信登录及全部学习记录。已合并记录不会拆分。' : '小程序将不再拥有此管理端的权限。微信登录、Web 学习账号和学习记录均保留。',
        confirmText: '确认解绑', cancelText: '保留关联', confirmColor: '#1B4D3E' })
      if (!result.confirm || !current()) return
      const { code } = await wx.login()
      if (!current()) return
      if (!code) throw new Error('微信验证失败，请重试')
      const response = await api.post('/auth/admin-binding/unlink', { kind, code, link_key: linkKey }, { suppressNetworkToast: true })
      unlinked = true
      if (response.reauthentication_required) {
        await auth.wechatLogin({ expectedUserId: ownerId, shouldCommit: current })
      } else if (current()) await auth.syncCurrentUser()
      if (!current()) return
      this.setData({ user: auth.getUser() })
      this._applyHomeBasePatch()
      await this.loadProfileBinding()
      wx.showToast({ title: '已解除关联', icon: 'success' })
    } catch (error) {
      if (!current()) return
      wx.showToast({ title: unlinked ? '已解绑，请重试刷新状态' : error.message || '解绑失败，请重试', icon: 'none' })
      // Refresh from the server after conflicts or an uncertain network result.
      await this.loadProfileBinding()
    } finally {
      if (this._alive) this.setData({ profileBindingBusy: false })
    }
  },
  async _expireProfileSession(sequence) {
    if (!this._alive || !this.data.showProfileSheet || sequence !== this._profileBindingSequence) return
    clearTimeout(this._profileAutoSaveTimer)
    clearTimeout(this._profileSavedHintTimer)
    this._profileSaveSeq += 1
    this.setData({ profileSessionExpired: true, profileBinding: null, profileBindingError: false,
      profileSaving: false, profileSaveState: '', profileAvatarPath: '' })
    await this._validateHomeSession()
    if (!this._alive || sequence !== this._profileBindingSequence || this._authed) return
    this._applyHomeBasePatch()
    this._dismissLoginGuide()
  },
  reloginProfileSheet() {
    if (!this._alive || !this.data.showProfileSheet || !this.data.profileSessionExpired) return
    this.closeProfileSheet()
    loginGate.openLogin({ redirect: '/pages/home/home', replace: true })
  },
  focusWechatNickname() {
    this.setData({ profileNicknameFocus: true })
    if (this.data.isDevtools) wx.showToast({ title: '开发者工具请手动输入昵称', icon: 'none' })
  },
  onProfileNicknameFocus() { this.setData({ profileNicknameFocus: true }) },
  async finishProfileEditing() {
    if (this.data.profileSaving || this.data.profileBindingBusy || this.data.profileSessionExpired || !this._alive) return
    const draft = this._profileNicknameDraftRaw
    if (this._profileNicknameDirty) {
      if (!this._normalizeProfileNickname(draft)) { wx.showToast({ title: '请填写昵称', icon: 'none' }); return }
      this._commitProfileNicknameCandidate(draft, { scheduleSave: false })
    }
    if (!this._normalizeProfileNickname(this.data.profileNickname)) {
      wx.showToast({ title: '请填写昵称', icon: 'none' }); return
    }
    await this.saveProfile()
    if (!this._alive || this.data.profileSaving || this.data.profileSaveState === 'error') return
    // Keep the sheet open if a newer edit arrived while the request was saving.
    if (this.data.profileAvatarPath || this._getProfileNickname(this.data.user) !== this._normalizeProfileNickname(this.data.profileNickname)) return
    this.closeProfileSheet()
  },
}

module.exports = { profileSheetMethods }
