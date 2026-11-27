function createStartPracticeController(options) {
  return {
    start: startImpl.bind(null, options),
  }
}

async function startImpl(options) {
  if (options.isLoading() || options.isSubmitting()) return
  if (options.readPendingSubmission()) {
    await options.offerPendingSubmissionRecovery()
    if (options.readPendingSubmission()) return
  }
  if (!options.getSelectedSubjectId()) {
    options.openSubjectSheet()
    return
  }
  const traceId = options.createTraceId()
  options.setSubmittedResultPayload(null)
  options.resetSession()
  options.setTraceId(traceId)
  options.setData({
    traceId,
    loading: true,
    renderCount: 0,
    started: true,
    currentIndex: 0,
    answeredCount: 0,
    results: [],
    submitted: false,
    wrongCount: 0,
    errorText: '',
    feedbackVisible: false,
    feedbackType: '',
    feedbackTitle: '',
    feedbackDetail: '',
    feedbackComboText: '',
  })
  options.setUnloadGuard(true)
  options.flushPendingRecentSubject()
  await options.loadQuestions()
}

module.exports = {
  createStartPracticeController,
}
