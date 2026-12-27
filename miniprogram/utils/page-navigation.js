const sharedCard = require('./shared-card-navigation')
const routeTransition = require('./route-transition')

function open(page, event, url, options = {}) {
  const motionTitle = String(options.motionTitle || '')
  if (motionTitle && event && event.currentTarget && event.currentTarget.id) {
    return sharedCard.open(page, event, url, motionTitle, options.isCurrent, {
      success: options.success,
      fail: options.fail,
      complete: options.complete,
    })
  }
  const request = { url }
  if (options.success) request.success = options.success
  if (options.fail) request.fail = options.fail
  if (options.complete) request.complete = options.complete
  return routeTransition.navigateTo(request)
}

module.exports = {
  open,
}
