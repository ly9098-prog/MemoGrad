Component({
  options: { virtualHost: true },
  externalClasses: ['reader-class'],
  properties: {
    content: { type: null, observer() { this.scheduleMeasure() } },
    animateResize: { type: Boolean, value: false },
    resizeDuration: { type: Number, value: 260 },
  },
  data: { contentHeight: 1, resizeActive: false },
  lifetimes: {
    attached() { this._attached = true; this._revision = 0; this.scheduleMeasure() },
    detached() { this._attached = false; this._revision++; clearTimeout(this._resizeTimer) },
  },
  pageLifetimes: {
    hide() { this._revision++; clearTimeout(this._resizeTimer); this._resizePending = false },
    resize() { this.scheduleMeasure() },
    show() { this.scheduleMeasure() },
  },
  methods: {
    finishResize(event) {
      if (event && event.detail && event.detail.propertyName && event.detail.propertyName !== 'height') return
      if (!this._attached || !this._resizePending) return
      this._resizePending = false
      clearTimeout(this._resizeTimer)
      this.triggerEvent('readerresize', {}, { bubbles: true, composed: true })
    },
    scheduleMeasure() {
      if (!this._attached) return
      const revision = ++this._revision
      wx.nextTick(() => {
        if (!this._attached || revision !== this._revision) return
        this.createSelectorQuery().select('.fit-scroll-content').boundingClientRect().exec(rows => {
          if (!this._attached || revision !== this._revision || !rows[0] || !rows[0].width) return
          const contentHeight = Math.max(1, Math.ceil(rows[0].height))
          if (contentHeight === this.data.contentHeight) return
          clearTimeout(this._resizeTimer)
          this._resizePending = false
          const resizeActive = this.properties.animateResize && this.data.contentHeight > 1
          this.setData({ contentHeight, resizeActive }, () => {
            if (this._attached && revision === this._revision) {
              if (resizeActive) {
                this._resizePending = true
                this._resizeTimer = setTimeout(() => this.finishResize(), this.properties.resizeDuration + 34)
              } else this.triggerEvent('readerresize', {}, { bubbles: true, composed: true })
            }
          })
        })
      })
    },
  },
})
