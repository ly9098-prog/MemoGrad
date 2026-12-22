function createDistributionLoadController(options) {
  let seq = 0
  return {
    async load(period, animate = true) {
      const normalized = ['day', 'week', 'month', 'custom'].includes(period) ? period : 'day'
      const anchor = options.getSelectedDate()
      const range = options.resolveDistributionRange(normalized, anchor)
      if (!range.start || !range.end) return

      if (normalized === 'day') {
        options.setData({
          distributionPeriod: 'day',
          distributionError: false,
          distributionRangeStart: range.start,
          distributionRangeEnd: range.end,
        })
        options.commitDistributionSubjects(options.getDaySubjectsRaw(), animate)
        return
      }

      const current = (seq += 1)
      options.setRequestSeq(current)
      const silent = prepareRange(options, normalized, range, animate)
      const isCurrent = () => options.isAlive() && current === options.getRequestSeq() &&
        anchor === options.getSelectedDate() && normalized === options.getDistributionPeriod() &&
        range.start === options.getDistributionRangeStart() && range.end === options.getDistributionRangeEnd()
      try {
        const [summary] = await Promise.all([
          options.getRangeSummary(range.start, range.end),
          options.ensureSubjectMeta().catch(() => null),
        ])
        if (!isCurrent()) return
        const subjects = (summary && summary.subjects) || []
        if (silent && JSON.stringify(subjects) === JSON.stringify(options.getRawSubjects())) return
        options.commitDistributionSubjects(subjects, animate)
      } catch (e) {
        if (!isCurrent()) return
        options.logError('加载区间专注分布失败', e)
        if (silent) return
        options.setData({ pieLoading: false, distributionError: true })
        options.showToast('分布统计加载失败')
      }
    },
  }
}

function prepareRange(options, normalized, range, animate) {
  const silent = !animate && !options.hasDistributionError() &&
    normalized === options.getDistributionPeriod() && range.start === options.getDistributionRangeStart() &&
    range.end === options.getDistributionRangeEnd()
  if (!silent) {
    options.setData({
      distributionPeriod: normalized,
      distributionRangeStart: range.start,
      distributionRangeEnd: range.end,
      pieLoading: true,
      distributionError: false,
      selectedSubjectDetail: null,
      _selectedSubject: null,
    })
  }
  return silent
}

module.exports = {
  createDistributionLoadController,
}
