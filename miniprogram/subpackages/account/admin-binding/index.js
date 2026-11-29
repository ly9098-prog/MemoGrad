const api = require('../../../utils/api')
const auth = require('../../../utils/auth')
const { openLogin, goHome } = require('../../../utils/login-gate')
const ROUTE = '/subpackages/account/admin-binding/index'
const API = '/auth/admin-binding'
const active = row => row && ['pending', 'mini_confirmed'].includes(row.state)

function locatorFrom(options) {
  try {
    const raw = decodeURIComponent(String(options.request || options.scene || ''))
    return /^[a-f0-9]{32}$/.test(raw) || /^[2-9A-HJ-NP-Z]{6}$|^[2-9A-HJ-NP-Z]{10}$/.test(raw) ? raw : ''
  } catch (_) { return '' }
}

function safeMessage(error) {
  const reasons = {
    ACCOUNT_CLIENT_UPDATE_REQUIRED: '请更新小程序并阅读新的账号合并说明后再确认',
    ACCOUNT_SYNC_PENDING: '学习记录正在同步，请稍后再关联',
    ACCOUNT_ACTIVITY_IN_PROGRESS: 'Web 有未结束的练习、考试或计时，请先完成或结束后再关联',
    ACCOUNT_DIAGNOSIS_IN_PROGRESS: '账号的 AI 诊断正在生成，请完成后再关联',
    ACCOUNT_DATA_UNSUPPORTED: 'Web 账号有暂不支持迁移的数据或任务，请保留原账号并联系支持',
    ACCOUNT_WECHAT_CONFLICT: 'Web 账号已有关联的微信或其他暂不支持迁移的登录身份，请核对账号',
    ACCOUNT_NICKNAME_CHANGED: '昵称已变化，请取消本次关联并重新输入关联码，核对后再选择昵称',
    ACCOUNT_REMERGE_FORBIDDEN: '此账号已有小程序学习归属，不能将历史记录迁往其他微信。请保留当前账号或联系支持',
    ACCOUNT_IDENTITY_CONFLICT: '两端已设置同类登录方式，请先在 Web 核对并处理重复的登录方式，再重新关联',
    ACCOUNT_SETTINGS_CONFLICT: '两端都已有学习偏好或计时设置，暂不能自动合并，请保留两端记录并联系支持',
    ACCOUNT_LEARNING_STATE_CONFLICT: '两端存在重叠的题目状态或学习档案，暂不能自动合并，已有记录未作更改',
    ACCOUNT_MERGE_CONFLICT: '账号存在暂不能迁移的数据、进行中任务或状态冲突，请结束任务后重试，仍失败请联系支持',
  }
  if (error && Object.prototype.hasOwnProperty.call(reasons, error.code)) return reasons[error.code]
  const status = Number(error && error.statusCode)
  if (status === 401) return '登录已过期，请重新登录后再关联'
  if (status === 403) return '当前微信与学习账号不一致，请重新登录'
  if (status === 409) {
    return '关联请求已变化，请核对 Web 状态，必要时重新生成关联码'
  }
  if (status === 503) return '关联服务暂不可用，请稍后重试'
  return api.getErrorMessage(error)
}

Page({
  data: { code: '', request: null, loggedIn: false, needsLogin: false, busy: false,
    nicknameSource: '',
    codeSlots: ['', '', '', '', '', ''], codeFocus: false, codeReady: false,
    error: '', remaining: '', sessionUpdated: false, syncingSession: false, syncError: false },
  onLoad(options = {}) { this._locator = locatorFrom(options); this._generation = 0; this._destroyed = false },
  onShow() {
    this._alive = true
    if (this._deferredRequest) { this._setRequest(this._deferredRequest); this._deferredRequest = null }
    this.setData({ loggedIn: auth.isLoggedIn() })
    this._resumePending = true
    this._resumeLookup()
  },
  onHide() { this._alive = false; this._generation++; this._stopTimers() },
  onUnload() { this.onHide(); this._destroyed = true; this._resumePending = false; this._receipt = null; this._deferredRequest = null },
  _stopTimers() { clearInterval(this._timer); clearTimeout(this._pollTimer) },
  _resumeLookup() {
    if (!this._alive || this._busy || this._renewing || !this._resumePending) return
    this._resumePending = false
    if (this._deferredRequest) { this._setRequest(this._deferredRequest); this._deferredRequest = null }
    if (this._receipt && active(this.data.request)) void this._readStatus()
    else if (this.data.request && this.data.request.state === 'bound') void this._renewSession()
    else if (this._locator && auth.isLoggedIn()) void this.lookup()
  },
  _finishOperation() {
    this._busy = false
    if (!this._alive) return
    this.setData({ busy: false })
    this._resumeLookup()
    this._schedulePoll()
  },
  _setRequest(row) {
    if (row.status_token) this._receipt = { request_id: row.request_id, status_token: row.status_token }
    const { status_token: _receiptToken, ...view } = row
    if (!view.account && this.data.request) view.account = this.data.request.account
    if (!view.admin && this.data.request) view.admin = this.data.request.admin
    if (!view.web_user && this.data.request) view.web_user = this.data.request.web_user
    this._locator = row.request_id
    this.setData({ request: view, code: '', error: '', needsLogin: false, syncError: false })
    if (row.kind === 'user' && row.state === 'pending') this.setData({ nicknameSource: '' })
    clearInterval(this._timer)
    this._tick()
    if (active(row)) this._timer = setInterval(() => this._tick(), 1000)
  },
  onCodeInput(event) {
    this._locator = ''
    const code = String(event.detail.value || '').replace(/[-\s]/g, '').toUpperCase().slice(0, 10)
    this.setData({ code, codeSlots: Array.from({ length: code.length > 6 ? 10 : 6 }, (_, i) => code[i] || ''),
      codeReady: /^[2-9A-HJ-NP-Z]{6}$|^[2-9A-HJ-NP-Z]{10}$/.test(code), error: '' })
    return code
  },
  onCodeFocus() { this.setData({ codeFocus: true }) },
  onCodeBlur() { this.setData({ codeFocus: false }) },
  focusCode() { this.setData({ codeFocus: true }) },
  async bind() {
    if (this._busy || !this._alive) return
    const generation = this._generation
    await this.lookup()
    if (this._alive && generation === this._generation && this.data.request && this.data.request.state === 'pending' && this.data.request.kind !== 'user' && !this.data.error) await this.agree()
  },
  login() {
    if (this.data.needsLogin || (this.data.request && this.data.request.state === 'bound')) {
      openLogin({ redirect: '/pages/home/home', replace: true }); return
    }
    const query = this._locator ? `?request=${encodeURIComponent(this._locator)}` : ''
    openLogin({ redirect: ROUTE + query, replace: true })
  },
  async relogin() {
    if (this._busy || this._renewing) return
    this._busy = true
    this.setData({ busy: true })
    try {
      await auth.logout()
      if (this._alive) openLogin({ redirect: '/pages/home/home', replace: true })
    } catch (error) { if (this._alive) this._showError(error) }
    finally { this._finishOperation() }
  },
  async lookup() {
    if (this._busy) return
    const locator = this._locator || this.data.code.replace(/[-\s]/g, '').toUpperCase()
    if (!/^[a-f0-9]{32}$/.test(locator) && !/^[2-9A-HJ-NP-Z]{6}$|^[2-9A-HJ-NP-Z]{10}$/.test(locator)) {
      this.setData({ error: '请输入 Web 显示的 6 位关联码（也支持旧版 10 位码）' }); return
    }
    this._locator = locator
    if (!auth.isLoggedIn()) { this.login(); return }
    this._busy = true
    const generation = this._generation
    this.setData({ busy: true, error: '' })
    try {
      const request = await api.post(`${API}/lookup`, { locator, supports_user_unification: true })
      if (!this._alive || generation !== this._generation) return
      this._setRequest(request)
      if (request.state === 'bound') await this._renewSession()
    } catch (error) {
      if (this._alive && generation === this._generation) this._showError(error)
    } finally { this._finishOperation() }
  },
  _tick() {
    const request = this.data.request
    if (!request) return
    const seconds = Math.max(0, Math.ceil((Date.parse(request.expires_at) - api.now()) / 1000))
    this.setData({ remaining: seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '已到期' })
    if (!seconds) clearInterval(this._timer)
  },
  _schedulePoll() {
    clearTimeout(this._pollTimer)
    if (!this._alive || this._busy || !this._receipt || !active(this.data.request)) return
    this._pollTimer = setTimeout(() => void this._readStatus(), this._pollDelay || 2000)
  },
  async _readStatus() {
    if (this._busy || !this._alive || !this._receipt) return
    this._busy = true
    const generation = this._generation
    try {
      const result = await api.post(`${API}/status`, this._receipt, { auth: 'none', suppressNetworkToast: true })
      if (!this._alive || generation !== this._generation) return
      this._pollDelay = 2000
      this._setRequest({ ...this.data.request, ...result })
      if (result.state === 'bound') await this._renewSession()
    } catch (error) {
      if (!this._alive || generation !== this._generation) return
      const expired = Number(error && error.statusCode) === 404
      if (expired) { this._receipt = null; this.setData({ error: '结果查询已到期，请返回首页查看账号状态' }) }
      else {
        this._pollDelay = Math.min(8000, (this._pollDelay || 2000) * 2)
        this.setData({ syncError: true })
      }
    } finally { this._finishOperation() }
  },
  async agree() { return this.decide(true) },
  async reject() { return this.decide(false) },
  chooseNickname(event) {
    if (this._busy || !this._alive) return
    const value = event.detail.value
    if (value === 'web' || value === 'miniprogram') this.setData({ nicknameSource: value })
  },
  async decide(agree) {
    if (!this._alive || this._busy || !active(this.data.request) || this.data.remaining === '已到期') return
    if (!auth.isLoggedIn()) { this.login(); return }
    if (agree && this.data.request.kind === 'user' && !this.data.nicknameSource) {
      this.setData({ error: '请选择双端共用的昵称' }); return
    }
    this._busy = true
    const generation = this._generation
    this.setData({ busy: true, error: '' })
    try {
      const login = await wx.login()
      if (!this._alive || generation !== this._generation) return
      if (!login.code) throw new Error('微信验证失败，请重试')
      const result = await api.post(`${API}/decision`, { locator: this._locator, code: login.code, agree, supports_user_unification: true,
        ...(this.data.request.kind === 'user' ? { consent_version: '2026-11-29.2', nickname_source: this.data.nicknameSource || null,
          nickname_value: this.data.nicknameSource === 'web' ? this.data.request.web_user.name : this.data.request.account.nickname } : {}) }, { retryUnauthorized: false })
      if (!this._destroyed && result.status_token) this._receipt = { request_id: result.request_id, status_token: result.status_token }
      if (!this._destroyed && (!this._alive || generation !== this._generation)) this._deferredRequest = { ...this.data.request, ...result }
      if (!this._alive || generation !== this._generation) return
      this._setRequest({ ...this.data.request, ...result })
      if (result.state === 'bound') await this._renewSession()
    } catch (error) {
      if (this._alive && generation === this._generation) this._showError(error)
    } finally { this._finishOperation() }
  },
  async _renewSession() {
    if (this.data.sessionUpdated || this._renewing || !this._alive) return
    this._renewing = true
    this.setData({ syncingSession: true })
    const generation = this._generation
    try {
      const user = await auth.wechatLogin({ expectedUserId: this.data.request.account.id,
        shouldCommit: () => this._alive && generation === this._generation })
      if (user && this._alive && generation === this._generation) this.setData({ sessionUpdated: true, needsLogin: false, loggedIn: true })
    } catch (_) {
      if (this._alive && generation === this._generation) this.setData({ needsLogin: true })
    } finally {
      this._renewing = false
      if (this._alive) this.setData({ syncingSession: false })
      this._resumeLookup()
    }
  },
  goHome() { goHome() },
  _showError(error) {
    const status = Number(error && error.statusCode)
    this.setData({ error: safeMessage(error), loggedIn: auth.isLoggedIn(), needsLogin: status === 401 || status === 403 })
  },
  reset() {
    this._stopTimers(); this._receipt = null; this._locator = ''; this._pollDelay = 2000
    this.setData({ request: null, nicknameSource: '', code: '', codeSlots: ['', '', '', '', '', ''], codeReady: false,
      error: '', needsLogin: false, syncError: false, sessionUpdated: false })
  },
})
