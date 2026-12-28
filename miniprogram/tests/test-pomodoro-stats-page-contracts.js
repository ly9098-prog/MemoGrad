const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')
const { fixture } = require('./helpers/pomodoro-stats-page-fixture')
const plain = value => JSON.parse(JSON.stringify(value))
const pageDir = path.resolve(__dirname, '../subpackages/productivity/pomodoro-stats')
const GETTERS = [
  "_getPageInitController",
  "_getSettingsController",
  "_getLifecycleController",
  "_getDynamicRefreshController",
  "_getThemeSyncController",
  "_getSubjectMetaController",
  "_getCumulativeRefreshController",
  "_getCumulativeStartController",
  "_getDistributionCommitController",
  "_getDistributionLoadController",
  "_getDistributionEntryController",
  "_getSelectDateController",
  "_getDayStartEntryController",
  "_getSaveDayStartController",
  "_getDateNavigationController",
  "_getTrendAnimationController",
  "_getChartModeController",
  "_getDeferredHistoryController",
  "_getDurationAnimationController",
  "_getPieAnimationController",
  "_getPieLabelRevealController",
  "_getStartAnimationsController",
  "_getCancelWorkController",
  "_getPieTapController",
  "_getCloseDetailController"
]

for (const name of GETTERS) {
  test(name + ' retains page-local cached controller and dynamic state/platform callbacks', () => {
    const f = fixture(), other = fixture()
    const instance = f.page[name]()
    assert.equal(f.page[name](), instance)
    assert.equal(f.instances.length, 1)
    assert.notEqual(other.page[name](), instance)
    f.page.data = { ...f.page.data, selectedDate: '2026-10-28', _todayDate: '2026-10-29',
      subjects: [{ id: 7 }], history: [{ id: 8 }], chartMode: 'bar' }
    f.page._alive = true
    f.page._isVisible = true
    f.page._requestId = 17
    const options = instance.options
    if (options.isAlive) assert.equal(options.isAlive(), true)
    if (options.getSelectedDate) assert.equal(options.getSelectedDate(), '2026-10-28')
    if (options.getTodayDate) assert.equal(options.getTodayDate(), '2026-10-29')
    if (options.getSubjects) assert.equal(options.getSubjects(), f.page.data.subjects)
    if (options.getHistory) assert.equal(options.getHistory(), f.page.data.history)
    if (options.getRequestId) assert.equal(options.getRequestId(), 17)
    if (options.getChartMode) assert.equal(options.getChartMode(), 'bar')
    if (options.showToast) {
      const wx = { showToast(value) { assert.equal(this, wx); assert.equal(value.title, 'late') } }
      f.context.wx = wx
      options.showToast('late')
    }
  })
}

test('page load preserves initialization identity, private writes then patch and current init hook', () => {
  const f = fixture(), internal = { _alive: true }, data = { selectedDate: '2026-10-29' }
  f.page._getPageInitController = () => ({ initialize: () => ({ internal, data }) })
  f.page._init = function () { assert.equal(this, f.page); f.calls.push(['init', this._alive]) }
  assert.equal(f.page.onLoad(), undefined)
  assert.deepEqual(f.calls, [['setData', data], ['init', true]])
})

test('settings and metadata start in parallel and handle metadata rejection independently', async () => {
  const f = fixture()
  let done
  f.page._ensureSettings = () => new Promise(resolve => { done = resolve })
  f.page._ensureSubjectMeta = () => { f.calls.push(['meta']); return Promise.reject(Error('meta')) }
  const result = f.page._init()
  assert.equal(f.calls[0][0], 'meta')
  done()
  await result
  await Promise.resolve()
  assert.deepEqual(f.calls.map(row => row[0]), ['meta', 'warn'])
  const error = Error('settings')
  f.page._ensureSettings = () => Promise.reject(error)
  await assert.rejects(f.page._init(), value => value === error)
})

test('timer shorthand ports capture current timer once while wrapped lifecycle timer stays dynamic', () => {
  const f = fixture(), first = f.context.setTimeout
  const options = f.page._getDynamicRefreshController().options
  const lifecycle = f.page._getLifecycleController().options
  const replacement = () => 98
  f.context.setTimeout = replacement
  assert.equal(options.setTimeout, first)
  f.context.wx = {}
  assert.equal(lifecycle.nextTick(() => {}), undefined)
  assert.equal(options.setTimeout, first)
})

test('folding the legend only changes its visibility and preserves the current range', () => {
  const { page, calls } = fixture()
  page.data.distributionDurationText = '3时20分'
  assert.equal(page.data.legendCollapsed, false)
  page.toggleSubjectLegend()
  page.toggleSubjectLegend()
  assert.deepEqual(plain(calls), [
    ['setData', { legendCollapsed: true }],
    ['setData', { legendCollapsed: false }],
  ])
  assert.equal(page.data.distributionDurationText, '3时20分')
})

test('distribution commit retains live render hooks, raw array identity and setData callback', () => {
  const f = fixture(), options = f.page._getDistributionCommitController().options, rows = []
  options.setRawSubjects(rows)
  assert.equal(f.page._distributionRawSubjects, rows)
  f.page._renderPieChart = function (...args) { assert.equal(this, f.page); return args }
  assert.deepEqual(options.renderPie(1, false), [1, false])
  let called = false
  options.setData({ distributionHasData: true }, () => { called = true })
  assert.equal(called, true)
})

test('cancel wiring preserves frame receiver and cleanup failures before timer reset', () => {
  const f = fixture(), options = f.page._getCancelWorkController().options
  const node = { cancelAnimationFrame(id) { assert.equal(this, node); assert.equal(id, 4) } }
  options.cancelFrame(4, node)
  options.cancelFrame(0, node)
  f.page._animTimer = 9
  const error = Error('timer')
  f.context.clearTimeout = () => { throw error }
  assert.throws(() => options.clearAnimTimer(), value => value === error)
  assert.equal(f.page._animTimer, 9)
})

test('cache reset keeps fresh cache object and current shade cache receiver', () => {
  const f = fixture(), old = {}, cache = { reset() { assert.equal(this, cache); f.calls.push(['reset']) } }
  f.page._pieRenderCache = old
  f.page._shadeColorCache = cache
  f.page._resetPieCache()
  assert.notEqual(f.page._pieRenderCache, old)
  assert.deepEqual(plain(f.page._pieRenderCache), { sectors: null, wallSteps: null, labelLayout: null })
  assert.deepEqual(f.calls, [['reset']])
})

test('cumulative customized branch retains lifetimeStart only and skips summary hook', () => {
  const f = fixture()
  f.page._cumulativeCustomized = true
  f.page._cumulativeSummaryPatch = () => { throw Error('unexpected summary') }
  assert.deepEqual(plain(f.page._buildCumulativePatch({}, '2026-10-01')), { lifetimeStartDate: '2026-10-01' })
  f.page._cumulativeCustomized = false
  f.page._cumulativeSummaryPatch = (summary, start) => { assert.equal(summary.start_date, start); return { total: 7 } }
  assert.deepEqual(plain(f.page._buildCumulativePatch({ start_date: 'old' }, 'new')), { lifetimeStartDate: 'new', total: 7 })
})

test('duration display patch uses current segments hook and reveal option', () => {
  const f = fixture(), value = {}
  const calls = []
  f.page._buildDurationSegments = (input, reveal) => { calls.push([input, reveal]); return [{ type: 'num', key: 'pos-0', input, reveal }] }
  const patch = f.page._getTodayDurationDisplayPatch(value)
  assert.equal(patch._dispTodayDurationText, value)
  assert.deepEqual(plain(patch._dispTodayDurationSegments), [{ type: 'num', key: 'pos-0', input: value, reveal: false }])
  const revealPatch = f.page._getTodayDurationDisplayPatch(value, { reveal: true })
  assert.equal(revealPatch._dispTodayDurationText, value)
  assert.deepEqual(plain(revealPatch._dispTodayDurationSegments), [{ type: 'num', key: 'pos-0', input: value, reveal: true }])
  const revision = f.page._durationRevealRevision
  const again = f.page._getTodayDurationDisplayPatch(value, { reveal: true })
  assert.equal(again._dispTodayDurationSegments[0].key, revealPatch._dispTodayDurationSegments[0].key)
  assert.equal(f.page._durationRevealRevision, revision, 'the same date/value cannot restart an entrance')
  f.page.data.selectedDate = '2026-11-19'
  f.page._getTodayDurationDisplayPatch(value, { reveal: true })
  assert.equal(f.page._durationRevealRevision, revision + 1, 'a new selected date still has its own entrance')
  f.page._getTodayDurationDisplayPatch('30分钟', { reveal: true })
  assert.equal(f.page._durationRevealRevision, revision + 2, 'a changed final duration still enters')
  assert.deepEqual(calls, [[value, false], [value, true], [value, true], [value, true], ['30分钟', true]])
})

test('initial duration segments match the formatter contract', () => {
  const f = fixture()
  assert.deepEqual(
    plain(f.page._buildDurationSegments('0分钟')),
    plain(f.page.data._dispTodayDurationSegments)
  )
})

test('daily duration uses alternating digit reveal animation', () => {
  const f = fixture()
  const patch = f.page._getTodayDurationDisplayPatch('2时58分', { reveal: true })
  const digits = plain(patch._dispTodayDurationSegments).filter(item => item.type === 'num')
  assert.deepEqual(digits.map(item => item.direction), ['top', 'bottom', 'top'])
  assert.deepEqual(digits.map(item => item.delay), [0, 64, 128])
  assert.deepEqual(digits.map(item => item.text), ['2', '5', '8'])
  const wxml = fs.readFileSync(path.join(pageDir, 'index.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(pageDir, 'index.wxss'), 'utf8')
  const shared = fs.readFileSync(path.join(pageDir, '../../../styles/number-reveal.wxss'), 'utf8')
  assert.match(wxml, /wx:key="key"/)
  assert.match(wxml, /daily-duration-digit-\{\{item\.direction\}\}/)
  assert.match(wxml, /animation-delay: \{\{item\.delay\}\}ms/)
  assert.match(wxss, /@import '\.\.\/\.\.\/\.\.\/styles\/number-reveal\.wxss'/)
  assert.match(shared, /\.duration-reveal-playing \.daily-duration-digit-top/)
  assert.match(shared, /\.duration-reveal-playing \.daily-duration-digit-bottom/)
  assert.match(shared, /prefers-reduced-motion: reduce[\s\S]*daily-duration-digit/)
})

test('date event forwards raw value and preserves undefined return', () => {
  const f = fixture(), values = []
  f.page._selectDate = value => { values.push(value); return 7 }
  assert.equal(f.page.onDateChange({ detail: { value: 'raw' } }), undefined)
  f.page.onDateChange(null)
  f.page.onDateChange({ detail: {} })
  assert.deepEqual(values, ['raw', '', undefined])
})

test('load view overrides are followed by authoritative current state and late formatter hooks', () => {
  const f = fixture()
  f.page.data.subjects = [{ current: true }]
  f.page.data.distributionHasData = true
  f.page.data.distributionRangeStart = 'keep-start'
  f.page.data.distributionRangeEnd = 'keep-end'
  f.page._fmtMin = sec => 'min:' + sec
  f.page._formatSession = item => ({ session: item.id })
  f.page._formatSelectedDurationLabel = value => 'label:' + value
  f.page._hasDistributionData = rows => rows.length > 0
  f.page._formatPieDateLabel = value => 'pie:' + value
  f.page._getTodayDurationDisplayPatch = text => ({ _dispTodayDurationText: text })
  f.page._buildCumulativePatch = () => ({ cumulativeSessions: 9 })
  const view = f.page._buildLoadViewState({ stats: {}, summary: { sessions: 2, duration_sec: 60 },
    lifetime: {}, trends: [], effectiveHistory: { items: [{ id: 3 }], total: 1 },
    effectiveDate: '2026-10-28', authoritativeToday: '2026-10-29', willAnimate: false,
    displayDaySubjects: false, currentSubjects: ['ignored'] })
  assert.equal(view.dataPatch.subjects, f.page.data.subjects)
  assert.equal(view.dataPatch.distributionRangeStart, 'keep-start')
  assert.equal(view.dataPatch.todayDurationText, 'min:60')
  assert.deepEqual(plain(view.dataPatch.history), [{ session: 3 }])
  assert.equal(view.dataPatch.cumulativeSessions, 9)
})

test('stats backdrop layers stay theme-aware, non-interactive and behind content', () => {
  const wxml = fs.readFileSync(path.join(pageDir, 'index.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(pageDir, 'index.wxss'), 'utf8')

  assert.match(wxml, /^<view class="page theme-\{\{themeMode\}\}">\s*<view class="page-backdrop" aria-hidden="true">/)
  assert.match(wxml, /stats-atmosphere-top-\{\{themeMode\}\}\.svg/)
  assert.match(wxml, /stats-atmosphere-bottom-\{\{themeMode\}\}\.svg/)
  for (const theme of ['light', 'dark']) {
    for (const layer of ['top', 'bottom']) {
      const file = path.join(pageDir, 'assets', `stats-atmosphere-${layer}-${theme}.svg`)
      assert.ok(fs.existsSync(file), `${file} should exist`)
      assert.ok(fs.statSync(file).size < 20 * 1024, `${file} should stay lightweight`)
      assert.match(fs.readFileSync(file, 'utf8'), /^<svg[^>]+viewBox="0 0 750 \d+"/)
    }
  }
  assert.match(wxss, /\.page\s*\{[^}]*--desk-top:\s*#fafbfc/)
  assert.match(wxss, /\.page\.theme-dark\s*\{[^}]*--desk-top:\s*#15191c/)
  assert.match(wxss, /\.page-backdrop\s*\{[^}]*pointer-events:\s*none/)
  assert.match(wxss, /\.page-inner\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*1/)
  assert.match(wxss, /\.backdrop-art-bottom\s*\{[^}]*bottom:\s*0/)
})

test('date controls are circular and chart mode panes share a stable stage height', () => {
  const wxml = fs.readFileSync(path.join(pageDir, 'index.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(pageDir, 'index.wxss'), 'utf8')

  assert.match(wxml, /class="chart-mode-panes"/)
  assert.match(wxml, /chart-mode-pane \{\{chartMode === 'pie' \? 'chart-mode-pane-active' : ''\}\}/)
  assert.match(wxml, /chart-mode-pane trend \{\{chartMode === 'bar' \? 'chart-mode-pane-active' : ''\}\}/)
  assert.match(wxss, /\.daily-date-nav-btn\s*\{[^}]*border-radius:\s*50%/)
  assert.match(wxss, /\.daily-date-nav-pressed\s*\{[^}]*transform:\s*scale\(\.96\)/)
  assert.match(wxss, /\.chart-stage\s*\{[^}]*height:\s*448rpx/)
  assert.match(wxss, /\.trend-stage\s*\{[^}]*height:\s*448rpx/)
  assert.match(wxss, /\.chart-mode-pane\s*\{[^}]*grid-area:\s*1\s*\/\s*1/)
  assert.match(wxss, /\.chart-mode-pane-active\s*\{[^}]*transition:\s*opacity/)
  assert.match(wxss, /\.chart-mode-pane, \.chart-mode-pane-active \{ transition: none/)
})

test('pomodoro native theme applies dark navigation and window backgrounds', () => {
  const themeFiles = [
    '../subpackages/productivity/utils/pomodoro-theme.js',
    '../pages/pomodoro/utils/pomodoro-theme.js',
  ]

  for (const relativeFile of themeFiles) {
    const calls = []
    const sandbox = {
      module: { exports: {} },
      exports: {},
      require(request) {
        assert.equal(request, '../../../utils/storage')
        return {
          KEYS: { USER: 'user' },
          get: key => {
            if (key === 'user') return { id: 7 }
            if (key === 'pomodoro_theme:7') return 'dark'
            return null
          },
        }
      },
      wx: {
        setNavigationBarColor: options => calls.push(['navigation', options]),
        setBackgroundColor: options => calls.push(['background', options]),
        setBackgroundTextStyle: options => calls.push(['textStyle', options]),
      },
    }
    vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, relativeFile), 'utf8'), sandbox)
    const theme = sandbox.module.exports
    assert.equal(theme.getTheme(), 'dark')
    theme.applyNativeTheme(theme.getTheme())
    assert.equal(calls[0][1].backgroundColor, '#15191C')
    assert.equal(calls[0][1].frontColor, '#ffffff')
    assert.deepEqual(plain(calls[1][1]), {
      backgroundColor: '#15191C',
      backgroundColorTop: '#15191C',
      backgroundColorBottom: '#15191C',
    })
    assert.deepEqual(plain(calls[2][1]), { textStyle: 'light' })
  }
})
