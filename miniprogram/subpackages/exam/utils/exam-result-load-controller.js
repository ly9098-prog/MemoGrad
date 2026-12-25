// Pure controller for loading an exam attempt result. Extracted from
// subpackages/exam/result/index.js to keep the page a thin delegate.
// All mapping helpers (buildKnowledgeMetrics, buildRadar, ...) stay in the
// page module and are injected as ports so the controller has no page state.

function createExamResultLoadController(options) {
  return {
    load: loadImpl.bind(null, options),
  }
}

async function loadImpl(options, requestOptions = {}) {
  if (options.getInflight()) return options.getInflight()
  const seq = options.nextSequence()
  if (!requestOptions || requestOptions.skipLoadingState !== true) {
    options.setData({ loading: true, errorText: '' })
  }
  const request = (async () => {
    try {
      const response = await options.fetchResult()
      if (!options.isPageAlive() || seq !== options.getSequence()) return
      await applyResultResponse(options, response)
    } catch (error) {
      if (!options.isPageAlive() || seq !== options.getSequence()) return
      options.setData({ loading: false, errorText: options.getErrorMessage(error) })
    }
  })()

  options.setInflight(request)
  try {
    await request
  } finally {
    if (options.getInflight() === request) options.setInflight(null)
  }
}

async function applyResultResponse(options, response) {
  const accuracyPct = options.percentNumber(response.accuracy)
  const score = Number(response.choice_score || 0)
  const totalScore = Number(response.total_choice_score || 0)
  const scoreRatePct = totalScore > 0
    ? Math.round(options.clamp(score / totalScore * 100, 0, 100))
    : accuracyPct
  const knowledgeDetails = options.buildKnowledgeDetails(response)
  const metrics = options.buildKnowledgeMetrics(response, knowledgeDetails)
  const scoreRing = options.buildScoreRing(scoreRatePct)
  const radar = options.buildRadar(metrics)
  const topItems = options.buildTopItems(knowledgeDetails)
  const weakCount = knowledgeDetails.filter(item => item.answeredCount !== 0 && Number(item.accuracyPct) < 70).length
  options.setWrongIds(options.collectWrongIds(response))
  options.resetDiagnosisIndex()
  const reviewQuestions = buildReviewQuestions(options, response.questions)
  options.setFirstQuestionId(reviewQuestions.length ? reviewQuestions[0].questionId : 0)
  options.setData(buildResultPatch(options, response, {
    score, scoreRatePct, accuracyPct, scoreRing, radar, topItems, weakCount, reviewQuestions, knowledgeDetails,
  }))
}

function buildReviewQuestions(options, questions) {
  const rows = []
  if (!Array.isArray(questions)) return rows
  questions.forEach((question, index) => {
    const wrongId = options.firstWrongIdByQuestion(question)
    const diagnosisId = Number(question.error_diagnosis && question.error_diagnosis.id)
    if (wrongId && diagnosisId > 0) options.setDiagnosisId(wrongId, diagnosisId)
    const questionId = Number(question.question_id)
    if (!(questionId > 0)) return
    const position = Number(question.position) || index + 1
    const status = question.status === 'correct' || question.status === 'wrong' ? question.status : 'unanswered'
    const label = status === 'correct' ? '答对' : status === 'wrong' ? '答错' : '未作答'
    rows.push({ questionId, wrongId, position, status, title: `第 ${position} 题 · ${label}` })
  })
  return rows
}

function buildResultPatch(options, response, computed) {
  const { score, scoreRatePct, accuracyPct, scoreRing, radar, topItems, weakCount, knowledgeDetails } = computed
  const correctCount = Number(response.correct_count || 0)
  const wrongCount = Number(response.wrong_count || 0)
  const unansweredCount = Number(response.unanswered_count || 0)
  return {
    loading: false,
    result: {
      paperTitle: response.paper_title || '本次成绩',
      scoreValue: options.compactScore(score),
      totalScoreValue: options.compactScore(response.total_choice_score),
      scoreRatePct,
      accuracyPct,
      correctCount,
      wrongCount,
      unansweredCount,
      questionCount: Number(response.question_count || 0) || correctCount + wrongCount + unansweredCount,
      durationText: options.compactDuration(response.duration_sec),
      showScoreRingCaps: scoreRing.showScoreRingCaps,
      scoreRingEndStyle: scoreRing.scoreRingEndStyle,
    },
    radarItems: radar.radarItems,
    radarEdges: radar.radarEdges,
    radarPolygonStyle: radar.radarPolygonStyle,
    topItems,
    knowledgeDetails,
    knowledgeDetailsExpanded: false,
    answerFilter: 'all',
    reviewQuestionIndex: 0,
    reviewQuestions: computed.reviewQuestions,
    weakCount,
    wrongDetailCount: options.getWrongIdsLength(),
  }
}

module.exports = {
  createExamResultLoadController,
}
