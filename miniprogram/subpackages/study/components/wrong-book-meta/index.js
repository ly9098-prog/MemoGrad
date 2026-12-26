const { buildAnalysisSections } = require('./analysis-view')

Component({
  options: { multipleSlots: true },
  properties: {
    card: Boolean,
    hasSource: Boolean,
    subject: String,
    subjectCode: String,
    analysis: String,
    blindMode: Boolean,
    wrongCount: Number,
    status: String,
    tone: String,
    mastery: Number,
    reviewCount: Number,
    lastError: String,
    reason: String,
  },
  data: { expanded: false, analysisExpanded: false, analysisMounted: false, analysisSections: [] },
  observers: {
    'blindMode, analysis'() {
      this.setData({ analysisExpanded: false, analysisMounted: false, analysisSections: [] })
    },
  },
  methods: {
    openQuestion() {
      if (this.data.blindMode) {
        this.openDetail()
        return
      }
      const analysisSections = this.data.analysisMounted ? this.data.analysisSections : buildAnalysisSections(this.data.analysis)
      this.setData({ analysisExpanded: !this.data.analysisExpanded, analysisMounted: true, analysisSections })
    },
    openDetail() {
      this.triggerEvent('open')
    },
    stopTap() {},
    toggle() {
      this.setData({ expanded: !this.data.expanded })
    },
  },
})
