const api = require('../../../utils/api')
const auth = require('../../../utils/auth')
const loginGate = require('../../../utils/login-gate')

const profileSheetMethods = {
  _prepareProfileSheet(user) {
    this._profileNicknameDirty = false
    this.setData({ showProfileSheet: true, profileNickname: this._getProfileNickname(user),
      profileNicknameCount: Array.from(this._getProfileNickname(user)).length,
      profileAvatarPreview: this._getProfileAvatar(user), profileAvatarPath: '', profileSaveState: '',
      profileNicknameFocus: false, profileSessionExpired: false, profileBinding: null, profileBindingError: false })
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
        this.setData({ profileBinding: state })
      }
    } catch (error) {
      if (!this._alive || !this.data.showProfileSheet || sequence !== this._profileBindingSequence) return
      if (error && (error.code === 'AUTH_REQUIRED' || error.statusCode === 401) && !auth.isLoggedIn()) {
        await this._expireProfileSession(sequence)
      } else this.setData({ profileBindingError: true })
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
    this._isAdmin = false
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
    if (this.data.profileSaving || this.data.profileSessionExpired || !this._alive) return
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
