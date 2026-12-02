Component({
  properties: {
    open: { type: Boolean, value: false, observer() { this.syncVisibility() } },
    layoutKey: { type: String, value: '', observer() {
      wx.nextTick(() => {
        if (this._attached && !this._hidden && this.properties.open && this.data.height !== 'auto') {
          this.syncVisibility()
        }
      })
    } },
  },
  data: { rendered: false, height: '0px', duration: 0 },
  lifetimes: {
    attached() {
      this._attached = true
      this._sequence = 0
      if (this.properties.open) this.setData({ rendered: true, height: 'auto', duration: 0 })
      else this.syncVisibility()
    },
    detached() { this._attached = false; this._sequence++; this.clearTimer() },
  },
  pageLifetimes: {
    hide() {
      this._hidden = true
      this._sequence++
      this.clearTimer()
      this.setData({ rendered: false, height: '0px', duration: 0 })
    },
    show() { this._hidden = false; this.syncVisibility() },
    resize() { if (this.properties.open) this.syncVisibility() },
  },
  methods: {
    clearTimer() { clearTimeout(this._settleTimer); this._settleTimer = null },
    syncVisibility() {
      if (!this._attached || this._hidden) return
      const sequence = ++this._sequence
      this.clearTimer()
      if (!this.properties.open && !this.data.rendered) return
      if (!this.data.rendered) {
        this.setData({ rendered: true, height: '0px', duration: 0 }, () => {
          wx.nextTick(() => this.measure(sequence))
        })
      } else this.measure(sequence)
    },
    measure(sequence) {
      if (!this._attached || sequence !== this._sequence) return
      const query = this.createSelectorQuery()
      query.select('.disclosure-frame').boundingClientRect()
      query.select('.disclosure-body').boundingClientRect()
      query.exec(rows => {
        if (!this._attached || sequence !== this._sequence) return
        const frame = rows && rows[0], body = rows && rows[1]
        if (!frame || !body || !Number.isFinite(body.height) || !Number.isFinite(frame.height)) {
          this.finish(sequence)
          return
        }
        const target = this.properties.open ? Math.max(0, body.height) : 0
        if (this.data.height !== 'auto' && this.data.duration > 0) {
          this.animateTo(sequence, target)
        } else {
          this.setData({ height: Math.max(0, frame.height) + 'px', duration: 0 }, () => {
            wx.nextTick(() => this.animateTo(sequence, target))
          })
        }
      })
    },
    animateTo(sequence, target) {
      if (!this._attached || sequence !== this._sequence) return
      const duration = this.properties.open ? 300 : 240
      this.setData({ height: target + 'px', duration })
      this._settleTimer = setTimeout(() => this.finish(sequence), duration + 40)
    },
    finish(sequence) {
      if (!this._attached || sequence !== this._sequence) return
      this.clearTimer()
      this.setData(this.properties.open
        ? { height: 'auto', duration: 0 }
        : { rendered: false, height: '0px', duration: 0 })
    },
  },
})
