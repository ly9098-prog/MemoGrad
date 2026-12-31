# 错题与复习

[← 返回 API 规范索引](../API_SPEC.md)

## 错题本

### GET `/wrong-questions`

错题列表（分页）。

| 参数 | 类型 | 说明 |
|------|------|------|
| subject_id | int? | 筛选科目 |
| error_type | string? | 筛选错误类型 |
| topic | string? | 筛选知识点主题 |
| date_from | date? | 加入错题本的开始日期，`YYYY-MM-DD`，北京时间，包含当天 |
| date_to | date? | 加入错题本的结束日期，`YYYY-MM-DD`，北京时间，包含当天 |
| page | int | 默认 1 |
| page_size | int | 默认 20（1-100） |

日期条件作用于 `WrongQuestion.created_at`，与学科、错因和知识点条件组合使用；查询总数与分页使用同一组条件。结束日期覆盖当天最后一刻（内部使用次日北京时间零点之前的 UTC 范围）。日期参数均可省略；无效日期或开始日期晚于结束日期返回 422。

### GET `/wrong-questions/task-flow`

错题任务流，按今日应复习、高频错题、最近新增、待巩固、已掌握分组。支持与列表一致的 `subject_id`、`error_type`、`topic`、`product_scope`、`date_from`、`date_to` 参数；`preview_size` 默认 3，范围 1-10。日期筛选同时作用于分组总数、预览条目和 `summary`；不是只过滤当前页或预览条目。无日期条件时保持原有完整错题本统计。

### GET `/wrong-questions/stats`

错题统计。

```json
{
  "total": 50,
  "unmastered": 30,
  "by_subject": [
    {"subject_id": 2, "subject_code": "math2", "subject_name": "数学二", "count": 20},
    {"subject_id": 3, "subject_code": "exam408", "subject_name": "计算机 408", "count": 18},
    {"subject_id": 4, "subject_code": "english", "subject_name": "英语", "count": 12}
  ],
  "by_error_type": {
    "concept": 15,
    "calculation": 20,
    "careless": 10,
    "other": 5
  }
}
```

### GET `/wrong-questions/by-question/{question_id}`

按题目 ID 查询当前登录用户的有效错题 ID，供练习/今日复习结果缓存缺失错题 ID 时恢复跳转。返回 `{ "question_id": 12, "wrong_question_id": 71 }`；没有本人的有效错题（含已移除）时 `wrong_question_id` 为 `null`。只读、无答案和解析字段，不创建或恢复错题。客户端缓存已有有效 ID 时直接跳转；缺 ID 时按需查询，网络失败提示重试，查到后回填结果页三个列表与批量选择计数。

2026-11-23：本地实现及隔离 HTTP/SQLite 测试通过，尚未生产部署。

### GET `/wrong-questions/{id}`

单条错题详情（含关联题目信息）。

2026-12-02 本地修复：`ai_analysis` 优先返回数据库中已保存且与本题内容、作答事实一致的分析，`ai_analysis_status="ready"`；不会因为 Prompt、模型配置或复习次数改变而隐藏已保存内容，读取详情不解析模型配置、不触发重新生成。新写入的 `input_signature` 包含独立材料签名和完整生成缓存签名：材料签名覆盖题干、完整选项、题型、正确/错误答案及图片；生成缓存仍严格使用完整签名。旧数据通过本错题关联的不可变版本快照核对材料；无法证明一致、版本漂移或作答核对失败时不展示旧分析，状态为 `stale`。无已保存内容为 `empty`。客户端优先展示可用 AI 分析，未取得可展示的 AI 分析才使用题库 `analysis`，并明确标为题目解析。源码验收边界见 `docs/project/BUGS_HISTORY.md` 当日记录；尚未发布。

### PUT `/wrong-questions/{id}`

更新错题（标记已掌握 / 修改错误类型）。

标记掌握/取消掌握在行锁内重读排期与错题状态；若排期已被移出（`is_active=false`），旧请求为无操作：`changed=false`、不写状态、事件或统计，合法重新加入走 `add_to_review`。

```json
{
  "mastered": true,
  "error_type": "calculation"
}
```

### GET `/wrong-questions/diagnosis/taxonomy`

错误分类字典（错因分类树）。

### GET `/wrong-questions/diagnosis/stats`

错因诊断统计。

### GET `/wrong-questions/{id}/diagnosis`

单条错题的诊断结果。

### PUT `/wrong-questions/{id}/diagnosis`

更新单条错题的诊断结果。

### POST `/wrong-questions/{id}/diagnosis/suggest`

AI 错因诊断建议（辅助，需人工确认）。

### POST `/wrong-questions/batch`

批量错题操作。

批量加入复习、掌握与移出在读取任何 `WrongQuestion` 前先取得当前用户事务级锁，取得题目锁后用行锁重读实体；与同用户 `record_wrong`（v2 自动加入）或并发批量交错时，错题与排期都写入最新版本，展示顺序与幂等语义不变。对已移出记录的掌握/移出返回 `changed=false`，不写状态、事件或统计；合法重新加入仍走 `add_to_review`。

> 已移除：`PUT /wrong-questions/{id}/quality`（质量评分端点已不存在；SM-2 评分提交统一走 `POST /review/grade-batch`，见复习章节）。

---

## 复习

### GET `/review/today`

今日待复习列表（分页）。

| 参数 | 类型 | 说明 |
|------|------|------|
| subject_id | int? | 筛选科目 |
| limit | int | 默认 20 |

```json
// Response
{
  "total_today": 10,
  "questions": [
    {
      "schedule_id": 1,
      "question_id": 100,
      "subject_id": 2,
      "subject_code": "math2",
      "subject_name": "数学二",
      "question_type": "choice",
      "stem": "题干...",
      "interval": 6,
      "repetitions": 1,
      "ease_factor": 2.6,
      "algorithm_version": "retention_v2",
      "review_stage": "early_2_day",
      "priority_reason": "逾期优先"
    }
  ]
}
```

`algorithm_version` 与 `review_stage` 用于说明当前排期策略及阶段，不表示记忆概率。存量排期默认保持 `sm2_v1`；新错题默认使用 `retention_v2`（可由 `REVIEW_SCHEDULE_POLICY` 配置）。`priority_reason` 解释本批次为何优先领取该题（逾期、薄弱知识点或到期顺序），不是分数。

### GET `/review/today/overview`

今日复习任务流概览（批次 / 完成情况 / 预计时长）。

```json
// Response
{
  "date": "2026-08-10",
  "today_due_count": 12,
  "today_completed_count": 3,
  "today_remaining_count": 9,
  "today_overdue_count": 2,
  "today_new_due_count": 1,
  "estimated_minutes": 18,
  "recommended_today_count": 9,
  "beyond_recommended_count": 0,
  "budget_source": "study_plan",
  "days_to_exam": 10,
  "exam_phase": "sprint",
  "priority_note": "距目标日 10 天，先完成逾期和薄弱题，软预算降为每日 34 道；积压仍可继续。",
  "plan_target_date": "2027-01-10",
  "plan_expired": false,
  "batch_size": 10,
  "current_batch_no": 1,
  "total_batch_count": 2,
  "remaining_batch_count": 1,
  "has_due_review": true,
  "is_completed": false
}
```

`recommended_today_count` 是软建议，不是任务截断；`beyond_recommended_count` 必须和“仍可继续”入口一起展示。每日分钟预算按约 2 分钟/题折算（10–60 道），无计划时回退 40 道；考期降载与过期回退后的当日容量为 `capacity`。今日建议剩余为 `min(today_remaining_count, max(0, capacity - today_completed_count))`：今日完成数按现有口径包含已复习与手动掌握并按题目去重，因此容量用完后 `recommended_today_count=0`、`beyond_recommended_count=today_remaining_count`，Web 与小程序都显示 0 和超额并保留“仍可继续”。概览与 `/review/today/next-batch` 使用同一完成数与容量口径，积压轮转仍可主动继续。`budget_source` 当前为 `study_plan`、`default` 或 `default_expired`；目标考期已过时 `plan_expired=true` 并安全回退默认预算。`days_to_exam` 为上海日历日差值。

### GET `/review/today/result`

今日复习完成结果汇总（正确/错误/掌握/明日待复习数）。

### POST `/review/today/next-batch`

获取下一批待复习题目（提交上一批后领取）。请求体 `{"batch_size": 10}`，范围为 1–40。剩余题不超过今日软预算时按“逾期 → 薄弱知识点 → 普通到期”严格排序；积压超过软预算时按“逾期 3 / 薄弱 2 / 普通 1”的 6 槽周期交错（按本日完成数轮转起点）防饥饿。每道题返回 `priority_reason`；未作答题目留在待复习集合，不会因为预算或本批次上限被删除。

### GET `/review/questions/{question_id}/variants`

同知识点变式候选，供 Web 复习反馈和小程序后续接入使用。只读、无答案，返回当前科目范围内审核通过且启用的最新不可变版本；排除原题并去重，无候选时返回 `success=false, reason=no_candidates, variants=[]`。变式只进入普通练习，不消耗原复习任务。

```json
{
  "success": true,
  "reason": "ok",
  "knowledge_points": ["线性表"],
  "variants": [
    {
      "question_id": 44,
      "question_version_id": 440,
      "subject_id": 3,
      "question_type": "single_choice",
      "stem": "同知识点变式题干…",
      "knowledge_points": ["线性表"]
    }
  ]
}
```

### POST `/review/grade-batch`

批量自动批改 + 提交复习评分（上限 40 条）。服务端按作答对错映射 rating：正确 → 4，错误 → 1；不支持调用方自带 rating。

```json
// Request
{
  "reviews": [
    {
      "schedule_id": 1,
      "question_id": 100,
      "question_version_id": 555,
      "occurrence_seq": 0,
      "request_id": "client-generated-id-8+",
      "user_answer": "A"
    }
  ],
  "session": {
    "request_id": "session-request-id",
    "duration_sec": 180
  }
}

// Response（逐条结果；单条失败不中断整批）
{
  "results": [
    {
      "schedule_id": 1,
      "question_id": 100,
      "question_version_id": 555,
      "wrong_question_id": 88,
      "occurrence_seq": 1,
      "request_id": "client-generated-id-8+",
      "success": true,
      "is_correct": false,
      "correct_answer": "B",
      "algorithm_version": "retention_v2",
      "review_stage": "early_1_day",
      "interval_after": 1,
      "next_review_at": "2027-01-01T16:00:00",
      "analysis": "解析内容（沿用该题版本解析）",
      "mastery_percent": 20
    }
  ],
  "total": 1
}
```

`wrong_question_id` 仅在成功判错且已同步错题本时返回；答对、提交失败或响应缺失时为 `null`。小程序练习结果页用它进入该题错题详情。

逐条 `request_id` 必须由客户端按 `(schedule_id, occurrence_seq, question_id)` 稳定生成，网络超时重试复用同一值；同一条目换答案或换版本会按业务错误拒绝，同一批次内重复的 `(schedule_id, occurrence_seq)` 或 `request_id` 仅首次处理，后续返回 `REVIEW_BATCH_DUPLICATE`。`session.request_id` 按“用户会话 + 批次”稳定生成；评分、逐 occurrence 计时 claim 与科目时长在同一个数据库事务提交，同一 occurrence 最多计一次，同 session_id 的并发新 occurrence 合并计时，重复提交不重复记录学习时长。v40 升级为每个迁移前 `ReviewRecord` 回填唯一 claim（`session_request_id='__legacy_pre_v40__'`）：旧记录重放即使发生在同一旧分段键下已写入新 occurrence claim 之后也绝不会被计费，新 occurrence 仍按不可变 `ReviewRecord` 正常计时，纯旧、纯新、混合、重复/换键、并发与事务回滚均保持该归属。每条结果包含 `algorithm_version`、`review_stage`、`analysis`、`interval_after`、`next_review_at` 和 `mastery_percent`；缺失/错误条目使用该请求所属 schedule 的存储 `algorithm_version`，无归属或无权条目为 `unknown` 且 `correct_answer` 为空、`analysis` 为 `null`。`review_stage` 说明策略阶段，`mastery_percent` 只是阶段映射值，不是记忆概率。同一排期在同一上海自然日只推进一次，精确重放返回原结果。

Web 与小程序复习入口必须消费本接口的成功/失败语义：

- `refresh_required=true` 或版本/occurrence 过期：丢弃本地旧题，重新拉取概览与下一批；
- 仅 `retryable=true` 的网络/临时失败：复用同一份 payload 重试，不重排题目；
- 未作答：不提交、不标记完成，保留到下次 `next-batch`；
- 同一份提交重复到达：按逐条 `request_id` 幂等重放，不双计；
- 批内重复任务/请求、版本重绑后旧 `algorithm_version` 或无权条目：按上述 per-item error 字段处理，`total` 保持提交条目数，失败不计入 `correct_count`/`wrong_count`。

> 已移除：`POST /review/schedule-submit`、`POST /review/batch-submit`（自评 rating 的单条/批量提交端点已不存在）。

### GET `/review/schedule-stats`

复习统计。

```json
{
  "total_scheduled": 50,
  "total_reviewed_today": 3,
  "remaining_today": 9,
  "overdue": 2,
  "accuracy_last_7d": 0.78,
  "by_subject": [
    {"subject_id": 2, "subject_code": "math2", "subject_name": "数学二", "scheduled": 20, "reviewed": 5, "remaining": 8}
  ]
}
```

### GET `/review/history`

复习历史（分页）。新增 `algorithm_version` 说明该条记录使用的排期策略；旧记录默认 `sm2_v1`。

### POST `/review/{schedule_id}/master`

标记已掌握。

在锁内重读排期与错题状态；`mastered` 返回实际状态。掌握事件由排期自身持有（`review_schedules.mastered_at`，`v41_review_schedule_mastered_at`），所以没有对应 `WrongQuestion` 行的孤儿排期同样可以掌握：`changed=true`、计入今日完成、递增 `occurrence_seq`，重试 `changed=false` 幂等，且不伪造错题行；撤销后回到待完成。若排期已被移出（`is_active=false`），旧请求为无操作：`changed=false`、`mastered` 保持真实状态，且不写状态、事件或统计；合法重新加入仍需走 `add_to_review`，重加后可正常掌握。

### POST `/review/{schedule_id}/unmaster`

取消已掌握。

在锁内重读排期与错题状态；`mastered` 返回实际状态。撤销会清空排期自身的 `mastered_at`，孤儿排期与带错题行的排期都回到今日待复习集合，重试幂等。对已被其他请求移出的 inactive 排期，旧请求为无操作：`changed=false`、不写状态、事件或统计，不会复活已结束任务；合法重新加入走 `add_to_review`。

> 已移除：`POST /review/grade-submit`（单题自动批改端点已不存在，统一走 `POST /review/grade-batch`）。

---
