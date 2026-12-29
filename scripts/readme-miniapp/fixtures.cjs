// Deterministic preview fixtures. No real account, API, token or question bank.
const path = require('node:path');
const groups = [
  { title: '每天，从这里开始', subtitle: '学习首页 / 目标计划 / 进度报告 / 登录与账号', pages: [
    ['home', '学习首页', 'pages/home/home'], ['plan', '学习计划', 'subpackages/plan/index'],
    ['dashboard', '学习报告', 'pages/dashboard/dashboard'], ['login', '微信登录', 'pages/login/login'],
    ['binding', 'Web 账号关联', 'subpackages/account/admin-binding/index'],
  ] },
  { title: '练一组，再把错题学会', subtitle: '专项练习 / 结果复盘 / 错题整理 / 间隔复习', pages: [
    ['practice', '专项练习', 'subpackages/study/practice/practice'],
    ['practice-result', '练习结果', 'subpackages/study/practice-result/index'],
    ['wrong-book', '错题本', 'subpackages/study/wrong-book/wrong-book'],
    ['wrong-detail', '错题详情', 'subpackages/study/wrong-detail/wrong-detail'],
    ['review', '今日复习', 'subpackages/study/review-today/review-today'],
  ] },
  { title: '用一套真题，检验掌握', subtitle: '套卷选择 / 计时作答 / 成绩分析 / 历史记录 / 导出', pages: [
    ['papers', '408 真题套卷', 'subpackages/exam/paper-list/index'],
    ['exam', '计时考试', 'subpackages/exam/exam-runner/index'],
    ['exam-result', '考试结果', 'subpackages/exam/result/index'],
    ['history', '考试记录', 'subpackages/exam/history/index'],
    ['export', '错题导出设置', 'subpackages/export/export-config/export-config'],
  ] },
  { title: '把知识连起来，随时重温', subtitle: '知识图谱 / 知识点详情 / 速记卡库 / 浏览与背诵', pages: [
    ['knowledge', '知识图谱', 'subpackages/knowledge/knowledge-subject/index'],
    ['knowledge-detail', '知识点详情', 'subpackages/knowledge/knowledge-detail/index'],
    ['formulas', '速记卡库', 'subpackages/formulas/library/index'],
    ['reader', '速记卡 · 浏览', 'subpackages/formulas/reader/index'],
    ['recite', '速记卡 · 背诵', 'subpackages/formulas/reader/index'],
  ] },
  { title: '专注当下，也不错过消息', subtitle: '番茄钟 / 专注统计 / 消息中心 / 导出记录', pages: [
    ['pomodoro', '番茄钟', 'pages/pomodoro/pomodoro'],
    ['pomodoro-stats', '专注统计', 'subpackages/productivity/pomodoro-stats/index'],
    ['notifications', '消息中心', 'subpackages/account/notifications/index'],
    ['notification-detail', '消息详情', 'subpackages/account/notifications/detail'],
    ['exports', '导出记录', 'subpackages/export/export-records/export-records'],
  ] },
];
const exclusions = {
  'pages/agreement/user': '用户协议：与另两份协议共用 agreement-document.wxml，长文本正文不纳入总览。',
  'pages/agreement/privacy': '隐私政策：同布局长文本正文。',
  'pages/agreement/ai': 'AI 免责声明：同布局长文本正文。',
  'subpackages/animation/animation-index/animation-index': '开发用动效演示入口，不属于主要学习流程。',
};
const subjects = ['数据结构', '计算机组成原理', '操作系统', '计算机网络'];
const questions = ['栈采用哪一种元素访问顺序？', '二分查找要求查找表满足什么条件？', '哪一种遍历会首先访问二叉树的根节点？', '队列的基本访问顺序是什么？', '邻接表适合存储哪类图？'];
function sampleQuestion(index = 0) {
  const options = ['后进先出', '先进先出', '按元素值排序', '随机访问'];
  return { id: 9001 + index, question_type: 'single_choice', _typeLabel: '单选题',
    content: { text: questions[index % questions.length], options: Object.fromEntries(options.map((text, i) => ['ABCD'[i], text])) },
    answer: 'A', _renderModel: { mode: 'RICH_TEXT', richTextNodes: [{ type: 'text', text: questions[index % questions.length] }] },
    _renderKey: 'demo-' + index,
  };
}
function buildFixtures(root) {
  const load = file => require(path.join(root, file));
  const formula = { id: 8001, title: '等比数列求和', titleText: '等比数列求和', card_type: 'formula', study_card_type: 'formula', studyCardTypeLabel: '公式',
    latex: 'S_n = a_1 \\frac{1-q^n}{1-q}', formula: 'S_n = a_1 \\frac{1-q^n}{1-q}',
    formula_blocks: [{ label: '前 n 项和', latex: 'S_n = a_1 \\frac{1-q^n}{1-q}' }],
    summary: '首项为 a₁，公比为 q 的等比数列，前 n 项之和。', conditions: 'q ≠ 1；当 q = 1 时，Sₙ = n a₁。',
    symbol_notes: 'a₁ 为首项，q 为公比，n 为项数。', tags: [{ id: 1, code: 'basic', name: '基础' }], isMastered: false,
  };
  const fixtures = {
    home: { guestMode: false, displayName: '同学', greeting: '早上好', dateStr: '12月29日 · 周二', navHeight: 136,
      statusBarHeight: 44, navContentHeight: 44, navRightPadding: 112, navBrandFontSize: 18,
      headerGradientFadeStart: 100, headerGradientFadeMid: 170, headerGradientEnd: 398,
      _animGoalDone: 18, todayGoalTotal: 30, _animStreakDays: 7, _animLevelProgress: 42, _animDueReviewCount: 12,
      studyLevel: 'Lv2 渐入佳境', notificationUnreadCount: 2, studyHubAvailable: true,
      primaryTaskTitle: '先复习 12 道到期错题', primaryTaskKicker: '错题复习 · 约 18 分钟', primaryTaskAction: '开始今日复习',
      primaryTaskIcon: '/assets/icons/home-study/clock-circle.png',
      hubTasks: [{ key: 'chapter', title: '巩固「栈与队列」', eyebrow: '章节专项', metaText: '约 10 题 · 15 分钟', iconSrc: '/assets/icons/home-study/folder-open.png' },
        { key: 'weak', title: '强化「进程同步」', eyebrow: '弱项强化', metaText: '约 8 题 · 12 分钟', iconSrc: '/assets/icons/home-study/fire.png' }],
    },
    plan: { loading: false, configured: true, targetDate: '2027-12-18', targetDateText: '2027年12月18日', daysRemaining: 354,
      phaseLabel: '基础巩固', weeklyProgress: 4, targetMinutes: 90, completedMinutes: 45, todayProgressPercent: 50,
      allocations: ['错题复习', '专项练习', '知识速记'].map((label, i) => ({ category: ['review', 'practice', 'formula'][i], label,
        title: ['复习到期错题', '巩固数据结构', '重温基础公式'][i], statusText: ['12 题待复习', '10 题待练习', '5 条待温'][i],
        canOpen: true, icon: ['study-plan/clock-3', 'mobile-controls/book-open', 'study-plan/calendar-days'][i], completedMinutes: 15, plannedMinutes: 30 })),
    },
    login: { loading: false, entryPending: false, sceneMotionActive: false, agreed: false, navHeight: 88 },
    binding: { code: '', codeSlots: ['', '', '', '', '', ''], request: null, loggedIn: true, needsLogin: false, codeFocus: false },
    practice: { entryResolved: true, selectedSubjectId: 1, selectedSubjectName: '数据结构', count: 10, estimatedMinutes: 15,
      subjectsLoaded: true, statusBarHeight: 44, navBarHeight: 44, setupCountOptions: [5, 10, 20, 30].map(count => ({ count, minutes: Math.ceil(count * 1.5) })), setupRulerLeft: 25,
      setupRulerTicks: Array.from({ length: 25 }, (_, i) => ({ value: i, major: i % 6 === 0 })),
    },
    'wrong-book': { loading: false, contentEntered: true, listTotal: 24, stats: { total: 24 }, primaryStatCount: 16,
      masteredCount: 8, masteryPercent: 33, highFrequencyCount: 4, aiInsightExpanded: false,
      list: questions.slice(0, 3).map((title, i) => ({ id: 9001 + i, question_id: 9001 + i, title, question_title: title,
        subject_name: '数据结构', knowledge_point_name: ['栈与队列', '查找', '树与二叉树'][i], error_count: i + 1,
        question: sampleQuestion(i), content: { text: title }, _stemText: title, _cleanText: title, _subjectLabel: '数据结构', _wrongCount: i + 1,
        _taskStatusLabel: '待巩固', _masteryPercent: 40, _reviewCount: i, _lastErrorLabel: '12月28日', _errorTypeLabel: '概念混淆', _statusTone: 'warning', mastery_status: 'unmastered' })),
    },
    review: { phase: 'overview', reviewNavigationHeight: 88, todayDueCount: 20, todayRemainingCount: 12,
      todayCompletedCount: 8, todayNewDueCount: 9, todayOverdueCount: 3, estimatedMinutes: 18, todayProgressPercent: 40, _dateStr: '12月29日 · 周二' },
    exam: { loading: false, statusBarHeight: 44, navBarHeight: 44, paperTitle: '408 选择题 · 示例套卷',
      questions: Array.from({ length: 10 }, (_, i) => sampleQuestion(i)), currentQuestion: sampleQuestion(),
      currentAnswerState: null, totalCount: 10, currentIndex: 0, answeredCount: 0, remainingText: '29:42', elapsedText: '29:42',
    },
    export: { submitting: false, exportDenied: false, capabilityLoading: false, countLoading: false, previewCountReady: true,
      previewCount: 3, maxQuestionCount: 500, hasActiveFilters: false, _selectedIds: [9001, 9002, 9003], rangeType: 'selected' },
    'knowledge-detail': { loading: false, syllabusVersion: { effective_year: 2027 }, syllabusPath: ['数据结构', '栈、队列和数组', '栈'],
      detail: { id: 5001, name: '栈的基本概念', subject_name: '数据结构', description: '栈是只允许在一端进行插入和删除的线性表。重点理解后进先出的访问顺序。',
        display_status: 'reliable', is_parent_node: false, attempt_count: 12, correct_count: 10, wrong_count: 2, recent_wrong_count: 0,
        recent_answers: [true, true, true, true, false].map(is_correct => ({ is_correct })), direct_children: [], prerequisites: [], next_nodes: [{ knowledge_point_id: 5002, name: '栈的顺序存储' }], related_nodes: [{ knowledge_point_id: 5003, name: '队列的基本概念' }], trainable_question_count: 18 },
      relationCount: 2, scoreText: '82', scorePercent: 82, confidenceText: '较充分', accuracyText: '83%', practiceDisabled: false, statusText: '较稳定',
    },
    formulas: { initialLoading: false, contentReady: true, hasMore: false, total: 6, favoriteIds: [8001, 8002],
      formulas: ['等比数列求和', '等差数列求和', '基本求导公式', '定积分的基本性质', '泰勒公式', '重要极限'].map((titleText, i) => ({
        id: 8001 + i, titleText, titleIsRich: false, titleNodes: [], previewNodes: [{ type: 'text', text: ['Sₙ = a₁(1 − qⁿ) / (1 − q)', 'Sₙ = n(a₁ + aₙ) / 2', '(xⁿ)′ = n xⁿ⁻¹', '∫ₐᵇ f(x) dx = F(b) − F(a)', '用多项式逼近局部函数', 'lim sin x / x = 1'][i] }],
        tags: [{ id: 1, code: 'basic', name: '基础' }], isFavorited: i < 2,
      })),
    },
    reader: { loading: false, currentCard: formula, displayCards: [formula], sequencePosition: 1, sequenceTotal: 6,
      sequenceHasNext: true, canGoNext: true, navHeight: 88, recitationMode: false },
    pomodoro: { pageEntered: true, themeMode: 'light', phase: 'idle', examDays: 354, selectedSubjectId: 1,
      selectedSubject: { id: 1, name: '数据结构' }, selectedMinutes: 25, customMinutes: 25, durationMinutes: 25,
      selectedSubjectLabel: '数据结构', subjects: subjects.map((name, i) => ({ id: i + 1, name,
        _icon: '/assets/icons/pomodoro-subject/' + ['list-tree', 'computer-organization', 'operating-system', 'computer-network'][i] + '.svg' })), subjectsLoading: false, subjectsError: false },
    'pomodoro-stats': { loading: false, contentReady: true, historyReady: true, themeMode: 'light', todaySessions: 0,
      todayDurationText: '0 分钟', weekSessions: 0, weekDurationText: '0 分钟', totalSessions: 0, totalDurationText: '0 分钟',
      trendHasData: false, distributionHasData: false, trends: [], chartMode: 'bar', selectedDate: '2026-12-29', selectedDurationLabel: '今日专注' },
    notifications: { guestMode: false, loading: false, hasLoaded: true, total: 3, unreadCount: 2, unreadBadge: '2', hasMore: false,
      items: ['学习提醒示例', '本周复习安排', '欢迎使用 MemoGrad'].map((title, i) => ({ id: 7001 + i, title,
        preview: ['记得回顾今天的到期错题，给知识多一次被记住的机会。', '用小组练习保持节奏，再通过错题复盘找到薄弱点。', '从一组练习开始，逐步建立自己的学习节奏。'][i],
        sentText: ['今天 09:00', '昨天 18:30', '12月27日'][i], is_read: i === 2 })),
    },
    'notification-detail': { loading: false, notification: { id: 7001, title: '学习提醒示例', is_read: true, audience: 'all' },
      sentText: '2026年12月29日 09:00', bodySegments: [{ key: 'body', type: 'text', text: '今天也从一小步开始。\n\n先完成到期复习，再挑选一组专项练习。遇到做错的题，可以在错题本标记原因，留给下一次复盘。\n\n学习不是一次记住，而是在合适的时候，再想起一次。\n\n这是预览专用的合成消息内容。' }] },
    exports: { loading: false, exportCapabilityLoading: false, exportAvailable: true, totalRecords: 1,
      list: [{ id: 6001, task_id: 6001, status: 'completed', statusText: '已完成', filename: '数据结构错题复盘.docx',
        title: '数据结构错题复盘', question_count: 12, created_at: '2026-12-29T09:00:00+08:00', displayFileName: '数据结构错题复盘.docx',
        dateText: '12月29日 09:00', questionCountText: '12 道题', fileSizeText: '128 KB', file_format: 'docx', formatText: 'Word',
        statusLabel: '已完成', visualStatus: 'completed', expiresRelativeText: '7 天后过期', format: 'docx' }],
    },
  };
  const model = load('pages/dashboard/dashboard.model');
  const hero = model.buildHero({ total_questions: 240, total_correct: 192, total_wrong: 48, accuracy: .8, today_questions: 18, today_duration_sec: 1500, due_review_count: 12 });
  const subjectRows = model.buildSubjects({ items: ['data_structure', 'computer_organization', 'operating_system', 'computer_network'].map((subject_code, i) => ({ subject_id: i + 1, subject_code, total_questions: 60, accuracy: [.85, .78, .75, .82][i] })) });
  fixtures.dashboard = { initialLoading: false, pageReady: true, _hasData: true, hero, subjects: subjectRows,
    trend: model.buildTrends({ points: [60, 65, 70, 80, 75, 90, 80].map((accuracy, i) => ({ date: '2026-12-' + (23 + i), questions: 20, correct: accuracy / 5, accuracy: accuracy / 100 })) }),
    trendDays: 7, _activeTabDays: 7, trendMetric: 'accuracy',
    a1: { examDays: 354, examLabel: '考研 · 预计', dailyGoal: model.buildDailyGoal(hero, 30), conversion: model.buildSubjectConversion(subjectRows),
      weak: model.buildWeakTop3(model.buildInsights({ weak_topic_ranking: { data_available: true, items: [{ name: '进程同步', subject_code: 'operating_system', subject_id: 3, knowledge_point_id: 5004, mastery_score: 42, wrong_count: 4, recent_wrong_count: 2, in_book: true }] } }), subjectRows), matrix: model.buildCauseMatrix({ pending_question_count: 8 }) },
  };
  fixtures.dashboard.trendPlot = load('pages/dashboard/dashboard.charts').buildTrendPlot(fixtures.dashboard.trend, 'accuracy', 294, 142);
  fixtures.recite = { ...fixtures.reader, recitationMode: true, recitationHeight: 600 };
  fixtures['practice-result'] = { subjectName: '数据结构', totalCount: 10, correctCount: 8, wrongCount: 2, accuracyPct: 80, durationSeconds: 720,
    reportStatusBarHeight: 44, reportNavigationHeight: 44, trendLoading: false, trendAvailable: true, growthAvailable: true,
    growth: { level: 2, levelTitle: '渐入佳境', total_exp: 420, streak_days: 7, badges: [] },
    trendData: [60, 70, 65, 80, 75, 90, 80].map((accuracy, i) => ({ date: '2026-12-' + (23 + i), accuracy, questions: 10 })),
    reviewItems: Array.from({ length: 10 }, (_, i) => ({ questionId: 9001 + i, displayIndex: i + 1, title: questions[i % 5], status: i < 8 ? 'correct' : 'wrong', knowledgePoint: '数据结构' })),
  };
  fixtures['practice-result'].report = load('subpackages/study/practice-result/utils/report-view').buildReportView(fixtures['practice-result'], {}, Date.UTC(2026, 11, 29, 1));
  const papers = [2026, 2025, 2024, 2023].map((year, i) => ({ id: 4001 + i, title: year + ' 年 408 选择题', paper_type: 'past_exam_choice',
    question_count: 40, scoreText: '80 分', durationMinutes: 60, isSuggested: i === 0, source: '示例数据', bestScoreText: i === 1 ? '64 分' : '' }));
  fixtures.papers = { loading: false, papers, visiblePapers: papers };
  fixtures['exam-result'] = { loading: false, navTotalHeightPx: 88, attemptId: 4001, result: {
    paperTitle: '408 选择题 · 示例套卷', scoreValue: 64, totalScoreValue: 80, durationText: '42 分钟', accuracyPct: 80, scoreRatePct: 80,
    correctCount: 32, wrongCount: 8, skippedCount: 0, questionCount: 40, score: 64, totalScore: 80,
  }, reviewQuestions: Array.from({ length: 10 }, (_, i) => ({ position: i + 1, question_id: 9001 + i, is_correct: i < 8, status: i < 8 ? 'correct' : 'wrong', title: questions[i % 5] })) };
  fixtures.history = { loading: false, total: 3, summary: { completedCount: 3, averageScoreText: '62', averageTotalScoreText: '80', averageAccuracyText: '78%' },
    rows: [64, 62, 60].map((score, i) => ({ attempt_id: 3001 + i, monthLabel: '2026年12月', dayText: 29 - i * 2, dateMonthDay: '12/' + (29 - i * 2), submittedTimeText: '09:00',
      paperDisplayTitle: (2026 - i) + ' 年 408 选择题', scoreText: String(score), totalScoreText: '80', accuracyText: Math.round(score / 80 * 100) + '%', question_count: 40, correct_count: score / 2, durationText: '42 分钟' })) };
  fixtures.knowledge = { loading: false, pageEntered: true, subject: { id: 1, name: '数据结构' }, stats: { total: 8, reliable: 3, weak: 2, coverage: 75 },
    filters: [{ id: 'all', label: '全部', count: 8 }, { id: 'weak', label: '需强化', count: 2 }, { id: 'unseen', label: '待建立', count: 2 }, { id: 'mastered', label: '较稳定', count: 3 }],
    scene: { nodes: ['数据结构', '线性表', '栈与队列', '树与二叉树', '图', '查找', '排序'].map((label, i) => ({ id: i + 1, pointId: i + 1, label, kind: i ? 'point' : 'root', tone: i % 3 === 0 ? 'weak' : 'reliable', chapterNumber: i ? '' : '01', style: 'left:' + [45, 15, 76, 30, 76, 12, 55][i] + '%;top:' + [42, 18, 18, 72, 67, 46, 9][i] + '%;' })), edges: [], page: 0, pageCount: 1, focused: false, title: '数据结构', countText: '8 个知识点' },
    graphLabelVisibility: { 1: true, 2: true, 3: true, 4: true, 5: true, 6: true, 7: true }, indexNodes: [], indexCount: 8, indexDisplayCount: 8,
  };
  const graph = load('subpackages/knowledge/knowledge-subject/graph-layout');
  const tree = load('subpackages/knowledge/knowledge-subject/tree-groups');
  fixtures.knowledge.subject.subject_name = '数据结构';
  const graphInput = ['线性表', '栈与队列', '树与二叉树', '图', '查找', '排序'].map((name, i) => ({
    knowledge_point_id: 5001 + i, name, parent_id: null, subject_id: 1, display_status: i < 3 ? 'reliable' : 'weak', mastery_score: i < 3 ? 85 : 40,
  }));
  const graphGroups = tree.buildKnowledgeGroups(graphInput, fixtures.knowledge.subject).map(group => ({ ...group, matchCount: group.nodeCount }));
  const graphScene = graph.buildScene(graphGroups, fixtures.knowledge.subject);
  const frame = { width: 354, height: 291.2 }, camera = graph.fitCamera(frame), byId = new Map(graphScene.nodes.map(node => [node.id, node]));
  graphScene.nodes.forEach(node => { node.style = graph.dotStyle(node); });
  graphScene.edges.forEach(edge => { edge.style = graph.edgeStyle(byId.get(edge.from), byId.get(edge.to)); });
  Object.assign(fixtures.knowledge, { scene: graphScene, stageStyle: graph.cameraStyle(camera), ...graph.labelDisplay(camera, frame, graphScene.nodes) });
  const stats = fixtures['pomodoro-stats'];
  Object.assign(stats, { guestMode: false, _todayDate: '2026-12-29', dayStartTime: '04:00', barCanvasMounted: true, trendHasData: true,
    todaySessions: 3, _dispTodaySessions: 3, _dispTodayDurationText: '1时15分', _dispTodayDurationSegments: [
      { key: 'h', type: 'num', text: '1' }, { key: 'hu', type: 'unit', text: '时' }, { key: 'm', type: 'num', text: '15' }, { key: 'mu', type: 'unit', text: '分' }],
    trends: [25, 50, 45, 75, 50, 100, 75].map((minutes, i) => ({ date: '2026-12-' + (23 + i), _shortDate: '12-' + (23 + i), duration_sec: minutes * 60 })),
    cumulativeSessions: 17, cumulativeActiveDays: 7, cumulativeStartDate: '2026-12-23', cumulativeAverageText: '60 分钟',
    cumulativeDurationText: '7时', cumulativeDurationSegments: [{ key: 'h', type: 'num', text: '7' }, { key: 'hu', type: 'unit', text: '时' }], historyTotal: 3,
  });
  stats.history = Array.from({ length: 3 }, (_, i) => load('subpackages/productivity/pomodoro-stats/session-view-model').formatSession({
    id: 2001 + i, record_key: 'demo-' + i, subject_id: 1, subject_name: '数据结构', status: 'completed', actual_duration: 1500,
    start_time: '2026-12-29T' + String(2 - i).padStart(2, '0') + ':00:00Z',
  }, { getTaskTypeLabel: () => '新题', getSubjectColor: () => '#087f68' }));
  fixtures['wrong-detail'] = { loading: false, wq: { id: 9001, question_id: 9001, knowledge_point_name: '栈与队列', question: sampleQuestion(), error_count: 2, is_mastered: false },
    currentQuestion: sampleQuestion(), subjectLabelText: '数据结构', totalQuestions: 16, currentIdx: 0, detailNavHeight: 88,
    questionHeading: { title: '栈与队列' }, errorDiagnosis: { primaryLabel: '概念混淆', userConfirmed: true }, aiLoading: false, aiSkeletonVisible: false,
  };
  return fixtures;
}
module.exports = { groups, exclusions, buildFixtures };
