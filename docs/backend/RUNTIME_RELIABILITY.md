# 运行稳定性治理

本轮继续使用 Docker Compose，复用现有 AI 保护器、Redis 租约、任务队列和 SQLAlchemy 连接池。本文描述当前分支实现，生产尚未发布；测试证据和完成状态记录于 `prompts/tasks/current_task.md`。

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
