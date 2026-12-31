# Review Algorithm (Versioned)

> 2026-12-31 起按 `ReviewSchedule.algorithm_version` 逐条选择算法；存量排期保持 SM-2。

## 实现入口

SM-2 唯一实现：`backend/app/services/sm2_service.py` 的 `calc_sm2()`。新排期默认策略为 `backend/app/services/review_interval_policy.py` 的 `retention_v2`；`REVIEW_SCHEDULE_POLICY` 只影响新建或重置的错题排期，不重写存量计划。

```text
输入：quality (0-5), ease_factor, interval, repetitions, review_date
输出：ease_factor, interval, repetitions, next_review_at
```

核心规则：

- `quality < 3`：连续正确次数归零，间隔重置为 1 天。
- `quality >= 3`：第 1 次间隔 1 天，第 2 次间隔 6 天，之后按 `interval × ease_factor` 计算并稳定四舍五入。
- ease factor 下限为 1.3，评分 0 是合法值。
- 复习日期按 Asia/Shanghai 日历日计算（`shanghai_today()`）；`next_review_at` 存储为该上海日历日起点的 naive UTC 瞬时（`shanghai_date_utc_range()`）。

## retention_v2（新建错题排期默认）

- 早期连续正确依次安排 1、2、4 天；任意错误将连续正确阶段归零并安排次日重试。
- 第 4 次及以后的正确作答进入维护阶段：以 `max(4, 上次间隔, 实际上海日历间隔)` 为基线乘 2.3 向上取整，最长 90 天。迟答会延长下一次间隔；错答回到 1 天。
- 此策略不根据规则分推断记忆概率，不会因连续正确自动永久退出。只有显式手动掌握才停止维护。
- 同一排期在同一上海自然日只推进一次；相同 `request_id` 的原样重放返回已保存结果，不重复推进或双计时；同日伪造新 `occurrence_seq` 会被拒绝。
- `grade-batch` 在接入层拒绝批内重复的 `(schedule_id, occurrence_seq)` 或 `request_id`：先出现者按原规则处理，后续重复项返回稳定 `REVIEW_BATCH_DUPLICATE`，不进入 `correct_count` / `wrong_count`，外部完整重放原请求保持幂等。
- 复习写路径先取得每用户的事务级互斥锁，再按 `question_id` 规范升序取得本批全部题目锁并重绑版本；SQLite 使用会话内存锁，PostgreSQL 使用 transaction-scoped advisory lock，因此重叠批次的轮转顺序或版本重绑不会形成反向等待死锁。展示顺序仍保留队列优先级。错题批量操作在读取任何 `WrongQuestion` 前先取每用户锁，取得题目锁后用 `with_for_update` + `populate_existing` 重读行，避免把锁前加载的旧版本实体写回排期；手动掌握/撤销同样在锁内重读并检查 `is_active`，已移出任务上的旧请求返回 `changed=false` 且不写状态、事件或统计，`add_to_review` 仍是唯一合法重新加入入口。
- `review_session_occurrences` 为每个不可变 `ReviewRecord` 记录首次计时归属，与 `ReviewSession` 及评分在**同一事务**提交；重复 request 或旧 version 重放不增加计时，同一 session_id 下并发的新 occurrence 通过原子 upsert 累加题数与时长，不再吞掉提交错误。`v40_review_session_occurrences` 升级时为每个存量 `ReviewRecord` 回填一条哨兵 claim，故旧记录重放（即使该分段键之后写入了新 claim 或被换键重放）永不再次计费；同一旧分段键下的新 occurrence 正常按不可变记录 claim 并累加计时（旧 1 题 60 秒 + 混合新 1 题 60 秒 = 2 题 120 秒，重试不增）。
- `grade-batch` 成功结果返回作答后的 `review_stage`、`algorithm_version`、`interval_after` 和 `mastery_percent`；缺失/错误条目使用该请求所属 schedule 的存储 `algorithm_version`，无归属或无权访问的条目返回安全默认 `unknown` 且不泄露题目答案/解析；客户端用阶段说明当前策略，不把 `mastery_percent` 宣称为记忆概率。
- `algorithm_version` 与复习记录一起保存。迁移将存量统一标记为 `sm2_v1`，旧排期和历史记录保持原值。将配置切回 `sm2_v1` 只影响之后新建/重置的排期，不迁移已有 `retention_v2` 行。
- 接口 `review_stage` 是策略阶段标签，不是记忆率或掌握概率；旧 `mastery_percent` 按既有兼容映射输出。

## 考前预算与队列选择

- 今日任务集合仍是完整到期集合，按排期次序分批，不按推荐预算截断或删除积压。`GET /review/today/overview` 返回 `recommended_today_count`、`beyond_recommended_count`、`budget_source`、`days_to_exam`、`exam_phase`、`priority_note`、`plan_target_date` 和 `plan_expired`，客户端必须把“建议先做”和“仍可继续”分开显示。
- 发题路径（`GET /review/today` 与 `POST /review/today/next-batch`）在取得每用户锁后对候选窗口做一次批量锁定重读，同一批不逐题查询；等待期间被并发移出、手动掌握、评分完成或延期到今日之后的排期不再下发。其中今日已评分或今日已掌握的行计入完成侧，其余移出只减少分母；仍按原优先级顺序补位，`total_today` 与计数随实际窗口调整。
- 预算优先读取用户当前 `StudyPlan.daily_minutes`，按约每 2 分钟 1 道折算，限制在 10–60 道；没有计划或计划无效时回退每日 40 道。距目标考期 14 天内预算降为原值的 75%，但积压题仍可继续领取；考期已过回退默认预算并提示更新计划，不静默沿用旧考期。今日已复习与今日手动掌握按题目去重后先扣减容量：`recommended_today_count = min(today_remaining_count, max(0, capacity - today_completed_count))`；容量刚好用完或超额时建议为 0，超额/剩余题数仍体现在 `beyond_recommended_count` 且可继续领取，概览与 `next-batch` 使用同一完成数口径。
- 今日完成口径统一按 Asia/Shanghai 自然日区间：评分只认当日 `last_reviewed_at`，手动掌握只认当日 `review_schedules.mastered_at`；`mastered_at` 为空或落在历史区间的旧行不计入今日完成，两者按题目去重后合并。掌握事件由排期自身持有（`v41_review_schedule_mastered_at`），没有对应错题行的孤儿排期也能掌握并计入今日完成，重试幂等、撤销回到待完成且不伪造错题行；只有真正移出（`is_active=false`）的排期保持 `changed=false` 无写入，合法恢复的错题与评分来源不受影响。
- 队列排序：剩余题不超过今日软预算时，严格按“逾期 → 薄弱知识点 → 普通到期”排序（同桶按到期时间与排期 ID）；当积压超过软预算时，改用逾期 3 道、薄弱 2 道、普通到期 1 道的 6 槽周期交错，并以本日已完成题数轮转起点，避免积压长期压住薄弱或普通到期题而饥饿。所有到期题都保留且只出现一次。薄弱判断只复用既有 `UserKnowledgeState`（`weakness_level=weak`，或置信度足够且掌握分低于 60），不另造隐藏的“记忆概率”。
- 距考期 3–60 天时，若新计算间隔超过 `days_to_exam - 1`，按 `spread_key` 稳定分散到考前最多 7 天的窗口（`[days_to_exam - window, days_to_exam - 1]`），避免大量维护题扎堆考前一天；距考期 ≤2 天或超过 60 天不做额外挪动。考期缺失或已过不做封顶。

## 负载与回退

- 当前时间估算仍为兼容的粗略值，未校准为个人耗时预测。既有 ReviewSession 保存分组耗时，但不能推断单题耗时或长期保持效果。
- 新增列默认 `sm2_v1`、计时归属表由 `v40_review_session_occurrences` 创建，掌握事件时间戳由 `v41_review_schedule_mastered_at` 写入 `review_schedules.mastered_at`。新策略写入需先升级到 `v40_review_session_occurrences`。回滚前必须处理完所有非 SM-2 排期/历史记录；`v39` downgrade 会拒绝静默丢失策略版本；`v41` downgrade 直接删除 `review_schedules.mastered_at`，孤儿排期的掌握事件时间戳不可恢复（`wrong_questions.mastered_at` 仅在有错题行时可能冗余保存，不能依赖），降级前须整库备份并归档非空掌握事件。升级/回退步骤见[复习间隔策略迁移与回退](../backend/REVIEW_INTERVAL_POLICY_MIGRATION.md)。
- 以 `REVIEW_SCHEDULE_POLICY=sm2_v1` 回退新任务创建策略。现有 `retention_v2` 排期仍按其行版本执行；完全停用需先审计逐条转换方案。
- 30 天全对、反复错和漏学模拟用于检查默认队列负担；模拟只验证调度与预算逻辑，不替代真实学习效果或长期保持效果。

## 数据职责

`review_schedules` 是唯一的当前调度状态：

```text
review_schedules
├── user_id / question_id
├── interval
├── ease_factor
├── repetitions
├── algorithm_version
├── next_review_at
├── last_reviewed_at
└── mastered
```

`wrong_questions` 只保存错题答案、错误类型、AI 分析、复习次数和状态，不保存 SM-2 参数。`review_records` 保存每次提交的 rating、算法前后快照与 `algorithm_version`，是追加型历史表；实际作答间隔可由相邻 `reviewed_at`、`interval_before` 和 `last_reviewed_at` 复核，复发由错误记录与阶段重置识别。

## 复习流程

```text
做错题
  → review_scheduler.auto_schedule_wrong_question()
  → 创建或更新 ReviewSchedule

提交复习评分
  → review_scheduler.submit_review()
  → calc_sm2()
  → 更新 ReviewSchedule
  → 写入 ReviewRecord
```

自动批改未提供 rating 时使用：正确题 `4`，错误题 `1`。

## 当前 API

| 接口 | 用途 |
|---|---|
| `GET /api/v1/review/today` | 今日待复习列表 |
| `GET /api/v1/review/today/overview` | 今日复习任务流概览 |
| `POST /api/v1/review/today/next-batch` | 获取下一批待复习 |
| `GET /api/v1/review/today/result` | 今日复习完成结果汇总 |
| `GET /api/v1/review/schedule-stats` | 复习统计 |
| `GET /api/v1/review/history` | 复习历史 |
| `POST /api/v1/review/grade-batch` | 批量自动批改 + 提交（上限 40 条） |
| `GET /api/v1/review/questions/{question_id}/variants` | 同知识点变式候选，只读、无答案 |
| `POST /api/v1/review/{schedule_id}/master` | 标记已掌握 |
| `POST /api/v1/review/{schedule_id}/unmaster` | 取消已掌握 |

变式查询只返回当前 408 范围内、审核通过且启用题目的最新不可变版本；排除原题、去重，无候选时安全返回空。变式必须进入普通练习（`/practice?question_ids=...`），使用普通练习的权限、版本和提交语义，不重复消耗原复习任务，也不把变式答案写回 `ReviewSchedule`。

Web 与小程序共用同一套 `/review/today/*`、`/review/grade-batch` 和 `/review/{id}/master` 契约。Web 错题本的“到期复习”入口必须进入 `/mistakes/review`，不得回退到普通练习或 `/practice/batch-submit`；普通错题重练仍保留原有练习语义。

旧 `/review/due`、`/review/submit`、`/review/stats`、`/review/schedule-submit`、`/review/batch-submit`、`/review/grade-submit` 端点均已移除，不应再接入新客户端；自评 rating 的单条/批量提交入口已不存在，评分提交统一走 `grade-batch`（按作答对错映射 4/1）。

## 设计约束

- 策略选择与计算集中在 `review_interval_policy.py` / `sm2_service.py`：存量 `sm2_v1` 调用 `calc_sm2()`，`retention_v2` 调用 `calc_retention_interval()`；API 与客户端不得复制或自行推断算法。
- 不允许从 `WrongQuestion` 反向推导或覆盖 `ReviewSchedule` 的复习参数。
- `mastered` 是调度状态的一部分；错题再次提交后由调度服务按当前规则更新。
- 任何调度变更都应同步写入 `review_records` 或相应审计/诊断记录，便于追溯。

## 相关测试

- `backend/tests/test_services/test_review_scheduler.py`
- `backend/tests/test_services/test_review_scheduler_service.py`
- `backend/tests/test_services/test_review_scheduler_projection_contract.py`
- `backend/tests/test_services/test_review_exam_planning.py`
- `backend/tests/test_services/test_review_today_budget.py`
- `backend/tests/test_services/test_review_batch_safety.py`
- `backend/tests/test_services/test_review_interval_policy.py`
- `backend/tests/test_services/test_review_interval_policy_migration.py`
- `backend/tests/test_api/test_review_api.py`
- `backend/tests/test_api/test_review_master_api.py`
- `backend/tests/test_services/test_e2e_review_flow.py`
- `docs/backend/REVIEW_SMOKE_CHECKLIST.md`

---

## 相关链接

- [[docs/architecture/SYSTEM_ARCHITECTURE.md|SYSTEM_ARCHITECTURE]] — 系统架构
- [[docs/architecture/PRODUCTION_ARCH.md|PRODUCTION_ARCH]] — 生产架构
- [[docs/architecture/API_ROUTER_STRUCTURE.md|API_ROUTER_STRUCTURE]] — 路由结构
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/architecture/REVIEW_SYSTEM_DESIGN.md|REVIEW_SYSTEM_DESIGN]] — 复习系统设计
