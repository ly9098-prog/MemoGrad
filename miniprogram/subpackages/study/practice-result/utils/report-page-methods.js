const { buildReportView, buildNextPracticeUrl } = require('./report-view')

const methods = {
  _syncReportView(page, { api }) {
    if (!page._pageAlive) return
    page.setData({ report: buildReportView(page.data, page._sessionPayload, typeof api.now === 'function' ? api.now() : Date.now()) })
  },

  selectReportTrend(page, _deps, e) {
    const index = Number(e.currentTarget.dataset.index)
    if (!Number.isInteger(index) || index < 0 || index >= page.data.trendData.length) return
    page.setData({ reportTrendIndex: index })
    page._syncReportView()
  },

  selectReportBadge(page, { wx }, e) {
    const badge = (page.data.report.badges || []).find(item => item.key === e.currentTarget.dataset.key)
    if (!badge) return
    page.setData({ selectedBadgeKey: badge.key })
    page._syncReportView()
    wx.showToast({ title: badge.title + ' · ' + (badge.progress_text || (badge.unlocked ? '已解锁' : '未解锁')), icon: 'none' })
  },
  toggleReportBadges(page) {
    page.setData({ reportBadgesExpanded: !page.data.reportBadgesExpanded })
    page._syncReportView()
  },
  viewReportWrongAnswers(page) {
    const wrong = page.data.wrongReviewItems || []
    page.switchQuestionFilter({ currentTarget: { dataset: { key: wrong.length ? 'wrong' : 'all' } } })
    page.setData({ reportScrollTarget: '' }, () => page.setData({ reportScrollTarget: 'result-question-index' }))
  },
  continueFromReport(page, { wx }) {
    if (page._guestMode) return page.repeatGuestPractice()
    if (page.data.isReviewResult) return page.continueReview()
    if (page._navigationLocked) return
    page._navigationLocked = true
    const source = page._sessionPayload || {}
    const knowledge = source.knowledge_session || source.knowledgeSession || {}
    const url = buildNextPracticeUrl({
      subjectId: source.subject_id || page._launchSubjectId,
      subjectName: page.data.subjectName, count: page.data.totalCount,
      mode: source.mode, includeChildren: source.include_children === true,
      knowledgePointId: knowledge.root_knowledge_point_id || knowledge.rootKnowledgePointId || page._launchKnowledgePointId,
      includeDescendants: knowledge.include_descendants === true || knowledge.includeDescendants === true,
      source: page._launchSource, returnTo: page._returnTo,
    })
    wx.redirectTo({ url, fail: () => {
      page._navigationLocked = false
      wx.showToast({ title: '下一组打开失败，请重试', icon: 'none' })
    } })
  },
  onShareAppMessage(page) {
    return { title: 'MemoGrad · ' + (page.data.report.title || '本组练习完成') + '，正确率 ' + page.data.accuracyPct + '%', path: '/pages/home/home' }
  },
  measureSafeNavigation(page, { wx }) {
    let statusBarHeight = 20;
    let menuTop = 0;
    let menuHeight = 32;
    let capsuleInset = 12;
    let windowWidth = 375;
    try {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : {};
    statusBarHeight = Math.max(0, Number(info.statusBarHeight) || 20);
    windowWidth = Number(info.windowWidth) || 375;
    } catch (e) {}
    try {
    const menu = wx.getMenuButtonBoundingClientRect && wx.getMenuButtonBoundingClientRect();
    if (menu && Number(menu.top) > 0) menuTop = Number(menu.top);
    if (menu && Number(menu.height) > 0) menuHeight = Number(menu.height);
    if (menu && Number(menu.left) > 0) capsuleInset = Math.max(12, windowWidth - Number(menu.left) + 8);
    } catch (e) {}
    const heroTopPaddingPx = Math.round(Math.max(statusBarHeight + 6, menuTop || 0));
    page.setData({ heroTopPaddingPx, reportStatusBarHeight: statusBarHeight,
    reportNavigationHeight: menuHeight + Math.max(4, menuTop - statusBarHeight || 6) * 2,
    reportCapsuleInset: capsuleInset });
  },

}

// Keep the native Page event surface while injecting API and platform ports.
function createReportPageMethods(deps) {
  return Object.keys(methods).reduce((result, name) => {
    result[name] = function (...args) { return methods[name](this, deps, ...args) }
    return result
  }, {})
}

module.exports = { createReportPageMethods }
