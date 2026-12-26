const storage = require('../../../../utils/storage')
const KEY = 'wrong_book_review_mode_v1'
Component({
  properties: { hidden: { type: Boolean, value: false }, compact: { type: Boolean, value: false } },
  data: { mode: 'read' },
  lifetimes: { attached() { this.restoreMode() } },
  pageLifetimes: { show() { this.restoreMode() } },
  methods: {
    restoreMode() {
      var saved = storage.get(KEY)
      this._owner = storage.ownerFingerprint()
      this.setData({ mode: saved && saved.owner === this._owner && saved.mode === 'blind' ? 'blind' : 'read' })
      this.triggerEvent('change', { mode: this.data.mode })
    },
    getMode() {
      if (this._owner !== storage.ownerFingerprint()) this.restoreMode()
      return this.data.mode === 'blind' ? 'blind' : 'read'
    },
    changeMode(event) {
      this.saveMode(event.currentTarget.dataset.mode)
    },
    saveMode(mode) {
      if (mode !== 'read' && mode !== 'blind') return
      this._owner = storage.ownerFingerprint()
      this.setData({ mode })
      storage.set(KEY, { owner: this._owner, mode })
      this.triggerEvent('change', { mode })
    },
  },
})
