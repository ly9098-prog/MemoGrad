const auth = require('../../utils/auth')
const pageNavigation = require('../../utils/page-navigation')
const { DEFAULT_USER_AVATAR, userAvatar } = require('../../utils/user-avatar')
const { profileSheetMethods } = require('./utils/profile-sheet-controller')
const {
  TODAY_GOAL_TOTAL,
  clearGrowthLifecycleTimers,
  growthPageMethods,
} = require('./utils/growth-page-controller')
const { guestLoginGuideMethods } = require('./utils/guest-login-guide')
const { getExamCountdownSnapshot, examCountdownMethods } = require('./utils/exam-countdown-controller')
const { notificationBellMethods } = require('./utils/notifications-controller')
Page({
  ...growthPageMethods,
  ...examCountdownMethods,
  ...guestLoginGuideMethods,
  ...profileSheetMethods,
  ...notificationBellMethods,
  _growthApi: null,
  data: {
    guestMode: true,
    user: {},
    profileAvatarUrl: DEFAULT_USER_AVATAR,
    displayName: '研究生',
    userInitial: '研',
    showProfileSheet: false,
    profileNickname: '', profileNicknameCount: 0, profileNicknameFocus: false, profileBinding: null, profileBindingRows: [], profileBindingError: false, profileBindingBusy: false,
    profileAvatarPreview: '',
    profileAvatarPath: '',
    profileSaving: false,
    profileSaveState: '',
    isDevtools: false,
    greeting: '',
    dateStr: '',

    navHeight: 112,
    statusBarHeight: 20,
    navContentHeight: 44,
    navRightPadding: 116,
    navBrandFontSize: 18,
    compactHeaderActions: false,
    headerGradientFadeStart: 100,
    headerGradientFadeMid: 166,
    headerGradientEnd: 388,
    notificationUnreadCount: 0,
    notificationBellAnimating: false,
    showNotificationSheet: false,

    _animStreakDays: 0,
    studyLevel: 'Lv1 起步',
    _animLevelProgress: 0,
    _animGoalDone: 0,
    todayGoalTotal: TODAY_GOAL_TOTAL,

    _animDueReviewCount: 0,
    primaryTaskType: 'practice',
    primaryTaskIcon: '/assets/icons/home-study/flag.png',
    primaryTaskKicker: '今日目标',
    primaryTaskTitle: `完成今日 ${TODAY_GOAL_TOTAL} 道练习`,
    primaryTaskDesc: '先完成一组练习建立节奏，之后再根据结果安排复习。',
    primaryTaskAction: '开始练习',
    studyHubAvailable: false,
    hubTasks: [],
    subjectMastery: [],
    studyPlanConfigured: false,
    planDaysRemaining: 0,
    ...getExamCountdownSnapshot(),
    planPhaseLabel: '',
    planTargetDateText: '',
    planTodayText: '尚未设置长期计划',
    planWeeklyText: '',
    planProgressPercent: 0,
    planPrimaryText: '设置目标日期后生成每日配比',

    dailyBoostText: '完成今日目标后，可点亮坚持徽章',
    missionText: '完成一组练习，点亮今日目标',
  },

  /* 实例状态 — 不通过 setData 写入 */
  _authed: false,
  _alive: false,
  _visible: false,
  _showSeq: 0,
  _growthSeq: 0,
  _profileSaveSeq: 0,
  _hasGrowthSnapshot: false,
  _growthTargets: { streakDays: 0, todayGoalDone: 0, levelProgress: 0 },
  _lastDashboardSubjectStats: [],
  _animTimer: null,
  _profileAutoSaveTimer: null,
  _profileSavedHintTimer: null,
  _profileDraftVersion: 0,
  _profileNicknameDraftRaw: '',
  _examRoutePending: false,
  _resumeAttempted: false,
  _notificationSeq: 0,
  _notificationOwner: '',
  _notificationBellTimer: null,
  _notificationNavigating: false,
  _bellAnimatedShowSeq: 0,
  onLoad() {
    this._alive = true
    this.setData({ guestMode: !auth.isLoggedIn(), showLoginGuide: false })
    this.measureNavigation()
    this.detectRuntime()
  },

  async onShow() {
    this._alive = true
    this._visible = true
    this._examRoutePending = false
    this._notificationNavigating = false
    // chooseAvatar opens native UI and can trigger onShow again.
    // Never setData/sync while the profile sheet is open.
    if (this.data.showProfileSheet) return
    this._refreshExamCountdown()
    this._dismissLoginGuide()
    const showSeq = ++this._showSeq
    await this._validateHomeSession()
    if (!this._alive || !this._visible || showSeq !== this._showSeq) return
    this._resumeNumberReveal()
    this._applyHomeBasePatch()
    if (this._authed) this._maybeResumeColdLaunch()
    if (!this._authed) return
    const refreshAfterReview = this._takeReviewGrowthRefresh()
    await Promise.all([
      this._syncHomeUser(showSeq),
      this.loadGrowthSnapshot(showSeq, { refreshAfterReview }),
      this._refreshHomeNotifications(showSeq),
    ])
  },

  _applyHomeBasePatch() {
    const localUser = this._authed ? (auth.getUser() || {}) : {}
    const basePatch = {
      user: localUser,
      profileAvatarUrl: userAvatar(localUser),
      displayName: this.getDisplayName(localUser),
      userInitial: this.getUserInitial(localUser),
      greeting: this.getGreeting(),
      dateStr: this.getDateStr(),
    }
    if (!this._authed || !this._hasGrowthSnapshot) {
      Object.assign(basePatch, {
        _animStreakDays: 0,
        _animGoalDone: 0,
        _animLevelProgress: 0,
        ...this.getGrowthFallback(),
      })
    }
    if (!this._authed) Object.assign(basePatch, this._guestBasePatch())
    else basePatch.guestMode = false
    this.setData(basePatch)
    if (!this._authed) this._clearHomeNotifications()
    this._syncLoginGuide()
  },

  async _syncHomeUser(showSeq) {
    try {
      const syncedUser = await auth.syncCurrentUser()
      if (!this._alive || !this._visible || showSeq !== this._showSeq) return
      if (syncedUser && JSON.stringify(syncedUser) !== JSON.stringify(this.data.user)) {
        this.setData({
          user: syncedUser,
          profileAvatarUrl: userAvatar(syncedUser),
          displayName: this.getDisplayName(syncedUser),
          userInitial: this.getUserInitial(syncedUser),
        })
      }
    } catch (e) {
      // Profile/permission sync is helpful but must not block the home dashboard.
      // A transient /users/me failure should still allow growth data to load.
      console.error('同步用户权限失败', e)
      if (!this._alive || !this._visible || showSeq !== this._showSeq) return
      this._authed = auth.isLoggedIn()
      if (!this._authed) {
        this._growthSeq++
        this._applyHomeBasePatch()
      }
    }
  },

  _getProfileNickname(user) {
    const profile = user || {}
    const value = profile.nickname || profile.nickName || profile.name || ''
    return this._normalizeProfileNickname(value)
  },

  _getProfileAvatar(user) {
    const profile = user || {}
    return String(profile.avatar_url || profile.avatarUrl || profile.avatar || '').trim()
  },

  async openProfileSheet() {
    this._dismissLoginGuide()
    if (!this._authed || !auth.isLoggedIn()) {
      this.openLoginFromHome()
      return
    }

    // 头像和 nickname input 都属于微信隐私能力。项目自己的协议勾选只记录
    // 业务侧同意状态，并不会自动完成微信宿主侧的隐私授权。尤其是
    // input[type=nickname] 本身不会可靠触发隐私授权弹窗，因此必须在
    // 用户主动进入资料设置时先完成一次宿主授权预检。
    const privacyReady = await this._ensureWechatProfilePrivacyAuthorized()
    if (!privacyReady || !this._alive) return

    const currentUser = this.data.user || {}
    const user = Object.keys(currentUser).length ? currentUser : (auth.getUser() || {})
    clearTimeout(this._profileAutoSaveTimer)
    clearTimeout(this._profileSavedHintTimer)
    this._profileAutoSaveTimer = null
    this._profileSavedHintTimer = null
    this._profileNicknameDraftRaw = ''
    this._prepareProfileSheet(user)
  },

  _ensureWechatProfilePrivacyAuthorized() {
    if (this.data.isDevtools || typeof wx.requirePrivacyAuthorize !== 'function') {
      return Promise.resolve(true)
    }
    return new Promise((resolve) => {
      let settled = false
      const finish = (value) => {
        if (settled) return
        settled = true
        resolve(!!value)
      }
      const requireAuthorization = () => this._requireWechatPrivacyAuthorization(finish)
      this._checkWechatPrivacySetting(requireAuthorization, finish)
    })
  },

  _requireWechatPrivacyAuthorization(finish) {
    try {
      wx.requirePrivacyAuthorize({
        success: () => finish(true),
        fail: (error) => this._handleWechatPrivacyFailure(error, finish),
      })
    } catch (error) {
      console.warn('[PROFILE_PRIVACY] requirePrivacyAuthorize unavailable', error)
      finish(true)
    }
  },

  _handleWechatPrivacyFailure(error, finish) {
    const message = String((error && (error.errMsg || error.message)) || '')
    if (!/cancel|deny|refuse|disagree/i.test(message)) {
      console.warn('[PROFILE_PRIVACY] requirePrivacyAuthorize failed', error)
    }
    wx.showToast({
      title: /scope is not declared|privacy agreement/i.test(message)
        ? '请先在小程序隐私保护指引中声明头像昵称用途'
        : '同意隐私保护指引后才能设置头像昵称',
      icon: 'none',
      duration: 2600,
    })
    finish(false)
  },

  _checkWechatPrivacySetting(requireAuthorization, finish) {
    if (typeof wx.getPrivacySetting !== 'function') {
      requireAuthorization()
      return
    }
    try {
      wx.getPrivacySetting({
        success: (result) => {
          if (result && result.needAuthorization) requireAuthorization()
          else finish(true)
        },
        fail: () => requireAuthorization(),
      })
    } catch (_) {
      requireAuthorization()
    }
  },

  closeProfileSheet() {
    if (this.data.profileSaving || this.data.profileBindingBusy) return
    clearTimeout(this._profileAutoSaveTimer)
    clearTimeout(this._profileSavedHintTimer)
    this._profileAutoSaveTimer = null
    this._profileSavedHintTimer = null
    try { wx.hideKeyboard && wx.hideKeyboard() } catch (_) {}
    this.setData({ showProfileSheet: false, profileAvatarPath: '', profileSaveState: '' })
  },

  noop() {},

  detectRuntime() {
    let platform = ''
    try {
      const info = wx.getDeviceInfo ? (wx.getDeviceInfo() || {}) : {}
      platform = String(info.platform || '').toLowerCase()
    } catch (_) {}
    this.setData({ isDevtools: platform === 'devtools' })
  },

  _isNativeCancel(error) {
    const message = String((error && (error.errMsg || error.message)) || '')
    return /cancel/i.test(message)
  },

  _normalizeProfileNickname(value) {
    return String(value || '').trim().replace(/\s+/g, ' ')
  },

  _scheduleProfileSaveIfReady(field = '') {
    if (this.data.profileSaving || !this._alive || !this.data.showProfileSheet) return
    const nickname = this._normalizeProfileNickname(this.data.profileNickname)
    const currentNickname = this._getProfileNickname(this.data.user)
    const storedAvatar = this._getProfileAvatar(this.data.user)
    const hasAvatar = !!(this.data.profileAvatarPath || this.data.profileAvatarPreview || storedAvatar)
    const nicknameChanged = nickname !== currentNickname
    const avatarChanged = !!this.data.profileAvatarPath

    if (!nickname || !hasAvatar) {
      if (this.data.profileSaveState !== 'editing') this.setData({ profileSaveState: '' })
      return
    }
    // 已有完整资料时，只有真正发生字段变化才提交。避免点击已有昵称后
    // native nickname picker 触发 blur，导致用旧值自动保存并关闭/打断编辑。
    if (field === 'nickname' && !nicknameChanged) {
      this.setData({ profileSaveState: '' })
      return
    }
    if (field === 'avatar' && !avatarChanged) return
    if (!nicknameChanged && !avatarChanged) return

    clearTimeout(this._profileAutoSaveTimer)
    this.setData({ profileSaveState: 'pending' })
    this._profileAutoSaveTimer = setTimeout(() => {
      this._profileAutoSaveTimer = null
      if (this._alive && this.data.showProfileSheet) this.saveProfile()
    }, 260)
  },

  _applyProfileAvatar(avatarPath) {
    if (!avatarPath) return
    clearTimeout(this._profileSavedHintTimer)
    this._profileSavedHintTimer = null
    this._profileDraftVersion++
    this.setData({
      profileAvatarPreview: avatarPath,
      profileAvatarPath: avatarPath,
      profileSaveState: 'pending',
    }, () => this._scheduleProfileSaveIfReady('avatar'))
  },

  _chooseMediaFromAlbum() {
    return new Promise((resolve, reject) => {
      if (typeof wx.chooseMedia !== 'function') {
        reject(new Error('wx.chooseMedia unavailable'))
        return
      }
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['album'],
        sizeType: ['compressed'],
        success: (res) => {
          const file = res && Array.isArray(res.tempFiles) ? res.tempFiles[0] : null
          const path = file && (file.tempFilePath || file.path)
          path ? resolve(path) : reject(new Error('chooseMedia returned no image path'))
        },
        fail: reject,
      })
    })
  },

  _chooseImageFromAlbum() {
    return new Promise((resolve, reject) => {
      if (typeof wx.chooseImage !== 'function') {
        reject(new Error('wx.chooseImage unavailable'))
        return
      }
      wx.chooseImage({
        count: 1,
        sourceType: ['album'],
        sizeType: ['compressed'],
        success: (res) => {
          const paths = res && Array.isArray(res.tempFilePaths) ? res.tempFilePaths : []
          paths[0] ? resolve(paths[0]) : reject(new Error('chooseImage returned no image path'))
        },
        fail: reject,
      })
    })
  },

  async chooseProfileAvatar() {
    // chooseAvatar 是“微信头像选择”开放能力，并不等价于系统相册。
    // 这里的交互目标是点击头像后直接进入真机相册，因此改用 chooseMedia，
    // 并用 chooseImage 兼容旧客户端。整个原生选择过程中不 setData，避免打断手势链。
    if (this._profileAvatarPickerActive || !this._alive) return
    this._profileAvatarPickerActive = true

    try {
      let avatarPath = ''
      let firstError = null

      try {
        avatarPath = await this._chooseMediaFromAlbum()
      } catch (error) {
        if (this._isNativeCancel(error)) return
        firstError = error
        console.warn('[PROFILE_AVATAR] chooseMedia failed, fallback to chooseImage', error)
      }

      if (!avatarPath) {
        try {
          avatarPath = await this._chooseImageFromAlbum()
        } catch (error) {
          if (this._isNativeCancel(error)) return
          console.warn('[PROFILE_AVATAR] chooseImage failed', error)
          throw firstError || error
        }
      }

      if (!this._alive || !avatarPath) return
      this._applyProfileAvatar(avatarPath)
    } catch (error) {
      const message = String((error && (error.errMsg || error.message)) || '')
      console.warn('[PROFILE_AVATAR] album picker failed', error)
      wx.showToast({
        title: /auth|authorize|permission|privacy|scope/i.test(message)
          ? '请允许访问相册后再试'
          : '无法打开相册，请稍后重试',
        icon: 'none',
        duration: 2200,
      })
    } finally {
      this._profileAvatarPickerActive = false
    }
  },

  // Native nickname input must stay as close as possible to WeChat's documented
  // implementation. Do not setData on focus/keyboard/input; rebuilding a controlled
  // nickname input while the IME is attaching can make the host-app nickname chip
  // disappear on some real devices.
  onProfileNicknameInput(e) {
    const detail = (e && e.detail) || {}
    this._profileNicknameDirty = true
    this._profileNicknameDraftRaw = Array.from(String(detail.value || '')).slice(0, 20).join('')
    this.setData({ profileNicknameCount: Array.from(this._profileNicknameDraftRaw).length })
    return this._profileNicknameDraftRaw
  },

  _commitProfileNicknameCandidate(rawValue, { scheduleSave = true } = {}) {
    const value = this._normalizeProfileNickname(rawValue)
    if (!value) return false

    this._profileNicknameDirty = false
    const previousDraft = this._normalizeProfileNickname(this.data.profileNickname)
    if (value !== previousDraft) this._profileDraftVersion++

    clearTimeout(this._profileSavedHintTimer)
    this._profileSavedHintTimer = null
    this._profileNicknameDraftRaw = ''
    this.setData({
      profileNickname: value, profileNicknameCount: Array.from(value).length,
      profileSaveState: value !== this._getProfileNickname(this.data.user) ? 'pending' : '',
    }, () => {
      if (scheduleSave) this._scheduleProfileSaveIfReady('nickname')
    })
    return true
  },

  onProfileNicknameChange(e) {
    const detail = (e && e.detail) || {}
    if (typeof detail.value !== 'string') return
    this._commitProfileNicknameCandidate(detail.value)
  },

  onProfileNicknameConfirm(e) {
    const detail = (e && e.detail) || {}
    const rawValue = typeof detail.value === 'string' && detail.value
      ? detail.value
      : this._profileNicknameDraftRaw
    this._commitProfileNicknameCandidate(rawValue)
    try { wx.hideKeyboard && wx.hideKeyboard() } catch (_) {}
  },

  onProfileNicknameBlur(e) {
    this.setData({ profileNicknameFocus: false })
    const detail = (e && e.detail) || {}
    const rawValue = typeof detail.value === 'string' && detail.value
      ? detail.value
      : this._profileNicknameDraftRaw
    this._commitProfileNicknameCandidate(rawValue)
    this._profileNicknameDraftRaw = ''
  },

  async saveProfile() {
    if (!this._alive) return
    if (this.data.profileSaving || this.data.profileBindingBusy) return
    clearTimeout(this._profileAutoSaveTimer)
    clearTimeout(this._profileSavedHintTimer)
    this._profileAutoSaveTimer = null
    this._profileSavedHintTimer = null
    const nickname = this._normalizeProfileNickname(this.data.profileNickname)
    const avatarPath = this.data.profileAvatarPath || ''
    const currentNickname = this._getProfileNickname(this.data.user)
    const nicknameChanged = nickname !== currentNickname
    const avatarChanged = !!avatarPath
    if (!nickname) {
      wx.showToast({ title: '请填写昵称', icon: 'none' })
      return
    }
    if (!nicknameChanged && !avatarChanged) {
      this.setData({ profileSaveState: '' })
      return
    }
    const saveSeq = ++this._profileSaveSeq
    const draftVersionAtStart = this._profileDraftVersion
    this.setData({ profileSaving: true, profileSaveState: 'saving' })
    try {
      const updatedUser = await auth.updateProfile({ nickname, avatarPath })
      if (!this._alive || saveSeq !== this._profileSaveSeq) return
      this._applySavedProfile(updatedUser, nickname, avatarPath, draftVersionAtStart)
    } catch (e) {
      if (!this._alive || saveSeq !== this._profileSaveSeq) return
      this.setData({ profileSaveState: 'error' })
      const message = e && e.message ? e.message : '保存失败，请稍后重试'
      wx.showToast({ title: message, icon: 'none' })
    } finally {
      this._finalizeProfileSave(saveSeq, draftVersionAtStart)
    }
  },

  _applySavedProfile(updatedUser, nickname, avatarPath, draftVersionAtStart) {
    // 保存期间用户仍可重新选头像/改昵称。只清掉本次真正提交的草稿；
    // 若期间已有更新，则保留最新本地草稿并在 finally 后自动续传。
    const latestAvatarPath = this.data.profileAvatarPath || ''
    const latestNickname = this._normalizeProfileNickname(this.data.profileNickname)
    const avatarChangedDuringSave = latestAvatarPath && latestAvatarPath !== avatarPath
    const nicknameChangedDuringSave = latestNickname !== nickname
    const hasNewerDraft = this._profileDraftVersion !== draftVersionAtStart && (avatarChangedDuringSave || nicknameChangedDuringSave)
    const serverAvatar = this._getProfileAvatar(updatedUser)
    const serverNickname = this._getProfileNickname(updatedUser) || nickname
    this.setData({
      user: updatedUser,
      profileAvatarUrl: userAvatar(updatedUser),
      displayName: this.getDisplayName(updatedUser),
      userInitial: this.getUserInitial(updatedUser),
      profileNickname: nicknameChangedDuringSave ? this.data.profileNickname : serverNickname,
      profileAvatarPreview: avatarChangedDuringSave ? this.data.profileAvatarPreview : (serverAvatar || this.data.profileAvatarPreview || ''),
      profileAvatarPath: avatarChangedDuringSave ? latestAvatarPath : '',
      profileSaveState: hasNewerDraft ? 'pending' : 'saved',
    })
    if (!hasNewerDraft) {
      this._profileSavedHintTimer = setTimeout(() => {
        this._profileSavedHintTimer = null
        if (this._alive && this.data.showProfileSheet && !this.data.profileSaving) {
          this.setData({ profileSaveState: '' })
        }
      }, 1500)
    }
  },

  _finalizeProfileSave(saveSeq, draftVersionAtStart) {
    if (!this._alive || saveSeq !== this._profileSaveSeq) return
    this.setData({ profileSaving: false }, () => {
      if (!this._alive || !this.data.showProfileSheet) return
      if (this._profileDraftVersion !== draftVersionAtStart) {
        clearTimeout(this._profileAutoSaveTimer)
        this._profileAutoSaveTimer = setTimeout(() => {
          this._profileAutoSaveTimer = null
          this._scheduleProfileSaveIfReady()
        }, 120)
      }
    })
  },

  measureNavigation(callback) {
    let statusBarHeight = 20
    let windowWidth = 375
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : {}
      statusBarHeight = Number(info.statusBarHeight || 20)
      windowWidth = Number(info.windowWidth || info.screenWidth || 375)
    } catch (_) {}

    let menu = null
    try {
      menu = wx.getMenuButtonBoundingClientRect && wx.getMenuButtonBoundingClientRect()
    } catch (_) {}

    const menuTop = menu && menu.top ? Number(menu.top) : statusBarHeight + 6
    const menuHeight = menu && menu.height ? Number(menu.height) : 32
    const menuLeft = menu && menu.left ? Number(menu.left) : windowWidth - 100
    const verticalGap = Math.max(4, menuTop - statusBarHeight)
    const navContentHeight = Math.max(44, menuHeight + verticalGap * 2)
    const navHeight = statusBarHeight + navContentHeight + 48
    const navRightPadding = Math.max(100, windowWidth - menuLeft + 12)
    let fontScale = 1
    try {
      const info = wx.getAppBaseInfo ? wx.getAppBaseInfo() : {}
      const fontSize = Number(info.fontSizeSetting)
      if (Number.isFinite(fontSize) && fontSize > 16) fontScale = fontSize / 16
    } catch (_) {}
    const brandTextWidth = windowWidth - navRightPadding - 16 - 36 - 10
    const navBrandFontSize = Math.max(12, Math.min(18, Math.floor(brandTextWidth / (6.2 * fontScale))))
    const compactFontScale = 1.05
    const headerFixedWidth = 182
    const headerTextWidth = 185
    const compactHeaderActions = fontScale > compactFontScale && windowWidth < headerFixedWidth + headerTextWidth * fontScale
    const rpx = windowWidth / 750
    const headerGradientFadeStart = Math.max(0, navHeight - Math.round(72 * rpx))
    const headerGradientFadeMid = navHeight + Math.round(60 * rpx)
    const headerGradientEnd = navHeight + Math.round(504 * rpx)

    this.setData({
      statusBarHeight,
      navContentHeight,
      navHeight,
      navRightPadding,
      navBrandFontSize,
      compactHeaderActions,
      headerGradientFadeStart,
      headerGradientFadeMid,
      headerGradientEnd,
    }, callback)
  },

  startPrimaryTask(event) {
    if (!this._authed) {
      this.startGuestTrial(event)
      return
    }
    // The strategy can promote a different task from the server's first recommendation.
    const { primaryTaskRoute, primaryTaskParams, primaryTaskType } = this.data
    if (primaryTaskRoute === 'pomodoro') {
      const params = primaryTaskParams || {}
      const query = Object.keys(params)
        .filter(key => params[key] !== undefined && params[key] !== null && params[key] !== '')
        .map(key => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key]))}`)
        .join('&')
      pageNavigation.open(this, event, '/pages/pomodoro/pomodoro' + (query ? '?' + query : ''))
      return
    }
    if (primaryTaskRoute) {
      this._openHubRoute(primaryTaskRoute, primaryTaskParams, event, this.data.primaryTaskTitle)
      return
    }
    if (primaryTaskType === 'review') {
      this.goReview(event)
      return
    }
    this._openHubRoute('practice', {}, event, this.data.primaryTaskTitle || '刷题')
  },

  openHubTask(e) {
    const key = e && e.currentTarget && e.currentTarget.dataset
      ? String(e.currentTarget.dataset.taskKey || '')
      : ''
    if (!key) return
    const task = this.data.hubTasks.find(item => String(item.key) === key)
    if (task) this._openHubRoute(task.route, task.routeParams, e, task.title)
  },

  _openHubRoute(route, rawParams, event, title) {
    if (!this._authed) {
      this.startGuestTrial(event)
      return
    }
    if (route === 'review_today') {
      this.goReview(event)
      return
    }
    if (route !== 'practice') return
    const routeParams = rawParams && typeof rawParams === 'object' ? rawParams : {}
    const params = { ...routeParams, autostart: 1, direct: 1,
      source: routeParams.source || 'home', return_to: '/pages/home/home' }
    const query = Object.keys(params)
      .filter(key => params[key] !== undefined && params[key] !== null && params[key] !== '')
      .map(key => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key]))}`)
      .join('&')
    pageNavigation.open(this, event, `/subpackages/study/practice/practice${query ? '?' + query : ''}`, {
      motionTitle: title || '刷题',
    })
  },

  startRandom(event) {
    if (!this._authed) {
      this.startGuestTrial(event)
      return
    }
    pageNavigation.open(this, event, '/subpackages/study/practice/practice', { motionTitle: '随机练习' })
  },
  goWrongBook(event) {
    pageNavigation.open(this, event, `/subpackages/study/wrong-book/wrong-book${this.data.guestMode ? '?guest=1' : ''}`)
  },
  goReview(event) {
    pageNavigation.open(this, event, `/subpackages/study/review-today/review-today${this.data.guestMode ? '?guest=1' : ''}`)
  },
  goDashboard(event) {
    pageNavigation.open(this, event, `/pages/dashboard/dashboard${this.data.guestMode ? '?guest=1' : ''}`)
  },
  goPomodoro(event) {
    pageNavigation.open(this, event, `/pages/pomodoro/pomodoro${this.data.guestMode ? '?guest=1' : ''}`)
  },
  goFormulas(event) { pageNavigation.open(this, event, '/subpackages/formulas/library/index') },
  goExams() {
    if (this.data.guestMode) return
    if (!this._requireLogin('真题套卷会保存答题记录，登录后即可开始。')) return
    if (this._examRoutePending) return
    this._examRoutePending = true
    const navigate = () => this._navigateToExams()
    // Home may already be preloading the exam package via preloadRule. Calling
    // loadSubpackage here safely joins/waits for that load, so page creation does
    // not race the package injection. It also keeps rapid taps from creating two
    // competing webviews, which can surface as routeDone/webviewId warnings.
    if (typeof wx.loadSubpackage !== 'function') {
      navigate()
      return
    }
    try {
      wx.loadSubpackage({
        name: 'exam',
        success: navigate,
        fail: (error) => {
          console.warn('[EXAM_ROUTE] subpackage preload failed; falling back to navigateTo', error && (error.errMsg || error.message || error))
          navigate()
        },
      })
    } catch (error) {
      console.warn('[EXAM_ROUTE] loadSubpackage unavailable; falling back to navigateTo', error && (error.errMsg || error.message || error))
      navigate()
    }
  },

  _navigateToExams() {
    if (this._examNavigated) return
    if (!this._alive || !this._visible) {
      this._examRoutePending = false
      return
    }
    this._examNavigated = true
    pageNavigation.open(this, null, '/subpackages/exam/paper-list/index', {
      fail: (error) => {
        this._examRoutePending = false
        this._examNavigated = false
        console.warn('[EXAM_ROUTE] navigateTo failed', error && (error.errMsg || error.message || error))
      },
      complete: () => {
        // navigateTo success will hide Home. If routing fails while Home stays visible,
        // release the guard after the framework has finished the current route turn.
        setTimeout(() => {
          if (this._alive && this._visible) {
            this._examRoutePending = false
            this._examNavigated = false
          }
        }, 300)
      },
    })
  },
  openMasterySubject(event) {
    if (this.data.guestMode) return
    if (!this._requireLogin('知识点掌握度来自你的学习记录，登录后即可查看。')) return
    const subjectId = Number(event && event.currentTarget && event.currentTarget.dataset.subjectId)
    if (!subjectId) return
    pageNavigation.open(this, event, `/subpackages/knowledge/knowledge-subject/index?subject_id=${subjectId}`)
  },

  onHide() {
    this._visible = false
    this._clearExamCountdown()
    this._pauseHomeNotifications()
    this._pauseLoginGuide()
    this._showSeq++
    this._growthSeq++
    clearGrowthLifecycleTimers(this)

    // 系统头像面板、相册或其他原生 UI 都可能触发页面 hide。
    // 保留输入草稿，不在原生开放能力回调前重建节点。
  },

  onUnload() {
    this._alive = false
    this._visible = false
    this._clearExamCountdown()
    this._disposeHomeNotifications()
    this._pauseLoginGuide()
    this._showSeq++
    this._growthSeq++
    this._profileSaveSeq++
    clearGrowthLifecycleTimers(this)
    clearTimeout(this._profileAutoSaveTimer)
    clearTimeout(this._profileSavedHintTimer)
    this._profileAutoSaveTimer = null
    this._profileSavedHintTimer = null
  },
})
