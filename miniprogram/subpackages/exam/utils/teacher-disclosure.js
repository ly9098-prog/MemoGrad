const emptyState = () => ({ teacherActionsExpanded: false, teacherExtraMounted: false,
  teacherExtraVisible: false, teacherExtraHeight: 0, teacherExtraClosing: false })

const methods = {
  _clearTeacherExtraTimers() {
    this._teacherExtraSequence = (this._teacherExtraSequence || 0) + 1
    ;(this._teacherExtraTimers || []).forEach(clearTimeout)
    this._teacherExtraTimers = []
  },

  _teacherExtraLater(callback, delay) {
    const sequence = this._teacherExtraSequence
    const timer = setTimeout(() => {
      if (sequence === this._teacherExtraSequence && this._pageAlive && this.data.teacherSheetVisible) callback()
    }, delay)
    this._teacherExtraTimers.push(timer)
  },

  resetTeacherDisclosure() {
    this._clearTeacherExtraTimers()
    this.setData(emptyState())
  },

  toggleTeacherActions() {
    if (!this.data.teacherSheetVisible || this.data.teacherLoading) return
    const expanded = !this.data.teacherActionsExpanded
    this._clearTeacherExtraTimers()
    if (!expanded) {
      this.setData({ teacherActionsExpanded: false, teacherExtraVisible: false, teacherExtraClosing: true, teacherExtraHeight: 0 })
      this._teacherExtraLater(() => this.onTeacherExtraTransitionEnd(), 234)
      return
    }
    const sequence = this._teacherExtraSequence
    this.setData({ teacherActionsExpanded: true, teacherExtraMounted: true, teacherExtraClosing: false }, () => {
      this._measureTeacherExtra(rect => {
        if (sequence !== this._teacherExtraSequence || !this._pageAlive || !this.data.teacherSheetVisible) return
        if (!(rect && rect.height > 0)) return this.resetTeacherDisclosure()
        this.setData({ teacherExtraHeight: Math.ceil(rect.height), teacherExtraVisible: true })
      })
    })
  },

  onTeacherExtraTransitionEnd(event) {
    if (event && event.detail && event.detail.propertyName && !/clip-path$/.test(event.detail.propertyName)) return
    if (!this._pageAlive || !this.data.teacherSheetVisible || this.data.teacherActionsExpanded || !this.data.teacherExtraMounted) return
    this._clearTeacherExtraTimers()
    this.setData({ teacherExtraMounted: false, teacherExtraClosing: false })
  },
}

module.exports = { emptyState, methods }
