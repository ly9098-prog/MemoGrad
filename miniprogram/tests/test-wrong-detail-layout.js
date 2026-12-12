const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { questionHeading } = require('../subpackages/study/utils/question-heading')
const { fixture, deferred } = require('./helpers/wrong-detail-navigation-fixture')

function layout(platform = {}) {
  const filename = path.resolve(__dirname, '../subpackages/study/components/wrong-detail-layout/index.js')
  let definition
  const scrolls = []
  const wx = { pageScrollTo(value) { scrolls.push(value) }, ...platform }
  const navigation = { exports: {} }
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../utils/navigation.js'), 'utf8'), { module: navigation, wx })
  const nativeRequire = createRequire(filename)
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    Component(value) { definition = value },
    require: request => request === '../../../../utils/navigation' ? navigation.exports : nativeRequire(request), wx,
  }, { filename })
  const c = { ...definition.methods, data: structuredClone(definition.data), events: [],
    setData(value, callback) { Object.assign(this.data, value); if (callback) callback() },
    triggerEvent(name, value) { this.events.push({ name, value }) } }
  for (const [key, prop] of Object.entries(definition.properties)) c.data[key] = prop.value
  return { c, definition, scrolls, setQuestion(value) {
    c.data.question = value; definition.observers.question.call(c, value)
  } }
}

test('detail layout measures the same live navigation height on attach and resize', () => {
  let status = 44
  const f = layout({ getWindowInfo: () => ({ statusBarHeight: status, windowWidth: 393 }),
    getMenuButtonBoundingClientRect: () => ({ top: status + 6, height: 32 }) })
  f.definition.lifetimes.attached.call(f.c)
  assert.equal(f.c.data.navHeight, 88)
  status = 59
  f.definition.pageLifetimes.resize.call(f.c)
  assert.equal(f.c.data.navHeight, 103)
  assert.equal(f.c.data.activeTab, 'question')
})

test('heading uses recorded knowledge metadata, rejects malformed values and does not invent a topic', () => {
  assert.equal(questionHeading({ knowledge_points: [{ name: '补码与规格化' }], question_type: 'multiple_choice' }).title, '补码与规格化')
  assert.equal(questionHeading({ knowledge_point_name: ' Cache ', knowledge_points: ['其他'] }).title, 'Cache')
  assert.equal(questionHeading({ knowledgePoints: ['流水线'], type: 'fill_blank' }).typeLabel, '填空题')
  assert.equal(questionHeading({ knowledge_points: {}, topic: { name: '对象' }, title: '真实题目标题' }).title, '真实题目标题')
  assert.equal(questionHeading({ knowledge_points: null, topic: {} }).title, '这道题，重新弄懂')
  assert.equal(questionHeading({ question_type: 'multi_blank_multiple_choice' }).typeLabel, '多空多选')
})

test('tabs default to the original question, retain visited panels and reset to original after navigation', () => {
  const f = layout(), tap = tab => f.c.switchTab({ currentTarget: { dataset: { tab } } })
  assert.equal(f.c.data.activeTab, 'question')
  f.setQuestion({ id: 1, title: '第一题' }); tap('review'); tap('ask')
  assert.equal(f.c.data.activeTab, 'ask')
  assert.deepEqual(Object.keys(f.c.data.visitedTabs).sort(), ['ask', 'question', 'review'])
  f.setQuestion({ id: 1, title: '补充知识点' })
  assert.equal(f.c.data.activeTab, 'ask')
  assert.equal(f.c.data.heading.title, '补充知识点')
  f.setQuestion({ id: 2, title: '第二题' })
  assert.equal(f.c.data.activeTab, 'question')
  assert.deepEqual(Object.keys(f.c.data.visitedTabs), ['question'])
  const count = f.scrolls.length
  tap('question'); tap('invalid'); assert.equal(f.scrolls.length, count)
  f.c.data.switching = true; tap('review')
  assert.equal(f.c.data.activeTab, 'question')
  f.c.data.switching = false; f.c.data.blind = true; tap('review')
  assert.equal(f.c.data.activeTab, 'question')
})

test('tabs give immediate feedback, restore reading positions and reject stale question/tap/unload callbacks', () => {
  const pending = []
  const f = layout({ createSelectorQuery() { const query = { selectViewport() { return query }, scrollOffset(cb) { pending.push(cb); return query }, exec() {} }; return query } })
  const tap = tab => f.c.switchTab({ currentTarget: { dataset: { tab } } })
  f.setQuestion({ id: 1 }); tap('review')
  assert.equal(f.c.data.pendingTab, 'review')
  assert.equal(f.c.data.activeTab, 'question')
  pending.shift()({ scrollTop: 280 })
  tap('question'); pending.shift()({ scrollTop: 12 })
  assert.equal(f.scrolls.at(-1).scrollTop, 280)
  tap('ask'); f.setQuestion({ id: 2 }); pending.shift()({ scrollTop: 80 })
  assert.equal(f.c.data.activeTab, 'question')
  tap('review'); tap('ask'); pending.shift()({ scrollTop: 40 })
  assert.equal(f.c.data.activeTab, 'question')
  pending.shift()({ scrollTop: 50 }); assert.equal(f.c.data.activeTab, 'ask')
  assert.equal(f.c.data.pendingTab, '')
  tap('question'); pending.shift()({ scrollTop: 18 })
  assert.equal(f.scrolls.at(-1).scrollTop, 50)
  tap('review'); tap('question'); pending.shift()({ scrollTop: 10 })
  assert.equal(f.c.data.activeTab, 'question')
  assert.equal(f.c.data.pendingTab, '')
  tap('review'); f.definition.lifetimes.detached.call(f.c); pending.shift()({ scrollTop: 10 })
  assert.equal(f.c.data.activeTab, 'question')
})

test('a navigation lock cancels pending tab feedback and prevents a delayed commit', () => {
  let callback
  const f = layout({ createSelectorQuery() { const q = { selectViewport: () => q, scrollOffset(cb) { callback = cb; return q }, exec() {} }; return q } })
  f.setQuestion({ id: 1 })
  f.c.switchTab({ currentTarget: { dataset: { tab: 'ask' } } })
  f.c.data.switching = true; f.definition.observers.switching.call(f.c, true)
  assert.equal(f.c.data.pendingTab, '')
  f.c.data.switching = false; callback({ scrollTop: 10 })
  assert.equal(f.c.data.activeTab, 'question')
})

test('diagnosis and navigation cannot bypass blind reveal, switching locks or sequence bounds', () => {
  const { c } = layout()
  Object.assign(c.data, { blind: true, revealed: false, currentIndex: 0, totalCount: 2 })
  c.openDiagnosis(); c.navigate(-1); assert.equal(c.events.length, 0)
  c.openMore(); assert.equal(c.events.at(-1).name, 'more')
  c.data.revealed = true; c.openDiagnosis(); assert.equal(c.events.at(-1).name, 'diagnosis')
  c.navigate(1); assert.equal(c.events.at(-1).value.index, 1)
  c.data.currentIndex = 1; const count = c.events.length
  c.navigate(1); assert.equal(c.events.length, count)
  c.data.switching = true; c.navigate(-1); c.openMore(); c.openDiagnosis()
  assert.equal(c.events.length, count)
})

test('blind dock windows its progress dots and reuses guarded question navigation', () => {
  const { c, definition } = layout()
  const update = (currentIndex, totalCount) => {
    Object.assign(c.data, { currentIndex, totalCount })
    definition.observers['currentIndex, totalCount'].call(c, currentIndex, totalCount)
    return c.data.blindDots.map(dot => dot.index)
  }
  assert.deepEqual(Array.from(update(0, 4)), [0, 1, 2, 3])
  assert.deepEqual(Array.from(update(55, 100)), [53, 54, 55, 56, 57])
  assert.deepEqual(Array.from(update(99, 100)), [95, 96, 97, 98, 99])
  c.stepBlind({ currentTarget: { dataset: { step: 1 } } })
  assert.equal(c.events.length, 0, 'last question cannot advance')
  c.stepBlind({ currentTarget: { dataset: { step: -1 } } })
  assert.equal(c.events.at(-1).name, 'prev')
  assert.equal(c.events.at(-1).value.index, 98)
  c.data.switching = true
  const count = c.events.length
  c.stepBlind({ currentTarget: { dataset: { step: -1 } } })
  assert.equal(c.events.length, count)
  assert.deepEqual(Array.from(update(0, 0)), [0])
})

test('mastery action closes the more sheet before confirmation and requires blind reveal', () => {
  const { page, calls } = fixture()
  page.openMasterConfirm = () => calls.push(['master'])
  page.openUnmasterConfirm = () => calls.push(['unmaster'])
  Object.assign(page.data, { moreMenuVisible: true, blindTestMode: true, blindRevealed: false })
  page.onMasterAction(); assert.equal(calls.length, 0)
  page.data.blindRevealed = true; page.onMasterAction()
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['patch', { moreMenuVisible: false }], ['master']])
  page.data.isCurrentMastered = true; page.onMasterAction()
  assert.equal(calls.at(-1)[0], 'unmaster')
  page.data.showSwitchMask = true; const count = calls.length; page.onMasterAction()
  assert.equal(calls.length, count)
})

const touch = (x, y, dataset = {}) => ({ touches: [{ clientX: x, clientY: y }], target: { dataset } })
const release = (x, y) => ({ changedTouches: [{ clientX: x, clientY: y }], touches: [] })

test('original-question swipes navigate once and respect queue bounds, including either blind card face', () => {
  for (const state of [{ activeTab: 'question' },
    { blind: true, revealed: false }, { blind: true, revealed: true }]) {
    const f = layout(); f.setQuestion({ id: 1 })
    Object.assign(f.c.data, { currentIndex: 1, totalCount: 3 }, state)
    const c = f.c
    c.onSwipeStart(touch(200, 100)); c.onSwipeMove(touch(100, 110)); c.onSwipeEnd(release(100, 110))
    c.onSwipeEnd(release(100, 110))
    assert.equal(c.events.length, 1); assert.equal(c.events[0].name, 'next'); assert.equal(c.events[0].value.index, 2)
    c.onSwipeStart(touch(100, 100)); c.onSwipeEnd(release(200, 105))
    assert.equal(c.events[1].name, 'prev'); assert.equal(c.events[1].value.index, 0)
    c.data.currentIndex = 0; c.onSwipeStart(touch(100, 100)); c.onSwipeEnd(release(200, 100))
    c.data.currentIndex = 2; c.onSwipeStart(touch(200, 100)); c.onSwipeEnd(release(100, 100))
    assert.equal(c.events.length, 2)
  }
})

test('scrolling, selection, code panning, pinch and stale gestures cannot switch a question', () => {
  for (const kind of ['short', 'diagonal', 'vertical-first', 'code', 'multistart', 'pinch', 'partialend',
    'cancel', 'missing', 'invalid', 'held', 'new-question', 'new-index', 'tab', 'locked']) {
    const f = layout(); f.setQuestion({ id: 1 }); const c = f.c
    Object.assign(c.data, { currentIndex: 1, totalCount: 3 })
    c.onSwipeStart(touch(200, 100, kind === 'code' ? { swipeBlock: '1' } : {}))
    if (kind === 'vertical-first') c.onSwipeMove(touch(202, 130))
    if (kind === 'multistart') c.onSwipeStart({ touches: [{}, {}] })
    if (kind === 'pinch') c.onSwipeMove({ touches: [{}, {}] })
    if (kind === 'cancel') c.onSwipeCancel()
    if (kind === 'held') c._questionSwipe.at -= 1000
    if (kind === 'new-question') f.setQuestion({ id: 2 })
    if (kind === 'new-index') c.data.currentIndex = 2
    if (kind === 'tab') c.switchTab({ currentTarget: { dataset: { tab: 'ask' } } })
    if (kind === 'locked') c.data.switching = true
    const end = kind === 'short' ? release(170, 100) : kind === 'diagonal' ? release(100, 200) : release(100, 100)
    if (kind === 'partialend') end.touches = [{}]
    if (kind === 'missing') end.changedTouches = []
    if (kind === 'invalid') end.changedTouches[0].clientX = NaN
    c.onSwipeEnd(end)
    assert.equal(c.events.length, 0, kind)
  }
})

if (process.argv[2]) {
  const context = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), context)
  const render = context.$gwx('subpackages/study/components/wrong-detail-layout/index.wxml')
  const nodes = node => [node, ...(node.children || []).flatMap(child => child && typeof child === 'object' ? nodes(child) : [])]
  const text = node => typeof node === 'object' ? (node.children || []).map(text).join('') : String(node || '')
  function session() {
    const f = fixture(), l = layout()
    Object.assign(f.page.data, { loading: false, wq: { id: 1, question_id: 20 }, aiAvailabilityEnabled: true })
    l.setQuestion(f.page.data.wq)
    return { ...f, l, tab(key) { l.c.switchTab({ currentTarget: { dataset: { tab: key } } }) },
      visible() {
        const shell = nodes(context.$gwx('subpackages/study/wrong-detail/wrong-detail.wxml')(f.page.data))
          .find(n => n.tag === 'wx-wrong-detail-layout')
        const panel = nodes(render(l.c.data)).find(n => n.attr && n.attr.ariaRole === 'tabpanel' && !n.attr.hidden)
        const slot = nodes(panel).find(n => n.tag === 'wx-slot').attr.name
        return text((shell.children || []).find(n => n.attr && n.attr.slot === slot))
      } }
  }
  test('generated review content survives repeated tab switches without restarting generation', async () => {
    const f = session(), pending = deferred(); let requests = 0
    f.page._requestAiAnalysis = () => { requests++; return pending.promise }
    const request = f.page.loadAiAnalysis(1), requestId = f.page._aiRequestId
    f.tab('question'); f.tab('ask')
    assert.equal(f.page.data.aiLoading, true)
    pending.resolve({ content: { mistake_diagnosis: '切走时仍然完成的错因诊断', knowledge_patch: '已生成的补漏知识', review_task: '已生成的复练任务' } })
    await request
    const cards = f.page.data.aiCards, result = f.page._aiResult
    assert.equal(f.page.data.aiLoading, false)
    for (let i = 0; i < 3; i++) {
      f.tab('review'); assert.match(f.visible(), /切走时仍然完成的错因诊断.*已生成的补漏知识.*已生成的复练任务/)
      f.tab('question'); f.tab('ask')
      assert.equal(f.page.data.aiCards, cards); assert.equal(f.page._aiResult, result)
      assert.equal(f.page._aiRequestId, requestId)
    }
    assert.equal(requests, 1)
  })
  test('follow-up generated offscreen remains visible after switching back and keeps its action cache', async () => {
    const f = session(), pending = deferred(), started = deferred(); let requests = 0
    f.api.get = async () => ({ enabled: true })
    f.api.post = () => { requests++; started.resolve(); return pending.promise }
    const event = { currentTarget: { dataset: { action: 'core_concept', inline: true } } }
    f.tab('ask')
    const request = f.page.run408TeacherAction(event)
    await started.promise
    const sequence = f.page._teacherRequestSeq
    f.tab('review'); f.tab('question')
    assert.equal(f.page.data.teacherLoadingAction, 'core_concept')
    pending.resolve({ action: 'core_concept', summary: '切换视图也保留的追问讲解', sections: [{ heading: '关键依据', points: ['同一题的讲解保持完整'] }] })
    await request
    const result = f.page.data.teacherResult, cache = f.page._teacherCache
    assert.ok(result)
    for (let i = 0; i < 3; i++) {
      f.tab('ask'); assert.match(f.visible(), /切换视图也保留的追问讲解.*同一题的讲解保持完整/)
      assert.equal(f.page.data.teacherLastAction, 'core_concept')
      f.tab('question'); f.tab('review')
      assert.equal(f.page.data.teacherResult, result); assert.equal(f.page._teacherCache, cache)
      assert.equal(f.page._teacherRequestSeq, sequence)
    }
    await f.page.run408TeacherAction(event)
    assert.equal(requests, 1)
    f.tab('ask'); assert.match(f.visible(), /切换视图也保留的追问讲解/)
  })
  test('switching views retains a failed follow-up and its retry action', async () => {
    const f = session()
    f.api.get = async () => ({ enabled: true })
    f.api.post = async () => { throw new Error('网络暂时中断') }
    f.tab('ask')
    await f.page.run408TeacherAction({ currentTarget: { dataset: { action: 'core_concept', inline: true } } })
    const error = f.page.data.teacherErrorText
    assert.ok(error)
    f.tab('review'); f.tab('question'); f.tab('ask')
    assert.equal(f.page.data.teacherErrorText, error)
    assert.equal(f.page.data.teacherLastAction, 'core_concept')
    assert.match(f.visible(), /重新尝试/)
  })
  test('native layout selects exactly one named panel; blind front hides knowledge and reason hints', () => {
    const base = { ...layout().c.data, heading: { title: '不能提前泄露的知识点', typeLabel: '单选题' }, totalCount: 9, currentIndex: 6 }
    for (const tab of ['review', 'question', 'ask']) {
      const tree = render({ ...base, activeTab: tab, visitedTabs: { review: true, question: true, ask: true } })
      const panels = nodes(tree).filter(n => n.attr && n.attr.ariaRole === 'tabpanel')
      assert.equal(panels.length, 3, 'visited panels stay mounted')
      assert.deepEqual(panels.filter(n => !n.attr.hidden).flatMap(n => nodes(n).filter(c => c.tag === 'wx-slot').map(c => c.attr.name)), [tab])
      assert.doesNotMatch(text(tree), /第 7\/9 题/)
      assert.doesNotMatch(text(tree), /左滑|右滑/)
      assert.equal(nodes(tree).some(n => n.attr && ['goPrev', 'goNext'].includes(n.attr.bindtap)), false)
      assert.equal(nodes(tree).filter(n => String(n.attr && n.attr.class).split(/\s/).includes('detail-tab') && String(n.attr.class).split(/\s/).includes('is-active')).length, 1)
    }
    const front = render({ ...base, blind: true, revealed: false })
    assert.deepEqual(nodes(front).filter(n => n.tag === 'wx-slot').map(n => n.attr.name), ['blind'])
    assert.doesNotMatch(text(front), /不能提前泄露的知识点|错因：/)
    assert.equal(nodes(front).some(n => String(n.attr && n.attr.class).includes('detail-tabbar')), false)
    const dockButtons = nodes(front).filter(n => n.attr && n.attr.bindtap === 'stepBlind')
    assert.equal(dockButtons.length, 2)
    assert.deepEqual(dockButtons.map(n => n.attr['data-step']), ['-1', '1'])
    assert.equal(nodes(front).filter(n => n.attr && n.attr.class === 'blind-dock').length, 1)
    const first = render({ ...base, blind: true, currentIndex: 0, totalCount: 4, switching: false })
    assert.deepEqual(nodes(first).filter(n => n.attr && n.attr.bindtap === 'stepBlind').map(n => n.attr.disabled), [true, false])
    const lockedDock = render({ ...base, blind: true, switching: true })
    assert(nodes(lockedDock).filter(n => n.attr && n.attr.bindtap === 'stepBlind').every(n => n.attr.disabled))
    assert.doesNotMatch(text(render({ ...base, blind: true, revealed: true, mastered: true })), /不能提前泄露的知识点|错因：/, 'blind actions belong inside the answer face to avoid shifting the card')
  })
  test('native layout observes touches once and keeps the tabbar outside the changing content', () => {
    const tree = render({ ...layout().c.data, totalCount: 9, contentTransitionClass: 'content-slide-out-left' })
    const all = nodes(tree)
    assert.equal(all.filter(n => n.attr && n.attr.bindtouchstart === 'onSwipeStart').length, 1)
    const content = all.find(n => n.attr && String(n.attr.class).includes('detail-content'))
    assert.equal(nodes(content).some(n => n.attr && n.attr.class === 'detail-tabbar'), false)
    assert.equal(all.filter(n => n.attr && n.attr.class === 'detail-tabbar').length, 1)
    const pageRender = context.$gwx('subpackages/study/wrong-detail/wrong-detail.wxml')
    const page = nodes(pageRender({ loading: false, wq: { id: 1 }, blindTestMode: true }))
    assert.equal(page.find(n => n.tag === 'wx-quiz-runner').attr.swipeEnabled, false)
    const locked = nodes(pageRender({ loading: false, wq: { id: 1 }, blindTestMode: true, questionSwitching: true }))
    assert.equal(locked.find(n => n.tag === 'wx-wrong-detail-layout').attr.switching, true)
    assert.equal(locked.find(n => n.tag === 'wx-wrong-blind-card').attr.switching, true)
    assert.equal(page.some(n => n.attr && n.attr.bindtouchstart === 'onAiSwipeStart'), false)
    const card = context.$gwx('subpackages/study/components/wrong-blind-card/index.wxml')({ enabled: true,
      prompt: { _renderModel: { mode: 'CODE' }, codeLines: [{ no: 1, text: 'long code line' }] } })
    assert.equal(nodes(card).some(n => n.attr && ['goPrev', 'goNext'].includes(n.attr.bindtap)), false)
    const code = nodes(card).find(n => n.attr && n.attr['data-swipe-block'] === '1' && n.tag === 'wx-scroll-view')
    assert.equal(code.attr.catchtouchstart, '')
  })
  test('native navigation moves live subject, sequence and type above the content and keeps a fallback during loading', () => {
    const nav = context.$gwx('subpackages/study/components/wrong-detail-nav/index.wxml')
    const base = { question: { id: 1 }, subject: '计算机组成原理', currentIndex: 6, totalCount: 9, typeLabel: '单选题' }
    const component = data => nodes(nav(data)).find(n => n.tag === 'wx-premium-nav')
    assert.equal(component(base).attr.title, '计算机组成原理')
    assert.equal(component(base).attr.subtitle, '第 7/9 题 · 单选题')
    assert.equal(component({ ...base, currentIndex: 7, typeLabel: '多选题' }).attr.subtitle, '第 8/9 题 · 多选题')
    assert.equal(component({ ...base, question: null }).attr.title, '错题分析')
    assert.equal(component({ ...base, question: null }).attr.subtitle, '')
    assert.equal(component(base).attr['bind:back'], 'goBack')
    const premium = context.$gwx('components/premium-nav/premium-nav.wxml')
    for (const menu of [{ menuRight: 12, menuWidth: 88 }, { menuRight: 16, menuWidth: 96 }]) {
      const tree = premium({ ...component(base).attr, ...menu, fixed: true, showBack: true,
        navHeight: 88, statusBarHeight: 40, contentHeight: 48 })
      const copy = nodes(tree).find(n => n.attr && String(n.attr.class).includes('premium-nav-copy'))
      const [, left, right] = copy.attr.style.match(/left: (\d+)px; right: (\d+)px;/)
      assert.equal(left, right, 'capsule avoidance must reserve equal space on both sides')
      assert.equal(Number(right), menu.menuRight + menu.menuWidth + 6)
    }
    const page = context.$gwx('subpackages/study/wrong-detail/wrong-detail.wxml')
    for (const state of [{ loading: true }, { loading: true, subjectLabelText: null }, { loading: false, errorText: '加载失败' }]) {
      const shell = nodes(page({ ...state, wq: base.question })).find(n => n.tag === 'wx-wrong-detail-nav')
      assert.equal(shell.attr.question, null)
      assert.equal(shell.attr.subject, '')
      assert.equal(shell.attr['bind:back'], 'goBack')
    }
  })
  test('native original question keeps answer styling without extra correct/wrong badges', () => {
    const renderQuestion = context.$gwx('subpackages/study/components/quiz-runner/quiz-runner.wxml')
    const options = [{ key: 'A', _text: '错选项', _isUserAnswer: true }, { key: 'B', _text: '普通选项' }, { key: 'D', _text: '参考答案', _isCorrect: true }]
    const data = { theme: 'mist-review', readonly: true, compactReviewMode: true, _optionList: options, _displayQuestion: { question_type: 'single_choice', _renderModel: { mode: 'RICH_TEXT', richTextNodes: [] } } }
    const markers = tree => nodes(tree).filter(n => String(n.attr && n.attr.class).split(/\s/).includes('runner-option-state'))
    assert.equal(markers(renderQuestion(data)).length, 0)
    const classes = nodes(renderQuestion(data)).map(n => String(n.attr && n.attr.class || ''))
    assert(classes.some(c => c.split(/\s/).includes('runner-user-answer')))
    assert(classes.some(c => c.split(/\s/).includes('runner-correct')))
    assert.equal(markers(renderQuestion({ ...data, theme: 'premium-review' })).length, 0)
    assert.equal(markers(renderQuestion({ ...data, readonly: false })).length, 0)
    const groups = { ...data, _optionList: [], _hasBlankOptionGroups: true, _blankOptionGroups: [{ id: '1', options }, { id: '2', options }] }
    assert.equal(markers(renderQuestion(groups)).length, 0)
  })
  test('native inline follow-up has active selection, real result, busy state and retry wiring', () => {
    const renderPage = context.$gwx('subpackages/study/wrong-detail/wrong-detail.wxml')
    const base = { loading: false, wq: { id: 1 }, teacherPrimaryActions: [{ action: 'explain_options', shortLabel: '逐项讲解', label: '逐项讲解' }], teacherLastAction: 'explain_options', aiAvailabilityEnabled: true }
    const panel = data => nodes(renderPage({ ...base, ...data })).find(n => n.attr && n.attr.class === 'ask-panel')
    const result = panel({ teacherResult: { summary: '只显示实际生成的内容' } })
    assert.match(text(result), /只显示实际生成的内容/)
    assert.equal(nodes(result).filter(n => String(n.attr && n.attr.class).split(/\s/).includes('is-active')).length, 1)
    assert.equal(nodes(result).find(n => n.attr && n.attr.bindtap === 'run408TeacherAction').attr['data-inline'], true)
    const busy = panel({ teacherLoadingAction: 'explain_options', teacherResult: { summary: '旧内容' } })
    assert.match(text(busy), /正在结合这道题/); assert.doesNotMatch(text(busy), /旧内容/)
    const error = panel({ teacherErrorText: '网络中断' })
    const retry = nodes(error).find(n => n.attr && n.attr.class === 'ask-retry')
    assert.equal(retry.attr['data-inline'], true); assert.equal(retry.attr['data-action'], 'explain_options')
    const recovery = nodes(error).find(n => String(n.attr && n.attr.class).split(/\s/).includes('ask-reply-error'))
    assert.ok(recovery, 'failed follow-up renders the inline recovery state')
    assert.doesNotMatch(text(recovery), /已保留本次追问方向|原题与参考答案不受影响/)
    assert.equal(nodes(error).filter(n => n.attr && n.attr.class === 'ask-retry-icon').length, 1)
    assert.equal(nodes(error).filter(n => n.attr && n.attr.class === 'ai-error-heading').length, 1)
    const detailStyles = fs.readFileSync(path.resolve(__dirname, '../subpackages/study/wrong-detail/wrong-detail.wxss'), 'utf8')
    assert.match(detailStyles, /\.ask-reply-error\s*\{[^}]*padding-top:\s*20rpx;[^}]*border-top:\s*1rpx solid #E5EFE9;/)
    assert.doesNotMatch(detailStyles, /\.ask-reply-error\s*\{[^}]*(?:background|border-radius|box-shadow):/)
    assert.match(detailStyles, /\.ask-retry\s*\{[^}]*display:\s*inline-flex;[^}]*min-height:\s*44px/)
    assert.doesNotMatch(detailStyles, /ask-recovery-/)
  })
  test('native review renders only supplied analysis sections with an accurate count and real next action', () => {
    const pageRender = context.$gwx('subpackages/study/wrong-detail/wrong-detail.wxml')
    const field = value => ({ raw: value, text: value })
    for (const count of [0, 1, 2, 3]) {
      const tree = pageRender({ loading: false, wq: { id: 1 }, aiCards: {
        mistakeDiagnosis: field(count >= 1 ? '错误诊断内容' : ''), knowledgePatch: field(count >= 2 ? '补漏内容' : ''),
        reviewTask: field(count >= 3 ? '复练内容' : ''),
      }, nextErrorAction: { title: '先补知识点', actionLabel: '去补知识点' } })
      const all = nodes(tree)
      assert.equal(all.filter(n => String(n.attr && n.attr.class).split(/\s/).includes('ai-section')).length, count)
      assert.match(text(tree), new RegExp(count + ' 项要点'))
      const action = all.find(n => n.attr && n.attr.bindtap === 'openNextErrorAction')
      assert.equal(text(action), '去补知识点')
      const shell = all.find(n => n.tag === 'wx-wrong-detail-layout')
      assert.equal(shell.attr['bind:diagnosis'], 'openDiagnosisSheet')
      assert.equal(shell.attr['bind:more'], 'openMoreMenu')
    }
  })
}


test('delayed setData callbacks cannot restore an obsolete tab scroll position', () => {
  const f = layout(), callbacks = []
  f.setQuestion({ id: 1 })
  f.c.setData = function (patch, callback) { Object.assign(this.data, patch); if (callback) callbacks.push(callback) }
  const tap = key => f.c.switchTab({ currentTarget: { dataset: { tab: key } } })
  const before = f.scrolls.length
  tap('review'); tap('ask')
  callbacks.shift()()
  assert.equal(f.scrolls.length, before)
  callbacks.shift()()
  assert.equal(f.scrolls.length, before + 1)
  tap('review'); f.setQuestion({ id: 2 })
  const count = f.scrolls.length
  callbacks.shift()()
  assert.equal(f.scrolls.length, count)
})

test('side tabs return to original only toward the center, without changing the question', () => {
  for (const [tab, dx] of [['review', -100], ['ask', 100]]) {
    const f = layout(); f.setQuestion({ id: 1 }); const c = f.c
    Object.assign(c.data, { currentIndex: 0, totalCount: 1, activeTab: tab })
    c.onSwipeStart(touch(200, 100)); c.onSwipeEnd(release(200 - dx, 100))
    assert.equal(c.data.activeTab, tab, 'outward swipe must do nothing')
    c.onSwipeStart(touch(200, 100)); c.onSwipeEnd(release(200 + dx, 100))
    c.onSwipeEnd(release(200 + dx, 100))
    assert.equal(c.data.activeTab, 'question')
    assert.equal(c.data.currentIndex, 0)
    assert.equal(c.events.length, 0, 'a tab swipe must never also navigate')
    assert.equal(f.scrolls.at(-1).scrollTop, 0)
  }
})

test('side-tab swipes reuse scroll restoration and ignore stale asynchronous commits', () => {
  const pending = []
  const f = layout({ createSelectorQuery() { const q = { selectViewport: () => q,
    scrollOffset(cb) { pending.push(cb); return q }, exec() {} }; return q } })
  const c = f.c; f.setQuestion({ id: 1 })
  c.switchTab({ currentTarget: { dataset: { tab: 'review' } } }); pending.shift()({ scrollTop: 240 })
  c.onSwipeStart(touch(200, 100)); c.onSwipeEnd(release(100, 100))
  pending.shift()({ scrollTop: 420 })
  assert.equal(c.data.activeTab, 'question')
  assert.equal(f.scrolls.at(-1).scrollTop, 240)
  c.switchTab({ currentTarget: { dataset: { tab: 'ask' } } }); pending.shift()({ scrollTop: 240 })
  c.onSwipeStart(touch(100, 100)); c.onSwipeEnd(release(200, 100))
  f.setQuestion({ id: 2 }); pending.shift()({ scrollTop: 800 })
  assert.equal(c.data.activeTab, 'question')
  assert.equal(c.events.length, 0)
})

if (process.argv[2]) test('native correct preview hides wrong-book operations and uses neutral analysis labels', () => {
  const context = vm.createContext({ window: { __webview_engine_version__: .02 }, console })
  vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), context)
  const nodes = node => [node, ...(node.children || []).flatMap(child => child && typeof child === 'object' ? nodes(child) : [])]
  const text = node => typeof node === 'object' ? (node.children || []).map(text).join('') : String(node || '')
  const f = fixture(), renderPage = context.$gwx('subpackages/study/wrong-detail/wrong-detail.wxml')
  const base = { ...f.page.data, loading: false, questionPreview: true, wq: { id: 24 },
    aiAvailabilityEnabled: true, aiAvailabilityChecking: false, aiFromQuestionAnalysis: true,
    aiCards: { mistakeDiagnosis: { raw: '推导', text: '依据选项计算' }, knowledgePatch: {}, reviewTask: {} } }
  const page = nodes(renderPage(base))
  const shell = page.find(node => node.tag === 'wx-wrong-detail-layout')
  assert.equal(shell.attr.preview, true)
  const review = shell.children.find(node => node.attr && node.attr.slot === 'review')
  assert.match(text(review), /题目解析.*解题思路.*依据选项计算/)
  assert.doesNotMatch(text(review), /错误诊断|重新生成|开始复盘/)
  const l = layout(); l.setQuestion(base.wq); l.c.data.preview = true
  const visible = nodes(context.$gwx('subpackages/study/components/wrong-detail-layout/index.wxml')(l.c.data))
  assert.match(text(visible[0]), /已答对/)
  assert.equal(visible.some(node => ['openDiagnosis', 'openMore'].includes((node.attr || {}).bindtap)), false)
  l.c.openDiagnosis(); l.c.openMore(); assert.equal(l.c.events.length, 0)
  const empty = nodes(renderPage({ ...base, aiCards: null, aiRequested: false }))
  assert.match(text(empty[0]), /暂无题库解析/)
  assert.equal(empty.some(node => (node.attr || {}).bindtap === 'onTapAiAnalysis'), false)
})
