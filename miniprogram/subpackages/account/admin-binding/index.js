const api = require('../../../utils/api')
const auth = require('../../../utils/auth')
const { openLogin } = require('../../../utils/login-gate')
const ROUTE = '/subpackages/account/admin-binding/index'
const API = '/auth/admin-binding'

function locatorFrom(options) {
  try {
    const raw = decodeURIComponent(String(options.request || options.scene || ''))
    return /^[a-f0-9]{32}$/.test(raw) || /^[2-9A-HJ-NP-Z]{10}$/.test(raw) ? raw : ''
  } catch (_) { return '' }
}

function safeMessage(error) {
  const status = Number(error && error.statusCode)
  if (status === 409) return '关联请求已失效、已被其他账号确认，或账号已有绑定。请核对 Web 状态，必要时取消并重新生成。'
  if (status === 403) return '请使用当前学习账号对应的微信登录后再确认。'
  if (status === 503) return '小程序关联确认暂未开放或服务暂不可用，请稍后重试。'
  return api.getErrorMessage(error)
}

Page({
  data: { code: '', request: null, loggedIn: false, needsLogin: false, busy: false, error: '', remaining: '', acknowledged: false, result: '' },
  onLoad(options = {}) {
    this._locator = locatorFrom(options)
    this._generation = 0
  },
  onShow() {
    this._alive = true
    this.setData({ loggedIn: auth.isLoggedIn() })
    this._resumePending = true
    this._resumeLookup()
  },
  onHide() { this._alive = false; this._generation++; clearInterval(this._timer) },
  onUnload() { this.onHide(); this._resumePending = false },
  _resumeLookup() {
    if (!this._alive || this._busy || !this._resumePending) return
    this._resumePending = false
    if (this._locator && auth.isLoggedIn()) void this.lookup()
  },
  _finishOperation() {
    this._busy = false
    if (!this._alive) return
    this.setData({ busy: false })
    // A show event during an older operation queues one read, never consent.
    this._resumeLookup()
  },
  onCodeInput(event) {
    this._locator = ''
    this.setData({ code: String(event.detail.value || '').toUpperCase(), error: '' })
  },
  login() {
    const query = this._locator ? `?request=${encodeURIComponent(this._locator)}` : ''
    openLogin({ redirect: ROUTE + query })
  },
  async relogin() {
    if (this._busy) return
    this._busy = true
    this.setData({ busy: true })
    try {
      await auth.logout()
      if (this._alive) { this.setData({ loggedIn: false, needsLogin: false }); this.login() }
    } catch (error) {
      if (this._alive) this._showError(error)
    } finally {
      this._finishOperation()
    }
  },
  onAcknowledge(event) { this.setData({ acknowledged: event.detail.value.includes('self') }) },
  async lookup() {
    if (this._busy) return
    const locator = this._locator || this.data.code.replace(/[-\s]/g, '').toUpperCase()
    if (!/^[a-f0-9]{32}$/.test(locator) && !/^[2-9A-HJ-NP-Z]{10}$/.test(locator)) {
      this.setData({ error: '请输入 Web 个人中心显示的 10 位关联码。' }); return
    }
    this._locator = locator
    if (!auth.isLoggedIn()) { this.login(); return }
    this._busy = true
    const generation = this._generation
    this.setData({ busy: true, error: '' })
    try {
      const request = await api.post(`${API}/lookup`, { locator }, { retryUnauthorized: false })
      if (!this._alive || generation !== this._generation) return
      this._locator = request.request_id
      // Preserve only the opaque locator when existing login navigation resumes.
      this.setData({ request, acknowledged: false, code: '', result: '', needsLogin: false })
      this._tick()
      clearInterval(this._timer)
      if (request.state === 'pending' || request.state === 'mini_confirmed') this._timer = setInterval(() => this._tick(), 1000)
    } catch (error) {
      if (this._alive && generation === this._generation) this._showError(error)
    } finally {
      this._finishOperation()
    }
  },
  _tick() {
    const request = this.data.request
    if (!request) return
    const seconds = Math.max(0, Math.ceil((Date.parse(request.expires_at) - api.now()) / 1000))
    this.setData({ remaining: seconds ? `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, '0')} 秒` : '已到期' })
    if (!seconds) clearInterval(this._timer)
  },
  async agree() { return this.decide(true) },
  async reject() { return this.decide(false) },
  async decide(agree) {
    if (this._busy || !this.data.request || (agree && !this.data.acknowledged)) return
    if (!auth.isLoggedIn()) { this.login(); return }
    this._busy = true
    const generation = this._generation
    this.setData({ busy: true, error: '' })
    try {
      const login = await wx.login()
      if (!this._alive || generation !== this._generation) return
      if (!login.code) throw new Error('微信验证失败')
      // A one-use wx.login code must never be replayed by the HTTP refresh layer.
      const result = await api.post(`${API}/decision`, { locator: this._locator, code: login.code, agree }, { retryUnauthorized: false })
      if (!this._alive || generation !== this._generation) return
      this.setData({ request: { ...this.data.request, state: result.state }, acknowledged: false,
        result: agree ? '已同意，请回到发起请求的 Web 页面，核对学习账号并完成最终确认。' : '本次关联已拒绝，未新增正式关联。' })
    } catch (error) {
      if (this._alive && generation === this._generation) this._showError(error)
    } finally {
      this._finishOperation()
    }
  },
  _showError(error) {
    this.setData({ error: safeMessage(error), loggedIn: auth.isLoggedIn(), needsLogin: Number(error && error.statusCode) === 403 })
  },
  reset() {
    clearInterval(this._timer)
    this._locator = ''
    this.setData({ request: null, code: '', error: '', result: '', acknowledged: false, needsLogin: false })
  },
})
