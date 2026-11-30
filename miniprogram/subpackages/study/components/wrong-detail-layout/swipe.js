// Observe bubbling touches without preventing the reader's native vertical scroll.
function onSwipeStart(event) {
  this._questionSwipe = null
  const touches = event && event.touches || []
  const blocked = event && event.target && event.target.dataset && event.target.dataset.swipeBlock
  if (this.data.switching || touches.length !== 1 || blocked === true || blocked === 'true' || blocked === '1') return
  const touch = touches[0]
  if (!Number.isFinite(touch.clientX) || !Number.isFinite(touch.clientY)) return
  this._questionSwipe = { x: touch.clientX, y: touch.clientY, at: Date.now(),
    id: this._questionId, index: this.data.currentIndex, tab: this.data.activeTab, axis: '' }
}

function onSwipeMove(event) {
  const gesture = this._questionSwipe
  const touches = event && event.touches || []
  if (!gesture) return
  if (touches.length !== 1) { this._questionSwipe = null; return }
  if (gesture.axis) return
  const dx = Math.abs(touches[0].clientX - gesture.x), dy = Math.abs(touches[0].clientY - gesture.y)
  if (Math.max(dx, dy) < 10) return
  if (dy >= dx) gesture.axis = 'vertical'
  else if (dx > dy * 1.35) gesture.axis = 'horizontal'
}

function onSwipeEnd(event) {
  const gesture = this._questionSwipe
  this._questionSwipe = null
  const touches = event && event.changedTouches || []
  if (!gesture || touches.length !== 1 || event.touches && event.touches.length || gesture.axis === 'vertical' || this.data.switching ||
    gesture.id !== this._questionId || gesture.index !== this.data.currentIndex ||
    gesture.tab !== this.data.activeTab || Date.now() - gesture.at > 900) return
  const dx = touches[0].clientX - gesture.x, dy = touches[0].clientY - gesture.y
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx) < 56 || Math.abs(dx) <= Math.abs(dy) * 1.35) return
  if (this.data.blind || gesture.tab === 'question') this.navigate(dx < 0 ? 1 : -1)
  else if (gesture.tab === 'review' && dx < 0 || gesture.tab === 'ask' && dx > 0) {
    this.switchTab({ currentTarget: { dataset: { tab: 'question' } } })
  }
}

function onSwipeCancel() { this._questionSwipe = null }

module.exports = { onSwipeStart, onSwipeMove, onSwipeEnd, onSwipeCancel }
