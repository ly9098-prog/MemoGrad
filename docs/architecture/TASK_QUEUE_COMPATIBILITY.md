# 任务队列语义与兼容基线

核对日期：2026-10-27。对应重构计划阶段 0/3；覆盖 `DurableTaskQueue`、v2 worker/outbox、Redis 键空间及隔离 worker 入口验证，不代表生产 worker 全部业务流程、生产 Redis 故障恢复或备份演练已完成。

本次更新：完成 2026-12-31 Redis 队列 ACK/重试/恢复与 Outbox 可靠性批量修复（H1/H2/M1/M2/M3/L1-L4）及其复核回归（AI 外调释放行锁、`dead_trimmed` 有界与周期清理、管理端兼容死信重试入口、永久围栏独立指标），并处理复审 N1–N6（worker 围栏指标跨进程桥接、活跃 Outbox 租约保护、无锁诊断读取、`dead_trimmed` 清理边界与 Ruff I001）及 F1/F2（worker 指标持久单调、service/worker 统一注册表、supervisor complete 围栏去重）。脚本数量增至 23，键空间新增 `dead_trimmed`、`completed` 与 `memograd:{env}:queue:{worker,scheduler}:fencing:*`；第 7、8 节的独立 Redis 恢复与真实 `worker_main` 证据继续保留。2027-01-02 补充：legacy v1 supervisor 不再重复累加 service/contract 已计数的围栏与租约指标，scheduler 角色计数纳入独立桥接序列。

## 1. 入口与消费者

| 用例 | 实现入口 | 当前消费者 | 兼容边界 |
| --- | --- | --- | --- |
| v2 任务入队 | `DurableTaskQueue.enqueue_v2` | outbox dispatcher、任务 worker、AI prewarm、Admin/smoke 工具 | 生产/cloud 只接受 v2 key；幂等重复仍返回 accepted=True，队列满返回 accepted=False。 |
| v2 任务认领 | `dequeue_v2` | `task_queue_worker.run_dispatcher_v2`、AI prewarm、smoke test | 先 ready 再 retry；owner token + generation fencing；损坏 payload 按结构化 `corrupt_task_id` 精确隔离后本次返回空，不再从拼接字符串拆 id。 |
| 心跳续租 | `heartbeat_v2` | 任务执行心跳和取消检查 | `1` 成功、`0` owner 不匹配、`-1` generation 已过期；Redis 异常向调用方传播。 |
| 成功完成 | `complete_v2` | worker、AI prewarm | 保持 v2 哈希、移除 processing/retry、保留幂等 guard，写入 fencing tombstone。 |
| 失败重试/死信 | `fail_v2` | worker、AI prewarm | `1` 进入 retry、`2` 直接死信、`0`/`-1` 为 fencing 拒绝；retry ZSET 满或预算耗尽写 `dead_reason`；永久属主失效用 `force_dead` 直达死信，租约丢失仍交给新属主。 |
| 管理取消 | `cancel_v2` | Admin 任务页 | pending→cancelled(1)、processing→cancel_requested(2)、retrying→cancelled(3)、dead→cancelled(4)、终态 no-op(0)。 |
| 过期回收 | `_reclaim_expired_v2`、`run_reaper_loop_v2` | scheduler/HTTP worker 启动 | 只回收 lease 已过期且 heartbeat 缺失的任务；v2 Lua 使用 Redis 时间。 |
| 健康统计 | `queue_length_v2` 等、`get_metrics_v2` | Admin 任务页、readiness、指标采样 | v2 健康方法在 Redis 不可用时抛 `QueueHealthError`，不能伪装为空队列。 |
| 死信/损坏管理 | `list_*_v2`、`retry_from_dead_v2`、`delete_*_v2`、`purge_dead_v2` | Admin 任务页/运维接口 | 保留可见错误摘要、FIFO/LIFO 顺序和受限容量；`dead_trimmed` 同样受 `dead_max` 限制并由 reaper 周期清理；管理重试通过原子 Lua 开启新 retry cycle，并发只有一个成功。 |
| v1 兼容健康/死信 | `queue_length`、`get_metrics`、`oldest_ready_age`、`list_dead`、`purge_dead` | 旧调用/迁移与诊断入口 | v1 深度、指标聚合、就绪年龄与死信投影规则已拆为纯契约；仍保留 v1 吞 Redis 异常、返回 0/本地计数的旧语义，不得与 v2 抛错语义合并。 |
| v1→v2 迁移 | `drain_v1_to_v2`、`drain_all_v1_to_v2`、`delete_v1_keys` | 一次性迁移/运维工具 | v1 仅兼容保留，不被 v2 dispatcher 消费；每个任务由原子 Lua 迁移，校验身份、写 v2 hash/admission guard/ready list 后才移除 v1 位置。v2 满时保留 v1 队头；payload 缺失或身份不符时转为 v2 corrupt 诊断；v2 写入中途失败时回滚本次 partial hash/guard/ready 位置，保留 v1 队头供重试。 |

## 2. Redis 键空间与版本边界

- v1：`taskq:queue:*`、`taskq:processing:*`、`taskq:retry:*`、`taskq:dead:*`、`taskq:corrupt:*`、`taskq:task:*`。
- v2：`taskq:v2:ready:*`、`taskq:v2:processing:*`、`taskq:v2:retry:*`、`taskq:v2:dead:*`、`taskq:v2:dead_trimmed:*`、`taskq:v2:corrupt:*`、`taskq:v2:task:*`、`taskq:v2:completed:*`。
- 共享命名：`taskq:heartbeat:*` / `taskq:v2:heartbeat:*`、`taskq:idempotent:*` / `taskq:v2:idempotent:*`、`taskq:v2:fencing:*`。
- v2 `Task` 保留 `schema_version`、`minimum_worker_version`、`trace_id`、`request_id`、`owner_token`、`generation`。旧 payload 缺版本字段时按 worker 兼容默认值恢复；不支持的 answer projection schema 在入队前拒绝。
- 生产/cloud 画像禁止进程内队列兜底；local_import 只有在 `ALLOW_IN_MEMORY_TASK_QUEUE` 显式开启且 Redis enqueue 返回可降级原因时才可执行本地任务。

## 3. 状态机与异常语义

- enqueue 的幂等 guard 在任务完成后仍保留（8 天），避免短时间重放创建第二条业务任务；重复不会返回新的 task_id 之外的副作用。
- dequeue 认领后若 JSON/payload 身份校验失败，调用 `mark_corrupt_v2`，返回 None，不把损坏任务交给业务 handler。
- 损坏隔离使用 Lua 返回的真实 task_id（含冒号的 id 不再被截断）；永久属主失效（账号禁用/删除、业务属主缺失）与租约丢失严格区分：前者终态死信，后者不得修改新租约。
- 完成除保留 8 天幂等守卫外写入完成回执；对账只在回执或 24h 历史窗口确认后认定合法完成，仅在 task hash 与回执都不存在时清除残留幂等键。
- 死信超容量时溢出 id 写入 `dead_trimmed`，该 ZSet 超过 `dead_max` 时淘汰最旧成员；reaper 每 60 个周期调用 `purge_dead_v2`，清理 hash 已过期（7d）或载荷超期的幽灵条目。retry ZSET 满载直接死信记录 `retry_zset_full`，两者都可从管理端检索并重新入队。
- `dead_trimmed` 的键级 TTL 在每次裁剪时刷新，但成员数始终受 `dead_max` 限制；hash 已过期的幽灵条目由 reaper 每 60 个周期清理，最长约 1 小时可见。
- 管理端列表/详情把 `dead_trimmed` 映射为 `queue_location="dead"` 并附带 `trimmed=true`，复用现有前端死信重试按钮和 `system:write` 权限入口；hash 已过期的裁剪条目重试返回 404。重试成功后只对齐 pending/failed 或已过期租约的 `task_outbox` 行，活跃租约不会被覆盖，由 dispatcher 的 `mark_published` 或后续 reconcile 最终收敛为 `published`。
- 永久属主失效以 `dead_reason=permanent_fencing_rejected` 进入死信并单独累计 `permanent_fencing_rejected` 指标；解封账号不会自动重投，需要人工在 Admin 任务页或 `POST /api/admin/v1/tasks/{task_id}/retry` 重试。
- 独立 worker 进程的 `task_queue_worker.queue_metrics` 复用 `task_queue_service.queue_metrics`，complete/fail/heartbeat 围栏、`reaper_reclaimed`、`dead_purge_count` 等统一落入同一注册表；reaper 通过 `memograd:{env}:queue:worker:fencing:*` 以无 TTL 的 `INCRBY` + `PERSIST` 增量桥接全部 10 个 worker 队列计数器，`/health/metrics` 输出 `task_queue_worker_*`。零增量发布也会清理旧版本 7 天 TTL，避免长空闲后的首个事件计数回退；键丢失后由原子 `INCRBY` 重建并表现为 Prometheus 重置。`task_queue_*` 与 `task_queue_worker_*` 是本地进程与独立 worker 的不同序列，不合并相加；supervisor 不再对 service 已计数的 complete/fail 围栏或 `lease_renewal_failure` 重复累加。独立 scheduler 与 HTTP scheduler 角色的 outbox dispatcher 计数通过 `memograd:{env}:queue:scheduler:fencing:*` 同样桥接，`/health/metrics` 输出 `task_queue_scheduler_*`；worker 与 scheduler 使用不同键，HTTP 进程只读聚合键，`PROCESS_ROLE=all` 单进程三序列重叠属本地调试表现。
- reconciler 的 published 游标是进程级内存状态，重启回 0、多实例各自独立；只影响轮转均匀性，不影响正确性，leased 始终优先占半批。
- worker 版本不兼容属于不可重试的业务拒绝，应进入死信/人工处理，而不是无限重试。
- `TaskQueueUnavailableError` 只在 v2 dequeue/complete/fail 的 Redis 连接、超时或响应协议错误时抛出；调用方据此暂停/降级，不能用空任务代替。
- v1 health 方法为了兼容旧调用会吞 Redis 异常并返回 0/本地计数；v2 health 方法必须抛错。不能把两套错误语义合并。
- v1 `oldest_ready_age` 的历史口径保留：无任务/无 payload 或 `created_at=0` 返回 0；有效未来时间可返回负年龄；损坏 JSON、非数值时间戳等 payload 错误由外层异常兜底归零。v2 口径独立：无效载荷/时间归零，未来时间钳制为 0。
- v1 死信列表保留有效 JSON 原对象、缺失 hash 标记 `hash_expired`、损坏 JSON 标记 `corrupt_payload`；purge 对缺失/损坏 payload 只移除列表不删 hash，对过期有效 payload 同时删除列表与 hash，边界时间为严格大于且不删除。
- v1/v2 指标聚合均复制进程内计数器并按传入类型累加 `ready/processing/retry/dead`，不修改原计数器字典；v1 与 v2 的 Redis 错误边界仍由各自长度方法持有。
- reaper 只能回收“lease 过期且 heartbeat 不存在”的任务；仍有心跳的 processing 任务不得被回收。
- 管理重试死信任务必须重置 retry budget/error，但保留 generation/fencing 事实；普通 `retry_from_dead_v2` 与 LREM 删除是不同操作。

## 4. Lua 脚本缓存

- 23 个 Lua 源文本分别由 `task_queue_lua_v1.py`、`task_queue_lua_v1_recovery.py`、`task_queue_lua_v1_to_v2.py`、`task_queue_lua_v2_claim.py`、`task_queue_lua_v2_transitions.py` 独占；2026-12-31 新增 `_LUA_CLEAR_STALE_IDEMPOTENCY_V2` 与 `_LUA_RETRY_DEAD_V2`，并同步 claim/retry-claim/reaper/complete/fail-retry/fail-dead/cancel/retry-dead 的 KEYS/ARGV 注释。
- `task_queue_script_bindings.py` 只保存 `(实例属性, Lua 源)` 的唯一有序清单；`DurableTaskQueue` 按该顺序调用 `SCRIPT LOAD`，缓存 SHA，并在 `NOSCRIPT` 后清空全部绑定再重载。
- 脚本顺序、SHA、KEYS/ARGV 参数和键命名是线协议，不能因重构改变。脚本内容哈希由架构门禁固定。
- 服务通过共享 Redis connection pool 执行脚本，单连接客户端用于阻塞 dequeue；连接返回/关闭分别属于调用点，不得用一个全局连接替代两种用途。

## 5. 可执行基线

- `backend/tests/architecture/test_task_queue_protocol_boundaries.py`：23 个脚本哈希、脚本数据模块预算、绑定顺序与源文本、服务尺寸下限。
- `backend/tests/core/test_task_queue_script_bindings.py`：加载顺序、重复加载幂等、NOSCRIPT 全量重载。
- `backend/tests/core/test_task_queue_v1_to_v2_migration.py`：使用 fakeredis + Lua 执行原子迁移成功、v2 满保留 v1、缺失/错配 payload 转 corrupt、已有 v2 guard 去重及半写 v2 hash 冲突保护。
- `backend/tests/core/test_queue_metrics.py`、`test_runtime_metrics_contract.py`：Task 基础字段、指标采样和队列端口契约。
- `backend/tests/test_services/test_queue_reliability_regressions.py`、`test_outbox_reliability_regressions.py`、`test_error_diagnosis_ai_idempotency.py`：损坏隔离、永久围栏、容量故障分类、reaper 周期、对账公平与任务状态区分、管理重投租约保护、诊断单飞与计费幂等。
- `backend/tests/integration/test_queue_redis_recovery.py`、`test_runtime_reliability.py`：自有 Redis AOF/SIGKILL/容量故障/裁剪与并发重投、worker 指标真实 TTL 清理/长空闲首事件/连续活跃/到期并发重建与独立 worker 进程桥接、自有 PostgreSQL 行锁/单飞/Outbox 活跃租约验证。
- `backend/tests/integration/test_queue_hardening.py`、`test_queue_fencing.py`、`test_queue_integration.py`：需要 `--run-integration` 和真实临时 Redis。2026-10-24 本机 `redis-server 7.2.5`（127.0.0.1:6380，DB1，无持久化）重放结果：hardening 23 passed、fencing 26 passed、integration 20 passed。
- 2026-10-26 在新建 Unix socket 的独立 Redis 7.2.5 实例、DB1、关闭持久化的环境重放上述 69 项：首轮 68 通过、1 项因测试仍从旧 service 导入私有版本常量失败；只将该测试改为引用实际所有者 `task_queue_contract`，生产代码未改。重跑 69 passed、0 skipped，包含真实 Lua、owner/generation fencing、重试/死信、取消、过期租约回收和迁移；不包含 Redis 进程中断恢复或完整跨进程 worker。测试仅操作新实例的合成数据，完成后停止该实例并保留日志。

## 拆分内容索引（2026-11-08）

原 §6 起的编号批记（重构批次登记）已迁至 [[docs/architecture/TASK_QUEUE_HISTORY.md|TASK_QUEUE_HISTORY]]，编号沿用；新批记继续登记在该历史文件，本文件只维护稳定契约。

| 原章节 | 内容 | 现位置 |
|--------|------|--------|
| §6 | 已知风险与后续（原编号沿用） |
| §7 | 自有 Redis 进程崩溃与恢复（原编号沿用） |
| §8 | 真实 worker 进程与学习投影（原编号沿用） |
| §9 | v2 心跳执行与客户端释放（原编号沿用） |
| §10 | v2 管理转换与过期回收的客户端释放（原编号沿用） |
| §11 | v2 worker 分发、fencing 生命周期与工作副本清理（原编号沿用） |
| §12 | v2 已领取任务的启动、监督与资源释放（原编号沿用） |
| §13 | legacy v1 任务分派处理器拆分（原编号沿用） |
| §14 | legacy v1 worker 循环监督拆分（原编号沿用） |
| §15 | v2 dispatcher 循环与 Redis 退避拆分（原编号沿用） |
| §16 | v2 心跳租约窗口拆分（原编号沿用） |
| §17 | task queue service 入口拆分（v1/v2 enqueue、claim、heartbeat、complete、fail、dead retry）（原编号沿用） |
| §18 | worker 入队回落、优雅停机与 v2 complete 转换拆分（原编号沿用） |

---

## 相关链接

- [[docs/architecture/SYSTEM_ARCHITECTURE.md|SYSTEM_ARCHITECTURE]] — 系统架构
- [[docs/architecture/PRODUCTION_ARCH.md|PRODUCTION_ARCH]] — 生产架构
- [[docs/architecture/API_ROUTER_STRUCTURE.md|API_ROUTER_STRUCTURE]] — 路由结构
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/architecture/TASK_QUEUE_HISTORY.md|TASK_QUEUE_HISTORY]] — 编号批记历史（§6 起）
