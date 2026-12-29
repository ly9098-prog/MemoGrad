const { getNavigationMetrics } = require('../../../utils/navigation')
const api = require('../../../utils/api')
const aiTeacher408 = getApp().getAiTeacher()
const { presentTeacherResult } = aiTeacher408
const { createExamResultLoadController } = require('../utils/exam-result-load-controller')
const { createExam408TeacherController } = require('../utils/exam-408-teacher-controller')
const teacherDisclosure = require('../utils/teacher-disclosure')
const { clamp, percentNumber, compactDuration, compactScore, firstWrongIdByQuestion, buildKnowledgeMetrics, buildKnowledgeDetails, buildRadar, buildScoreRing, buildTopItems, collectWrongIds } = require('../utils/exam-result-view')

Page({
  ...teacherDisclosure.methods,
  data: {
    ...teacherDisclosure.emptyState(),
    loading: true,
    errorText: '',
    attemptId: 0,
    navTotalHeightPx: 64,
    result: null,
    radarItems: [],
    radarEdges: [],
    radarPolygonStyle: '',
    topItems: [],
    knowledgeDetails: [],
    knowledgeDetailsExpanded: false,
    weakCount: 0,
    wrongDetailCount: 0,
    teacherPrimaryActions: aiTeacher408.PRIMARY_ACTIONS.map(item => ({
      ...item, icon: '/assets/icons/exam-review/' + item.action + '.svg',
    })),
    teacherMoreActions: aiTeacher408.MORE_ACTIONS,
    teacherActionsExpanded: false,
    teacherLastAction: '',
    reviewQuestions: [],
    answerFilter: 'all',
    lastViewedPosition: 0,
    reviewQuestionIndex: 0,
    teacherLoading: false,
    teacherResult: null,
    teacherErrorText: '',
    teacherSheetVisible: false,
  },

  onLoad(options) {
    this._pageAlive = true
    this._teacherRequestSeq = 0
    this._teacherCache = Object.create(null)
    this._teacherInflight = Object.create(null)
    this._loadSeq = 0
    this._loadPromise = null
    this._navigationLocked = false
    this._wrongIds = []
    this._diagnosisIdByWrongId = Object.create(null)

    // onLoad 只做首屏必需的轻量初始化：导航栏测量结果和 attemptId
    // 合并为一次 setData，避免连续两次数据同步；网络请求延后到首屏提交后再启动。
    const attemptId = Number(options && options.attempt_id)
    const navigation = { navTotalHeightPx: getNavigationMetrics().navHeight }
    if (!attemptId) {
      this.setData({
        ...navigation,
        attemptId: 0,
        loading: false,
        errorText: '缺少考试记录 ID',
      })
      return
    }

    this.setData({ ...navigation, attemptId })
    this.deferInitialLoad()
  },

  onShow() {
    this._navigationLocked = false
  },

  onUnload() {
    this.resetTeacherDisclosure()
    this._pageAlive = false
    this._loadSeq += 1
    this._loadPromise = null
  },

  deferInitialLoad() {
    const run = () => {
      if (!this._pageAlive || !this.data.attemptId) return
      this.loadResult({ skipLoadingState: true })
    }
    if (typeof wx.nextTick === 'function') {
      wx.nextTick(run)
      return
    }
    setTimeout(run, 0)
  },

  async loadResult(options = {}) {
    return this._examResultLoadController().load(options)
  },

  _examResultLoadController() {
    if (!this._examResultLoad) {
      this._examResultLoad = createExamResultLoadController({
        getInflight: () => this._loadPromise,
        setInflight: value => { this._loadPromise = value },
        nextSequence: () => ++this._loadSeq,
        getSequence: () => this._loadSeq,
        isPageAlive: () => this._pageAlive,
        setData: patch => this.setData(patch),
        fetchResult: () => api.get(`/exams/attempts/${this.data.attemptId}/result`),
        getErrorMessage: error => api.getErrorMessage(error),
        percentNumber,
        clamp,
        compactScore,
        compactDuration,
        buildKnowledgeMetrics,
        buildKnowledgeDetails,
        buildScoreRing,
        buildRadar,
        buildTopItems,
        collectWrongIds,
        firstWrongIdByQuestion,
        setWrongIds: ids => { this._wrongIds = ids },
        getWrongIdsLength: () => this._wrongIds.length,
        resetDiagnosisIndex: () => { this._diagnosisIdByWrongId = Object.create(null) },
        setDiagnosisId: (wrongId, diagnosisId) => { this._diagnosisIdByWrongId[wrongId] = diagnosisId },
        setFirstQuestionId: id => { this._firstQuestionId = id },
      })
    }
    return this._examResultLoad
  },

  openWeakReview() {
    if (!this._wrongIds.length) {
      wx.showToast({ title: '本次暂无可复盘错题', icon: 'none' })
      return
    }
    this.openWrongDetailById(this._wrongIds[0])
  },

  openRadarItem(e) {
    const id = Number(e.currentTarget.dataset.wqid || 0)
    if (id > 0) this.openWrongDetailById(id)
  },

  toggleKnowledgeDetails() {
    this.setData({ knowledgeDetailsExpanded: !this.data.knowledgeDetailsExpanded })
  },

  openWrongDetailById(wqId) {
    const id = Number(wqId || 0)
    if (!id || this._navigationLocked) return
    const ids = this._wrongIds.slice()
    if (!ids.includes(id)) ids.unshift(id)
    const idx = Math.max(0, ids.indexOf(id))
    const diagnosis_id = Number(this._diagnosisIdByWrongId[id] || 0)
    try {
      wx.setStorageSync('wrong_detail_nav', { ids, ts: Date.now(), source: 'exam-result', diagnosis_id })
    } catch (error) {
      console.warn('保存考试错题详情导航上下文失败', error)
    }
    if (!diagnosis_id) this.prefetchWrongDiagnosis(id)
    this._navigationLocked = true
    wx.navigateTo({
      url: `/subpackages/study/wrong-detail/wrong-detail?id=${encodeURIComponent(id)}&idx=${idx}&source=exam-result`,
      success: () => {
        const question = this.data.reviewQuestions.find(item => item.wrongId === id)
        if (this._pageAlive && question) this.setData({ lastViewedPosition: question.position })
      },
      fail: () => {
        this._navigationLocked = false
        if (this._pageAlive) wx.showToast({ title: '暂时无法打开错题详情', icon: 'none' })
      },
    })
  },

  prefetchWrongDiagnosis(wqId) {
    const id = Number(wqId || 0)
    if (!id || Number(this._diagnosisIdByWrongId[id] || 0) > 0) return
    api.get(`/wrong-questions/${id}/diagnosis`).then((diagnosis) => {
      const diagnosis_id = Number(diagnosis && diagnosis.id || 0)
      if (diagnosis_id > 0) this._diagnosisIdByWrongId[id] = diagnosis_id
    }).catch(() => {})
  },

  _returnToPaperList() {
    if (this._navigationLocked) return
    this._navigationLocked = true
    const targetRoute = 'subpackages/exam/paper-list/index'
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
    let targetIndex = -1
    for (let index = pages.length - 2; index >= 0; index -= 1) {
      if (String((pages[index] || {}).route || '').replace(/^\//, '') === targetRoute) {
        targetIndex = index
        break
      }
    }
    if (targetIndex >= 0) {
      wx.navigateBack({
        delta: Math.max(1, pages.length - 1 - targetIndex),
        fail: () => {
          this._navigationLocked = false
          wx.redirectTo({ url: '/subpackages/exam/paper-list/index' })
        },
      })
      return
    }
    wx.redirectTo({
      url: '/subpackages/exam/paper-list/index',
      fail: () => {
        this._navigationLocked = false
        wx.reLaunch({ url: '/pages/home/home' })
      },
    })
  },

  handleBack() {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
    const previous = pages[pages.length - 2]
    if (previous && previous.route === 'subpackages/exam/history/index') {
      wx.navigateBack({ delta: 1, fail: () => this._returnToPaperList() })
      return
    }
    this._returnToPaperList()
  },

  open408Teacher() {
    if (this.data.attemptId && this._firstQuestionId) this.setData({ teacherSheetVisible: true })
    else wx.showToast({ title: '本次暂无可复盘题目', icon: 'none' })
  },

  filterAnswers(e) {
    this.setData({ answerFilter: e.currentTarget.dataset.filter })
  },

  openQuestion(e) {
    const index = Number(e.currentTarget.dataset.index)
    const question = this.data.reviewQuestions[index]
    if (!question || this._navigationLocked) return
    if (question.wrongId) return this.openWrongDetailById(question.wrongId)
    if (this.data.teacherLoading) return wx.showToast({ title: '请等待当前讲解完成', icon: 'none' })
    if (index !== this.data.reviewQuestionIndex) this._selectQuestion(index)
    this.open408Teacher()
  },

  selectTeacherQuestion(e) {
    this._selectQuestion(Number(e.detail.value))
  },

  _selectQuestion(index) {
    const question = this.data.reviewQuestions[index]
    if (!question || this.data.teacherLoading) return
    this.resetTeacherDisclosure()
    this._firstQuestionId = question.questionId
    this._teacherRequestSeq += 1
    this.setData({ reviewQuestionIndex: index, teacherResult: null, teacherErrorText: '', teacherLastAction: '' })
  },

  _measureTeacherExtra(callback) {
    wx.createSelectorQuery().in(this).select('.teacher-extra-body').boundingClientRect(callback).exec()
  },

  onHide() {
    this.resetTeacherDisclosure()
  },

  onResize() {
    this.resetTeacherDisclosure()
  },

  retry408Teacher() {
    if (this.data.teacherLastAction) this.run408Teacher(this.data.teacherLastAction)
  },

  select408TeacherAction(e) {
    const action = String(e.currentTarget.dataset.action || '')
    if (action) this.run408Teacher(action)
  },

  async run408Teacher(action, questionId = this._firstQuestionId) {
    this.resetTeacherDisclosure()
    if (!this.data.teacherLoading) this.setData({ teacherLastAction: action })
    return this._exam408TeacherController().run(action, questionId)
  },

  _exam408TeacherController() {
    if (!this._exam408Teacher) {
      this._exam408Teacher = createExam408TeacherController({
        getAttemptId: () => this.data.attemptId,
        getTeacherLoading: () => this.data.teacherLoading,
        isPageAlive: () => this._pageAlive,
        setData: patch => this.setData(patch),
        getCacheEntry: key => this._teacherCache[key],
        setCacheEntry: (key, value) => { this._teacherCache[key] = value },
        getInflight: key => this._teacherInflight[key],
        setInflight: (key, promise) => { this._teacherInflight[key] = promise },
        deleteInflight: key => { delete this._teacherInflight[key] },
        nextRequestSequence: () => ++this._teacherRequestSeq,
        getRequestSequence: () => this._teacherRequestSeq,
        postTeacher: async payload => {
          const sequence = this._teacherRequestSeq
          return getApp().requestAiTeacher(api, payload, {
            isCurrent: () => this._pageAlive && this._teacherRequestSeq === sequence &&
              Number(this.data.attemptId) === Number(payload.exam_attempt_id),
          })
        },
        normalizeResult: raw => presentTeacherResult(aiTeacher408.normalizeResult(raw)),
        errorMessage: error => aiTeacher408.errorMessage(error, api),
      })
    }
    return this._exam408Teacher
  },

  close408Teacher() {
    this.resetTeacherDisclosure()
    const question = this.data.reviewQuestions[this.data.reviewQuestionIndex]
    this.setData({ teacherSheetVisible: false, lastViewedPosition: question ? question.position : 0 })
  },
  noop() {},

})
