const { readPayloadArrays } = require('./payload-readers')
async function openResultWrongDetail(page, { api }, target) {
  if (page._guestMode || page._navigationLocked || page._wrongDetailLookup) return
  const questionId = Number(target && target.questionId)
  const knownId = Number(target && target.wrongQuestionId)
  if (Number.isInteger(knownId) && knownId > 0) return page.navigateToWrongDetail(knownId)
  if (!Number.isInteger(questionId) || questionId <= 0) return
  const payload = page._sessionPayload
  const visibleSequence = page._diagnosisRefreshSeq
  const isCurrent = () => page._pageAlive && page._resultVisible &&
    page._sessionPayload === payload && page._diagnosisRefreshSeq === visibleSequence
  page._wrongDetailLookup = true
  try {
    const result = await api.get(`/wrong-questions/by-question/${questionId}`, {}, {
      timeout: 10000, suppressNetworkToast: true,
    })
    if (!isCurrent()) return
    const id = Number(result && result.wrong_question_id)
    if (Number(result && result.question_id) !== questionId) throw new Error('Mismatched question')
    if (!Number.isInteger(id) || id <= 0) {
      wx.showToast({ title: '该题暂无错题详情', icon: 'none' })
      return
    }
    const update = list => (list || []).map(item => Number(item.questionId) === questionId
      ? { ...item, wrongQuestionId: id } : item)
    const wrongReviewItems = update(page.data.wrongReviewItems)
    page.setData({
      reviewItems: update(page.data.reviewItems),
      filteredReviewItems: update(page.data.filteredReviewItems),
      wrongReviewItems,
      batchSelectableCount: wrongReviewItems.filter(item => Number(item.wrongQuestionId) > 0).length,
    })
    page.navigateToWrongDetail(id)
  } catch (_) {
    if (isCurrent()) wx.showToast({ title: '错题详情加载失败，请重试', icon: 'none' })
  } finally {
    page._wrongDetailLookup = false
  }
}

function openResultCorrectDetail(page, target, platform) {
  if (page._navigationLocked || page._wrongDetailLookup) return
  const source = page._sessionPayload || {}
  const { questions, results, answers } = readPayloadArrays(source)
  const idOf = item => Number(item.question_id ?? item.questionId ?? item.id)
  const seen = new Set()
  const items = (page.data.reviewItems || []).filter(item => {
    const id = Number(item.questionId)
    if (item.status !== 'correct' || !Number.isInteger(id) || id <= 0 || seen.has(id)) return false
    seen.add(id); return true
  }).map(item => {
    const id = Number(item.questionId)
    const question = questions.filter(value => idOf(value) === id).pop() || {}
    const result = results.filter(value => idOf(value) === id).pop() || {}
    const answer = answers.filter(value => idOf(value) === id).pop() || result
    return { ...question, id, question_version_id: item.questionVersionId,
      answer: result.correct_answer ?? result.correctAnswer ?? question.answer ?? item.correctAnswer,
      wrong_answer: answer.user_answer ?? answer.userAnswer ?? item.userAnswer,
      analysis: item.analysis, status: 'correct' }
  })
  const idx = items.findIndex(item => item.id === Number(target.questionId))
  if (idx < 0) return
  try {
    platform.setStorageSync('correct_detail_nav', { items, ts: Date.now(), guest: !!page._guestMode })
  } catch (_) {
    platform.showToast({ title: '题目预览准备失败，请重试', icon: 'none' }); return
  }
  page._navigationLocked = true
  platform.navigateTo({
    url: `/subpackages/study/wrong-detail/wrong-detail?id=${items[idx].id}&source=practice-result-correct${page._guestMode ? '&guest=1' : ''}`,
    fail: () => {
      page._navigationLocked = false
      if (page._pageAlive) platform.showToast({ title: '暂时无法打开题目详情', icon: 'none' })
    },
  })
}

module.exports = { openResultWrongDetail, openResultCorrectDetail }
