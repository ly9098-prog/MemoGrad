const api = require('./api')
const storage = require('./storage')
const config = require('../config')
const privacy = require('./privacy')
const { KEYS } = storage

function normalizeUser(user) {
  const normalized = user || {}
  const role = normalized.role || normalized.role_name || ''
  const permissions = Array.isArray(normalized.permissions) ? normalized.permissions : []
  const nickname = typeof normalized.nickname === 'string' ? normalized.nickname.trim() : ''
  return {
    ...normalized,
    nickname: nickname || null,
    profile_completed: normalized.profile_completed === true || !!nickname,
    role,
    role_name: normalized.role_name || role,
    is_admin: normalized.is_admin === true || role === 'admin' || role === 'super_admin' || permissions.includes('import:write'),
    permissions,
  }
}

function stableOwner(user) {
  const source = user || {}
  const raw = source.id || source.user_id || source.uid || source.openid || ''
  return raw ? String(raw) : ''
}

async function syncCurrentUser() {
  const session = storage.currentSessionGeneration()
  if (!session) return null
  const user = normalizeUser(await api.get('/users/me'))
  if (session !== storage.currentSessionGeneration()) return null
  storage.set(KEYS.USER, user)
  return user
}

function isProfileCompleted(user) {
  const normalized = normalizeUser(user)
  return normalized.profile_completed === true
}

async function updateProfile({ nickname, avatarPath } = {}) {
  const normalizedNickname = typeof nickname === 'string' ? nickname.trim().replace(/\s+/g, ' ') : ''
  if (!normalizedNickname) throw new Error('请输入昵称')

  // 头像接口本身会返回最新 UserResponse。保留该响应中的 avatar_url，
  // 避免随后更新昵称时遇到缓存/并发响应而把刚换的新头像又覆盖成旧地址。
  let avatarUser = null
  if (avatarPath) {
    avatarUser = normalizeUser(await api.uploadFile('/users/me/avatar', avatarPath, { name: 'file', timeout: 30000 }))
  }

  const nicknameUser = normalizeUser(await api.put('/users/me', { nickname: normalizedNickname }))
  const user = normalizeUser({
    ...(avatarUser || {}),
    ...(nicknameUser || {}),
    avatar_url: (avatarUser && avatarUser.avatar_url) || (nicknameUser && nicknameUser.avatar_url) || null,
  })
  storage.setStrict(KEYS.USER, user)
  return user
}

/** 严格写入认证信息，失败时回滚并抛出异常 */
function saveAuthSession(data, user) {
  try {
    const previousUser = storage.get(KEYS.USER) || {}
    const nextUser = user || {}
    const previousOwner = stableOwner(previousUser) || String(storage.get(KEYS.LAST_AUTH_OWNER) || '')
    const nextOwner = stableOwner(nextUser)
    if (!nextOwner) throw new Error('登录信息缺少稳定账号标识')
    if (previousOwner && previousOwner !== nextOwner) {
      storage.clearSession({
        preservePrivacyAcceptance: false,
        includeDebugSnapshots: true,
        rememberAuthOwner: true,
      })
      try { wx.removeStorageSync('privacy_acceptance') } catch (_) {}
    }
    storage.setStrict(KEYS.TOKEN, data.access_token)
    storage.setStrict(
      KEYS.TOKEN_EXPIRES_AT,
      api.normalizeExpiresAt(data.expires_at)
    )
    storage.setStrict(KEYS.REFRESH_TOKEN, data.refresh_token)
    storage.setStrict(KEYS.USER, user || {})
    storage.setStrict(KEYS.LAST_AUTH_OWNER, nextOwner)
  } catch (error) {
    // 回滚已写入的认证信息
    try { wx.removeStorageSync(KEYS.TOKEN) } catch (_) {}
    try { wx.removeStorageSync(KEYS.TOKEN_EXPIRES_AT) } catch (_) {}
    try { wx.removeStorageSync(KEYS.REFRESH_TOKEN) } catch (_) {}
    try { wx.removeStorageSync(KEYS.USER) } catch (_) {}
    throw new Error('登录信息保存失败，请清理存储空间后重试')
  }
}

async function wechatLogin(options = {}) {
  async function requestLogin(allowDetachedRegistration = false) {
    const { code } = await wx.login()
    if (options.shouldCommit && !options.shouldCommit()) return null
    if (!code) throw new Error('微信登录失败，请重试')
    return api.post('/auth/login', {
      code, accepted_terms: true, agreement_version: config.AGREEMENT_VERSION,
      privacy_version: config.PRIVACY_POLICY_VERSION,
      ...(allowDetachedRegistration ? { allow_detached_registration: true } : {}),
    })
  }
  let data
  try { data = await requestLogin() }
  catch (error) {
    // Session renewal after binding must never create a different account.
    if (!error || error.code !== 'WECHAT_IDENTITY_DETACHED' || options.expectedUserId != null) throw error
    if (options.shouldCommit && !options.shouldCommit()) return null
    const result = await wx.showModal({ title: '微信登录已解除',
      content: '原学习记录仍在原账号，请通过 Web 登录方式访问。继续将创建一个没有原学习记录的新账号。',
      confirmText: '创建新账号', cancelText: '暂不创建', confirmColor: '#1B4D3E' })
    if (!result.confirm) throw new Error('已取消创建新账号，原学习记录未作更改')
    if (options.shouldCommit && !options.shouldCommit()) return null
    // A wx.login code is one-use. Confirmation obtains a new proof.
    data = await requestLogin(true)
  }
  if (!data) return null
  if (options.shouldCommit && !options.shouldCommit()) return null
  const user = normalizeUser(data.user)
  if (options.expectedUserId != null && String(user.id) !== String(options.expectedUserId)) {
    throw new Error('当前微信与关联学习账号不一致，请返回首页重新登录')
  }
  saveAuthSession(data, user)
  return user
}

/** 退出登录：撤销服务端 token + 清除本地所有会话数据 */
async function logout() {
  // 1. 优先尝试撤销服务端 Refresh Token（fire-and-forget，不阻塞本地清理）
  try {
    await api.post('/auth/logout')
  } catch (_) {
    // 服务端退出非必须（Token 自身过期后自动失效），静默忽略
  }

  // 2. 清除本地所有会话数据
  storage.clearSession({ preservePrivacyAcceptance: false, includeDebugSnapshots: true })

  // 3. 清除协议同意记录，下次启动需重新同意
  privacy.clearPrivacyAcceptance()
}

function getToken() {
  return storage.get(KEYS.TOKEN)
}

function isLoggedIn() {
  return !!storage.get(KEYS.TOKEN)
}

function getUser() {
  return normalizeUser(storage.get(KEYS.USER))
}

function isAdmin() {
  const user = getUser()
  return user.is_admin === true || user.role === 'admin' || user.role === 'super_admin' || user.role_name === 'admin' || user.role_name === 'super_admin'
}

function requireAdminAccess(message = '仅管理员可访问') {
  if (!isLoggedIn()) {
    require('./login-gate').promptLogin()
    return false
  }
  if (isAdmin()) return true
  wx.showToast({ title: message, icon: 'none' })
  return false
}

function redirectToLogin() {
  require('./login-gate').openLogin()
}

// 开发模式：直接设置 token（不经过 wx.login）
function loginDirect(token, user, expiresAt, refreshToken) {
  saveAuthSession(
    {
      access_token: token,
      expires_at: expiresAt,
      refresh_token: refreshToken || '',
    },
    normalizeUser(user)
  )
}

/**
 * 检查并刷新登录态（供 App 生命周期调用）
 * 无 token 或无需刷新则静默跳过，不弹错误
 */
async function checkAndRefreshToken() {
  if (!getToken()) return false
  try {
    return await api.ensureValidToken()
  } catch {
    return false
  }
}

module.exports = {
  wechatLogin,
  loginDirect,
  logout,
  getToken,
  isLoggedIn,
  getUser,
  isAdmin,
  requireAdminAccess,
  redirectToLogin,
  syncCurrentUser,
  normalizeUser,
  isProfileCompleted,
  updateProfile,
  checkAndRefreshToken,
}
