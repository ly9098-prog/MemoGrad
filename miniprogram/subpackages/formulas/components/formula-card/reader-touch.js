// Native touch events inside a custom component/scroll-view are not a page
// navigation contract. Capture locally and explicitly forward the gesture.
function send(component, name, event) {
  const points = list => (list || []).map(point => ({ clientX: point.clientX, clientY: point.clientY }))
  component.triggerEvent(name, {
    touches: points(event && event.touches),
    changedTouches: points(event && event.changedTouches),
  })
}

module.exports = function createReaderTouch(recallFlip) {
  return {
    onCardTouchStart(event) {
      recallFlip.onCardTouchStart.call(this, event)
      this._readerTouchCancelled = false
      send(this, 'readertouchstart', event)
    },
    onCardTouchMove(event) {
      recallFlip.onCardTouchMove.call(this, event)
      if (!this._readerTouchCancelled) send(this, 'readertouchmove', event)
      if (!this._readerTouchCancelled && event.touches && event.touches.length > 1) {
        this._readerTouchCancelled = true
        send(this, 'readertouchcancel', event)
      }
    },
    onCardTouchEnd(event) {
      recallFlip.onCardTouchEnd.call(this, event)
      if (!this._readerTouchCancelled) send(this, 'readertouchend', event)
    },
    onCardTouchCancel(event) {
      recallFlip.onCardTouchCancel.call(this)
      this._readerTouchCancelled = true
      send(this, 'readertouchcancel', event)
    },
  }
}
