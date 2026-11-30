function createBatchSizeSheetController(options) {
  return {
    show() {
      if (options.getPhase() !== 'overview') return
      if (options.isStarting() || options.isContinuing()) return
      options.setData({
        showBatchSizeSheet: true,
      })
    },

    close() {
      options.setData({ showBatchSizeSheet: false })
    },

    selectPending(e) {
      var value = Number(e.currentTarget.dataset.value)
      if (options.getBatchSizeOptions().indexOf(value) === -1) return
      options.markUserSelected()
      options.setData({
        reviewBatchSize: value,
        showBatchSizeSheet: false,
      })
    },

  }
}

module.exports = {
  createBatchSizeSheetController,
}
