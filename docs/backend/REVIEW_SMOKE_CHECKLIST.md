# 复习系统 Smoke Test 检查清单

> 开发者手工验证步骤。每次修改复习调度相关逻辑后执行，确保核心流程不退化。最后更新：2026-12-31（接口与回归测试清单按当前源码核对；练习提交走 `batch-submit`，复习评分统一走 `grade-batch`）。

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
- [ ] 新记录 `algorithm_version` 等于当前 `REVIEW_SCHEDULE_POLICY`（默认 `retention_v2`）；存量记录仍为 `sm2_v1`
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
- [ ] `questions[].review_stage` 与 `algorithm_version` 可解释；`priority_reason` 为逾期/薄弱/到期之一，不出现记忆概率表述
- [ ] 返回数据不含标准答案（仅为复习用途）

### 2.1 今日概览的预算与考期回退

```
GET /api/v1/review/today/overview
```

**验证：**
- [ ] `recommended_today_count` + `beyond_recommended_count` 与 `today_remaining_count` 一致，仅作软建议
- [ ] 今日建议剩余 = `min(today_remaining_count, max(0, capacity - today_completed_count))`；今日手动掌握按现有口径计入完成数并与已复习题目去重
- [ ] 50 题到期、容量 45、今日完成 10 时 `today_remaining_count=40`、`recommended_today_count=35`、`beyond_recommended_count=5`；刚好用完容量时建议为 0
- [ ] 容量耗尽时仍按 `today_remaining_count` 显示超额并允许主动继续，Web 与小程序均正确显示 0 和超额
- [ ] 上海跨日重置完成数；考前降载、无计划回退与过期回退都使用同一扣减口径，概览与 `/today/next-batch` 一致，积压轮转不饿死
- [ ] 有学习计划时 `budget_source=study_plan`，无计划为 `default`；目标考期已过为 `default_expired` 且 `plan_expired=true`
- [ ] 距考期 14 天内 `exam_phase=sprint` 且预算下降；`priority_note` 不承诺记忆率
- [ ] `all_question_ids`、`completed_question_ids`、`remaining_question_ids` 使用同一题目 ID 域并保留所有到期题；实际领组在 `/today/next-batch` 预算内严格按逾期 → 薄弱 → 到期排序，积压超预算时按逾期 3 / 薄弱 2 / 普通 1 交错轮转，返回 `priority_reason`
- [ ] 目标考期在 3–60 天内时，超过 `days_to_exam - 1` 的维护间隔稳定分散到考前最多 7 天窗口，不扎堆考前一天；≤2 天或 >60 天不额外挪动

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
- [ ] ReviewSchedule 按该行 `algorithm_version` 推进（存量 `sm2_v1` 保持原 SM-2；新排期默认 `retention_v2`），ReviewRecord 新增记录并保存版本与前后快照
- [ ] 同一上海自然日内同一排期只推进一次；相同 `request_id` 重放返回原结果，换答案复用同一 ID 或同日新 occurrence 被拒绝
- [ ] 同一批次重复 `(schedule_id, occurrence_seq)` 或 `request_id` 时，后续重复项为 `success=false`、`error_code=REVIEW_BATCH_DUPLICATE`，`correct_count`/`wrong_count` 只计成功条目
- [ ] 带 `retention_v2` 排期的缺失/版本过期错误结果仍返回 `retention_v2`；无权 schedule 返回 `algorithm_version="unknown"` 且不泄露 `correct_answer`/`analysis`
- [ ] `session.request_id` 重复提交不双计时；同一 session_id 并发提交不同 occurrence 时题目数与时长均累加；session 写入失败与评分一起回滚而不静默丢失
- [ ] v40 迁移为存量 `ReviewRecord` 回填 `__legacy_pre_v40__` claim：旧记录重放即使同一旧分段键下已有新 claim 也不计费；旧 1 题 60 秒 + 混合新 1 题 60 秒 = 2 题 120 秒，重试不增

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
- [ ] 错误结果的 `algorithm_version` 为该 schedule 存储版本（无归属为 `unknown`），响应 schema 不再默认误报 `sm2_v1`
- [ ] 只提交已作答题目时，未作答题目仍在 `next-batch` 中出现；同一份 `request_id` 重放不新增 `review_records`
- [ ] 成功结果包含 `analysis`、`algorithm_version`、`review_stage`、`next_review_at`、`mastery_percent`；`review_stage` 说明策略阶段，`mastery_percent` 仅作阶段映射而非记忆概率
- [ ] 重叠批次与版本重绑无死锁/挂起；即使队列轮转次序不同，结果仍按原请求顺序返回且每 occurrence 只消费一次

### 5.1 Web 到期复习入口

从 Web 错题本点击“到期复习”或首页“今日复习”：

- [ ] 浏览器 URL 进入 `/mistakes/review`，不是 `/practice`
- [ ] 普通用户访问 `/mistakes/review` 不被路由守卫重定向到 `/dashboard`；登录返回地址也接受该路径
- [ ] 概览显示剩余、逾期、预计用时、建议预算、考前阶段；开始后走 `/review/today/next-batch`
- [ ] 错题本选择 30 道时进入复习页仍为每组 30 道；错题本侧栏到期末计数与全局今日复习入口一致
- [ ] 作答提交只调用 `/review/grade-batch`；网络断开时“重试同一份提交”复用相同逐题 `request_id`，不调用 `/practice/batch-submit`
- [ ] 刷新页面后同组已答草稿恢复；未答题仍可补做；旧版本/`refresh_required` 显示刷新任务入口并可重新领取最新题目
- [ ] 反馈可见解析、下次复习日期、阶段和变式入口；变式链接进入普通 `/practice?question_ids=...`，不重复消耗复习任务

### 5.2 同知识点变式

```
GET /api/v1/review/questions/{question_id}/variants?limit=3
```

**验证：**
- [ ] 返回题目属于当前 408 可访问科目、审核通过且启用；排除原题并去重
- [ ] 候选必须由最新不可变版本提供，且最新版本仍属于当前权限范围、包含原知识点并可由普通练习作答
- [ ] 无知识点或无候选时 `success=false`、`variants=[]`，不报 500
- [ ] 变式只读无答案，不改变 `ReviewSchedule` 或 `ReviewRecord`

### 6. 标记已掌握

```
POST /api/v1/review/{schedule_id}/master
```

**验证：**
- [ ] Response `mastered` = `true`
- [ ] `mastered` 返回实际状态；对已移出（inactive）排期的旧掌握请求返回 `active=false`、`changed=false`，不写状态、事件或统计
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
- [ ] `mastered` 返回实际状态；对已移出排期的旧请求返回 `active=false`、`changed=false`，不写状态、事件或统计
- [ ] 对仍 active 的 schedule 返回 `changed=true`；对已被其他请求移除的 inactive schedule 返回 `active=false`、`changed=false`，不会复活已结束任务
- [ ] ReviewSchedule.mastered = False
- [ ] WrongQuestion.mastered = False（同步一致）
- [ ] 当该题 `next_review_at` 已落在今日范围时，`/review/today` 重新出现该题
- [ ] 已移出记录可通过 `add_to_review` 合法重新加入，重新加入后可正常掌握/取消掌握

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

### 10. 迁移与兼容回退

- [ ] `alembic heads` 唯一，隔离 SQLite/PostgreSQL 升级后存量 `review_schedules`、`review_records` 均为 `sm2_v1`
- [ ] 旧 `sm2_v1` 排期继续按 1/6 天规则推进，不因新配置重排
- [ ] `REVIEW_SCHEDULE_POLICY=sm2_v1` 只影响新建/重置；已有 `retention_v2` 行仍按其行版本运行
- [ ] 非 SM-2 行存在时迁移 downgrade 拒绝执行；切回旧版本前完成审计/转换
- [ ] 涉及 v41 downgrade 前已整库备份并归档 `review_schedules.mastered_at IS NOT NULL` 行；确认孤儿排期掌握事件时间戳随列删除不可恢复，且再次 upgrade 只从仍存在的 `wrong_questions.mastered_at` 回填
- [ ] 隔离 PostgreSQL 上 `upgrade → downgrade v39 → upgrade` 保留真实分段键，`review_session_occurrences_v40_backup` 在降级期间留存、升级后清理；`pg_dump`/`pg_restore` 到全新隔离库可还原且时长/题数不变
- [ ] CI/Deploy 真实运行 PostgreSQL 15 复习并发与迁移用例；`REVIEW_TEST_REQUIRE_POSTGRES=1` 下缺 `REVIEW_TEST_POSTGRES_URL` 必须显式失败而不是静默跳过
- [ ] Deploy 复习收集守卫按实际 import/动态引用（而非文件名）扫描 `backend/tests/test_*.py`：真实调用复习调度模块的测试都在 CI/Deploy 分片内且仅出现一次，挂在所属分片并附着 `REVIEW_TEST_POSTGRES_URL`/`REVIEW_TEST_REQUIRE_POSTGRES=1`；仅 `# noqa: F401` 的模型注册导入不纳入

---

## 回归边界

| 场景 | 关注点 |
|------|--------|
| rating=0 合法 | 不抛 ValueError，SM-2 正常计算 |
| rating=5 极限值 | 间隔与 `efactor` 有限增长；`calc_sm2()` 只约束 `efactor >= 1.3` |
| 相同 `request_id` 重放 | 返回原结果，不重复推进 schedule |
| 批内重复 occurrence/request | 首次成功，后续 `REVIEW_BATCH_DUPLICATE`；计数与计时不双计 |
| 并发批次重叠/相同 session | 用户全局锁与规范题目锁顺序；原子 session claim/upsert 不丢时长 |
| 错题批量与 `record_wrong(v2)` 交错 | 先取用户锁、题目锁后重读实体；错题与排期均为最新版本，顺序与幂等正确 |
| 掌握/撤销旧请求与移出交错 | 锁内重读；移出先提交时旧请求 `changed=false` 且无状态/事件/统计写入 |
| 今日取组与旧今日列表在同版本并发 | 锁内单条 `IN` 批量强制重读；已移出/掌握/完成/延期/过期 occurrence 不再下发，其余按原优先级补位，`due`/`completed`/`remaining` 计数正确 |
| 今日完成口径（上海自然日） | 评分只看当日 `last_reviewed_at`，手动掌握只看当日 `mastered_at`；空值/历史时间不计入，两者按题目去重 |
| 孤儿排期掌握 | 排期自身持有 `mastered_at`，无错题行也能掌握并计入今日完成（`changed=true`、重试幂等、撤销回待完成、不伪造错题行）；仅 `is_active=false` 移出行保持 `changed=false` |
| 今日预算与容量耗尽 | 建议扣除今日完成（手动掌握去重）与容量；耗尽显示 0/超额且仍可继续 |
| v40 旧分段 claim 与新计时 | 纯旧/纯新/混合/换键/重试/并发/回滚均按不可变作答归属，不重复计时 |
| 错误结果版本 | 已授权排期用存储版本，无权/无排期用 `unknown` 且不泄露答案 |
| 新 occurrence 再次提交 | 旧 `occurrence_seq` 被拒绝；新任务按更新后的 schedule 参数计算 |
| 错题 → 做对 → 又做错 | SM-2 正确重置，不累加历史计数 |
| 数据库/Redis 故障 | 返回明确的 5xx，不能产生只写部分题目的脏提交 |

---

> 最后更新：2026-12-31

---

## 相关链接

- [[docs/backend/API_SPEC.md|API_SPEC]] — App API 合约
- [[docs/backend/DB_SCHEMA.md|DB_SCHEMA]] — App 数据模型
- [[docs/backend/STORAGE_DESIGN.md|STORAGE_DESIGN]] — 存储设计
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/architecture/REVIEW_SYSTEM_DESIGN.md|REVIEW_SYSTEM_DESIGN]] — 复习系统设计
