function createPracticeSubjectLoadController(options) {
  return {
    load: requestOptions => loadSubjects(requestOptions, options),
  }
}

async function loadSubjects(requestOptions, options) {
  const requestSeq = options.nextRequestSeq()
  let catalogLoaded = false
  options.setData({ subjectsLoading: true, subjectsLoadFailed: false })
  try {
    const response = await options.fetchSubjects()
    if (!options.isCurrent(requestSeq)) return
    const subjectTree = options.normalizeSubjectTree(options.filterSubjectTree(response || []))
    options.setData({ subjectTree, subjectsLoading: false, subjectsLoaded: true, subjectsLoadFailed: false })
    catalogLoaded = true
    await commitSubjectTree(subjectTree, requestOptions, options, requestSeq)
  } catch (error) {
    if (!options.isCurrent(requestSeq)) return
    if (!catalogLoaded) options.setData({ subjectsLoading: false, subjectsLoaded: false, subjectsLoadFailed: true })
    options.logError('加载科目树失败', error)
    if (!requestOptions.silent) options.showToast({ title: '加载科目失败', icon: 'none' })
  }
}

async function commitSubjectTree(subjectTree, requestOptions, options, requestSeq) {
  if (requestOptions.preserveSelection && options.getSelectedSubjectId()) {
    options.preserveSelectedSubject(subjectTree)
  } else {
    options.initDefaultSubject(subjectTree)
  }
  const presetApplied = requestOptions.skipAutostart ? false : await options.applyLaunchPreset(subjectTree)
  if (!options.isCurrent(requestSeq)) return
  if (options.subjectTreeCommitted) options.subjectTreeCommitted(subjectTree)
  if (presetApplied && options.shouldAutostart()) await options.startPractice()
}

module.exports = {
  createPracticeSubjectLoadController,
}
