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
    deckTurning: false, deckDirection: '',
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
        deckTurning: false, deckDirection: '',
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
    },
    finishDeckTurn() {
      this.clearDeckTimer()
      if (this.data.deckTurning) this.setData({ deckTurning: false, deckDirection: '' })
    },
    onDeckAnimationEnd(event) {
      // Only the card root completes the brief directional transition.
      const name = event.detail && event.detail.animationName
      if (event.currentTarget.dataset.cardRole === 'current' && /^mw-deck-arrive/.test(name || '')) this.finishDeckTurn()
    },
    getVisibleIds() {
      const preview = this.data.previewLists[this.data.activeTab] || []
      const rows = this.data.currentHigh ? [this.data.currentHigh, ...preview] : preview
      return rows.map(item => String(item.id))
    },
    stepHigh(event) {
      const length = this.data.highList.length
      if (length < 2 || this.data.launching || this.data.deckTurning) return
      const direction = Number(event.currentTarget.dataset.direction) === -1 ? -1 : 1
      const highIndex = (this.data.highIndex + direction + length) % length
      this.clearDeckTimer()
      // animationend may be skipped when the WebView is interrupted.
      this._deckTimer = setTimeout(() => this.finishDeckTurn(), 280)
      // Commit once; the opaque card moves just a few pixels without a duplicate layer.
      this.setData({
        highIndex, currentHigh: this.data.highList[highIndex],
        deckTurning: true, deckDirection: direction === 1 ? 'next' : 'prev',
      }, () => this.triggerEvent('visiblechange'))
    },
    switchTab(event) {
      const activeTab = event.currentTarget.dataset.tab
      if (!['recent', 'mastered', 'rest'].includes(activeTab) || activeTab === this.data.activeTab || this.data.launching) return
      this.setData({ activeTab }, () => this.triggerEvent('visiblechange'))
    },
    selectQuestion(event) {
      if (this.data.launching || (event.currentTarget.dataset.deck && this.data.deckTurning)) return
      this.triggerEvent('select', { id: event.currentTarget.dataset.id })
    },
    longPressQuestion(event) {
      if (this.data.launching || (event.currentTarget.dataset.deck && this.data.deckTurning)) return
      this.triggerEvent('questionlongpress', { id: event.currentTarget.dataset.id })
    },
    toggleSelection(event) {
      if (this.data.launching || (event.currentTarget.dataset.deck && this.data.deckTurning)) return
      this.triggerEvent('selectcontrol', { id: event.currentTarget.dataset.id })
    },
    practiceCurrent() {
      if (this.data.launching || this.data.deckTurning || !this.data.currentHigh || this.data.batchMode) return
      this.triggerEvent('practice', { item: this.data.currentHigh })
    },
    practiceAll() {
      if (!this.data.launching && !this.data.batchMode) this.triggerEvent('practice', { all: true })
    },
    viewAll() { this.triggerEvent('viewall', { tab: this.data.activeTab }) },
    selectAll() { this.triggerEvent('selectall') },
  },
})
