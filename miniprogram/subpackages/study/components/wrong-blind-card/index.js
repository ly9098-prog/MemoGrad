const flip = getApp().getRecallFlip()
const { buildPrompt, formatAnswer, choiceFeedback } = require('./view')
const { buildAiRichText } = require('../../utils/ai-math-render')
Component({
  options: { multipleSlots: true },
  properties: {
    enabled: { type: Boolean, value: false },
    question: { type: Object, value: null },
    subject: { type: String, value: '' },
    currentIndex: { type: Number, value: 0 },
    totalCount: { type: Number, value: 1 },
    switching: { type: Boolean, value: false },
    contentTransitionClass: { type: String, value: '' },
  },
  data: { prompt: null, answer: null, isFlipped: false, flipAngle: 0, scrollTop: 0, resetting: false, answeredGroups: {} },
  observers: {
    'question, enabled': function (question) {
      // A committed new question (including cached navigation) starts unrevealed.
      this._flipGesture = null
      this._flipTapSuppressedUntil = 0
      this._flipBusyUntil = 0
      var revision = this._revision = (this._revision || 0) + 1
      this.setData({ prompt: buildPrompt(question), answer: buildAiRichText(formatAnswer(question && question.answer)),
        isFlipped: false, flipAngle: 0, scrollTop: 1, resetting: true, answeredGroups: {} }, () => {
        if (!this._detached && revision === this._revision) this.setData({ scrollTop: 0 })
      })
      if (question) this.triggerEvent('reveal', { revealed: false, id: question.id })
    },
  },
  lifetimes: { attached() { this._detached = false }, detached() { this._detached = true; this._revision++ } },
  methods: {
    chooseOption(event) {
      const dataset = event.currentTarget.dataset, groupId = String(dataset.group == null ? '' : dataset.group), key = String(dataset.key || '')
      if (!this.data.enabled || this.data.isFlipped || this.data.switching || !this.data.question ||
          this.data.answeredGroups[groupId] || Date.now() < (this._flipTapSuppressedUntil || 0) || Date.now() < (this._flipBusyUntil || 0)) return
      const feedback = choiceFeedback(this.data.question, this.data.prompt, key, groupId)
      if (!feedback) return
      this.setData(Object.assign({}, feedback, { answeredGroups: Object.assign({}, this.data.answeredGroups, { [groupId]: true }) }))
      this.triggerEvent('reveal', { revealed: true, id: this.data.question.id })
    },
    toggleCardFlip() {
      if (!this.data.enabled || !this.data.question || this.data.switching ||
        Date.now() < (this._flipTapSuppressedUntil || 0) || Date.now() < (this._flipBusyUntil || 0)) return
      this._flipBusyUntil = Date.now() + 520
      var patch = flip.nextFlipPatch(this.data)
      this.setData(Object.assign({ resetting: false, scrollTop: this.data.scrollTop === 0 ? 1 : 0 }, patch))
      this.triggerEvent('reveal', { revealed: patch.isFlipped, id: this.data.question.id })
    },
    onCardTouchStart: flip.onCardTouchStart,
    onCardTouchMove: flip.onCardTouchMove,
    onCardTouchEnd: flip.onCardTouchEnd,
    onCardTouchCancel: flip.onCardTouchCancel,
    previewImage(event) {
      var src = event.currentTarget.dataset.src
      if (src) wx.previewImage({ current: src, urls: this.data.prompt.images })
    },
  },
})
