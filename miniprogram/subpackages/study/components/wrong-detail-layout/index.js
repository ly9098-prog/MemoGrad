const { questionHeading } = require('../../utils/question-heading')
const swipe = require('./swipe')
const { getNavigationMetrics } = require('../../../../utils/navigation')
Component({
  options: { multipleSlots: true },
  properties: {
    question: { type: Object, value: null },
      preview: { type: Boolean, value: false },
    diagnosis: { type: Object, value: null },
    mastered: { type: Boolean, value: false },
    blind: { type: Boolean, value: false },
    revealed: { type: Boolean, value: false },
    currentIndex: { type: Number, value: 0 },
    totalCount: { type: Number, value: 1 },
    switching: { type: Boolean, value: false },
    contentTransitionClass: { type: String, value: '' },
  },
  data: {
    heading: { title: '', typeLabel: '' }, activeTab: 'question', visitedTabs: { question: true }, pendingTab: '',
    blindDots: [], navHeight: 88,
    tabs: [{ key: 'review', label: '复盘', icon: '/assets/icons/home-actions/sparkles.svg' },
      { key: 'question', label: '原题', icon: '/assets/icons/wrong-detail/file-text.svg' },
      { key: 'ask', label: '追问', icon: '/assets/icons/wrong-detail/message-square.svg' }],
  },
  pageLifetimes: { resize() { this.measureNavigation() } },
  lifetimes: {
    attached() { this.measureNavigation() },
    detached() { this._tabSwitchSeq = (this._tabSwitchSeq || 0) + 1; this._questionSwipe = null },
  },
  observers: {
    'currentIndex, totalCount': function (index, total) {
      const count = Math.max(1, Math.floor(Number(total) || 1))
      const current = Math.max(0, Math.min(count - 1, Math.floor(Number(index) || 0)))
      const start = Math.max(0, Math.min(current - 2, count - 5))
      this.setData({ blindDots: Array.from({ length: Math.min(5, count) }, (_, offset) => ({ index: start + offset })) })
    },
    switching(locked) {
      if (locked && this.data.pendingTab) {
        this._tabSwitchSeq = (this._tabSwitchSeq || 0) + 1
        this.setData({ pendingTab: '' })
      }
    },
    question(question) {
      const id = question && String(question.id)
      const changed = id !== this._questionId
      this._questionId = id
      if (changed) { this._tabScroll = {}; this._tabSwitchSeq = (this._tabSwitchSeq || 0) + 1; this._questionSwipe = null }
      this.setData(Object.assign({ heading: questionHeading(question) }, changed ? { activeTab: 'question', visitedTabs: { question: true }, pendingTab: '' } : {}))
      if (changed && id && wx.pageScrollTo) wx.pageScrollTo({ scrollTop: 0, duration: 0 })
    },
  },
  methods: {
    measureNavigation() { this.setData({ navHeight: getNavigationMetrics().navHeight }) },
    switchTab(event) {
      this._questionSwipe = null
      const key = event.currentTarget.dataset.tab
      if (this.data.blind || this.data.switching || !this.data.tabs.some(tab => tab.key === key)) return
      const sequence = this._tabSwitchSeq = (this._tabSwitchSeq || 0) + 1
      if (this.data.activeTab === key) { this.setData({ pendingTab: '' }); return }
      this.setData({ pendingTab: key })
      const from = this.data.activeTab, id = this._questionId
      const commit = offset => {
        if (sequence !== this._tabSwitchSeq || id !== this._questionId || this.data.blind || this.data.switching) return
        const scroll = this._tabScroll || (this._tabScroll = {})
        scroll[from] = Number(offset && offset.scrollTop) || 0
        this.setData({ activeTab: key, pendingTab: '', visitedTabs: Object.assign({}, this.data.visitedTabs, { [key]: true }) }, () => {
          if (sequence !== this._tabSwitchSeq || id !== this._questionId || this.data.activeTab !== key) return
          if (wx.pageScrollTo) wx.pageScrollTo({ scrollTop: scroll[key] || 0, duration: 0 })
        })
      }
      if (wx.createSelectorQuery) wx.createSelectorQuery().selectViewport().scrollOffset(commit).exec()
      else commit(null)
    },
    openDiagnosis() {
      if (!this.data.preview && !this.data.switching && (!this.data.blind || this.data.revealed)) this.triggerEvent('diagnosis')
    },
    openMore() { if (!this.data.preview && !this.data.switching) this.triggerEvent('more') },
    onSwipeStart: swipe.onSwipeStart,
    onSwipeMove: swipe.onSwipeMove,
    onSwipeEnd: swipe.onSwipeEnd,
    onSwipeCancel: swipe.onSwipeCancel,
    stepBlind(event) { this.navigate(Number(event.currentTarget.dataset.step) === -1 ? -1 : 1) },
    navigate(step) {
      const index = this.data.currentIndex + step
      if (this.data.switching || index < 0 || index >= this.data.totalCount) return
      this.triggerEvent(step < 0 ? 'prev' : 'next', { index })
    },
  },
})
