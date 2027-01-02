# Redis 使用情况与稳定性设计

> 状态：2026-12-29 核验当前依赖、键空间与 readiness 边界；2026-09-28/29 的生产实测继续按历史日期理解
> 适用范围：`backend/`、`deploy/` 及生产 K3s 配置
> 事实依据：源码、K3s/旧 Compose 配置、生产只读探测。未执行过写操作/压测的内容会明确标注。
> 2026-12-28 生产范围更新：Redis 仍在单节点 K3s 内运行，机制、键空间和稳定性约束继续适用；当前运行、只读检查与备份命令见 §8，当前运维入口见 [operations/README.md](../operations/README.md)。§2 表中的旧 Compose 服务名与 §9 的 `docker exec`/`deploy.sh` 命令仅用于旧 Compose 回退，不再代表当前生产操作。
> 2026-12-29 发布说明：根 `/health/ready` 的 4 秒总 deadline、3 秒关键依赖检查、Alembic/staging 进程内 TTL 缓存及 250ms staging-space/queue probe 已随 `v5.6.3`（`cce2f3863`）部署生产。
> 2027-01-02 补充：§3.2.1 汇总 2026-12-31 `b2fe6a738` 的队列/Outbox 租约、重试与失败处理状态，并区分已实现、已验证与待确认。

## 1. 结论摘要

Redis 在本项目中不是可选缓存，而是生产环境的核心基础设施，同时承担：

- 持久任务队列（`taskq:v2:*`）与 outbox 投递/对账
- 分布式锁（调度任务、答题投影对账）
- 安全态（用户/Admin JWT 失效与黑名单）
- AI 每用户限流与日/月 Token 预算
- OCR 全局并发控制与资源预留
- 导出/SSE 跨实例 Pub/Sub
- 暂存文件引用计数与生命周期锁
- 通用业务缓存与健康检查

设计已具备 Lua 原子操作、owner fencing、租约心跳、死信队列、outbox 对账与生产 fail-closed 等长期稳定性要素。主要风险集中在运维侧：单实例、持久化/内存策略此前未显式声明、健康检查曾被本地缓存掩盖、OCR 信号量降级语义不一致。

## 2. 接入方式

| 项目 | 现状 |
|------|------|
| 客户端库 | `redis[hiredis]==8.2.0`（`backend/requirements.txt`） |
| 配置项 | 单一 `REDIS_URL`（`backend/app/core/config.py`） |
| 默认（本地） | 空，未配置即禁用 Redis |
| 生产配置 | K3s 通过 Secret 注入带 ACL 的用户连接；旧 Compose 回退自 2027-01-02 起同样 `user default off` + 受限 `app` 用户（`REDIS_PASSWORD` 启动时生成 ACL 文件），`REDIS_URL` 改为必填（`deploy/docker-compose.prod.yml`） |
| 维护账号 | 两套部署都另建全权 `maintenance` 用户：Compose 用 `REDIS_MAINTENANCE_PASSWORD`（必填）写入同一份 `/tmp/users.acl`，并把该口令作为 `REDISCLI_AUTH` + `REDIS_USERNAME=maintenance` 注入 redis 容器；K3s 用 `redis_admin_password`。备份/恢复需要 `CONFIG`/`BGSAVE`，受限 `app` 用户已被剥夺，因此 `deploy/scripts/redis_backup.sh` / `redis_restore.sh` 均以 `maintenance` 身份认证，口令不进命令行 |
| 生产校验 | 受限环境强制 `REDIS_URL` 且 PING 成功（`production_config_validator.py`） |
| 服务镜像 | `redis:7-alpine`（生产实测 7.4.10） |

客户端在多个模块各自懒初始化（`cache.py`、`task_queue_service.py`、`resource_guard.py`、`ai_runtime_guard.py`、`token_budget.py`、`ocr_distributed_concurrency.py`、`staging_storage.py` 同步客户端）。尚未统一到单一封装，属于后续可优化项。

## 3. 键空间与用途

### 3.1 持久任务队列（`taskq:v2:*`）

`backend/app/services/task_queue_service.py`

队列 Lua 脚本文本位于 `task_queue_lua_v1.py`、`task_queue_lua_v1_recovery.py`、
`task_queue_lua_v2_claim.py` 与 `task_queue_lua_v2_transitions.py`；key 构造集中在
`task_queue_keys.py`。`task_queue_service.py` 继续持有运行时连接、脚本缓存和状态迁移编排。

| Key | 类型 | 用途 |
|-----|------|------|
| `taskq:v2:ready:{type}` | List | 待执行队列 |
| `taskq:v2:processing:{type}` | ZSet | 执行中，score=租约到期 |
| `taskq:v2:retry:{type}` | ZSet | 重试，score=重试时间 |
| `taskq:v2:dead:{type}` | List | 死信（LTRIM 最多保留 1000 条） |
| `taskq:v2:dead_trimmed:{type}` | ZSet | 死信容量裁剪出的溢出 id，上限同为 `TASK_QUEUE_DEAD_MAX`，可检索与恢复 |
| `taskq:v2:corrupt:{type}` | ZSet | 损坏任务 |
| `taskq:v2:task:{id}` | Hash | 负载/元数据 |
| `taskq:v2:heartbeat:{id}` | String | owner token，TTL=租约 |
| `taskq:v2:idempotent:{id}` | String | 幂等守卫，TTL=8d |
| `taskq:v2:completed:{id}` | String | 完成回执，TTL=8d；用于区分合法完成与丢任务 |
| `taskq:v2:fencing:{id}` | Hash | 单调代数；任务终态后 TTL=7d，执行中无 TTL |
| `memograd:{env}:queue:worker:fencing:{name}` | String | 独立 worker 队列计数器聚合；无 TTL（持久），Lua `INCRBY` + `PERSIST` |
| `memograd:{env}:queue:scheduler:fencing:{name}` | String | 独立 scheduler（outbox dispatcher）队列计数器聚合；无 TTL（持久），同一 Lua `INCRBY` + `PERSIST` |

- 入队/认领/心跳/完成/重试/死信/回收均通过 Lua 原子执行。
- `owner_token` + generation 拒绝过期 worker 写入。
- 死信超过容量时先把溢出 id 写入 `dead_trimmed` 再裁剪；该 ZSet 超过 `dead_max` 时用 `ZREMRANGEBYRANK` 淘汰最旧成员，避免长期运行时无界增长。reaper 每 60 个周期（默认约 1 小时）调用一次 `purge_dead_v2`，同时清理死信 List 与 `dead_trimmed` 中 task hash 已过期（7d）或载荷超过保留期的幽灵条目。
- `dead_trimmed` 的键级 TTL 在每次裁剪时刷新，但成员数始终受 `dead_max` 限制；hash 已过期的幽灵成员在下一次 reaper purge（默认 60 个周期，约 1 小时）前可能短暂可见，属于可接受的观测窗口。
- retry ZSET 满载直接死信会记录 `dead_reason=retry_zset_full`；死信重投通过 `_LUA_RETRY_DEAD_V2` 原子完成（比对期望 data、仅接受 dead/failed/review_required），同时清理 `dead_trimmed`、processing、retry 与残留 `cancel_requested`，并发重投只有一个成功。
- 管理端列表/详情把 `dead_trimmed` 映射为 `queue_location="dead"` 并附带 `trimmed=true`，沿用现有前端死信重试按钮与 `system:write` 权限入口；hash 已过期的裁剪条目重试返回 404。
- 任务完成除保留幂等守卫外还写完成回执；只有 task hash 与回执都不存在时才清除残留幂等键，避免把已丢任务误判为已发布。
- 独立 worker 进程没有 HTTP 监听；worker 进程内 `task_queue_worker.queue_metrics` 直接复用 `task_queue_service.queue_metrics` 这一统一注册表。reaper 每周期把进程内增量写入 `memograd:{env}:queue:worker:fencing:{name}`（String，**无 TTL**，Lua `INCRBY` + `PERSIST`），覆盖 `owner_fencing_rejected`、`permanent_fencing_rejected`、`lease_renewal_failure`、`duplicate_enqueue_prevented`、`reaper_reclaimed`、`enqueue_rejected`、`dead_purge_count`、`corrupt_cleaned`、`queue_redis_failure`、`hard_deadline_exceeded`；API `/health/metrics` 读取后输出对应的 `task_queue_worker_*`。每个进程只发布自身上次成功发布后的增量，发布失败不推进水位，进程重启后从 0 重新累计到同一聚合键。
- 聚合键不设 TTL，固定低基数（每个环境每个计数器一个键），无需周期清理。每次发布（包括零增量）都执行 `INCRBY` + `PERSIST`：持续活跃时计数不回退，空闲周期也会清除旧版本遗留的 7 天 TTL，保证长时间无事件后的首个新事件仍在上一次总量上单调递增。若键因 Redis 数据清空或人工删除而缺失，Lua `INCRBY` 以原子方式重建，并发 worker 不会丢失增量；同一存活进程在键丢失后只补发未发布增量，Prometheus 会把下降视为一次计数器重置（`rate()`/`increase()` 按重置处理），这是 Redis 数据丢失后的预期语义。
- 独立 scheduler 进程（`python -m app.scheduler_main`）运行 outbox dispatcher，其 `duplicate_enqueue_prevented`、`enqueue_rejected`、`queue_redis_failure`、`hard_deadline_exceeded` 同样只存在于该进程内。scheduler 角色启动时额外注册 `queue-metrics-publisher` 任务，每 60 秒把同一统一注册表的增量写入 `memograd:{env}:queue:scheduler:fencing:{name}`（无 TTL）；HTTP 进程只读该键，不发布。worker 与 scheduler 使用不同命名空间，同一事件不会写入对方序列。独立 scheduler（`python -m app.scheduler_main`）与 HTTP scheduler 角色（本地 `PROCESS_ROLE=scheduler/all`）启动时都会注册 `queue-metrics-publisher`；本地 `PROCESS_ROLE=all` 单进程同时运行 worker 与 scheduler，本地 `task_queue_*`、桥接的 `task_queue_worker_*` 与 `task_queue_scheduler_*` 会反映相同计数，这是既有单进程调试下的双序列表现，生产 web/worker/scheduler 分进程不受影响。
- `/health/metrics` 同时输出 API 进程本地 `task_queue_*`、独立 worker 桥接的 `task_queue_worker_*` 与独立 scheduler 桥接的 `task_queue_scheduler_*`；三者是不同的进程和指标名，不合并、不相加。生产 web、worker 与 scheduler 分进程部署。Redis 不可用时 `task_queue_worker_*`/`task_queue_scheduler_*` 降级为 0，不阻塞对应角色或 scrape。
- 账号封禁/删除或业务属主缺失触发的永久围栏拒绝会以 `dead_reason=permanent_fencing_rejected` 进入死信，计数为独立的 `permanent_fencing_rejected`；普通租约丢失仍只累计 `owner_fencing_rejected` 且不触碰新租约。
- 解封账号不会自动重投已终态化的任务。需要恢复时，在 Admin 任务页或 `POST /api/admin/v1/tasks/{task_id}/retry` 对该死信任务执行重试；`retry_task` 成功后只把 pending/failed 或租约已过期的 `task_outbox` 行对齐为 `published`，活跃租约交由 dispatcher 的 `mark_published` 或后续 reconcile 收敛。
- 租约时间以 Redis 服务器时间为准，避免多机时钟偏差。
- 独立 worker 进程消费：`python -m app.worker_main`；生产为 `worker` 容器。
- Redis 不可用时入队返回 `redis_unavailable`；dispatcher 指数退避，连续失败 10 次后打开熔断并周期探测，恢复后自动重入。

### 3.2 Outbox → Redis

`backend/app/services/outbox_service.py`、`outbox_reconciliation_service.py`、`outbox_runtime.py`

- PostgreSQL Outbox 为权威，Redis 只是投递/执行层。
- dispatcher 用 `FOR UPDATE SKIP LOCKED` 取待发布记录 → `enqueue_v2` → 标记 published。
- Redis 不可用按基础设施暂停处理，不消耗业务重试次数，采用有界指数退避（默认 5s→60s）。
- `OutOfMemoryError`、`ReadOnlyError`、`MISCONF` 与 `QueueHealthError`/`TaskQueueUnavailableError` 同属基础设施故障，入队侧映射为 `redis_unavailable` 暂停退避，不计入 10 次发布预算。
- reconciler 修复 DB/Redis 漂移，并有“仅因 Redis 不可用被错误永久失败”的历史恢复路径。
- reconciler 对 leased 与 published 分别取样（leased 优先 + published id 游标轮转），并用完成回执和 24h 历史窗口区分合法 hash 过期与任务丢失。
- reconciler 的 `_reconcile_published_cursor` 是进程级内存游标：进程重启会从 id 头部重新轮转，多实例各自维护游标，只影响 published 行的轮转均匀性，不影响正确性；leased 始终优先占半批。

### 3.2.1 租约、重试与失败处理的状态

3.1 与 3.2 的行为由 2026-12-31 的合并提交 `b2fe6a738` 引入，已包含在 `v5.6.6` 镜像中。参数默认值、失败路径与验证证据集中记录在[运行稳定性治理](../backend/RUNTIME_RELIABILITY.md#redis-队列与-outbox-的租约重试与失败处理)，本节只给状态摘要，不复制参数表。

- **已实现**（当前 `main` 源码可核对）：worker 租约 600 秒，心跳间隔为租约的 1/3（最少 10 秒）；reaper 每 60 秒回收过期且无心跳的任务，每 60 个周期清理死信幽灵条目；重试默认 3 次上限，10 秒起指数退避（上限 300 秒、20% 抖动）；retry 500 / dead 1000 / corrupt 100 的容量上限；Outbox 租约 120 秒、10 次发布上限、60 秒重试间隔、对账 300 秒一轮。
- **已验证**（2026-12-31 本地隔离环境）：单元与契约回归、私有 Redis 与 PostgreSQL 集成、真实 `worker_main` 进程 SIGKILL/SIGTERM；2027-01-02 复跑 3 个可靠性回归文件 30 项通过。
- **待确认**：生产环境的故障注入与逐项验收（192MB `noeviction` 限额压测、AOF 截断/断电、多实例 scheduler 对账、K3s 真机）；发布只验证了健康检查，不等于队列故障路径已通过生产验收。

### 3.3 分布式锁

| 实现 | 文件 | 语义 |
|------|------|------|
| `DistributedLock` | `backend/app/core/distributed_lock.py` | 严格 fail-closed，Lua acquire/renew/release + owner token |
| `cache.acquire_lock` | `backend/app/core/cache.py` | 宽松，Redis 失败时退化为进程内锁 |
| `cache.acquire_lock_strict` | `backend/app/core/cache.py` | 严格，用于安全路径 |

使用点：`system_task_service.py` 全部调度任务、`practice/projection_reconciliation_service.py`、Admin refresh token 等。

### 3.4 安全态

| 用途 | Key | 失败行为 |
|------|-----|----------|
| 用户 JWT 全局失效 | `user:jwt:nbf:{user_id}` | 503 fail-closed |
| Admin JWT 黑名单 | `admin:jwt:blacklist:{jti}` | 503 fail-closed |
| Admin 用户级失效 | `admin:user:nbf:{user_id}` | 503 fail-closed |
| Admin refresh token 单次消费 | `admin:refresh:used:{jti}` | 503 fail-closed |
| Admin 登录限流与失败监测 | `admin:login:fail:{sha256(ip\|username)}`、`admin:login:account_fail:{hmac(username)}`、`admin:login:alert:{hmac(username)}` | 限流/计数读取失败为 503；告警去重失败只记录警告，不锁号 |

使用 `*_strict` 变体，确保多 web 实例共享且不会因 Redis 故障放宽吊销语义。

Admin 已实现的完整键空间（与代码同步）：

| 用途 | Key | TTL / 语义 | Redis 不可用时 |
|------|-----|------------|----------------|
| JWT 黑名单 | `admin:jwt:blacklist:{jti}` | 剩余 token 有效期 | 503 |
| 用户级 nbf | `admin:user:nbf:{user_id}` | 30d，覆盖式 | 503 |
| Refresh token 单次消费 | `admin:refresh:used:{jti}` | 剩余 refresh 有效期（最长 7d，消费标记不得早于 token 过期），值为 owner token | 503 |
| 登录失败（IP + 用户名哈希） | `admin:login:fail:{sha256(ip\|username)}` | 15min，计数；达到阈值后仅对该 IP + 用户名返回 429 | 503 |
| 账号级失败监测 | `admin:login:account_fail:{hmac(username)}` | 15min，计数；用于跨来源攻击告警，不锁定账号 | 503 |
| 跨来源告警去重 | `admin:login:alert:{hmac(username)}` | 15min 锁；达到阈值后记录一次告警/审计 | 记录警告，不阻止登录流程 |
| 登录限流审计去重 | `admin:login:blocked-audit:{rate_key}` | 15min 锁，避免同一限流键重复写审计 | 记录警告，不阻止 429 响应 |
| Admin readiness 探针 | `admin:health:ping` | 10s，写后读校验 | 返回 `redis=degraded` |
| Dashboard overview | `admin:dashboard:overview:{YYYY-MM-DD}` | 按 Asia/Shanghai 当日分键，300s ± 10% 抖动 | 直接查 DB，不缓存 |
| Dashboard 防穿透锁 | `admin:dashboard:overview:{YYYY-MM-DD}:lock` | 10s，`cache.acquire_lock()` 使用 Redis SET NX；释放为 Lua compare-and-delete | 退化为本地锁/直接查 DB |
| Dashboard 题目分布 | `admin:dashboard:question-stats:v1` | 120s；`refresh=true` 跳过读取并重算 | 读取失败时直接查 DB |
| AI enrich 任务状态 | `admin:ai:task:{task_id}` | 86400s，任务 JSON | 可能读不到；不替代 DB 权威记录 |
| AI enrich 批次最新任务指针 | `admin:ai:batch:{batch_id}:task` | 86400s，task_id | 可能读不到；不替代 DB 权威记录 |
| 调度任务心跳 | `admin:system-task:scheduler-heartbeat` | 75s，Hash；每 20s 更新 | 仅影响调度器状态观测 |
| 调度任务执行 telemetry | `admin:system-task:{task_id}` | 30d，Hash | 仅影响后台任务状态显示 |
| 角色权限版本 | `admin:role:version:{role_id}` | 永久（覆盖式 uuid），角色权限变更时刷新 | 权限缓存停用，退化为每次查 DB |
| 角色权限集缓存 | `admin:perm:role:{role_id}` | 900s ± 10% 抖动，`{version, permissions}` | 每次查 DB（与历史行为一致） |
| 在线状态 | `admin:online:{user_id}` | 300s，每次鉴权请求续期；仅观测用 | 在线快照为空，鉴权不受影响 |
| 接口限流 | `admin:ratelimit:{user_id}:{class}` | 60s 固定窗口；batch=10/min、stats=30/min、默认 60/min，super_admin ×2 | 放行（不限流） |
| 幂等请求 | `admin:idempotency:{user_id}:{key}` | 执行中预约 3600s，完成响应 600s；路径/方法/请求体指纹绑定，同键并发返回 409 | 关键批量写返回 503（fail-closed） |
| 限流豁免 | `admin:bypass:{sha256(token)}` | 30d（可自定义），经 `X-Admin-Bypass-Token` 提交；仅 `/dashboard/overview`、`/dashboard/daily`、`/redis/online` 可豁免限流，不豁免 JWT/RBAC | 视为无豁免（fail-closed）；增删需 system:write + critical 审计 |
| OCR 任务进度快照 | `admin:ocr:task:{task_id}` | 3600s，轮询用 JSON；DB 仍为权威 | 快照读不到，接口回退 DB 记录 |
| Dashboard daily 统计 | `admin:stats:daily:v2:{from}:{to}` | 300s ± 10% 抖动（跨度 ≤31 天或恰为 364 天时缓存） | 直接查 DB |

原规划中 `admin:perm:user:{userId}` 实现为按角色聚合的 `admin:perm:role:{roleId}`（同一角色权限集相同，命中率和失效成本更优；用户到角色的映射本就每次实时读取）。幂等当前仅接入 batch-delete 与 imports 批量 approve/reject；其余批量写端点可按需复用 `require_idempotency` 依赖。

### 3.5 AI 限流与 Token 预算

- `core/ai_runtime_guard.py`：每用户固定窗口限流，受限环境 Redis 不可用即 fail-closed；AI 并发信号量仍为进程内。
- `services/ai_token_budget.py`：普通用户 AI 调用按用户维度原子预留/结算 `memograd:{env}:ai:budget:day:{date}:user:{user_id}`（TTL 3d）与 `...:month:{month}:user:{user_id}`（TTL 40d）；Redis 不可用时返回准入失败而不是静默放行。
- `features/token_budget.py`：独立承载 OCR/导入全局 token 预算，键为 `memograd:{env}:ai:tokens:day:{date}`（TTL 3d）与 `...:month:{month}`（TTL 40d）；受限环境 Redis 不可用时暂停 AI 调用。

### 3.6 OCR 并发与资源预留

- `services/ocr_distributed_concurrency.py`：ZSet 全局槽位，Redis 错误在 cloud_api 直接抛错。
- `core/resource_guard.py`：ZSet + meta 预留活跃 pipeline；受限环境 Redis 不可用则拒绝新任务。
- `features/ocr_vl/paddleocr_vl_client.py`：PaddleOCR-VL ZSet 信号量 `semaphore:ocr_vl:v2`，上限 2。**2026-09-28 起受限环境 fail-closed**，只有本地开发才降级为无全局限制。

### 3.7 通用缓存与订阅

| 场景 | Key 前缀 | TTL |
|------|----------|-----|
| 导入流水线状态/检查点 | `import:pipeline*` | 24h |
| Admin AI enrich 状态 | `admin:ai:task:*`、`admin:ai:batch:*:task` | 86400s |
| 番茄钟/刷题科目树 | `practice:subject_tree:*` | 24h |
| 推荐策略/实验/知识路径失效 | `recommendation:*`、`knowledge:path:*`、`practice:smart:*` | 按调用 |
| 向量推荐/相似题 | `vector:*` | `vector_cache_ttl_sec`（默认 300s） |
| 统计/复习/知识点 | `stats:*`、`review:*`、`kp:*` | 30–3600s |
| SSE 批图进度 | `sse:job:{job_id}` | ephemeral |
| 导出状态推送 | `export:task:events:*` | ephemeral |

`cache.delete` 使用 `SCAN`；`cache.clear()` 只清本地缓存，禁止 `FLUSHDB`，避免清掉队列/锁/黑名单。

### 3.8 暂存引用计数

`services/staging_storage.py`：`staging:v2:refcount:{object_id}` 原子增减；对象生命周期锁 + `.lease` 文件双重保护。清理前 `get_refcounts()` 批量校验，生产 Redis 不可用直接抛错、不删文件。

## 4. 失败降级矩阵

| 组件 | Redis 不可用时 |
|------|----------------|
| 任务队列（生产） | 拒绝入队；worker 退避+熔断，恢复后重入 |
| Outbox dispatcher | 暂停 + 有界退避，不计业务重试 |
| 通用 cache | 降级进程内，多实例可能不一致 |
| JWT / Admin 鉴权 | 503 fail-closed |
| AI 限流 / Token 预算 | 受限环境 fail-closed |
| ResourceGuard 预留 | 受限环境拒绝新导入 |
| OCR 分布式并发 | cloud_api 抛错拒绝 |
| PaddleOCR-VL 信号量 | 受限环境拒绝（2026-09-28 修复） |
| SSE / 导出推送 | 降级 DB 轮询 |
| Staging 引用计数 | 生产抛错，不删文件 |
| 严格分布式锁 | 获取失败，任务跳过 |
| `/health/ready` | Redis 是关键依赖，生产探测失败返回 503；队列/暂存空间等非关键探测只标记 `degraded` 并返回 200。`a064a942c` 的 4s/3s 有界 readiness 已随 `v5.6.3` 部署 |

## 5. 2026-09-28 稳定性修复记录

1. **readiness 真实探测**：2026-09-28 将 `/health/ready` 改为调用 `check_redis()` 真实探测而不是由组件自身缓存兜底；2026-12-29 `main@a064a942c` 进一步收敛为 4 秒总 deadline、3 秒关键检查、Alembic/staging 进程内 TTL 缓存和 250ms 非关键 space/queue probe，且远端 OCR 不参与流量准入。新 readiness 已随 `v5.6.3` 部署生产。
2. **持久化与内存策略**：生产 Redis 显式 `--appendonly yes --appendfsync everysec`，`--maxmemory 192mb --maxmemory-policy noeviction`，容器 `mem_limit` 由 128m 提升到 256m，给 AOF 重写/碎片留出余量。
3. **备份与还原入口（当时旧 Compose）**：新增 `deploy/scripts/redis_backup.sh`（BGSAVE + 原生 RDB 归档 + 文件头校验 + 保留期清理）和 `deploy/scripts/redis_restore.sh`（AOF-safe 恢复）；当时的 `deploy.sh backup` 同时备份 PostgreSQL 与 Redis，另有 `backup-redis`、`redis-restore` 子命令。这些入口现在仅作旧 Compose 回退。
4. **OCR 信号量语义对齐**：PaddleOCR-VL 在 production/cloud_api 下 Redis 失败改为抛错拒绝，只有本地开发降级。
5. **科目树缓存**：服务端保留 `practice:subject_tree:*` 24h 共享缓存，Admin 科目创建/修改/删除后立即失效。2026-09-28 当时新增的小程序侧 `pomodoro_subject_cache_v1` 本地缓存文件已在后续清理中移除，当前不再维护独立本地副本。
6. **admin:refresh:used 堆积修复**：管理端前端将 access token 持久化到 sessionStorage，页面刷新复用未过期 token、减少 rotate；消费标记仍须保留至 refresh token 过期（最长 7 天），否则旧 token 可在标记过期后重放（修复前生产 329 条、约 35 万~53 万秒 TTL）。
7. **REDIS_PLAN 规划键落地**：`admin:role:version:*`/`admin:perm:role:*`（角色权限缓存 + bump 失效）、`admin:online:*`（鉴权请求续期 + `/api/admin/v1/redis/online` 快照）、`admin:stats:daily:*`（daily 统计缓存）、`admin:ratelimit:*`（依赖注入式限流）、`admin:idempotency:*`（batch-delete、imports 批量 approve/reject，Redis 不可用 503）、`admin:bypass:*`（sha256 存储豁免 token，critical 审计）、`admin:ocr:task:*`（OCR job 轮询快照，DB 仍权威）。回归测试见 `backend/tests/test_api/test_admin_redis_plan.py`。

## 6. 生产配置与实测

下表为连接 `<production-host>` 后在 **2026-09-28 旧 Compose 生产修复并恢复完成时** 记录的历史状态，不代表当前 K3s 的实时测量值：

| 指标 | 值 |
|------|-----|
| Redis 版本 | 7.4.10 |
| `used_memory` | ~1.69 MB |
| `maxmemory` | 192 MB |
| `maxmemory_policy` | noeviction |
| `appendonly` | yes（everysec） |
| `aof_last_bgrewrite_status` | ok |
| `rdb_last_bgsave_status` | ok |
| `DBSIZE` | 597 |
| `evicted_keys` | 0 |
| `expired_keys` | 9154 |
| 宿主机可用内存 | 约 1.6 GB |
| 磁盘可用 | 约 21 GB |

生产数据量远低于 192MB 上限；单实例与无 Sentinel 仍是主要可用性风险（见第 7 节）。

**未执行**：故障注入与高负载 AOF 重写压测。恢复过程曾因旧 AOF 被加载导致 `DBSIZE=0`，已从 RDB 恢复并重建 AOF；因此旧 Compose 回退的恢复必须使用 `deploy/scripts/redis_restore.sh`（AOF-safe），不能手工只替换 `dump.rdb`。当前 K3s 自动备份只生成 `redis.rdb`，`deploy/k3s/` 未实现自动恢复；生产恢复须按[单节点 K3s 迁移运行手册](../operations/k3s-single-node-migration.md)审核并在维护窗口执行。

## 7. 遗留风险与后续建议

| 优先级 | 事项 | 说明 |
|--------|------|------|
| P1 | Redis 单实例无 Sentinel | 容器/主机故障即全站鉴权与任务队列不可用；长期应评估 Sentinel 或独立队列实例 |
| P2 | 缓存与不可淘汰数据共用实例/DB | 建议按用途拆分实例或逻辑 DB，避免缓存挤占队列 |
| P3 | 多套客户端与连接池分散 | 建议统一客户端封装（超时、重试、关闭策略） |
| P4 | AI 并发信号量为进程内 | 多实例下 AI 总并发上限不可控，可评估迁移到 Redis |
| P5 | Admin 规划键与实现偏差 | 已在 `docs/admin/REDIS_PLAN.md` 顶部和第 2 节标注设计稿/未实现项；当前实现清单见本文 3.4 节 |
| P6 | 监控告警 | 已接入任务健康监控的 `used_memory/maxmemory`、`evicted_keys` 与答题投影键巡检；`rejected_connections`、慢日志、AOF 重写状态告警仍待接入 |

### 答题投影 Redis 容量监控

- 管理端「系统 / 任务」的 Redis 内存卡片及 `GET /api/admin/v1/tasks/diagnostics` 返回 `redis.memory`：已用字节、配置上限、占用率、累计淘汰键数及阈值。定期任务健康监控沿用状态变化才记录日志 / 发 Sentry 事件的机制；默认占用率 **50% 预警、75% 错误**，内存未设限、出现淘汰也预警。阈值可分别由 `TASK_HEALTH_REDIS_MEMORY_WARN_PCT`、`TASK_HEALTH_REDIS_MEMORY_ERROR_PCT` 配置。Redis 不可用时容量不伪报为零，仍由 `REDIS_UNAVAILABLE` 报警。
- scheduler 的任务健康监控默认**每 15 分钟**只读 `SCAN` 一次答题投影的 `idempotent`、`fencing`、`task` 键，记录按类型的近似数量与**缺 TTL 的幂等键**，同时从 `practice_records`（已有 `projection_state, answered_at` 索引）记录过去 24 小时答题量。幂等键缺 TTL 为错误；任务进行中的 fencing / task 键允许无 TTL，不触发该错误。扫描最多 4096 页 / 5 秒；超预算则明确提示巡检未完成，**部分数量不得视为总数**，内存占用告警仍然有效。可用 `TASK_HEALTH_REDIS_PROJECTION_SCAN_INTERVAL_SEC` 调整巡检间隔；不在每次管理端请求中扫描全库。
- 以上只提供当前读数和状态变化告警，**不存储历史曲线，也不自动删除 Redis 键**。需分析增长率时结合 Redis 外部时序监控或定期留存健康指标；幂等键保留 8 天，不能仅为压缩内存直接缩短 TTL（Outbox 对账依赖该保留期）。

## 8. 当前 K3s 运维命令（只读与备份）

以下命令在 K3s 生产主机以 root 执行，只包含只读检查与数据库/Redis 备份，不包含恢复操作。

```bash
# Redis 状态（只读）
# 在 Pod 内继承 REDIS_USERNAME 与 REDISCLI_AUTH；不要用 -a 或打印密码
k3s kubectl -n memograd exec deployment/redis -- \
  sh -ec 'redis-cli --user "$REDIS_USERNAME" INFO memory'
k3s kubectl -n memograd exec deployment/redis -- \
  sh -ec 'redis-cli --user "$REDIS_USERNAME" INFO persistence'
k3s kubectl -n memograd exec deployment/redis -- \
  sh -ec 'redis-cli --user "$REDIS_USERNAME" CONFIG GET appendonly maxmemory maxmemory-policy'
k3s kubectl -n memograd exec deployment/redis -- \
  sh -ec 'redis-cli --user "$REDIS_USERNAME" DBSIZE'

# PostgreSQL + Redis 备份；<backup-dir> 必须是绝对路径，生产目录应保持私有权限
bash <deploy-root>/deploy/k3s/backup.sh memograd <backup-dir>
```

- 当前 Redis 启用 ACL：业务用户为 `app`，维护用户为 `maintenance`，默认用户关闭。上述 Pod 内命令使用部署已有环境变量完成认证；不要在命令行、日志或文档中输出实际密码。
- 手工执行 `backup.sh` 只创建时间戳命名的私有原生目录，内含 `postgres.dump`、`postgres-globals.sql`、`redis.rdb` 与 `COMPLETE`；分别校验 PostgreSQL 归档与 Redis RDB。脚本本身不恢复、不加密、不清理，也不上传异机。
- 定时 `memograd-backup.service` 依次执行 `backup.sh`、`snapshot_host.py` 和 `seal_backup.py --remove-plaintext`；日常完整集以 `sealed-*` 形式保存，包含 `backup.tar.age`、`manifest.json` 与 `COMPLETE`，加密成功后删除本次明文。原生集和加密集均按“超过 14 天且至少保留 3 份完整集”清理。
- 异机同步脚本与 `memograd-backup-offsite.service/timer` 已提供；生产目标 `/etc/memograd-backup/offsite.json` 尚未配置，验证成功后才会启用自动同步。
- `deploy/k3s/` 未实现自动恢复。当前生产恢复须按[单节点 K3s 迁移运行手册](../operations/k3s-single-node-migration.md)审核执行，不能把上述备份命令当作恢复流程。

## 9. 运维命令速查（旧 Compose 回退）

以下命令仅适用于旧 Compose 回退，不代表当前 K3s 生产操作。

```bash
# 旧 Compose 主机连接
ssh -i <ssh-key-file> <production-host>
cd <deploy-root>

# 旧 Compose 入口：备份 PostgreSQL + Redis
bash deploy/scripts/deploy.sh backup

# 旧 Compose 入口：仅备份 Redis
bash deploy/scripts/redis_backup.sh backup      # 或 deploy.sh backup-redis
bash deploy/scripts/redis_backup.sh list

# 旧 Compose 回退：从 RDB 安全恢复（AOF-safe；会停止 Redis、快照旧数据、重建 AOF）
# 备份目录默认值以 deploy/scripts/redis_backup.sh（BACKUP_DIR 默认 PROJECT_DIR/redis_backups）为准；
# 如需改目录，可设置宿主机路径 REDIS_BACKUP_DIR。
bash deploy/scripts/deploy.sh redis-restore <backup-dir>/redis_YYYYmmdd_HHMMSS.rdb

# 旧 Compose Redis 状态（只读）
# redis 容器已注入 REDISCLI_AUTH + REDIS_USERNAME=maintenance；不要在命令行传 -a。
docker exec deploy-redis-1 sh -ec 'redis-cli --user "$REDIS_USERNAME" INFO memory'
docker exec deploy-redis-1 sh -ec 'redis-cli --user "$REDIS_USERNAME" INFO persistence'
docker exec deploy-redis-1 sh -ec 'redis-cli --user "$REDIS_USERNAME" CONFIG GET appendonly maxmemory maxmemory-policy'
docker exec deploy-redis-1 sh -ec 'redis-cli --user "$REDIS_USERNAME" DBSIZE'

# 旧 Compose：应用 Redis 配置（重建 Redis 容器，不会删除命名卷）
bash deploy/scripts/deploy.sh update      # 如仅 Redis 配置变更，可单独重建 redis 服务
```

## 10. 相关文件

| 主题 | 路径 |
|------|------|
| 通用缓存 | `backend/app/core/cache.py` |
| 配置 | `backend/app/core/config.py` |
| 严格分布式锁 | `backend/app/core/distributed_lock.py` |
| 资源预留 | `backend/app/core/resource_guard.py` |
| AI 限流 | `backend/app/core/ai_runtime_guard.py` |
| Token 预算 | `backend/app/services/ai_token_budget.py`（用户级）、`backend/app/features/token_budget.py`（OCR/导入全局） |
| 任务队列 | `backend/app/services/task_queue_service.py` |
| 任务队列 key 协议 | `backend/app/services/task_queue_keys.py` |
| 任务队列 Lua 协议 | `backend/app/services/task_queue_lua_v1.py`、`task_queue_lua_v1_recovery.py`、`task_queue_lua_v2_claim.py`、`task_queue_lua_v2_transitions.py` |
| Worker | `backend/app/services/task_queue_worker.py` |
| Outbox | `backend/app/services/outbox_service.py` |
| 安全态 | `backend/app/core/security.py`、`backend/app/core/admin_security.py` |
| OCR 并发 | `backend/app/services/ocr_distributed_concurrency.py`、`backend/app/features/ocr_vl/paddleocr_vl_client.py` |
| Staging 引用计数 | `backend/app/services/staging_storage.py` |
| 科目树缓存 | `backend/app/services/subject_tree_cache.py`（旧 `miniprogram/pages/pomodoro/utils/subject-cache.js` 已移除） |
| 当前 K3s 运维 | `deploy/k3s/ops.sh`、`deploy/k3s/backup.sh`、`deploy/k3s/snapshot_host.py`、`deploy/k3s/seal_backup.py`、[迁移运行手册](../operations/k3s-single-node-migration.md) |
| 异机加密备份同步 | `deploy/k3s/sync_backups.py`、`deploy/k3s/memograd-backup-offsite.service`、`deploy/k3s/memograd-backup-offsite.timer`（目标待配置） |
| 旧 Compose 回退 | `deploy/docker-compose.prod.yml` |
| Redis 备份脚本 | `deploy/scripts/redis_backup.sh` |

---

## 相关链接

- [[docs/architecture/SYSTEM_ARCHITECTURE.md|SYSTEM_ARCHITECTURE]] — 系统架构
- [[docs/architecture/PRODUCTION_ARCH.md|PRODUCTION_ARCH]] — 生产架构
- [[docs/architecture/API_ROUTER_STRUCTURE.md|API_ROUTER_STRUCTURE]] — 路由结构
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/operations/README.md|operations/README]] — 当前部署与运维入口
- [[docs/project/DEPLOY_PLAN.md|DEPLOY_PLAN]] — 架构与旧 Compose 回退参考
- [[docs/project/DEPLOY_CHANGELOG.md|DEPLOY_CHANGELOG]] — 生产发布与部署变更记录
- [[docs/project/DEPLOY_BUGS_HISTORY.md|DEPLOY_BUGS_HISTORY]] — 部署问题与修复记录
