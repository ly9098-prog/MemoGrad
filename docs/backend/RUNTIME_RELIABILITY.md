# 运行稳定性治理

本轮继续使用 Docker Compose，复用现有 AI 保护器、Redis 租约、任务队列和 SQLAlchemy 连接池。本文描述当前分支实现，生产尚未发布；测试证据和完成状态记录于 `prompts/tasks/current_task.md`。

> 2027-01-02 更正：上一段保留原文，它只代表 2026 年运行稳定性治理轮次的当时状态。当前生产已迁移到单节点 K3s（见[单节点迁移手册](../operations/k3s-single-node-migration.md)），Compose 命令与 `x-runtime-reliability` 配置仅作旧环境回退；测试证据和发布状态改以 [BUGS_HISTORY](../project/BUGS_HISTORY.md)、[CHANGELOG](../project/CHANGELOG.md) 和 [DEPLOY_CHANGELOG](../project/DEPLOY_CHANGELOG.md) 为准。

## 七项技术的处理

| 控制 | 行为与边界 |
| --- | --- |
| 限流 | 保留 Nginx 认证接口 IP 限流、Redis 用户 AI 频率限制及各业务额度。不为校园共享 IP 上的普通查询增加统一低额度，不重复扣减用户额度。 |
| 并发 | 保留进程内 `AI_MAX_CONCURRENCY`，增加按供应商 Origin、环境共享的 Redis 容量租约。不同模型或 provider 标签指向同一 Origin 时共用容量；不同 Origin 独立。 |
| 超时 | 单次 AI 调用的预算覆盖用户限流、排队、线程执行器等待、参数兼容协商和网络。PostgreSQL 应用连接获得分角色语句超时和锁/空闲事务超时。用户 AI 路由使用独立网关等待时间。 |
| 重试 | v1/v2 队列使用有上限的指数退避和随机抖动，保留原任务次数、所有权与幂等约束。OCR 保留原有 Retry-After、退避和总预算。AI POST 发送后不因连接故障自动重放。 |
| 熔断 | 保留每进程供应商熔断器，取消的半开探测可再次探测；非可重试的凭据/输入错误不累计可用性失败。熔断状态不是集群共享状态，真实供应商压力由共享并发额度约束。 |
| 降级 | 继续使用现有缓存、规则建议和显式不可用响应。规则建议标记 `from_fallback`、`model=fallback` 和零模型 Token；重新生成失败保留旧缓存并标记失败，不能宣称新分析成功。 |
| 连接复用 | PostgreSQL 保留按角色的连接池、探活与回收。AI 的安全传输层支持有界 HTTP 长连接池，按协议、主机、端口、已验证 IP 和凭据作用域隔离，默认普通下载仍使用短连接。 |

## 配置与容量预算

生产 Compose 的 `x-runtime-reliability` 合并到 app、worker、scheduler 三个角色；实际值从私有 `backend/.env` 注入。不要用示例文件覆盖生产 `.env`。

| 配置 | 默认值 | 含义 |
| --- | --- | --- |
| `AI_MAX_CONCURRENCY` | 3 | 每个事件循环的本地槽位 |
| `AI_GLOBAL_MAX_CONCURRENCY` | 3 | 每个供应商 Origin 在共享 Redis 上的总槽位 |
| `AI_INTERACTIVE_RESERVED_SLOTS` | 1 | worker/scheduler 不能占用的交互预留容量，必须小于总容量 |
| `AI_QUEUE_WAIT_TIMEOUT_SEC` | 3 秒 | 本地与共享容量等待共用的排队预算 |
| `AI_USER_RPM_LIMIT` | 12 | 保留既有用户频率策略；调用方可传入已授权的用户额度 |
| `AI_CIRCUIT_FAILURE_THRESHOLD` / `AI_CIRCUIT_RECOVERY_SEC` | 5 / 30 秒 | 每进程熔断阈值和恢复等待 |
| `AI_HTTP_POOL_ENABLED` | true | AI 请求是否启用安全连接复用 |
| `AI_HTTP_POOL_MAX_CONNECTIONS` / `AI_HTTP_POOL_IDLE_SEC` | 8 / 30 秒 | 每进程连接总上限和空闲复用期限 |
| `AI_PROXY_READ_TIMEOUT_SEC` | 300 秒 | 用户站/API 站 `/api/v1/ai/` 和 `/api/v1/ai-import/` 的网关等待；普通接口仍为 60 秒 |
| `DB_STATEMENT_TIMEOUT_WEB_MS` | 15000 | Web 查询预算 |
| `DB_STATEMENT_TIMEOUT_WORKER_MS` | 180000 | worker 查询预算 |
| `DB_STATEMENT_TIMEOUT_SCHEDULER_MS` | 60000 | scheduler 查询预算 |
| `DB_LOCK_TIMEOUT_MS` | 3000 | 等待数据库锁的预算 |
| `DB_IDLE_TRANSACTION_TIMEOUT_MS` | 300000 | 避免永久空闲事务；给现有长 AI 调用保留余量 |
| `DB_WEB_REPLICAS` / `DB_WORKER_REPLICAS` / `DB_SCHEDULER_REPLICAS` | 1 / 1 / 1 | 按实际实例数维护，扩实例时同步更新所有角色 |
| `DB_CONNECTION_RESERVE` | 10 | 维护、备份及其他连接的预留 |
| `TASK_RETRY_MAX_DELAY_SEC` / `TASK_RETRY_JITTER_RATIO` | 300 秒 / 0.2 | 退避上限（包括调用方 `Retry-After` 合并结果）与抖动比例 |
| `OBSERVABILITY_TOKEN` | 空 | 受保护指标凭据；空值继续关闭详细指标，不生成默认公共凭据 |

连接预算为：

```text
(web_pool_size + web_overflow) × GUNICORN_WORKERS × DB_WEB_REPLICAS
+ (worker_pool_size + worker_overflow) × DB_WORKER_REPLICAS
+ (scheduler_pool_size + scheduler_overflow) × DB_SCHEDULER_REPLICAS
+ DB_CONNECTION_RESERVE
<= MAX_CONNECTIONS <= PostgreSQL 实际 max_connections
```

本轮不引入 PgBouncer。该预算约束应用主引擎，其他独立数据库引擎或维护任务须计入预留并结合真实连接监控调整。启动校验验证配置预算；发布验收命令进一步读取数据库实际容量。

语句与事务超时经 asyncpg 的连接启动参数设置，不修改 PostgreSQL 全局配置，不影响独立 Alembic 引擎。长导入、人工维护或新增超过五分钟的模型调用，应先评估对应角色超时；不能简单无限延长所有 Web 请求。

## 共享容量和故障行为

- 后台任务先获得后台子额度，再获得供应商总额度。背景任务的额度等待有上限，不会永久持有供应商容量排队。
- 租约包含随机所有者和独立 Token；释放验证所有者，过期请求不能释放新租约。TTL 覆盖本次请求剩余预算并附加 30 秒回收余量；进程崩溃依靠 TTL 回收。
- 复用已有 ResourceGuard；修正其 Lua 函数末尾参数逗号导致的解析失败，并支持 Redis 重启或 SCRIPT FLUSH 后重新载入脚本。Redis 服务器时间用于共享容量到期判断。
- 生产/cloud 环境 Redis 不可用时拒绝新增 AI 调用，不能退回独立进程额度静默放行；本地无 Redis 的 local_import 开发保留本地保护。
- 安全 HTTP 池、执行器排队、共享准入或准入后派发前耗尽调用预算时按本地过载拒绝：退还管理员调用额度并让业务 Token 预留走取消路径，不累计供应商失败。只有真正开始写请求后的超时才会标记为可能计费。
- 已发送的阻塞网络调用在取消后仍会等待网络工作结束，再释放本地/共享额度并传播取消，避免请求仍执行时放入新工作。现有计费边界依据实际返回的 usage 结算。
- 成功响应后的共享租约释放期间发生取消时仍等待清理结束，继续解析已返回的 usage；已知用量通过 `ChatCompletionCancelled` 交给计费方结算，不能用普通取消掩盖可能已产生的费用。
- 同步 DNS 解析受操作系统解析器行为约束，不承诺它可被 asyncio 立即中断。进程被强制杀死时，已发送的第三方请求也不能被本地保证取消；不确定是否计费时禁止自动重放。

## HTTP 复用的安全边界

每次请求仍校验 URL 和 DNS 返回的所有地址，拒绝非公网地址，然后只复用本次验证地址集合内的连接。TLS 继续使用原主机名 SNI 与系统证书验证；HTTP Host 不改为 IP。凭据只参与内部作用域摘要，不作为指标标签或日志输出。

只有完整、大小合规的响应可以返回池中。重定向、HEAD、服务端关闭、截断响应、超时和异常连接均关闭。连接池在借出前检查过期和可读/关闭状态，禁止 http.client 在失效连接上自行重连。连接池等待也消耗调用 deadline；失败后不会重放可能已发送的 POST。

关闭服务会关闭空闲连接、禁止创建新连接，并用池代次保证旧请求归还时关闭连接。空闲连接在下次借用时回收，进程退出也会关闭；没有额外后台清理线程。HTTP 复用可通过 `AI_HTTP_POOL_ENABLED=false` 回退，SSRF 防护仍保持。

## Redis 队列与 Outbox 的租约、重试与失败处理

本节汇总 2026-12-31 合入 `main` 的 Redis 队列 / Outbox 可靠性修复（合并提交 `b2fe6a738`，缺陷条目见 [BUGS_HISTORY](../project/BUGS_HISTORY.md) 同日记录）。机制、键空间与状态机以 [REDIS_USAGE](../architecture/REDIS_USAGE.md) 3.1/3.2 节和 [TASK_QUEUE_COMPATIBILITY](../architecture/TASK_QUEUE_COMPATIBILITY.md) 为唯一正文；本节只记录参数、失败路径和验证状态，不复制机制描述。

状态词：**已实现**＝当前 `main` 源码可核对；**已验证**＝有可复现的执行记录（命令、环境、结果）；**待确认**＝没有证据或只在生产环境成立。

下表按环节列出当前参数、实现位置与证据状态；参数默认值以 `backend/app/core/config.py` 和源码常量为准，2027-01-02 逐项核对：

| 环节 | 当前行为与参数 | 实现位置 | 状态 |
|---|---|---|---|
| 执行租约 | worker 认领默认租约 600 秒（`_LEASE_SEC`），`DurableTaskQueue` 默认 300 秒；认领 Lua 用 Redis `TIME`，`processing` ZSet 分值为到期时间，heartbeat 键 TTL=租约 | `task_queue_worker.py`、`task_queue_lua_v2_claim.py` | 已实现；集成已验证 |
| 心跳与 owner-lost | 间隔 `max(lease_sec // 3, 10)`（600 秒租约即 200 秒）；owner token 或 generation 不匹配立即判定 owner-lost；连接/超时异常时若剩余租约 < 2 倍间隔则放弃，否则 1 秒后重试一次 | `task_queue_worker.py` | 已实现；单测已验证 |
| 过期回收 | reaper 每 60 秒扫描 `processing`，只回收“租约到期且 heartbeat 键不存在”的任务；终态残留只移除 ZSet 成员，缺 payload 转 corrupt | `task_queue_lua_v1_recovery.py`（`_LUA_REAPER`）、`task_queue_worker.run_reaper_loop_v2` | 已实现；集成已验证 |
| 重试预算与退避 | 失败时 `retry_count+1`，`retry_count < max_retries`（默认 3，即首次执行 + 最多 2 次重试）才重排；延迟 10 秒起按 2 的幂增长、上限 `TASK_RETRY_MAX_DELAY_SEC`=300 秒，并在 `[nominal×0.8, nominal]` 内抖动；调用方 `Retry-After` 夹到 300 秒后与计划延迟取较大值 | `task_retry_policy.py`、`task_queue_v2_fail_contract.py` | 已实现；单测已验证 |
| 死信与损坏 | retry ZSet 达 `TASK_QUEUE_RETRY_MAX`=500 直接死信并写 `dead_reason=retry_zset_full`；预算耗尽写 `retry_exhausted`；永久围栏写 `permanent_fencing_rejected`；死信 List 与 `dead_trimmed` 各限 `TASK_QUEUE_DEAD_MAX`=1000，corrupt 限 100 | `task_queue_lua_v2_transitions.py`、`task_queue_v2_dead_management.py` | 已实现；集成已验证 |
| 终态保留 | 完成回执 `taskq:v2:completed:{id}` 24 小时，幂等键 8 天，fencing tombstone 与死信 hash 7 天；reaper 每 60 个周期（默认约 1 小时）执行 `purge_dead_v2` 清理 hash/TTL 已过期的幽灵条目 | `task_queue_service.py` | 已实现；集成已验证 |
| Outbox 租约与重试 | `FOR UPDATE SKIP LOCKED` 认领，批量 20，租约 120 秒；租约过期重认领不消耗重试次数；发布失败 60 秒后才能重试，`retry_count` 达 10 次转 `failed`；published 行保留 7 天后清理 | `outbox_service.py` | 已实现；PostgreSQL 集成已验证 |
| 基础设施暂停 | OOM / ReadOnly / MISCONF 与 `QueueHealthError` / `TaskQueueUnavailableError` 归为基础设施故障：入队返回 `redis_unavailable`，dispatcher 释放租约并 5 秒→60 秒退避，不计发布重试预算 | `outbox_runtime.py`、`outbox_service.py` | 已实现；集成已验证（真实 maxmemory OOM / MISCONF） |
| Outbox 对账 | 每 300 秒一轮、每批 50 条；leased 优先占半批 + published 按 id 游标轮转；用完成回执、24 小时历史窗口和幂等键区分“合法完成”与“任务丢失” | `outbox_service.reconcile` | 已实现；单测已验证 |
| 管理端重投 | 只对齐 pending/failed 或租约已过期的 `task_outbox` 行，活跃租约不被覆盖；裁剪死信以 `trimmed=true` 进入既有重试入口 | `outbox_service.mark_outbox_published_for_task`、`task_queue_v2_admin_ops.py` | 已实现；PostgreSQL 集成已验证 |

### 验证证据（2026-12-31 至 2027-01-02）

- 单元与契约：新增 `tests/test_services/test_queue_reliability_regressions.py`、`test_outbox_reliability_regressions.py`、`test_error_diagnosis_ai_idempotency.py`，已加入 `.github/workflows/ci.yml` 固定清单；2027-01-02 本轮复跑 30 项通过（`PYTHONPATH=/tmp/audit-deps APP_ENV=test`，pytest 9.2.0）。2026-12-31 记录为队列/Outbox/诊断/管理端定向 859 项、复审后 931 项通过。
- 真实 Redis：`tests/integration/test_queue_redis_recovery.py --run-integration` 26→28 项通过（并发认领唯一属主、SIGKILL 后“业务提交成功但未 ACK”重投幂等、租约过期迟到 ACK 被围栏拒绝、断连重启恢复、真实 `maxmemory` OOM 与磁盘故障 MISCONF 分类、死信裁剪上限与幽灵清理、并发重投）。
- 真实 PostgreSQL：`tests/integration/test_runtime_reliability.py --run-integration` 4→5 项通过（3 秒 `lock_timeout` 下慢模型并发确认、单飞租约、活跃 Outbox 租约保护、死信重投后可再认领完成）。
- 真实 worker 进程：`tests/integration/test_worker_process_recovery.py --run-integration` 的 SIGTERM 排空与提交后 ACK 前 SIGKILL 重投幂等通过（其中一轮 713.96 秒）。

### 边界与待确认

- 生产故障注入未做：未在生产 192MB `noeviction` 限额下压测，未演练 AOF 截断或整机断电（`appendfsync everysec` 有约 1 秒丢失窗口），未做多实例 scheduler 对账并发与 K3s 真机演练，均待确认。
- 部署状态：修复随 `b2fe6a738` 合入 `main`，并包含在 `v5.6.6` tag（revision `f2029feca`）的镜像中进入生产；发布验收只做了健康检查和既有回归，没有逐项验收队列故障路径，生产行为待确认（见 [DEPLOY_CHANGELOG](../project/DEPLOY_CHANGELOG.md) 2027-01-01 条目）。
- legacy v1 worker 路径（`task_queue_worker._complete_supervised_task` 等）在 service 已计数后重复累加围栏指标；生产只运行 v2，是否需要修正待确认。
- scheduler 进程的 `duplicate_enqueue_prevented` / `enqueue_rejected` 不在 worker 指标桥接内；单进程 `PROCESS_ROLE=all` 时 `/health/metrics` 会同时输出 `task_queue_*` 与 `task_queue_worker_*` 两套同值序列（生产分进程部署不受影响）。这是已知观测缺口，是否补齐待确认。

## 指标与观测

详细指标仍为 `/health/metrics`，生产需要 Bearer Token；未授权请求继续返回 404。Nginx 对指标保持内网访问限制，不扩大宿主机 8000 端口的监听范围。

生产令牌应在主机私有生成后写入原 `.env`，并在外部采集器使用权限受限的凭据文件；不能写进 Git、命令参数或公开工单。配置注入和角色容器更新完成后再验收。外部采集可使用私网中继或 SSH 隧道，并保持请求 Host 在 `ALLOWED_HOSTS` 内；本轮未安装、配置或宣称已经接通外部监控平台。

建议采集和告警：

- 已有 AI 请求/成功/失败/拒绝计数、in-flight、排队等待、熔断次数和打开状态。
- 新增 `ai_provider_capacity_limit`、`ai_interactive_reserved_slots` 和 `ai_http_pool_*`（连接数、空闲数、占用、复用次数、等待超时、上限）。
- 已有数据库池占用与查询耗时、慢查询、事件循环延迟、队列深度和最老任务等待。
- Nginx 用户站、管理站、API 站访问日志新增 `rt`、`uct`、`uht`、`urt`，分别对应请求、连接上游、首部等待和上游响应耗时。用日志采集计算按路由的 P95/P99，不能从平均值冒充百分位。

进程内指标仅表示被采样进程。扩展多个 Gunicorn worker 后，不可将随机 worker 返回的计数当成完整实例聚合；必须配置按进程采集/日志汇总或额外聚合后再用于实例级告警。当前一个 Web worker 的生产配置不受这一限制。后台进程本轮没有新增 HTTP 指标服务。

## 发布与回退

生产操作单独授权。本轮没有数据库迁移，也没有更改真实账号、学习记录或 AI 供应商配置。

1. 保留当前生产镜像标识、源码和私有环境配置备份。确认各角色使用相同的共享容量/实例预算，并核实当前 Gunicorn 进程数，不能套用模板值覆盖真实值。
2. 将已验证代码纳入候选镜像；执行 Compose 配置校验，避免在终端打印展开后的完整敏感配置。确认已发布小程序/网页请求超时支持相应 AI 路径。
3. 在私有 `.env` 配置指标令牌和所需预算；验证候选 Nginx 模板语法，按现行发布流程替换 app/worker/scheduler，验证 readiness 后处理 Nginx 模板与环境变更。Nginx 的模板/env 变更需要重新创建容器，单纯 reload 不能重新运行模板 envsubst。
4. 分角色运行下列只读命令。命令从容器内读取令牌，只输出布尔值、状态码、角色和连接预算，不输出令牌或原始数据库异常。

```bash
docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml config --quiet
docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml exec -T app python -m app.cli.runtime_reliability
docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml exec -T worker python -m app.cli.runtime_reliability
docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml exec -T scheduler python -m app.cli.runtime_reliability
```

验收命令只建立到 `127.0.0.1:8000` 的固定 HTTP 连接，不读取环境代理、不跟随重定向，避免指标 Bearer Token 被中间代理接收。

5. 验证用户/API 两站 AI 路由与认证限流、Admin 隔离、核心刷题和旧缓存降级；不得用真实用户写入或重复计费来代替隔离环境故障测试。观察新日志的网关错误与超时，并在外部采集端确认指标抓取。
6. 回退时恢复上一组镜像和匹配的 Compose/Nginx 配置，保留数据库业务数据。若只关闭连接复用，设置 `AI_HTTP_POOL_ENABLED=false` 并按流程更新角色容器；不能移除用户限流、关闭 Redis 保护或删除任务键作为回退。

旧租约自然过期；不要清空生产 Redis。旧镜像不遵守新的共享容量，因此不能将旧版和新版长期混跑后宣称共享额度对所有进程均有效。生产当前仍可能具有独立发布改动，实际发布必须使用现行的差异核对和备份流程。

## 本地验收与依据

CI 固定清单包含新单元测试、真实 HTTP/1.1 连接测试、部署契约和现有 AI/任务队列/指标/关闭链路回归。Reliability Gate 另外使用项目既有 OwnedRedis/OwnedPostgres，仅在临时目录启动独立子进程，验证跨进程限额、脚本缓存恢复、Redis 故障，以及语句/锁/空闲事务超时后的连接池恢复。

```bash
cd backend
APP_ENV=test DEPLOYMENT_PROFILE=local_import DATABASE_URL=sqlite+aiosqlite:///:memory: REDIS_URL='' \
  python -m pytest tests/core/test_runtime_reliability_policy.py tests/core/test_runtime_reliability_cli.py \
  tests/test_services/test_ai_shared_admission.py tests/test_services/test_safe_http_pool.py \
  tests/test_runtime_reliability_deployment.py tests/integration/test_runtime_reliability.py --run-integration -q
```

需具备测试依赖、redis-server 和 PostgreSQL 服务端二进制。没有对生产执行压测，也没有向真实付费模型发送测试请求。官方接口依据：

- [Python http.client：必须读完整响应后再复用连接](https://docs.python.org/3/library/http.client.html#http.client.HTTPConnection.getresponse)
- [PostgreSQL 15：查询、锁和空闲事务超时](https://www.postgresql.org/docs/15/runtime-config-client.html)
- [Nginx：proxy_read_timeout 是相邻读取之间的等待](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_read_timeout)
- [AWS：有限重试、退避、随机抖动与幂等](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
