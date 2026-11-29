// Shared by formula recitation and wrong-question recall. Scrolling never reveals.
function nextFlipPatch(data) {
  var angle = Number(data.flipAngle)
  return { isFlipped: !data.isFlipped, flipAngle: (Number.isFinite(angle) ? angle : 0) + 180 }
}
function onCardTouchStart(event) {
  var touches = event && event.touches || []
  var touch = touches[0]
  this._flipGesture = touch ? { x: touch.clientX, y: touch.clientY, suppressed: touches.length > 1 } : null
  if (touches.length > 1) this._flipTapSuppressedUntil = Date.now() + 500
}
function onCardTouchMove(event) {
  var touches = event && event.touches || []
  var touch = touches[0]
  var start = this._flipGesture
  if (touches.length > 1 || start && touch && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) {
    if (start) start.suppressed = true
    this._flipTapSuppressedUntil = Date.now() + 500
  }
}
function onCardTouchEnd(event) {
  onCardTouchMove.call(this, { touches: event && event.changedTouches || [] })
  if (this._flipGesture && this._flipGesture.suppressed) this._flipTapSuppressedUntil = Date.now() + 500
  if (event && event.touches && event.touches.length) return
  this._flipGesture = null
}
function onCardTouchCancel() {
  this._flipGesture = null
  this._flipTapSuppressedUntil = Date.now() + 500
}
module.exports = { nextFlipPatch, onCardTouchStart, onCardTouchMove, onCardTouchEnd, onCardTouchCancel }
