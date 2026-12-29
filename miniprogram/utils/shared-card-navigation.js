// (2) One-use, in-memory geometry only. No account data or durable cache.
const routeTransition = require('./route-transition')
const transitions = new Map()
let serial = 0

function take(key) {
  const value = transitions.get(key)
  transitions.delete(key)
  return value && Date.now() - value.createdAt < 5000 ? value : null
}

function open(page, event, url, title, isCurrent = () => true, callbacks = {}) {
  if (page._sharedCardOpening) return
  const id = event && event.currentTarget && event.currentTarget.id
  page._sharedCardOpening = true
  const navigate = rect => {
    if (!isCurrent() || page._pageAlive === false || page._visible === false) {
      page._sharedCardOpening = false
      return
    }
    const key = 'card-' + (++serial)
    const hasRect = rect && rect.width > 0 && rect.height > 0
    if (hasRect) {
      transitions.clear()
      transitions.set(key, { rect, title: String(title || '速记卡'), createdAt: Date.now() })
    }
    const request = {
      url: hasRect ? url + (url.includes('?') ? '&' : '?') + '_motion=' + key : url,
      success() {
        if (callbacks.success) callbacks.success()
      },
      fail(error) {
        transitions.delete(key)
        if (callbacks.fail) callbacks.fail(error)
      },
      complete() {
        page._sharedCardOpening = false
        if (callbacks.complete) callbacks.complete()
      },
    }
    if (hasRect) {
      request.animationType = 'fade-in'
      request.animationDuration = 0
    }
    routeTransition.navigateTo(request)
  }
  if (url.startsWith('/subpackages/study/practice/')) return navigate(null)
  if (!id || !wx.createSelectorQuery) return navigate(null)
  wx.createSelectorQuery().in(page).select('#' + id).boundingClientRect(navigate).exec()
}

module.exports = { open, take }
