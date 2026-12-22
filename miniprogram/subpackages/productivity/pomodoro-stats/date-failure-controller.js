function createDateFailureController(options) {
  return {
    handle(error, context) {
      if (
        !options.isAlive() ||
        !options.isVisible() ||
        context.seq !== options.getDateRequestSeq()
      ) return

      options.logError(context.logMessage || '加载指定日期数据失败', error)
      options.setData({
        pieLoading: false,
        durationValueAnimating: false,
        contentReady: false,
        errorText: context.toastText || '该日期数据加载失败',
      })
      if (context.toastText) options.showToast(context.toastText)
    },
  }
}

module.exports = {
  createDateFailureController,
}
