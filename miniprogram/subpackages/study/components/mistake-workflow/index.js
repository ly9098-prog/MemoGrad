const { buildWorkflow } = require('./view')

Component({
  properties: {
    groups: { type: Array, value: [] },
    batchMode: { type: Boolean, value: false },
    selectedIdMap: { type: Object, value: {} },
    allVisibleSelected: { type: Boolean, value: false },
    launching: { type: Boolean, value: false },
  },
  data: {
    activeTab: 'recent', highIndex: 0, currentHigh: null, highList: [],
    deckTurning: false, deckDirection: '', departingHigh: null, departingIndex: 0,
    previewLists: { recent: [], mastered: [], rest: [] },
    counts: { high: 0, recent: 0, mastered: 0, rest: 0 },
    tabs: [{ key: 'recent', label: '新增' }, { key: 'mastered', label: '已掌握' }, { key: 'rest', label: '其余' }],
  },
  observers: {
    groups(groups) {
      this.clearDeckTimer()
      const model = buildWorkflow(groups)
      const currentId = this.data.currentHigh && this.data.currentHigh.id
      const retained = model.lists.high.findIndex(item => String(item.id) === String(currentId))
      const highIndex = retained >= 0 ? retained : 0
      this._lists = model.lists
      this.setData({
        counts: model.counts, highList: model.lists.high, highIndex,
        currentHigh: model.lists.high[highIndex] || null,
        deckTurning: false, deckDirection: '', departingHigh: null,
        previewLists: { recent: model.lists.recent.slice(0, 3), mastered: model.lists.mastered.slice(0, 3), rest: model.lists.rest.slice(0, 3) },
      }, () => this.triggerEvent('visiblechange'))
    },
  },
  lifetimes: {
    detached() { this.clearDeckTimer() },
  },
  pageLifetimes: {
    hide() { this.finishDeckTurn() },
  },
  methods: {
    clearDeckTimer() {
      clearTimeout(this._deckTimer)
      this._deckTimer = null
      this._deckGesture = null
    },
    finishDeckTurn() {
      this.clearDeckTimer()
      if (this.data.deckTurning) this.setData({ deckTurning: false, deckDirection: '', departingHigh: null })
    },
    onDeckAnimationEnd(event) {
      // Departing/rear layers must never unlock the current card early.
      const name = event.detail && event.detail.animationName
      if (event.currentTarget.dataset.cardRole === 'current' && /^mw-deck-arrive/.test(name || '')) this.finishDeckTurn()
    },
    getVisibleIds() {
      const preview = this.data.previewLists[this.data.activeTab] || []
      const rows = this.data.currentHigh ? [this.data.currentHigh, ...preview] : preview
      return rows.map(item => String(item.id))
    },
    getNavigationGroup(id) {
      const matches = item => String(item.id) === String(id)
      if (this.data.highList.some(matches)) return 'high_frequency'
      if (!(this.data.previewLists[this.data.activeTab] || []).some(matches)) return ''
      return { recent: 'recent_added', mastered: 'mastered', rest: 'rest' }[this.data.activeTab]
    },
    stepHigh(event) {
      const length = this.data.highList.length
      if (length < 2 || this.data.launching || this.data.deckTurning) return
      const direction = Number(event.currentTarget.dataset.direction) === -1 ? -1 : 1
      const highIndex = (this.data.highIndex + direction + length) % length
      this.clearDeckTimer()
      // Allow the setData bridge a frame margin; animationend normally ends
      // the 280ms motion, while this fallback handles interrupted WebViews.
      this._deckTimer = setTimeout(() => this.finishDeckTurn(), 360)
      // Keep the outgoing face while the new face and rear layers advance together.
      this.setData({
        departingHigh: this.data.currentHigh, departingIndex: this.data.highIndex,
        highIndex, currentHigh: this.data.highList[highIndex],
        deckTurning: true, deckDirection: direction === 1 ? 'next' : 'prev',
      }, () => this.triggerEvent('visiblechange'))
    },
    onDeckTouchStart(event) {
      this._deckGesture = null
      const touches = event.touches || []
      if (this.data.launching || this.data.deckTurning || this.data.highList.length < 2) return
      if (touches.length !== 1) { this._deckGesture = { cancelled: true }; return }
      this._deckGesture = { x: touches[0].clientX, y: touches[0].clientY, at: Date.now(), vertical: false }
    },
    onDeckTouchMove(event) {
      const gesture = this._deckGesture, touches = event.touches || []
      if (!gesture) return
      if (touches.length !== 1) { gesture.cancelled = true; return }
      if (gesture.cancelled) return
      const dx = Math.abs(touches[0].clientX - gesture.x), dy = Math.abs(touches[0].clientY - gesture.y)
      if (dy > 10 && dy >= dx) gesture.vertical = true
      if (dx > 10 || dy > 10) { gesture.moved = true; this._deckTapSuppressedUntil = Date.now() + 500 }
    },
    onDeckTouchEnd(event) {
      const gesture = this._deckGesture, touches = event.changedTouches || []
      if (!gesture) return
      if (gesture.moved || gesture.cancelled) this._deckTapSuppressedUntil = Date.now() + 500
      if (event.touches && event.touches.length) { gesture.cancelled = true; return }
      this._deckGesture = null
      if (gesture.cancelled || gesture.vertical || touches.length !== 1 || Date.now() - gesture.at > 900) return
      const dx = touches[0].clientX - gesture.x, dy = touches[0].clientY - gesture.y
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx) < 56 || Math.abs(dx) <= Math.abs(dy) * 1.35) return
      this._deckTapSuppressedUntil = Date.now() + 500
      this.stepHigh({ currentTarget: { dataset: { direction: dx < 0 ? -1 : 1 } } })
    },
    onDeckTouchCancel() { this._deckGesture = null; this._deckTapSuppressedUntil = Date.now() + 500 },
    switchTab(event) {
      const activeTab = event.currentTarget.dataset.tab
      if (!['recent', 'mastered', 'rest'].includes(activeTab) || activeTab === this.data.activeTab || this.data.launching) return
      this.setData({ activeTab }, () => this.triggerEvent('visiblechange'))
    },
    selectQuestion(event) {
      if (this.data.launching || (event.currentTarget.dataset.deck && (this.data.deckTurning || Date.now() < (this._deckTapSuppressedUntil || 0)))) return
      this.triggerEvent('select', { id: event.currentTarget.dataset.id })
    },
    longPressQuestion(event) {
      if (this.data.launching || (event.currentTarget.dataset.deck && (this.data.deckTurning || Date.now() < (this._deckTapSuppressedUntil || 0)))) return
      this.triggerEvent('questionlongpress', { id: event.currentTarget.dataset.id })
    },
    toggleSelection(event) {
      if (this.data.launching || (event.currentTarget.dataset.deck && (this.data.deckTurning || Date.now() < (this._deckTapSuppressedUntil || 0)))) return
      this.triggerEvent('selectcontrol', { id: event.currentTarget.dataset.id })
    },
    practiceCurrent() {
      if (this.data.launching || this.data.deckTurning || !this.data.currentHigh || this.data.batchMode || Date.now() < (this._deckTapSuppressedUntil || 0)) return
      this.triggerEvent('practice', { item: this.data.currentHigh })
    },
    practiceAll() {
      if (!this.data.launching && !this.data.batchMode) this.triggerEvent('practice', { all: true })
    },
    viewAll() { this.triggerEvent('viewall', { tab: this.data.activeTab }) },
    selectAll() { this.triggerEvent('selectall') },
  },
})
