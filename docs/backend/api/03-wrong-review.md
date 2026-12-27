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
      "ease_factor": 2.6
    }
  ]
}
```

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
  "batch_size": 10,
  "current_batch_no": 1,
  "total_batch_count": 2,
  "remaining_batch_count": 1,
  "has_due_review": true,
  "is_completed": false
}
```

### GET `/review/today/result`

今日复习完成结果汇总（正确/错误/掌握/明日待复习数）。

### POST `/review/today/next-batch`

获取下一批待复习题目（提交上一批后领取）。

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
      "correct_answer": "B"
    }
  ],
  "total": 1
}
```

`wrong_question_id` 仅在成功判错且已同步错题本时返回；答对、提交失败或响应缺失时为 `null`。小程序练习结果页用它进入该题错题详情。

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

复习历史（分页）。

### POST `/review/{schedule_id}/master`

标记已掌握。

### POST `/review/{schedule_id}/unmaster`

取消已掌握。

> 已移除：`POST /review/grade-submit`（单题自动批改端点已不存在，统一走 `POST /review/grade-batch`）。

---
