Component({
  properties: {
    value: Number,
    items: Array,
    ticks: Array,
    pointerLeft: Number,
    disabled: Boolean,
  },
  methods: {
    onTouchStart(event) {
      this._gesture = null
      this._suppressTapUntil = 0
      if (this.data.disabled || event.touches.length !== 1) return
      const touch = event.touches[0]
      this._gesture = { x: touch.clientX, y: touch.clientY, value: this.data.value, axis: '' }
    },
    onTouchMove(event) {
      const gesture = this._gesture
      if (!gesture) return
      if (event.touches.length !== 1 || this.data.disabled) return this.onTouchCancel()
      if (gesture.axis) return
      const dx = Math.abs(event.touches[0].clientX - gesture.x)
      const dy = Math.abs(event.touches[0].clientY - gesture.y)
      if (Math.max(dx, dy) < 10) return
      if (dy >= dx) gesture.axis = 'vertical'
      else if (dx > dy * 1.35) gesture.axis = 'horizontal'
    },
    onTouchEnd(event) {
      const gesture = this._gesture
      this._gesture = null
      if (!gesture || this.data.disabled || gesture.value !== this.data.value ||
          gesture.axis === 'vertical' || event.changedTouches.length !== 1 || event.touches.length) return
      const dx = event.changedTouches[0].clientX - gesture.x
      const dy = event.changedTouches[0].clientY - gesture.y
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx) < 32 || Math.abs(dx) <= Math.abs(dy) * 1.35) return
      this._suppressTapUntil = Date.now() + 350
      const index = this.data.items.findIndex(item => item.count === gesture.value)
      if (index < 0) return
      // Drag the ruler left to reveal the next (larger) count on its right.
      const next = this.data.items[index + (dx < 0 ? 1 : -1)]
      if (next) this.triggerEvent('change', { count: next.count })
    },
    onTouchCancel() { this._gesture = null },
    onChoose(event) {
      if (this.data.disabled || Date.now() < this._suppressTapUntil) return
      const count = Number(event.currentTarget.dataset.count)
      if (count !== this.data.value && this.data.items.some(item => item.count === count)) {
        this.triggerEvent('change', { count })
      }
    },
  },
})
