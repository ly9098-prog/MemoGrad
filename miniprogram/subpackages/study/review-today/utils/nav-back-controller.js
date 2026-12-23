function exitPrompt(submittingGroup) {
  return {
    layout: 'minimal',
    title: '退出本组复习？',
    message: submittingGroup
      ? '本组提交仍在进行中，退出后本次提交结果将不再展示，确定退出吗？'
      : '本组尚未提交的答案不会计入复习结果，确定退出吗？',
    confirmText: '退出',
    cancelText: submittingGroup ? '继续等待' : '继续复习',
  }
}

function createNavBackController(options) {
  return {
    async onNavBack(returnToOverview, returnHome) {
      if (options.getPhase() !== 'reviewing') {
        navigateBack(options, returnHome)
        return
      }
      if (options.isExitConfirmPending()) return
      options.setExitConfirmPending(true)
      let confirmed = false
      try {
        confirmed = await options.showConfirm(exitPrompt(options.isSubmittingGroup()))
      } catch (error) {
        options.logWarn('退出确认弹窗异常', error)
        confirmed = false
      } finally {
        options.setExitConfirmPending(false)
      }
      if (!confirmed || options.getPhase() !== 'reviewing') return
      options.clearMasterUndo()
      options.clearReviewActivity()
      options.clearReviewTimer()
      if (returnToOverview) return returnToOverview()
      navigateBack(options)
    },
  }
}

function navigateBack(options, returnHome) {
  options.closeBackGuard(() => {
    const pages = options.getCurrentPages()
    const home = () => options.reLaunch({
      url: '/pages/home/home',
      fail: () => options.restoreBackGuard && options.restoreBackGuard(),
    })
    let target = pages.length - 2
    if (returnHome) {
      while (target >= 0 && pages[target].route !== 'pages/home/home') target--
    }
    if (target < 0) return home()
    options.navigateBack({ delta: pages.length - 1 - target, fail: home })
  })
}

module.exports = {
  createNavBackController,
}
