#!/usr/bin/env node
/* 408 专项 AI 老师静态回归：固定动作、固定版本、考试防泄题与三类复盘入口。 */
const fs = require('fs')
const path = require('path')
const assert = require('assert')

const miniRoot = path.resolve(__dirname, '..')
const repoRoot = path.resolve(miniRoot, '..')
const backendRoot = path.join(repoRoot, 'backend')
const helper = require(path.join(miniRoot, 'utils/ai-teacher-408.js'))

const expectedActions = [
  'explain_correct',
  'explain_options',
  'core_concept',
  'similar_question',
  'harder_question',
  'connect_knowledge',
  'high_frequency_traps',
]
assert.deepStrictEqual(helper.ACTIONS.map(item => item.action), expectedActions, '408 AI 动作必须冻结为 7 个固定枚举')
assert.strictEqual(new Set(helper.ACTIONS.map(item => item.action)).size, 7, '固定动作不得重复')
assert.deepStrictEqual(
  helper.PRIMARY_ACTIONS.map(item => item.action),
  ['explain_options', 'core_concept', 'explain_correct', 'connect_knowledge'],
  '错题详情首屏应将只讲正确项与同类题互换'
)
assert.deepStrictEqual(
  helper.MORE_ACTIONS.map(item => item.action),
  ['similar_question', 'harder_question', 'high_frequency_traps'],
  '同类题应进入更多动作并占据原只讲正确项的位置'
)
assert.deepStrictEqual(
  new Set([...helper.PRIMARY_ACTIONS, ...helper.MORE_ACTIONS].map(item => item.action)),
  new Set(expectedActions),
  '主操作与更多操作必须完整覆盖七个兼容动作'
)

const schema = fs.readFileSync(path.join(backendRoot, 'app/schemas/ai_teacher_408.py'), 'utf8')
const prompt = fs.readFileSync(path.join(backendRoot, 'app/ai/prompts_408_teacher.py'), 'utf8')
const service = fs.readFileSync(path.join(backendRoot, 'app/services/ai_teacher_408_service.py'), 'utf8')
const aiRoute = fs.readFileSync(path.join(backendRoot, 'app/api/v1/ai.py'), 'utf8')

assert(!/\bprompt\s*:/.test(schema), '客户端请求 schema 不得暴露自由 prompt 字段')
expectedActions.forEach(action => assert(prompt.includes(`"${action}"`), `服务端缺少固定动作 ${action}`))
assert(prompt.includes('408-teacher-v9-compact-action-output'), '老师响应契约变更后必须升级 prompt version')
assert(prompt.includes('不得重新输出通用的'), '专项讲解 prompt 必须禁止重复完整错题复盘')
assert(service.includes('QuestionVersion'), '408 AI 必须从题目历史版本加载事实')
assert(service.includes('question_version_id'), '408 AI 必须携带固定 question_version_id')
assert(service.includes('UserKnowledgeState'), '408 AI 必须接入用户 mastery/confidence')
assert(service.includes('WrongQuestionErrorDiagnosis'), '408 AI 必须接入近期错因')
assert(service.includes('KnowledgeEdge'), '408 AI 必须接入知识图谱邻居')
assert(service.includes('reserve_token_budget'), '408 AI 必须复用 token budget 预留')
assert(service.includes('record_token_usage'), '408 AI 必须记录 AI usage')
assert(service.includes('owned_practice_record_id'), '历史 question_version_id 必须校验属于当前用户练习事实')
assert(service.includes('"knowledge_points": []'), '降级态不得将原题知识点充当生成结果')
assert(service.includes('"sections": []'), '专项讲解降级态不得回填完整三段式复盘')
const teacherHandler = service.slice(service.indexOf('async def run_teacher_action('))
const teacherUsageHelper = service.slice(service.indexOf('async def _call_teacher_with_usage('), service.indexOf('async def run_teacher_action('))
assert(teacherUsageHelper.includes('await record_token_usage(') && teacherHandler.indexOf('await _call_teacher_with_usage(') < teacherHandler.indexOf('parsed = _parse_json_object('), '每次 provider 调用必须先记录 usage，再解析结构化输出')
assert(aiRoute.includes('@router.post("/feedback")'), '408 AI 必须保留 AI feedback 入口')
assert(service.includes('ExamAttempt.status == "in_progress"'), '408 AI 必须拦截进行中考试')
assert((aiRoute.match(/assert_ai_answer_access_allowed/g) || []).length >= 2, '旧 explain / analyze-mistake 端点必须同时受考试防泄题保护')
assert((aiRoute.match(/_get_wrong_question_for_answer_ai/g) || []).length >= 4, '旧错题 AI 生成/状态/恢复必须受考试防泄题保护')
assert(aiRoute.includes('active_exam_blocked_question_ids'), '批量 AI 预热必须跳过进行中考试题')
assert(aiRoute.includes('@router.post("/408-teacher"'), '缺少 408 teacher API')
assert(aiRoute.includes('@router.get("/408-teacher/actions"'), '缺少固定动作发现 API')

const surfaces = [
  {
    js: 'subpackages/study/wrong-detail/wrong-detail.js',
    wxml: 'subpackages/study/wrong-detail/wrong-detail.wxml',
    handler: 'run408TeacherAction',
    extra: 'diagnosis_id',
    apiSource: 'subpackages/study/wrong-detail/utils/wrong-detail-teacher-page-adapter.js',
    contextSource: 'subpackages/study/wrong-detail/utils/teacher-action-controller.js',
  },
  {
    js: 'subpackages/study/practice-result/index.js',
    wxml: 'subpackages/study/practice-result/index.wxml',
    handler: 'open408TeacherFromReview',
    extra: 'question_version_id',
    apiSource: 'subpackages/study/practice-result/utils/practice-result-teacher-page-adapter.js',
    contextSource: 'subpackages/study/practice-result/utils/review-408-teacher-controller.js',
  },
  {
    js: 'subpackages/exam/result/index.js',
    wxml: 'subpackages/exam/result/index.wxml',
    handler: 'open408Teacher',
    requestCall: 'getApp().requestAiTeacher(api, payload, {',
    extra: 'exam_attempt_id',
    contextSource: 'subpackages/exam/utils/exam-408-teacher-controller.js',
  },
]

const teacherRequest = fs.readFileSync(path.join(miniRoot, 'utils/ai-teacher-request.js'), 'utf8')
assert(teacherRequest.includes("api.get('/ai/error-analysis/availability'"), '老师请求必须先等待共享健康门禁')
assert(teacherRequest.includes("api.post('/ai/408-teacher'"), '共享老师请求必须调用固定 API')
surfaces.forEach(surface => {
  const js = fs.readFileSync(path.join(miniRoot, surface.js), 'utf8')
  const wxml = fs.readFileSync(path.join(miniRoot, surface.wxml), 'utf8')
  const apiSource = surface.apiSource
    ? fs.readFileSync(path.join(miniRoot, surface.apiSource), 'utf8') : js
  const contextSource = surface.contextSource
    ? fs.readFileSync(path.join(miniRoot, surface.contextSource), 'utf8') : js
  assert(apiSource.includes(surface.requestCall || 'requestTeacher(api, payload, {'), `${surface.js} 未调用共享老师请求流程`)
  assert(contextSource.includes(surface.extra), `${surface.js} 未携带 ${surface.extra} 上下文`)
  assert(js.includes(`${surface.handler}(`), `${surface.js} 缺少 ${surface.handler}`)
  assert(wxml.includes(surface.handler), `${surface.wxml} 未绑定 ${surface.handler}`)
  assert(!js.includes('feedback408Teacher('), `${surface.js} 不应恢复老师反馈处理`)
  assert(!wxml.includes('feedback408Teacher'), `${surface.wxml} 不应恢复老师反馈入口`)
})

const wrongDetailJs = fs.readFileSync(path.join(miniRoot, 'subpackages/study/wrong-detail/wrong-detail.js'), 'utf8')
const wrongDetailWxml = fs.readFileSync(path.join(miniRoot, 'subpackages/study/wrong-detail/wrong-detail.wxml'), 'utf8') + fs.readFileSync(path.join(miniRoot, 'components/ai-teacher-content/actions.wxml'), 'utf8')
const wrongDetailWxss = fs.readFileSync(path.join(miniRoot, 'subpackages/study/wrong-detail/wrong-detail.wxss'), 'utf8')
assert(wrongDetailWxml.includes('AI 复盘'), '错题详情必须将 AI 能力统一为 AI 复盘入口')
assert(wrongDetailWxml.includes('teacherPrimaryActions'), 'AI 复盘必须展示精简后的首屏专项动作')
assert(wrongDetailWxml.includes('teacherMoreActions'), 'AI 复盘必须保留完整动作的更多入口')
for (const state of ['aiLoading', 'aiRegenerating', 'aiSkeletonVisible', 'aiFallback', 'aiRetryable']) {
  assert(wrongDetailWxml.includes(state), `AI 复盘缺少 ${state} 状态`)
}
assert(!wrongDetailWxml.includes('class="teacher-card"'), '错题详情不得渲染重复的老师卡片')
const detailLayoutJs = fs.readFileSync(path.join(miniRoot, 'subpackages/study/components/wrong-detail-layout/index.js'), 'utf8')
const detailLayoutWxml = fs.readFileSync(path.join(miniRoot, 'subpackages/study/components/wrong-detail-layout/index.wxml'), 'utf8')
for (const handler of ['onSwipeStart', 'onSwipeMove', 'onSwipeEnd', 'onSwipeCancel']) {
  assert(detailLayoutJs.includes(`${handler}: swipe.${handler}`), `详情必须复用 ${handler}`)
  assert(detailLayoutWxml.includes(`="${handler}"`), `详情未绑定 ${handler}`)
}
for (const handler of ['onAiSwipeStart', 'onAiSwipeEnd', 'onAiSwipeCancel']) {
  assert(!wrongDetailJs.includes(`${handler}(`), `旧的 ${handler} 必须移除`)
}
assert(wrongDetailJs.includes('teacherLastAction'), '失败后必须保留可重试动作')
assert(detailLayoutWxml.includes('class="detail-reason"'), '错因必须使用轻量摘要')
assert(!wrongDetailWxml.includes('error-cause-paper.png'), '错因不应使用大幅插图')
assert(!wrongDetailJs.includes('teacherActionsExpanded'), '追问不再维护收起状态')
const detailPageWxml = fs.readFileSync(path.join(miniRoot, 'subpackages/study/wrong-detail/wrong-detail.wxml'), 'utf8')
assert(!detailPageWxml.includes('toggleTeacherActions') && !detailPageWxml.includes('teacherActionsExpanded'), '追问默认展示全部方向')
assert(wrongDetailWxss.includes('.ai-deep-actions'), '追问必须保留动作布局')

const examWxml = fs.readFileSync(path.join(miniRoot, 'subpackages/exam/result/index.wxml'), 'utf8')
assert(examWxml.includes('AI 复盘'), '考试 AI 入口必须明确位于交卷后结果页')

const practiceJs = fs.readFileSync(path.join(miniRoot, 'subpackages/study/practice-result/index.js'), 'utf8')
const practiceWxml = fs.readFileSync(path.join(miniRoot, 'subpackages/study/practice-result/index.wxml'), 'utf8')
const examJs = fs.readFileSync(path.join(miniRoot, 'subpackages/exam/result/index.js'), 'utf8')
assert(practiceJs.includes('teacherActions: aiTeacher408.ACTIONS'), '普通练习结果页必须使用自定义 7 动作面板')
assert(examJs.includes('teacherActions: aiTeacher408.ACTIONS'), '考试结果页必须使用自定义 7 动作面板')
assert(examJs.includes('getApp().requestAiTeacher(api, payload, {'), '考试结果页必须通过 App 复用主包中的老师请求模块')
assert(practiceWxml.includes('select408TeacherAction'), '普通练习结果页缺少自定义动作选择处理')
assert(examWxml.includes('select408TeacherAction'), '考试结果页缺少自定义动作选择处理')
assert(helper.submitFeedback === undefined, '408 AI helper 不再导出已移除的反馈能力')

const structuredFallback = helper.normalizeResult({
  action: 'explain_correct',
  summary: JSON.stringify({
    mistake_diagnosis: '先辨析核心概念。',
    knowledge_patch: '补齐相关规则。',
    review_task: '再做两道同类题。',
  }),
  sections: [],
  knowledge_points: [],
})
assert(structuredFallback, '结构化题库解析应可被前端规范化')
assert(!structuredFallback.summary.includes('{'), '专项 AI UI 不得回显 JSON 源码')
assert(structuredFallback.sections.some(item => item.heading === '错因诊断'), '结构化题库解析应渲染为人类可读分区')

console.log('408 AI teacher regression passed')
