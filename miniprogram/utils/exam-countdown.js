const {
  DAY_MS,
  getChinaWallParts,
  getChinaDayStartUtcMs,
  chinaCalendarDayDiff,
} = require('./china-time')

// Keyed by exam calendar year, rather than admission year.
// 2027 admission exam: https://yz.chsi.com.cn/kyzx/jybzc/202609/20260924/2293971512.html
const CONFIRMED_EXAMS = {
  2026: { start: '2026-12-19', end: '2026-12-20' },
}

function getExamSchedule(year) {
  if (CONFIRMED_EXAMS[year]) return { ...CONFIRMED_EXAMS[year], estimated: false }
  // Estimate the penultimate December weekend until an official schedule is
  // added. Always label the estimate; this is not an official scheduling rule.
  const lastDay = new Date(Date.UTC(year, 11, 31)).getUTCDay()
  const saturday = 31 - ((lastDay + 1) % 7) - 7
  return { start: `${year}-12-${saturday}`, end: `${year}-12-${saturday + 1}`, estimated: true }
}

function getExamCountdownSnapshot(now = Date.now()) {
  let year = getChinaWallParts(now).year
  let schedule = getExamSchedule(year)
  if (now >= getChinaDayStartUtcMs(schedule.end) + DAY_MS) {
    schedule = getExamSchedule(++year)
  }
  const days = Math.max(0, chinaCalendarDayDiff(now, getChinaDayStartUtcMs(schedule.start)))
  return {
    examCountdownDays: days,
    examCountdownLabel: schedule.estimated ? '考研 · 预计' : '考研倒计时',
    examCountdownDate: schedule.start,
    examCountdownOngoing: days === 0,
  }
}

module.exports = { getExamCountdownSnapshot }
