const api = require('../../../../../utils/api')
const { buildDiagnosisSubjectOptions, buildKnowledgeDiagnosisSnapshot } = require('./model')
const KNOWLEDGE_SUBJECT_SHEET_EXIT_MS = 180

Component({
  properties: {
    subjectTree: { type: Array, value: [] },
    subjectId: { type: Number, value: 0 },
    subjectsLoading: { type: Boolean, value: false },
    subjectsLoaded: { type: Boolean, value: false },
    subjectsLoadFailed: { type: Boolean, value: false },
  },
  data: {
    knowledgeDiagnosisLoading: false, knowledgeDiagnosisError: '', knowledgeDiagnosis: null,
    knowledgeDiagnosisSubjectId: 0, knowledgeDiagnosisSubjectName: '', knowledgeDiagnosisBodyHeight: 0,
    knowledgeSubjectSheetVisible: false, knowledgeSubjectSheetClosing: false,
    knowledgeSubjectSheetSelectedId: 0, knowledgeDiagnosisSubjects: [],
    knowledgeDiagnosisSubjectsLoaded: false,
  },
  observers: {
    'subjectTree, subjectId, subjectsLoading, subjectsLoaded, subjectsLoadFailed': function () {
      if (this._observedSubjectId !== this.data.subjectId) {
        this._observedSubjectId = this.data.subjectId
        this._selectedKnowledgeSubjectId = this.data.subjectId
      }
      this.loadKnowledgeDiagnosisSubjects()
    },
  },
  lifetimes: {
    attached() {
      this._alive = true
      this._visible = true
      this._knowledgeDiagnosisSeq = 0
      this._knowledgeDiagnosisCache = new Map()
      this.loadKnowledgeDiagnosisSubjects()
    },
    detached() { this._alive = false; this.suspend() },
  },
  pageLifetimes: {
    show() { this._visible = true; this.loadKnowledgeDiagnosisSubjects() },
    hide() { this.suspend() },
  },
  methods: {
    suspend() {
      this._visible = false
      this._knowledgeDiagnosisSeq++
      this._cancelKnowledgeSubjectSheetClose()
      this.setData({ knowledgeDiagnosisLoading: false, knowledgeSubjectSheetVisible: false,
        knowledgeSubjectSheetClosing: false })
    },
    _preferredKnowledgeSubjectId() {
      const options = this.data.knowledgeDiagnosisSubjects || []
      if (this.data.subjectId > 0 && !options.some(item => item.subjectId === Number(this.data.subjectId))) return 0
      const preferred = [this._selectedKnowledgeSubjectId, this.data.subjectId,
        this.data.knowledgeDiagnosisSubjectId].map(Number)
      return preferred.find(id => id > 0 && options.some(item => item.subjectId === id))
        || (options[0] && options[0].subjectId) || 0
    },

    loadKnowledgeDiagnosisSubjects() {
      if (!this._alive || !this._visible) return
      const ready = this.data.subjectsLoaded && !this.data.subjectsLoading && !this.data.subjectsLoadFailed
      this.setData({ knowledgeDiagnosisSubjects: ready ? buildDiagnosisSubjectOptions(this.data.subjectTree) : [],
        knowledgeDiagnosisSubjectsLoaded: Boolean(ready) })
      const id = this._preferredKnowledgeSubjectId()
      if (id) return this.loadKnowledgeDiagnosis(id)
      this._knowledgeDiagnosisSeq++
      this.setData({ knowledgeDiagnosis: null, knowledgeDiagnosisLoading: false, knowledgeDiagnosisError: '',
        knowledgeDiagnosisSubjectId: 0, knowledgeDiagnosisSubjectName: '' })
    },

    retryKnowledgeDiagnosisSubjects() {
      if (!this._alive || !this._visible || this.data.subjectsLoading) return
      return this.triggerEvent('retrysubjects')
    },

    openKnowledgeSubjectSheet() {
      if (!this._alive || !this._visible || this.data.knowledgeSubjectSheetClosing || !this.data.knowledgeDiagnosisSubjects.length) return
      this._reserveKnowledgeDiagnosisHeight()
      this.setData({
        knowledgeSubjectSheetVisible: true,
        knowledgeSubjectSheetSelectedId: this.data.knowledgeDiagnosisSubjectId,
      })
    },

    _reserveKnowledgeDiagnosisHeight() {
      if (typeof this.createSelectorQuery !== 'function') return
      this.createSelectorQuery().select('.knowledge-diagnosis-body').boundingClientRect(rect => {
        if (!this._alive || !this._visible || !rect) return
        const height = Math.ceil(rect.height)
        if (height > this.data.knowledgeDiagnosisBodyHeight) {
          this.setData({ knowledgeDiagnosisBodyHeight: height })
        }
      }).exec()
    },

    closeKnowledgeSubjectSheet(event) {
      if (event && event.detail && event.detail.completed) {
        this.setData({ knowledgeSubjectSheetVisible: false, knowledgeSubjectSheetClosing: false })
        this._cancelKnowledgeSubjectSheetClose()
        return Promise.resolve()
      }
      if (this._knowledgeSubjectSheetClosePromise) return this._knowledgeSubjectSheetClosePromise
      if (!this.data.knowledgeSubjectSheetVisible) return Promise.resolve()
      this.setData({ knowledgeSubjectSheetClosing: true })
      this._knowledgeSubjectSheetClosePromise = new Promise(resolve => {
        this._resolveKnowledgeSubjectSheetClose = resolve
        this._knowledgeSubjectSheetCloseTimer = setTimeout(() => {
          if (this._alive && this._visible) {
            this.setData({ knowledgeSubjectSheetVisible: false, knowledgeSubjectSheetClosing: false })
          }
          this._cancelKnowledgeSubjectSheetClose()
        }, KNOWLEDGE_SUBJECT_SHEET_EXIT_MS)
      })
      return this._knowledgeSubjectSheetClosePromise
    },

    _cancelKnowledgeSubjectSheetClose() {
      clearTimeout(this._knowledgeSubjectSheetCloseTimer)
      this._knowledgeSubjectSheetCloseTimer = null
      const resolve = this._resolveKnowledgeSubjectSheetClose
      this._resolveKnowledgeSubjectSheetClose = null
      this._knowledgeSubjectSheetClosePromise = null
      if (resolve) resolve()
    },

    preventKnowledgeSubjectSheetScroll() {},

    selectKnowledgeDiagnosisSubject(e) {
      if (!this._alive || !this._visible || this.data.knowledgeSubjectSheetClosing) return
      const id = Number(e.currentTarget.dataset.subjectId)
      if (!(this.data.knowledgeDiagnosisSubjects || []).some(item => item.subjectId === id)) return
      if (id === this.data.knowledgeDiagnosisSubjectId) return this.closeKnowledgeSubjectSheet()
      this._selectedKnowledgeSubjectId = id
      this.setData({ knowledgeSubjectSheetSelectedId: id })
      return this.loadKnowledgeDiagnosis(id, { closeSheet: true })
    },

    async loadKnowledgeDiagnosis(subjectId, options = {}) {
      const id = Math.max(0, Number(subjectId) || 0)
      if (!id || !this._alive || !this._visible) return null
      const subject = this.data.knowledgeDiagnosisSubjects.find(item => item.subjectId === id)
      const subjectName = subject ? subject.name : ''
      const selection = { knowledgeDiagnosisSubjectName: subjectName }
      const sheetClosed = options.closeSheet && this.data.knowledgeSubjectSheetVisible
        ? this.closeKnowledgeSubjectSheet() : null
      const force = Boolean(options && options.force)
      if (!force && this.data.knowledgeDiagnosisLoading && this.data.knowledgeDiagnosisSubjectId === id) {
        this.setData(selection)
        return null
      }
      const cached = this._knowledgeDiagnosisCache.get(id)
      // A cached selection must also invalidate any other subject's pending response.
      const seq = ++this._knowledgeDiagnosisSeq
      if (!force && cached && Date.now() - cached.loadedAt < 30000) {
        return this._applyCachedKnowledgeDiagnosis(cached, id, selection, sheetClosed, seq)
      }
      return this._fetchKnowledgeDiagnosis(id, selection, sheetClosed, seq)
    },

    async _applyCachedKnowledgeDiagnosis(cached, id, selection, sheetClosed, seq) {
      if (sheetClosed) await sheetClosed
      if (!this._alive || !this._visible || seq !== this._knowledgeDiagnosisSeq) return null
      this._commitKnowledgeDiagnosis(cached.snapshot, id, selection, seq)
      return cached.snapshot
    },

    async _fetchKnowledgeDiagnosis(id, selection, sheetClosed, seq) {
      const keepCurrent = this.data.knowledgeDiagnosisSubjectId === id && this.data.knowledgeDiagnosis
      try {
        let settled = false
        const request = api.get('/study-hub/knowledge-diagnosis', { subject_id: id, days: 30 }).then(
          raw => { settled = true; return raw },
          error => { settled = true; throw error },
        )
        const showLoading = () => {
          if (settled || !this._alive || !this._visible || seq !== this._knowledgeDiagnosisSeq) return
          this.setData({
            ...selection,
            knowledgeDiagnosisLoading: true,
            knowledgeDiagnosisError: '',
            knowledgeDiagnosisSubjectId: id,
            knowledgeDiagnosis: keepCurrent || null,
          })
        }
        // Fetch during the exit; fast results replace the card without a skeleton frame.
        const ready = sheetClosed ? sheetClosed.then(showLoading) : showLoading()
        // Promise.all returns an array; indexing avoids DevTools' slicedToArray helper chain.
        const results = await Promise.all([request, ready])
        const raw = results[0]
        if (!this._alive || !this._visible || seq !== this._knowledgeDiagnosisSeq) return null
        const snapshot = buildKnowledgeDiagnosisSnapshot(raw)
        if (!snapshot || snapshot.subjectId !== id) throw new Error('章节诊断学科不匹配')
        this._knowledgeDiagnosisLoadedAt = Date.now()
        this._knowledgeDiagnosisCache.set(id, { snapshot, loadedAt: this._knowledgeDiagnosisLoadedAt })
        this._commitKnowledgeDiagnosis(snapshot, id, selection, seq)
        return snapshot
      } catch (e) {
        if (sheetClosed) await sheetClosed
        if (!this._alive || !this._visible || seq !== this._knowledgeDiagnosisSeq) return null
        console.warn('[chapter-diagnosis] knowledge diagnosis load failed', e)
        this.setData({
          ...selection,
          knowledgeDiagnosisSubjectId: id,
          knowledgeDiagnosis: keepCurrent || null,
          knowledgeDiagnosisLoading: false,
          knowledgeDiagnosisError: '章节诊断暂不可用',
        })
        return null
      }
    },

    _commitKnowledgeDiagnosis(snapshot, id, selection, seq) {
      this.setData({
        ...selection,
        knowledgeDiagnosisLoading: false,
        knowledgeDiagnosisError: '',
        knowledgeDiagnosis: snapshot,
        knowledgeDiagnosisSubjectId: id,
      }, () => {
        if (!this._alive || !this._visible || seq !== this._knowledgeDiagnosisSeq) return
        this._reserveKnowledgeDiagnosisHeight()
        this._notifySubject(id)
      })
    },

    retryKnowledgeDiagnosis() {
      const id = this._preferredKnowledgeSubjectId()
      return this.loadKnowledgeDiagnosis(id, { force: true })
    },

    _notifySubject(id) {
      const subject = this.data.knowledgeDiagnosisSubjects.find(item => item.subjectId === id)
      if (subject) this.triggerEvent('subjectchange', { subjectId: id, subjectName: subject.name })
    },

    startKnowledgeDiagnosisPractice() {
      if (!this._alive || !this._visible || this.data.knowledgeDiagnosisLoading ||
        this.data.knowledgeSubjectSheetClosing || this.data.knowledgeDiagnosisError) return
      const diagnosis = this.data.knowledgeDiagnosis
      if (!diagnosis || !diagnosis.primary || !diagnosis.primary.knowledgePointId ||
        diagnosis.subjectId !== this.data.knowledgeDiagnosisSubjectId) return
      this.triggerEvent('start', { diagnosis })
    },

    openKnowledgeDiagnosisMap() {
      if (this.data.knowledgeDiagnosisLoading) return
      const diagnosis = this.data.knowledgeDiagnosis
      const subjectId = Number(diagnosis && diagnosis.subjectId) || Number(this.data.knowledgeDiagnosisSubjectId) || 0
      if (!subjectId) return
      wx.navigateTo({ url: `/subpackages/knowledge/knowledge-subject/index?subject_id=${subjectId}` })
    },

  },
})
