# 复习系统 Smoke Test 检查清单

> 开发者手工验证步骤。每次修改复习调度相关逻辑后执行，确保核心流程不退化。最后更新：2026-12-29（接口与回归测试清单按当前源码核对；练习提交走 `batch-submit`，复习评分统一走 `grade-batch`）。

---

## 前置条件

- 后端服务运行中（`pytest` 全量用例通过）
- 数据库中有至少 1 个用户和若干题目
- 准备好 API 工具（curl / httpie / 小程序开发者工具）

---

## 检查项

### 1. 做错题 → 自动进入复习

先用当前会话获取一个不可变题目批次，再从响应中取 `batch_token`、题目 ID、`question_version_id` 和 `submission_request_id`：

```
GET /api/v1/practice/questions?subject_id=1&count=1&mode=random
```

```json
POST /api/v1/practice/batch-submit
{
  "batch_token": "<GET 响应中的 batch_token>",
  "answers": [
    {
      "question_id": 1,
      "user_answer": "B",
      "used_time": 30
    }
  ],
  "skipped_question_ids": [],
  "session": {
    "request_id": "<GET 响应中的 submission_request_id>",
    "subject_id": 1,
    "mode": "random",
    "started_at": "2026-12-29T00:00:00Z",
    "finished_at": "2026-12-29T00:01:00Z",
    "duration_sec": 60,
    "question_count": 1,
    "answered_count": 1,
    "status": "completed"
  }
}
```

`random` 模式下 `answers[].request_id` 应省略（服务端批次未下发推荐反馈 ID）；若改用 `smart` / `similar`，必须把 GET 响应中的 `request_id` 原样填入每个已作答条目。

**验证：**
- [ ] Response 中 `results[0].is_wrong_added` = `true`
- [ ] `WrongQuestion` 表新增或更新记录，`user_id`、`question_id` 正确
- [ ] `ReviewSchedule` 表新增或重置记录，绑定作答时的 `question_version_id`；新错题首次到期时间为下一个上海自然日起点；新记录 `occurrence_seq=0`，已有记录被新错题重置时 `occurrence_seq += 1`
- [ ] `WrongQuestion` 仅保存错题分析数据，复习参数只从 `ReviewSchedule` 读取

### 2. 今日待复习可查到

```
GET /api/v1/review/today?subject_id=1&limit=20
```

不按科目筛选时省略 `subject_id`；`limit` 范围为 1–100。刚做错的新题默认从下一个上海自然日起到期，验证“今日”列表时应使用另一条已到期且未掌握的测试记录，或仅在本地测试库把该 `ReviewSchedule.next_review_at` 调整到今日边界内。

**验证：**
- [ ] Response 的 `questions[]` 包含已到期且未掌握的题目
- [ ] `total_today` > 0
- [ ] `questions[].schedule_id`、`question_version_id`、`occurrence_seq` 与 `ReviewSchedule` 当前不可变任务元组一致
- [ ] 返回数据不含标准答案（仅为复习用途）

### 3. SM-2 评分规则（rating 直接行为）

API 已不支持自带 rating 的单条/批量提交（`schedule-submit` / `grade-submit` 均已移除）；各 rating 的 SM-2 行为由服务层与调度回归测试直接覆盖：

```
pytest backend/tests/test_services/test_review_scheduler.py
pytest backend/tests/test_services/test_review_scheduler_service.py
pytest backend/tests/test_api/test_review_api.py
```

**验证：**
- [ ] rating=0：`interval_after` = 1、`repetitions` = 0、`next_review_at` 为下一个上海自然日起点、`ease_factor` 下降
- [ ] rating=4：`repetitions` 递增（+1）、`ease_factor` 保持不变（增量 0）；首次为 1 天，第二次为 6 天，后续按 `interval × ease_factor` 推进
- [ ] rating=5：`repetitions` 递增（+1）、`ease_factor` 上升；只有满分评分会增加难度因子

### 4. 自动批改（grade-batch，单条）

`schedule_id`、`question_id`、`question_version_id` 与 `occurrence_seq` 必须取自 `/review/today` 或 `/review/today/next-batch` 的当前响应；`request_id` 至少 8 个字符，用于单条幂等重放。

```
POST /api/v1/review/grade-batch
{
  "reviews": [
    {
      "schedule_id": 1,
      "question_id": 1,
      "question_version_id": 555,
      "occurrence_seq": 0,
      "request_id": "smoke-single-0001",
      "user_answer": "A"
    }
  ]
}
```

**验证：**
- [ ] 答案匹配 → `is_correct=true`（服务端按 rating=4 推进）
- [ ] 答案不匹配 → `is_correct=false`（服务端按 rating=1 推进）
- [ ] `schedule_id` / `question_id` / `question_version_id` / `occurrence_seq` 须与 `/review/today` 返回的一致，否则该条返回 `success=false`
- [ ] ReviewSchedule 状态按 SM-2 推进，ReviewRecord 新增记录

### 5. 批量自动批改

```
POST /api/v1/review/grade-batch
{
  "reviews": [
    {
      "schedule_id": 1,
      "question_id": 1,
      "question_version_id": 555,
      "occurrence_seq": 0,
      "request_id": "smoke-batch-0001",
      "user_answer": "A"
    },
    {
      "schedule_id": 2,
      "question_id": 2,
      "question_version_id": 666,
      "occurrence_seq": 0,
      "request_id": "smoke-batch-0002",
      "user_answer": "B"
    }
  ]
}
```

**验证：**
- [ ] 全部成功处理，`total` = 提交数
- [ ] `correct_count` + `wrong_count` 只统计 `success=true` 的条目；失败条目不进入两者
- [ ] 单条 schedule 不存在、版本不匹配或 `occurrence_seq` 过期时，整批仍返回 200，但该条为 `success=false` 并带 `error_code`，不会回滚其他有效条目

### 6. 标记已掌握

```
POST /api/v1/review/{schedule_id}/master
```

**验证：**
- [ ] Response `mastered` = `true`
- [ ] Response 返回最新 `occurrence_seq`、`active` 与 `changed`
- [ ] ReviewSchedule.mastered = True
- [ ] WrongQuestion.mastered = True（同步一致）
- [ ] `/review/today` 不再包含该题
- [ ] `/review/schedule-stats` 统计中该题的 scheduled 仍在，但 remaining 减少

### 7. 取消已掌握

```
POST /api/v1/review/{schedule_id}/unmaster
```

**验证：**
- [ ] Response `mastered` = `false`
- [ ] 对仍 active 的 schedule 返回 `changed=true`；对已被其他请求移除的 inactive schedule 返回 `active=false`、`changed=false`，不会复活已结束任务
- [ ] ReviewSchedule.mastered = False
- [ ] WrongQuestion.mastered = False（同步一致）
- [ ] 当该题 `next_review_at` 已落在今日范围时，`/review/today` 重新出现该题

### 8. 当前复习接口

```
GET /api/v1/review/today
```

**验证：**
- [ ] 返回题目均属于 `ReviewSchedule` 待复习范围
- [ ] 已确认旧 `/review/due`、`/review/submit`、`/review/stats`、`/review/schedule-submit`、`/review/batch-submit`、`/review/grade-submit` 不再作为当前接口调用

### 9. 复习统计合理

```
GET /api/v1/review/schedule-stats?days=7
```

**验证：**
- [ ] `total_scheduled` 为 active `ReviewSchedule` 数；包含已掌握记录
- [ ] `remaining_today` 统计今日到期且未掌握的有效调度；`overdue` 统计今日之前已到期且未掌握的记录
- [ ] `total_reviewed_today` 为今日 `ReviewRecord` 提交次数，可因重复练习大于当日到期题数
- [ ] `accuracy_last_7d`（`days=7`）在 0~1 之间
- [ ] `by_subject` 分类统计与各科目实际数据一致

---

## 回归边界

| 场景 | 关注点 |
|------|--------|
| rating=0 合法 | 不抛 ValueError，SM-2 正常计算 |
| rating=5 极限值 | 间隔与 `efactor` 有限增长；`calc_sm2()` 只约束 `efactor >= 1.3` |
| 相同 `request_id` 重放 | 返回原结果，不重复推进 schedule |
| 新 occurrence 再次提交 | 旧 `occurrence_seq` 被拒绝；新任务按更新后的 schedule 参数计算 |
| 错题 → 做对 → 又做错 | SM-2 正确重置，不累加历史计数 |
| 数据库/Redis 故障 | 返回明确的 5xx，不能产生只写部分题目的脏提交 |

---

> 最后更新：2026-12-29

---

## 相关链接

- [[docs/backend/API_SPEC.md|API_SPEC]] — App API 合约
- [[docs/backend/DB_SCHEMA.md|DB_SCHEMA]] — App 数据模型
- [[docs/backend/STORAGE_DESIGN.md|STORAGE_DESIGN]] — 存储设计
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/architecture/REVIEW_SYSTEM_DESIGN.md|REVIEW_SYSTEM_DESIGN]] — 复习系统设计
