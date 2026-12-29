# 答题行为、AI 与统计

[← 返回 API 规范索引](../API_SPEC.md)

## 答题行为

### POST `/behavior/record`

批量记录答题行为。

```json
{
  "subject_id": 2,
  "session_type": "random",
  "records": [
    {
      "question_id": 1,
      "time_spent_sec": 30,
      "is_final_correct": true,
      "view_answer_count": 0,
      "switch_count": 0,
      "is_abandoned": false,
      "user_answer": "A",
      "correct_answer": "A"
    }
  ]
}
```

### GET `/behavior/stats`

答题行为统计。

```json
{
  "total_answers": 100,
  "correct_count": 70,
  "accuracy": 0.7,
  "avg_time_sec": 45,
  "by_subject": [
    {"subject_id": 2, "subject_code": "math2", "subject_name": "数学二", "count": 40, "avg_time_sec": 50}
  ]
}
```

---

## AI

### POST `/ai/error-analysis`

AI 错题分析。

```json
// Request
{
  "wrong_question_id": 1
}

// Response
{
  "session_type": "error_analysis",
  "content": {
    "error_analysis": "错误原因分析...",
    "knowledge_points": ["导数", "求导公式"],
    "study_suggestion": "复习建议..."
  },
  "from_cache": false,
  "from_fallback": false,
  "tokens_used": 150,
  "model": "qwen-plus (示例，实际由 admin_ai_model_configs 决定)",
  "duration_ms": 2000,
  "availability": null
}
```

模型鉴权失败、限流或生成超时通过 HTTP 200 的业务响应表示：
`from_fallback=true`，并携带 `error_code`、`retryable`；这类响应表示本次生成已经失败，
客户端应结束加载并展示错误。强制重新生成失败且存在匹配的历史缓存时，
返回 `cache_preserved=true`、`force_regenerated=false`，保留历史内容和生成时间。
`model="generating"` 表示已有生成请求占用租约，客户端可继续轮询结果。

当错题 AI 被共享模型健康门禁禁用时，响应可携带 `availability`：

```json
{
  "error_code": "ai_service_unavailable",
  "retryable": false,
  "cache_preserved": true,
  "availability": {
    "status": "unavailable",
    "enabled": false,
    "reason": "configuration",
    "message": "AI 服务配置或权限异常，等待管理员处理",
    "retry_after_ms": 300000
  }
}
```

该不可用分支会优先通过 `build_any_cached_error_analysis_response()` 保留结构有效的既有 `ai_analysis`，并置 `cache_preserved=true`、`from_cache=true`；它发生在版本守卫之后，但不要求既有内容的 Prompt、模型或输入签名仍匹配。provider 真正失败时的“匹配历史缓存保留”是另一条路径，不能套用到该说明上；没有可保留内容时则返回 `ai_service_unavailable` 回退。

`status` 为 `checking | available | unavailable`。共享原因包括 `quota`、
`configuration`、`transient`、`unconfigured`、`status_unavailable`；个人额度原因
为 `user_quota`。该状态只阻止新的 AI 分析、重新生成和 AI 老师调用，不删除或隐藏
已有分析、对话和普通错题内容。

### GET `/ai/error-analysis/availability`

查询当前用户能否使用错题 AI 分析与 AI 老师。模型健康状态按配置版本存储在 Redis，
所有用户与 app/worker 共享，个人每日额度仍单独判断。首次请求触发一次受共享锁保护的探测；
成功状态有效 30 分钟，距上次成功超过 5 分钟时可按需后台刷新，刷新期间仍允许使用未过期的成功状态。
实际复盘或 AI 老师调用成功会续期；真实服务失败立即更新共享故障状态，较早发起的成功调用不能覆盖较新的故障。
配置版本变化不会继承旧状态。临时故障按 `30/60/120/300` 秒退避，额度、鉴权或模型配置错误冷却 5 分钟。无有效成功状态且探测仍在进行时返回
`status=checking`，客户端应按 `retry_after_ms`（当前为 2000 毫秒）短轮询；页面
传输超时只结束等待动画，不应将检查中误判为业务调用失败。客户端静默刷新不先关闭已可用入口；
用户在检查中主动点击生成或重新生成时，保留本次意图并等待检查，成功后继续一次，无需再次点击。
切题、隐藏或卸载会取消等待中的生成意图，单纯进入页面不发起生成。

后台预热遇到 `checking`、`transient`、`status_unavailable` 按可恢复故障处理，
沿用有界队列重试并尊重共享冷却时间；检查中的预热至少等待 65 秒再重试，避免在 60 秒探测结束前耗尽次数。
`configuration`、`quota`、`unconfigured`、`user_quota` 不自动重复调用模型。
死信错误保留可用性原因；手动重试历史 `ai_service_unavailable` 死信时，恢复至少 3 次尝试预算，
不再继承旧版强制终止留下的 1 次预算。不自动重放既有死信。

```json
{
  "status": "available",
  "enabled": true,
  "reason": "",
  "message": "",
  "retry_after_ms": 300000
}
```

管理员更新绑定的 LLM 模型配置后会立即强制重新探测。只有测试已保存且参数完全匹配
的模型配置，才会更新共享健康状态；未保存表单的测试不会解锁用户功能。

`GET /ai/error-analysis/status/{wrong_question_id}` 只查询已持久化的结果，
返回 `ready`、`content`、`generated_at`；`ready=false` 本身不能证明后台仍在生成。
`POST /ai/error-analysis/recover` 接受错题 ID、`force_regenerate` 及可选
`baseline_generated_at`，返回 `queued`。小程序仅在网络响应丢失或 HTTP 408/502/504
时启动恢复与轮询；明确的 HTTP 4xx、500、503 等失败直接结束加载。

2026-11-23 修复：`force_regenerate=true` 在取得生成租约后、模型调用前，
统一使用 Redis 原子计数准入（直接请求和恢复 worker 共用）。重新生成冷却、单题滚动
24 小时次数和账号滚动 24 小时次数改为读取 `/app-users` 管理的用户有效策略；默认仍为
60 秒、3 次和 20 次，`-1` 表示对应维度不限。账号与各单题分别保留最近最多 1000 条
滚动记录，过期时间为 24 小时；其他题目不会挤掉本题仍有效的历史。旧共享账本中仍存在的
单题历史在当前题目准入或被共享账本挤出之前迁入单题账本；旧版本已经截断的历史无法恢复。
恢复有限额度后仍按同一滚动窗口判定。以稳定 question_id 计数，删除错题再
重新收录不会重置额度。失败也占尝试次数，拒绝或租约竞争不消耗其他次数。每日/月度
Token 与普通用户 RPM 使用同一份有效策略；日/月 Token 在不限时也同时预占和结算，
切换单个维度不会退还其他在途请求的预占，恢复有限后包含不限期间的已知消费和在途预占。
本地账本容量不足会拒绝付费准入，不能静默漏记。不限只解除业务额度，不移除并发、幂等、队列、
超时和模型健康保护。配置 Redis 后故障关闭付费准入，仅显式无 Redis 的本地模式使用进程内原子后备。

Prompt 版本 `v5-grounded-regeneration`：首次生成逻辑保持；强制生成携带有界上一版教学内容，
要求换解释角度、例子或练习步骤，并继续遵守服务端答案事实。强制请求采样温度 0.6，
具体兼容字段仍由现有 client 处理。不同文字不作必然保证；规范化后的三项教学内容完全重复
（忽略空白），或新内容未通过格式/图片/答案事实校验时，不更新内容和 `generated_at`，
不把规则保底文案作为重新生成成功。已知实际消耗仍记录到 AiChat 和 Token 账本，
不为重复内容自动追加模型调用。

业务拒绝仍为 HTTP 200，携带可选 `message`：`ai_regeneration_limited`、
`ai_regeneration_unavailable`、`ai_regeneration_unchanged`。限额响应同时返回
`limit_dimension`、当前有效 `limit_value` 和可计算的 `retry_after_seconds`；客户端
不再依赖写死的 60 秒、3 次或 20 次文案。拒绝时
`force_regenerated=false`；有可用历史内容时 `cache_preserved=true`、`from_cache=true`，
客户端保留旧解析并显示原因，不提示“已重新生成”。
`/recover` 入队另限每账号每分钟 3 次、每小时 30 次，返回 HTTP 429；限流存储不可用返回 503。
worker 最终生成仍须通过上述次数与 Token 额度准入，不能利用恢复入口绕过。

### POST `/ai/408-teacher`

2026-11-23 后续修复：Prompt 为 `408-teacher-v10-complete-points`，按动作输出最小 schema，首次输出预算 2400 token。仅讲解动作返回纯 `title`/`summary` 且缺正文时，在剩余生成时限不少于 5 秒、额度允许时最多修正一次；修正只要求 `sections`，预算 1200 token，两次生成共用 45 秒 deadline，逐次记录并结算实际用量。截断、过滤、回显题目、极短残片以及以“……的是/包括/如下/例如/所以”等引导词结尾的残缺尾巴仍直接拒绝，不以放宽正文门禁恢复成功。整个 HTTP 请求还包含数据库等开销，45 秒并非端到端承诺。老师请求显式向 gateway/client 传入绝对 deadline，排队和传输共用剩余时间；已派发的阻塞传输若被取消，先等待结果并结算已知用量再传播取消，未派发请求才可取消预留。未知用量不虚构零消耗退款。其他 AI 调用保留原有超时与取消语义。该 Prompt 已包含在 `v5.6.0` 及后续生产基线中。

降级响应新增可选 `fallback_reason`：`output_truncated`、`content_filtered`、`invalid_format`、`missing_body`、`invalid_options`、`invalid_question`、`budget_exhausted`、`service_unavailable`。摘要只显示一个原因；客户端对未知码使用通用失败说明，保留旧服务端响应兼容。`missing_body` 表示未收到可展示的正文，不代表已证明模型在输出长度处截断。生成题须含题干、选项、答案和非空解析。正文规范化兼容明确文本对象或字符串，保留完整教学段落，不再静默截成每组 5 条、每条 500 字；原始模型响应超过 32000 字符时拒绝展示。


执行服务端冻结的 408 AI 老师动作。请求不接受自由 Prompt，只接受
`question_id`、固定 `action` 及可选版本/诊断/考试上下文。模型健康检查不通过时返回
HTTP 503：

```json
{
  "detail": {
    "code": "ai_service_unavailable",
    "status": "unavailable",
    "enabled": false,
    "reason": "configuration",
    "message": "AI 服务配置或权限异常，等待管理员处理",
    "retry_after_ms": 300000
  }
}
```

小程序保留并展示已有老师结果，但禁用新的老师动作；管理员修复模型配置并且探测
成功后自动恢复。页面在老师面板内直接展示 `message` 或结构化原因，避免把所有禁用
情况折叠成通用网络错误。

2026-11-22 后续修复已发布：Prompt 版本为
`408-teacher-v6-single-lesson-envelope`。`explain_options` 仅要求模型生成
`{option_explanations: [{option, is_correct, reason}]}`。兼容接口若直接返回完整顶层
选项数组，服务端会将其映射为同一内部结构；七个固定动作均兼容完整的
`[单个讲解对象]`，不合并多个讲解对象或从截断数组中抽取内部对象。
完整 JSON 先解析，再处理带文字的对象，避免截取数组内花括号导致有效结果被拒绝；
截断数组、旧版自由段落数组不按成功结果接收。服务端校验选项完整且无重复、
判断为布尔值且与题目版本的标准答案一致、理由非空，再按原选项顺序投影为现有
`sections` 响应；模型内部字段不直接暴露给客户端，外部响应结构保持不变。
缺失或冲突返回 `from_fallback=true`、空 `sections` 和明确的未生成说明。
其他动作也须有有效讲解内容；仅回显题目、仅标题或空内容不能按成功响应接收。
全部降级响应均保留失败原因，不以题库原解析或知识点替代 AI 生成内容。
该约束不等同于对模型理由的语义正确性证明。
三个客户端老师入口只缓存成功生成结果；旧服务端全部动作的降级讲解、知识点、
生成题及后续动作在客户端也被清空，新版明确的失败原因予以保留。
老师专用反馈入口已移除，共用 `/ai/feedback` 接口仍供其他功能使用。
上一轮 v5 选项数组兼容修复已提交 `e124bd1f` 并发布后端；本次 v6 修复已提交
`e8af1e12` 并发布后端，客户端仍需另行编译与发布。

后续完整性修复已随 `16b26c88` 发布后端：Prompt 升级至 `408-teacher-v7-complete-action-body`。
讲解动作必须包含非空正文；知识串联可用有联系说明的知识点替代正文，
生成题动作必须含可校验单选题。单独 title/summary 不算成功；明确报告
输出截断、过滤或工具调用而非完成讲解时降级，用量仍记账。
客户端同样拒绝已知动作的摘要残片，失败内容不进入成功缓存。

2026-11-23 修复已发布后端 `2a248a30`：三个老师入口提交前先查询共享 availability，
仅 checking 时短轮询，最长等待 65 秒，检查成功后继续原教学动作。
若 GET 和 POST 之间健康状态失效，只有明确返回 `ai_service_unavailable` 且
`status=checking`、`reason=checking` 的生成前拒绝，才允许等待后额外提交一次。
网络超时、普通 503、额度和配置故障不自动重发 POST。
门禁拒绝或取消时释放已申请的 Token 预留，不记录为实际生成用量。

### POST `/ai/study-advice`

AI 学习建议。

```json
// Request
{
  "subject_id": 2
}

// Response
{
  "session_type": "study_advice",
  "content": {
    "weak_points": ["导数", "积分"],
    "recommended_focus": "建议重点复习...",
    "daily_plan": "今日学习计划..."
  },
  "from_cache": false,
  "from_fallback": false,
  "tokens_used": 200,
  "model": "qwen-plus (示例，实际由 admin_ai_model_configs 决定)",
  "duration_ms": 3000
}
```

### POST `/ai/explain`

AI 题目讲解。

```json
// Request
{
  "question_id": 1,
  "user_answer": "A",
  "is_correct": false,
  "focus": "solution"
}

// Response
{
  "question_id": 1,
  "explanation": "讲解内容...",
  "solution_steps": ["步骤1", "步骤2"],
  "key_knowledge_points": ["导数"],
  "common_mistakes": ["易错点"],
  "tokens_used": 300,
  "from_fallback": false
}
```

### POST `/ai/recommend`

相似题推荐。当前为规则推荐，不消耗 AI token。

```json
// Request
{
  "question_id": 1,
  "count": 5
}

// Response
{
  "source_question_id": 1,
  "recommendations": [
    {
      "question_id": 2,
      "subject_id": 2,
      "subject_code": "math2",
      "subject_name": "数学二",
      "question_type": "single_choice",
      "stem": "题干...",
      "knowledge_points": ["导数"],
      "match_reason": "知识点相同"
    }
  ],
  "strategy": "rule_based",
  "tokens_used": 0
}
```

### POST `/ai/report`

AI 学习报告。

```json
// Request
{
  "subject_id": 2,
  "days": 7
}

// Response
{
  "subject_id": 2,
  "subject_code": "math2",
  "subject_name": "数学二",
  "period_days": 7,
  "total_answered": 30,
  "accuracy": 0.73,
  "weak_points": [
    {"knowledge_point": "积分", "accuracy": 0.4, "suggestion": "加强基础题训练"}
  ],
  "strong_points": [
    {"knowledge_point": "极限", "accuracy": 0.9, "suggestion": "保持练习"}
  ],
  "learning_suggestions": ["优先复习积分"],
  "tokens_used": 500,
  "from_fallback": false
}
```

### POST `/ai/analyze-mistake`

AI 错因分析。

```json
// Request
{
  "question_id": 1,
  "user_answer": "B",
  "correct_answer": "A"
}

// Response
{
  "error_type": "concept",
  "error_type_label": "概念错误",
  "analysis": "错因分析...",
  "suggestion": "复习建议...",
  "tokens_used": 300,
  "from_fallback": false
}
```

> 2026-05-31 更新原因：同步当前 AI 学习引擎端点；`/ai/recommend` 为规则推荐，`tokens_used=0`。

---

## 统计看板

### GET `/stats/overview`

学习总览。

```json
{
  "total_practices": 50,
  "total_questions": 200,
  "total_correct": 140,
  "total_wrong": 60,
  "accuracy": 0.7,
  "total_duration_min": 300,
  "current_streak": 5,
  "today_practices": 2,
  "today_questions": 10,
  "today_correct": 7,
  "today_duration_min": 15
}
```

### GET `/stats/subjects`

学科维度统计（返回数组）。

| 参数 | 类型 | 说明 |
|------|------|------|
| days | int | 统计天数，默认不限 |

### GET `/stats/trends`

学习趋势。

| 参数 | 类型 | 说明 |
|------|------|------|
| days | int | 天数，默认 7，最大 90 |

### GET `/stats/behavior`

学习行为分析。

### GET `/stats/forgetting`

遗忘趋势分析。

### GET `/stats/ai-diagnosis`

错题本 AI 洞察；普通请求沿用同步行为。以下可选布尔参数提供后台生成模式（默认均为 `false`）：

- `background=true`：先返回在册错题与历史未掌握题的规则整理，并按需启动当前用户的后台任务。
- `refresh=true`：后台模式下主动更新；已有进行中的任务直接复用，不重复调用模型。
- `poll_only=true`：只读取已有任务，不创建或重投生成请求。

响应保留 `summary`、`weak_points`、`strong_points`、`learning_suggestions`、`generated`，新增 `status: "pending" | "ready"`。本地结果为 `generated: false`；客户端在 pending 期间保留可读内容并轮询，完整结果返回后自动替换。Redis 临时故障时初始请求回退本地结果；轮询保持 pending，避免误判完成。

后台任务限制生成 65 秒、发布重试 12 秒；租约 90 秒，客户端轮询最多 36 次、间隔 2.5 秒。结果与租约使用独立 key，普通学习统计清理不会删除进行中的任务；账户注销严格撤销租约并删除结果，最终发布重新检查 active 生命周期。任务注册至现有后台任务管理器，在应用关闭、连接释放前取消并等待。接口仍使用普通用户鉴权与原有 AI 配额/计费服务，不新增模型凭据来源。

2026-12-03 实现并部署：洞察改为证据驱动，Prompt/结果缓存版本 `v2`。分析范围为本人有效在册错题中的未掌握题、近60天新增或复习的题；不读取其他用户或移除记录。知识点和题干、答案、解析均绑定错题产生时的不可变版本，科目从知识点归属确定；未标知识点的题明确标记“科目（知识点待补）”，不冒充具体知识点。按未掌握、到期、实际判错和科目轮转选择最多12道代表题；每题分别读取近60天最近3次练习、3次复习，次数统计覆盖同窗口全记录，未判分自评不计作判错。代表题上下文总预算32000字符，各文本字段另有截断上限。

模型返回最多3条 `findings`，每条包含输入中的知识点ID、对应代表题引用、待验证错因、现在如何练习、自测标准。服务端校验引用存在及知识点关联；无效响应降级规则整理，不将模型自报百分比作为统计。仍兼容原 `weak_points` 结构，新增 `topic_id`、`subject`、`total_wrong`、`mastered`、`evidence`；`accuracy` 是该范围错题标记掌握占比，非总体能力或练习正确率。顶层新增 `source: llm|rules`、`reason`、`contract_version`、`total_wrong`、`sampled_questions`、`period_days`、`limitations`。引用含 `wrong_question_id`、`question_version_id`、近60天实际判错和复习次数、标记掌握和到期状态；发给模型时剔除数据库题目/错题/版本ID，用临时证据ID引用。缺少推理过程时错因仅为假设，文本语义正确性仍需真实模型和学习者验证。

新增 `GET /stats/ai-diagnosis/evidence/{wrong_question_id}?question_version_id=<正整数>`：普通用户鉴权，校验归属、在册、题目批准/有效状态和错题当前绑定版本；通过既有考试答案访问门禁后返回冻结版本题目。无权限、移除或版本变更返回404，进行中考试阻断返回409。小程序以只读遮答案预览打开，不改变普通错题详情的“展示当前题库”语义。客户端洞察缓存版本2，有效10分钟，退出登录清理所有旧/新版本洞察缓存；结果缓存版本2、租约仍为共享版本1，保留账号统一和注销的并发协调。

依据与取舍：采用 [EEF Feedback](https://educationendowmentfoundation.org.uk/education-evidence/teaching-learning-toolkit/feedback) 的具体、可行动反馈原则；[Learning Scientists 检索练习](https://www.learningscientists.org/blog/2016/6/23-1) 的先回忆再核对原则；[OpenAI evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices) 的场景化通过/失败评估，用回归测试校验引用、版本、统计与权限。检索到的通用LLM辅导项目没有直接替代本仓库版本、权限及计费边界的收益，未引入新依赖。

### GET `/stats/dashboard`

一站式看板聚合（包含 overview + subjects + trends + behavior + forgetting）。

| 参数 | 类型 | 说明 |
|------|------|------|
| refresh | bool | 默认 `false`；复习完成返回首页时传 `true`，跳过旧缓存读取并在计算后覆盖缓存 |

### GET `/stats/growth`

成长主页摘要。支持与 `/stats/dashboard` 相同的 `refresh=true` 参数；显式刷新仍写回 120 秒缓存。

---
