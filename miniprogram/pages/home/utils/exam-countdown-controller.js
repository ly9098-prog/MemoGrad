const { getExamCountdownSnapshot } = require('../../../utils/exam-countdown')
const { DAY_MS, getChinaDate, getChinaDayStartUtcMs } = require('../../../utils/china-time')

const examCountdownMethods = {
  _clearExamCountdown() {
    clearTimeout(this._examCountdownTimer)
    this._examCountdownTimer = null
  },

  _refreshExamCountdown() {
    this._clearExamCountdown()
    const now = Date.now()
    this.setData(getExamCountdownSnapshot(now))
    if (!this._alive || !this._visible) return
    const nextDay = getChinaDayStartUtcMs(getChinaDate(0, now)) + DAY_MS
    this._examCountdownTimer = setTimeout(() => {
      if (this._alive && this._visible) this._refreshExamCountdown()
    }, nextDay - now + 50)
  },
}

module.exports = { getExamCountdownSnapshot, examCountdownMethods }
