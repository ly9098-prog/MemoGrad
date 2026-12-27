const FORWARD_ANIMATION = Object.freeze({
  animationType: 'slide-in-right',
  animationDuration: 280,
})

function navigateTo(options) {
  return wx.navigateTo({
    ...FORWARD_ANIMATION,
    ...options,
  })
}

module.exports = {
  navigateTo,
}
