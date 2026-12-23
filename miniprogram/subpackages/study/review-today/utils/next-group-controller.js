function createNextGroupController(options) {
  const retryGroupController = options.retryGroupController
  const remoteBatchController = options.remoteBatchController

  return {
    async next() {
      options.clearMasterUndo()
      if (options.getData().resultTransitioning) return { status: 'busy' }

      const flowSeq = options.nextFlowSeq()
      options.setData({ resultTransitioning: true, resultContinuing: true, resultContinueError: false })
      if (!await options.syncReviewSessionDay()) {
        if (options.isPageAlive() && options.isFlowCurrent(flowSeq)) {
          options.setData({ resultTransitioning: false, resultContinueError: true })
        }
        return { status: 'sync-failed' }
      }

      if (!options.isPageAlive() || !options.isFlowCurrent(flowSeq)) return { status: 'dead' }
      const nextGroupIdx = options.getCurrentGroupIdx() + 1
      if (retryGroupController.enter(nextGroupIdx)) return { status: 'retry-group' }

      if (options.getTodayRemainingCount() > 0) {
        try {
          const remoteBatch = await remoteBatchController.next(flowSeq)
          if (remoteBatch.status !== 'complete') {
            if (remoteBatch.status === 'retry') options.setData({ resultContinueError: true })
            return { status: remoteBatch.status }
          }
        } catch (error) {
          if (!options.isPageAlive() || !options.isFlowCurrent(flowSeq)) return { status: 'dead' }
          options.logError('获取下一组失败', error)
          options.showToast({ title: '获取下一组失败', icon: 'none' })
          options.setData({ resultTransitioning: false, resultContinueError: true })
          return { status: 'error' }
        }
      }

      options.setData({
        todayRemainingCount: 0,
        resultTransitioning: false,
        phase: 'empty',
      })
      return { status: 'complete' }
    },
  }
}

module.exports = {
  createNextGroupController,
}
