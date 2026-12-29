function trendProbe(trend, width, height, position) {
  if (!trend || !trend.points.length || !(width > 0 && height > 0) || !Number.isFinite(position)) return null
  const points = trend.points
  const index = Math.max(0, Math.min(points.length - 1, Math.round(position / width * (points.length - 1))))
  const point = points[index]
  const active = point.questions > 0
  const x = points.length === 1 ? width / 2 : width * index / (points.length - 1)
  const y = active ? height * (1 - Math.max(0, Math.min(1, point.accuracy))) : null
  const tooltipWidth = Math.min(128, width)
  return { index, x, y, active, date: point.date,
    label: active ? `正确率 ${point.accuracyPct}%` : '当日无练习',
    left: Math.max(0, Math.min(width - tooltipWidth, x - tooltipWidth / 2)),
    top: active ? Math.max(4, Math.min(height - 54, y - 64)) : 8,
    width: tooltipWidth }
}

function eventPosition(event) {
  if (event.touches && event.touches.length > 1) return null
  const touch = (event.touches || [])[0] || (event.changedTouches || [])[0]
  const x = touch ? touch.clientX : event.detail && event.detail.x
  const y = touch ? touch.clientY : event.detail && event.detail.y
  return Number.isFinite(x) ? { x, y } : null
}

const methods = {
  clearTrendProbe() {
    this._trendProbeSeq = (this._trendProbeSeq || 0) + 1
    clearTimeout(this._trendProbeTimer)
    this._trendProbeTimer = null
    this._trendTouchRect = null
    if (this.data.trendProbe) this.setData({ trendProbe: null })
  },

  _displayTrendProbe(position, rect) {
    const probe = trendProbe(this._chartTrend, rect.width, rect.height, position.x - rect.left)
    if (probe && probe.index !== this.data.trendProbe?.index) this.setData({ trendProbe: probe })
  },

  _measureTrendProbe(event, linger) {
    const position = eventPosition(event)
    if (!position || this.data.trendMetric !== 'accuracy' || this.data.trendLoading) return
    const sequence = this._trendProbeSeq = (this._trendProbeSeq || 0) + 1
    this._queryTrendRect(rect => {
      if (!this._alive || !this._visible || sequence !== this._trendProbeSeq || !rect?.width || !rect?.height) return
      this._trendTouchRect = rect
      this._displayTrendProbe(position, rect)
      if (linger) this._trendProbeTimer = setTimeout(() => this.clearTrendProbe(), 1800)
    })
  },

  onTrendInspectStart(event) {
    this.clearTrendProbe()
    this._trendGestureCancelled = false
    this._trendTouchOrigin = eventPosition(event)
    this._measureTrendProbe(event, false)
  },

  onTrendInspectMove(event) {
    const position = eventPosition(event)
    const origin = this._trendTouchOrigin
    if (!position || !origin) return this.onTrendInspectCancel()
    if (Math.abs(position.y - origin.y) > 8 && Math.abs(position.y - origin.y) > Math.abs(position.x - origin.x)) {
      return this.onTrendInspectCancel()
    }
    if (!this._trendGestureCancelled && this._trendTouchRect) this._displayTrendProbe(position, this._trendTouchRect)
  },

  onTrendInspectEnd() {
    this._trendTouchOrigin = null
    this.clearTrendProbe()
  },

  onTrendInspectCancel() {
    this._trendGestureCancelled = true
    this.onTrendInspectEnd()
  },

  onTrendInspectTap(event) {
    if (this._trendGestureCancelled) return
    this.clearTrendProbe()
    this._measureTrendProbe(event, true)
  },
}

module.exports = { trendProbe, methods }
