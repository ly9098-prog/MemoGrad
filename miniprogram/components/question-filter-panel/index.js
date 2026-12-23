const api = require('../../utils/api')
const { getChinaDate } = require('../../utils/china-time')
const dateFilter = require('./date-range')
const subjectTree = require('./subject-tree')

Component({
  properties: {
    visible: Boolean,
    pendingDays: Number,
    subjects: { type: Array, value: [] },
    subjectTree: { type: Array, value: [] },
    subjectCounts: { type: Array, value: [] },
    subjectsLoading: { type: Boolean, value: false },
    subjectsError: { type: Boolean, value: false },
    subjectId: { type: Number, value: 0 },
    errorTypes: { type: Array, value: [] },
    errorType: { type: String, value: '' },
    topic: { type: String, value: '' },
    preset: { type: String, value: '' },
    dateFrom: { type: String, value: '' },
    dateTo: { type: String, value: '' },
  },
  data: {
    datePresets: dateFilter.DATE_PRESETS,
    selectedDatePreset: '',
    draftDateFrom: '',
    draftDateTo: '',
    dateRangeText: '',
    dateFilterError: '',
    filterToday: '',
    subjectRows: [],
    subjectTotal: 0,
    subjectLayoutKey: '',
  },
  observers: {
    visible(value) {
      if (!value) return
      this._syncToday()
      this.syncDates(this.data.preset, this.data.dateFrom, this.data.dateTo)
      this.syncSubjectTree(true)
    },
    'preset, dateFrom, dateTo'(preset, dateFrom, dateTo) {
      if (this._dateSource !== [preset, dateFrom, dateTo].join(':')) this.syncDates(preset, dateFrom, dateTo)
    },
    'subjectTree, subjects, subjectCounts'() { this.syncSubjectTree(false) },
    subjectId() { this.syncSubjectTree(false) },
  },
  lifetimes: {
    attached() { this._syncToday() },
  },
  pageLifetimes: {
    show() { this._syncToday() },
  },
  methods: {
    syncSubjectTree(reset) {
      const tree = subjectTree.normalizeTree(this.data.subjectTree && this.data.subjectTree.length ? this.data.subjectTree : this.data.subjects)
      this._subjectTree = subjectTree.pruneTree(tree, this.data.subjectCounts)
      if (!this._subjectExpanded || !this._subjectTreeReady) {
        this._subjectExpanded = subjectTree.initialExpanded(this._subjectTree, this.data.subjectId)
      } else if (reset) {
        Object.assign(this._subjectExpanded, subjectTree.selectedAncestors(this._subjectTree, this.data.subjectId))
      }
      this._subjectTreeReady = this._subjectTree.length > 0
      this.setData({ subjectRows: subjectTree.treeRows(this._subjectTree, this._subjectExpanded, this.data.subjectId),
        subjectLayoutKey: JSON.stringify(this._subjectExpanded),
        subjectTotal: this._subjectTree.reduce((sum, node) => sum + node.count, 0) })
    },
    toggleSubject(e) {
      const value = e.currentTarget.dataset.value
      if (!this.data.subjectRows.some(row => row.value === Number(value) && row.branch && row.visible)) return
      this._subjectExpanded = { ...this._subjectExpanded, [value]: !this._subjectExpanded[value] }
      this.setData({ subjectRows: subjectTree.treeRows(this._subjectTree, this._subjectExpanded, this.data.subjectId),
        subjectLayoutKey: JSON.stringify(this._subjectExpanded) })
    },
    onSubjectTransitionEnd() {
      const reader = this.selectComponent('#filterReader')
      if (reader) reader.scheduleMeasure()
    },
    _syncToday() { this.setData({ filterToday: getChinaDate(0, api.now()) }) },
    syncDates(preset, dateFrom, dateTo) {
      // Subject changes can resend the same props while a custom range is being edited.
      this._dateSource = [preset, dateFrom, dateTo].join(':')
      this.setData({
        selectedDatePreset: preset,
        draftDateFrom: dateFrom,
        draftDateTo: dateTo,
        dateRangeText: dateFilter.rangeLabel(dateFrom, dateTo),
        dateFilterError: '',
      })
    },
    reset() {
      this.syncDates('', '', '')
      this.triggerEvent('reset')
    },
    cancel() { this.triggerEvent('cancel') },
    apply() {
      if (this.data.selectedDatePreset === 'custom' && !this.applyDateRange()) return
      this.triggerEvent('apply')
    },
    retrySubjects() { this.triggerEvent('retrysubjects') },
    clearTopic() { this.triggerEvent('cleartopic') },
    selectSubject(e) { this.triggerEvent('subjectchange', { value: e.currentTarget.dataset.value }) },
    selectErrorType(e) { this.triggerEvent('errorchange', { value: e.currentTarget.dataset.value }) },
    selectDatePreset(e) {
      this._syncToday()
      const preset = String(e.currentTarget.dataset.value || '')
      if (!dateFilter.DATE_PRESETS.some(item => item.value === preset)) return
      if (preset === 'custom') {
        if (this.data.selectedDatePreset === 'custom') return
        const fallback = dateFilter.presetRange('week', api.now())
        this.setData({
          selectedDatePreset: preset,
          draftDateFrom: this.data.dateFrom || fallback.dateFrom,
          draftDateTo: this.data.dateTo || fallback.dateTo,
          dateFilterError: '',
        })
        return
      }
      const range = dateFilter.presetRange(preset, api.now())
      this.syncDates(preset, range.dateFrom, range.dateTo)
      this.triggerEvent('datechange', { preset, ...range })
    },
    onDateFromChange(e) { this.setData({ draftDateFrom: e.detail.value, dateFilterError: '' }) },
    onDateToChange(e) { this.setData({ draftDateTo: e.detail.value, dateFilterError: '' }) },
    applyDateRange() {
      this._syncToday()
      const dateFrom = this.data.draftDateFrom
      const dateTo = this.data.draftDateTo
      const error = dateFilter.validateRange(dateFrom, dateTo)
      if (error) {
        this.setData({ dateFilterError: error })
        return false
      }
      this.triggerEvent('datechange', { preset: 'custom', dateFrom, dateTo })
      return true
    },
  },
})
