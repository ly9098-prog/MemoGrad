// Assemble live page ports; the result page keeps lazy controller memoisation.
function buildExam408TeacherPageCapabilities(page, deps) {
  const { api, aiTeacher408, requestAiTeacher } = deps
  const { presentTeacherResult } = aiTeacher408
  return {
    getAttemptId: () => page.data.attemptId,
    getTeacherLoading: () => page.data.teacherLoading,
    isPageAlive: () => page._pageAlive,
    setData: patch => page.setData(patch),
    getCacheEntry: key => page._teacherCache[key],
    setCacheEntry: (key, value) => { page._teacherCache[key] = value },
    getInflight: key => page._teacherInflight[key],
    setInflight: (key, promise) => { page._teacherInflight[key] = promise },
    deleteInflight: key => { delete page._teacherInflight[key] },
    nextRequestSequence: () => ++page._teacherRequestSeq,
    getRequestSequence: () => page._teacherRequestSeq,
    postTeacher: async payload => {
      const sequence = page._teacherRequestSeq
      return requestAiTeacher(api, payload, {
        isCurrent: () => page._pageAlive && page._teacherRequestSeq === sequence &&
          Number(page.data.attemptId) === Number(payload.exam_attempt_id),
      })
    },
    normalizeResult: raw => presentTeacherResult(aiTeacher408.normalizeResult(raw)),
    errorMessage: error => aiTeacher408.errorMessage(error, api),
  }
}

module.exports = { buildExam408TeacherPageCapabilities }
