# 复习间隔策略迁移与回退

> 适用于 `v39_review_interval_policy`、`v40_review_session_occurrences`、`v41_review_schedule_mastered_at` 与 `REVIEW_SCHEDULE_POLICY`。生产执行仍须按发布/维护流程单独授权、备份和验收；本文不构成生产变更授权。

## 1. 变更内容

- `review_schedules.algorithm_version VARCHAR(32) NOT NULL DEFAULT 'sm2_v1'`
- `review_records.algorithm_version VARCHAR(32) NOT NULL DEFAULT 'sm2_v1'`
- `review_session_occurrences(review_record_id PK, user_id, session_request_id)`（`v40_review_session_occurrences`），每个 `ReviewRecord` 只归属一次计时，索引 `(user_id, session_request_id)` 用于幂等查询；外键删除级联。
- `v40` 升级为每个存量 `ReviewRecord` 回填一条哨兵 claim（`session_request_id='__legacy_pre_v40__'`），使迁移前的旧重放永不重新计费，同时不影响同一旧分段键下新 occurrence 的正常计时；回填不修改 `review_sessions` 存量时长行。
- `review_schedules.mastered_at`（`v41_review_schedule_mastered_at`）：掌握事件时间戳由排期自身持有，今日完成统计只认该列落在上海当日的值。升级时仅从仍存在的 `wrong_questions.mastered_at` 回填历史已掌握行，孤儿排期保持 `NULL`（即历史状态，不会被虚增为今日完成）。因此没有错题行的孤儿排期也能被掌握并计入今日完成，不需要伪造错题行。该列在 `v41` downgrade 时随列删除并丢失，备份与影响见 4.1。
- 升级完成时存量行自动标记为 `sm2_v1`，不重排 `next_review_at`、`interval`、`repetitions` 或 `mastered`。
- 新建/重置错题排期读取 `REVIEW_SCHEDULE_POLICY`，默认 `retention_v2`；存量排期永远按各自 `algorithm_version` 执行。

## 2. 升级步骤（隔离环境先演练）

1. 备份数据库并确认可恢复；记录当前 Alembic revision。
2. 确认 `alembic heads` 唯一为 `v41_review_schedule_mastered_at`。
3. 执行升级后抽查：

```sql
SELECT algorithm_version, COUNT(*)
FROM review_schedules
GROUP BY algorithm_version;

SELECT algorithm_version, COUNT(*)
FROM review_records
GROUP BY algorithm_version;
```

4. 验证旧排期 API：`GET /api/v1/review/today` 仍返回旧记录、原到期日和原 `sm2_v1` 阶段；提交一条旧排期 `grade-batch` 时应继续按 `calc_sm2` 推进。
5. 验证新排期：新建错题后 `review_schedules.algorithm_version='retention_v2'`，首次到期为下一个上海自然日，`review_stage` 从 `early_1_day` 开始。
6. 验证概览/批次/提交/结果链路与 Web `/mistakes/review`、小程序 `review-today` 一致。

### 2.1 本地 SQLite 启动修复与迁移注意

- 本地/测试 SQLite 启动时，`app/core/database.py` 会将历史 `BIGINT PRIMARY KEY` 表按 ORM 的 `Integer` 变体重建为可自增主键；该修复仅作用于非生产环境的 SQLite，不改变 PostgreSQL。
- 修复改为“临时表 + 替换”，避免先 `ALTER TABLE question_versions RENAME TO question_versions__old_pk` 导致 SQLite 改写所有引用表外键（曾使版本重绑定 `review_schedules.question_version_id` 时触发 `FOREIGN KEY constraint failed`）。若旧库仍残留 `question_versions__old_pk` 与外键引用，启动会先按原定义重建依赖表并把外键重绑回 `question_versions`，再校验并清理备份。
- 备份清理在同一个 `BEGIN IMMEDIATE` 事务内完成：先校验目标/备份列与行数据多重集、主键/唯一/检查/外键约束、依赖外键和 schema 引用，再把备份索引/触发器迁到目标表（唯一索引冲突会回滚，保留备份）；全部通过后删除 `__old_pk` 并执行 `integrity_check` 与 `foreign_key_check`。因此修复中途失败或重复启动均保持数据/备份可恢复，已修复但曾遗留备份的旧实例也会被安全清理。

## 3. 兼容矩阵

| 场景 | 行为 |
|---|---|
| 存量 `sm2_v1` 排期 | 继续 1/6 天早期间隔、EF 下限 1.3；不重排 |
| 新建/重置排期 | 读取 `REVIEW_SCHEDULE_POLICY`，默认 `retention_v2` |
| 旧 `review_records` | 默认 `sm2_v1`，历史评分和间隔快照不变 |
| 旧客户端 replay | 按 `(user_id, request_id)` 原样重放；不断言新字段 |
| 旧 `/practice/batch-submit` | 不记录复习；普通练习与错题重练语义不变 |
| `occurrence_seq` 过期 | 单条 `refresh_required=true`，使用所属 schedule 的存储 `algorithm_version`，不重复消费、不覆盖其他条目 |
| batch 内重复 occurrence/request_id | 首次处理，后续返回 `REVIEW_BATCH_DUPLICATE`；`correct_count`/`wrong_count` 和计时只计成功条目 |
| 并发批次相同 session_id | 逐 occurrence 唯一 claim + 原子 upsert，不丢新题时长；评分与时长同事务提交 |
| 迁移前已有 session 重放 | `v40` 为每条存量 `ReviewRecord` 回填哨兵 claim；旧记录重放不双计时，即使同一分段键已写入新 claim 或换键重放 |
| 旧分段键下的新 occurrence | 按新 `ReviewRecord` 正常 claim 并与旧 `ReviewSession` 行合并计时（旧 1 题 60 秒 + 混合新 1 题 60 秒 = 2 题 120 秒，重试不增） |
| 无权/无 schedule 错误 | `algorithm_version="unknown"`、`correct_answer=""`、`analysis=null`，不泄露记录 |

## 4. 回退演练

1. 先切回 `REVIEW_SCHEDULE_POLICY=sm2_v1`，只停止新任务进入 `retention_v2`；已有 `retention_v2` 行仍按行版本执行。
2. 审计非 SM-2 行：

```sql
SELECT COUNT(*) FROM review_schedules WHERE algorithm_version <> 'sm2_v1';
SELECT COUNT(*) FROM review_records WHERE algorithm_version <> 'sm2_v1';
```

3. 若需执行数据库 downgrade，必须先完成 4.1 要求的经校验完整数据库备份与 `review_schedules.mastered_at IS NOT NULL` 掌握事件归档，以及已批准的数据转换/归档；未完成前不要运行任何 downgrade 命令。当前 head 是 `v41_review_schedule_mastered_at`，因此 `alembic downgrade v39_review_interval_policy` 会先执行 v41 downgrade 直接删除 `mastered_at`（不可逆），再执行 v40 downgrade 删除计时归属表后停在 v39。该命令不会执行 v39 downgrade，因而不会触发 `v39_review_interval_policy.downgrade()` 的非 SM-2 行保护；该保护只在继续降到 v39 之前（例如目标 `v38_notification_channels`）才会抛出 `RuntimeError` 并拒绝删除 `algorithm_version` 列。存在非 SM-2 行时须先按批准流程转换/归档，不要绕过保护。
4. `v40` downgrade 会先幂等复制所有 claim 到无外键的 `review_session_occurrences_v40_backup`，再删除活动表。随后 upgrade 把仍存在的 `ReviewRecord` claim（含真实 session 分段键）还原并删除备份表，再仅为无 claim 的记录填入 legacy 哨兵。因此降级重试不会覆盖已有真实归属；降级期间已清理的 ReviewRecord 会在升级时跳过，新记录则按旧策略补哨兵。`drop_index` 与 `create_index` 均先检查存在性，手工删过索引的库在降级/升级时都不会以 `UndefinedObject` 中断。
5. 只在隔离 PostgreSQL 演练前后快照数值与归属：

```sql
SELECT COUNT(*) AS claims,
       COUNT(DISTINCT review_record_id) AS records,
       COUNT(*) FILTER (WHERE session_request_id <> '__legacy_pre_v40__') AS real_segments
FROM review_session_occurrences;

SELECT COUNT(*) AS backup_claims,
       COUNT(DISTINCT review_record_id) AS backup_records
FROM review_session_occurrences_v40_backup;
```

   downgrade 后第二条查询应等于 downgrade 前的 claim 数；upgrade 后第一条的 `claims`/`records` 应恢复，`real_segments` 不减少；成功 upgrade 后备份表应不存在。将上述快照与 `ReviewSession` 的题数/时长总和一并比较，确认迁移不改既有时长。
6. 隔离库的物理备份恢复演练使用 PostgreSQL custom dump，并恢复到另一个空的隔离库；不要把测试结果当生产恢复授权：

```bash
export REVIEW_BACKUP="$(mktemp /tmp/review-v40-XXXXXX.dump)"
pg_dump --format=custom --no-owner --file "$REVIEW_BACKUP" --dbname "$REVIEW_MIGRATION_DATABASE"
pg_restore --list "$REVIEW_BACKUP" >/dev/null
createdb "$REVIEW_RECOVERY_DATABASE"
pg_restore --no-owner --dbname "$REVIEW_RECOVERY_DATABASE" "$REVIEW_BACKUP"
```

   两个环境变量必须指向非生产的迁移演练库与全新恢复库。恢复后分别比较两库的 `review_records`、`review_sessions` 与（若处于 v40）claim/backup 行数；保持原演练库不变，确认成功后才可清理这两个临时库与 dump。
7. downgrade/upgrade 与物理恢复都只在隔离库演练；生产回退优先使用经校验的完整备份恢复或向前兼容。禁止在部署目标上运行此测试套件；生产恢复、迁移或配置变更仍须另行授权。

### 4.1 v41 降级会删除排期掌握事件时间戳

- `v41_review_schedule_mastered_at.downgrade()` 直接删除 `review_schedules.mastered_at`，不把该列写回其他表。所有排期的掌握事件时间戳都随列删除；降级后旧版代码只读 `wrong_questions.mastered_at`，孤儿排期的掌握事件不再计入今日完成。
- `wrong_questions.mastered_at` 只在仍有错题行时可能冗余保存同一事件：`set_mastered_state` 在真实掌握转移且错题行时间戳为空时写入，`_sync_wrong_question_from_schedule` 也会在错题行时间戳为空时镜像排期值。它不是可靠副本：孤儿排期（错题行已删除或从未创建）没有对应行，历史行或未经错题同步的路径可能为 `NULL`，且 `v41` downgrade 不会改写 `wrong_questions`。因此恢复不能依赖 `WrongQuestion` 的冗余保存。
- 孤儿排期的 `review_schedules.mastered_at` 是该掌握事件时间戳的唯一存储，降级删除后不可恢复；再次 upgrade 时回填只读取仍存在的 `wrong_questions.mastered_at`，孤儿行保持 `NULL`，该掌握事件在恢复后的统计中不再可见。
- 保留/备份要求：执行包含 v41 降级的 downgrade 前，必须先完成经校验的完整数据库备份（优先整库物理备份），并额外导出非空的掌握事件归档，至少保留到确认不再 upgrade 或完成人工恢复之后：

```sql
SELECT id, user_id, question_id, mastered, mastered_at, occurrence_seq
FROM review_schedules
WHERE mastered_at IS NOT NULL;
```

  归档应包含用户、题目与时间戳，便于重新 upgrade 后核对或按批准流程恢复时间戳；直接修改生产数据仍须单独授权。仅在确认可放弃孤儿排期掌握事件，或已保留上述备份与归档时，才可执行 v41 downgrade；生产回退优先使用经校验的完整备份恢复。

## 5. 观测与告警建议

- 每日观察 `review_schedules` 中两类策略行数、今日到期数、软预算溢出数、逾期数。
- `ReviewRecord` 按 `algorithm_version`、`rating`、`interval_after` 聚合；`ReviewSession` 只看学习时长，不用于推断记忆率。
- 出现连续失败集中时保留错误记录和 `WrongQuestion.review_count`，用于识别复发；不要把 `mastery_percent` 当记忆概率。

## 6. 回退边界

- 本文迁移不改变 `WrongQuestion` 的既有字段和错题本权限。
- 不批量重排全库；如业务决定整体切换，必须另写数据审计、分批转换和回退方案并单独授权。
- 本文不构成生产变更授权；2027-01-01 已按单独授权完成一次生产迁移，执行记录见第 7 节。

## 7. 生产执行记录（2027-01-01）

- **授权与窗口**：owner 在 Deploy `53015628874` 因 schema 预检失败后明确授权“授权迁移并发布”。2027-01-01T01:15:40Z–01:16:24Z 在维护窗口执行，停机约 44 秒；维护脚本以 transient systemd 单元 `memograd-schema-migration-20270101` 运行并持有 `release.lock`。
- **停写备份**：`sealed-20270101T011545Z-elwFYf`（数据库）与 `sealed-host-20270101T011558Z-e7bjisir`（主机快照）均为 `COMPLETE`，manifest SHA-256 核对通过。
- **迁移过程**：`alembic upgrade head` 输出 `v38_notification_channels → v39_review_interval_policy → v40_review_session_occurrences → v41_review_schedule_mastered_at`，耗时 7 秒；随后应用 `v5.6.6` 候选 Deployment（revision `f2029feca`），恢复入口与定时器。
- **数据核对**：`review_schedules` 552 条全为 `sm2_v1`；`review_records` 1349 条全为 `sm2_v1`；`review_session_occurrences` 1349 条；`review_schedules.mastered_at` 非空 418 条、`mastered=true` 426 条（8 条孤儿排期按迁移设计保持 `NULL`）。
- **验收与后续**：迁移后 8 个 Deployment 均 1/1，内部 `/health/ready` 返回 200 且 `degraded=false`，公网健康检查 200，定时器恢复 active；随后 Deploy `53075717209` 完成正式发布记录，生产 `alembic_version=v41_review_schedule_mastered_at`。证据保留在 `.generated/schema-migration-20270101T0115Z/`；未做逐功能生产验收、小程序真机验收或恢复演练，offsite 备份仍按配置 inactive；已完成的 schema-migration Job 于 2027-01-01T03:02:20Z 在归档日志（`migration-job.log`、`job-cleanup.txt`）后从 `memograd` namespace 删除，删除后 `k3s kubectl -n memograd get jobs` 显示 `No resources found`，当前无残留 Job；8 个应用 Deployment 仍均 1/1，`ops.sh health https://api.xzshub.top` 通过（8 个 Deployment Available，HTTPS `/health/live` 200）。详见 [DEPLOY_CHANGELOG](../project/DEPLOY_CHANGELOG.md)。
