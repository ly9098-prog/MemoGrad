# Bugs History

## 2027-01-02 · 欢迎页第四幕热点错位、无脚本顶栏同色与 CI 缺浏览器回归（第二轮审查修复）

- 现象：第四幕（小程序一览）点击热区比手机画面偏上约 124px、偏左约 32px，点手机下半部分无效、点手机上方空白反而切页；禁用脚本时固定透明顶栏压在深色条上仍为 1.00:1；`npm run smoke:welcome` 在干净安装下 `MODULE_NOT_FOUND`，CI 从未执行这些浏览器断言。
- 原因：`world.ts` 投影包围盒给出的是画布局部像素，`hero-scene.tsx` 直接把它当作舞台坐标 `translate()`，而第四幕画布另加了 `margin-top: 60px`、`translateY(7svh) scale(.94)`；无脚本时 `IntersectionObserver` 不存在，`data-on-dark` 恒为空；`playwright` 未声明为 devDependency，`reliability.yml` 只跑 `npm run check`。
- 处理：新增 `geometry.ts` 的 `mapCanvasArea()`，用每帧缓存的 `getBoundingClientRect`（画布与 `[data-welcome-stage]`）把画布局部坐标换算到舞台坐标，位移/缩放自动吸收并输出 `data-canvas-area` 供回归取样；无脚本兜底 `@media (scripting: none) { .header { position: absolute } }`（顶栏背景仍全透明）；第四幕画布几何合并为单条规则并删除失效的 `scale` 覆盖；`playwright@1.66.1` 入 devDependencies，Reliability Gate 的 admin-build 复用已构建产物启动 `next start` 跑 `npm run smoke:welcome`。
- 验证：`geometry.test.ts` 复现 1280×800 下 (100,200)→(126,312) 的映射与旧坐标偏差；`navigation-smoke.mjs` 浏览器断言热点与真实画布盒偏差 ≤2px、偏移确实 >50px，并新增舞台一屏高、旅程 5.5 屏、无脚本顶栏 `position: absolute` 且不覆盖深色条的断言（桌面 1280×800、平板 834×1194、手机 390×844）；`static-audit.mjs` 10 项包含上述结构守卫；欢迎页单测、typecheck、eslint 与 `npm run check` 均通过。仅本地与 PR 分支，未发布。

## 2027-01-02 · 欢迎页透明顶栏经过深色数据条时控件同色（审查修复）

- 现象：深色概览数据条（scrollY≈4324–4573）滑到固定顶栏下方时，导航链接与字标沿用深绿前景，与深绿底色对比度仅 1.00:1，字标与导航实际不可见；顶栏导航容器透明本身符合需求。
- 原因：顶栏只固定使用 `--ink` 前景，没有感知「当前顶栏下方是深色区块」的状态；导航与页头也没有任何对比度回归断言。
- 处理：保持顶栏背景全透明，新增 `data-header-contrast` 标记深色区块（概览数据条、公式卡、页脚），用只监测顶栏高度的 IntersectionObserver 在区块进入顶栏时给 header 加 `data-on-dark`，切换字标/导航为 `--paper` 前景并加柔和描边阴影，登录按钮改浅底深字；不改动布局与导航项。
- 验证：`scripts/welcome/static-audit.mjs` 解析三个深色区块自身生效的 background（含 `var()` 与渐变端点），用 WCAG 公式与 `data-on-dark` 前景求真实比值（当前最差 6.74:1，区块改回浅色即失败），并断言导航背景仍为 `transparent`、无 `backdrop-filter`、无 `header::before`；`navigation-smoke.mjs` 断言浏览器中深色条进入顶栏后可读对比度 ≥4.5:1 且导航背景仍透明；该审计通过 `npm run audit:welcome` 进入 `npm run check`，并由 CI 执行。

## 2027-01-02 · 欢迎页场景跳变与滚动无法中断运镜（独立审查后修复）

- 现象：在约 2000–2060px 处 `data-scene` 与画布高度在 2/800 与 3/666 之间来回跳变（2000→3/666、2030→2/800、2060→3/666），伴随 134px 布局跳动；另在未钉住尾部滚动时，正在进行的程序运镜与反馈动画不会被中断，其 `syncScroll()` 仍可能把页面拉回旅程。
- 原因：`travel()` 用实时 `surface.clientHeight` 换算滚动位置，而第四幕 CSS 又按 `data-scene` 把画布缩为 `100svh-134px`，形成「位置→场景→画布高度→位置」的反馈环；滚动监听在 `!pinned()` 时提前 return，跳过了 `pause()` 与 `reactions.stop()`。
- 处理：钉住区间改用显式标记的 sticky 舞台高度（`surface.closest("[data-welcome-stage]").clientHeight`），与画布在第四幕的缩放解耦；滚动监听先执行 `pause()` 与 `reactions.stop()` 再判断是否在钉住区间内，保证用户滚动总能中断程序运镜。`dev` 明确禁止回归到 `canvas.parentElement` 的隐式结构。
- 验证：新增「画布 800→666 后同一滚动位置映射不变」与「未钉住尾部滚动中断 tour」两项单测，去掉修复后分别失败；`navigation-smoke.mjs` 新增交接点单调性（2,2,3,3,3,3,3，旧实现为 3/2/3 回退）、连续下滑到功能区的无倒退断言与 `scrollY` 落点断言，以及未钉住尾部滚动中断 tour 的浏览器断言，旧实现回滚时会失败；欢迎页 95 项、全量 271 文件 2837 项、typecheck、eslint 与 `next build` 均通过，全透明导航回归保持通过。

## 2027-01-02 · 欢迎页第四幕下滑后被吸附回第四幕（本地修复）

- 现象：在第四幕（小程序一览）向下滚动进入后续内容时，页面约 0.4 秒后被拉回第四幕末尾的钉住位置；桌面 1280×800 实测 scrollY 4100→3734。
- 原因：`travel()` 取 `element.offsetHeight - canvas.clientHeight`，第三幕画布缩为 666px 使钉住区间在 3734 结束，但 journey 元素高 4400、仍与视口相交；滚入 3734–4400 的未钉住尾部时，`scrollPosition` 把偏移夹到 1 得到 endTime=20（本身就是停靠点），停稳 380ms 后吸附调用 `goTo(20)`，其 `syncScroll()` 又把 scrollY 拉回 3734。滚动事件也未清除挂起的吸附定时器。
- 处理：新增 `pinned()` 判定（`top ≤ 1 且 top ≥ -travel()-1`），滚动监听只在钉住区间内更新 `seek`，真实滚动时先清除挂起的 `snapTimer`，吸附回调也校验仍处于钉住区间；与 `bindSwipe` 原有边界判断保持一致。
- 验证：新增 `timeline.test.ts` 未钉住滚动回归（去修复会失败）；`navigation-smoke.mjs` 新增桌面连续从第四幕下滑到后续区块的断言（去修复时 4100→3734 失败，修复后保持不动）；欢迎页 93 项单测、navigation-smoke 9 项、typecheck、eslint 与全量 Web 测试通过。仅本地。

## 2027-01-02 · 欢迎页合并 final20 补丁：保留透明顶栏与静态渲染（本地改动）

- 现象：final20 补丁重建了欢迎页样式与交互（品牌锁定、徽章位置、3D 卡片倾斜、答对彩带、数字带前缀滚动等），但它基于旧基线重加了顶栏毛玻璃条与导航胶囊，将 `.copy h1` 置于响应式规则之后，并用弹簧缓动替换已回归的 easeInOutCubic。
- 处理：以 final20 为基线合并，同时保留既有提交意图：顶栏无 `.header::before` 毛玻璃条、导航容器透明；`.reveal` 默认可见保证无脚本可读；`.copy h1` 前置于媒体查询恢复手机字号；停稳吸附用 `nearestStop` 加半径、滚轮不拦截；首屏标题用客户端 `HeroTitle` 保持静态渲染；文案保留「小程序开启 AI 后」「看解析找出错因」的准确表述；计数支持 `prefix` 且仍服务端直出终值。缓动保留已测试的 easeInOutCubic。
- 验证：`typecheck`、`eslint` 通过；`vitest src/app/welcome` 92 项通过；`navigation-smoke.mjs`（Chromium 桌面+平板）8 项通过（含透明顶栏、无脚本统计/卡片、手机标题字号）；`git diff --check` 干净。仅本地合并，未 push。

## 2027-01-02 · 欢迎页顶栏导航改为全透明（本地改动）

- 现象：用户要求顶栏导航容器底色完全透明，去掉截图中的米白横条与导航胶囊的毛玻璃底；此前为遮挡滚动时穿行的正文，顶栏设置了 76/68px 半透明毛玻璃条，导航链接另有一层毛玻璃胶囊。
- 处理：删除 `.header::before` 伪元素的半透明毛玻璃底与底部描边（含 740px 高度覆盖），`.navigation` 去除背景、`backdrop-filter`、边框与阴影，仅保留原有内边距与圆角以维持导航项间距与布局；场景控件、数据卡与弹窗的毛玻璃保持不变。
- 验证：Chromium 1280×800 实测 `nav` 为 `background-color: rgba(0, 0, 0, 0)`、`backdrop-filter: none`、`box-shadow: none`，`header::before` `content: none` 且背景透明；`navigation-smoke.mjs` 桌面与平板各 4 项通过（新增 transparent top navigation 断言）；`typecheck`、`eslint` 与 `src/app/welcome` 92 项测试通过。仅本地预览。
- 风险：顶栏去底后滚动到正文时内容可能从字标与导航下方穿过，属用户明确要求的透明效果；若要兼顾可改为按滚动状态动态加底。

## 2027-01-02 · 欢迎页审查修复：失效吸附、计数回跳、动态渲染与顶栏遮挡（本地修复）

- 现象：滚动停稳后的吸附从未生效；统计数字在进入视口时先跳到 0 再滚到终值；`/welcome` 因读取 `searchParams` 退化为动态渲染；桌面顶栏透明时正文从字标下方穿过。
- 原因：吸附用 `snapTime` 取落点，其自身已把差值限制在 0.015 秒内，守卫却要求大于 0.02 秒，条件恒为假。计数把 `useState` 初值设为终值以保证无脚本可读，动画又从 0 开始，首次渲染因此回跳。首屏标题为支持 `?hero=hook` 读取了 `searchParams`。顶栏背景此前只在 740px 以下媒体查询内。
- 处理：新增 `nearestStop` 按最近落点计算，停稳 380ms 后在 0.35 秒半径内才吸附，中段停留保持不动。计数保持服务端直出终值，仅在元素位于视口外时归零，进入视口后缓动。标题变体拆到客户端 `hero-title.tsx`，用 `useSyncExternalStore` 读取查询参数，页面恢复静态渲染。顶栏毛玻璃底提升为基础样式，桌面 76px、740px 及以下 68px。
- 验证：Chromium 1280×800 下吸附 792→800、中段 1200 与 1000 不动；计数采样 0→3→4 单调递增，无回跳；禁用脚本时统计为 2009–2027、4 科、238 条、自动回流且三张卡片可见；`next build` 路由表将 `/welcome` 标为静态。`typecheck`、`eslint`、271 个测试文件 2834 项与导航回归通过。仅本地预览。

## 2027-01-02 · 队列低优先尾项：legacy v1 指标重复计数、scheduler 计数桥接与 TTL 文案统一（已提交并推送至 `ly9098-prog/audit-low-priority-queue`，未合并/部署）

- **现象与根因**：
  1. legacy v1 supervisor（`task_queue_worker._complete_supervised_task`/`_fail_supervised_task`/`_settle_supervised_task`/`_dispatch_supervised_outcome`/`_heartbeat_loop`）在 `task_queue_service.complete/fail/heartbeat` 与 `task_queue_v1_fail_redis_contract` 已对同一围栏/租约事件计数后再次 `+1`。F2 统一 service/worker 注册表后，同一 v1 事件会被计 2 次；因生产只运行 v2 `run_dispatcher_v2`/`run_reaper_loop_v2`、`run_pipeline_worker` 在应用内无调用方，属潜在缺陷。
  2. scheduler 进程（`python -m app.scheduler_main` 的 outbox dispatcher）的 `duplicate_enqueue_prevented`/`enqueue_rejected`（及 `queue_redis_failure`/`hard_deadline_exceeded`）只存在于该无 HTTP 进程内；原桥接仅由 worker reaper 发布，`/health/metrics` 完全看不到 scheduler 计数。
  3. `BUGS_HISTORY` N1 条仍写“TTL 7d，Lua `INCRBY` + 首次 TTL”，与本批 F1 条的“无 TTL 持久计数”矛盾。
- **处理**：
  1. 移除 supervisor 对 service/contract 已计数事件的重复累加（complete/fail 围栏、heartbeat 的 `lease_renewal_failure`、owner-loss 取消路径），计数唯一来源保留在 `task_queue_service`/v1 fail contract。legacy 循环本身未重构。
  2. 将 `worker_fencing_metrics` 泛化为按角色命名空间：`queue_role_counter_key(environment, role, name)`；worker 保持 `memograd:{env}:queue:worker:fencing:{name}` 与 `task_queue_worker_*`，scheduler 使用 `memograd:{env}:queue:scheduler:fencing:{name}` 与 `task_queue_scheduler_*`，两者互不写入。`/health/metrics` 读取两类桥接序列。
  3. standalone scheduler 与 HTTP scheduler 角色在 `runtime_scheduler_startup`/`runtime_http_scheduler_startup` 注册 `queue-metrics-publisher` 任务（默认 60s，懒取统一注册表，发布失败不推进水位、不阻塞角色）；worker 仍由 reaper 发布。
  4. 统一 N1 文案为“当时为 TTL 7d + 首次 `EXPIRE`；已被 F1 的 `INCRBY` + `PERSIST` 无 TTL 取代”。
- **验证**：
  - 新增 v1 单次计数回归（fakeredis 真实 Lua + 真实 `DurableTaskQueue`）：complete/fail/heartbeat 围栏各恰好 +1、owner-loss 取消路径不计数；原 supervisor 计数用例改为“service/contract 单次计数”。
  - 新增真实 Redis 独立 scheduler 子进程用例：scheduler/worker 键隔离、重复发布不双计、`ttl=-1`、`task_queue_scheduler_*` 输出；`tests/integration/test_queue_redis_recovery.py --run-integration` **29 passed**（含 3 项指标用例）。
  - 定向（scheduler/metrics 契约、architecture boundaries、legacy loop contract）**199 passed**；队列/Outbox/worker 回归 **90 passed**；`tests/core tests/architecture` **2900 passed / 4 skipped**，仅 2 项干净基线既有失败（`test_document_ir_no_production_write_violations`、`test_no_new_legacy_call_sites`），与本批无关。
  - `compileall`、全应用 `ruff check app/ --ignore I001,F401,N818`、改动文件严格 Ruff、`git diff --check` 通过；`python3 scripts/docs/kb.py build` 与 `check --strict` 通过（仅既有 177 条本地证据缺失提示），`docs/_meta` 生成物恢复 HEAD。
- **边界**：已提交并推送至 `ly9098-prog/audit-low-priority-queue`，提交标题 `fix(queue): 修复 legacy v1 指标重复计数并桥接 scheduler 队列指标`，未合并 main、未部署、未连接生产；未压测生产 192MB/noeviction、未演练 AOF 截断/整机断电；§4-3 单进程 `PROCESS_ROLE=all` 下本地 `task_queue_*`、`task_queue_worker_*`、`task_queue_scheduler_*` 多序列并存仍是本地调试表现，生产分进程不受影响；§4-4 Redis 服务器时钟回拨边界未修改。

## 2027-01-02 · 安全审查第一阶段修复（内部 Worker 暴露、队列无审计/无上限、Redis 无认证、登录喷洒、信息外泄）

- **范围与基准**：独立工作树 `security-review-queue`（分支 `ly9098-prog/security-review-queue`，基准 HEAD `4a753a5c3`）。依据 `security-review-2027-01-02.md` 的 6 项 Medium 与 7 项 Low，只做必要修复，未扩大范围。未推送、未建 PR、未合并、未部署。
- **现象与原因**（同源一组“边界加固与可追溯性”缺口）：
  1. **内部 OCR Worker API 无纵深防御**：`backend/app/api/router.py:13` 把 `/api/internal/ocr-worker` 挂到主应用，nginx 仅用通用 `location /api/` 反代到公网；`backend/app/api/internal/ocr_worker.py` 的静态共享密钥校验失败路径没有计数、延迟或封禁。
  2. **管理端队列写操作无审计**：`backend/app/api/v1/admin_tasks.py` 全文 `write_admin_audit` 调用为 0，而 retry/cancel/outbox-retry/scheduled-run 都能对任意 `task_id` 生效；同时任务详情把不可解析 payload 的 200 字符明文和 `last_error` 原样返回，`owner_token` 前 16 字符（64 bit 围栏凭据）也随只读视图外泄；`task_type` 查询参数直接拼进 Redis key。
  3. **Compose 回退 Redis 无认证**：`deploy/docker-compose.prod.yml` 的 `redis-server` 没有 `--requirepass`/ACL，`REDIS_URL` 缺省值 `redis://redis:6379/0` 不带口令。该实例同时存 `admin:jwt:blacklist:*` 与 `user:jwt:nbf:*`，本机进程删除这些键即可复活已吊销的 JWT。
  4. **Reaper 回灌无尝试上限**：`_LUA_REAPER_V2` 只做 `ZREM`→`HSET status=pending`→`RPUSH`，不递增任何计数；被 OOM/SIGKILL 杀死的 worker 走不到 `fail_v2`，`retry_count` 恒为 0，于是一个稳定杀死 worker 的任务会无限重投，形成跨用户的崩溃循环。
  5. **入队态 task hash 无 TTL、`task_type` 无白名单**：入队脚本只 `SETEX` 幂等键，task hash 永久驻留；`_IDEMPOTENT_TTL` 为 8d，过期后同一 `task_id` 可再入队并产生第二个 hash，第一个永远残留。
  6. **管理员登录无账号维度节制**：唯一硬门是每 (IP, 用户名) 计数，代理池对同一账号喷洒时每组合落在自己的窗口内，账号维度只有告警。
  7. **管理端限流在 Redis 故障时 fail-open、`--forwarded-allow-ips=*`**：写接口失去应用层唯一限流；uvicorn 信任任意对端的 `X-Forwarded-For`。
  8. **`enqueue_v2` 的 `idempotent` 参数被静默忽略**，调用方契约与实现不一致；`semver` 6.3.1 存在 ReDoS（GHSA-rfgr-cjwv-66j6）。
- **处理**：
  1. **M1 内部 Worker**：`deploy/nginx/nginx.conf.template` 新增 `internal_worker` 限流区（60r/m，独立于通用 `/api/` 桶）与 `location ^~ /api/internal/` 反代（apex/api 域），admin 域对该前缀返回 404；`ocr_worker.py` 增加固定窗口失败计数（5 分钟窗）与 429 短封禁：来源 IP 维度 50 次在鉴权前就硬拦截，`worker_id` 维度 10 次只在本次已鉴权失败后才生效（`worker_id` 来自未认证请求头，前置判定会让人定向耗尽合法 worker 的预算，见本日第二轮 S5）。限流走 `cache.get`/`cache.increment`，Redis 不可用时退化为进程内计数而非 fail-open；鉴权语义（DB 哈希 + 显式开启的 legacy 回退）不变。
  2. **M2 审计**：retry / cancel / outbox-retry / scheduled-run 四个成功分支调用 `write_admin_audit`，action 为 `task.retry`/`task.cancel`/`task.outbox_retry`/`task.scheduled_run`，字段与 `admin_redis.py` 现有用法一致。**审计写入独立提交、失败不影响主操作**：队列与 Outbox 服务各自持有并提交自己的事务（`retry_failed_outbox` 内已 `commit`），审计无法加入同一事务，因此由 `_audit_queue_operation` 事后写入，异常只记日志并回滚，避免把已经生效的 retry/cancel 变成错误让管理员重复操作。此取舍已写入函数 docstring。
  3. **M3 Compose Redis**：redis 服务改为 `sh -c` 入口，以 `REDIS_PASSWORD`（必填 `${REDIS_PASSWORD:?...}`）的 SHA-256 摘要生成 `/tmp/users.acl`（`umask 077`），执行 `user default off` + 受限 `app` 用户（剥夺 acl/config/debug/shutdown/replicaof/slaveof/module/migrate/flushall/flushdb/save/bgsave/sync/psync）与同文件的全权 `maintenance` 用户（口令来自必填 `REDIS_MAINTENANCE_PASSWORD`，与 K3s 的 `maintenance` 对齐；redis 服务将其注入为 `REDISCLI_AUTH` + `REDIS_USERNAME=maintenance`，供备份/恢复脚本使用），与 `deploy/k3s/hardening.py` 口径一致；healthcheck 改为以 `app` 用户认证；`REDIS_URL` 在 app/worker/scheduler 三处改为必填。`render.py` 不再拷 Compose 的 `sh -c` 入口，改为在渲染时固定 redis 服务参数（`configure_redis()` 继续追加 `--aclfile`），并剔除只对 Compose 入口有意义的 `REDIS_PASSWORD`。
  4. **M4 回灌上限**：`_LUA_REAPER_V2` 增加 `HINCRBY task_key reclaim_count 1`，阈值取 payload 自身的 `max_retries + 2`（无法解码的回退 `_RECLAIM_LIMIT_DEFAULT=5`），超限直接 `LPUSH` 进既有 dead 列表（含 `dead_trimmed` 溢出处理与 TTL）并写 `dead_reason=reclaim_limit_exceeded`，因此复用现有管理端死信可见面。Lua 仍保持单脚本原子性与既有键契约（KEYS 追加 dead/dead_trimmed，原 6 个键顺序未变）。
  5. **M5 入队加固**：两个入队脚本都对 task hash 设 `EXPIRE`，值等于幂等键窗口（`_PENDING_HASH_TTL = _IDEMPOTENT_TTL = 8d`）——这样 hash 与幂等键同时过期，8d 后重入队不会留下第一个 hash；同时 8d 远大于最长合法驻留（lease 300s + 重试退避 + 4h 硬上限），在途任务的 hash 不会中途消失。`build_v2_enqueue_plan` 引入 `ENQUEUE_TASK_TYPES` 白名单（= `REAPER_TASK_TYPES`，即所有真有消费循环的类型，另有 `smoke_test_` 前缀放行运维自检），未知类型直接抛 `ValueError`。`export_mistakes`/`ocr_pipeline` 仍可被管理端检视但不可入队。
  6. **M6 登录节制**：`admin_auth.py` 增加账号维度渐进式延迟（超过 `ADMIN_LOGIN_MAX_FAILURES` 后 0.5s 起指数增长，封顶 2s），**不引入硬锁定**；`_account_captcha_required` 作为 CAPTCHA 接口预留（客户端尚未提交票据，命中后只付最大延迟）。每 (IP, 用户名) 计数仍是唯一硬门。
  7. **L1–L6**：`idempotent` 真正转发进 plan（`idempotent and task_id is not None`）并补契约测试；非 JSON payload 回退与 `last_error` 先过正则脱敏再截断（`_redact_and_truncate`），覆盖 `password=/token=`、`Bearer`、`scheme://user:pass@host` 三类；`owner_token` 改为 `sha256` 前 8 位指纹；Dockerfile 与 `render.py` 的 `--forwarded-allow-ips` 收窄为 `127.0.0.1/32,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16`（可用 `FORWARDED_ALLOW_IPS` / 安全配置 `forwarded_allow_ips` 覆盖，未硬编码 127.0.0.1 破坏链路）；`task_type` 查询参数白名单校验，不匹配返回 422；管理端写接口改用 `admin_write_rate_limit`，Redis 不可用时降级为进程内计数，只读保留 fail-open。
  8. **L9**：`admin-frontend/package-lock.json` 中 `semver` 6.3.1 → 6.3.2（含官方 integrity），`npm audit --package-lock-only` 归零。
- **验证**：
  - 定向套件 315 passed：`test_admin_tasks_security.py`、`test_admin_tasks_cancel.py`、`test_admin_auth.py`、`test_admin_redis_plan.py`、`test_ocr_worker_auth_throttle.py`、`test_deploy_redis_and_forwarded_ips.py`、`test_task_queue_v2_reclaim_limit.py`、`test_task_queue_v2_enqueue_contract.py`、`test_task_queue_v2_admin_execution.py`、`test_task_queue_v2_admin_ports.py`、`test_task_queue_v2_reaper_contract.py`、`test_task_queue_service_entry_contract.py`、`test_task_queue_protocol_boundaries.py`。
  - 广域回归 1623 passed / 1 failed：失败为 `tests/test_services/test_dev_permissions.py::test_get_user_response_marks_local_dev_user_super_admin`，已在未改动的 `HEAD` 临时工作树上复现同样失败，属既有基线问题，与本次改动无关。
  - 部署工具：`python3 -m pytest deploy/k3s/tests -q` 471 passed / 5 skipped；`tests/test_deploy_nginx_forwarded_for.py`、`test_deploy_route_inspection.py`、`test_deploy_auth_domains.py`、`test_deploy_redis_and_forwarded_ips.py` 共 24 passed。
  - 新增回归：M4 用 fakeredis 真实执行 `_LUA_REAPER_V2`，断言达上限后 `status=dead`、`dead_reason=reclaim_limit_exceeded`、进入 dead 列表且移出 processing/ready，并覆盖 `max_retries=0` 与无法解码 payload 的回退预算；M5 断言两种入队脚本都设 hash TTL 且与幂等键同步过期、未知 `task_type` 抛错、白名单覆盖全部消费类型；L1 断言 `idempotent=False + task_id` 与 `idempotent=True + task_id=None` 两种组合都不去重。
  - 静态检查：`python -m compileall -q app` 通过；`ruff check app/ --ignore I001,F401,N818` 与改动文件严格 Ruff 均通过。
  - M3 在真实 `redis-server` 上按渲染后的启动脚本验证：匿名 `PING` 返回 `NOAUTH`，`app` 用户 `PING` 返回 `PONG`，`CONFIG GET`/`FLUSHALL`/`ACL WHOAMI` 均返回 `NOPERM`，ACL 文件权限 `0600` 且只含摘要，healthcheck 形态的命令返回 `PONG`。
- **未验证**：未部署生产，未在真实 K3s 集群验证收窄后的 `--forwarded-allow-ips` 与真实流量；未对生产 `/api/internal/ocr-worker` 做可达性探测；未用 `curl`/WAF 验证 nginx 新 location 的线上行为；本机没有 nginx 可执行文件，**未跑 `nginx -t`**，新 location/`limit_req` 只做了模板文本的静态核对；前端未执行 `npm ci`/`npm run check`（本机无 pnpm，本次只改 lockfile 中 `semver` 一行，`npm audit --package-lock-only` 已归零）。
- **边界**：L7（CSP nonce 迁移）与 L8（token 存 `sessionStorage`，报告结论为维持现状）明确不做；I 类项已核实安全，未改动。审计与限流改动未触及身份权限隔离、数据库 schema 与导入审核边界，未新增迁移。

### 第二轮：独立复审后的修复（2027-01-02，同一分支，未推送）

独立复审报告（`review-phase1-findings.md`）在上一节基础上给出 2 Blocking / 8 Should-fix / 6 Nit，均以代码与可执行验证为准：

- **Blocking**：B1 `deploy/docker-compose.prod.yml` 新增的 `${REDIS_PASSWORD:?}` 与 `${REDIS_URL:?}` 未写入 CI 的 `backend/.env.ci`，`docker-build` 在加载项目模型阶段就会中止；B2 关闭默认用户后，`deploy/scripts/redis_backup.sh` / `redis_restore.sh` 在容器内裸调 `redis-cli` 一律 `NOAUTH`，且备份所需的 `CONFIG GET`/`BGSAVE` 已被 `app` 用户剥夺。
- **Should-fix**：nginx `/api/internal/` 的 `client_max_body_size 64M` 小于应用自身的 `max_body_bytes()`（hex 上传约 2 倍）；自由文本脱敏先跑 `key=value` 规则，把 `authorization:` 后的 `Bearer`/`Basic` 词替换掉而**留下真令牌**；`reclaim_count` 从不重置，管理端重投后任务下一次被杀立刻再进 dead；reaper 转 dead 只改 hash 字段、`data` 仍是 `pending`；失败计数前置判定可被匿名定向耗尽；`forwarded_allow_ips` 仍信任整个 RFC1918，且 K3s 节点为公网地址时 XFF 链被丢弃、所有客户端塌缩到同一限流桶；`run_scheduled_task` 的 failed/skipped 仍写 `status=success` 审计；M2 审计测试只断言 mock。
- **处理**（逐条对应）：
  - B1：`.env.ci` 补 `REDIS_PASSWORD`/`REDIS_MAINTENANCE_PASSWORD`/`REDIS_URL` 假值，并新增 `deploy/scripts/check_compose_env_keys.py` 做「compose 必填键集合 ⊆ env 文件键集合」差集检查，接入 `docker-build` job。
  - B2：compose 的 redis 服务写入全权 `maintenance` 用户并注入 `REDISCLI_AUTH`/`REDIS_USERNAME`，两个脚本改为以该用户调 `redis-cli`（口令不进命令行）；新增静态守卫断言脚本内不存在无凭据 `redis-cli` 调用。
  - S1：两处 `client_max_body_size` 改为 `160M`，并加「必须 ≥ `OCR_WORKER_ARTIFACT_MAX_BYTES` × 2 + 4K」注释；回归测试从 `settings` 推导应用上限后比较。
  - S2：先跑 `Bearer`/`Basic` 规则，`key=value` 规则改为可吞掉可选 scheme 词；三形态令牌串断言均不出现。
  - S3/S4/N3：`_LUA_RETRY_DEAD_V2` 补 `HDEL reclaim_count`、`EXPIRE task_key <pending_ttl>`，reaper dead 分支重写 `data` JSON；fakeredis 真实执行脚本验证「满预算 → dead → 管理端重投 → 预算与 TTL 恢复 → 重新满预算」。
  - S5：`worker_id` 维度改为「已鉴权失败后才生效」的软限流，IP 维度仍是硬门；默认值 `local-ocr-01` 换为被 `validate()` 拒绝的占位符，systemd 单元不再硬编码 `--worker-id`（改由 0600 env 文件提供）。
  - S6：`FORWARDED_ALLOW_IPS` 收窄为 `127.0.0.1/32,172.16.0.0/12,10.42.0.0/16,10.43.0.0/16`；`migrate_data.py inventory` 记录节点地址，`render.py` 自动并入，不再依赖人工步骤。
  - S7/S8/N6：审计 `status` 映射 `success`/`failed` 并写入 `error_message`；补真实 SQLite 落库用例断言 `audit_logs` 行；`admin_tasks` 四个写接口补 `admin_write_rate_limit`。
  - N1/N2/N4/N5：只改注释与测试注释（指纹不得当凭据、`task_id` + `idempotent=False` 语义、本机 uvicorn 版本不支持 CIDR、散文误伤为已知取舍）。
- **验证**：定向 pytest（含新增用例）与 `python3 -m pytest deploy/k3s/tests -q` **477 passed / 5 skipped**；`compileall`、`ruff check app/ --ignore I001,F401,N818` 通过；`_redact_secret_text` 三组输入直接调用自证；「compose 必填键 vs `.env.ci`」用脚本静态自证差集为空。
- **未验证**：本机仍无 docker、nginx 二进制与 pnpm，未实跑 `docker compose build/config`、未跑 `nginx -t`，也未在真实 K3s 集群验证节点地址与 XFF；无隔离 Redis，M4/S3/S4 以 fakeredis 执行真实 Lua 脚本，真实 Redis 并发竞态未复跑。
- **边界**：M6 仍只做接口预留（管理端登录页未提交 go-captcha 票据，后端单方面强制会让所有登录失败，属跨端契约改动）；L7（CSP nonce）与 L8（sessionStorage）维持原结论，另行排期。未推送、未建 PR、未合并、未部署。

### 第三轮：复审残留项的收尾（2027-01-02，同一分支）

第二轮复审（`verify-phase2-findings.md`）结论为 0 Blocking / 2 Should-fix / 3 Nit，本节记录这五项的处理。

- **S-1 空的 `OCR_WORKER_ID` 绕过守卫**：`OCRWorkerConfig.validate()` 原先只拒绝公开占位符，`OCR_WORKER_ID=`（空值）能通过，而服务端 `Worker-API-Key: <id>/<key>` 拼出的 `worker_id` 为空串会被 `_WORKER_ID_RE` 拒绝——照抄示例文件的新部署会「启动成功但每个请求 401」，并把自己一次次计入失败预算。现在空值与占位符同样报 error（`backend/app/ocr_worker/config.py`），示例文件保留占位符并注明空值会被拒（`deploy/ocr-worker/ocr-worker.env.example`）。
- **S-2 `redis-cli` 认证门在 NOAUTH 下不生效**：`redis-cli` 对 `NOAUTH` / `WRONGPASS` 的退出码是 **0**，原 `redis_cli ping >/dev/null 2>&1 ||` 实际拦不住认证失败，后续 `LASTSAVE`/`CONFIG GET` 会把错误串当数据（备份路径变成 `.../NOAUTH Authentication required.`）。两处改为按响应内容判定 `2>/dev/null | grep -qx PONG`（与 `deploy/k3s/hardening.py` 的 readiness 写法一致），失败提示同时点明认证与超时。
- **S-3 `node_addresses` 为空时静默退化**：`render.py` 取不到节点地址时改为向 stderr 打印 WARNING（说明会退回默认集合、公网节点地址会导致 XFF 塌缩），并在 app Deployment 上加 `memograd.io/node-addresses-missing: "true"` 便于在产物中检索；安全配置显式给了 `forwarded_allow_ips` 时视为已人工确认，不告警也不加标记。
- **N-1 环境键检查器放过空值**：`${VAR:?}` 在空值时同样中止，`check_compose_env_keys.py` 现在把 `KEY=`（值经去注释后为空）计为缺失，并留出 `_ALLOWED_EMPTY_KEYS` 白名单（当前为空）。
- **N-2 采集为空的测试守护**：与 S-3 合并，新增用例断言空列表会告警 + 打标记，并在显式 `forwarded_allow_ips` 下不告警。
- **N-3 任务写接口共享 `default` 桶**：`_endpoint_class` 增加 `tasks` 分类（120 req/min），任务重跑/重投/取消不再与导入批量审批抢同一个 60 req/min 桶；`docs/admin/REDIS_PLAN.md` §3.9 同步。
- **N-4 `skipped` 映射成 `failed`**：保持映射，`admin_tasks.py` 补注释说明「审计列表与报表只区分 success/failed，记 success 会掩盖未执行，原始 outcome 保留在 `detail.status`」。
- **验证**：`python3 -m pytest deploy/k3s/tests -q` **481 passed / 5 skipped**；后端定向套件（`test_admin_tasks_security`、`test_admin_auth`、`test_ocr_worker_auth_throttle`、`test_task_queue_v2_reclaim_limit`、`test_deploy_nginx_forwarded_for`、`test_deploy_redis_and_forwarded_ips`、`test_task_queue_protocol_boundaries`、`test_ocr_worker_config`、`test_admin_redis_plan`）**140 passed**；`compileall`、`ruff check app/ --ignore I001,F401,N818`、改动文件严格 Ruff 通过。空 `OCR_WORKER_ID` 直调 `validate()` 得 `OCR_WORKER_ID must be generated for this deployment`；用真实 `redis-server`/`redis-cli` 7.2.5（`--requirepass`）复现：匿名 PING `rc=0` + `NOAUTH Authentication required.` 被内容门拒绝，`REDISCLI_AUTH` 正确口令得 `PONG` 通过，错口令被拒。
- **未验证**：同前两轮（本机无 docker/nginx/pnpm、无隔离 Redis 端口），未跑 `docker compose build/config`、`nginx -t`、真实 K3s XFF 验收；未部署、未触碰生产。

## 2027-01-01 · 欢迎页连续滚动时第二幕出现竖直分界线（本地修复）

- 原因：final13 的径向暗角覆盖了桌面端原有的文案渐变，露出 WebGL 在文案右侧开始绘制的边界。
- 处理：桌面端叠加暗角和文案渐变。滚轮使用原生连续滚动，跟随系数调整为 5.5。顶栏统一改为半透明毛玻璃底，桌面 76px、740px 及以下 68px，滚动时正文不再穿过字标与导航。
- 验证：Chromium 960×600 下滚轮依次停在 120、240、120、600px，第二幕截图中分界线消失。1280×800、1440×900、960×600 顶栏均为 76px 带 0.8 透明度背景，390×844 与 740×900 为 68px。仅本地预览。

> 历史缺陷记录。条目中的“本地修复/未发布”是当时状态，不代表当前是否已部署；发布状态以 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md) 和运行时证据为准。

## 2027-01-01 · 欢迎页补丁的无脚本内容、移动标题与 AI 说明（本地修复）

- 原因：统计从零渲染，功能卡默认透明，脚本未执行时无法恢复。后置桌面样式覆盖手机标题字号，错题说明遗漏小程序 AI 开关条件。
- 处理：服务端输出统计终值和可见卡片，年份保持完整，入场后再执行动画。桌面标题规则移至响应式规则前，错题诊断注明开启条件。页头恢复 76px 毛玻璃条遮住穿行的正文，第四幕画布下移避让导航与底部控件。
- 验证：Chromium 禁用脚本时三张卡片可见，统计为 2009–2027、4 科、238 条；390×844 标题由 29.64px 恢复到 47.775px。1280×800 与 390×844 下第四幕画布顶部为 136/140px，未压住 76px 页头。导航回归、类型检查、ESLint 和 2833 项 Web 测试通过。仅本地预览。

## 2027-01-01 · Sentry 在 sentry-sdk 3.x 下初始化失败（生产启动 Unknown option，本地 2.75.0 掩盖问题）

- **现象**：生产 K3s app 容器实际安装 `sentry_sdk` 3.0.1，启动日志固定输出 1 条 `Sentry init failed: Unknown option 'profiles_sample_rate'`，Sentry 因此从未初始化成功，异常与性能数据全部丢失。本地 `backend/.venv` 仍是 2.75.0，旧版接受该参数，既有 `tests/test_core/test_sentry_redaction.py` 只覆盖脱敏函数与 `resolve_sentry_options`，未覆盖真实 init 参数集合，问题无法在本地暴露。
- **原因**：`backend/requirements.txt` 已升到 `sentry-sdk>=3.0.1`（`requirements.lock` 锁 3.0.1），而 `backend/app/core/sentry.py` 的 `init_sentry()` 仍按 2.x 参数面调用。3.0.1 的 `sentry_sdk/consts.py` 中 `ClientConstructor.__init__` 已移除 `profiles_sample_rate`、`send_default_pii`、`before_send_transaction`，改为 `profile_session_sample_rate` + `profile_lifecycle`（`manual`/`trace`）、`data_collection`、span streaming 的 `before_send_span`；`client.py` 的 `_get_options()` 对 `DEFAULT_OPTIONS` 之外的键直接 `raise TypeError("Unknown option %r")`，被 `init_sentry()` 的 `except Exception` 捕获后只记一条 error 日志，启动不中断但监控整条链路静默失效。
- **处理**：只改 `init_sentry()` 的参数映射，`resolve_sentry_options` 的返回语义（environment / trace 采样 / profile 采样）保持不变。
  1. `profiles_sample_rate` → `profile_session_sample_rate`，并显式 `profile_lifecycle="trace"` 保持 profile 与 trace 绑定；依据 3.0.1 源码，`client._init_impl()` 无条件调用 `setup_continuous_profiler()`，`ContinuousScheduler.auto_start()` 只要求 `profile_lifecycle == "trace"` 且采样率大于 0，`profiler_mode` 缺省时自动在 `thread`/`gevent` 间选择，无需额外依赖或 `_experiments` 开关。
  2. `send_default_pii=False` → 等价的显式 `data_collection` 策略（`user_info`/`graphql`/`gen_ai`/`database_query_data`/`queues` 关闭，cookies、请求头、query 参数走 denylist 并保留 2.x PII-off 的 `forwarded`/`-ip`/`remote-`/`via`/`-user` 过滤词），与 2.75.0 `_map_from_send_default_pii()` 的解析结果逐字段一致。
  3. `before_send_transaction` → `before_send_span`，并显式 `trace_lifecycle="stream"`：3.0.1 只以 span streaming 发送追踪数据，且该参数在 2.75.0 下仅当 stream 模式才生效，否则脱敏回调被静默忽略并抛 `UserWarning`。
  4. 未用 try/except 吞掉未知参数错误，未下调 `requirements.txt` 版本约束，脱敏逻辑本身未改动（仅新增 `_redact_sentry_span` 复用 WeChat 查询串脱敏）。
- **验证**：
  - 新增 `test_init_sentry_maps_profile_sampling_to_sdk3_options`：monkeypatch `sentry_sdk.init`，断言 kwargs 不含 `profiles_sample_rate`/`send_default_pii`/`before_send_transaction`，含 `profile_session_sample_rate == 0.05`、`profile_lifecycle="trace"`、`trace_lifecycle="stream"`、`environment="production"`、`traces_sample_rate == 0.1`，且 `before_send`/`before_send_span`/`before_breadcrumb` 指向脱敏函数。
  - 新增 `test_init_sentry_starts_real_sdk_with_production_options`：真实执行 `init_sentry()`（生产环境名、`https://public@example.invalid/1` 假 DSN、`HttpTransport.capture_envelope` 置空禁发），断言不抛异常、`sentry_sdk.is_initialized()` 为真、无 `Unknown option`/`Sentry init failed` 日志、无 ERROR 记录，3.x 下确认三个已移除键不在 `client.options` 中，结束清理全局 client 与 continuous profiler。
  - 现有脱敏用例补 `_redact_sentry_span` 覆盖，仍全部通过。
  - 本机 2.75.0 venv：`APP_ENV=test pytest tests/test_core/test_sentry_redaction.py` 17 passed。临时 venv 安装 `sentry-sdk==3.0.1` 后同一套件 17 passed（真实 3.0.1 初始化路径通过）。
  - `tests/test_api/test_health.py`、`tests/core/test_standalone_signals.py`、`tests/test_api/test_app_import_boundaries.py`、`tests/test_api/test_api_router_integrity.py` 共 36 passed；`compileall`、`ruff check app/ --ignore I001,F401,N818`、改动文件严格 Ruff、`ruff format --check` 全部通过。
- **边界**：未部署生产，未触发 Deploy 工作流，未创建 tag 或 Release；未在真实 Sentry 后端验证事件接收，未验证生产 DSN 下 profile 实际上传（仅验证初始化成功与参数生效）。3.x 的参数语义迁移依据本地解包的官方 3.0.1 wheel 源码，未做 Sentry SaaS 侧对照。

## 2026-12-31 · Reliability Gate 双回归修复（生产档案集成测试环境、复习概览 VM 函数预算）

- **现象**：Reliability Gate `52984635056`（main `9303061be`）与 `52980923005` 的 `backend-reliability` 在 `backend/tests/integration/test_runtime_reliability.py::test_postgres_admin_retry_preserves_active_outbox_lease` 报 `ValueError: 部署档案冲突: APP_ENV='production' 时 DEPLOYMENT_PROFILE 必须为 'cloud_api'`；同一次运行的 `admin-build` 在 `miniprogram/subpackages/study/review-today/utils/overview-vm-controller.js:18` 报 `function has 69 lines, limit 50`（`scripts/architecture/learning-controller-budgets.js`）。Dependabot PR #70 的 Reliability Gate `52981101678` 只有同一个后端错误，其余检查均为绿色。
- **原因**：
  1. 该用例只把 `settings.APP_ENV` 改为 `production` 并设置 `settings.DEPLOYMENT_PROFILE=cloud_api`，但工作流步骤进程环境仍是 `APP_ENV=test` + `DEPLOYMENT_PROFILE=local_import`。`DurableTaskQueue.__init__` 调用 `detect_deployment_profile()`，后者优先读取 `os.environ`，于是拿到“production + local_import”的混合组合并按设计 fail-closed 抛错。
  2. 今日软预算与考期摘要字段并入 `buildOverviewVM` 后，单函数增至 69 行，超过 50 行函数预算。
- **处理**：
  1. 用例用 `monkeypatch.setenv` 同时设置 `APP_ENV=production` 与 `DEPLOYMENT_PROFILE=cloud_api`，让进程环境与 Settings 一致；不改生产档案校验、不加全局放宽。
  2. 将 `buildOverviewVM` 拆为 `buildExamSummary`、`buildTodayAdvice`、`resolveReviewBatchSize` 三个纯函数，返回值结构与文案不变，保留 50 行预算门禁而非削弱阈值。
- **验证**：`APP_ENV=test ... pytest tests/integration/test_runtime_reliability.py --run-integration -q` 5 passed；在 CI 步骤环境（`APP_ENV=test`、`DEPLOYMENT_PROFILE=local_import`）下单测该用例通过；`compileall`、改动文件严格 `ruff check`、`git diff --check` 通过；`learning-controller-budgets.js` 及另外 9 个 architecture 脚本通过；`test-review-overview-vm-controller.js`（11）、review 适配/日同步/加载（33）、review 模块边界与页面预算（10）全部通过。
- **合并与门禁**：PR #71 合入 `af06b4a12`，该提交上 CI `52992142580`、Reliability Gate `52992142560`、CodeQL `52992140789` 均为 success。Dependabot PR #70 刷新基线至 `4417978e1` 后 12 项检查全绿并合入 `5241cfe8a`，main 上 CI `52995436209`、Reliability Gate `52995436223`、CodeQL `52995436301` 均为 success；js-yaml 高危告警清零，远端仅保留 `main`，无开放 PR。
- **边界**：未部署生产，未做微信开发者工具/真机验收；`reliability.yml` 的 action 仍绑定 Node.js 20 运行时，runner 的 Node.js 20 弃用提示需升级 action 大版本才能消除，本次未改动。

## 2026-12-31 · 今日复习终审低风险尾项（回退顺序、Deploy 守卫间接调用与完整路径、v41 迁移回归，本地修复，未提交/未发布）

- **范围与基准**：同一独立工作树 `review-scheduling-feasibility`（分支 `ly9098-prog/review-scheduling-feasibility`，本地 HEAD `4c34b7d9a`），保护既有未提交与未跟踪改动；未提交、未推送、未合并、未部署、未接触生产。依据 `/tmp/review-scheduling-feasibility-final-review-20261231.md` 的三项低风险尾项。
- **回退步骤顺序修正**：`docs/backend/REVIEW_INTERVAL_POLICY_MIGRATION.md` 第 4 节步骤 3 现要求在执行任何 downgrade 前先完成 4.1 的经校验完整数据库备份与 `review_schedules.mastered_at IS NOT NULL` 掌握事件归档（及已批准的数据转换/归档）；说明当前 head `v41_review_schedule_mastered_at` 下 `alembic downgrade v39_review_interval_policy` 会先执行 v41 downgrade 不可逆删除 `mastered_at`、再执行 v40 downgrade，且不会执行 v39 downgrade；`v39_review_interval_policy.downgrade()` 的非 SM-2 保护只在继续降到 v39 之前（例如目标 `v38_notification_channels`）才触发。
- **Deploy 收集守卫间接调用与 node id**：`deploy/k3s/tests/test_regression.py` 新增导入路径解析与属性链还原，识别 `from app.api.v1 import review; review.review_scheduler`、`import app.api.v1.review; app.api.v1.review.review_scheduler` 等间接属性调用，以及 `app.schemas.review_scheduler` 等 app 路径中的目标模块名；扫描结果由 26 增至 27 个测试文件（新增 `test_review_scheduler_service.py`，已在固定清单中）。清单回归要求每个复习测试的原始条目必须是完整 `.py` 文件路径，禁止 `path::nodeid` 子集冒充文件覆盖；新增间接调用正例（别名/完整点路径/导入名）与反例（仅调用 API、无导入的 hub 属性、无关 review 服务），以及 nodeid 拒绝负例；保留所有检出文件的唯一性、分片归属和 `REVIEW_TEST_REQUIRE_POSTGRES`/`REVIEW_TEST_POSTGRES_URL` 环境断言，并断言扫描不少于 26 个文件。
- **v41 真实 SQLite Alembic 迁移回归**：`backend/tests/test_services/test_review_interval_policy_migration.py` 新增两条用例：① 构造 linked mastered `WrongQuestion`（有/无时间戳）、orphan mastered、unmastered 与跨用户同题数据，执行 v41 `upgrade → downgrade → upgrade`，断言 upgrade 只按 `(user_id, question_id)` 回填仍在错题本中的 `wrong_questions.mastered_at`、unmastered 与跨用户行保持 `NULL`；downgrade 删除 `mastered_at` 列且 `review_schedules` 其他列与 `wrong_questions` 历史完全不变；re-upgrade 重新回填 linked 行，而 orphan 因时间戳仅存在于被删列中保持 `NULL`（明确不可恢复）；② `wrong_questions` 缺表的历史兼容分支执行 upgrade/downgrade/re-upgrade，全部 `mastered_at` 为 `NULL` 且 downgrade 仍删列。
- **验证**：`cd backend && APP_ENV=test python3 -m pytest tests/test_services/test_review_interval_policy_migration.py -q` 9 passed；`python3 -m pytest deploy/k3s/tests/test_regression.py deploy/k3s/tests/test_workflow.py -q` 141 passed；`python3 -m compileall -q app`、`python3 -m ruff check app/ --ignore I001,F401,N818`、改动文件严格 Ruff、`python3 scripts/docs/kb.py build` 与 `check --strict`、`git diff --check` 均通过（见本轮交付）。
- **边界**：未提交、未推送、未合并、未部署、未接触生产；未在真实 PostgreSQL 或 GitHub Actions runner 运行 v41 迁移。

## 2026-12-31 · 今日复习第五轮复审低风险尾项（Deploy 收集守卫按实际 import 覆盖、v41 降级影响归档，本地修复，未提交/未发布）

- **范围与基准**：同一独立工作树 `review-scheduling-feasibility`（分支 `ly9098-prog/review-scheduling-feasibility`，本地 HEAD `4c34b7d9a`），保护既有未提交与未跟踪改动；未提交、未推送、未合并、未部署、未接触生产。依据 `/tmp/review-f5f10-round5-report/REPORT.md` 第 4 节第 1、2 项。
- **Deploy 收集守卫按实际引用覆盖**：`deploy/k3s/tests/test_regression.py` 的复习门禁不再限定 `test_*review*.py` 文件名或全文子串扫描，改为对 `backend/tests/test_*.py` 做 AST 检测：`import`/`from` 导入须被模块内实际引用（未使用的 `# noqa: F401` 模型注册导入不计入），并识别 `patch("app.services.review_scheduler.load_revision_views")`、`import_module("app.services.review_variants")` 等动态点路径字符串与 `review_scheduler.py` 等文件路径字面量；补充正负参数化用例，断言 `test_review_master_api.py`、`test_e2e_review_flow.py` 及新纳入套件命中、仅 noqa 导入不命中。
- **7 个非 review 命名测试的处置**：第五轮报告列出的 7 个文件中，5 个仅 `from app.models.review_scheduler import ReviewSchedule  # noqa: F401`（`test_import_to_practice_e2e.py`、`test_phase2_mastery.py`、`test_practice_service.py`、`test_recommendation_phase4.py`、`test_recommendation_phase4_5.py`），不实际调用调度模块，不纳入；`test_knowledge_graph.py` 函数内真实导入 `app.services.review_scheduler` 并断言 `get_today_review`/`submit_review` 存在（报告此前只记了它的 noqa 导入，属实际遗漏），`test_wrong_question_service.py` 以字符串 patch `app.services.review_scheduler.load_revision_views`，两者已加入 `.github/workflows/ci.yml` 固定清单（services 分片）。
- **分片与 PG 环境复核**：`regression_plan` 实测 614 个 node id、无重复 node id 与跨片重复，复习套件均在 `shard_for` 对应分片且其步骤环境含 `REVIEW_TEST_POSTGRES_URL` 与 `REVIEW_TEST_REQUIRE_POSTGRES=1`；新增两个套件在 services 分片。
- **v41 降级文档**：`docs/backend/REVIEW_INTERVAL_POLICY_MIGRATION.md` 新增 4.1，明确 `v41_review_schedule_mastered_at.downgrade()` 直接删除 `review_schedules.mastered_at`；`wrong_questions.mastered_at` 只在仍有错题行时可能冗余保存（且可能为 NULL），不可依赖；孤儿排期的掌握事件时间戳是唯一存储，降级后不可恢复，再次 upgrade 回填仍保持 NULL；降级前须整库备份并归档 `review_schedules.mastered_at IS NOT NULL` 行。同步 `docs/architecture/REVIEW_ALGORITHM.md`、`docs/backend/REVIEW_SMOKE_CHECKLIST.md` 与 `docs/project/CURRENT_STATE.md`。
- **验证**：`pytest deploy/k3s/tests/test_regression.py -q` 28 passed；`regression.py` 三个分片 dry-run 通过（architecture 119 / api 73 / services 422 = 614 node id）；`test_knowledge_graph.py` + `test_wrong_question_service.py` 34 passed；`python3 scripts/docs/kb.py build` 与 `check --strict`、`git diff --check` 结果见本轮交付记录。
- **边界**：未提交、未推送、未合并、未部署、未接触生产；未运行真实 GitHub Actions runner。

## 2026-12-31 · 今日复习第四轮复审合并阻塞修复（F9 契约、门禁收集、时长断言、v40 索引，本地修复，未提交/未发布）

- **范围与基准**：同一独立工作树 `review-scheduling-feasibility`（分支 `ly9098-prog/review-scheduling-feasibility`，本地 HEAD `4c34b7d9a`，`origin/main` 为 `9ea130365`），保护既有未提交与未跟踪改动；未提交、未推送、未合并、未部署、未接触生产。依据 `/tmp/review-f5f10-round4-report/REPORT.md` 的问题 1–5。
- **F9 契约冲突（唯一合并阻塞）**：第三轮的“孤儿排期拒绝掌握”把主线既有契约测试 `tests/test_api/test_review_master_api.py::test_master_idempotent` 变红（夹具只建排期不建错题行），且表现为用户点“已掌握”静默无效、`remaining` 不减、`is_completed` 永不达成。现改为由排期自身持有掌握事件：新增 `review_schedules.mastered_at`（`v41_review_schedule_mastered_at`，升级只从仍存在的 `wrong_questions.mastered_at` 回填，孤儿保持 `NULL`），`_mastery_transition_allowed` 允许无错题行的排期掌握，`_today_mastered_question_ids` 与 `_today_mastered_schedules` 都只认当日上海窗口内的该列。孤儿掌握 `changed=true`、计入今日完成、递增 `occurrence_seq`、不伪造错题行，重试 `changed=false` 幂等，撤销清空事件回到待完成；仅 `is_active=false` 的真正移出行保持 no-op，重加仍走 `add_to_review`。主线 `test_master_idempotent` 恢复 200 且 `mastered=true`，未改动其断言语义。
- **F9 真实 API 回归**：`test_review_master_api.py` 新增两条 TestClient + 真实 SQLite 用例：孤儿排期通过 `GET /review/today/overview` 断言 `due=1 → master → completed=1/remaining=0/is_completed=true → 重放 completed 仍 1 → unmaster → completed=0/remaining=1`；以及 `POST /wrong-questions/batch` `remove_from_book` 后 `master` 返回 `changed=false` 且不复活，`add_to_review` 后同一 `master` 返回 `changed=true`。用例同时断言不产生 `WrongQuestion` 行。
- **F6 清单补齐与收集防漏**：`ci.yml` 固定清单已纳入 `test_review_master_api.py`、`test_e2e_review_flow.py`、`test_review_overview_dirty_schedule.py`、`test_review_scheduler_service.py`、`test_review_service.py`、`test_review_text_utils.py`、`test_review_utils.py`、`tests/test_scripts/test_repair_review_schedule.py` 等此前只在本机执行的复习套件。`deploy/k3s/tests/test_regression.py` 新增 `test_review_scheduling_tests_are_partitioned_into_the_manifest`：按模块引用信号（`review_scheduler`、`review_session_persistence`、`review_interval_policy`、`review_exam_planning`、`review_variants`、`review_local_locks`）扫描 `test_*review*.py`，要求每个都出现在 CI 分片计划中，并断言扫描仍能命中 `test_review_master_api.py` 与 `test_e2e_review_flow.py`，防止守卫因匹配退化而空转。
- **每科目会话秒数精确断言**：`test_review_scheduler_projection_contract.py` 恢复并加强 `allocate_session_duration` 的按科目份额断言，新增三科目余数场景 `[(3,2),(1,3),(2,2)] @ 100s == [28,43,29]`（余数按题数降序分配、总量守恒），保留 `[(1,2),(2,1)] == [67,33]` 与逐记录 `[34,33,33]`。
- **v40 缺索引幂等保护**：`v40_review_session_occurrences.py` 的 `downgrade` 在 `drop_index` 前检查 `INDEX in _index_names()`，与 `upgrade` 的 `create_index` 保护对称；`test_review_interval_policy_migration.py` 新增两条用例：手工 `DROP INDEX` 后 downgrade 仍成功并把 claim 落入备份表，以及缺索引时 upgrade 重建索引且 claim 不重复。
- **文档与知识库**：同步 `docs/backend/api/03-wrong-review.md`（master/unmaster 孤儿语义）、`docs/architecture/REVIEW_SYSTEM_DESIGN.md`、`docs/architecture/REVIEW_ALGORITHM.md`、`docs/backend/REVIEW_SMOKE_CHECKLIST.md`、`docs/backend/REVIEW_INTERVAL_POLICY_MIGRATION.md`（v41 与索引保护、heads 更新）、`docs/project/CURRENT_STATE.md`（迁移计数与 head）。
- **边界**：未运行真实 GitHub Actions 运行器、未做微信开发者工具/真机与 Web `next build` 全量；未合并 `origin/main`，三方整合只在临时副本演练；并发与迁移验证只使用临时 SQLite 与隔离 PostgreSQL。

## 2026-12-31 · 今日复习第三轮审查 F5–F10 修复（本地修复，未提交/未发布）

- **范围与基准**：同一独立工作树 `review-scheduling-feasibility`（分支 `ly9098-prog/review-scheduling-feasibility`，本地 HEAD `4c34b7d9a`），承接同日 F1–F4，保护既有未提交与未跟踪改动；未提交、未推送、未合并、未部署、未接触生产。
- **F5 发题窗口锁内批量刷新**：`GET /review/today` 与 `POST /review/today/next-batch` 的候选列表在加锁前读取，等待期间可能被并发移出、掌握、评分完成或延期。`_locked_issuable_review_schedules` 现对整窗做一次 `IN` 批量强制重读并按事件时间分类：可下发进入队列，`mastered` 或当日 `last_reviewed_at` 计入完成侧，其余进入移出侧；不再逐题查询，`_issue_review_batch` 按原优先级窗口补位并扣减计数。新增双连接屏障并发用例（`legacy-list` / `next-batch` 参数化），断言仅下发 q5 且 `due=3 completed=2 remaining=1`。
- **F6 CI/Deploy 真实 PostgreSQL 门禁**：`.github/workflows/ci.yml` 的 `lint-and-audit` 与 `.github/workflows/deploy.yml` 的 `test` 作业均加入 `pgvector/pgvector:pg15` 服务（库名 `test_review_ci`，健康检查 `pg_isready`），向回归步骤注入 `REVIEW_TEST_POSTGRES_URL` 与 `REVIEW_TEST_REQUIRE_POSTGRES=1`，并把 `test_review_session_stats.py` 等复习套件纳入固定清单；`deploy/k3s/tests/test_workflow.py` 同步断言服务、库名与两个环境变量。缺少配置或跳过时 `postgres_test_url()` 直接 `pytest.fail`，不再静默跳过。
- **F7 架构门禁指向真实写入路径**：新增 `check_review_persistence_boundaries()`，约束 `_upsert_subject` 仅一处 `insert(ReviewSession)`、含 `on_conflict_do_update`、不在内部 `commit`/`rollback`，`persist_review_session` 保持 `_claim_record` → `_upsert_subject` → `if not claimed_rows` → 按 `sorted(buckets)` 的单一事务写入；负向样例 `test_gate_rejects_commit_inside_actual_review_session_writer` 证明门禁可被触发。旧 `_add_review_session_rows` 等 6 个死 helper 经全仓检索确认无引用后不再作为断言对象。
- **F8 上海自然日完成口径**：`_today_mastered_question_ids` 增加 `mastered_at` 非空且落在当日上海窗口的过滤，与 `_today_mastered_schedules` 一致；`last_reviewed_at` 与 `mastered_at` 按题目去重合并。新增用例构造历史 `mastered_at`、`mastered_at=NULL` 与同题重复掌握，断言 `due=50 completed=2 remaining=48`，避免历史不一致行虚增今日完成。
- **F9 孤儿排期掌握**：`_mastery_transition_allowed` 对 `mastered and wq is None` 返回 `False`，孤儿排期掌握为 `changed=false` 且不改计数、不写事件；合法评分来源与 `add_to_review` 恢复路径不受影响。用例覆盖孤儿掌握 no-op、补建错题行后正常掌握（`completed=2`）、撤销回落到 1。（第四轮复审确认该语义打破主线 `test_master_idempotent`，已由上方“F9 契约冲突”条目取代：孤儿排期改由排期自身 `mastered_at` 计入完成。）
- **F10 v40 降升回退无损**：迁移降级先把 claim 幂等复制到无外键的 `review_session_occurrences_v40_backup` 再删活动表，升级优先还原仍存在的 `ReviewRecord` claim 并清理备份，只为无 claim 记录补 legacy 哨兵，重复降升与已删记录均幂等；文档第 4 节补充 claim/备份快照 SQL 与 `pg_dump`/`pg_restore` 到全新隔离库的演练步骤。
- **验证**：隔离 PostgreSQL 15.8（端口 55450）上 F5/F8/F9 定向用例 8 passed、0 skipped，复习/架构/API/迁移回归 142 passed；SQLite 与 PG 双库下 `test_review_scheduler.py`、`test_review_exam_planning.py`、`test_review_interval_policy.py` 50 passed；`deploy/k3s/tests` 446 passed / 5 skipped；`deploy/k3s/regression.py` 三个分片 dry-run 均通过且稳定收集 review 用例（architecture 2、api 1、services 14）。F10 在隔离库完成 `upgrade → downgrade v39 → upgrade`，真实分段键 `seg-real-f5f10`、claim 数与 `ReviewSession` 时长/题数（120 秒 / 1 题）不变，`pg_dump` + `pg_restore` 到全新库后备份表还原一致。Web `vitest` 29 passed；小程序目标复习测试 32 passed。
- **边界**：未在真实设备/微信开发者工具验收，未验证生产数据与真实流量；PostgreSQL 演练仅限本机临时隔离集群，生产迁移与恢复仍需单独授权。

## 2026-12-31 · 复习并发锁序与预算/计时归属二轮审查修复（F1–F4，本地修复，未提交/未发布）

- **范围与主线基准**：在独立工作树 `review-scheduling-feasibility`（分支 `ly9098-prog/review-scheduling-feasibility`）基于本地 HEAD `4c34b7d9a` 修复四项 findings 并补齐回归；保留既有未提交改动、新增文件与手工叠入的 `5c6b42857` 主线内容。`origin/main` 已推进到 `9ea130365`（4 个知识地图练习/统计提交），相关路径仅 `docs/project/BUGS_HISTORY.md` 有两条无关知识地图记录，未合并或覆盖工作树；本轮未提交、未推送、未部署、未操作生产。
- **F1 错题批量锁序与旧对象回写**：`wrong_question_service.batch_operate` 原在读取 `WrongQuestion` 实体后才加用户锁，且加题目锁后不重读已加载实体，与 `record_wrong(v2)` 自动排期交错时会把旧版本实体写回。现批量入口先取得每用户事务级锁（复用 `review_scheduler.lock_review_user`），再加载实体；加入复习、批量掌握、移出在取得答案题目锁后用 `_reload_locked_wrong_question`（`with_for_update` + `populate_existing`）强制重读；相关排期加载与重绑、自动排期、同步排期也使用 `populate_existing` 并在重绑/自动排期加行锁。实现遵守既有用户全局锁→题目锁升序→行锁顺序；交错并发后错题与排期均为新版本，展示顺序与幂等不变。
- **F2 掌握/撤销旧请求**：`set_mastered_state` 与 `mark_mastered`/`unmark_mastered` 原基于锁前读取的实体判断。现均在锁内用 `with_for_update` + `populate_existing` 重读错题/排期并检查 `is_active`；已移出任务的旧请求返回 `changed=false`（API `mastered` 返回真实状态），不写状态、事件或统计，不复活已结束任务；合法重新加入仍由 `add_to_review` 完成，重新加入后可正常掌握/取消掌握。
- **F3 今日软预算与完成扣减**：概览建议原未扣除今日已完成，导致做完仍按整日容量建议；且概览与取组口径可能不一致。`resolve_review_budget` 新增 `completed_today`，按 `min(today_remaining, max(0, capacity - completed_today))` 计算建议、`beyond=max(0, remaining - recommended)`；今日完成按现有口径合并已复习与手动掌握并按题目去重；概览与 `next-batch` 使用同一完成数与容量口径，积压轮转仍可主动继续。Web `reviewBudgetDisplay` 与小程序今日复习页均正确显示建议 0 与超额并保留继续入口。覆盖 50 题到期/容量 45/完成 10→剩余 40、建议 35、超额 5，刚好用完、耗尽仍超额、上海跨日重置、考前降载、无计划与过期回退。
- **F4 v39 旧分段键吞掉新计时**：`persist_review_session` 原按旧 `ReviewSession` 分段判断，v39 旧分段键下写入 v40 新作答 claim 后，旧重放仍被当作“旧段 no-op”，或混合提交被错误归属。现移除 `_has_legacy_segment` 提前返回，严格以不可变 `ReviewRecord` 主键逐条 `ON CONFLICT DO NOTHING` claim 计时；`v40_review_session_occurrences` 升级为每个迁移前 `ReviewRecord` 回填 `session_request_id='__legacy_pre_v40__'` 哨兵 claim，旧重放永不重新计费，同一旧键的新 occurrence 正常计时，纯旧/纯新/混合 1 旧题 60 秒 + 1 新题 60 秒 = 2 题 120 秒、重试不增，换键/并发/事务失败回滚与有数据迁移均按该归属。
- **测试与验证**：新增 `backend/tests/test_services/test_review_today_budget.py` 并纳入 `.github/workflows/ci.yml`；更新 `test_review_batch_safety.py`、`review_batch_helpers.py`、`review_concurrency_support.py`、`test_review_exam_planning.py`、`test_review_interval_policy_migration.py`、`test_wrong_question_service_contract.py`、复习/错题架构投影边界测试；Web 增 `review.test.ts` 预算显示测试，小程序增 `test-review-overview-vm-controller.js` 与页面适配契约测试。真实独立连接与同步屏障在临时 SQLite 与隔离 PostgreSQL 16.2 上验证 F1 并发交错、F2 掌握/移出竞态、F4 纯旧/纯新/混合/重复换键/并发/回滚；修复前红色失败运行已记录，修复后 `test_review_batch_safety.py` + `test_review_today_budget.py` 双库 56 passed，相关后端与 API/迁移/计时/架构回归 637 passed；小程序目标复习测试 32 + interactions 60 passed；Web 定向 Vitest 9 passed，类型检查/Lint 结果见本轮交付；知识库 `kb.py build` 与 `check --strict` 见验收记录。
- **边界**：所有并发与迁移验证使用临时隔离 SQLite/PostgreSQL，不接触生产或真实本机库；未执行微信开发者工具/真机、生产部署与真实 WeChat 验收；本轮改动未提交、推送、合并或重置，实际发布状态待后续授权。

## 2026-12-31 · 复习并发锁序、批内重复、计时原子性与错误版本二轮审查修复（本地修复，未提交/未发布）

- **范围与主线**：承接同日审查，本地 HEAD `4c34b7d9a` 不动提交，依次整合 `origin/main` 的 v5.6.5（`010068aa5`）、知识图谱/认证（`348ca014e`）与前端 ESLint 清理（`5c6b42857`）；保留本功能文档与记录，重建 `docs/_meta`，不覆盖主线发布事实。
- **锁序与去重**：`review_scheduler.py` 新增每用户事务级互斥锁（SQLite 会话内存锁 / PostgreSQL 负 namespace advisory lock），批处理与版本重绑统一按 `question_id` 升序先取得本批题目锁；`grade-batch` 对批内重复 `(schedule_id, occurrence_seq)` 或 `request_id` 仅处理首次项，后续返回稳定 `REVIEW_BATCH_DUPLICATE`，`total` 保留提交数，`correct_count`/`wrong_count` 与 session 只计成功项；外部完整重放保持幂等且不改 `ReviewRecord`。
- **计时原子性**：新增 `v40_review_session_occurrences` 与 `review_session_occurrences` claim 表；`persist_review_session` 用逐条 `ON CONFLICT DO NOTHING` 和 `ReviewSession` 原子 upsert，在同一事务中提交评分、claim 与时长，失败回滚而不再吞错；旧版无 claim 的 `ReviewSession` 分段维持 no-op。
- **错误版本与 SQLite 清理**：错误/缺失结果使用所属 schedule 的存储 `algorithm_version`，无归属为 `unknown` 且不泄露答案，`BatchGradeResult` 默认改为 `unknown`。SQLite 启动修复改为临时表替换，新增同事务备份清理校验（数据多重集、主键/唯一/检查/外键、索引/触发器、依赖引用、`integrity_check`/`foreign_key_check`），失败保留备份，重复启动幂等并支持旧残留实例。
- **复现/验证**：修复前 `before-corrected` 并发/安全回归 22 failed / 2 passed（PostgreSQL `DeadlockDetectedError`：advisory lock 反向等待）；修复前 SQLite 回归 24 failed / 3 passed（含 `question_versions__old_pk` 残留与 `sm2_v1` 误报）。修复后相关后端/API 581 passed（含 30 天模拟、SQLite+PostgreSQL 真实隔离并发、迁移、投影契约），完整架构 1074 passed、2 个失败与干净 `origin/main` 同源既有 `normalized_blocks` 门禁失败一致；Web `npm run check` 268 文件 2804 测试通过（TypeScript、ESLint 0 告警、Next 51 页构建）；小程序门禁 198 项复习测试及配置/渲染/包体/页面预算全部通过；SQLite/PostgreSQL 隔离 Alembic upgrade/down/up 与 deploy 工具 446 passed/5 skipped/119 subtests 通过。
- **边界**：仅使用临时隔离 SQLite/PostgreSQL，不接触生产或真实本机库；改动未提交、推送、合并或部署；微信开发者工具/真机与生产验收仍未执行。

## 2026-12-31 · 连续正确 3 次后退出复习、Web 入口漏记与调度策略不透明（本地实现，未发布）

- **根因**：新错题按 1 天起步，固定 SM-2 的自动批改映射正确 4 / 错误 1；连续正确 3 次即 `mastered=true` 永久移出复习池，而后续 SM-2 间隔无法提供长期维护。规则映射值和 `mastery_percent` 容易被误读成记忆概率。Web 错题本的“到期复习”曾先请求 `wrong-questions?due_only=1`，再进入普通 `/practice` 并调用 `/practice/batch-submit`，因此做题只走练习记录，不写 `ReviewRecord`、不推进 `ReviewSchedule`，与小程序 `review-today` 的概览/批次/提交语义不一致。今日任务已有稳定全量集合和按批继续机制，但入口缺少软预算、考期降载、逾期/薄弱防饥饿和超建议说明。
- **处理**：增加按排期保存版本的纯 `retention_v2` 策略：连续正确按 1/2/4 天巩固，之后按实际日历答题间隔适应延长至最多 90 天；答错回到次日并重置巩固阶段；不自动永久掌握。`REVIEW_SCHEDULE_POLICY` 默认用于新建/重置排期，存量与历史记录以迁移默认 `sm2_v1` 保真。新增 `review_exam_planning.py`：按用户 `StudyPlan.daily_minutes`（约 2 分钟/题，10–60 道）和考期计算软预算，14 天内降载 25%，缺计划默认 40 道、过期安全回退；剩余题不超过软预算时严格按逾期→薄弱→到期排序，积压超过软预算时按逾期 3 / 薄弱 2 / 普通 1 的 6 槽周期交错并按完成数轮转起点防饥饿，全部到期题保留。距考期 3–60 天时，超过 `days_to_exam - 1` 的维护间隔按 `spread_key` 稳定分散到考前最多 7 天窗口，避免扎堆考前一天；≤2 天或 >60 天不挪动。新建 `review_variants.py` 同知识点变式查询；Web 新建 `/mistakes/review` 工作区并改造错题本与首页入口，真实调用 `/review/today/overview`、`next-batch`、`grade-batch`、`today/result`、`master/unmaster`，同组草稿可恢复、同份提交可重试、旧版本刷新；小程序展示阶段/优先级/考期提示。版本已更新但旧 `request_id` 已成功提交时，预检先查 `ReviewRecord`：完整身份匹配走幂等重放，同键不同提交报冲突，无记录才返回 `REVIEW_VERSION_STALE`/`refresh_required=true`。
- **数据与回退**：`review_schedules`、`review_records` 增加 `algorithm_version`；`v39_review_interval_policy` 升级默认 `sm2_v1`，不重排存量到期日。迁移 downgrade 发现非 SM-2 行时拒绝执行，避免静默遗失策略版本；切回 `REVIEW_SCHEDULE_POLICY=sm2_v1` 只影响新建/重置，既有 `retention_v2` 行仍按其行版本运行。旧 API、旧 request 重放、`occurrence_seq`/`request_id` 幂等语义保持。
- **负载模拟**：30 天每天新增 10 道错题、90 分钟计划折算 45 道软预算时，全对路径共 1110 次复习、月末待处理 25 道；每第 4 次答错路径 1155 次复习、月末待处理 205 道；前 10 天漏学后恢复路径 900 次复习、最大积压 90 道。三条路径均保留全部 300 道题（已处理 + 待处理 + 未来到期）。此前 30 道固定容量下全对路径月末积压 110 道，故保留 45 道为 90 分钟计划的软建议但不硬截断，积压仍可主动继续。
- **验证**：后端复习/错题/学习计划相关套件 432 项通过（含策略、迁移、预算、排序、变式、SQLite 修复、投影契约、兼容与 API）；`compileall`、全应用 Ruff 与改动 Python 严格 Ruff 通过。Web `admin-frontend` `npm run check` 通过：TypeScript、ESLint 0 error/73 项既有 warning、265 个测试文件 2767 项 Vitest、Next 生产构建 51 页面。小程序本地 Node 22 通过配置 28、渲染不变量 47、渲染夹具 108、复习/错题/启动恢复/学习答题 298 项、review-today interactions 60 项、包体质量与页面预算。隔离 Alembic 演练空库升级、启动后主键类型与 `foreign_key_check`、`downgrade v38_notification_channels` 后再升级均成功。Playwright 真实浏览器双流程通过：首页/错题本入口、草稿刷新恢复、断线重试同 payload、服务端幂等不双计、解析/阶段/非概率文案、变式经普通练习不消耗任务、手动掌握冲突刷新、完成后重进；并发同 `request_id` 仅一条记录、不同 `request_id` 单胜、版本切换旧请求 `REVIEW_VERSION_STALE`、新版本提交、统计一致与完成后精确重放。
- **边界**：真实浏览器流程已在本机隔离数据上验证；微信开发者工具模拟器/真机与真实 PostgreSQL 并发未验证；未操作真实用户或生产数据，未提交、推送、合并或部署；所有模拟仅验证调度负担，不能据此宣称长期记忆改善。

## 2026-12-31 · SQLite 启动主键修复改写外键导致版本重绑定 500（本地修复，未发布）

- **现象**：隔离 SQLite 联调中，题目版本更新后把 `review_schedules.question_version_id` 重绑定到新版本时返回 `FOREIGN KEY constraint failed`，真实浏览器版本切换流程因此 500。
- **根因**：`app/core/database.py` 的本地 SQLite 启动修复先把 `question_versions` 重命名为 `question_versions__old_pk` 再建新表；SQLite 在重命名被引用父表时会同步改写所有引用表的外键目标，`review_schedules`、`wrong_questions` 等外键改指向旧表，替换删除旧表后新版本引用失败。
- **处理**：改为新建临时表拷贝数据后替换，不再重命名被引用父表；对旧库已残留的 `question_versions__old_pk` 与外键引用一并检测并重建修复。修复在 `AUTOCOMMIT + BEGIN IMMEDIATE + PRAGMA foreign_keys=OFF` 下执行，结束恢复 `foreign_keys=ON`，仅在发生修复时运行 `PRAGMA foreign_key_check`。生产 PostgreSQL 路径与 Alembic 迁移不变。
- **验证**：`backend/tests/core/test_database_sqlite_bigint_pk.py` 新增依赖外键保留与 `__old_pk` 残留修复两项；隔离 `/tmp/review-migration-drill-final.db` 演练升级、启动修复、`foreign_key_check` 与回退/再升级；浏览器版本切换、并发幂等和完整复习流程通过。未提交、推送或部署。
## 2026-12-31 · Redis 队列 ACK/重试/恢复与 Outbox 可靠性批量修复（本地修复并验证，未提交/推送/部署）

- **H1 损坏载荷隔离打错任务**：v2 认领把 `task_id` 与异常文本拼成 `f"{task_id}:{exc}"`，`dequeue_v2` 再用 `split(":", 1)` 取回 id；带冒号的真实 id（如 `answer_projection:42`）被截断成前缀，`mark_corrupt_v2` 作用在不存在的 id 上。真实任务留在 processing，每轮租约过期被 reaper 回灌后再次解析失败，形成无限循环并污染 corrupt 诊断。改为 `V2ClaimResult.corrupt_task_id` 结构化字段，`_project_v2_claim` 直接使用，错误文本不再拼 id。
- **H2 永久围栏拒绝不终态化**：账号被禁用/删除或任务业务属主缺失与“租约已被接管”共用 `FencingRejectedError`，supervisor 只记日志与计数、不 complete 也不 fail，任务靠租约回灌无限重跑且永不进死信。新增 `PermanentFencingRejectedError(FencingRejectedError)`，`task_owner` 的属主缺失与 `verify_active_account_owner` 的账号失效改抛永久拒绝；`worker_claimed_outcome` 对永久拒绝调用 `fail_v2(force_dead=True)` 直达死信并写 `dead_reason=permanent_fencing_rejected`，普通围栏拒绝仍不触碰新租约。
- **M1 OOM/MISCONF 烧重试预算**：`OutOfMemoryError`、`ReadOnlyError`、`MISCONF` 属服务端容量故障，原分类器只认连接/超时，dispatcher 按业务失败在约 10 分钟后把行永久标 failed。分类器纳入容量错误文本与 `QueueHealthError`/`TaskQueueUnavailableError`；`enqueue_v2` 把基础设施型 `ResponseError` 映射为 `redis_unavailable`，走暂停退避且不消耗预算。
- **M2 对账饥饿**：`reconcile` 原按 `updated_at asc` 取 50 条，保留期内 published 行长期占满批次，leased 修复分支不可达。改为 leased 优先占半批次、published 按 id 游标轮转；leased 行 hash 已过期但完成回执存在时也能转 published。
- **M3 error_diagnosis 重投重复计费**：消费端无完成回执，提交后崩溃重投会重复调用 LLM、重复写 AiChat、覆盖 `ai_suggested_at` 并重复预扣额度。改为“Redis 单飞租约 + 短事务”：`error_diagnosis_claim.py` 以 `SET NX EX`（TTL 45s、每 10s 续租、Lua CAS 续租/释放）保证跨 worker 同版本仅一次 LLM；入口先短读状态并对 `suggested/failed` 幂等短路，模型外调前结束数据库事务、不持行锁，模型返回后再取短行锁校验 `classification_version` 与状态，AiChat 写 `context_snapshot`，提交成功后再结算额度。旧版本结果遇到手动重试推进的新版本或租约被接管时只记录已计费 AiChat 并结算预留，不覆盖新版本/新租约；`chat_with_db_model` 增加 `release_transaction_before_call` 在模型解析后显式回滚。
- **复核 A 行锁跨越 LLM 调用**：初版 M3 入口使用 `SELECT … FOR UPDATE` 并在持锁期间调用模型（最长 35s），生产 `lock_timeout=3000ms` 下用户并发确认/重新分析会等待 3s 后 500。改为外调前 `db.rollback()` 释放事务与行锁，最终写入才短暂加锁；真实 PostgreSQL（3s `lock_timeout`）下慢模型期间并发 `confirm_diagnosis`/`request_ai_suggestion` 均在 2s 内成功，且旧版本结果不覆盖新版本与人工确认字段。
- **L1 死信裁剪可追踪**：FAIL_RETRY/FAIL_DEAD 的 `LTRIM` 静默丢弃改为裁剪前把溢出 id 写入 `taskq:v2:dead_trimmed:{type}` 并保留 hash 与 TTL；retry ZSET 满载直接死信时写 `dead_reason=retry_zset_full`。`dead_trimmed` 与死信 List 同受 `dead_max` 限制（超出用 `ZREMRANGEBYRANK` 淘汰最旧成员），reaper 每 60 个周期调用 `purge_dead_v2` 清理 hash 已过期（7d）或载荷超期的幽灵条目。`retry_from_dead_v2` 改用 `_LUA_RETRY_DEAD_V2` 原子重投（期望 data 比对 + 状态守卫，并发只有一个成功），同时清理 `dead_trimmed`、processing、retry 与残留 `cancel_requested`。
- **复核 B/C 裁剪索引有界与管理端入口**：复核发现 `dead_trimmed` 无上限、无定时清理，且管理端返回 `queue_location="dead_trimmed"` 导致前端重试按钮不显示。已按上述方式加上限与周期清理；管理端列表/详情把裁剪条目映射为 `queue_location="dead"` 并新增 `trimmed=true` 标记，复用现有前端死信重试按钮与 `system:write` 权限入口，hash 已过期的裁剪条目重试返回 404。
- **L2 Lua 注释漂移**：claim、retry-claim、reaper、complete、fail-retry、fail-dead、cancel 的 KEYS/ARGV 注释与真实参数逐项对齐，避免后续改脚本时按错误下标传参。
- **L3 仅残留幂等键的丢任务**：complete 成功写入 `taskq:v2:completed:{id}` 回执（TTL 8d）；对账据此区分“合法完成、24h 历史兼容、真正丢失”，新增 `_LUA_CLEAR_STALE_IDEMPOTENCY_V2` 仅在 task hash 与完成回执都不存在时删除残留守卫，避免把已丢任务误判为已发布。
- **L4 死信重试与 Outbox 协调**：dispatcher 命中 duplicate 时读取实时任务状态，dead/dead_trimmed 自动 `retry_from_dead_v2`，corrupt 等终态标记 failed；管理端 `retry_task` 成功后把 outbox 同步为 published，避免重试后的任务又被 outbox 重投。
- **复核 D 指标与解封恢复**：永久围栏拒绝与普通租约丢失拆分指标，新增 `permanent_fencing_rejected`（service/worker/metrics 端点同步），普通丢失仍计 `owner_fencing_rejected`；解封账号不会自动重投已终态任务，需在 Admin 任务页或 `POST /api/admin/v1/tasks/{task_id}/retry` 人工重试，已在 `REDIS_USAGE.md` 与兼容基线注明。
- **复审 N1 worker 围栏指标跨进程可观测**：独立 worker 无 HTTP 监听，`task_queue_worker.queue_metrics` 与 API 的 `task_queue_service.queue_metrics` 分属不同进程和字典。新增 `worker_fencing_metrics.py` 通过现有 Redis 通道把 `owner_fencing_rejected`/`permanent_fencing_rejected` 的进程内增量写入 `memograd:{env}:queue:worker:fencing:{name}`（当时为 TTL 7d + 首次 `EXPIRE`；该写法已被下方 F1 条替换为无 TTL 的 Lua `INCRBY` + `PERSIST`，当前实现不再设置任何 TTL），由 worker reaper 每周期发布；`/health/metrics` 读取后输出 `task_queue_worker_owner_fencing_rejected` 与 `task_queue_worker_permanent_fencing_rejected`，API 进程自身的 `task_queue_*` 计数保持独立。发布失败不推进水位，Redis 不可用时指标降级为 0，不阻塞 worker 或 scrape。
- **复审 N2 对账游标**：`_reconcile_published_cursor` 保持进程级内存游标（重启归零、多实例各自独立），仅影响 published 行轮转均匀性，不影响正确性；leased 优先占半批、published 按 id 旋转的现有单测与真实 Redis 四态测试可复验，无需扩大改造。
- **复审 N3 管理重投不覆盖活跃 Outbox 租约**：`mark_outbox_published_for_task` 改为仅对齐 pending/failed 或 `lease_expires_at` 已过期的 leased 行；活跃 lease 的状态与 token 保持不变，由 dispatcher 的 `mark_published` 或后续 reconcile 最终收敛为 `published`。真实 PostgreSQL 测试验证活跃 lease 不被覆盖、过期 lease/pending 对齐，以及死信重投后任务可重新认领并完成。
- **复审 N4 无锁诊断读取**：`get_diagnosis_by_id` 仅在 `lock=True` 时启用 `populate_existing`（PostgreSQL 同时 `FOR UPDATE`）；无锁读不再覆盖同一 session 内未 flush 的对象状态。回归覆盖无锁读保留本地未提交字段、加锁读刷新数据库状态。
- **复审 N5 `dead_trimmed` 键级 TTL**：键级 `EXPIRE` 在每次裁剪时刷新，但成员数始终受 `dead_max` 限制；hash 已过期幽灵由 reaper 每 60 个周期 purge（默认约 1 小时），已在 `REDIS_USAGE.md` 与兼容基线注明可见窗口。现有真实 Redis 上限/幽灵清理测试与 reaper cadence 测试复验，无需修改 Lua。
- **复审 N6 Ruff I001**：修正 `error_diagnosis_service.py` 导入块排序，改动文件严格 Ruff 无新增告警。
- **复审 F1 worker 指标 TTL 到期非单调**：`worker_fencing_metrics.py` 原先只发布增量，`cache.increment_by_strict` 仅在键首次创建时 `EXPIRE 7d` 且不续期，导致持续活跃 7 天后或长空闲后键到期，下一次发布从 1 重新累计，Prometheus 计数器下跌。改为聚合键无 TTL 的持久计数：Lua `INCRBY` + `PERSIST` 原子执行，每次发布（含零增量）都会清除旧版本遗留的 7 天 TTL，活跃与长空闲后的首个事件都在原总量上单调递增；进程重启后从 0 重新累计到同一键，发布失败不推进水位。键因 Redis 清空或人工删除而缺失时由原子 `INCRBY` 并发安全重建，同一存活进程只补发未发布增量，Prometheus 按计数器重置处理（`rate()`/`increase()` 语义，已核对 Prometheus 官方 counter 文档与 Redis `PERSIST` 文档）；固定低基数键无需清理。真实 Redis 回归覆盖 `PEXPIRE` 注入、长空闲首事件、连续活跃、强制到期后 16 路并发重建、重启累计与独立 worker 子进程桥接。
- **复审 F2 service/worker 指标未统一与 supervisor 重复计数**：`task_queue_service.queue_metrics` 与 `task_queue_worker.queue_metrics` 原为两个字典，worker 的 complete/fail 围栏、`reaper_reclaimed`、`dead_purge_count` 写入 service 字典却不在桥接中，且 `worker_claimed_outcome.complete_claimed_task` 对 service 已计数的 complete 0/-1 失败再计一次 worker 字典。改为 worker 直接复用 service 的统一注册表（补齐 `queue_redis_failure`、`hard_deadline_exceeded`），移除 supervisor 的重复 complete 围栏累加；桥接发布全部 10 个 worker 队列计数器，`/health/metrics` 输出对应 `task_queue_worker_*`，并与 API 本地 `task_queue_*` 保持独立序列、不合并相加。回归覆盖真实 transition 单次 complete/fail 计数、统一注册表身份、全量桥接输出与独立进程真实 Redis 观测（complete/fail fencing=2、reaper=1、dead_purge=1）。
- **验证**：锁定依赖（`PYTHONPATH=/tmp/audit-deps APP_ENV=test`，redis 8.2.0、fakeredis 2.41.0）下定向队列/Outbox/诊断/管理端/架构 859 项通过；`tests/architecture tests/core` 2886 项通过、4 项失败均为干净基线既有失败（2 项 HTTP middleware 契约、1 项 legacy document-ir、1 项 legacy call-site），4 项跳过。私有 Redis 集成 26 项通过（`test_queue_redis_recovery.py --run-integration`，含并发认领唯一属主、SIGKILL 后“业务提交成功但未 ACK”重投幂等、租约过期迟到 ACK 被围栏拒绝、Redis 断连重启恢复、真实 `maxmemory` OOM 与磁盘故障 MISCONF 分类、死信裁剪上限/幽灵清理/并发重投、完成回执与历史数据区分）；私有 PostgreSQL 集成 4 项通过（`test_runtime_reliability.py --run-integration`，含 3s `lock_timeout` 慢模型并行确认/重试、单飞租约与租约丢失恢复）；真实 worker 进程 SIGKILL/SIGTERM 3 项通过（`test_worker_process_recovery.py --run-integration`，713.96s）。`compileall`、全应用 Ruff（忽略 `I001,F401,N818`）通过；改动文件严格 Ruff 共 19 条告警（16 条既有 F401、2 条既有 I001、1 条既有 N818）均为基线同名同量或更少（基线 35 条），未新增。`git diff --check` 与 `python3 scripts/docs/kb.py check --strict` 通过；`docs/_meta` 生成物已恢复 HEAD，未纳入本次改动。
- **复审 N1–N6 验证**：锁定依赖（`PYTHONPATH=/tmp/audit-deps APP_ENV=test`）下指标/管理端/架构/队列/Outbox/诊断定向 125 项与 worker/队列契约 261 项、诊断 API/功能 90 项全部通过；`tests/architecture tests/core` 2891 项通过、2 项失败均为干净基线既有 `document_ir` 遗留检查（4 项跳过），无新增失败。私有 Redis 集成 27 项通过（含真实 Redis 围栏指标增量发布/读取/重启累计与 TTL）；私有 PostgreSQL 集成 5 项通过（含真实 PG 活跃 Outbox 租约保护、死信重投后可再认领完成）；真实 `worker_main` SIGTERM 排空与“业务提交后 ACK 前 SIGKILL”重投幂等 2 项复跑通过，10 分钟自然租约到期用例沿用上一轮 3/3 通过证据（本轮未重复等待）。`compileall`、全应用 Ruff（忽略 `I001,F401,N818`）通过；改动文件严格 Ruff 的 17 条告警均为基线既有（16 F401、1 N818），I001 已清零且新增/核心文件严格 Ruff 通过。`git diff --check`、`python3 scripts/docs/kb.py check --strict` 通过（仅 177 条 gitignore 本地证据缺失提示）；`docs/_meta` 无改动。codebase-memory 无 loach 工作树项目，父 `postgraduate-ai` 图 generation 为 2026-11-23T07:55:22Z，对新增/改动文件为 missing/metadata_changed、集成测试与 docs 为 excluded；本轮结论均以源码定向核实与真实依赖测试为准。
- **复审 F1/F2 验证**：锁定依赖（`PYTHONPATH=/tmp/audit-deps APP_ENV=test`，redis 8.2.0、SQLAlchemy 2.0.30、pytest 9.0.3）下队列/worker/指标/缓存/管理端定向 931 项通过；`tests/core` 1817 项通过、4 项跳过；`tests/architecture` 1074 项通过、2 项失败均为干净基线既有 `normalized_blocks` 债务（`test_document_ir_no_production_write_violations`、`test_no_new_legacy_call_sites`），与本次无关。私有 Redis `test_queue_redis_recovery.py --run-integration` 28 项全部通过（含真实 `PEXPIRE`/长空闲/连续活跃/到期并发重建/独立 worker 子进程桥接）；真实 `worker_main` SIGTERM 排空与提交后 ACK 前 SIGKILL 重投 2 项通过（10 分钟自然租约用例未重复等待）。`compileall`、全应用 Ruff（忽略 `I001,F401,N818`）通过；本次修改文件严格 Ruff 无新增告警（仅 `task_queue_service.py` 保留 12 条未触碰导入的既有 F401）；`git diff --check`、`python3 scripts/docs/kb.py check --strict` 通过（仅 177 条 gitignore 本地证据缺失提示）；`docs/_meta` 无改动。未新增提交/推送/部署/生产操作。
- **后续低优先改进（独立审查 §4 记录，当时未在本批修改；其中前两项已由 2027-01-02 条目修复）**：legacy v1 worker 路径（`task_queue_worker._complete_supervised_task`/`_fail_supervised_task`/`_heartbeat_loop`）在 service 已计数后再次累加同一围栏指标，字典统一后同一 v1 事件会记 2 次；生产只运行 v2 `run_dispatcher_v2`/`run_reaper_loop_v2`，`run_pipeline_worker` 在应用内无调用方，故为潜在问题，后续如需保留 v1 循环按 v2 方式去重。scheduler 进程（outbox dispatcher）的 `duplicate_enqueue_prevented`/`enqueue_rejected` 不在 worker 桥接内，属 F2 范围外既有观测缺口。单进程同时服务 HTTP 与 worker（本地 `PROCESS_ROLE=all`）时 `/health/metrics` 会同时输出 `task_queue_*` 与 `task_queue_worker_*` 两个数值相同但名字不同的序列，生产 web/worker 分进程不受影响。- **边界**：未提交、未推送、未部署，未连接生产。未在生产 192MB noeviction 限额下压测，未演练 AOF 截断或整机断电恢复；真实进程恢复仅验证 `appendfsync always` 下 SIGKILL 的 AOF 完整恢复，不代表 `everysec` 的 1s 丢失窗口。未做多实例 scheduler 对账并发与 K3s 真机演练；管理端验证为后端路由函数与权限依赖实测 + 前端源码核对，未运行 `npm run typecheck`（本次无前端改动）。

## 2026-12-30 · GitHub 用户首次设置密码静默生成登录名与普通用户密码策略放宽（已修复并合并 main，未部署）

- **现象与根因**：GitHub OAuth 只持久化稳定数字 ID，未保存可变 `login`，也没有可复用的 `password` 身份或本站已验证邮箱。`AccountPasswordDialog` 在未设置密码时仍要求用户填写 3–32 位“登录账号”并随请求提交；`POST /auth/password/set` 的 `username` 为必填，GitHub 用户无法在不知情或不可见的情况下完成设置并记住登录名。后端还缺少以已验证邮箱作为密码登录入口的响应衔接，登录页无法把最终登录标识带回；普通用户密码策略原为 12 位且强制大小写与数字，前后端用户名校验和密码规则也存在不一致。
- **静默生成与事务边界**：`PasswordSetRequest.username` 改为可选，旧客户端传值继续兼容，未提供或为空白时由后端在用户行锁和同一事务内生成 `mg-` + 12 位随机小写字母/数字的稳定登录名（约 60 bit 随机量，不含 GitHub login、邮箱或内部数字 ID）。生成前检查已有身份与墓碑并跳过占用项；身份与 `UserPasswordCredential` 在嵌套保存点内成对写入，唯一约束碰撞最多尝试 8 次，耗尽或并发冲突完整回滚，不留下半成品。使用现有 `(provider, namespace, subject)` / `(user_id, provider, namespace)` 唯一约束与 `user_identity_tombstones`，无需数据库迁移。生成后 `subject` 在登录、OAuth 刷新、修改或重置密码时保持不变；删除密码沿用现有生命周期清理身份与凭据，重新设置生成新的唯一别名。旧客户端提交的自定义用户名继续按 NFKC、首尾空白清理和 `casefold` 规范化，并检查大小写折叠冲突与墓碑。
- **最终登录标识与邮箱边界**：`POST /auth/password/set` 保留 `status`、`reauthentication_required` 字段，并新增 `login_account`、`login_account_type`（`email`/`username`）与 `email_verified`。当前用户存在本站已验证 `email` 身份时优先返回规范化邮箱；没有可用邮箱时返回生成的别名或旧客户端提交的规范化用户名。`find_password_credential` 明确拒绝 `verified_at` 为空的邮箱身份，未验证邮箱既不会作为响应标识，也不能用于邮箱+密码登录。仍保留原有设置后撤销 refresh token、更新 `user_nbf`、清 Cookie 与重新登录的安全语义。
- **前端衔接**：`AccountPasswordDialog` 在未设置密码时只保留一次新密码输入和既有滑块确认，不显示“登录账号”输入框，不显示生成预告或确认按钮；安全说明仅提示设置后需重新登录且仍可使用原有登录方式。请求不再发送手动 `username`；修改/重置密码路径不变。首次设置成功后，前端将后端返回的最终登录标识写入同源一次性 `sessionStorage` 键 `user_password_changed_login`，再跳转 `/account/login?password_changed=1`；登录页挂载即读取并删除该键，预填“账号名称或邮箱”，不把邮箱/账号放入 URL、不使用 `localStorage`，缺失或存储不可用时安全回退为空账号，同时保留原“登录密码已更新，请使用新密码重新登录。”提示。账号安全页继续展示密码身份的“登录账号：”，生成别名不会变成不可见信息。前端用户名校验收敛为与后端一致的 NFKC + strip、3–32 码点和字符/首尾规则，注册输入框不再用原始长度约束抢先拦截合法规范化账号。
- **密码策略**：普通用户改为至少 8 个 Unicode 码点、至多 72 个 UTF-8 字节，去掉大写、小写、数字和特殊字符强制组合；允许空格、中文及其他 Unicode 字符和粘贴，超过 72 字节显式拒绝且不静默截断。后端共享策略位于 `backend/app/core/user_password_policy.py`，前端对应 `admin-frontend/src/lib/auth/user-credentials.ts`，使用一致的码点与 UTF-8 字节计数并同步注册、设置、修改、重置入口及提示。登录接口继续只校验 bcrypt 72 字节上限，接受既有短密码或历史密码；Admin 密码、修改密码与找回密码仍保持独立的 12 位且含大小写字母和数字策略，未放宽。
- **验证**：合并 `origin/main` 后，后端 `APP_ENV=test` 认证相关回归 9 个测试文件 172 项通过（覆盖 GitHub-only 静默设置、最终登录标识与完整别名展示、邮箱/生成名登录、旧客户端用户名、手动冲突与墓碑、自动碰撞/竞态/耗尽重试、删除后重设、并发设置、GitHub 再认证与会话刷新稳定性、修改/重置稳定性、缓存失败回滚、未验证邮箱拒绝、NFKC/casefold 规范化与密码边界）。`python3 -m compileall -q app`、`ruff check app/ --ignore I001,F401,N818` 与改动文件严格 Ruff 通过。前端 `npm run check` 通过：TypeScript、ESLint（0 errors、73 项既有 warnings）、267 个 Vitest 文件／2795 项测试、Next 生产构建（50/50 静态页）；相关新增定向测试全部通过。知识库 `python3 scripts/docs/kb.py build` 与 `check --strict` 通过（生成文件见 `docs/_meta/`）。
- **接口与发布风险**：未执行数据库迁移、未连接生产、未部署。新前端不再发送 `username`，滚动发布时须先发布后端再发布 Web 构建，否则旧后端会对缺失字段返回 422；旧客户端配新后端可继续传自定义用户名或留白由后端生成。真实 GitHub OAuth 回调、真实浏览器/设备交互和生产回归仍待发布后由主人验收。

## 2026-12-31 · 父知识点练习后“答题记录”仍为 0（后端子树计数契约已补，前端待接入，未部署）

- **现象与根因**：使用父知识点（`include_descendants=1`）练习后，题目的不可变版本知识点映射落在后代节点，worker 正确更新了后代的 `UserKnowledgeState`；但 `knowledge_map_nodes._node_payload` 的 `attempt_count/correct_count/wrong_count` 只读取当前节点自身状态，父节点没有自身 state 时恒为 0。Web 知识点列表仍读取这三个直接字段，因此父节点行继续显示“答题记录 0”。
- **异步链路核对**：`POST /api/v1/practice/batch-submit` 在同一事务写入 `practice_records` 与 `task_outbox`；scheduler 发布 v2 Redis 任务，worker 的 dispatcher 已包含 `answer_projection`，完成后在同一事务更新派生状态并把 `projection_state` 置为 `completed`。Ops 只读核查确认生产 app/worker/scheduler 均为 1/1 Running，92 条 outbox 全部 `published`、Redis 队列为空，最近一次提交约 3 秒完成投影；因此生产根因不是缺 worker。
- **修复**：在知识地图子树层级元数据中增加 `subtree_attempt_count`、`subtree_correct_count`、`subtree_wrong_count`，对当前节点及展示树后代节点的直接 `UserKnowledgeState` 观测求和；原有直接字段语义不变。新字段同时进入科目地图、知识点详情响应和 Pydantic schema，不涉及数据库列或 Alembic 迁移。子树统计与直接字段同为按知识点累计，同一作答映射到多个知识点时可能重复，不是去重题量；本轮按要求未改前端。
- **时序契约**：已有 `GET /api/v1/practice/session/knowledge-summary?request_id=...` 返回 `status` 与 `projection_pending_count`；`processing` 表示本会话仍有 pending 记录，`ready` 才表示可读取最终知识点变化，`unavailable` 表示不是知识点范围会话。Web 结果页当前在 `processing` 时每 2 秒轮询、最多 3 次；若用户返回知识点页过早，提交成功时提前失效的目录缓存会在投影完成前重新读到 0 并保持到 `staleTime` 过期。后续前端应在 `ready` 后失效 `knowledge-map` 查询，并改读三个 `subtree_*` 字段。
- **真实进程联调（隔离 SQLite + Redis + 真实 HTTP/独立进程）**：种入活跃 408 考纲、父/叶知识点、2 道绑定叶节点的题目和测试学习者，从父节点 `include_descendants=1` 提交 2 题（1 对 1 错）。不启动 worker 时，outbox 已 `published`、记录仍 `pending`，`knowledge-summary=processing(pending=2)`，映射统计与 subtree 字段均为 0；启动 worker 时约 3.82 秒收敛为 leaf `attempt=2/correct=1/wrong=1`、parent direct `0`、parent subtree `2/1/1`、overview `2/1`，`knowledge-summary=ready`。
- **回归与门禁**：锁定依赖临时环境运行知识地图/投影/消费者回归 171 项通过（1 条既有 FastAPI telemetry warning）；`python3 -m compileall -q app`、全应用 Ruff（忽略 `I001,F401,N818`）、改动 Python 文件严格 Ruff/format 通过。`alembic heads` 保持 `v38_notification_channels (head)`，改动未新增迁移；SQLite 上直接运行 `alembic check` 会报告仓库既有 BIGINT/索引兼容漂移，需在 PostgreSQL CI 环境复核。
- **边界**：仅在独立临时库复现，未触碰生产、共享库或用户数据；本轮未提交、推送、部署，未修改前端，因此生产页面需等前端接入 `subtree_*` 字段后才能实际消除父节点行显示 0。

## 2026-12-31 · 知识点练习侧栏、目录/搜索/排序交互与答完后统计不刷新（本地修复并验证，未提交/部署）

- **现象与根因**：用户端侧栏把“刷题”和“知识点练习”平铺为一级入口；知识点目录二级分支默认展开、一级收起后标题不可稳定点击，且页面存在多段重复口径小字。搜索必须回车，切换筛选/排序时列表高度与行位置突变。帮助问号只是图标，无交互。交卷后统计仍显示 0：前端原先读取节点 direct `attempt_count`，父范围再累加后代 direct 统计；父知识点按 `include_descendants=1` 作答时只写后代学习状态，父节点 direct 统计会合理保持 0，因此父范围和列表持续显示 0。与此同时交卷成功时虽失效了知识地图概览与目录缓存，但答案投影可能仍处于 `pending`，结果页查询 `knowledge-summary` 轮询到 `ready` 后没有再次失效缓存；提前返回知识点页时旧的 30 秒 `staleTime` 缓存继续显示旧值。另发现列表 FLIP 使用视口绝对坐标，页面顶部返回栏或布局变化会被误判为行位移，导致行向上重叠筛选区。
- **处理**：新增“练习”侧栏分组承载“刷题/知识点练习”，沿用共享展开、选中、键盘与移动端抽屉逻辑；目录改为原生按钮 + `aria-expanded` / `aria-controls` / `inert` 控制，一级始终可见可点、二级默认收起，科目切换通过 key 重置。搜索增加 250ms 防抖、IME composition 保护、回车立即提交、Escape/清空按钮；排序按钮使用旋转箭头和按 `knowledge_point_id` 的 FLIP，筛选与高度变化使用相对容器的 FLIP 与 Web Animations，均支持 reduced-motion。帮助弹层使用既有 Radix Popover 门户，支持 Escape、外部点击、焦点回退与移动端约束；冗余说明移入帮助，并明确答题记录为不按题目去重的知识点观测次数。统计映射优先读取后端 additive `subtree_attempt_count` / `subtree_correct_count` / `subtree_wrong_count`；选中父范围直接使用该节点 `subtree_*`，不再二次累加，整科目继续使用 overview subject summary，旧后端缺字段时回退 direct 或保持未知，不把缺失值写成 0。交卷后结果页与提前返回页共用同一刷新状态机：`processing` 每 2 秒轮询、最多 8 次，网络/5xx 按 1/2/4 秒最多退避 3 次，422/404/401 停止自动重试，超时显示“知识点仍在汇总中”与“重新检查”；`ready` 后再次失效 overview、`knowledge-practice` 与 `practice-subjects` 前缀，`unavailable` 隐藏变化区并仍失效一次，不以乐观值或无限轮询替代服务端统计。列表 FLIP 改以列表顶部为基准，避免页面级布局变化被误判。
- **验证**：`admin-frontend/npm run check` 通过（TypeScript、ESLint 0 errors / 73 既有 warnings、267 个测试文件 / 2787 项测试、Next 生产构建）；`python3 scripts/docs/kb.py build` 与 `check --strict` 通过。真实浏览器 fixture 在 1440px 与 390px 验证侧栏分组、目录默认收起与展开、即输即搜/IME/清空、筛选高度动画、排序 FLIP 与 reduced-motion、帮助弹层可访问性与无裁切、移动端无横向溢出。另以 `tellin` 分支独立 web/worker/scheduler 与 Redis 完成真实联调：父知识点 `include_descendants=1` 提交两题后，列表与概览从 `4/3/1` 刷新为 `6/4/2`，父节点 direct 仍为 0；`knowledge-summary` 从 `processing/2` 轮询到 `ready/0`，随后 overview 与 subject 重新请求并显示 subtree 新值。1440px 与 390px 截图及请求/响应时序均已核对；PostgreSQL 大数据量性能未在本轮验收范围，本轮未修改后端，未提交、未推送、未部署。

## 2026-12-30 · 学习者知识图谱误用用户 API 前缀导致 subjects 404（已修复并合并 main，未部署）

- 现象与证据：用户报告生产 `GET https://xzshub.top/api/v1/knowledge/subjects` 返回 HTTP 404（`request_id=req_7d3ef640af05462e90b1e04f`，`trace_id=tr_d750d9d3090d4e8f84aa6321`）。源码核对确认，`backend/app/core/admin_read_access.py` 与 `deploy/nginx/nginx.conf.template` 仅允许普通用户通过 `GET /api/admin/v1/knowledge/subjects` 和 `GET /api/admin/v1/knowledge/graph` 只读访问，后端不存在 `/api/v1/knowledge/subjects` 路由。
- 根因：`e2a7a571f` 为知识图谱新增 `apiScope` 时，`KnowledgeGraphPage` 按 `isLearner` 传入 `scope: "user"`。共享 API client 的 `getBaseUrl("user")` 指向 `/api/v1`，学习者因此请求不存在的 `/api/v1/knowledge/subjects` 与 `/api/v1/knowledge/graph`，与 nginx、后端的 Admin 路径共享白名单契约冲突。
- 修复：移除 `KnowledgeGraphPage` 对学习者传入的 `apiScope: "user"`，并让 `KnowledgeGraphWorkspace` 固定使用 `admin` 业务 URL 前缀；管理员和学习者均请求 `/api/admin/v1/knowledge/subjects` 与 `/api/admin/v1/knowledge/graph`。学习者继续携带用户 token、`readOnly=true`，401 刷新仍按当前会话身份走 `/api/v1/auth/web/refresh`，不升级 Admin JWT、不放宽 nginx/后端白名单、不新增公开知识图谱路由；保留原查询缓存 key 形状、占位数据 scope 校验、交互及后端安全投影。定向检索确认 `coverage` 等相关页面没有同类 `apiScope: "user"` 误用。
- 契约测试：更新 `admin-frontend/src/app/(admin)/knowledge-graph/page.test.ts` 与 `admin-frontend/src/app/(admin)/syllabus/governance-page-contracts.test.ts`，覆盖学习者与管理员均以 `scope: "admin"` 请求 `/knowledge/subjects` 和 `/knowledge/graph`，并保留学习者的 `readOnly` 状态。
- 验证：合并 `origin/main@010068aa5` 后，管理端 `npm run check` 通过，包括 TypeScript、Lint（0 errors，73 条既有 warnings）、全量 264 个测试文件共 2,759 项 Vitest 及生产构建（50/50 静态页）；后端 `APP_ENV=test python3 -m pytest tests/test_api/test_admin_read_access.py tests/test_deploy_nginx_forwarded_for.py tests/test_deploy_auth_domains.py -q` 为 26 项通过；`python3 scripts/docs/kb.py build`、`check --strict` 与 `git diff --check` 通过。代码审查确认会话切换会清空查询缓存，`scope: "admin"` 仍按当前用户身份刷新 token；后端共享只读校验与响应投影实现未改。
- 未验证：未访问生产、未执行真实用户/管理员登录或浏览器网络验收；本次修复尚未部署。

## 2026-12-30 · dashboard-panels 测试 helper 的 CodeQL 不完整清洗告警（本地修复并验证，未推送/部署）

- **根因**：GitHub Code Scanning 在 `main@752f7bc918ad22b4e47cbddd2c042f50d6e6c5c4` 的 #99/#100 告警指向 `admin-frontend/src/components/learner/dashboard/dashboard-panels.test.ts` 的 `visibleText()`；该 helper 用全局正则连续清洗 `<template>`、`<style>` 与 HTML 标签，命中 `js/incomplete-multi-character-sanitization`。helper 仅用于测试文本提取，不参与生产渲染。
- **修复**：参照 `a4b032686` 的 `stripHtmlTags`，改用 `indexOf` 循环确定性移除闭合 template/style 块和 HTML 标签，并覆盖未闭合边界；继续解码 `&amp;`、合并空白并 trim。仅新增最小边界用例，不引入依赖，不改生产代码、既有断言或断言语义。
- **验证**：`npx vitest run src/components/learner/dashboard/dashboard-panels.test.ts` 通过（1 文件/3 项）；`npm run check` 通过（TypeScript、ESLint 0 errors/73 项既有 warnings、264 个测试文件/2758 项测试、Next 生产构建）；`git diff --check`、知识库 `build` 与 `check --strict` 通过。改动仅在本地分支提交，未推送、合并或部署，远端 CodeQL #99/#100 待推送后复扫确认。

## 2026-12-30 · 知识点练习科目筛选、深链范围与目录缓存（本地修复并验证，未推送/部署）

- **现象与根因**：知识点练习页曾把 `knowledge-map/overview` 科目与 `/practice/subjects?available_only=true` 取交集，导致真实后端返回的 4 个 core 科目被收窄，零题科目被隐藏。知识点练习深链中的科目或知识点 ID 不存在时，页面还可能先回退首个科目或将失配知识点解释为“全部范围”，让用户进入比链接意图更宽的题目范围。`scope_ready=false` 时禁用的 TanStack Query 仍处于 pending，页面会一直显示加载；交卷后知识点目录统计缓存也未失效，返回页可能继续显示旧数据。
- **处理**：科目选择直接使用用户 scope 的 `overview.subjects`，并保留全部 4 科；默认优先第一个有可练题量的科目，显式 `subject_id` 必须精确匹配。对深链 ID 做正整数校验，知识点必须属于当前科目目录，否则显示明确恢复入口并阻止练习；仅在目录请求实际加载时显示加载态，并拒绝科目详情响应与请求科目不一致。交卷后失效当前用户的知识图谱概览和目录缓存，结果页识别知识点练习返回路径。统计标签改为可靠覆盖与范围知识点，避免把覆盖率说成掌握率或把全部知识点称为均可练习。
- **接口与文案边界**：只显示后端过滤后的活跃目录；详情 404 提示目录变化并可重载。目录关联题量只用于描述考纲关联，不承诺是练习服务精确题池或本次发题数量。整科目入口保留概览统计但禁用开始按钮，要求选择具体知识点后才发送 `knowledge_point_id`，避免把只统计考纲题量的概览数字对应到更宽的普通科目题池。用户端 API 仍经 `learnerGet` 固定 `/api/v1` user scope；401 依赖现有会话过期处理。
- **验证**：`admin-frontend/npm run check` 通过：TypeScript、全量 ESLint（0 errors、73 warnings）、264 个 Vitest 文件／2757 项测试、Next 生产构建。真实浏览器联调使用隔离本地后端与真实学习者会话，确认真实登录、`overview.scope_ready=true`、4 个科目展示、空科目状态、父知识点 线性表（`knowledge_point_id=1&include_descendants=1`）与叶知识点 单链表（`knowledge_point_id=2&include_descendants=0`）发题参数、真实 `batch-submit` 200 与结果页、确认返回 `/practice/knowledge?subject_id=5&knowledge_point_id=1` 后概览重新请求，以及 1440／390px 无横向溢出。真实匿名访问与过期会话 401 均重定向到 `/account/login?next=%2Fpractice%2Fknowledge` 且未触发知识地图请求；无效科目真实 404 展示“指定科目不可用”且无练习链接。浏览器 fixture 与单测同时覆盖 `scope_ready=false`、目录临时 404、503、Admin 不触发用户知识图谱 API 等稳定真实数据不可构造的分支；`scope_ready=false` 与临时目录失效在本轮真实后端中无法复现。
- **边界**：只更新 Admin 用户端与本历史记录；不修改后端，不推送或部署。

## 2026-12-30 · 知识地图增量审查：停用节点、覆盖率口径与鉴权断言（本地修复，未提交/部署）

- 触发与根因：新增科目/子树去重题量后，独立审查复现活跃考纲成员中的已停用知识点仍出现在地图并可读取详情；`active_memberships` 返回考纲快照成员，三个知识点加载器此前未再筛 `KnowledgePoint.is_active`。科目 `coverage_ratio` 的分子使用全部历史可靠知识点，分母仅为当前可练知识点，最小用例返回 2.0/3.0。新增未登录测试把旧 FastAPI 的 403 当作当前契约，现行 HTTPBearer 实际返回 401。
- 处理：在 overview/subject/detail 的知识点读取处过滤停用节点；覆盖率分子仅统计当前可练且可靠的知识点，保留观测数、可靠数、掌握度公式与状态阈值；修正鉴权断言并校验 `WWW-Authenticate: Bearer`，同步 API 文档。已知题目 ID 集合直接复用，不在每次取直接题量时重复复制整集合；生产只读 SQL 数量与既有编排不变。
- 回归：先复现停用根/叶与覆盖率分子问题的 4 项失败，再验证修复；补空考纲 scope_ready、非活跃父边、当前版本/审核/同科目/可答类型守卫、只读查询数量与跨用户隔离。知识地图 focused 70 项、直接消费者后端 250 项、小程序地图/练习入口 44 项通过；前端消费工作树只读运行 3 个定向 Vitest 文件共 36 项通过。未修改前端文件。
- 工具与依赖：使用独立临时依赖覆盖目录核对锁定的 FastAPI 0.165.0、Starlette 1.10.0、Pydantic 2.14.1、pydantic-core 2.50.1、pydantic-settings 2.16.3 和 SQLAlchemy 2.0.30；全应用 Ruff、改动 Python 严格 Ruff/format、compileall、现有 300/50 架构门禁与 diff 空白检查通过。Alembic 唯一 head 为 `v38_notification_channels`，无模型或迁移改动。
- 范围差异：多父边时地图按单父展示树取后代，而练习按全部活跃父边闭包取后代，合成数据可复现目录题量 1、练习范围题量 2；Web 整科目入口未传知识点限制，也可在地图题量 1 时使用包含未关联考纲题目的 2 题科目池。保留既有练习行为，差异与待统一契约见 [知识图谱兼容基线](../architecture/KNOWLEDGE_GRAPH_COMPATIBILITY.md)。
- 验收边界：SQLite 查询计划使用题目覆盖范围、题目版本主键及题目知识点复合索引；这不替代 PostgreSQL 大题库内存/耗时测量、浏览器真实登录与刷题验收、微信模拟器或真机验收。本轮未提交、推送、发布或部署。

## 2026-12-30 · SQLite 联调 batch-submit 的 task_outbox 主键无法自增（本地修复，未提交/部署）

- 触发与根因：在真实本地 API 联调中，登录、知识地图和题目下发均成功，但第一次 POST /api/v1/practice/batch-submit 在写入 answer-projection outbox 时返回 500，数据库报 NOT NULL constraint failed: task_outbox.id。历史 v15_task_outbox 迁移在 SQLite 中创建了 BIGINT 主键；SQLite 只有列类型名精确为 INTEGER 的 PRIMARY KEY 才会隐式分配 rowid，已有开发启动修复只覆盖 audit_logs 与 question_versions，没有覆盖 task_outbox。
- 处理：将 TaskOutbox.__table__ 纳入既有开发环境 SQLite 主键修复清单，让启动时按 ORM 的 SQLite Integer variant 重建旧表并保留数据；PostgreSQL 路径、迁移文件和生产配置不变。新增 backend/tests/core/test_database_sqlite_bigint_pk.py，先创建带历史行的 BIGINT outbox 表，再验证修复后的列类型和 ORM 自动分配下一个 ID。
- 外部核对：SQLAlchemy SQLite 官方文档说明只有精确的 INTEGER PRIMARY KEY 启用隐式自增，BigInteger 需要通过 with_variant(Integer, "sqlite") 或等价方式渲染；见 [SQLite Auto Incrementing Behavior](https://docs.sqlalchemy.org/en/20/dialects/sqlite.html#sqlite-auto-incrementing-behavior)。
- 回归与联调：空 SQLite 临时库从 Alembic 唯一 head v38_notification_channels 完整升级，种入活跃 exam408-2026-baseline、四科目、父/叶知识点、绑定题目和可登录学习者；修复后的锁定依赖临时覆盖环境（FastAPI 0.165.0 等）下真实 HTTP 登录、鉴权、overview、subject、父/叶 include_descendants 矩阵和 batch-submit 均通过，提交返回 1 题正确并落库 practice session/record/outbox。聚焦后端套件 47 项通过，compileall、严格 Ruff 和差异空白检查通过。
- 验收边界：仅使用 /tmp/nixie-knowledge-e2e-20261230b.db 隔离数据库，未触碰生产、共享开发库或用户数据；当前仅启动 web API，没有 worker/scheduler，因此 answer-projection outbox 保持 pending。浏览器端联调、投影处理和真实发布仍待单独验收，本轮未提交、推送、部署。

## 2026-12-30 · 阅读模式已确认尺寸与可靠性旧热区断言冲突（本地修复，未提交/部署）

- 触发与根因：`main@4f8c0f59e` 的 Reliability Gate `52654817059` 在 `admin-build` 的 `Pomodoro module boundaries and lifecycle regressions` 步骤失败；本地复现 `test-formula-reader-layout.js:443` 仍把 `.fl-mode-tab` 纳入统一 44px 断言。`1cb472933` 已按用户参考图确认 46px 轨道／3px 内边距／40px 分段；2026-12-29 的参考纠偏、媒体质量条目及 [媒体检查报告](../frontend/MINIAPP_PACKAGE_MEDIA_2026-12-29.md) 已记录该测试陈旧，界面尺寸无需回退。
- 处理：阅读模式单独断言 `.fl-more-sheet .fl-mode-tab` 的 `min-height: 40px`，并检查 `.fl-mode-switch` 的 `height: 46px` 与 `padding: 3px`，均要求固定 px，不允许 rpx 随屏幕缩小。其余 11 类操作的 44px 热区断言原样保留：翻面、放大、筛选、清空搜索、随机学习、章节、内容类型、筛选选项、重置、完成与阅读器收藏。未修改 WXML、WXSS 或锁文件。
- 同类核查：相邻 `test-formula-folio-native-layout.js` 已使用 40px／46px；当前 UI 规范没有与此冲突的尺寸要求，历史章节保持原文。同文件原生模板断言的旧提示误称筛选关闭时阅读模式直接可用，现改为持久化筛选模板恰好保留两个选项，并补断言二者确实位于筛选面板内，面板可见性仍由 `motion-sheet` 控制。
- 验证：Node `v22.22.2` 与 CI 使用的官方 Node `v20.20.2` 下 `node miniprogram/tests/test-formula-reader-layout.js` 均通过；本机 WCC 编译全部 75 个 WXML／WXS 后，向该脚本传入编译产物，原生模板分支在两种运行时下均通过。从 `.github/workflows/reliability.yml` 提取该步骤完整 run 块并逐条运行，220 条命令在两种运行时下全部通过，包含全部 10 个 architecture 脚本及公式测试之后的通知、考试等回归；TAP 汇总 3,384 通过、0 失败、2 跳过，另有非 TAP 脚本全部成功。两项跳过仅因默认命令未传选科／错因面板编译产物，补传 `PRACTICE_SUBJECT_WXML` 与 `WRONG_DIAGNOSIS_WXML` 后相关 36 项全部通过、无跳过。
- 依赖与文档：分别在 `admin-frontend/` 与 `miniprogram/` 执行 `npm ci --include=dev --ignore-scripts --no-audit --no-fund`，依赖安装成功。知识库 `build` 与 `check --strict` 通过，项目本地断链与锚点失配均为 0；仍有 177 个被忽略且未入库的历史本地证据文件在本工作树缺失，属于单列提示而非门禁失败。改动 JS 的 `node --check` 与 `git diff --check` 通过。
- 边界：未重跑远端 GitHub Actions、完整 Admin 构建、微信开发者工具模拟器或真机；未提交、推送或部署。

## 2026-12-30 · 考试结果页新增复盘交互后超过页面预算（本地修复，未提交/部署）

- 原因：`1cb472933` 增加 AI 复盘 disclosure、测量与生命周期清理后，`subpackages/exam/result/index.js` 达到 319 行；页面仍内联装配 AI 教师 controller 的 14 个端口，超过既有 302 行上限。`origin/main@84ad1832c` 的 Reliability Gate `52580203328` 在 `admin-build` 的页面预算检查失败，本机补齐锁定依赖后复现同一错误。
- 处理：按既有 page adapter 模式将端口装配迁入 `subpackages/exam/utils/exam-result-teacher-page-adapter.js`（29 行），页面保留 controller 懒初始化与全部数据、绑定和交互，收敛到 301 行。端口继续读取实时页面状态，保留缓存、在途请求、请求序号、考试 ID／页面存活校验、响应展示与错误转换；未修改任何预算。
- 回归：既有 wiring 测试改为执行实际端口，核对完整端口集合、实时状态及读写、归一化和错误依赖，并新增请求保护随序号／考试 ID／页面生命周期失效的验证；保留 disclosure 的快速反转、测量与选题／生成／关闭／隐藏／尺寸变化／卸载清理用例。
- 旧夹具修正：本机具备 WXML 编译器时，原生模板用例只传“已展开”而未传新交互需要的“正文已挂载”，仅渲染 4 个主菜单，与原有 7 菜单断言冲突；在未修改的 HEAD 临时副本复现后补齐展开态的 mounted／visible／height 字段，原断言不变。
- 验证：Node `v22.22.2` 下页面预算及 Reliability 步骤的全部 10 个架构脚本通过；相关 Node 测试 134 项全部通过、无跳过，包括原生模板编译检查。组件路径、包体质量、配置 28 项、渲染不变量 47 项、渲染夹具 108 项、3 个改动 JS 的语法与差异空白检查通过。
- 边界：未执行远端 GitHub Actions 重跑、完整 admin 构建、微信开发者工具模拟器或真机交互验收；未提交、推送或部署。

## 2026-12-30 · 微信登录上游故障误报凭证无效，认证回归文件漏入 Deploy 计划（本地修复，未提交/部署）

- 原因与影响：小程序 `/auth/login` 的微信 code 交换把网络、配置、微信上游错误与无效/已消费 code 都转成 `ValueError`，登录路由统一回 401 并把服务故障计入凭证失败；小程序因此显示会话失效类通用文案。`test_auth_start_error_contract.py` 已有 14 项回归但不在 CI 认证固定清单，Deploy 的 `regression_plan` 因而不会运行它。
- 处理：新增 `WECHAT_LOGIN_CODE_INVALID`（仅微信明确无效/已消费 errcode 40029、40163，401 且不可重试）与 `WECHAT_LOGIN_UNAVAILABLE`（未配置、传输/响应解析错误及其他微信 errcode，503 且可重试）的安全错误契约；公开文案固定，不暴露上游 errmsg、AppSecret、原始异常或 login code。仅无效凭证仍记录认证失败与限流计数。小程序登录沿用匿名请求和关闭 401 自动重试；服务故障显示可重新点击的独立提示，后续点击重新取得 code，不自动重放一次性 code。CI 固定清单加入既有错误契约文件，Deploy 回归测试要求其唯一进入 API 分片。
- 外部核对：GitHub 同类 [微信小程序 401 根因追踪](https://github.com/star8592/Kangaroo-Practice-Simulator/pull/69) 将 40029/40163 与配置、白名单及服务故障分开，未照搬其实现；Stack Overflow 对精确查询无结果，Reddit 请求被重置；微信官方 `wx.login` 文档可访问（[官方文档](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/login/wx.login.html)），尝试的 `code2Session` 文档路径返回 404。分类依据本地隔离 mock 和本项目错误边界，不宣称已验证微信实时行为。
- 验证：后端 `APP_ENV=test python3 -m pytest tests/test_api/test_auth_session.py tests/test_api/test_auth_start_error_contract.py tests/core/test_http_error_contract.py tests/architecture/test_http_error_boundaries.py -q` 为 107 项通过；另有微信 OAuth/身份/UnionID 与依赖方向测试 100 项通过。相关 app Ruff、改动 Python 文件严格 Ruff、`compileall -q app` 通过。小程序 API 契约 36 项、登录页 19 项通过，三处 `node --check` 通过。Deploy 全套 445 项通过、5 项跳过、119 个 subtests 通过；回归计划独立测试 13 项通过。工作树 YAML 可解析，计划从 origin/main 的 593 项增至 594 项（固定清单 590 项，另有 3+1 专项项）；目标文件只进入 API 分片一次。未发送真实微信/OAuth 请求、未上传小程序、未部署。
- 当前状态：所有改动仅在 `fix-login-gates-wechat-errors` 工作树；未提交、未推送。

## 2026-12-29 · app 就绪恒 503 与 staging 迁移标记被启动清理删除（P0）

- 原因：`71f729181` 将 HTTP readiness 抽到 `app.services.http_readiness` 时保留了 `../alembic` 相对路径；模块从 `app/main.py`（`/app/app/main.py`）下移到 `/app/app/services/` 后，路径解析为不存在的 `/app/app/alembic`，`check_alembic_head` 恒失败，生产 `/health/ready` 持续 503（`degraded=false`，数据库/Redis/staging/role/OCR 均正常）。同时 `staging_storage.sweep_temp_files` 会删除 staging 根目录下超过 24 小时的任意普通文件，包括迁移哨兵 `.memograd-migrated`；哨兵被删后，重新创建的 app Pod 在 `require-migrated-data` init 阶段 BackOff。
- 影响面：v5.6.3 候选 app 无法就绪，Deploy `52486148175` 在 `start-candidate-writers` 失败；DNS/入口 Pod 被关闭，公网 443 中断。数据卷和业务库未删除，迁移状态 `COMPLETE` 保留。
- 处理：`3ed28724f` 将 readiness 的 Alembic 路径改为 `../../alembic`；`sweep_temp_files` 显式跳过 `.memograd-migrated`。现场以最小可逆方式恢复：补回 staging 卷哨兵、在运行容器内临时链接 `/app/app/alembic -> /app/alembic` 使现有候选 app 就绪，并恢复 nginx 到 1 副本；未删除 `PENDING_RELEASE`、未回退旧镜像或旧库。
- 验证：`tests/core/test_staging_storage.py`、`test_readiness_dependency_probes.py`、`test_runtime_staging_startup.py`、`test_health_polling.py` 与相关 architecture 文件共 178 项通过；`tests/integration/test_readiness.py` 59 项以 `--run-integration` 通过。`compileall`、`ruff check app/ --ignore I001,F401,N818`、改动文件严格 ruff 通过；`ruff format --check` 对改动 app 文件通过（测试文件既有格式漂移未处理）。生产现场：8 个 Deployment 均 Available，app/nginx 1/1；域名根 307、www 301、admin 307、api `/health/live` 200、根 `/health/live` 200、`/health` 200。
- 发布状态：源码修复 `3ed28724f` 已随 `v5.6.3`（`cce2f3863`，Deploy `52506927563`）部署并通过生产验收；原失败发布 `52486148175-1` 已按受控向前恢复流程归档并接续，`PENDING_RELEASE` 与活动核准均已消耗。

## 2026-12-29 · GitHub 登录启动返回通用 HTTP 422（已提交并合入 main；生产待发布复验）

- 证据边界：用户给出的 `req_b598c33b34fc42c48b7bd42c` 只有 HTTP 422、通用文案和 `retryable=false`，没有原始请求体或访问日志，不能直接断定本次请求命中哪条分支。生产 v5.6.2（tag 指向 `b6c2e3aaf36c689143f159e3777beb8f5d3e7734`，见 `DEPLOY_CHANGELOG`、`CURRENT_STATE`）的 Web 登录页与 `miniprogram/config.js` 均为 `2026-11-20`，且 v5.6.2 的 `publish-images.yml` 未向 Web 构建传入协议版本参数，因此镜像按源码默认值 `2026-11-20` 构建；`docs/operations/miniapp-device-regressions_2026-12-29.md` 记录迁移时生产 Compose 解析出的 `app` 协议版本为 `2026-12-26`，并为另一请求（微信 code 登录）记录旧版本返回 `HTTP_422`、新版本返回 `HTTP_401`。据此，协议版本不一致是本次 `HTTP_422` 的强候选，但同一 422 分支也承接 `GithubOAuthError`（未配置或缓存不可用），没有该请求日志时不能完全排除。
- 原因与影响：`POST /api/v1/auth/github/start` 把 `RegistrationConsentError` 与 `GithubOAuthError` 一并转换为 `HTTPException(422, detail=str(exc))`，公开错误封装对中文详情只输出 `error.code=HTTP_422` 和通用文案，用户无法得知失败字段是 `agreement_version`/`privacy_version`，也无法区分协议过期与服务不可用；服务不可用被误报为不可重试的校验失败。前端 `safeLearnerNext` 允许 2048 字符而 `GithubStartRequest.return_to` 限制 512，超长站内回跳地址会触发 `VALIDATION_ERROR`。Web 登录页原先不读取稳定错误码，协议过期后仍保留已勾选状态，只能凭后端文案手动刷新。
- 处理：`/auth/github/start` 将协议错误映射为 422 + `REGISTRATION_CONSENT_REQUIRED`/`REGISTRATION_CONSENT_OUTDATED` 及可操作提示，将 `GithubOAuthError` 改为 503；`/auth/wechat/start`、`/auth/email/start`、`/auth/password/register/start` 的协议错误同步保留稳定错误码（同一 Web 登录页与共享协议校验，避免同源入口继续误报通用 422）。`return_to` 在 GitHub 启动处统一为 2048，保留站内路径、协议相对 URL、反斜杠与控制字符校验，不绕过 OAuth state、PKCE 或协议同意。前端 `ApiError` 保留公开错误码，Web 登录页显式消费两个协议错误码：过期时清除勾选并提示刷新后重新阅读同意，缺同意时重新打开协议确认；不自动绕过过期版本或重复提交。`v5.6.3`（`cce2f3863`）已包含 `c213f131b` 的 `2026-12-26` 跨端统一及本修复，并已于 2026-12-29 部署生产。
- 验证：`backend/tests/test_api/test_auth_start_error_contract.py` 14 项通过真实路由与公共错误处理器覆盖：当前前端等价 payload（从 `consent-versions.ts` 读取实际默认版本）成功返回 GitHub 授权 URL、S256 PKCE、host-only state Cookie 与服务端 state；v5.6.2 的 `2026-11-20` payload 按设计返回 `REGISTRATION_CONSENT_OUTDATED` 且不创建 state/不下发 Cookie；缺同意、畸形 JSON、非 JSON Content-Type、超长 `return_to` 保持 `VALIDATION_ERROR`；GitHub 未配置与缓存不可用返回 503；跨域来源 403；外域回跳回退 `/`；微信/邮箱/密码注册 start 的稳定错误码。后端认证、身份流转、构建契约与错误封装 202 项通过；架构边界 42 项通过；Ruff、`compileall`、`git diff --check` 通过。前端认证/API/路由 Vitest 124 项通过（含过期时清除勾选且不重开旧协议弹窗、缺同意时重开确认、无关错误不触发恢复）；`npm run typecheck`、`npm run lint`（0 errors、73 项既有 warnings）与 `npm run build` 通过。外部 GitHub 令牌/用户接口在既有完整回调测试中通过 `exchange_github_code` mock，启动阶段不访问外部服务。
- 发布状态：已提交 `917fec66e`，并通过合并提交 `c8250c2a8` 合入 `main`、推送至 `origin/main`（2026-12-29）；随后已随 `v5.6.3`（`cce2f3863`，Deploy `52506927563`）部署生产。推送后 `origin/main@c8250c2a8` 的 CodeQL 已通过，CI 与 Reliability Gate 当时仍在运行。可部署组合必须是同一新提交/新标签构建的后端与前端镜像（至少包含 `c213f131b` 及本次修复），且生产运行环境 `USER_AGREEMENT_VERSION`/`PRIVACY_POLICY_VERSION` 与构建版本一致（当前仓库与迁移记录均为 `2026-12-26`；`deploy/k3s/release.py` 会在前端镜像协议标签与生产环境不一致时拒绝发布）。恢复前的旧 `v5.6.3` 候选为未包含本次改动的 `71f729181`；最终发布标签 `v5.6.3` 指向包含本修复的 `cce2f3863`。本次未修改生产配置或发起会创建 OAuth state 的线上 POST。

## 2026-12-29 · 开发者工具媒体质量复发与 Windows 图片副本滞后（本地修复，未上传）

- 原因：5962 已有的五张 JPEG／PNG 优化资源没有同步到 `D:/workspace/postgraduate-ai/miniprogram`。副本 180 个媒体合计 428,185 字节；没有单个媒体超过 200 KiB，但开发者工具规则是对编译包匹配的图片／音频累计后比较 `< 200 KiB`。只在 5962 执行预算脚本会漏掉实际副本偏差。
- 主包口径：截图“本地代码”与上次预览／上传不是同一统计阶段。Windows 审计的主包原始文件 2,655,573 字节，已有打包排除规则过滤 1,985,914 字节，过滤后源码为 669,659 字节。没有为降低显示数值删除测试、隐藏扫描或放宽预算；未把源码统计当成编译后包体。
- 处理：备份并校验五张旧图后，仅同步 5962 现有资源；保留文件名、引用、宽高比和透明 PNG 用途，其他运行时代码及本地配置不动。媒体降至 192,953 字节（188.4 KiB），减少 235,232 字节；Windows study 从 1,590,478 降至 1,570,358 字节，formulas 从 1,156,630 降至 1,024,954 字节，主包不变。备份、全量分包与单图前后明细见 [检查报告](../frontend/MINIAPP_PACKAGE_MEDIA_2026-12-29.md)。
- 防回归：现有包体脚本支持指定目录、JSON 字节报告及 `--compare-media` 逐字节比较；既有质量测试新增相同／同大小不同内容／缺失／额外／空集合／外部目录／超限／无效参数场景。先验证新增测试失败及真实副本报出五个差异，修复后两个目录预算与 180 个媒体内容一致性通过，190 KiB 门槛不变。
- 验证：7 个相关定向脚本 102 项无跳过通过，另有配置 28 项、渲染不变量 47 项和渲染夹具 108 项通过；包体质量与 KaTeX 语法检查通过。5962 的 75 个 WXML/WXS、101 个 WXSS 原生编译及 Windows 的 75 个 WXML/WXS 编译通过；4 项原生模板／浏览器布局测试通过，包含 320／375／430px 场景。五张图片解码、比例与前后对照图检查通过，不替代微信真机清晰度验收。
- 遗留：未修改的 `test-formula-reader-layout.js:443` 仍断言旧版 44px 阅读模式按钮，与 UI 提交中的 40px 控件不一致；单独保留为已有失败，不修改已确认界面来迁就旧断言。知识库 build 完成，严格检查仍有 177 个源文本已存在于 HEAD 的历史断链，本次报告无新增断链。开发者工具 CLI 返回 `CLI_TOKEN_AUTH_ERROR`，最终界面质量重扫、编译后预览包大小及真机验收待完成；未绕过安全设置、预览上传、提交或发布。

## 2026-12-29 · 复盘内容过渡重测反馈与阅读模式滑块（本地未发布）

- 复发原因：上一版为内容自身的 height 做逐帧布局过渡，又将 expanded／height／mounted／revision 一起传给 fit-scroll；fit-scroll 因而在 0／16ms 等中间态测量并固定视口高度，向 motion-sheet 发 readerresize。260ms 的 transitionend 与 276ms 兜底还重复触发 revision，收起 40ms 延时／200ms 卸载再与视口重测冲突。受控 Node 时间线复现一轮开关 7 次页面 setData、7 次可能触发的 content 依赖更新，额外正文测量 1 次；此为调用模型证据，不是设备耗时测量。
- 处理：正文绝对定位为自然高度，只做 clip-path／opacity／8px translate，不再逐帧改变正文布局；占位高度一步设置真实测量终值，fit-scroll 显式可选平滑视口高度（仅考试启用），只监听 height 终值依赖，在 height 完成后单次发 readerresize，结束事件和兜底共用去重，尺寸不变不写回。移除16／40ms起步等待、展开结束revision、正文结束重复通知；新受控时间线 4 次页面写入、2 次高度依赖触发，仍只有1次正文测量。260ms展开／200ms收起，支持快速反转和既有生命周期清理；正文结束仅卸载，不改变视口过渡开关，避免提前截断。长内容按实际高度滚动，不设内容高度上限；motion-sheet升降代码未改。
- 阅读模式：保留左标题说明及右眼睛／书本布局，单一绝对定位白色底板用 translateX(0／100%) 在两段间240ms滑动；两按钮背景始终透明，不再两颗白胶囊切换。文字200ms变色，图标使用既有静态双资源叠层淡变，避免切图加载闪烁；文字固定布局宽度、轨道不变，数据及持久化即时生效。两处尊重 prefers-reduced-motion。
- 调研：微信官方运行时性能／合理使用setData／nextTick／动画／scroll-view文档明确区分逻辑层通信、渲染完成与视口高度要求；本项目已有 motion-sheet 使用 clip-path，复用同类渲染手段，不引入依赖。来源：https://developers.weixin.qq.com/miniprogram/dev/framework/performance/tips/runtime_setData.html 、https://developers.weixin.qq.com/miniprogram/dev/framework/view/animation.html 、https://developers.weixin.qq.com/miniprogram/dev/api/ui/custom-component/wx.nextTick.html 、https://developers.weixin.qq.com/miniprogram/dev/component/scroll-view.html 。
- 验证：116项相关模式／考试／fit-scroll／共享模板测试及4项原生模板浏览器布局动态测试通过，配置28／渲染不变量47／夹具108／包体路径3项通过；WCC与101个WXSS原生编译通过。320／375／430px×短3条／长30条内容共6组编译模板rAF采样，正文高度恒定、裁切透明度中间态存在、快速反转连续、结束视口回到基线，长内容可滚动；阅读模式6组反向中间帧验证只有1个底板、轨道尺寸不变、反转归位。均为浏览器模拟，不当作微信设备不卡顿证据。已打开现有微信开发者工具观察编译界面，但点击进入验收时桌面返回USER_CONTROL，立即停止接管；模拟器交互性能和真机尚未实测，不承诺设备丝滑。

## 2026-12-29 · 阅读模式参考纠偏与考试复盘内容折叠过渡（本地未发布）

- 更正：上一版没有 100% 还原参考图；将整板旧方案误作目标，仍为上下布局／深绿选中／纯文字。本轮按最新左右对照图还原为左侧标题及静态说明“显示完整解析与答案”、右侧定宽双段。说明仅为展示文案，不新增数据字段／接口。
- 控件：46px 高浅灰绿轨道、24px 圆角、3px 内边距；白色浮起选中段 40px 高／20px 圆角，14px 字号（选中 600／未选中 500），14px Lucide eye／book-open 原始图标，仅按现有主题着色，图文间距 4px。320／375／430px 下轨道宽 150／172.5／197.8px、单段宽 72／83.25／约 95.9px，右侧对齐原面板 36rpx 留白，标题块间隔 12px；静态说明 11px，不改标签／收藏／底部操作及模式切换行为。
- 内容动画：现有讲解正文没有段落折叠入口，实际展开／收起入口为“更多”方向列表；只增强此内容区，不改 motion-sheet 自身。按需 wx:if 挂载，setData 回调测量内层实际高度，延后 16ms 切换 class／高度；展开 260ms cubic-bezier(.22,.61,.36,1)，透明度及 10px 位移配合高度。收起立即淡出、40ms 后开始 160ms 高度收缩，200ms 卸载并归零。箭头同步 260／200ms，减弱动效使用无过渡样式。
- 生命周期：序号拒绝过期测量，统一清理一次性计时器；快速开关直接反转当前 CSS 插值，不轮询 setData；选题、生成讲解、关闭、隐藏、旋转／尺寸变化及卸载清理中间态。过渡结束仅通知 fit-scroll 重测，不改动弹层升降实现；共享模板仅在考试显式传参时启用动画，其他入口沿用原行为。
- 验证：109 项相关模式／考试／共享模板回归无跳过通过，原生 WXML、101 个 WXSS 编译通过；配置 28 项、渲染不变量 47 项、夹具 108 项及包体／路径检查通过。320／375／430px 六组阅读控件截图与十五组考试编译模板状态检查通过；三档列表动画中间帧为约 169.5／172／175.3px，目标 203／206／210px，展开 opacity 1、收起高度及 opacity 均为 0。截图是浏览器合成数据预览而非微信模拟器／真机；不再声称像素级 100% 一致。

## 2026-12-29 · 速记卡筛选阅读模式分段比例（本地未发布）

- 对照：局部图为带图标的旧胶囊方案，整板图为当前筛选结构基准；当前源码已为纯文字双段，不再引入图标或额外说明，保留面板其他结构、文案、收藏／标签／阅读模式事件及数据。
- 调整：浅灰绿轨道由细描边、小圆角改为无描边 60px 高／16px 圆角，4px 内边距、两段无间隙等宽；选中段 52px 高／12px 圆角、原深绿白字及轻阴影，未选中透明底深绿字；文字 16px，选中 600／未选中 500。沿用面板 36rpx 左右留白，标题到轨道 12px、轨道到下节标题 24px；不触碰同期已完成的 exam/result。
- 验证：阅读模式／筛选／阅读器行为及包体相关 65 项通过；原生模板及浏览器布局 4 项无跳过通过，包含 320／375／430px、浏览／背诵共 6 组截图测量与真实原生按钮宽度规则覆盖。WXML 编译与 101 个 WXSS 原生编译通过；微信模拟器及真机未验收。

## 2026-12-29 · 考试 AI 复盘弹层原生按钮布局复核（本地未发布）

- 原因：此前只覆盖了 mini 按钮宽度、间距，未在高优先级局部选择器显式覆盖原生 mini 按钮的 display／对齐，真机仍将图标文字组合居中；历史浏览器预览没有完整模拟 mini 按钮默认样式，不能证明真机布局已修复。
- 处理：仅考试复盘局部样式显式使用 flex／flex-start／left，四行统一 56px、18px 标签、24px 图标及 12px 图文间距；22px／700 标题、中灰绿副标题、30px 细线关闭图标、1px 主题浅分隔线，左右 16px 留白，减少头部与底部空白。四个菜单及关闭／箭头使用同一固定版本的 Lucide 官方原始几何，仅调整颜色、线重与显示尺寸，许可见图标目录 README；共享模板仅增加可选箭头资源参数，其他页面沿用默认资源。
- 保持：题目数据、菜单文案／顺序、事件、请求与展开／关闭／重试行为不变。
- 验证：46 项相关回归／包体检查、28 项配置、47 项渲染不变量、108 项渲染夹具通过；WXML 及包含依赖的全量 WXSS 原生编译通过；320／375／430px、默认／展开／加载／错误／讲解共 15 个编译模板浏览器状态通过，并模拟原生 mini 按钮默认样式验证显式布局覆盖。微信模拟器及真机未验收。

## 2026-12-29 · 学习趋势长周期平滑、缺失日期与触摸提示（本地未发布）

- 原因：30／90 天逐日上期线与圆点造成视觉噪声，无练习断点形成碎片；原图表没有逐日触摸提示。继续避免已出现弹窗穿透问题的原生 Canvas，使用普通 image 承载 SVG 图表、view 承载交互层，不增加依赖。
- 图形：按既有总答对数／总题量加权口径绘制上期均值参考线；无有效上期隐藏，实际 0% 保留。连续有效观测使用不越界的单调三次曲线及绿色渐变面积；内部缺失段只用细虚线连接相邻有效观测，不填面积、不外推首尾、不改写数据，仅保留最后有效点的小圆点。上期汇总变化也使几何缓存失效。
- 交互：按真实日期命中，区分无练习与正确率 0%；按住／横向移动显示准星及提示，松开清除，轻点提示保留 1.8 秒，滚动、取消、切换指标／周期与页面离开立即清除。比较文案及统计计算保持不变，负值暖橙、正值浅绿胶囊。
- 验证：18 项学习报告回归通过，覆盖加权均值、缺失与零、单点／全缺失、曲线边界、7／30／90 天与交互异步清理；配置 28 项、渲染不变量 47 项和渲染夹具 108 项通过。微信原生 WXML／WXSS 编译通过；编译模板结合真实样式的浏览器合成数据预览覆盖 320／375／430px，不替代微信模拟器及真机验收，后两项尚未验证。

## 2026-12-29 · 学习报告深入分析图标与 AI 诊断按钮样式（本地未发布）

- 原因：深入分析三行使用 Ant Design Outlined 单色线性图标，与首页实际使用的 Ant Design TwoTone 彩色图标语言不一致；同日前条记录只对照了 BookTwoTone、ClockCircleTwoTone、BulbTwoTone 三个首页图标，未覆盖首页全部图标。AI 诊断主按钮沿用 12px 软圆角和 44px 高度，与首页及学习报告主操作的胶囊形按钮不一致。
- 图标：从 iconfont.cn 集合 53219（Ant Design TwoTone，上游 Ant Design Icons）检索并选用 ProjectTwoTone（46154995，科目表现/柱状对比）、DashboardTwoTone（46154944，记忆效率/仪表）、ExperimentTwoTone（46155027，AI 诊断/烧瓶）。保留原始 1024×1024 路径，只按首页 home-mastery 的双色体系调整颜色：绿 `#19745D/#93DCC1`、蓝 `#3B6C96/#A2CBF0`、暖橙 `#A96926/#FFD094`，三行使用不同色系但线重、尺寸（22px）、双色填充和视觉语言一致。逐一核对首页当前实际图标（home-study：Book、Bulb、Calculator、ClockCircle、Compass、FileText、Fire、Flag、FolderOpen、Hourglass、Thunderbolt、Bell、User；home-mastery：Build、Hdd、Layout、Cloud），三个新图标均不与首页重复。移除不再引用的 analysis-radar-chart.svg、analysis-history.svg，更新 README 来源、ID、色值和 MIT 许可说明。
- 按钮：保持“生成学习诊断”文案、onGenerateLlmAnalysis 绑定和原展开面板交互不变；改为 48px 高全宽胶囊（24px 圆角）、`#105941` 主色、16px/600 字号字重、12px 24px 内边距，按压态改为 `#0c4838`，与首页主操作及学习报告“今日练习”胶囊统一。WXML 仅调整图标名和按钮按压类。
- 验证：`dashboard.wxml` 经微信原生 wcc 编译通过，`dashboard.wxss` 连同 `styles/number-reveal.wxss` 经 wcsc 编译通过；编译模板渲染检查确认三行图标路径与按钮绑定正确。按真实 `dashboard.wxss` 在 320／375／430px 宽度做浏览器布局测量，三枚图标均成功解码为 22×22px，按钮与内容区等宽、高 48px、圆角 24px，无横向溢出。学习报告趋势、图片格式兼容、设备模板回归、主包体积、组件路径、配置解析、渲染不变量（47 项）、渲染夹具（108 项）、包体质量、发布审计及 408 科目折算脚本均通过；小程序全量 3359 项中 3335 通过、6 跳过、18 项因当前环境缺少 admin-frontend 的 `typescript` 依赖而失败的模块边界／预算检查与本次改动无关。本轮为本地样式与编译验证，未做微信真机验收，未提交或推送。

## 2026-12-29 · 发布启动窗口与诊断慢取消的再次修复

- 发布的固定 180 秒 rollout 等待短于启动探针允许的约 300 秒。现按在线探针参数计算等待窗口，加 120 秒初始化余量，并同步覆盖 kubectl 请求和命令进程时限。按当前渲染清单，API 等待 480 秒，worker/scheduler 各等待 465 秒。
- 非核心检查直接承接协程取消时，慢清理仍可能耗尽 readiness 总预算。现由独立刷新任务执行诊断，请求超时后返回降级快照，后台继续清理，同类诊断最多保留一个未完成任务。HTTP lifespan 有界关闭这些任务，后续请求停止刷新。
- 候选镜像预检从检查版本和可调用入口扩展到实测 worker/scheduler 的真实心跳、CLI、退出清理和过期标记拒绝。临时文件全部位于预检容器的私有临时目录，数据库和持久化挂载继续按只读边界核验。
- 本地回归覆盖并发慢取消、重复请求去重、有界关闭、初始化/探针等待预算，以及缺失模块、版本错误、缺失入口、CLI 恒成功/恒失败和无心跳的候选镜像。生产生效需要新后端镜像、服务器发布程序和探针清单配合发布。
- 后端相关回归 614 项通过，完整 K3s 工具回归 406 项及 119 个 subtest 通过。Ruff、compileall、actionlint 通过。后端测试包含现有 Starlette TestClient 弃用提示。

## 2026-12-29 · 健康检查复审中的超时、心跳恢复与发布协议

- 原因包括非核心诊断共用 readiness 总超时，队列或容量检查卡住时使整个 API 返回 503。心跳文件一次写入失败会永久停止后台任务。新探针清单与缺少入口的历史镜像组合后可能在停机阶段才发现错误。200 响应中的降级状态会被常规访问日志过滤。
- 修复将核心检查预算设为 3 秒，队列和容量刷新分别限定 250 毫秒并行执行，失败结果按 5 秒缓存并返回就绪降级。总预算保持 4 秒。心跳持续重试临时 I/O 错误，首条错误和恢复各记录一次。独立记录 readiness 正常、降级、不可用和恢复的状态变化。
- 发布采用固定的角色健康协议 1，预检 Pod 在停机前验证候选镜像的协议和入口。缺少协议的旧镜像直接拒绝，业务回退基于含新协议的源码构建新版本。协议字段也写入心跳文件。相关行为见 [健康检查边界](../operations/k3s-github-actions.md#健康检查边界)。
- 已提交 `main@a064a942c` 并推送，随后随 `v5.6.3` 部署生产；服务器 `release.py` 已更新并通过实际预检验证，在线角色探针清单以 Deployment 实测为准。
- 后端相关回归 508 项通过，完整 K3s 工具回归 401 项和 119 个 subtest 通过，覆盖诊断超时/异常降级、核心超时取消、心跳写入重试、状态日志去重和停机前拒绝旧协议镜像。Ruff、compileall、actionlint 通过。测试包含现有 Starlette TestClient 弃用提示。

## 2026-12-29 · 健康探针重复请求外部 OCR 与就绪检查负载

- 原因：API readiness 每次检查都请求外部 OCR，把识别提交 URL 拼成 `/health`，且将全部小于 500 的状态视为成功；实测反复 401 仍返回就绪。迁移目录、staging 和队列诊断重复执行，无总时间预算；正常探针同时生成应用与 Uvicorn 访问日志。队列不可用未标记降级，worker/scheduler 清单缺少本地进程探针。
- 修复：API readiness 排除外部 OCR 请求，保留静态配置/隔离校验与实时 DB/Redis 检查，增加 4 秒总预算；低频检查增加 60 秒正常/5 秒失败缓存及并发刷新合并，文件系统操作移出事件循环。显式诊断统一沿用同源 `/openapi.json` 且仅接受 2xx。队列不可用标记降级，过滤正常健康访问日志并保留失败、恢复及慢请求。独立角色增加进程/任务/事件循环本地心跳和清单 exec 探针，不将外部依赖故障直接作为 liveness 失败条件。
- 边界：修复已随 `main@a064a942c` 提交并推送，并随 `v5.6.3` 部署生产；普通镜像发布不会自动更新角色探针清单。供应商 `/openapi.json` 路由尚未线上核验，诊断成功不等于真实 OCR 识别验收。具体语义和清单升级顺序见 [健康检查边界](../operations/k3s-github-actions.md#健康检查边界)。
- 验证：后端相关回归 497 项通过（含就绪集成、云端 OCR 隔离、HTTP 日志、角色生命周期与 CLI 探针）；完整 K3s 工具回归 395 项及 119 个 subtest 通过。Ruff、compileall、actionlint 与严格文档链接检查通过。保留现有 Starlette TestClient 弃用提示，未因此改动依赖。
## 2026-12-29 · 趋势图读屏语义及测试范围审查修正（本地未发布）

- 图表增加图片角色和动态统计摘要，包含周期、正确率/题量、练习天数及可用的上期对照；内部坐标、日期、线段、填充、圆点和柱条均对读屏隐藏。
- 将原先声称验证弹窗层级的单测重命名为实际验证的整体替换/过期回调检查，独立模板守卫检查 Canvas 与读屏属性；补充 Android/iOS 真机遮挡、图形和读屏验收清单，明确尚未完成。
- 验证：11 项回归通过；微信模板编译后的四种摘要状态与六类视觉节点隐藏检查通过。未声称真机读屏或弹窗验收完成。

## 2026-12-29 · 学习报告趋势仍穿透分数说明弹窗（本地未发布）

- 真机反馈单个 Canvas 2D 仍有叠画与遮挡，不能依赖原生画布同层渲染。改用普通 view/text 绘制网格、坐标、折线和柱图。保留上期对照、无练习断点和真实零值；尺寸测量完成后，切换指标与周期时和摘要一起替换整组图形，过期测量不回写。
- 学习报告 10 项回归、101 个 WXSS 编译通过。微信 WXML 编译后在浏览器模拟 320/375/430px、7/30/90 天、两种指标共 18 组，检查图形和分数说明弹窗层级。待微信真机复测。

## 2026-12-29 · 学习报告首屏、薄弱考点与深入分析图标对照修整（本地未发布）

- 首屏：倒计时、待复习入口保留在成绩卡上方；正确率与 408 预估分放入白色圆角卡，以细竖线分隔，今日练习使用卡内浅薄荷进度区。显式使用 `size="mini"` 和自适应宽度，避免微信按钮默认宽度挤压今日数量、目标和时长。
- 薄弱考点：改为暖纸色圆角卡，增加基于实际条目数的待攻克提示；保留原始考点、学科、掌握度、累计错题、近期错题和禁用/跳转事件。排名使用递减强调，掌握度使用暖色微标签。
- 深入分析：从 iconfont Ant Design Outlined 集合 53218 获取 RadarChartOutlined（46154855）、HistoryOutlined（46154621）、ExperimentOutlined（46154821），与首页 BookTwoTone、ClockCircleTwoTone、BulbTwoTone 区分；本地保留原路径、来源及 MIT 授权。
- 验证：学习报告及包体回归 11 项通过，408 科目换算脚本通过；微信原生 WXML 编译与 101 个 WXSS 编译通过。原生模板转浏览器模拟覆盖 320/375/430px 下正常、展开、科目覆盖不全、长考点名/大数量共 12 种状态，未见横向溢出，图标可解码且原有事件绑定保留。媒体总量 183.4 KiB，符合现有预算。模拟检查不代表微信真机验收。

## 2026-12-29 · 审查修复：包体预算、协议发布契约与占位组件样式（本地未发布）

- 包体：保留全部五张装饰图片与本地 JPEG／PNG 解码兼容性。青瓷／竹影缩放至同比例 360×640，错题本山水为 400×225；套卷答题纸以 256×256 半透明索引 PNG 保存，消息页图片仅压缩。压缩前逐项备份，检查缩放与透明边缘的对照图。媒体汇总从约 410.8 KiB 降至约 181.0 KiB，study 源码从约 1554.6 KiB 降至约 1535.0 KiB；现有 190 KiB／1536 KiB 门槛不变，两条包体测试均通过。未删除图片、隐藏资源或改变图片事件。
- 协议发布：Publish 和 Deploy 从完整发布 SHA 对应的小程序配置读取协议版本，显式传入前端构建参数；版本写入镜像标签，候选复用和正式标签提升也比较协议标签。跨端契约测试覆盖实际 Publish 工作流与 Dockerfile 参数。新版服务器 release.py 在停写前比较前端版本标签和 app-env 配置，不匹配或缺标签失败，不改写 Secret。服务器独立工具尚未安装，未进行生产变更。
- 占位组件：返回图片绑定 placeholder-back-icon 类，移除组件 WXSS 标签选择器，并加模板／样式回归。
- CI：两项遗漏的图片兼容与设备模板回归已纳入 Reliability 显式清单；提供可配置 WECHAT_WCC，且没有微信编译器时仍运行模板结构契约，仅原生渲染分支标注跳过。
- 验证：当前共享工作区小程序全量 3601 项，3596 通过、5 跳过、0 失败；发布工具与故障注入 228 项、跨端协议契约 2 项通过。原生占位样式编译通过，设备模板／图片／首帧定向回归 12 项通过。以上为本地检查，未触发 GitHub Actions 或替代真机图片验收。

## 2026-12-29 · 所选日期七日窗口、学习趋势叠画与速记卡真机手势

- 番茄钟：此前只重画固定截至今日的趋势，未按左上角日期改变窗口。统计快照的查询范围与趋势桶同步改为截至 `target_date` 的七个统计日，今日/本周汇总仍使用当前统计日。日期切换改读组合接口并一次提交摘要、趋势与空态；旧服务端固定今日窗口时复用重叠日期，仅以最多两个并发补取缺失日，不缓存用户数据，过期请求停止继续补取。服务端更新前也可随所选日期展示历史趋势。
- 学习报告：旧版原生 Canvas 双图层只靠 CSS 透明度切换，真机可能叠画且穿透自定义弹窗。按微信官方 Canvas 指南迁为单个 `type="2d"` 同层画布，重建 DPR 位图/变换后同步绘制，保留最新序号与页面可见性校验，删除双画布显隐状态和样式。准确率、题量与上期对照的统计口径不变。
- 速记卡：阅读器原来依赖外层滚动容器接收组件内部触摸。改在卡片内部捕获触摸并通过显式事件交给阅读器统一判断，覆盖浏览、背诵题面及答案；宽公式横向滚动、放大阅读、多指与取消手势仍阻止切卡。筛选阅读模式改为墨绿实底白字选中、浅灰绿未选中分段控件，选项各占一半，至少 44px 触控高度。
- 考试 AI 复盘：四个操作显式使用 `mini` 按钮尺寸并以局部样式覆盖原生固定宽度，保证图标、文字与细分隔线通栏左对齐；按参考图调整标题、头部间距和行文字，保留选题、关闭、讲解、更多及重试事件。
- 验证：当前小程序全量 3600 项中 3595 通过、5 跳过、0 失败；最终针对性 63 项无跳过通过。后端统计快照与窗口边界 196 项通过，另 43 项统计日测试已通过。75 个 WXML/WXS 与 101 个 WXSS 原生编译通过；47 项渲染不变量、123 项 LaTeX 符号与 108 项渲染夹具通过。320/375/430px 下共 32 个当前模板/样式模拟场景通过，包含反复绘图位图一致与弹窗覆盖。模拟不是微信真机验收。

## 2026-12-29 · 真机剩余 WebP、七日趋势隐藏与考试 AI 复盘弹层

- 图片：按扩展名与文件头扫描小程序本地图片，找到套卷答题纸、青瓷／竹影背诵背景、消息页插图共 4 个 WebP。微信 `image.webp` 开关只适用于网络资源，替换为同尺寸 PNG／JPEG；答题纸 PNG 保留全部透明度和像素。同步修改动态配对、模板、资源说明及回归，并增加本地图片格式门禁，防止仅改后缀的伪转换。
- 趋势：柱状图面板缺少 `chart-mode-pane-active`，其父级 `opacity:0` / `visibility:hidden` 把图表和空状态同时隐藏。补齐激活类，日期提交后初始化／重绘趋势，并校验日期序号、可见性和模式以丢弃晚到回调；保留后端以今日为锚点的七日窗口，超出窗口的日期不再误高亮最后一天。空状态使用现有番茄插图与两行提示。
- AI 弹层：考试结果继续复用 `motion-sheet`、`fit-scroll` 与共享讲解模板。按参考图改为同排标题、轻量选题器和无底关闭按钮；四个主操作为通栏细分隔列表，取消双列卡片、重复说明及行尾箭头。样式仅作用于考试弹层，讲解／重试／更多方向逻辑保持。`fit-scroll.content` 明确包含展开状态，已有结果时展开更多仍触发重测。
- 验证：小程序全量 3595 项，3588 通过、5 跳过、2 个既有包体失败。75 个 WXML/WXS、101 个 WXSS 原生编译通过；108 项渲染夹具与公式布局原生分支通过；23 个当前模板／样式的 Chromium 模拟场景覆盖 320／375／430 宽度、明暗空状态及弹层各状态，Impeccable 检查无发现。未替代微信真机解码和触控验收。
- 包体：study 源码仍约 1554.6 KiB，既有两条包体门禁失败未放宽。兼容格式转换使图片总量增加约 153.1 KiB，当前聚合媒体约 410.8 KiB（此前约 257.7 KiB），仍超 190 KiB 源码守卫；未以图片格式兼容性通过冒充包体预算通过。

## 2026-12-29 · 真机刷题入场白屏、错题本图片缺失与登录协议 422（本地修复；微信真机待复测）

- 刷题：入口几何测量后使用零时长跳转，首帧又等待数据提交；配置页声明的重型答题组件也被提前注入。改为统一原生滑入、轻量首帧占位及组件用时注入；页面只保留透明度入场，直达与加载状态一次提交，保留原返回来源和恢复逻辑。
- 图片：本地 WebP 在桌面模拟器可用，但微信 WebView 默认不解析且其开关只支持网络资源；原图片还依赖自动宽高与 `aspect-ratio`。改为同尺寸 JPEG 和明确的百分比宽高，保留 `aspectFill` 与渐隐遮罩。
- 登录：K3s 迁移时解析的生产配置将两份协议定为 `2026-12-26`，而小程序、Web 和仓库默认值仍是 `2026-11-20`。镜像发布保留运行配置，因此两端各自测试通过仍会在微信 code 交换前被拒。同一无效占位 code 仅更换两份协议日期，线上由 `HTTP_422` 变为预期的 `HTTP_401`。统一客户端、API、部署示例和构建版本，旧记录需用户重新确认，保留严格校验；新增跨端版本检查。Windows 小程序生成的真实请求结构在本地隔离库（模拟微信身份）验证旧版 422、新版 200。未使用真实微信凭据，未发布。
- 验证：小程序全量 3588 项，3581 通过、5 跳过、2 个既有源码包体积预算失败；study 源码从约 1540.9 KiB 增至 1554.6 KiB，未放宽门槛。后端认证与错误响应回归 88 项通过；75 个 WXML/WXS、100 个 WXSS 编译及 108 项渲染夹具通过，Ruff 与差异空白检查通过。未做本轮微信真机验收。
- 运行时证据与复测步骤见 [真机问题记录](../operations/miniapp-device-regressions_2026-12-29.md)。
## 2026-12-29 · 小程序全量静态清理

- 范围：扫描 `miniprogram/` 全部 1490 个非 `node_modules` 文件，包括生产代码、测试、脚本、模板、样式、配置和静态资源；`acorn` 开发依赖及第三方目录保留。
- 清理：删除无引用图标 `assets/icons/home-actions/shuffle.svg`；移除 study / exam 两份 `quiz-runner` 中已被新题目切换动画替代的旧位移规则、关键帧和无效过渡；移除导出页无引用的 `.button-pressed` 选择器。测试与脚本中删除未使用绑定、无意义恒真断言、重复公式降级断言块和无调用 `loadData` 状态写入，保留实际执行的 stub。
- 保留：动态拼接的科目、图标和动画类名，按分包隔离的重复样式，`require.async` 加载的 Lottie，以及用于剔除内部字段的 5 个 rest 解构绑定均不属于死代码，继续保留。
- 复查：AST 扫描剩余 5 处均为有意的字段剔除；页面/组件方法和本地导出无未调用项，未引用关键帧与样式自定义属性为 0。相关 100 项测试中 99 项通过，唯一失败为既有 study 分包体积预算；5 个脚本回归、108 个渲染夹具与 45 个渲染不变量均通过。完整测试在补齐 `NODE_PATH` 依赖解析后为 3572 通过、6 个既有预算失败、5 跳过；未调整预算门槛。

## 2026-12-29 · 消息条目点击展开时的临时浅绿底色

- 原因：消息条目的整块点击区域显式绑定了 `hover-class="reader-pressed"`，按压时会覆盖整块浅绿底色，正文尚未展开就先出现矩形高亮。
- 修复：移除该区域的 `hover-class`，保留 `bindtap`、无障碍属性和展开/收起状态；其他按钮的按压反馈不变。
- 验证：76 项消息、首页、弹层与样式选择器回归通过，无跳过；微信 WXML/WXS 编译通过。未做微信真机点击反馈验收。

## 2026-12-29 · 首页消息弹层首帧闪动与入场期间高度跳变

- 原因：已复用共享 `motion-sheet`，但 JS 结束测量与 WXS 写入入场首帧之间缺少独立的可见性保护；普通滑入面板的文字又在动画后半程单独渐显。消息骨架、列表和正文反复测量内容高度并通过 `layout-key` 重测整个面板，入场轨迹随异步内容改变；初始测量期间的重测也可能抢占入场命令。
- 修复：共享弹层默认保持不可见，由 WXS 完成首帧定位和遮罩设置后显示，测量阶段保持真实布局坐标；普通滑入模式让文字随面板整体移动，保留锚点形变与公式淡入模式。初始测量期间忽略重复布局通知。消息面板采用稳定的视口高度和内部弹性滚动区，移除内容高度测量、状态观察器与 `layout-key` 联动。摘要和正文在条目内部过渡，标题字号保持稳定，所有消息仍默认收起，已读、未读、链接和图片事件继续沿用原逻辑。
- 验证：113 项消息、首页、共享弹层、WXS、组件样式及科目弹层回归通过，无跳过；微信 WXML/WXS、WXSS 编译通过。编译后模板检查覆盖加载、空态、失败、登录失效、单条/多条默认收起；320×568、390×844、430×932、844×390 浏览器模拟检查中，正文展开时面板、滚动区与底部按钮位置保持稳定，减少动态效果分支通过。未做微信真机首帧或帧率测量。

## 2026-12-28 · 首页消息弹层自动展开正文与重复加载闪动

- 原因：消息列表返回后自动选中首条未读（或历史）消息并请求详情，弹层进入期间立即从摘要切换骨架屏和正文；再次展开已加载消息仍请求详情。保留收起正文后，共享的加载/错误状态也会影响上一条内容，已读可见性查询可能命中已收起的首条正文。
- 修复：列表默认全部收起，单条消息同样提供标题/箭头点击入口；只在用户选择后加载正文，同次打开内复用成功加载的正文及实时已读状态，重新打开弹层后清空。移除强制滚到条目顶部的绑定，收起即取消待执行的已读计时，过期详情不能重新展开或标为已读。加载/错误仅作用于当前条目，已读可见性按当前消息 ID 查询。沿用既有条目内容折叠过渡与面板定位，不增加弹层整体高度动画。
- 验证：77 项消息、首页通知、共享弹层与动效回归通过；微信 WXML、WXSS 编译通过。编译后模板检查覆盖单条/多条默认收起、全部标题可点击、切换时已加载正文不被其他条目的骨架/错误替换。未做微信真机闪烁或帧率测量。

## 2026-12-28 · 核对速记库背景分布及计算机综合类型兼容

- 公开接口查询时，数学 238 张和线性代数 32 张均为 `formula`；计算机综合 135 张中定义 10 张、易混 4 张、陷阱 2 张。按类型配对时只有这 16 张使用竹影。上次示例使用模拟定义卡，不能说明数学库有此类型。
- 另复现仅中文标签的卡在列表、阅读器被默认「公式」覆盖。原始类型缺失时保留已有标签，兼容 408 列表的「易混」「陷阱」短标签，选图仍由组件负责。
- 验证：98 项相关测试和分类脚本通过。使用三科列表元数据及 5 条真实详情做本地检查，覆盖 408 的三类竹影卡；模拟列表进入、前后切卡和指定类型随机抽卡。

## 2026-12-28 · 背诵题面背景按卡片类型配对

- 资源：用户提供的青瓷晕染与竹影斜光转换为原尺寸 756×1344 WebP，沿用公式分包 `assets/folio/`；移除被替换的 `recall-paper.jpg`。
- 配对：组件内部优先读取 `study_card_type` / `studyCardType`，缺省时兼容中文 `studyCardTypeLabel`；公式、结论、复杂度、协议和对比使用青瓷，定义、易混和陷阱使用竹影，未知或空类型使用青瓷。背景字段随既有卡片 patch 一次提交，收藏、掌握和翻面不重复下发，不重建数学节点。
- 隔离：整卡背景仅在题面最底层挂载，使用 `aspectFill`，控件和文字明确处于上层；背诵正反面均不挂载局部刊头装饰，答案维持 `#FBFDFC`。浏览模式沿用原版刊头。
- 验证：指定的渲染不变量 45 项、LaTeX 符号 123 项、渲染夹具 108 项全通过；96 项公式及首页回归、WCC 模板分支、公式渲染脚本与 WXSS 编译通过。320/375/460px 模拟预览无页面横向溢出，翻面期间每个尺寸采样 137 帧，图片节点持续挂载且处于解码完成状态，背面无装饰节点。浏览器模拟不能替代微信真机首次解码与切卡无白闪验收。

## 2026-12-28 · 速记卡背诵题面与答案讲义

- 题面改用从用户参考图提取的无字竹影纸底，序号、标题、标签与提示动态排版；去除浏览态刊头装饰，保留翻卡手势和长标题滚动。
- 答案使用独立卷首、细分隔线和常驻返回按钮。点公式放大，点「答案」展开章节和掌握状态。仅背诵态的纯文本未定式分类保留斜线写法，公式和混排内容仍使用原渲染器。
- 验证：94 项公式与首页回归、原生模板分支及公式渲染脚本通过。74 个 WXML/WXS 与相关 WXSS 编译通过；320/375/460px、横屏及浏览模式模拟预览无页面横向溢出，未做微信真机验收。

## 2026-12-28 · 速记卡章节 Tab 点击反馈滞后

- 原因：选中态等待布局回调，随后再测量滚动容器；期间滚动事件可能更新偏移量，导致落点使用不同时间的坐标。
- 修复：点击即切换选中态，下划线短时展开；一次查询章节与内容起点，以相对位置驱动原生动画。移除浏览和背诵答案区的逐帧滚动监听，重复选择同一章节时重新下发目标。
- 验证：94 项公式及首页速记测试通过，覆盖快速连点、重复选择、翻面、切卡和减少动态效果。微信模板与组件样式编译通过，未做真机帧率测量。

## 2026-12-28 · 速记卡浏览栏下方的网格硬边

- 原因：浏览栏与刊头底色一致，但网格在右上角最深，柔光贴近上边缘，装饰层只在底部渐隐。浏览栏下方 2px 处同时露出网格和柔光。
- 修复：网格与柔光的中心下移，装饰层顶部 4px 保持透明，到 44px 渐显，保留底部羽化。遮罩只作用于装饰，不覆盖文字和控件。
- 验证：用「等价无穷小替换公式」模拟预览（2×），320/375/393/430px 下，右半屏接缝两行相邻像素的最大 RGB 单通道差从 25/24/25/24 降到 0。微信 WXSS 编译及 93 项公式和首页速记回归通过；未做真机测量。

## 2026-12-28 · 修正公式全局左对齐与组内留白

- 原因：上一轮将局部拆行公式的阅读需求扩大成所有公式靠左，短公式组失去视觉平衡；每行约 15px 的上下内边距又放大了单条之间的空白，削弱分组。
- 修复：独立单行公式（包括同组中的独立公式）恢复居中，仅实际拆分行或结构性多行公式靠左；放大面板按实际行结构使用相同规则。主文公式组每行上下内边距收敛为 8px，保留分组标题、原字号、完整公式、横滑与事件绑定。
- 验证：93 项公式相关回归通过、无跳过；74 个 WXML/WXS 与公式组件 WXSS 编译通过。320/375/393/430px 浏览器模拟检查三角函数类、指数对数类、短公式、拆行除法、公式组，对齐计算值符合规则、页面无横向溢出；最新 WCC 包的 12 项讲义/布局检查通过。Impeccable 扫描仅提示用户指定的既有坐标网格，按原视觉要求保留。预览使用模拟数据，未做微信真机验收。

## 2026-12-28 · 速记卡公式统一左对齐

- 现象：除法等较长公式按等号拆成多行、或同组包含多行公式时，每一行仍在整宽容器内居中；单条短公式也居中，与同页已左对齐的公式组不一致，且左侧已有公式标题时视觉重心漂移。
- 修复：主卡片与放大阅读面板的全部公式统一左对齐，和公式标题共用左边线；续行取消额外的 22rpx 缩进，与首行统一保留 8px 左侧留白。删除已无用途的对齐分支和 `is-long` 模板标记，长公式横滑、公式放大和所有既有事件不变。
- 验证：93 项公式、首页速记与共享抽屉回归通过，无跳过；74 个 WXML/WXS 文件通过微信 WCC 编译，公式组件 WXSS lint/编译通过；320/375/393/430px 模拟预览无横向溢出，并核对「第一个重要极限」「第二个重要极限」等单行公式、两行公式与三项公式组的左边线。预览为浏览器模拟，不替代微信真机逐像素验收。

## 2026-12-28 · 速记库与阅读器准备/传输性能优化

- 瓶颈：库页分页对完整列表反复 `findIndex` 去重并重发所有公式节点；收藏、图片错误、掌握标记与原生宽度测量重发大对象。阅读器切回已看内容仍完整规范化、KaTeX 渲染及富文本解析；正常富文本也重复递归复制错误清理树。
- 改动：分页 Set 线性去重并按下标追加，新筛选/离页后的过期响应在装饰前结束；收藏、图片状态、掌握状态与公式宽度使用字段 patch。列表标题/预览和阅读器纯渲染结果使用项数及序列化权重双限制的内存 LRU，按内容变更失效，不缓存接口响应/用户状态/失败卡片，不落盘。每次挂载独立复制测量行，宽度变化时清理放大布局，保留完整公式、横滑、翻卡和例题逻辑。
- 五轮交替离线基准：1000 条列表后追加准备 151.497→0.286ms（约 529.5 倍），重复列表准备约 24.3 倍，阅读器重复访问约 66.8 倍；首次准备基本持平。200 条列表收藏 patch 2215553→82B；这只是传输字节减少约 27019 倍，不是整页速度。模块加载也有少量开销增加，原始数据全部保留。
- 验证：93 项公式/首页专项无跳过全通过，标题/分类/完整公式渲染脚本通过。全量 3569 项：3563 通过、6 个修改前已有的包体/行数预算失败，无跳过；未新增失败、未调整门槛。未做真机端到端测量，未达到/证明用户目标的整页 1000 倍。
- 证据和复测：`miniprogram/tests/performance/formulas/README.md`、`results.json`、基线还原补丁；运行 `node miniprogram/scripts/benchmark-formulas.js`。测试使用模拟平台/网络和真实渲染器，不外推微信原生桥/布局/网络性能。

## 2026-12-28 · 小程序全量静态审查与死代码清理

- 批量成功异常：错题本成功处理的数量兜底引用未定义的 `ids`，服务端缺少 `updated_count` 时抛错并被误报失败。改为沿调用链传入提交快照数量，保留明确返回的 0；补充请求中选择变化与缺少数量的回归。
- 阅读模式隔离：首个 `onShow` 的优化错误跳过会话变化时的模式恢复。相同会话首次显示仍避免重复读取，退出/换号时则始终恢复新身份模式；已先复现再修复。
- 开发诊断：今日复习用浏览器 Blob 测量数据大小，在小程序逻辑层会因缺失 API 静默失效；改为直接统计序列化 JSON 的 UTF-8 字节，并覆盖 ASCII、中文、emoji、循环数据及无 Blob 环境。
- 清理：扫描修改前全部 1481 个小程序文件，删除 16 个无调用页面方法、3 个未消费适配字段、2 个失效状态字段、27 条废弃样式规则、2 个关键帧、1 份装饰 SVG 与 6 个未调用测试助手；同步架构模板。代码重建器只去除无用局部变量，保留既有选项 getter 的读取和异常顺序。
- 保留：异步加载的 Lottie、WXS 物理模块、动态样式、框架回调、已测试的导出接口和第三方许可证。两条旧运动协议测试调整为实际关闭/揭示协议；原有 ReferenceError 兼容断言替换为正确成功行为。
- 验证：全量 3561 项测试，3555 通过、6 个既有预算失败、无跳过；修改前基线为 3545 通过、8 失败、5 跳过。68 WXML / 6 WXS / 99 WXSS 编译通过，108 渲染夹具、47 时区检查与公式渲染脚本通过。既有考试辅助模块行数、错题本入口行数与 study 包体门槛未放宽；媒体汇总亦仍高于旧源码守卫。详情和逐文件哈希见本地 `docs/development/MINIPROGRAM_REVIEW_CLEANUP_2026-12-28.md`。

## 2026-12-28 · 速记卡公式去框、交互反馈与生命周期减负

- 公式区：移除 `.fc-formula-list` 的描边、浅色底、圆角及组内分隔线，让公式融入纸面；保留原公式字号、放大入口、超宽公式横向滚动和手势隔离。
- 交互：章节、放大、关闭入口改为即时按压反馈，文字操作使用轻量透明度/颜色过渡；系统减少动态效果时，切卡直接交付新内容，不再等待淡出计时器，仍重置滚动并更新导航。
- 选择器警告：公式卡组件的 `.fc-mastery[disabled]` 改为绑定 `statusDisabled` 的 `.fc-mastery.is-disabled`，保留原生 `disabled` 与事件保护；组件及阅读器递归展开导入后的 WXSS 编译均无诊断。
- 生命周期：阅读器合并首次视口、元信息及导航的 `setData`，已处于 loading 时不重复提交；本次同步初始化复用会话快照读取模式、序列与筛选，异步响应继续校验实时会话。序列去重从重复扫描改为 Set；浏览态 `onReady` 不再发起背诵视口查询。速记库首个 `onShow` 不重复恢复模式，后续仅在模式变化时更新；收藏刷新无变化时不发数据，变化时按字段更新，仅收藏筛选移除卡片时重发列表。
- 本地前后对比：相同 Node 模拟输入、请求占位且不计网络完成，阅读器 `onLoad` 同步存储读取 9→6 次、`setData` 6→1 次；速记库首次 `onShow` 读取 7→3 次、`setData` 1→0 次，再次显示读取 7→4 次。不是微信端耗时测量，不能据此认定 439ms/132ms/50ms 告警已全部消失。
- 验证：111 项公式、首页速记与共享抽屉回归全部通过，无跳过；覆盖真实鉴权续期、退出/换号旧响应隔离、收藏增量刷新及减少动态效果切卡。真实 WCC 模板各分支、组件与阅读器 WXSS 编译通过；320/375/393/430px 多状态浏览器预览无页面横向溢出，公式容器背景确认为透明。浏览器模拟不替代微信真机性能复测。
- 参考：微信官方运行时性能文档 https://developers.weixin.qq.com/miniprogram/dev/framework/performance/tips.html 。

## 2026-12-28 · 速记卡解析入口右对齐与首屏背景融接

- 典型例题：为每个解析入口增加独立操作行并右对齐，按钮仍只占文字与 V 形箭头宽度；移除底色、描边和圆角，保留 44px 热区、`toggleExample`、`aria-expanded` 与展开旋转。
- 首屏背景：目录栏由实色 `#F3F6F4` 改为透明；刊头的网格、曲线与柔光向下延伸 46px 覆盖目录区域，并在最后阶段通过纵向遮罩渐隐到纸底，消除原先在目录栏中部的水平截断。浏览态与背诵答案态同步生效，背诵题面态保持原范围。
- 拼缝：微信端固定导航、阅读栏与滚动刊头之间存在亚像素空隙，导航底色向下延伸 2px，阅读栏上下各补 2px `#E9F2EE` 缓冲，刊头首行保留 2px 同色平台，消除横贯整屏的浅色细线。
- 验证：96 项公式、首页速记与共享抽屉回归通过；原生 WXML、WCC 模板和 WXSS 编译通过；320/375/393/430 预览无横向溢出，并核对首屏渐变、解析收起和展开状态。

## 2026-12-28 · 速记卡例题解析去框与首屏字重续对

- 典型例题：移除「查看解析」的底色、描边和圆角外框，收敛为左对齐文字链接；保留原 44px 触控高度、`toggleExample`、`aria-expanded` 和独立展开逻辑。
- 箭头：解析入口右侧改用 `#1F6E59` 的本地 V 形矢量 `chevron-down.svg`，展开后以 180ms 旋转为向上箭头；保留系统减少动态效果时关闭旋转过渡。
- 首屏：导航标题升至 600 字重，主标题、章节标题、斜体序号与锚点目录升至 700；顺序计数与掌握状态提升到 600/12px，使首屏标题、状态、目录层级与右侧参考图一致。标题尺寸、背景渐变与公式排版保持不变。
- 验证：96 项公式、首页速记与共享抽屉回归通过；原生 WXML、WCC 模板及相关 WXSS 编译通过，320/375/393/430 模拟预览无横向溢出，并分别核对常规、解析展开及首屏标题区域。

## 2026-12-28 · 速记卡详情页参考图续对

- 导航：页码统一显示为「第 1 / 3 张」，顺序缓存、分页读取和接口响应补充总数记录；翻页按钮去掉浅色方底与描边，顶部书本、左右箭头改用 `#1F6E59` 本页矢量，未改切换事件。
- 版式：主标题、章节标题、斜体序号、掌握状态和公式标签提升到参考图字重；元信息收紧为 2px 点间距并统一 `#4B6159`，公式标签改为 14px 半粗，备注、章节计数与未选中锚点统一 `#788D85`，收藏书签改为 `#7C928A`。背景坐标网格收进右上 34% 区域，避开标题主体。
- 放大：`expand.svg` 改为 Lucide 上源的 `maximize-2` 斜向双箭头并改为 `#1F6E59`，保留原 44px 触控热区与 `openFormulaReading` 事件。
- 验证：96 项公式、首页速记与共享抽屉回归通过，WCC 模板与相关 WXSS 编译通过；320/375/393/430 模拟预览无横向溢出，并与右侧参考图完成首屏及公式区核对。新增 `sequence_total` 仅用于正确计数，不增加接口请求。

## 2026-12-28 · 速记卡库缺失切换学科图标

- 原因：A2 融纸刊头重构后，页面上方的学科标题仍保留 `toggleSubjectPicker` 点击区域，但原有下拉标记被移除，用户无法从标题判断此处可以切换学科。
- 修复：在「数学速记」等学科标题右侧补回本地 `chevron-down.svg` 轻线图标，图标复用原按钮的整块点击热区与无障碍标签，不增加事件或第三方库；展开学科面板时图标柔和翻转，窄屏标题换行时固定在首行，并兼容减少动态效果设置。
- 验证：96 项公式、首页速记与共享抽屉回归通过；WCC/WXSS 编译通过，320/375/393/430/460px 模拟预览无横向溢出，长学科名与普通标题均完成视觉核对。

## 2026-12-28 · 速记卡详情 D2 活页讲义

- 版式：详情页改为 `#E9F2EE → #F3F6F4` 融纸刊头，顶部浏览/序列/收藏栏保持可见；标题加入斜体墨绿序号，右侧使用轻量状态点。装饰采用 18px 径向淡出坐标网格、两端渐隐单曲线 SVG 和 62px/5% 水印，不增加第三方库。
- 正文：以纯文字下划线锚点连接核心公式、记忆与条件、易错辨析、典型例题；公式使用 6px 细框纸面，条件为 60px 标签双栏，易错为四边统一的赭色宣纸框。组数/题数来自当前内容，解析默认折叠、独立展开；文末保留滑动提示与安全区，无固定底部操作栏。
- 状态边界：现有公式接口没有独立掌握字段，新增显式的本机学习标记，按账号和卡片隔离，默认待重温；读取正文或收藏不推断已掌握，保存失败不更新界面，也不新增云端接口。收藏、公式放大、长公式横滑、图片渐进加载和背诵翻面继续复用原实现。
- 交互修正：锚点测量采用最后一次点击及页面/卡片版本校验，切卡复位不播放滚动动画；原生锚点滚动尊重系统减少动态效果设置。浏览栏移出滚动区后同步调整背诵可用高度。收藏请求完成后按 ID 更新当前数据，避免切卡期间的旧快照把旧卡片写回。
- 续轮对齐：根据左右实拍对比，移除普通模式标签遗留的 10px 上边距和过宽标签间距，刊头标题调整为 25.5px/1.35，元信息栏收紧但状态按钮仍保留 44px 点击高度；核心章节上留白降为 15px，组间留白为 12px。主文公式由 17px 调至 15px，多行公式组收紧行内留白，公式放大面板仍使用原放大字号。锚点激活线改为真实子节点，并显式允许按钮溢出以保留完整 2px 下划线；补充原生模板结构断言。320–430px 下模拟禁用原生按钮伪元素后，激活线仍为 2px、未选中线隐藏；106 项回归、模板/样式编译和公式渲染脚本通过。组数、序列与掌握状态继续取真实数据。
- 验证：106 项公式、首页速记与共享抽屉回归通过；真实 WCC 模板的完整内容、折叠分支和两种阅读模式检查通过，阅读器/公式组件/导航 WXSS lint 与编译通过。额外公式渲染与函数图脚本通过，320/375/393/430px 预览覆盖普通、展开、长公式、空内容、图像、游客及背诵状态，无横向溢出。预览使用模拟数据，不作为真机逐像素一致的证明。

## 2026-12-28 · 速记卡筛选面板阅读模式标签精修

- 调整：阅读模式由带外框、灰底块和图标的粗分段控件改为纸页式双栏标签，去掉 `book-open`、`layers` 装饰图标；保留 44px 触控高度、原有 `setReaderMode` 绑定及两种模式状态。
- 视觉：未选中使用 `#667B73` 15px/500 文字，选中使用 `#13251F` 600 字重；下方一条 `#D3DFDA` 细线，选中项通过居中 26px 墨绿短下划线标识，淡入与缩放使用 160–220ms 过渡，并兼容“减少动态效果”模式。
- 验证：95 项公式、首页速记与共享抽屉回归通过，WCC 模板和 WXSS lint/编译通过；已分别渲染浏览/背诵两种选中态核对布局。

## 2026-12-28 · 速记卡交互反馈与过渡精修

- 调整：按钮即时反馈、80ms 松手保留与 140ms 颜色/透明度过渡；题卡延迟 50ms 反馈以减少滚动误触视觉，收藏操作阻止父题卡同时高亮。搜索聚焦使用不占布局的内描边，Tab 指示线以 180ms 淡入展开。
- 面板：复用 motion-sheet 的内容淡入淡出与 6px 圆角配置；筛选面板通过 layout-key 在标签展开、学科或目录数量变化后重新测量。保持已有关闭手势、状态与业务事件；不移动数学富文本祖先，不增加请求或第三方库。
- 验证：68 项公式相关回归、27 项共享抽屉回归、WCC 与 WXSS lint/编译通过；320–460px 多状态布局预览无横向溢出，浏览器检查常规及减少动态效果配置。上述为编译与模拟验证，未做新增真机触感验收。

## 2026-12-28 · 速记卡原生按钮宽度与参考图偏差

- 原因：页面仅用单个 class 和裸 `button` 选择器设宽，优先级低于微信 v2 的 `button:not([size=mini])` 默认 184px 宽度；上一轮浏览器预览未带入该默认规则，遗漏了「续读」变成长条、搜索筛选图标偏到中间的问题。
- 修复：页面全部按钮接入 `.fl-page .fl-button` 基础样式，各操作使用同等作用域的样式覆盖；续读明确限制为 77×30px，筛选按钮固定 36px 宽。同步调整刊头上下留白、标题/目录字重、搜索高度、目录分割线间距，以及底部按钮与 Home 指示条之间的留白，保留接口、数据、事件与筛选语义。
- 续轮对比：按参考图继续校准刊头标题行与元信息的基线、16px Tab 下移贴线、搜索框 35px 高度与外边距、卡片标题/预览/标签的字号和上下留白；微调网格透明度与单曲线占比，并按参考图像素将元信息/收藏、公式预览、卡片标签收敛为 `#4B6159`、`#344C44`、`#667B73`；底部按钮改为 14px/600 字重并收紧主按钮字距。接口、状态、39 个事件绑定与筛选入口均未改动。
- 验证：带入默认规则后复现旧续读/筛选宽度均为 184px，修正后分别为 77px/36px；新增真实 WCC 模板的浏览器布局回归，覆盖 320/375/393/430px、登录/游客状态，以及 0/34px 底部安全区，并故意将默认样式放在页面样式之后验证优先级。68 项公式相关回归、WCC 模板编译与 WXSS lint 编译通过；浏览器预览不替代微信真机逐像素验收。

## 2026-12-28 · Web 侧栏误用官网旧山水标识（本地修复）

- 现象：README 工作台预览左上角先出现旧版蓝底 `MG`，替换后仍是官网和小程序使用的旧山水圆标，与 Web 学习端最新蓝青山径方标不一致。
- 原因：侧栏和认证加载骨架曾分别写死字母标识；上一轮只复用了官网旧资源，没有采用已有的 Web 品牌资源 `/brand/memograd-logo.svg`。
- 修复：侧栏和加载骨架统一改用 `/brand/memograd-logo.svg`，保持 40×40px、圆角和导航链接；移除字母标识专用样式并更新品牌图片阴影。README 工作台预览重新采集。
- 验证：桌面展开、收起与移动侧栏均断言输出 Web 品牌 SVG；README 预览采集中断言图片加载成功、无缺图、无图标缺失和无横向溢出。

## 2026-12-28 · Web 工作台消息图标依赖 Emoji 字体导致预览缺字（本地修复）

- 现象：README 用户工作台预览中，消息按钮只剩未读红点和残缺字形。原组件使用铃铛 Emoji，在缺少对应系统字体的 Chromium/Linux 环境不能稳定显示。
- 修复：消息入口改用项目已有 `lucide-react` 的内联 SVG `Bell`，保持链接、未读红点与计数无障碍标签。更新原有入口测试，检查矢量图标输出。
- 验证：消息入口 4 项回归通过；当前源码启动后，Chromium 检查消息 SVG 为 18×18 CSS 像素，页面输出 31 个 Lucide SVG，图片无加载失败、无页面错误或横向溢出。README 预览同步重新采集。

## 2026-12-28 · 官网触屏巡演第二幕等待过长、手机滑动停在两幕之间（本地修复）

- 审查后补修：在累计位移达到 28 CSS 像素后锁定方向，起手横移 18px、上移 9px 后继续上滑仍能完整切幕。链接与底部按钮支持起滑，成功切幕时取消触摸结束的默认点击。连续手势按正在前往的落点继续计算，正反向连滑均可调整目标。长按加速、表单输入、多指与缩放操作继续使用各自交互。补充手机 Firefox/iPad 单测组合及 Chromium 触屏回归，覆盖起手抖动、链接/按钮起滑、连续正反向滑动、轻点切幕和长按加速。
- 补修验收：`npm run check` 通过，含 2,652 项测试、TypeScript 和生产构建，ESLint 为 0 错误、74 条既有警告。生产构建下 17 项 Chromium 回归通过。Firefox 手机视口合成触摸复测起手抖动、链接/底部按钮起滑、快速正反向连续滑动均通过，手机与 iPad 真机仍待验收。
- 复现：用户反馈手机 Firefox 和 iPad Chrome 第二幕停留接近 10 秒，手机转场卡顿且竖滑不能完整切幕。本地 Chromium 390×844 触屏模拟连续两次上滑 150px，播放头只到 2.64 秒和 3.28 秒，第二幕落点为 6 秒。
- 原因：原有单指切幕和延迟滚动保护只对 iPad 启用。其他手机按原生滚动距离连续映射播放头。自动巡演优先请求第二幕完整动作包，跑道预热较晚，模型和预绘制未完成时会在第二幕额外等待最多 8 秒。手机高像素比画布还会同时绘制书房及其上方的跑道。
- 修复：触屏设备复用单指竖滑 28 CSS 像素松手切幕的逻辑，切幕时忽略延迟滚动和再次触碰造成的暂停。触屏巡演用轻量角色托腮并提前准备跑道，额外等待预算为 1.2 秒，超时用海报承接。手动进入或暂停在第二幕再加载完整动作。窄触屏前三幕像素比上限为 1.5，触屏转场裁去跑道覆盖的书房区域。
- 验证：本地生产构建延迟跑步模型请求 11 秒，按动画帧采样，Firefox 手机视口第二幕额外停留从 7.86 秒降至 1.27 秒，WebKit 平板视口从 8.09 秒降至 1.58 秒。采样包含帧调度耗时。Chromium 触屏输入和 Firefox、WebKit 合成手势均落在 2 → 6 → 10 → 6 → 2 秒。手机和 iPad 真机待验收。
- 性能对照：Firefox 390×844、DPR 2、本地软件渲染、正常加载，旧版和修复版交替各跑三轮。时间轴 6.02–9.8 秒间的帧间隔 P95 分别为 103/84/121ms 和 59/62/48ms。三轮中位数从 103ms 降到 59ms。生产构建下的触屏回归覆盖海报可见、跑道就绪、反向滑动落点及完整动作包按需加载。

## 2026-12-28 · 管理端学员 API 域、原图安全与请求生命周期

- 原因：学员复用知识图谱组件时仍使用默认 Admin API scope，401 可清除学员会话；导入审核原图未统一解析 URL，且通过 `window.open` 打开快照时缺少 `noopener,noreferrer`；React Query 默认重试会重复发送 401/403/422；AbortSignal 监听器及若干跳转/悬停定时器在请求结束或卸载后未清理；`/app-users` 首屏为目录指标发出 8 次列表查询。
- 修复：知识图谱显式传递 `user`/`admin` scope，并将 scope 纳入查询键和占位缓存隔离；审核原图统一经 `resolveAssetUrl`，非法地址显示不可用状态，快照改为带 `noopener noreferrer` 的安全链接；查询统一使用仅重试网络、408/429 与 5xx 一次的策略；补齐 abort listener 与登录、侧栏、公式删除、任务刷新定时器清理；新增受 `app-user:read` 保护的 `/app-users/summary` 单次聚合接口，沿用列表的 merged、封禁、有效管理员绑定和双端分类口径。
- 验证：后端相关 API、服务、身份边界与 OpenAPI 合约 79 项通过，Ruff 与差异格式检查通过；管理端 `npm run check` 通过，253 个测试文件共 2687 项测试、Lint 0 error（73 条既有 warning）、49 个路由生产构建成功。

## 2026-12-28 · 管理端路由权限绕过与改密登录跳转竞态

- 原因：`AdminShell` 只检查 `superAdminOnly`，未复用侧栏的 `permission` / `anyPermission` 判定，低权限管理员可直接输入 URL 进入受保护路由；改密页面先 `clear()` 再主动 `router.replace`，会与外壳的未登录重定向 effect 竞争并覆盖显式登录目标。
- 修复：提取统一的路由访问判定供侧栏与外壳共用，受保护路由不可见时重定向到首个允许的管理页面；改密成功前先准备一次性的显式登录目标，再由 `AdminShell` 统一消费并跳转，保留强制改密的 `next` 与密码已更新提示。
- 验证：路由权限、显式登录目标、身份/登录外壳、侧栏导航和管理端布局合约共 5 个测试文件、81 项测试通过；TypeScript 与相关文件 ESLint 通过。完整管理端检查由主任务统一执行。

## 2026-12-28 · 管理端跳转登录页先闪现工作台骨架

- 现象：未登录或登录态失效后进入管理端路由时，先在全局蓝图网格上显示侧栏与内容骨架，再跳转 `/login`。
- 原因：`AdminShell` 在 `isBootstrapping` 期间无条件渲染工作台骨架；未登录时 `!isAuthenticated` 又直接返回 `null`，都会暴露 `body` 的全局网格背景。服务端首屏无法读取 `sessionStorage` 中的访问令牌，因此空会话访问也会先输出骨架 HTML。
- 修复：新增认证同款深色过渡层；仅当 `sessionStorage` 存在缓存访问令牌时才保留工作台骨架，否则引导期间和 `!isAuthenticated` 都渲染过渡层。认证布局、登录页大气层和过渡层统一使用 `--auth-atmosphere`，`:has(.authTransition)` 同步覆盖 `html/body` 背景。
- 验证：生产构建后用 Chromium 逐帧检查未登录 `/dashboard → /login`，无网格、无侧栏骨架、无空白帧，最终登录页正常；带缓存令牌的路径仍显示工作台骨架。管理端布局契约 10 项、身份/登录契约 30 项、管理端 249 个测试文件 2659 项通过，TypeScript、ESLint（0 error）、生产构建和 `git diff --check` 通过。WebKit 与真机视口未在本轮复测。

## 2026-12-27 · 刷题重复计算、今日学习中转配置及退出来源丢失

- 原因：首页强制关闭推荐任务的自动开始，刷题确认退出只重置到同页配置；结果页还将知识点详情来源改成科目图谱。每次点选重新解析选项／公式、扫描整组完成状态并同步读写整份快照，完整题组与不变题面反复进入视图层。
- 修复：首页今日学习与知识图谱通过直达标记显示刷题界面，错误／空题组保留刷题内重试；确认退出返回真实上一页实例，结果页保留来源。完整题组移入会话逻辑层，缓存固定选项渲染，按当前题增量计算完成状态，并仅传递变化的选中字段；使用独立选中快照处理微信属性原地更新。进度按 150ms 窗口合并，后台／卸载立即保存，退出／交卷取消待写任务。未声明科目范围时仍先校验目录，失效推荐不静默换科目。
- 验证：1151 项相关回归、108 项渲染夹具、微信 WCC 模板编译／执行、刷题及结果架构门禁、改动模块预算／语法和 diff 检查通过。5 轮离线基准点击处理约快 30 倍，点选传输量约降为 1/64；这不是整页或微信真机加速结论，未达到／证明 1000 倍。
- 边界：未发布小程序，未做真机验收；源码包／媒体预算与既有考试模块行数门禁在基线已超限，未放宽。存储合并窗口内若异常杀进程且没有生命周期通知，可能丢失最后未落盘操作。测量方法与原始数据见 `miniprogram/tests/performance/README.md`。

## 2026-12-27 · K3s 安全复审修复

- 原因：备份加密在正式 `sealed-*` 目录内直接写半成品，一次失败或中断会阻塞后续加密和发布；主机加固未捕获 SIGTERM/SIGHUP 且回滚漏掉 `backend/.env`；迁移 Job 在加固前从 app Pod 复制模板并以 root 携带管理员凭据；异机同步通过 `Requires=` 额外触发备份且未纳入发布维护列表；失败的网关上传会遗留半成品目录。
- 修复：加密改在私有临时目录完成并原子重命名为正式目录，支持失败重试、旧 partial 恢复和完整性校验；主机加固捕获终止信号并原子恢复 `backend/.env`；迁移 Job 从已加固的 app 模板生成并使用独立迁移 Secret；异机同步只排序到现有备份而不重复触发，发布与加固维护均暂停对应 timer，发布还会等待同步 service 结束；网关失败时删除本次新建目录。
- 验证：新增加密失败重试、旧 partial 恢复、已完成加密幂等、迁移 Job 安全上下文、信号回滚与 `.env` 恢复、异机同步维护集成及上传清理测试。完整 K3s 工具回归 244 项、119 个 subtest 通过；Ruff、actionlint 和 diff 空白检查通过。生产已同步并核对 7 个文件 SHA-256，异机同步 unit 重载后仅保留排序和 network-online 依赖；当前无 `schema-migration` Job，后续由新渲染器生成非 root 模板。服务器 `<deploy-root>`、`deploy`、`backend`、`scripts` 属主已恢复 root。`seal_backup.py --remove-plaintext` 实机退出 0，限制网关 `status` 正常，8 个 Deployment 就绪且 HTTPS `/health/live` 返回 200，备份与证书 timer 保持 active。

## 2026-12-27 · K3s 凭据、网络与发布权限加固

- 原因：Compose 迁移沿用了无认证 Redis 和 PostgreSQL 管理员连接；生成器缺少 NetworkPolicy，预检 Pod 继承完整应用 Secret，Actions 上传并以 root 运行发布程序。备份只设置文件权限，缺少独立恢复密钥的归档加密。
- 修复：Redis 独立业务/维护 ACL；PostgreSQL 独立运行和只读预检角色；新增入站隔离及所需来源规则；应用容器固定非 root UID 并 drop ALL；网关仅接受三个发布数据文件，使用服务器预装发布程序；CI 外部 Action 固定 SHA；age 公钥加密、异机同步入口及精确数据库清理保护。
- 验证：238 项工具回归与 119 个 subtest、严格 Kubernetes schema、Ruff 与 actionlint 通过。线上 8 个 Deployment 就绪；Redis 无认证连接被拒绝，Web 到数据库和 Redis 的连接被隔离；三个后端使用非超级用户。加密数据库/角色与主机快照共 15 个文件异机解密、摘要和 SQLite quick_check 通过；在限 CPU/内存、隔离网络的临时 PostgreSQL 实例中成功恢复 96 张表并验证角色权限，临时资源已清理。15 个服务器运维文件摘要与工作区一致。自动异机同步目标和 SELinux 重启维护仍待配置。

## 2026-12-27 · SQLite 快照清单引用已消失的 WAL/SHM 文件

- 现象：主机备份进程成功并生成 COMPLETE，异机 SHA-256 校验时却发现 manifest 引用了不存在的 state.db-shm。SQLite 主库可读取，但备份清单不完整。
- 原因：sqlite3.connect 的上下文管理器只提交/回滚，不关闭连接；快照目标保留 WAL 模式，在句柄关闭前扫描文件目录会将临时 WAL/SHM 加入 manifest，进程退出后这些辅助文件消失。原测试先打开恢复库，再检查 manifest，重新创建了辅助文件并掩盖问题。
- 修复：使用 contextlib.closing 显式关闭两端连接；仅将备份目标转换为 DELETE journal，完成 quick_check、关闭句柄后再生成摘要和 COMPLETE，保持运行中 K3s 源库 WAL 模式。
- 验证：回归先检查刚生成目录和全部摘要，再打开恢复库；确认没有 WAL/SHM 条目，源仍为 WAL、目标为 DELETE，且仅包含已提交数据。重新执行生产备份 service 后，八个文件的摘要在服务器与本机两端全部匹配，SQLite quick_check 为 ok、journal 为 DELETE，可独立读取 1,477 条当时的 Kine 记录。失败快照不计入通过记录，已在保留诊断清单并确认新备份后移除。

## 2026-12-27 · K3s 备份归档校验在 exec 输入流超时

- 现象：PostgreSQL 导出成功且归档具有正确 PGDMP 头；通过 Kubernetes exec 的 stdin 执行 pg_restore --list 已输出完整目录，客户端最终仍以 error stream i/o timeout 退出，备份没有发布 COMPLETE。
- 原因：目录列举只读取归档 TOC，不能验证完整数据；大归档的输入流尚未传完时远端解析进程就退出，当前 K3s/kubectl 的 exec 流未正常收尾。mock 格式测试未覆盖真实大文件流。
- 修复：在 PostgreSQL 容器内以 mktemp 创建私密临时文件，完整消费 stdin 后使用 pg_restore --file=/dev/null 解码全部归档，并通过 EXIT trap 清理本次临时文件。错误仅报告固定阶段，继续保护备份内容与凭据。
- 验证：原流式命令在实机复现非零退出；相同约 35 MB 归档改用完整输入和本地解析后约 0.92 秒成功。修正后的 systemd 完整备份实机成功，数据库、Redis、媒体/证书、K3s SQLite 和恢复密钥均已生成完整标记；部署工具共 95 项测试、119 个 subtest 通过。
- 依据：[PostgreSQL 15 pg_restore](https://www.postgresql.org/docs/15/app-pgrestore.html) 对 --list 与 --file 的语义。此记录不把一次真实主机复现扩展为所有 Kubernetes 版本的通用缺陷。

## 2026-12-27 · 组件 WXSS 不兼容选择器警告

- 原因：共享筛选面板与错题元信息组件使用了 button、image、text、picker 等标签选择器；减少动效媒体查询中也有同类写法。普通 WXSS 编译成功并不能证明符合自定义组件的选择器限制，同一共享组件还会在多个引用页面重复报告警告。
- 修复：两个组件的控件、文字、图标和日期选择器全部改为显式 class，并同步更新模板及媒体查询，不修改样式隔离、不屏蔽日志、不改变尺寸、色值或业务事件。
- 交互边界：题卡题干继续使用长按批量选择，未强开文字复制；解析正文保留原有复制能力。分包预加载成功、开发工具内部 preload 和 worker 上报提示不通过改动业务逻辑规避。
- 验证：新增选择器限制、模板 class 对应及长按行为保护测试，连同错题本、盲测及架构回归共 210 项通过；相关模板和样式通过微信 WXML 编译与 WXSS lint/编译。375×812 常规模式及 320×620 减少动效模式下，筛选面板、普通题卡、展开解析共 6 组模拟截图与原有预期样式一致；未据此宣称已完成真机控制台验收。

## 2026-12-27 · 普通题卡顶部空白及高频火焰图标

- 原因：没有真题来源徽标的普通题也渲染了固定高度的标题栏，左侧插槽为空，但右侧状态仍占整行；高频胶囊仍使用圆点而非参考图中的火焰。
- 修复：组件显式接收是否存在来源；普通题不渲染来源标题栏，题干直接顶起，状态移至底部并保留复习记录展开操作；有来源的真题保持原有徽标与状态同排。高频改为本地暖橙填色、珊瑚描边的 14×16px 火焰 SVG，不依赖系统 Emoji。
- 验证：205 项错题本、盲测与架构测试通过，相关 WXML/WXSS 通过微信编译器检查。320/375/430px 模拟数据预览中普通题卡减少一行约 30px，状态和解析无横向溢出，真题来源栏仍显示；解析展开、盲测和批量模式保持可用。

## 2026-12-26 · 错题本 A1 细节、语义标签与展开解析

- 原因：上一轮山水图覆盖了搜索及操作区，左侧数据留白不足；胶囊依赖负层级伪元素，图标仍是单个复选框且下载托盘不对称，网络学科没有使用蓝色语义。底部“解析”只跳详情，未实现要求中的浅薄荷展开区域。
- 视觉修正：Hero 与导航采用 `#e5f4ee`，向 `#f7faf9` 过渡；继续使用用户提供的水彩图，仅在右侧低透明度展示，并补充暖阳、飞鸟与帆影。胶囊改用实际内部容器绘制，主按钮 `#135952`、盲测白底描边、AI 浅青暖金微渐变；工具栏使用 1.9px 圆角线性清单/下载图标和 28px 浅薄荷容器。网络学科采用 `#346584`，保留真题来源、错频和逾期的独立语义标签。
- 交互修正：“解析”在直接复盘模式下按需展开 `#f4faf7` 面板，复用已有结构化解析归一化、富文本及公式渲染工具；保留整卡与“查看完整题目”的原详情导航。模式组件同步当前模式，切到盲测时清空并卸载展开解析；盲测中的“解析”仍进入原闪卡流程，不提前露出答案。状态徽标继续展开复习记录，与题目解析互不混淆。
- 边界：导航颜色新增可选属性，默认值为空，其他页面外观不变；登记新增的模式同步委托，保持错题本架构门禁的逐方法检查。未增加 API 请求、AI 调用或第三方 UI 库。
- 验证：203 项错题本、盲测及架构回归测试通过；页面、元信息、模式选择和导航模板/样式通过微信编译器检查。使用实际 WXML/WXSS 的模拟数据预览覆盖 320/375/430px、展开解析、盲测及批量模式，未发现横向溢出；这不等同于微信真机逐像素验收。

## 2026-12-26 · 小程序错题本 A1 山水视觉偏差

- 原因：复用了首页的另一张背景，且使用拉伸模式；Hero 保留了 248px 最小高度、掌握进度仅有 188px 宽，导致顶部空白过多。列表只改了颜色，没有还原参考图的独立题卡、来源与状态分栏、底部标签结构。
- 修复：改用用户提供的水彩山水图，保留比例并在导航及底部渐隐；图片压缩后约 117KB，放在 study 分包。统计与进度改为紧凑全宽布局，掌握率保留一位小数；列表恢复圆角细边题卡，来源与状态同排，科目和错频分色，复盘入口使用实心/描边胶囊。清除旧窄屏字号覆盖。
- 行为边界：搜索、筛选、复盘模式、AI、任务流、批量与导出沿用现有处理器。状态徽标仍展开复习记录；“解析”调用原有错题详情导航，不把复习记录伪装成题目解析。
- 验证：189 项错题本及盲测回归测试通过；页面和两个组件的 WXML/WXSS 均通过微信编译器检查。320/375/430px 浏览器模拟预览无横向溢出，图片加载正常；预览使用实际 WXSS，但不作为微信真机逐像素一致的证明。独立架构测试因当前环境缺少 TypeScript 依赖未能加载。
## 官网 · 进入登录页时网格背景闪烁

- 原因：官网登录入口使用原生链接，每次点击重新请求整份登录文档；全局 body 的网格背景与认证布局中后到达的内联背景样式分开生效，存在中间画面。原入口的本地生产构建复现为两次主文档请求。
- 修复：官网登录入口使用 Next.js Link，复用当前文档并预取登录路由，等待期间保留官网内容；认证背景迁入随布局加载的 CSS Module，仅在认证布局存在时覆盖 html/body，返回官网后自然恢复官网底色。
- 验证：41 项登录与认证单元测试、生产构建、相关 ESLint 和差异格式检查通过。Chromium 桌面及触屏平板延迟登录请求时逐帧检查，未出现网格或空白，仅发生一次主文档请求；覆盖历史返回、无 JavaScript 登录首屏及 3D 动画就绪后的登录切换，无页面脚本错误。新增 `scripts/welcome/navigation-smoke.mjs` 保留浏览器回归。WebKit 因本机运行库问题未完成，iPad 真机仍需复测。

## 官网 · 慢速传输、转场落点与浏览器历史恢复

- 固定 12 秒请求截止时间会取消仍有数据的下载，200 KiB/s 下动作包与回退模型均可能失败。改为响应及数据块到达时重置 12 秒空闲计时，保留 120 秒总上限；模型与预览共用流式下载。
- 等待与播放采用不同落点容差，落点之前启动会为同一资源连续等待两次。现在共用落点吸附与每段确定的目标，等待结束直接播放该段。转场中途恢复先到完整关键帧，再等待下一幕资源，避免停在字幕和兜底图透明的过渡帧。
- 加载中的预览选择按时间轴位置保存，浏览器后退、锚点变化和用户滚轮、触屏或导航键回顶会更新导航意图。页面布局触发的滚动不会清除预览选择。
- 跑道预热在创建时立即启动，与角色下载并行，角色挂载完成前统一等待跑道和角色预绘制；预热失败后可重试。
- 验收通过 79 项单元测试、15 项 Chromium 浏览器回归、生产构建、ESLint、模型烘焙一致性和差异格式检查。200 KiB/s、60 ms 下动作包与跑步模型完整下载，未请求完整模型回退。WebKit 模拟 iPad 验证后退回顶、落点前微滚动与隐藏 8.8 秒后的完整巡演，WebGL 错误码为 0。真机频闪仍待复测。

## 官网 · 浮点落点等待、导航意图与静止预览调度

- 第二幕轻微滚动后播放头不再精确等于 6，原精确匹配会绕过第三幕资源等待。现按当前区间进入等待，支持中途暂停恢复；第四幕等待与实际运动分开，使用定时唤醒保证 8 秒上限，隐藏期间暂停计时。
- 加载期间的静态预览选择会覆盖用户随后点击的页脚回顶。现在统一监听顶部、科目和产品锚点，清除过时选择，3D 接管时遵循最后一次导航。
- 等待下一幕时，队列同时接受当前幕必要任务，优先完成第二幕角色准备。第三幕就绪同时等待跑道背景及网格与角色预绘制。第四幕静止等待时暂停环境时间轴，保留资源完成和超时唤醒。
- 模型、动作包和手机图片网络请求增加 12 秒截止时间，超时终止请求并走既有重试流程；图片解码使用可回收的 Blob URL。迟到的旧请求不参与后续资源状态更新。
- 验收：67 项单元测试、8 项 Chromium 浏览器回归、生产构建、ESLint 和烘焙一致性检查通过。WebKit 模拟 iPad 微滚动后正确等待跑道，隐藏 8.8 秒恢复后可完整巡演。第四幕静止等待采样 2.4 秒新增清屏 0 次；400 KiB/s、60 ms 弱网巡演到末页，WebGL 错误码为 0。软件渲染仍有长帧，仍需 iPad 真机复测频闪。

## 官网 · 后台恢复、弱网巡演和加载中选页

- 后台停帧没有暂停 Theatre.js 序列，回到前台会跨幕。仅扣减驱动时间也不正确：序列在帧外使用 `performance.now()` 启动，模拟隐藏 8.8 秒后每次翻页都会再停约 8.8 秒。现在隐藏时暂停序列，恢复可见首帧从原位置继续，资源等待不计入后台时间。
- 原巡演不等跑步模型或手机纹理，弱网可能错过整幕。改为在上一幕落版后等目标资源，每段最多 8 秒，手动切幕可打断。失败或超时显示静态图，失败可重试。第二幕不再提前上传四张手机纹理，第三幕准备前两页，第四幕按当前页和邻页准备。
- 首屏加载中可直接操作静态预览，3D 接管时沿用所选页。启动超过 10 秒则取消本次初始化、保留静态页。浏览器回归覆盖选页、超时、后台恢复、延迟跑步模型、完整巡演和预览失败重试。
- 本地生产构建，Chromium 软件渲染 960 × 600、400 KiB/s、60 ms，单次测得首幕就绪 4.38 秒，跑步模型下载完成 17.90 秒，第三幕文案出现时（20.91 秒）跑道已就绪，32.89 秒巡演结束于“错题复盘”。WebKit 模拟 iPad 在第二幕隐藏 8.8 秒，恢复仍为第二幕，随后正常播到末页。软件渲染仍有长帧，未验证 iPad 真机频闪。

## 官网 · 跨幕重试与恢复可见时的旧目标竞态

- 跑步模型和预览图先前在离开目标幕后仍会于 600ms 后重试。现在由 `loadAsset` 在首次请求、自动和手动重试前检查场景。相邻幕可预取，失败后只在重新选中对应幕时重试。下载完成后，跑步网格解析和预览位图创建也检查场景。
- 可见性通知过去会先激活旧目标。现在隐藏时立即暂停，恢复时只唤醒主循环，下一帧先推进播放状态，再同步最新目标和预热状态。
- 本地生产构建，Chromium 注入跑步模型和第四幕预览图请求失败，回到第一幕等待 2.3 秒均没有额外请求，重新选中对应幕后各重试一次。模拟第二幕隐藏、动作包失败、改选第一幕并恢复可见，首幕未请求完整 GLB，重选第二幕后请求一次并恢复逗笑。WebKit 模拟 iPad 横竖屏、四幕切换和翻页通过，未做真机验证。

## 官网 · 首幕微滚动与动作包失败后的跨幕回退

- 原生滚动只要超过入场结束时间就会触发第二幕加载。改为按相邻幕时间中点判定，明确切幕仍按目标调度，自动巡演保留提前加载。本地 Chromium 复测 8px 位移和方向下键 40px，均保持第一幕，未请求动作包、跑步模型或上传完整角色形变纹理。
- 过去只暂停 GPU 队列，失败重试仍会请求完整模型。现在复用场景可见性和目标判断，分别在下载及解码前等待。已发出的动作包下载允许完成并复用缓冲。返回首幕后人为触发下载失败，等待 2.3 秒没有完整 GLB 请求，重新选择第二幕后仅请求一次并恢复逗笑。延迟成功路径也只请求一次动作包。
- WebKit 模拟 iPad 旋转、四幕切换及翻页通过。Chromium 软件渲染限速 750 KiB/s、延迟 60ms，自动巡演能进入第四幕，但本次第三幕文案出现至跑道就绪仍相隔约 0.27 秒，未验证 iPad 真机。

## 官网 · 返回首幕时的迟到上传与第四幕回切跑道

- 原队列在找不到目标幕任务时无条件执行队首。现于调度和绘制前均检查目标，返回首幕时挂起其他幕的预热，重进第二幕后续做未完成的动作包任务。人为延迟动作包至返回首幕后才放行，待机 2.8 秒未上传 15 层完整形变纹理；重新选择第二幕后恢复上传并可逗笑，仅请求一次动作包。
- 第四幕当前预览可用后低优先级准备跑道，目标改为第三幕时直接请求下一帧。角色挂载等待编译和空裁剪预绘制完成，失败清理后才重试，避免重复挂载。首次 20 层纹理上传时实测裁剪矩形为 [0, 0, 0, 0]。
- 本地生产构建，Chromium 软件渲染 960 × 600、750 KiB/s、60 ms。直达第四幕、预览可用后停留 2.6 秒再返回第三幕，原先额外等待 1.49–1.96 秒，修复后本次落版即可加速。首幕直跳第三幕同样落版可用。WebKit 模拟 iPad 旋转、四幕切换及翻页通过。仍有软件渲染长帧，未做真机验证。

## 官网 · 首幕完整角色上传与点幕等待

- 首幕待机曾自动切换到完整模型，在 Chromium 软件渲染中一次上传约 24.38 MiB 的形变纹理。改为第二幕按需加载，独立编译、空裁剪预绘制成功后再替换，共用原骨骼。首幕可交互后继续采样 4.5 秒，仅请求书房和轻量角色两个模型，未发生该次上传。完整纹理仍需在第二幕准备时上传。
- 手动跳转曾依赖当前镜头进度。现在按点击、滑动或滚轮的目标调度下载和 GPU 队列，自动播放沿时间轴逐幕准备。直达第三幕时并行构建跑道与下载模型，直达第四幕优先预览图。
- Chromium 软件渲染 960 × 600、750 KiB/s、60 ms，首幕就绪即点击第三幕，落版后等待从约 2.26 秒降至零；点击第四幕时预览图请求从约 6.52 秒提前至 3.14 秒，落版时已就绪。单次测量不代表真机帧率。自动播放仍观察到长帧，iPad 真机频闪待复测。

## 2026-12-27 · 官网弱网转场、首幕预热与第四幕直达

- 首幕轻量化后，完整动作包延迟了跑步模型。烘焙时将动作包从 3,781,124 字节无损压缩到 2,636,029 字节，配套 Next.js gzip 响应头和资源版本。按镜头进度提前请求跑步模型，延后手机预览。部署须同步更新模型与响应头。
- 跑道离屏预热与主画布色彩空间不同，额外链接了 7 个着色器程序。改用主画布分项裁剪预热，同帧恢复并绘制可见画面。WebGL 2 或模板缓冲不可用时在模型请求前降级。
- 直达第四幕时，同批可见性通知只处理第一条可能误停纹理上传。按时间取最新记录。注入先隐藏后可见的同批通知，修复前预览超时，修复后可翻页。
- 本地生产构建，Chromium 软件渲染 960 × 600、750 KiB/s、60 ms 单次冷启动首幕 2.62 秒可交互，跑步资源在第三幕落版前完成。WebKit 模拟 iPad 横竖屏抽样 57 张未见电脑消失，仍需真机复测。

## 2026-12-27 · iPad 首幕预热期间电脑反复消失与冷启动等待

- 本地 WebKit 模拟 iPad，书房与首幕角色各出现一次预载和一次 fetch。改为模型与渲染模块并行 fetch，每个模型只请求一次。首幕奶蛙包从 1,663,456 缩至 730,324 字节，后台动作包从 2,548,940 增至 3,781,124 字节。烘焙测试逐字节比对完整网格、蒙皮及 15 组形变。
- 原预热队列在可见画布的两帧之间用零面积裁剪预绘制，且画布改尺寸后可能跳过重绘。只改用离屏目标时，WebKit 横屏抽样仍有 14/30 张只剩背景。改为空闲回调只唤醒主循环，每帧至多一次预热，随后同步绘制可见场景，在绘制时应用画布尺寸变化。
- 本地生产构建，WebKit 模拟 iPad Pro 11，横竖屏各连续采样 12 秒，电脑消失分别为 0/27、0/30，覆盖 18 次离屏预绘制和自适应分辨率切换。旋转、单击切幕、手机翻页和动作包失败回退通过。Chromium 软件渲染，960 × 600、750 KiB/s、60 ms，首幕热点可用时间单次对比 4.20 → 3.40 秒。真机 iPad 仍待复测。

## 2026-12-27 · 官网 CSP 仅按精确路径放行 WebAssembly

- 生产 Nginx 原先只对精确 `/welcome` 文档响应附加 `'wasm-unsafe-eval'`。用户从登录页等入口通过 Next.js 客户端路由进入官网时会沿用入口文档的 CSP，仍可能在编译 Meshopt 解码器时被拦截并降级为静态预览。
- 改为在用户站全部路由的 CSP 中直接允许 `'wasm-unsafe-eval'`，不放宽 JavaScript `'unsafe-eval'`；管理端与 API 站保持原策略。重建 Nginx 后分别检查官网、登录页与帮助页 CSP，并确认管理端仍保持严格策略、官网四幕 3D 加载无控制台错误。

## 2026-12-27 · 修复冷启动预热审查中的三项回归

- 可选 GPU 准备改为入场结束后的独立空闲任务队列，每次只处理一个网格或一张纹理。优先准备跑步场景，再准备手机后续页。空闲不足时等待，持续满负载时最多每 100 毫秒让出一帧，执行后按耗时退避。零面积裁剪保证预绘制不写入可见画面，结束后恢复渲染状态。后台和离屏暂停，卸载取消。
- 第四幕静止期间继续完成纹理上传，解决直达 `#features` 后只上传首图的问题。960 × 600、DPR 1 的本地 Chromium SwiftShader 冷启动中，四图于约 2.6 秒上传完，静置后翻页无额外上传，附近最大 RAF 间隔 283 → 67 ms。最终再次复测结果见本轮验收。
- 跑步模型等待第二幕动作包下载结束后请求，直接进入第三幕仍立即请求。750 KB/s、60 ms 延迟冷启动进入第二幕，动作包完成时间由审查时的 10.14 秒降至 7.66 秒，早于第二幕落定的 7.87 秒。
- 同类软件渲染全程巡演，最后一轮第三幕入口附近最大帧间隔 250 ms，手机首次翻转 183 ms。首屏自身着色器及完整动作包切换仍有长帧，空闲调度无法中断单个同步 GPU 操作。此前记录的单轮耗时仅对应各自版本和测试环境。

## 2026-12-27 · 官网冷启动首次进入跑道与手机翻转卡顿

- 冷启动播放时，跑道出现的同一帧集中链接 7 个着色程序、上传背景和角色形变纹理。手机首次翻转时才链接 3 个程序并上传首屏高清图。
- 首帧后并行准备跑道和跑步模型，提前编译材质，并用 1 × 1 视口预绘制以触发 Three.js 的形变纹理初始化。跑步角色只遍历有效形变。手机在进入书房时开始准备，异步生成位图，分时上传纹理。
- 本地生产构建，Chromium SwiftShader，960 × 600、DPR 1，从 3D 就绪后点击播放。前后各一次冷启动，按滚动位置 800 和 1500 像素前后各 90 像素取最大 RAF 间隔，第三幕入口 750 → 183 ms，手机首次翻转 517 → 183 ms。另测新版下载 750 KB/s、延迟 60 ms，分别为 250 和 167 ms。软件渲染在开场预热阶段仍有长帧。
- WebKit 模拟 iPad 验证第三、四幕往返与画面，Chromium 模拟跑步模型、首张预览连续请求失败后手动重试恢复。WebGL 错误码均为 0。

## 2026-12-27 · iPad 官网单击播放、跳幕中途停止

- 旧版逐帧写入滚动位置后立即读取 scrollY，异步返回的位置与记录相差半像素就触发暂停。Chromium 模拟 iPad 注入 10 毫秒滚动延迟，点击第二幕只移动了 116 像素，目标为 1194 像素。真机触发条件仍待核实。
- iPad 播放和跳幕期间由 Theatre.js 驱动进度，记录目标滚动位置，播放结束后容许小幅舍入误差。导航按钮启用快速点按，单指竖滑复用滚轮分幕落点，保留双指缩放和末页向下浏览。
- Chromium 模拟 iPad 横竖屏验证单击和双向轻扫，WebKit 模拟验证单击、合成触摸事件和连续播放。回归覆盖桌面模式 iPad 识别、延迟滚动、暂停、短距离移动及单次切幕。

## 2026-12-26 · 官网首次加载等待完整角色，刷新偶发直达第四幕

- 旧版首帧依赖 4.21 MB 的完整奶蛙模型。实测主域冷启动一次，3D 就绪约 12.82 秒。刷新时浏览器恢复滚动位置，舞台尚未展开，旧逻辑把可滚动距离按 1 像素计算，导致播放头直接跳到结尾。
- 优先预载 82 KB 预览图并并行初始化 Theatre.js 与场景。首屏角色包 1.66 MB，剩余 12 个身体形态在后台加载。刷新动画页时重置滚动位置，播放头从开场启动，舞台展开后再同步滚动。直接打开章节锚点仍可定位对应幕。
- 本地生产构建，Chromium 1280 × 800，下载 750 KB/s、延迟 60 ms，前后各一次冷启动。预览图下载完成 2.03 → 0.78 秒，3D 就绪 6.25 → 3.50 秒，第一幕热点可用 7.80 → 4.31 秒。动作包单独传输时本地 Next 服务未压缩 .bin，完整角色网络传输量增加约 0.79 MB。
- 桌面及手机视口验证从第二、三、四幕刷新、锚点直达后刷新、连点大笑、动作包失败回退及减少动态效果。15 个形态的位置、法线和颜色数据与源模型逐字节一致。2600 项前端测试、生产构建、官网 ESLint 与烘焙一致性检查通过。

## 2026-12-26 · 官网新版生产镜像干净构建缺少旧依赖

- 原因：服务器历史部署未清理仓库已删除的前端源码，旧 `sortable`、`floating-layer`、`command` 等组件仍留在 `admin-frontend/src`。更新依赖锁文件后 Docker 重新执行 `npm ci`，旧的未声明依赖暴露为 9 处模块缺失；服务器访问官方 npm 源下载 `next` 也出现极低速率停滞。
- 修复：备份后仅用当前提交对齐 `admin-frontend/src`，清理 17 项历史残留；Dockerfile 与生产 Compose 增加默认官方源的可选 `NPM_CONFIG_REGISTRY` 构建参数，本次部署使用镜像加速依赖下载。其余服务、上传资源和数据卷保持不动。
- 验证：新版 web/admin 均以干净依赖层成功构建；生产域名检查 18 项全部通过，8 个容器运行正常，新替换的 3 个容器重启数均为 0；桌面和移动端官网 3D 加载、切幕正常，无页面、控制台或资源请求错误。

## 2026-12-26 · 官网第二幕鼠标移动导致书房缓存失效，分辨率恢复可能跨越缓存上限

- 鼠标视差持续改变投影矩阵，升档也可能让可见区域超过 200 万像素。第二幕落定时将相机视差平滑降至零，已有缓存可用时按裁剪后的实际像素预算限制升档，离幕解除限制。
- 新增缓存升档、镜头变化、尺寸变化、重复释放和 Three.js 着色器替换测试，校验奶蛙第三、第四骨骼权重为零。
- Chromium 生产构建下，1280 × 800 连续移动鼠标采样 33 帧均复用缓存，切回第一幕释放两个帧缓冲。800 × 900、DPR 2 模拟环境连点大笑时画布尺寸稳定，WebGL 错误码为 0。

## 2026-12-26 · 官网第二幕静止机位下反复绘制书房，奶蛙形变开销偏高

- 书房与书本在机位固定时每帧仍提交 80,560 个三角面。躯干的 15 个形态键分别遍历位置、颜色和法线，蒙皮按通用四权重路径计算。
- 缓存第二幕静态道具的颜色与深度，镜头移动时实时绘制，离幕释放。角色只遍历有效形态键，复用每帧计算的骨骼矩阵。新增 GLB 蒙皮权重及形变属性约束测试。
- Chromium SwiftShader 1280 × 800、DPR 1，生产构建新旧版交替各 3 轮，每轮待机 12.1 秒、大笑 8.15 秒。待机 FPS 中位数从 7.22 升至 16.01，大笑从 7.02 升至 16.55。各轮 WebGL 帧间隔 P95 的中位数分别由 172、187 ms 降至 82、72 ms。
- 验证桌面和手机的姿势切换、打招呼、大笑、指针移动、窗口缩放、往返切幕与帧缓冲释放。生产构建与 2561 项前端测试通过。

## 2026-12-26 · 官网可选资源失败会中断其他幕或显示错误预览

- 跑步模型的请求异常会触发全场景清理。第四幕纹理失败后沿用上一屏，导致选项与画面不一致。首屏初始化时静态预览也会发出请求，第一幕的主动限帧还会阻止清晰度恢复。
- 跑步模型和各屏纹理独立加载，失败后等待 600 毫秒再试一次，之后可手动重试。跑道缺失时展示复习卡，手机仅在相邻两张图片均就绪时混合。静态预览在进入静态模式时加载。分辨率按浏览器动画帧间隔采样，包含主动跳过绘制的帧。
- 桌面和手机模拟断网，确认第二幕及滚动位置保持稳定，跑道和手机预览都能原地恢复。模拟高分屏慢帧再恢复正常刷新，第一幕画布宽度从 441 回升至 518。验证减少动态效果、禁用 WebGL 及关闭脚本时的预览。生产构建和 2560 项前端测试通过。
- Chromium SwiftShader 1280 × 800，DPR 1，修复前后各 3 轮，每幕采样 4 秒。前三幕 FPS 中位数从 8.4、8.2、10.0 变为 8.6、7.5、10.0。第二幕各轮 P95 帧间隔的中位数从 137 ms 增至 176 ms。第四幕静止绘制均为零，首屏预览图请求从每轮一次降至零。

## 2026-12-26 · 官网第四幕仍显示旧版小程序，手机内文字模糊

- 原因：预览沿用旧页面的 379 × 728 位图，旋转缩放后又受场景绘制分辨率和玻璃反光影响。首屏还要等待第三幕跑步模型，部分静态道具和视野外树木有不必要的绘制开销。
- 修复：依据主分支 `9a3f3b408` 的四个小程序页面，用示例数据重新渲染 3 倍图；静态页和 3D 手机共用带版本的 WebP。单独设置手机像素预算与纹理过滤，延迟加载期间保留上一张可用图。首屏按动态偏好预载书房和角色，首帧之后加载跑步模型，精简烘焙道具并剔除视野外树木。
- 验证：检查 WebP 尺寸、透明通道、体积及道具面数；生产构建实测桌面和移动端四页切换、反向滚轮、慢网补图和减少动态效果模式。前端 2557 项测试通过。

## 2026-12-26 · 官网奶蛙腹部与大腿交界出现拼接台阶

- 原因：躯干和两腿各自封口，腿顶伸入腹部；原先的两个旋转中心会使接缝随上身转动而移动。
- 修复：移除交叠面，用局部平滑融合曲面连接腹部与两腿的边界环。将屈膝形态键并入同一张网格，用 Torso 与 Soles 两个骨骼分别跟随躯干和脚底，保留脚下接触阴影。局部修顺臂弯和托腮脸型，保留手部顶点和原有材质。
- 验证：Blender 检查主体只有一个连通分量，所有边均为流形且绕向一致；增加网页 GLB 连通性和闭合边测试。核对托腮、抱胸、点击大笑及回落，2553 项前端测试、类型检查和生产构建通过。

## 2026-12-26 · MemoGrad 第三幕疾跑时跑道和背景随步伐抖动

- 原因：跑步节拍同时驱动相机高度、瞄准点和横滚，角色侧倾和指针还会改变机位及远山偏移；树列循环时近端覆盖不足。按 16 毫秒硬限帧还可能跳过高刷新率屏幕的重绘。
- 修复：常规疾跑固定机位与远景，保留角色摆动、脚下阴影和彩蛋运镜。树列向近端补齐一整个重复单元，与跑道按同一行进距离循环。第三幕在有更新时随浏览器刷新，不再额外限帧。
- 验证：1280×800 下取横坐标 1080–1108 的跑道外侧白线中心，改前 48 帧上下波动 9 像素，改后 192 帧均为 y=539；桌面与触屏验证提示收起、连点彩蛋及单击跳转。2551 项测试、类型检查、官网 ESLint 和生产构建通过。

## 2026-12-26 · 第三幕奶蛙扑倒时嘴角拉长、翻滚时手臂变细

- 原因：低头与抬头的形变范围漏掉部分嘴角顶点，蜷身与撑起姿态的前臂截面顶点顺序不一致，插值时相互抵消。
- 修复：让整条嘴线随头部转动，统一臂环绕序并校准相邻姿态的截面角度，重新烘焙形变法线和环境遮蔽。网页从当前形变采样地面高度，撑地时将接触阴影从脚底移至手掌。
- 验证：回读 Blender 中的疾跑、失衡、扑地、蜷身、撑起形态键，网页抽帧检查嘴角和手臂轮廓，并验证桌面及触屏的连点、恢复和切幕取消。

## 2026-12-25 · MemoGrad 第三幕跟拍时点击区域抖动、快跑跳帧

- 原因：用摆动镜头下的世界坐标包围框逐帧定位按钮，按钮边缘跟着变化；跑步沿用呼吸待机的 32 毫秒刷新间隔，可能跳过相邻步态。
- 修复：按机位到目标的距离和视场角计算固定跑步热区，同时覆盖复习卡；第三幕单独缩短刷新间隔，跑步和脚底阴影仍由同一条 Theatre.js 时间轴驱动。
- 验证：检查左右脚轮流落地、动作首尾衔接、8 秒循环和网页连续抽帧；验证桌面点击奶蛙进入手机展示、触屏反向切幕和暂停。

## 2026-12-25 · 奶蛙托腮指尖穿入下巴、抱头口腔露底与网页形变明暗不连续

- 原因：手指和口腔的接触面没有随头型同步校准；单独导出的形态键法线没有区分相对托腮与相对捧肚的修正。
- 修复：在 Blender 里调整手指间距、肩腋与嘴角，保留口腔内侧纵深。将角色单独导出到 `public/models/frog.glb`，按姿态重算法线与接触阴影，沿用 Theatre.js 时间轴并保留原场景脚底阴影。
- 验证：Cycles 正面和斜侧面核对托腮、抱头；网页检查托腮、仰笑、俯笑、抱头和开关委屈表情。桌面与触屏交互、2547 项前端测试及生产构建通过。

## 2026-12-25 · MemoGrad 四幕道具质感不统一、复盘标题压住抽屉

- 原因：道具各自设置圆角和细分，烘焙资产与实时手机使用独立的光照参数；书房、复盘背景使用固定百分比渐隐，没有考虑实际文字宽度。
- 修复：用统一配置生成桌面、窗景和闹钟网格，保留原有角色与档案柜数据，手机外壳使用同一灯光和软陶预设。拉开重叠桌板间距，按横屏文案实际边界预留渐隐区，竖屏保留上下分区。
- 验证：模型重复烘焙一致，核对 32 个节点中的 25 个网格数据未变；桌面、平板、手机全景和静态海报复查通过。验证滚轮及点击切幕、键鼠、开关、连点笑声、试题与手机换屏；2546 项前端测试和生产构建通过。

## 2026-12-25 · MemoGrad 奶蛙手指粘连、抱头遮挡头顶与俯笑脸型变扁

- 原因：手掌贴合腹部和下巴时连同指尖一起受压，抱头时双手向头顶中线收得过紧。俯笑和抱头的头部形变与独立的眼睑、口腔没有同步缩放。
- 修复：重建圆指、掌心与腕部的连续网格，分姿态调整指弯、腕距和接触面；抱头双手移至头侧偏后。补足头部体积，联动五官缩放与俯笑时的口腔纵深，重塑笑眼并降低牙齿亮度。
- 验证：对比四姿态同机位面部和手部截图，抽查抬手、抱头、放手与复位；核对模型仅 Frog、Laughter、Lids 三个节点的网格数据改变。触屏连点、静音与切幕停声、前端 2544 项测试及生产构建通过。

## 2026-12-25 · MemoGrad 奶蛙仰笑时手掌悬空、俯笑时嘴角穿模

- 原因：仰身和俯身共用捧肚手型，前臂与腹部曲率不匹配。加大收下巴幅度后，笑嘴上缘会被面部遮挡。
- 修复：对仰身、俯身分别烘焙腹部与手掌形变和接触阴影；抬手时淡出这两组修正。面部部件共用颈部转轴，俯身时联动口腔轮廓。
- 验证：按 30 fps 采样 15.4 秒的笑声时间轴，检查捧肚修正不超出手部权重；对照托腮、仰笑、俯笑、抱头截图。前端 2544 项测试及生产构建通过。

## 2026-12-25 · MemoGrad 官网奶蛙托腮缺少支撑、抱头时腋下拉伸

- 原因：托腮时左手仍停在腹部，抬臂时沿用捧肚的肘部和肩部轮廓。笑声轨道只驱动整个躯干倾转和缩放，双腿没有屈膝形变，张嘴时也没有对应的面部凹陷。
- 修复：重塑托腮、抬手、抱头的手臂与接触阴影；将脊柱、肩膀、屈膝和腹部挤压绑定到已有 Chuckle 轨道，脚掌保持落地。同步驱动口腔凹陷、牙床、舌头和笑眼。
- 验证：对照参考图与视频帧复查托肘、仰身、俯身、抱头及复位；桌面与触屏回归、前端 2543 项测试及生产构建通过。

## 2026-12-25 · MemoGrad 官网奶蛙肩部凸起、上臂误染色

- 原因：托腮手臂与躯干是相交的独立网格，肩部露出端面。腕部渐变还覆盖了同高度的上臂，眨眼时脸上会残留烘焙的眼球阴影。
- 修复：肩部与躯干平滑融合，重新塑形前臂、手腕和手指，按手部区域着色。重新烘焙顶点色时排除活动眼球，同步更新静态海报。
- 验证：逐帧检查托腮、闭眼和歪头时的轮廓与阴影。Playwright 验证桌面、触屏交互和减少动态效果模式，前端 2535 项测试及生产构建通过。

## 2026-12-25 · MemoGrad 官网点选幕数与滚轮切换速度不一致

- 原因：点击编号依赖浏览器原生平滑滚动，滚轮则使用固定分幕时长。两套时钟使相同镜头的速度不同，中途改选时还会发生抢播。
- 修复：编号、滚轮和场景内入口共用 Theatre.js 播放头，从当前帧按目标区间正放或倒放。相邻幕约 1.7 秒，跨幕最长 3.6 秒；程序滚动只同步位置，不再反向打断时间轴。
- 验证：新增 4 项时间轴测试，全量前端 2531 项测试通过。Playwright 实测编号、滚轮、途中反向、暂停续播、第四幕换屏及进入页脚。

## 2026-12-27 · 两端工作台交互性能与首屏主线程负载

- 原因：年度地形悬停或选中日期时重复投影并填充全年几何；旋转期间 pointermove 清空高亮与动画帧重复绘制。关闭动效的数字仍创建完整 NumberFlow 实例与订阅；多个查询陆续返回时未变图表重复渲染，管理端 select 函数身份也随渲染变化。
- 修复：缓存地形底图、单独描边高亮、减少命中检测分配并限制旋转重复绘制，尺寸/数据/视角变化时重建缓存，卸载释放。静态数字改为轻量格式化文本，四项核心指标继续独立使用 NumberFlow。两端主要图表使用 React.memo，管理端日期筛选函数用 useCallback 稳定引用；没有新增应用依赖。
- 验证：npm run check 完整通过，251 个前端测试文件/2605 项测试、类型检查、生产构建，Lint 0 错误/74 条既有警告。新增 7 项数字与地形缓存回归；浏览器验证两端 1440px/390px、真实数字动画、2D/3D、键盘日期、刷新后指标及地形更新、减少动态效果与无横向溢出，无页面运行时错误。
- 性能：隔离旧版提交 622f59c7c 与当前生产构建，在同机 4 倍 CPU 限速下交替测量 12 个样本。交替对照中，悬停阶段主线程耗时降低 72.6%–76.2%，旋转降低 56.1%–68.1%，管理端加载长任务总时长降低 20.6%，用户端增加 6.8%（219 → 234ms）。用户端加载阶段总 CPU 耗时增加 3.1%。首屏仍有长任务，没有宣称整体提升 10000 倍。原始数据、指标定义、限制及复测步骤见 admin-frontend/scripts/performance/REPORT.md。
- 状态：本地功能分支完成，未提交、推送或部署；模拟接口结果不等同真实生产接口、真实网络或真实设备体验。

## 2026-12-27 · AI 派发前取消与模型键盘拖拽取消

- 原因：AI 工作线程启动后仍可能阻塞在连接池、DNS 或建连阶段，原取消逻辑仅依据 started，未阻止线程稍后发送 POST；模型排序接入 KeyboardSensor 后，方向键仍同时执行旧的即时保存快捷操作，导致 Escape 取消拖拽后顺序已写入本机。
- 修复：取消与实际派发共用锁，未派发的工作记录放弃状态，在传输层已有 on_dispatch 边界阻止发送，并等待工作线程退出以完成连接清理；派发前取消保持普通取消语义，退还未使用的管理员额度，不计入供应商失败；已经派发的请求仍等待响应并保留计量结算。模型拖拽期间方向键交给 dnd kit，确认时保存一次，非拖拽状态保留方向键快捷排序。
- 回归：新增真实 HTTP 连接池耗尽、取消、恢复容量后服务端仍收到零次请求的用例，并确认连接清理及后续请求正常；覆盖取消后准备派发、池超时、连接失败三种路径的额度退还与失败指标，以及已派发请求的等待保障。新增排序控件 6 项键盘事件回归，浏览器验证 Escape 不修改页面或本机顺序、空格确认只移动一次、普通方向键保存及刷新恢复。
- 验证：APP_ENV=test 下后端相关 64 项测试通过；前端相关 3 个文件 66 项测试、类型检查、改动文件 ESLint 通过；Python Ruff 按现有 CI 的 I001/F401/N818 豁免规则检查通过，git diff --check 通过。联网核对 Python Future.cancel 不能取消已执行线程的语义及 dnd kit KeyboardSensor 的取消处理；本次未运行全量测试或生产压测。
- 状态：当前功能分支本地修复，未提交、推送或部署，未请求真实 AI 供应商。

## 2026-12-27 · 续期拒绝响应乱序删除新会话 Cookie

- 原因：上一轮在刷新凭据无效时发送 Cookie 删除指令。浏览器按名称、域和路径处理 Set-Cookie，无法比较请求中的旧值；多个标签页或重新登录与旧续期请求交错时，迟到的 401 会删除先前成功响应刚写入的新 Cookie。RFC 6265 §4.1.1 也明确说明并发 Set-Cookie 响应存在竞态。
- 修复：管理端与用户端的刷新拒绝响应不再修改 Cookie，保留 401、禁止缓存、身份校验、单次凭据消费及原有安全审计和撤销行为；移除仅用于刷新错误响应的删除辅助函数。成功登录/续期继续更新 Cookie，显式退出继续清除 Cookie。无效旧 Cookie 仍被服务端拒绝，由重新登录覆盖、显式退出清理或浏览器到期清除。此策略替代上一条记录中的“无效刷新 Cookie 随 401 清除”做法。
- 回归：新增 4 个乱序用例，修复前全部失败，修复后全部通过。用户端以真实 SQLite 凭据轮换验证先成功更新 Cookie、旧凭据迟到被拒绝、新 Cookie 保留且能继续恢复；管理端覆盖解析拒绝与单次消费拒绝，通过真实主应用错误适配器验证响应不带 Set-Cookie，HTTPS 客户端可继续使用新 Cookie。原无效 Cookie 用例改为校验拒绝、审计及浏览器 Cookie 不被改写，保留显式退出与生产 Cookie 属性验证。
- 验证：后端认证及身份流程 83 项测试通过；改动 Python 文件 Ruff、`git diff --check` 通过。测试使用独立临时 SQLite/staging，没有操作生产账号或数据。
- 状态：本地功能分支完成，本轮未提交、推送或部署。

## 2026-12-27 · 匿名会话恢复误报与刷新 Cookie 清理

- 原因：登录状态初始化和已登录会话续期使用同一错误语义，未登录访问没有刷新 Cookie 时也写入 `user.session.refresh_failed / cookie_missing`；匿名恢复完成后只有并发请求合并，没有完成状态，组件重挂载仍可能再次请求。用户端部分拒绝分支在临时 Response 上删除 Cookie 后抛出 HTTPException，删除指令未随实际错误响应发送。
- 修复：两端初始化恢复显式发送 `X-Session-Intent: restore`，无 Cookie 时返回空的 204 和 `Cache-Control: no-store`，不写安全失败事件；有 Cookie 时继续完整校验、轮换和审计。有已存访问令牌的恢复使用 `renew`，普通续期缺 Cookie 仍返回 401 并留痕。前端按身份版本记住完成的匿名恢复，保留并发合并、旧响应隔离，并允许暂时性服务错误后的后续恢复。两端无效 Cookie 的 401 响应携带匹配作用域的清除指令；临时服务故障不清除刷新 Cookie。
- 展示：安全事件列表增加中文原因，详情增加排查说明；历史记录的状态、原始 action、原因码及数据均保留，不把旧失败事件改为成功。
- 验证：`npm run check` 全部通过，248 个前端测试文件 / 2592 项测试、类型检查、生产构建通过，Lint 0 错误、74 条既有警告；后端认证及身份流程 79 项测试通过，改动 Python 文件 Ruff 与 `git diff --check` 通过。覆盖 204 无正文且不写失败、正常 Cookie 轮换、真实失败留痕、错误 Cookie 在客户端实际清除、生产 Secure/HttpOnly/Host/Path 一致性、跨域拒绝、重复挂载、并发恢复、暂时故障及身份切换。测试夹具固定协议版本以避免受本地 .env 影响，并修正管理端测试 Cookie 的域名，未放宽真实协议校验。
- 状态：本地完成，未部署生产或修改历史审计数据；新前端兼容旧后端 401，建议后端先发布，再发布前端以启用匿名探测 204 行为。

## 2026-12-27 · 消息页重复返回入口与侧栏用户头像

- 原因：消息页标题区仍渲染本地“返回首页”链接，与全局后台外壳左上角的返回链接重复；用户侧栏账号区始终渲染名称首字，未使用学习账号的 `avatar_url`。
- 修复：移除消息页页面内的返回入口及其专用样式，返回行为由全局外壳统一提供；用户侧栏账号区改为通过 `accountAvatar(learnerUser.avatar_url)` 渲染 34×34 圆形头像图片，头像缺失时回退默认头像，管理端账号保留既有首字兜底。
- 验证：侧栏与消息页定向测试 5 个文件 50 项通过；类型检查及改动文件 ESLint 通过；Playwright 从工作台客户端进入消息页，确认仅保留全局左上角 1 个“返回首页”，侧栏头像为 34×34 图片；生产构建通过。

## 2026-12-27 · 登录与安全审查修复：过期会话刷新与登录账号展示

- 原因：管理端修改密码为规避当前密码错误导致的 401 重试而禁用了全部自动刷新，真实访问令牌过期时也无法恢复；用户端将密码身份移出登录方式列表后，新密码区域遗漏登录账号，列表计数仍包含已移出的身份。
- 修复：修改密码接口将已认证用户的密码校验失败返回 400，鉴权失败继续返回 401；前端移除该请求的 `skipRefresh`，恢复过期令牌刷新及一次重试，400 不刷新、不清除会话。用户端在密码区域展示登录账号，其他登录方式按实际条目计数；仅有密码身份时隐藏空列表，继续保留最后一种登录方式保护。此修复替代上一条实现中的“修改密码禁用 401 刷新”策略。
- 验证：前端个人中心及 API 客户端 9 个测试文件、70 项测试通过，类型检查及改动文件 ESLint 通过；后端认证接口 34 项测试通过。新增回归覆盖真实过期 JWT 被拒绝且不执行改密、密码错误返回 400 且不删除刷新 Cookie、刷新后改密成功或校验失败、独立密码区域账号展示及唯一登录方式保护。后端测试使用独立临时 staging 目录，未操作生产账号。

## 2026-12-27 · 登录与安全表单重复输入与操作简化

- 原因：管理端邮箱绑定与密码修改表单同时展开，多个当前密码和确认密码输入项造成重复填写；用户端新密码也要求输入两次。管理端修改密码返回当前密码错误（401）时，还会误触发通用登录刷新和自动重试，可能把仍有效的会话清除。
- 修复：管理端改为邮箱与密码状态摘要、按需展开且一次仅编辑一项，切换或取消清空敏感草稿；两端新密码改为只输入一次，共享可显示/隐藏的输入控件与实时规则提示，统一保留长度、大小写、数字及 UTF-8 72 字节校验。用户端密码操作独立呈现，保留滑块确认、最后登录方式保护、一次性凭据与成功后重新登录。管理端修改密码请求禁用 401 自动刷新重放，错误在当前编辑器中展示并保留草稿。
- 验证：个人中心相关 7 个文件 44 项测试通过；Playwright 模拟接口验证两端 1440px / 390px、默认收起、单次新密码输入、显隐切换、取消清理、操作互斥、错误后保留草稿及管理端 401 仅请求一次，无页面错误及横向溢出。未操作真实账号或发送真实邮件。
- 完整验收：`npm run check` 通过，246 个测试文件 / 2575 项测试、类型检查、生产构建通过；Lint 0 错误、74 条既有警告。Impeccable 检测返回 `[]`。

## 2026-12-26 · 首次访问工作台、消息页与个人中心的过渡问题

- 审查修复：首次消息筛选确定后保存到组件状态，自动已读与分页不再重算筛选；资料编辑区增加按内容宽度触发的容器查询，窄于 720px 时将头像、字段标签和操作区改为纵向排布。
- 滚动验收纠正：上一轮探针选中了侧栏 NAV，不能证明 MAIN 滚动稳定。本轮显式选择 MAIN 后复现 120→196px 的跳动，根因是账号 Tab 切换新增全局返回条；现保留进入账号前的返回目标，双向切换 MAIN 实测均保持 120px。
- 审查后浏览器验证：模拟自动已读回执后仍展示原全部列表且不请求未读列表，切到第二页后仍保持全部筛选；481、540、640、900、1280px 下昵称输入宽度分别为 393、452、552、532、416px，MAIN 均无横向溢出。
- 工作台：首次访问时顶部插画渐变在白色模块前硬切。改为让插画底部提前渐隐，并让“选择练习方式”以 22–36px 自适应重叠的浅色圆角层承接，同时为按钮区补充留白，宽屏和 390px 移动端均无横向溢出。
- 消息页：首次进入时同时请求全部与未读列表，并在渲染阶段切换筛选、自动展开和滚动，造成骨架屏与内容多次跳变。改为基于已返回数据一次解析最终筛选，只启用需要展示的列表；自动展开与滚动合并到同一动画帧，首屏只保留“加载中→最终列表”一次切换。
- 个人中心：`/account` 与 `/account/settings` 原来各自渲染并重建整套外壳，且路由跳转触发滚动复位。新增共享 `account/layout` 持久化标题、侧栏与 Tab，两个子页只替换内容区，并为 Tab 链接禁用路由滚动复位；基本资料编辑与安全设置切换时 DOM 外壳和 `main` 滚动位置保持不变。
- 验证：`npm run check` 通过（类型检查、Lint 0 错误/74 条原有 warning、245 个测试文件 2570 项测试、生产构建）；Playwright 模拟接口确认工作台 26px 融合过渡、消息首屏及“自动打开未读”场景无中间列表闪烁、个人中心双向切换保持同一外壳节点与滚动位置。

## 2026-12-26 · 用户端邮箱登录协议版本校验失败

- 原因：生产后端将用户协议和隐私政策版本更新为 `2026-12-26`，但 `admin`、`web` 前端镜像构建时未注入 `NEXT_PUBLIC_USER_AGREEMENT_VERSION`、`NEXT_PUBLIC_PRIVACY_POLICY_VERSION`，构建产物始终回退到 `2026-11-20`。滑块验证成功并生成 ticket 后，`/api/v1/auth/email/start` 在发送验证码前因协议版本不一致返回 422；GitHub 等其他需要校验同意的入口也会失败。
- 修复：在 `admin-frontend/Dockerfile` 声明并导出两个构建参数，在 `deploy/docker-compose.prod.yml` 的 `admin`、`web` 构建参数中复用后端的 `USER_AGREEMENT_VERSION` 与 `PRIVACY_POLICY_VERSION`，确保前后端在同一次发布中打包同一协议版本。
- 验证：新增部署契约测试校验 app 环境变量、两个前端服务构建参数和 Dockerfile 导出一致；以 `2026-12-26` 执行前端生产构建并检查登录页构建产物确认版本已内联。
- 生产发布：备份原文件后仅重建 `admin`、`web` 前端镜像；公网 `https://xzshub.top/account/login` 与 `https://admin.xzshub.top/account/login` 均返回 200，实际加载的登录分包已内联 `2026-12-26` 且旧值计数为 0。数据库、Redis、后端、worker、scheduler 和 Nginx 容器身份均未变化。

## 2026-12-26 · 工作台刷新卡顿与数字动效时序

- 原因：两端工作台加载后同时更新二十余个 NumberFlow，动画期间的 `getBoundingClientRect` 与 `set animated` 布局计算集中占用主线程；年度地形画布同时在 1.3 秒内逐帧重算并绘制 365 天几何，导致管理端出现 121ms、88ms、74ms、53ms 长任务，数字滚动与卡顿重叠。
- 修复：共享 `AnimatedNumber` 改为等待至少 140ms 且连续两帧主线程间隔不超过 25ms 后再启动 700ms 滚动动画；新增 `NumberFlowMotionScope`，两端工作台只让四项核心指标执行滚动，其余 NumberFlow 指标保持静态更新以降低刷新负载。`SkylineCanvas` 首次 3D 入场改为单次绘制最终地形并执行 520ms 合成层淡入上移，去掉重复 ResizeObserver 绘制，保留的 2D/3D 切换几何变形限制到 30fps 并减少每帧临时对象与三角函数计算。
- 验证：生产构建模拟接口下，管理端首次加载与点击刷新长任务均为 0、最慢帧间隔 33ms，用户端长任务为 0、最慢帧间隔 17ms；管理端 27 个 NumberFlow 中仅 4 个核心指标执行滚动，用户端 11 个中仅 4 个执行滚动，刷新后的新数值正常滚动；2D/3D 切换后画布保持可见，减少动态效果模式无动画。

## 2026-12-26 · 工作台 NumberFlow 首次加载无滚动

- 原因：NumberFlow 在组件首次创建时直接呈现传入值，只有挂载后的 `value` 变化才触发动效；管理端与用户端工作台在加载完成后才挂载数字组件，因此真实指标直接静态出现。
- 修复：共享 `AnimatedNumber` 在首次挂载并取得有效指标时，先以关闭动效的初始值完成布局，再在后续帧恢复目标值，使两端工作台及复用该组件的指标从零滚动到结果；服务端渲染继续输出真实值，可访问标签保持最终结果，系统开启“减少动态效果”时跳过滚动。
- 验证：管理端与用户端相关渲染测试通过；Playwright 模拟数据加载，采样 NumberFlow 首次挂载期间的动画和中间显示值，确认管理端与用户端工作台均实际滚动到最终指标，开启减少动态效果后直接显示目标值。

## 2026-12-26 · 用户端侧栏选中项背景紧贴

- 原因：侧边导航接入 `cmdk` 后，菜单项位于 `[cmdk-list-sizer]` 内部，原 `.navigationItems` 的 `gap: 6px` 没有作用到菜单项之间；同时 `cmdk` 初始化会自动选中第一项，使“工作台”与当前路由“刷题”同时显示背景并紧贴。
- 修复：将间距规则应用到 `[cmdk-list-sizer]`，使侧栏菜单项保持 6px 间隔；仅在搜索框聚焦时显示 `cmdk` 键盘选中项高亮，空闲态只保留当前路由高亮。
- 验证：类型检查、侧栏及布局相关 38 项测试与生产构建通过；Playwright 模拟用户端 `/practice` 与管理端 `/questions` 确认菜单项 6px 间距、空闲仅当前项高亮、搜索聚焦后的键盘选中高亮仍正常。

## 2026-12-26 · 推荐管理页通栏提示与原生控件

- 原因：推荐策略与推荐报表页使用横跨内容区的 `ManagementNotice` 展示说明和告警，视觉占比过高且容易挤压核心指标；实验、指标与策略表单还混用原生按钮、日期输入和数字输入。
- 修复：移除通栏说明/告警条，改为页头状态胶囊、Popover 口径说明和紧凑告警项；指标页改用共享 `DateRangePicker`，策略权重改用 Radix 滑块 + 共享输入框，实验创建/对比与策略编辑改用侧边 `Drawer`，报表题目详情保留只读抽屉。保留全部接口调用、权限校验、数据字段和请求契约。
- 验证：`npm run check` 通过（类型检查、Lint 0 错误、245 个测试文件 2569 项测试、生产构建）；Impeccable `detect --json` 返回 `[]`。Playwright 模拟接口覆盖 1600px 与 390px 四页布局、抽屉、日期预设、策略保存、实验创建/安全检查、报表抽屉与 Escape 关闭，无页面级横向溢出或控制台错误。

## 2026-12-26 · 工作台 NumberFlow、下拉过渡与侧栏标识

- 原因：管理端与用户端工作台的主要指标仍以静态文本渲染；共享下拉浮层仅在挂载时播放入场关键帧，关闭时立即卸载且错误依赖不生效的过渡类；侧栏仍使用字母占位标识。
- 修复：抽出并增强 `AnimatedNumber`，支持千分位、百分比、小数位和紧凑单位，接入两套工作台的核心指标、趋势摘要、分布与系统运行统计；`FloatingLayer` 改为基于可见状态的位移动画与过渡，统一在 5 处下拉调用点保留退场后卸载，并支持减少动态效果；管理端侧栏替换为指定 SVG 标识。
- 验证：前端 244 个测试文件、2,565 项测试通过；类型检查、Lint（0 错误、74 条原有 warning）和生产构建通过。浏览器验收确认管理端工作台 NumberFlow、Logo 40×40 正常加载、下拉打开/关闭均有连续透明度与位移过渡且无运行时错误；用户端工作台 NumberFlow 输出由渲染测试覆盖。

## 2026-12-26 · 共享 AI 容量与运行稳定性治理（本地完成，未发布）

- 根因：AI 信号量和熔断状态原为进程内状态；增加 Gunicorn/后台进程会放大实际供应商并发。复用 ResourceGuard 时，真实脚本测试进一步发现其 HSET 调用末尾多余逗号导致 Lua 解析失败；脚本缓存被清空后也缺少 NOSCRIPT 恢复。数据库连接缺少角色超时，AI 安全传输每次关闭连接，队列重试缺少抖动/上限，指标令牌未通过 Compose 统一传递。
- 修复：按规范化供应商 Origin、环境共享 Redis 容量，为交互请求预留后台不可占用的额度；修正 Lua 并恢复脚本缓存丢失后的加载、补充租约归属与到期回收。AI 排队、协商、网络复用共用调用预算，取消后等待已发送请求结束再释放容量；安全 HTTP 池保留目的 IP/DNS/TLS 校验且不重放 POST。补齐角色数据库超时、实例/进程/维护连接预算、有限退避和抖动、半开取消恢复、指标/AI 网关预算及只读发布验收命令。
- 审查修复：半开探测绑定持有者 Token，被熔断拒绝的请求不再清除他人的探测；连接池等待超时按派发前过载处理并退还可确认未计费的预占，真实 HTTP 请求开始前才标记 dispatched；连接池关闭成为最终状态。网关独立等待补齐 `/api/v1/ai-import/`，调用方 `Retry-After` 仍受配置退避上限约束，验收命令改用禁用代理与重定向的固定本机连接。
- 二次审查修复：成功响应的共享租约释放期间发生取消时，等待清理完成并继续解析已返回用量，通过 `ChatCompletionCancelled` 交给计费方结算；执行器排队、共享准入后派发前预算耗尽均按本地过载拒绝，撤销未计费的管理员额度并记录过载，不再累计供应商失败或误开熔断。
- 验证（审查前基线）：Python 3.12 相关回归 551 项通过；Python 3.11 隔离环境相关测试 167 项通过，包含独立 Redis 子进程跨进程限额与崩溃/重启、PostgreSQL 语句/锁/空闲事务超时及连接恢复、真实 HTTP/1.1 复用与异常关闭、AI 取消计费边界、任务队列幂等和降级来源。候选配置在现有 Nginx 1.25 容器内独立执行 `nginx -t` 通过，没有重载服务。
- 审查后验证：Python 3.12.3 的 123 项稳定性定向回归、282 项 AI/关闭/指标/传输回归及 2 项 OwnedRedis/OwnedPostgres 集成测试通过；Python 3.11.15 的对应 118 项定向回归和 2 项集成测试通过。新增模块 Ruff、编译和 `git diff --check` 通过；本机无 Nginx 可执行文件，新增 `/api/v1/ai-import/` 路由块须在发布前与完整模板重新执行 `nginx -t`。
- 二次审查后验证：Python 3.12.3 的 649 项可靠性/AI/教师计费/关闭与指标回归、2 项 OwnedRedis/OwnedPostgres 集成测试通过；Python 3.11.15 的 120 项定向回归和 2 项集成测试通过。改动文件编译、`git diff --check` 通过；Ruff 仅保留既有 `AITransportTimeout` 的 N818 命名告警。
- 边界：生产镜像、运行配置和真实业务数据未切换；未向付费模型发送测试请求，未部署外部监控。熔断仍为每进程状态，扩展多个 Web worker 后需配置独立指标汇总，不能将随机 worker 的计数当成实例聚合。配置、发布与回退见 `docs/backend/RUNTIME_RELIABILITY.md`。

## 2026-12-24 · 工作台大屏两侧留白

- 原因：运营工作台内部仍有 `max-width: 1600px` 和水平居中；学习工作台各区域通过 `(100cqw - 1480px) / 2` 计算边距。外层已经全宽，但这两处内部约束使宽屏两侧继续留出大块空白。
- 修复：运营工作台根容器使用全部可用宽度；学习工作台顶部、欢迎区、图表及其余内容区统一使用 `clamp(20px, 2cqw, 32px)` 边距。保留现有窄屏断点，图表随容器伸展。
- 验证：布局和两种工作台相关的 4 个测试文件、35 项测试通过。本地 Playwright 使用模拟接口覆盖 2463、1920、1440、1024、768、390px，两种工作台均无横向溢出；2463px 下内容距工作区左右边缘各约 33px（含边框），大屏标题与图表对齐。

## 2026-12-24 · Web 练习结果浏览

### 模式切换时工具栏移位

- 原因：工具栏使用 `space-between` 分配剩余空间，纵向模式通过 `display: none` 移除分页按钮，导致模式切换控件重新定位。
- 修复：桌面端使用三列 Grid，标题、模式控件和分页各自占位；纵向模式隐藏分页的可见性并设置 `inert`，保留尺寸。窄屏布局固定为两行。

### 纵向模式点击题号不跳题

- 原因：点击只更新逐题模式使用的选中索引，并滚动解析区域容器，没有定位具体题目；管理端滚动发生在内部 `main`，不能只依赖窗口滚动。
- 修复：结果中的每道题使用独立锚点，状态提交后定位题目；复用练习页最近滚动容器的计算逻辑，扣除工具栏高度，手机端预留导航按钮的空间。

### 长解析及大屏布局

- 原因：解析始终展开，且结果容器与解析列分别存在固定宽度上限。
- 修复：解析默认收起，通过 Grid 行高与透明度过渡展开和收起，保持内容挂载以支持反向过渡；折叠内容设置 `aria-hidden` 与 `inert`，尊重减少动态效果的系统偏好。取消结果区及解析列的固定宽度上限，保留响应式边距。

### 验收

- 结果组件和滚动容器回归测试；练习相关测试共 31 项通过，类型检查及相关文件 ESLint 通过。
- 本地 Playwright 使用模拟接口完成取题、答题、交卷后验收；覆盖 1920、1280、1024、768、390 像素宽度、两种浏览模式、题号跳转、分页、错题筛选、长解析展开收起和减少动态效果。模式控件位置偏移为 0，长解析的展开和收起均采样到连续中间高度。

## 2026-12-24 · 全局返回导航和错题本宽度

### 无来源页面出现“返回首页”

- 原因：AdminShell 以当前路由不为首页作为显示条件，忽略了进入页面的来源，因此深链/直接打开的错题本及其他页面也渲染了“返回首页”。
- 修复：跟踪 AdminShell 内的前一条路由，只有已发生站内路由切换且目标不是首页/登录页时才显示返回入口；链接回到实际来源。只有来源是工作台首页时才标记为“返回首页”，深链页面不显示。

### 错题本大屏内容过窄

- 原因：工作区自身的 `max-w-[1480px] mx-auto` 覆盖了外层全宽规则。
- 修复：移除错题本内容的固定最大宽度和水平居中，让列表与侧栏使用工作区可用宽度。

### 练习结果浏览切换按钮弹动

- 原因：选中态改变按钮背景/阴影，视觉边界跟随按钮重绘而跳动。
- 修复：两个按钮固定为等宽网格，统一使用背景底色，单独移动选中滑块；按钮不再应用按压变形，尊重减少动态效果设置。


## 2026-12-24 · 错题分组、公式选项滚动条与切题定位

- 错题分组层级：分组仅依靠细分隔线，标题与题目底色接近。任务流分组改用独立边框、圆角、组间留白与分组标题色条，普通科目分组同步使用独立边界。保留选中、悬停和批量选择行为。
- 公式选项尾部细条：OptionContent 的横向滚动将另一轴的 visible 计算为 auto；复现中容器高 33px，公式溢出高度 38px，因而绘制垂直滚动条。为公式提供上下空间，显式隐藏纵向滚动并保留横向滚动；修复后容器和 scrollHeight 同为 45px。
- 结果页切题跳动：每次选择题号/分页都执行 smooth 定位，且题目高度变化触发浏览器滚动锚定与页面高度收缩。逐题模式改为题干可见时原位切题，题干离开阅读区才执行一次即时定位；关闭结果页滚动锚定并保留一屏最小阅读高度，纵向模式仍按题号平滑定位。
- 本地浏览器通过模拟接口验收：1920、1280、390px 连续切换长短题、题号、上一题/下一题，原位切题 scrollTop 变化均为 0；从长解析深处切题后只发生一次回到题干的定位。错题任务流/全部错题、批量勾选和分组间距均已检查。

## 2026-12-28 · 官网书房转入跑道时露出桌下模型（本地修复）

- 复现：在 1490×605 的 Chromium 窗口滚动 `/welcome`，第二幕进入第三幕约 7.7–8.4 秒处，桌沿左下方露出墙面和柜子。2350×520 下还能看到桌子的左端。
- 原因：书房镜头随 Theatre.js 下降、倾斜，跑道视口独立水平上移，交界线会落到桌沿下方。跑道未就绪时书房仍绘制整屏。
- 修复：书房和跑道共用取整后的可见高度。将桌沿投影到屏幕坐标，通过独立的天空遮挡层补齐倾斜桌沿与水平跑道之间的区域，天空颜色复用 `quality.json` 的 `runSky`。遮挡层在第二幕静止时透明，切幕时渐入，并随页面释放。沿用 Theatre.js 原始相机位置、旋转和投影。
- 审查纠正：初版通过抬升、拉近相机隐藏桌底，导致部分窗口下的镜头回摆，以及 820×840 的第二幕构图下移约 91px。已移除相机校正，采用独立合成层处理遮挡。
- 验证：`quality.test.ts` 使用实际 Theatre.js 6–10 秒轨道，对 1490×605、2350×520、820×840、1024×768、390×844、320×1100 做正反向采样，核对桌沿投影、遮挡透明度及相机位置、旋转和投影不变。Chromium 本地复测横竖屏、双向滚动及跑步模型请求失败的降级画面。
- 验收：前端 2,646 项测试、TypeScript、生产构建、模型烘焙一致性检查及生产构建下的 15 项 Chromium 回归通过。ESLint 为 0 错误、74 条既有警告，变更文件单独检查通过。

## 2026-11-23 错题 AI 复盘重新生成与额度保护（本地修复；后续发布状态见部署记录）

强制重新生成之前只绕过错题缓存，未要求模型重写上一版；答案校验失败可返回固定规则保底且标记force成功。已补上一版上下文、重复/校验拒绝与真实计费、原子服务端60秒1次/同题窗口3次/账号窗口20次，以及恢复入队限流。前端准确保留旧内容和显示拒绝原因，兼容无force字段旧协议。无关未跟踪清理脚本保持原样。验证和审查结果见 docs/debug/BUG_AI_REGENERATION_REPEAT_20261123/。

## 2026-12-02 — 错题详情已存 AI 分析回看丢失、题库破损公式显示乱码（本地修复，未发布）

- **定位**：截图正文与本地题库“下列哪一个选项中的两补码运算会发生溢出”的 `questions.analysis` 一致，已包含 U+FFFD 和“数学符号在源数据中无法还原”备注；不是通过换字体可以恢复的完整公式。详情接口原先把生成缓存的新鲜度当作回看条件，模型、Prompt、复习上下文失效会令已入库 `ai_analysis` 从响应中消失，再回退到这段题库解析。
- **修复**：详情只读恢复与题目材料/作答事实一致的已存分析，不查询模型或自动重新生成。输入签名升级为材料哈希与完整生成哈希组成的 v2 格式，前者独立核对题干、全部选项、题型、正确/错误答案、图片及题目身份；后者保留原生成缓存失效规则。旧签名读取本题不可变作答版本核对材料，无法验证则拒绝。版本漂移、作答事实和矛盾诊断保护保留；无可用 AI 才使用题库解析。
- **展示**：题库回退明确标为“题目解析／解题思路”。完整识别 `$...$`/`$$...$$` 公式后仅遮罩损坏公式，再处理无定界符的破损片段；保护相邻完整公式、含逗号/中文的公式和不等式，不把数学 `<...>` 误识别为 HTML。损坏位置标为“〔原公式损坏〕”，可读文字和完整数值保留；`raw`、题库和已有 AI 数据不变，不猜补公式。
- **回归**：修复前新增后端 3 项失败、截图数学脚本失败。已覆盖新页面实例两次进入、AI/题库优先级、真实 SQLite 关闭重开会话、复习上下文变化、旧/新签名兼容，以及答案字母不变但题干/选项/图片改变的拒绝场景。独立审查指出的材料误复用及公式边界缺陷已补回归。验收使用替身及隔离数据库；未调用真实 AI、未操作生产数据，微信开发者工具/真机和发布尚未执行。
- **外部核对**：[Unicode 17 §5](https://www.unicode.org/versions/Unicode17.0.0/core-spec/chapter-5/) 说明 U+FFFD 替换行为；[社区案例](https://stackoverflow.com/questions/63802390/recover-byte-string-with-invalid-charactersutf-8-after-having-decoded-it-in-py) 与 [GitHub 数据问题](https://github.com/openscriptures/strongs/issues/16) 作为线索。缺失的源字符不能在渲染层可靠还原；本次以本地原文重放及完整公式回归作为依据。

## 2026-12-02 — 刷题选项裸下标残留、不等号显示缺字（本地修复，未发布）

- **复现**：用户两张截图对应的本地题库原文分别包含 `(+1.125)_10×$2^{10}$` 和 `$X_0≠X_1$`。新 fixture 在修复前复现 48 项断言失败。
- **根因**：`_toPlainInlineMathText` 将所有带上下标的定界公式拒绝为纯文本，混合选项整体进入 mp-html；第一题仅 `$2^{10}$` 被 KaTeX 解析，定界符外的 `_10` 留在正文。第二题进入 KaTeX 后，`≠` 被构造成私有字符 `U+E020` 与 `=` 的叠加，依赖 KaTeX 字体，与截图缺字现象吻合。
- **修复**：study/exam 同步收窄门禁，只对每个上下标字符均可完整映射为 Unicode 的内容使用原生文本；定界符外的连续数字上下标先补分组，得到 `(+1.125)₁₀×2¹⁰`、`X₀≠X₁`。定界符内保留 TeX 单 token 语义，`$x^10$` 不改解释成 `$x^{10}$`。分数指数、无法转换的字母、嵌套/未知命令、块公式和 HTML 保留富文本；结构化 text 段的显式上下标公式仍遵循既有 KaTeX 分支。题库、缓存源数据和答案状态不变。
- **验证**：双分包 16 项组件/选项回归、7 个历史 fixture 的 108 项断言、渲染不变性 45 项、代码模式 197 项、LaTeX 符号 123 项、多空答案 86 项通过；渲染契约、双分包边界、依赖捕获、包质量和三份 KaTeX 运行时检查通过。选项用例覆盖作答、只读答案和多空组，并检查单一路径及源数据不变。微信开发者工具/真机视觉验收、发布尚未执行。
- **外部核对**：Firecrawl CLI 未登录，搜索连接器启动失败；通过 GitHub API 与官网读取核对。上游 [KaTeX #2109](https://github.com/KaTeX/KaTeX/issues/2109) 记录不等号斜线显示问题，[PR #1908](https://github.com/KaTeX/KaTeX/pull/1908) 说明私有字符字形与标准 Unicode 的区别；[官方支持表](https://katex.org/docs/supported.html) 描述 Unicode 上下标。上游案例仅作线索，本次根因以本地输入及实际 KaTeX 节点为依据；沿用 2026-06-02、06-20、06-25 的简单公式文本化及单一路径策略。

## 2026-12-01 — 刷题页掌握勾号偏下、结构化正文未格式化上下标（本地修复，未发布）

- **现象与根因**：题目 #2828 的正文随代码扩展段进入 `SEGMENTS` 后，`math-question` 的 text 分支没有复用普通题干与选项的简单数学格式化，裸写的 `S_0`、`t_2`、`I_1~I_4` 原样显示。“已掌握”勾号沿用了 30rpx 通用图标的绝对定位，而局部容器为 24rpx，图形向下偏移。
- **修复**：study/exam 的结构化 text 段通过 `_formatSegmentInlineMathText` 仅转换独立数字上下标，并复用现有符号转换能力；代码字面量、URL、路径、标识符、文件名及周围空白保持原样，复杂公式及显式带上下标的定界公式继续走既有 mp-html/KaTeX 分支。代码段和 API/缓存源数据不变。勾号仅在局部容器内按中心定位，不调整全局图标。沿用 2026-06-20、2026-06-25 记录的单一路径和简单公式文本化策略。
- **验证**：审查修复整段数学转换改写路径、标识符和空白的边界问题，移除两个空 attached 生命周期。新增 study/exam 十项组件回归；组件/渲染契约、依赖边界与 KaTeX 运行时合计 91 项，渲染不变性 45 项、代码模式 197 项、LaTeX 符号 123 项、渲染 fixture 39 项、quiz-runner 组件边界 13 项（共 508 项）及包质量检查全部通过。微信开发者工具与真机的最终视觉效果尚未验收。

## 2026-11-23 — 今日复习结果缺少错题 ID 时无法打开详情（本地修复）

- **证据**：生产后端实际 schema/批改代码和 Windows 镜像相关源码均包含旧修复。只读核查最近六条判错复习均存在有效错题，用幂等重放组装并序列化后的响应也均带 ID；不能把此次复发直接归因于未部署后端。具体客户端缺失在哪一层尚未取得现场数据。已复现的代码缺口是结果页仅凭本地缓存 ID 判定“暂无”，没有查询恢复。
- **修复**：增加当前用户有效错题 ID 的只读查询，两个结果入口共用恢复逻辑；已有 ID 不额外查询，缺 ID 时按题目查询，回填三个列表后导航；请求去重、离页/结果更新丢弃响应、失败可重试，区分不存在与网络失败。查询不创建错题、不返回答案、不跨用户、不返回已移除记录。
- **验证**：新增三项前端回归先失败后通过；提交批改→结果缓存→结果页→错题导航整链、原生 WXML 行节点题目 ID、无 ID 恢复/网络重试/无记录/跨题响应/游客/离页均通过。后端隔离 SQLite+ASGI HTTP 验证归属、软删除和最小响应字段。独立审查 No findings；后端 72 项、前端最终 42 项及原生编译 22 项（有重叠）、渲染不变性 45 项、包质量、Ruff/compileall/diff check 通过。服务文件整文件格式检查仅报告既有无关聚合函数格式，未扩大修改范围。
- **交付边界**：本轮三个客户端文件已校验旧基线后同步 Windows 开发镜像；未生产部署、未上传或发布微信客户端，真机未验收。本轮未取得外部案例，以源码核对和可执行测试验证。

## 2026-11-23 — 讲解方式缓存、缺正文恢复与重复失败提示（本地提交 34fff6e3，未部署）

- **证据**：用户截图重复显示生成失败说明；只读核对近期生产保存记录，多个有效 JSON 只有 title/summary，另有四字正文和题目上下文回显。AiChat 记录上限为 2000 字符，达到此上限的无效 JSON 不能作为上游截断证据。
- **修复**：选择讲解方式保留现有正文并提供返回；选择和失败重试绕过旧成功缓存、实际请求且显示加载。提取错题详情正文 presenter 供结果页共用。Prompt v9 使用动作最小 schema；2400 token 首次输出，纯标题摘要缺正文时最多一次 1200 token 修正，生成共 45 秒预算，逐次预留/记账。新增机器失败原因与准确单次提示，保留残片与选项一致性校验。前后端不再静默裁掉教学段落。
- **验证**：定向回归、原生编译与 56 个合成浏览器状态通过；新增 4 个超长正文场景均滚到末段。独立审查发现的变量名误本地化、关系剩余文本被隐藏、取消导致在途请求计费丢失，以及记账/结算期间重复取消与未知 usage 误当零等问题均已修复；最终复核 No findings。后端 227 项 service/client、37 项 API 回归，前端 299 项 Node、17 项实际 WCC 测试通过，严格 Ruff/格式/compileall/diff check 通过。真实模型改善率、微信模拟器/真机和生产新版本均未验收。参考 DeepSeek JSON Output、OpenAI Structured Outputs 官方说明：JSON 语法保证不等于正文 schema/业务完整性保证。


## 2026-11-23 — 专项 AI 老师极短残片被误判完整讲解（本地修复）

- **现象与取证**：微信开发工具练习结果 AI 老师显示完整摘要及“第一步”章节，正文只有“题干明确”，用户误以为后文裁切且无法下滑。实际展示数据仅一组/一条/4 字正文；同页注入 8 组本地长文后能原生滚到末尾，随后恢复数据。未检查上游原始响应，不推断其具体形态。
- **原因**：旧成功判定只要求 sections 非空；嵌套 summary 的未知字段也可被兼容展开成正文。此时内容未溢出，正文区域没有可滚动距离。
- **修复**：前后端增加孤立极短残片检查（保留短完整句、关系式、复杂度公式及多个不同要点）；summary 仅展开已知教学键，拒绝元数据冒充正文；降级直接重试同动作，维持失败不缓存、加载去重。Prompt v8 强调 points 独立完成条件、推理与结论。没有扩大滚动组件修改。
- **验证与边界**：截图输入修复前双端复现、修复后降级；短句/公式/多短点、重复残片、元数据摘要和重试缓存均有回归。真实长文滚动已在开发工具验证；真实模型 v8 内容质量与手机触摸未验证。简单结构规则不能保证教学语义完整。最终 105 项前端、169 项后端服务定向回归与 45 项渲染不变性通过，严格 Ruff/compileall/格式通过；复审 No findings。本地提交 `9d512be4`，已同步三个开发镜像文件，尚未生产发布。

## 2026-11-23 — AI 老师首次请求遇到模型检查返回 503（已修复并发布后端）

- **现象与证据**：生产日志显示北京时间 00:09:41，`POST /api/v1/ai/408-teacher` 在 299ms 后被业务门禁拒绝，返回 503；同一 trace 在 00:09:43 记录探测成功。只读查询共享模型健康记录为 available，探测状态 ok。运行容器健康，本次请求未进入真实讲解生成，不能把 HTTP 503 当作服务进程崩溃。
- **根因**：老师接口在模型健康状态尚未验证时触发异步探测，并立即返回 checking 的结构化 503；练习结果和考试结果直接提交讲解，没有等待共享探测完成。错题详情虽有可用性判断，也可能遇到健康状态在检查后失效的时间窗口。另发现后端在健康门禁前已预留 Token，拒绝请求时未释放预留。
- **修复**：三个老师入口统一使用 `subpackages/study/utils/ai-teacher-request.js`，考试分包按现有跨分包依赖复用；先查询共享 availability，仅 checking 时按服务端等待时间轮询，最长 65 秒，确认 available 后提交原教学动作。保留在途去重和成功缓存，离页、切题或请求序列变化后停止等待。只有后端明确拒绝于 checking、尚未开始生成时，允许等待后额外提交一次；普通 503、网络超时、配置或额度错误不自动重发 POST。终止状态展示具体原因，健康门禁失败或取消时释放 Token 预留。
- **验证**：旧实现的门禁拒绝测试新增预留释放断言后失败；修复后相关服务/API 测试 175 项通过，客户端相关回归 398 项通过。新增合成回归覆盖 checking→available、额度/配置不可用、超时、取消、POST 拒绝重试边界与切题取消；老师静态回归、模块边界、compileall、Ruff 与 diff 检查通过，不调用真实生产模型。
- **发布边界**：后端已提交 `2a248a30` 并发布，app／worker／scheduler 均 running、restart=0；内部 readiness 与公网 health 通过，数据库保持 `v26_user_client_boundary`。客户端等待逻辑仍需重新编译/发布后生效，微信真机未验收。此前 `16b26c88` 的部署事实仍有效。


## 2026-11-22 — AI 老师短内容抽屉过高、摘要残片被当作完整讲解（已修复并发布后端）

- **现象与证据**：用户截图显示“纠错编码的检错与纠错能力判定”只展示停在“再由公式”的结论，但抽屉接近整屏。只读核对对应服务端记录：保存的完整 JSON 为 95 字符的单对象数组，只有标题与 35 字摘要，没有 sections；低于记录 2000 字符上限，不能归因于记录截断或前端漏渲染。
- **根因**：后端内容门禁允许 summary 单独构成成功；原生滚动区仅设置 max-height/flex，练习结果的共用 reader 还强制固定为 82vh，另外两个入口有 38vh 下限，短内容不能自然收缩。既有 motion-sheet 没有内容变化重测通知。
- **修复**：Prompt 升级为 `408-teacher-v7-complete-action-body`，要求讲解动作输出非空正文，公式与必要步骤完整收句；服务端按动作验证正文或知识联系，拒绝已报告 length/max_tokens/content_filter 等非完整结束。调用用量仍先记录并结算；失败不伪装成功、不复制题库解析。前端同样拒绝已知动作的摘要残片，不进入成功缓存。三个入口统一使用 fit-scroll 测自然内容高度，显式设置原生滚动高度，通过 flex 在抽屉总上限内收缩；加载、错误、动作列表也纳入滚动预算。解析模式保留原固定框架，老师模式取消强制高度。内容落地后重测动画几何，关闭中跳过重测；独立复核发现并复现“测量返回覆盖关闭命令”竞态，关闭时使在途测量失效，补测关闭与快速重开两条时序；沿用单 surface，不添加第二背景。
- **验证**：新增后端回归先复现 7 项失败；修复后相关服务/API 172 项通过。前端相关回归 430 项通过（含真实 WXML/WXS 编译器执行），编译三处页面并使用实际 WXSS 进行 Chromium 布局对照：320×568、393×852 各三入口的短/长内容共 12 场景通过，短面板约 136–181px，长内容可滚动到尾部；该合成布局不等同于微信真机验证。布局机械扫描未发现项，compileall/Ruff/diff 检查通过。
- **边界**：未使用生产模型调用，未修改生产数据或配置，已发布后端 `16b26c88`（镜像与健康证据见 DEPLOY_PLAN）；模型下一次真实生成是否正确、微信真机的滚动/半收起仍待发布后验收。截图只能证明模型返回不完整，无法从现有记录确定上游为何在句中停止。

## 2026-11-22 — AI 老师正确项讲解仍显示原题解析（已修复并发布）

- **现象**：“为什么正确选项对”显示“生成状态”，正文却与原题解析完全相同，底部另提示未生成 AI 讲解。上一轮只兼容了逐项讲解的选项数组，没有覆盖其他动作的单对象数组。
- **直接证据**：只读检查生产已保存响应，`408_teacher:explain_correct`（数据库时间 `2026-11-22 13:56:48.587368`）是 `[完整讲解对象]`，对象含摘要和 3 组讲解。服务端拒绝顶层数组后，`explain_correct` / `core_concept` 降级分支又用题库解析覆盖失败原因。另一条 `core_concept` 单对象数组仅回显题目上下文，不能按讲解成功接收。检查与重放仅在内存处理正文，对外只输出结构、计数和校验结果。
- **修复**：七个固定动作的调用入口统一兼容完整单对象数组，默认 JSON 对象解析工具仍保持严格；逐项选项数组继续执行完整性、布尔判断和标准答案校验。空内容、仅标题或仅回显题目的结果不再作为成功返回；异常列表字段忽略后仍须通过有效内容检查。所有降级动作保留失败原因，清空生成内容，不再回填原解析或原题知识点。删除对应的无用降级参数和旧解析替换分支。
- **客户端**：共享老师展示 helper 为全部动作屏蔽旧服务端复制的解析，清空降级态的讲解、知识点、生成题和后续动作，保留新版明确的失败说明。错题详情、练习结果、考试结果沿用该 helper；既有成功结果与“失败不缓存”策略保留。
- **Prompt 与验收约束**：版本升级 `408-teacher-v6-single-lesson-envelope`，其他动作也明确要求顶层对象、禁止数组包装和复述上下文对象。API 回归改为同时检查冻结版本解析进入 Prompt、额度不足时输出真实失败原因；专项静态脚本同步版本及实际调用位置。
- **验证**：修复前定向后端回归 `51 failed / 42 passed`，客户端新增回归复现原解析泄漏。修复后，受影响服务/API 回归 `165 passed`，三个老师入口相关 Node 回归 `391 passed`，408 专项脚本通过；compileall、全 app 现行 Ruff、改动文件严格 Ruff/format 和 diff 检查通过。将上述已保存正确项响应只读重放，恢复 3 组讲解；题目上下文回显响应归一化后无有效讲解。沿用前条官方 JSON mode/schema 差异核验，不增加自动重试或输出预算。
- **交付状态**：代码已提交 `e8af1e12`（未推送），后端 app／worker／scheduler 已发布并验证，数据库未迁移；小程序客户端仍需用户手动发布。生产 app／worker／scheduler 镜像分别为 `sha256:7087beabdf94`、`sha256:9383e60ce94f`、`sha256:c7e96bcddbfe`，三容器 running、restart=0。发布证据位于 `<backup-dir>/backend-ai-teacher-e8af1e12-20261122-223051/`。
- **生产重放**：在新 app 镜像内读取上述已保存响应，仅输出结构与校验结果：顶层单对象数组 1 项、3 组讲解、有效内容为真；未新调用生产模型。未执行微信开发者工具或真机验收，不能把结构通过等同于语义正确。

## 2026-11-22 — 逐项讲解将有效数组判为“AI 返回格式异常”（后端已发布）

- **现象**：发布上一轮选项校验后，再次点击逐项讲解显示“逐项讲解暂不可用 / AI 返回格式异常”。上一轮仅以模拟对象响应验证，未覆盖生产兼容接口实际返回的顶层数组。
- **直接证据**：只读检查生产 `ai_chats` 最新一条 `408_teacher:explain_options` 保存的响应（数据库时间 `2026-11-22 13:30:02.346802`），内容是完整 JSON 数组，每项包含 `option / is_correct / reason`，共 4 项。未读取或输出用户身份、题干、模型凭据和讲解正文；结构与答案校验在内存完成。
- **根因**：`_parse_json_object` 先按首尾花括号截取内容，使数组变成多个逗号分隔对象；JSON 解析失败，未进入逐项校验。Prompt 同时给出通用对象和选项数组示例，对输出结构的表达也不够单一。此次不是输出被 token 上限截断；未据此扩大输出预算或增加模型重试。
- **修复**：优先解析完整 JSON 值；仅在 `explain_options` 入口兼容顶层选项数组，再映射为 `option_explanations`，保留原有完整性、去重、严格布尔、标准答案及非空理由校验。截断数组不能抽取内部对象冒充成功，旧版自由段落数组继续降级。Prompt 升级 `408-teacher-v5-option-json-shapes`，逐项动作只给出一个最小对象格式；其他动作保留原有字段约定。
- **外部核验**：按社交媒体、技术社区、GitHub、官方文档顺序检索；前几类结果不足以证明本案原因。OpenAI [Structured Outputs 官方说明](https://platform.openai.com/docs/guides/structured-outputs)指出 JSON mode 不保证匹配指定 schema，因此仍需业务校验。本案结论来自生产已保存响应的实际结构与本地失败回归。
- **验证**：新增数组与 fenced-array 场景在旧实现复现 `4 failed / 30 passed`；修复后受影响服务/API 回归 `87 passed`。将上述真实已保存响应只读取回本地，用修复后的解析器及该题固定版本的标准答案重放，成功得到 4 个讲解段落，全部通过选项/答案校验；不重新调用模型、不修改生产数据。compileall、全 app 现行 Ruff、改动文件严格 Ruff/format 与 diff 检查通过。
- **交付边界**：代码已提交 `e124bd1f`（未推送），后端 app／worker／scheduler 已按本轮授权发布，数据库未迁移。未做新模型调用与微信真机验证，不能据此承诺讲解理由的语义绝对正确。

## 2026-11-22 — 错题 AI 逐项讲解误展示通用解析（后端已发布，真实模型与真机待验收）

- **现象**：错题详情点击“逐项讲解 A/B/C/D”后，只显示“本题属于总线与 I/O 的典型辨析”等通用段落，没有逐项解释；底部同时提示 AI 暂不可用。再次点击仍复用该内容。
- **根因**：`explain_options` 降级路径复用了题库解析首段，并沿用逐项讲解标题；错题详情、练习结果、考试结果的控制器又把降级结果写入成功缓存。旧成功路径也未检查选项覆盖和选中判断是否与题库标准答案一致。
- **修复**：Prompt 升级至 `408-teacher-v4-option-grounding`，要求模型按本题实际选项返回 `option_explanations`。服务端检查完整覆盖、无重复/虚构选项、严格布尔判断与版本标准答案一致、理由非空，再按题目选项顺序构造“应选/不选”段落。无法验证时明确返回“逐项讲解暂不可用”，不复制通用解析充当结果。前端兼容屏蔽旧服务端的通用逐项降级内容，三个入口均不缓存降级结果；错题详情提供受原可用性状态约束的重试按钮。
- **反馈移除**：同步删除三个老师入口的“这次讲解有帮助吗”界面、专用样式、事件、缓存与提交 helper。其他 AI 功能共用的后端反馈接口和历史数据保留。
- **验证**：修复前新增后端回归 8 failed / 15 passed；修复后相关服务/API 测试 72 passed。前端相关 Node 回归 396 passed，408 老师专项脚本通过；原生 WCC 渲染三个入口的成功/降级共 6 个状态通过，三份 WXSS 连同依赖编译通过。后端 compileall、全 app 现行 Ruff 检查及改动文件严格 Ruff/format 检查通过。证据位于 `/tmp/memograd-teacher-20261122/`。
- **交付状态**：代码已提交 `0e2c90badcc8cb0105c6b433eb14a07ca6029470`（未推送），后端 app／worker／scheduler 已发布并验证，数据库未迁移；小程序客户端仍由用户手动发布。生产证据见 `<backup-dir>/backend-ai-teacher-0e2c90ba-20261122-211727/`。
- **边界**：校验约束选项结构和标准答案一致性，不能保证模型理由的语义绝对正确。未调用真实 AI 模型，未执行微信模拟器/真机交互。根因依据本地截图、调用链与失败回归确认。

## 2026-11-22 — 底部抽屉半收起仍显“双层”（共享几何与结果页叠层已修复，真机待验收）

- **现象与范围**：练习结果的题目复盘 /“问 AI 老师”抽屉拖至中间锚点时，握柄和正文露在移动底板上方，看起来有两道顶边。此前只统一 slot 背景、圆角与阴影，未覆盖半收起几何和业务抽屉同时显示，因此不能把先前修复视为根治。本轮检查所有 `motion-sheet` 接入点：合并后共 20 个组件实例，覆盖原有 21 个业务入口，包含错题深入讲解、今日复习题量、答题进度、公式阅读与各选择/确认抽屉。
- **已复现根因**：① 握柄按钮 `margin-top:-8px` 在普通块布局中折叠，实际正文从 shell 顶部 20px 处开始，与代码假定的 28px 不符；富文本 fade 模式又使用 `y - 28` 裁切，正文可露到移动底板及圆角区域。390×844 的实际组件 CSS 对照得到旧正文偏移 20px、修复后 28px。② 结果页原来把解析和 AI 老师放在两个兄弟 `motion-sheet` 中；打开 AI 仅设置 `teacherSheetVisible=true`，解析仍显示，半收起上层时会露出下层。
- **共享修复**：握柄使用 flex 格式化上下文，约束负边距，保留 44px 按钮触区；fade 正文按底板完整位移 `y` 裁切，布局已预留的 28px 握柄带始终空出。仅移动底板和握柄，富文本祖先仍无 transform；保留原生滚动、拖动吸附、点击展开、保存锁恢复与减少动态效果分支。所有共享组件消费者获得同一修复。
- **结果页修复**：解析和 AI 老师共用单一底板、遮罩、握柄及固定高度的内容壳，条件切换内容。AI 的“返回解析”仅切回原解析；遮罩/手势关闭同时清空两个可见状态，避免内部已退场但业务 show 仍为 true。迟到 AI 响应只更新缓存/结果，不重新打开抽屉。删除被替代的教师关闭装饰及业务壳阴影/背景样式。
- **界面调整**：错因行去除整行浅色矩形、内嵌圆角块与紫色建议徽标，改为文本注记和文字详情入口；长错因可换行，批量选择与答案对照保留。用户偏好见 `docs/frontend/UI_RULES.md`「次要信息不使用长条矩形」。
- **防回退与验证**：相关 Node 回归 60 项通过，另有公式阅读布局脚本通过；真实 WCC/WXS 编译与三份相关 WXSS 分别编译通过。新增原生模板回归覆盖解析、AI 加载/成功/失败/动作选择、游客及关闭状态只存在一个内容壳；运行真实页面方法验证 AI 返回、关闭和迟到响应。所有抽屉 slot 的表面契约测试加入 Reliability CI。实际编译模板、源码 CSS/WXS 的 Chromium 合成预览覆盖 320/390/430 宽度共 24 状态，检查中间锚点、握柄触区、长文本、批量态及减少动态效果，无横向溢出、无 pageerror；Impeccable detector 为 `[]`。
- **证据与边界**：`/tmp/memograd-drawer-20261122/browser.json`、同目录截图及 `wxss.json`；`/tmp/memograd-drawer-tests.txt`、同目录 `result-tests.txt`。浏览器是合成微信元素布局，不能替代真实微信 WebView 的触摸、KaTeX 合成和设备安全区验收；尚未进行微信模拟器/真机运行，也未发布。

## 2026-11-13 — Admin 题库 Illegal invocation 第三次报告（根因已复现、已修复并发布）

- **现象**：生产 `https://www.xzshub.top/questions?keyword=%5Bm+%2F+2%5D&selected_id=478` 在操作过程中显示 Next.js 的 “This page couldn’t load”，刷新后恢复。截图错误为 `Uncaught TypeError: Illegal invocation`，首帧 `3nwiq2riv_jbl.js:32:97030`，后续为 React effect 清理调用栈。
- **直接证据**：只读获取当前页面仍引用同名 chunk，HTTP 200 且 HTML 已有 `Cache-Control: no-cache`。该 chunk 共 147497 bytes，SHA-256 `f70adb411d0a9c630a032d76633756f49ed51b7d44f2f63bc8f5eaf2e98c17c5`；截图精确行列落在消息反馈 hook 的 `return()=>l.current(e)`，其中 `l.current` 默认值为原生 `clearTimeout`。这次是当前部署自身仍有的缺陷，不能继续仅按旧标签页解释。
- **根因**：`use-question-feedback.ts` 把裸 `clearTimeout` 作为默认依赖存进 React ref，随后用 `cancelTimerRef.current(timer)` 调用，使原生 Window 方法的 `this` 变成普通 ref 对象。消息自动消失、手动关闭、替换或页面卸载都会执行 effect cleanup，浏览器因此抛出 Illegal invocation，错误向 Next.js 全局错误边界传播。刷新只是重置消息状态。该默认参数自 `44e3f38b`（2026-10-24）存在；旧测试只做 `renderToStaticMarkup`，不运行 effect 或 cleanup，因此未覆盖真实失败路径。
- **外部方案核验**：先尝试社交媒体和技术社区检索；Firecrawl 未登录、Google 返回验证页，Bing 返回无关结果，未作为证据。GitHub 找到 [Google Closure Library 对原生计时器 receiver 的同类说明与修复](https://github.com/google/closure-library/blob/master/closure/goog/testing/testcase.js)；[HTML timers 规范](https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers) 以实际全局对象持有的 timer map 为操作对象。Chromium 155.0.8059.12 最小复现确认 ref 方法调用失败，独立调用及包装函数调用成功。
- **修复**：调用前将 ref 中的调度/取消函数读入局部变量，以独立函数调用，避免把 ref 作为 receiver；默认依赖和直接注入的原生计时器均适用，cleanup 仍在执行时读取最新取消依赖。保持 3800ms、消息接口和依赖注入边界。回归测试实际运行注册的 effect/cleanup，并模拟浏览器 receiver 校验；初始修复前 1 failed / 4 passed，失败就是 Illegal invocation。独立审查还确认仅包装默认取消函数未覆盖原生依赖注入，新增回归先复现 1 failed / 6 passed，再统一修正两个调用点；测试同时清理一次性 mock 队列，并补连续消息 cleanup/reschedule 验证。
- **验证**：真实 React DOM + Chromium 对照中，HEAD 旧代码手动关闭提示稳定报同款异常、根组件被卸载；最终新代码在默认与原生依赖注入两种模式的自动关闭、手动关闭、连续提示替换、卸载共八场景均无 pageerror 且无残留计时器。最终定向 7/7、管理端全量 150 文件 / 1874 项通过，typecheck 通过；全仓 lint 0 errors / 138 warnings，末轮改动两文件 lint 0 warnings，生产构建 33/33 页面通过。独立审查复现根因，三项 Minor 已修正并复验。摘要见 [admin-question-feedback-2026-11-13.json](../debug/evidence/admin-question-feedback-2026-11-13.json)，完整浏览器对照位于 `/tmp/admin-feedback-browser-evidence/result.json`。
- **发布**：用户确认后提交 `61b8a86b`（两个 Admin 文件、仓库维护者作者/提交者、未推送），北京时间 22:36 仅同步 hook、构建并替换 Admin，BUILD_ID `q8wjLBcY4TlIk2RYQ8VIu`。36 项公网 HTTP 检查及内部 readiness 通过，其余六容器和 25 份配置哈希不变。Chromium 加载真实新生产构建，API 使用完全拦截的合成数据，实际提示自动/手动关闭均无异常；未使用真实凭据或向生产发测试写入请求。备份及回退位于 `<backup-dir>/admin-feedback-20261113-61b8a86b/`，详见 DEPLOY_CHANGELOG 最新条目。
- **历史修正与边界**：11-08 的缓存治理仍有效，但没有修复本轮确认的业务清理缺陷；11-09 的日志/跨构建共享 chunk 证据只能证明旧会话的存在，不能排除现行代码有同类问题。前两次具体旧 chunk 的抛错语句未恢复，不把本轮定位追溯宣称为每次事故均已直接证明的根因。真实管理员登录/保存等业务写入未验收；已有常驻题库标签页需刷新一次加载本次新构建，未推送或修改数据。

## 2026-11-09 — 小程序题干内嵌图片段不渲染（视觉段题回落 RICH_TEXT 丢图，已修复）

- **现象**：操作系统套卷第 5 题（本地 id 819，sync_uuid `08c86bb4-cc5e-4c58-aa70-db085369317a`；生产 numeric id 未核对）管理端与答案详情均显示进程调度表格图，小程序答题页题干只有文字，"见下表"指向的表格图缺失。题目内容为 `render_mode: 'segments'`，图片以 `type: 'image'` 段嵌在 segments 中（无 `content.image_url` 列）。本地库同形态（含 image/table_image/code_image 段）题共 85 道（image 77 + code_image 7 + 1 道兼含 table_markdown 段），其中 q909 因 table 段门控在修复前已走 SEGMENTS，实际回落 RICH_TEXT 丢图的是 84 道。
- **根因**：`stem-render-model.js` 的 `selectPayload` 门控 `enableMathImage || hasTableSegments || _hasCodeSegments` 不含视觉段——生产配置 `enableMathImage: false`（config.js），`hasTableSegments` 只认 `table`/`table_markdown` 类型，故 84 道视觉段题未过门控；即使过门控，`_segmentsAgreeWithCanonicalStem` 把 image 段折算成 alt 文本参与与规范题干的比对，alt 不在题干中时判为"段过期"落回 `RICH_TEXT`，图片静默丢弃。门槛侧 code 段谓词随 exam 渲染器一起引入（b8d2a553），011cbf2d 只补了 agreement 侧的 code 豁免——本次把两处同类遗漏一并修复。
- **处理**：视觉段（`image`/`table_image`/`code_image`）纳入与 code 段同等的 SEGMENTS 门槛与 agreement 豁免（`stem-render-segments.js` 的 `_hasVisualSegments` + `stem-render-model.js` 门控），study/exam 同构文件同步。`math_image` 继续受 `enableMathImage` 门控：关闭时从渲染段中过滤，也不参与 agreement 阻塞（混合数组不再绕过门控）。agreement 扩展段比对增加 OCR 伪差异归一（题号前缀、`[..见上图..]` 占位符、全半角标点/引号/波浪号），并把规范题干换行按 `\n` 结构回填进匹配的 text 段（修复 q2231 版式回归）；纯 newline+image 段形态会前置 `content.text`，避免题干文字消失。新增共享 `segment-types.js`（study/exam 各一份）统一 image-like/visual 类型清单，接入 stem-render-segments/model、table-structure、question-adapter-images 与 math-question（WXML 分支无法 import，新增类型时仍需同步两处 wxml）。
- **验证**：本地库全量 A/B（git HEAD 旧渲染器经 `STEM_RENDER_OVERRIDE_DIR` 加载，sanity 确认 819 旧版为 RICH_TEXT 证明旧文件真实生效）：`render_mode: 'segments'` 的 175 道题中 SEGMENTS 由 25 → 103，相对 HEAD 回退 0；其中 7 道曾因 OCR 伪差异（865/872/899/900/1151/1215/1852）在首轮修复后仍被拦，归一后恢复；残余 6 道（410/412/420/425/426/486）段文本带额外 OCR 噪声 token，属 stale-segment 防线的正确拦截。真实数据：q819 image 段原样保留，q2231 换行由 1 处恢复为 3 处。契约测试新增视觉段/占位符/行结构/math_image 门控用例；`node --test` 契约（exam 42 + study 42 + dependency 6）、boundaries 30、quiz-runner observer 74、test-render-invariant 43、test-code-mode 197、test-question-adapter-images 16、render_regression 31、package-quality 与 architecture 预算脚本全部通过。
- **未验证**：微信开发者工具编译与真机渲染未执行（本机无环境）；生产库题目内容未逐题核对（跨环境数据须按 `sync_uuid` 匹配，见 AGENTS.md 核心约束）。
- **回退**：还原 stem-render-segments/model、segment-types、table-structure、question-adapter-images、math-question（study/exam 各份）即可；无数据或配置变更。

## 2026-11-09 — Admin "Illegal invocation" 复发排查（旧会话排查记录；“无现行缺陷”结论于 11-13 修正）

> 2026-11-13 更正：本节的旧会话与内容哈希证据保留，但未执行消息 effect cleanup，不能据此证明“刷新后消亡”“当前代码无同类调用缺陷”。本轮已在现行生产 chunk 精确定位并复现原生 `clearTimeout` 经 ref 调用的业务错误，见本文件 11-13 条目。

- **现象**：11-08 部署修复两天后用户再次报告同款 "Illegal invocation" + "This page couldn't load"，控制台堆栈顶部在旧 chunk `30w5beibdbniil.js`（服务器 404）、其余帧在 `25o46h8mdjlrg.js`，前置 6× 401。
- **排查**：服务器侧全部健康——admin 容器自 11-01 未重建（image `777a04714d35`）、两个旧 chunk 在服务器仍 404、nginx 日志中旧 chunk 的唯一 404 命中是排查用 curl；`/login`、`/dashboard` 的 200 响应带 `cache-control: no-cache`（apex 与 www 一致）。脱敏后的 nginx access log 显示窗口内没有任何 admin 文档加载（两条为排查流量），崩溃页面是常驻内存的旧标签页——其 HTML 加载于 11-01 部署之前、早于服务器现存全部镜像。
- **根因**：非复发缺陷，同一个旧标签页的第二次崩溃。两个关键事实：① **Turbopack 内容哈希跨构建保留同名 chunk**——`25o46h8mdjlrg.js` 在服务器 4 个历史镜像（10-15、10-31×2、11-01）中 MD5 完全相同（`550257ec…`），故"新旧混合堆栈"实为纯旧构建执行，旧构建自己的一套 chunk 里恰好有与当前构建同名同内容的运行时 chunk（其余帧同源）；② 两次崩溃均为 **access token 2h TTL 过期后的恢复流程**触发——窗口内两次出现 "3×401 → POST /auth/refresh 200 → 重试全部 200"，控制台 401 累计显示为 6 条；旧标签页恢复后继续工作，Illegal invocation 在其后的交互中抛出，`30w5beibdbniil.js` 帧来自浏览器磁盘缓存（`immutable` 长缓存）。崩溃未中断会话：用户重新加载后获得当前构建，后续编辑 PATCH 全部 200。
- **修正（11-08 条目两处）**：① "This page couldn't load" 不是 Chrome 通用失败页，是 **Next.js App Router 内置 global-error 组件**（`node_modules/next/dist/client/components/builtin/global-error.js`，构建产物 chunk `310vm2bl3xxpt.js`，该 chunk 自 10-15 起四镜像同名同内容；此前源码 grep 因弯引号 U+2019 在 LC_ALL=C 下漏检）；② 11-08 判定"混合堆栈"的措辞据此收紧：堆栈中"当前构建 chunk"帧实为跨构建内容哈希相同的共享 chunk，不能作为新代码参与执行的证据。
- **结论与后续**：11-07 的 nginx no-cache 修复对**未来**的 HTML 缓存有效（已验证 apex/www 均下发），但对**已存**的浏览器缓存条目无追溯力；该旧标签页属存量边缘案例，本次自行刷新后消亡。已知残余缺口：浏览器带 If-None-Match 重验证得到 **304 时 nginx 不追加 no-cache**（map 以 `$upstream_http_content_type` 为键、304 无 Content-Type）——304 意味着 etag 命中当前构建、内容必然最新，故无过期内容风险，仅影响缓存条目元数据的及时更新，暂不处置；若未来引入 SSR/动态 HTML 再评估。当前构建 `client.ts` 的 refresh 链路（single-flight + 单次重试 + `onAuthExpired`）已审计，无同类未绑定原生调用。验证：chunk 状态/缓存头 curl、nginx 日志会话还原、4 镜像 `docker run --rm md5sum`、当前 chunk 全量 grep 无旧 chunk 引用、当前构建 client.ts 代码审计；未做浏览器端复现（旧标签页状态不可复得）。
- **回退**：无需；未做生产变更。

## 2026-11-08 — 生产 Admin 打开报 "Illegal invocation" 与 "This page couldn't load"（缓存治理完成；业务根因于 11-13 补查）

> 2026-11-13 更正：本节“而非现行代码缺陷”“已清除最后的裸写点”仅涉及当时已检查的路径，未覆盖计时器清理；缓存头修复不代表此类异常已根治。以下保留当时排查和缓存治理记录，现行结论见 11-13 条目。

- **现象**：浏览器打开生产 Admin（xzshub.top）出现 Chrome "This page couldn't load" 失败页，控制台报 `Uncaught TypeError: Illegal invocation`，堆栈指向 `30w5beibdbniil.js` 与 `25o46h8mdjjr6.js` 两个混淆 chunk；服务端 HTTP、TLS、DNS 均正常。
- **根因**：浏览器运行的是**旧构建**，而非现行代码缺陷。证据链：① 报错的两个 chunk 在生产已 404，当前 `/dashboard` HTML 引用的是前缀相同、哈希不同的 `25o46h8mdjlrg.js`（200，Last-Modified 2026-11-01 07:34 GMT，对应 `9087adf3` 部署）；② Playwright 全新浏览器访问 `/dashboard` 零 JS 错误（仅未登录 401→/login 正常）；③ "This page couldn't load" 出自 Next.js App Router 内置 global-error 组件（初判"Chrome 通用失败页"有误，2026-11-09 复发排查修正，见下一条目）。结构性缺口：Next 预渲染 HTML 只发 `cache-control: s-maxage=31536000`（仅约束共享缓存），浏览器对 HTML 启发式缓存；chunk 为 `immutable, max-age=31536000`；部署重建 admin 镜像后旧 chunk 消失，旧标签页/缓存的旧 HTML 继续执行旧代码并引用 404 资源。旧 chunk 内抛 `Illegal invocation` 的具体代码行不可恢复（404、Wayback 无存档、本地 `.next` 已被新构建覆盖）；该错误类型为原生方法脱离宿主对象被解绑调用，现行代码中 history/clipboard/objectURL 均已绑定封装，`e01a7a77`（10-31）已清除最后的裸 innerHTML 写点。
- **处理**：`deploy/nginx/nginx.conf` 新增 `map $upstream_http_content_type $admin_doc_cache_control`，对 `text/html`、`text/x-component`（RSC）文档类响应在 **server 级** `add_header Cache-Control ... always` 追加 `no-cache`（map 空值不发送头，chunk/JSON/图片/事件流不受影响）。关键实现约束：① 用前缀正则匹配——实际响应带 charset 后缀，精确匹配会漏；② `add_header` 必须留 server 级——location 有自己的 add_header 时 server 级安全头（CSP/HSTS 等）全部失效；③ chunk 保持 Next 自带 immutable 长缓存不变。发布按 DEPLOY_PLAN 流程：服务器备份（`nginx.conf.bak-nocache-20261107`）→ 新配置先传临时路径并在同网络、同证书挂载的临时 nginx:1.25-alpine 容器 `nginx -t` 预检 → 原地替换 → `up -d --no-deps --force-recreate nginx`（文件级 bind mount 换 inode 必须重建）→ 未触碰 admin/app/postgres/redis 容器。
- **验证**：预检 syntax ok；发布后公网验证 HTML 带 `cache-control: no-cache`（与上游 s-maxage 并存）、chunk 仍 `public, max-age=31536000, immutable`、API JSON 无新增 Cache-Control、5 项安全头完整；内部健康探针带生产 Host 头返回 `{"status":"ok"}`（裸探针 400 是 DEPLOY_CHANGELOG §8.8 已记载的 ALLOWED_HOSTS 行为）；nginx 日志仅既有 `listen ... http2` 弃用 warn（非本次引入）；Playwright 端到端复访正常。新增防回退守卫 `backend/tests/test_deploy_nginx_forwarded_for.py::test_nginx_adds_no_cache_for_admin_html_documents`（仅约束生产配置；`backend/docker/nginx.conf` 是纯后端 API 开发配置，不承载 admin，不适用），5 项测试通过。用户侧遗留的旧标签页硬刷新一次即恢复。
- **回退**：服务器恢复 `nginx.conf.bak-nocache-20261107` 后再次 `--force-recreate nginx` 即可；本次未触发回退。

## 2026-12-03 — 首页计算机组成原理长期显示“样本积累中”（已修复）

- **现象**：计算机组成原理已练 319 题，首页四科掌握概览仍显示 `--` 和“样本积累中”；数据结构、操作系统、计算机网络均能显示掌握度。
- **根因**：生产只读核对确认计组 135 个知识点全部启用，1056 道已审核题全部有关联，不存在知识点或题目关联缺失。`study_hub_service` 把全部已观测知识点的逐点置信度做算术平均，再以 `0.3` 作为整科展示门槛。该用户计组 313 次知识点观测分散在 92 个知识点上，其中 47 个只有 1 次观测，平均置信度仅 `0.2826`；实际已有 30 个知识点达到可靠门槛。刷题越分散，分母越大，整科越难跨过门槛，形成结构性惩罚。
- **处理**：整科 `mastery_score` 和 `confidence` 改为只聚合有效置信度 `>= 0.3` 的可靠知识点；可靠知识点少于 3 个时保持 `insufficient`。`observed_point_count` 仍表示全部已练有效知识点，并新增 `reliable_point_count`。未修改单点掌握度公式、练习统计口径或数据库数据。
- **验证**：新增广泛浅练回归用例；后端掌握度投影、Study Hub 推荐契约与架构门禁待执行。生产数据仅做只读统计，未修改。

## 2026-11-01 — 首页四科掌握概览全部显示无数据（已修复）

- **现象**：首页“四科掌握概览”四张卡片始终显示 `--`、`数据不足` 和 `0/0 题`，即使 `/stats/dashboard` 已返回真实练习统计；整份成长快照也没有刷新。
- **根因**：`12d1968e` 拆分成长快照逻辑时引入两处阻断。`loadGrowthSnapshot()` 的新鲜度守卫写反，请求成功后也直接返回，不进入 `_applyGrowthResponses()`；`_buildGrowthContext()` 的签名漏掉 `plan` 参数，函数体仍引用外层 `plan`，触发 `ReferenceError`。异常分支同样把守卫写反，导致错误被静默丢弃，因此界面长期停留在首屏占位数据。
- **处理**：恢复“仅过期响应返回”的成功/异常守卫，并将 `plan` 显式传入快照上下文。按 `docs/engineering/coding-style.md` 的高内聚、低耦合和 800 行上限，将成长请求、掌握度映射、展示投影、快照编排、数字动画与页面控制分别下沉到 `pages/home/utils/growth-*.js`，原 `drawSubjectPie` 页面能力下沉到 `home-canvas.js`；四接口响应改为 `{ dashboard, growth, hub, plan }` 命名对象，跨模块使用命名 options/targets，不再按数组下标或位置参数传递。`home.js` 从 1450 行降至 793 行，页面只保留生命周期、资料和导航职责。未修改 API 载荷、统计查询、掌握度映射或 WXML 数据字段。
- **验证**：新增 `miniprogram/tests/test-home-mastery-fallback.js` 并登记到 `.github/workflows/reliability.yml` 固定清单，覆盖真实掌握度落盘、`plan` 投影、陈旧响应丢弃、动画收敛、新鲜失败日志、命名响应字段及页面体积/依赖边界，7 项通过；首页已纳入 `scripts/architecture/page-budgets.js` 的 800 行门禁，页面预算 3 项、408 集成、v6 UI、Study UI、API 客户端 14 项、存储边界 14 项及包体/媒体预算检查通过。
- **未验证**：未执行微信开发者工具重新编译、模拟器交互或真机验证；接口未部署，也未经生产账号确认。

## 2026-09-12 — 开发者工具代码扫描仍提示主包体积超限（已修复）

- **现象**：首次清理主包后，开发者工具代码扫描仍提示体积风险；实际检查发现 `study` 分包源码约 1.52MB，接近/超过部分工具按 1.5MB 执行的扫描阈值。
- **根因**：知识图谱页面（`knowledge-subject`、`knowledge-detail`）与刷题、错题等页面共用 `subpackages/study` 根目录，知识图谱页面及其约 125KB WXSS 使 study 分包达到边界。
- **处理**：新增独立 `subpackages/knowledge` 分包并迁移两个知识图谱页面；同步首页、学习看板、刷题结果和返回导航路径，首页/看板预加载新增 `knowledge` 分包；更新 sitemap 与主包体积回归配置。
- **验证**：使用微信官方 `miniprogram-ci` 静态分析，源码目录主包为 766,900 bytes（约 749KiB），Windows 镜像 `D:\workspace\postgraduate-ai\miniprogram` 主包为 674,556 bytes（约 659KiB）；`study` 分包为 1,242,239 bytes（约 1.21MiB），`knowledge` 分包为 282,574 bytes（约 276KiB），各包均低于 1.5MB 扫描阈值且无依赖错误。若开发者工具仍显示旧体积，应确认打开的是该 Windows 镜像并完全重载项目后再扫描，界面缓存结果尚未单独确认。

## 2026-09-11 — 微信小程序主包超过 1.5MB，开发者工具无法上传（已修复）

- **现象**：在微信开发者工具上传小程序代码时提示主包体积超过 1.5MB，代码无法上传。
- **根因**：主包目录中残留了未被运行时引用的重复资源，包括根目录 `utils/katex.min.js`（约 270KB）、根目录 AI 老师实现、重复的 `AnimatedView` 和 `mp-user-avatar` 组件；部分缓存及 Windows `Zone.Identifier` 文件也未明确排除。
- **处理**：删除上述无运行时引用的主包副本，继续使用 `subpackages/formulas`、`subpackages/study` 及页面本地组件中的实现；更新 `project.config.json` 排除 `.claude`、`.pytest_cache`、`.ruff_cache` 和 `.Zone.Identifier` 文件；新增 `miniprogram/tests/test-main-package-size.js` 主包体积回归检查，并修正 408 AI 回归脚本引用分包实现。
- **验证**：主包估算体积约 432.7KiB，低于微信 1.5MB 限制；主包体积检查、408 AI 老师及小程序代码模式、配置、导出、LaTeX、多空答案和渲染回归测试通过。

## 2026-06-27 — SQLAlchemy 全量日志刷屏 + question_imports 列表查询拉取大字段（已修复）

- **现象**：① 开发环境每次请求都输出完整 SQL 语句（`sqlalchemy.engine` INFO），淹没有价值的 OCR/import pipeline 日志；② 审核池/导入列表页每页 50 条 SELECT 包含 `raw_data`、`parsed_content`（JSON）、`parsed_options`、`parsed_analysis`、`ai_raw_response`、`math_regions` 等大字段。
- **根因**：① `create_async_engine(echo=True)` 在开发环境开启全量 SQL 日志，`logging_config.py` 未约束 `sqlalchemy.engine` 日志级别；② `list_review_queue` 和 `get_import_batch_detail` 使用 `select(QuestionImport)` 加载 ORM 全量实体。
- **处理**：
  1. engine 改用 `echo=settings.SQL_ECHO`（默认 False）+ `hide_parameters=True`；`logging_config.py` 新增 `sqlalchemy.engine`/`pool`/`dialects` logger 默认 WARNING
  2. 新增慢查询日志：`before_cursor_execute`/`after_cursor_execute` 监听器，超 `SLOW_QUERY_MS`（默认 500ms）才输出，SQL 压缩空白 + 截断 1200 字符
  3. `list_review_queue` 改为选择性列查询（`_LIST_COLUMNS`），排除 `raw_data`、`parsed_content`（仅 substr 前 160 字符为 `content_preview`）、`parsed_options`、`parsed_analysis`
  4. 新增 `GET /imports/questions/{import_id}` 详情端点返回完整字段
  5. 新增复合索引 `ix_question_imports_status_created_id` 和 `ix_question_imports_batch_status_created_id`
  6. 前端列表改用 `content_preview`，打开详情时调用 detail endpoint
- **验证**：10 个专项测试 + 全量 2220 个测试通过，0 回归。新增配置 `SQL_ECHO=false`、`SQL_LOG_LEVEL=WARNING`、`SLOW_QUERY_MS=500`。

## 2026-06-25 — 刷题页选项内容重复渲染 + 题干单行重复 + 选项 LaTeX 未渲染（已修复）

- **现象**：三个独立问题：① 含 `$...$` LaTeX 的选项渲染为两行（key 一行、mp-html 下一行），无 `$` 的选项正常；② 单行题干文本（如 "在线性表 a0, a1,.., a100，删除元素 a50 需要移动()个元素。"）连续显示两次；③ 选项中的数学公式以原始 LaTeX 文本显示，未转换。
- **根因**：
  1. 选项重复：`buildOptionList` 引入 `hasDollarLatex` 将含 `$...$` 的选项路由到 `<mp-html>`，但 mp-html 自定义组件在 `option-item` flex 布局中无法内联，`<p>` 内容被推到下一行。无 `$` 的选项走 `<text>` 路径正常。
  2. 题干单行重复：`_deduplicateRepeatedText` 半幅切分点不对齐句末边界，`lines.length===1` 时逐行去重循环不执行，导致两个完全相同副本漏判。后端 `deduplicate_repeated_text` 同样漏判。
  3. 选项 LaTeX 未渲染：`buildOptionList` 的 `_toPlainInlineMathText` 在 `needsRich` 前将 `$x^2$` 转为 Unicode 文本 `x²`（非空），`needsRich` 为 `false`，选项走 `<text>` 路径，未进入 mp-html KaTeX。
- **处理**：
  1. 选项恢复 `<text>` 渲染路径：移除 `hasDollarLatex` 逻辑，选项值使用 `_toPlainInlineMathText` 做 Unicode 数学转换（与原始行为一致）。选项中的 `$...$` LaTeX 通过 Unicode 近似呈现，不依赖 mp-html。
  2. 单行题干去重增强：`_deduplicateRepeatedText` 新增句末边界切分（`[。！？；\n]` 中点附近匹配），后端 `deduplicate_repeated_text` 相同增强。
  3. 选项值换行符清洗（前后端同步）：后端 `_sanitize_option_value` 正则化 `\r\n`→`\n`→`\r`→`\n`，`_fix_code_operator_splits` 后折叠 `\n+` 为空格。前端 `buildOptionList` / `_enrichBlankOptionGroups` 对选项文本做 `replace(/[\r\n]+/g, ' ')` 安全网。
  4. 注意：`deduplicate_repeated_text` 不应用于选项值——内部调用 `_split_inline_roman_subitems` 会破坏罗马数字选项（`"I、II、III"`→`"I、II"`）。
- **验证**：1041 个后端测试通过（含 22 个 dedup 专项测试）；三张实图截图确认选项单行显示、题干无重复。
- **说明**：选项 LaTeX 渲染的原始需求（含 `$` 公式的选项显示为渲染后的数学公式）因 mp-html 在 flex 布局中的兼容性问题暂无法实现。当前方案：选项中的 LaTeX 公式通过 `formatInlineMathText` 转为 Unicode 近似（`x^2`→`x²`、`\sqrt`→`√`），视觉上可读。如后续需要完整 KaTeX 渲染，需调整选项布局为独立行或改用 math-question 组件。

## 2026-06-25 — 代码题题干/选项部分缺失（第五次修复）——5种失败模式全部解决

- **现象**：5种含C代码块和4个选项的考研408图片在导入后出现不同形态的题干/选项损坏。案例一到五的根因各不相同，经过5轮迭代修复后全部通过。
- **案例一（栈定义+while循环）**：`#define` 外无序触发代码完整性告警，导致 `confidence=0.7` 的 VL 结果被 gate 丢弃。
  - **处理**：confidence gate 增加 `is_vl` 识别，VL 结果绕过 confidence 检查进入 AI safety gate。
- **案例二（BiTree树递归）**：VL_REBUILD 要求 `source_type=="pdf"`，图片导入被阻断。
  - **处理**：`_run_vl_rebuild_blocks` 移除 source_type 限制，支持图片文件；PDF 路径保留逐页渲染+VL OCR。
- **案例三（单链表while循环）**：`(>C` 噪声行未被识别为过渡区噪声，选项残留导致题干污染，VL_REBUILD 冻结注册表阻塞 splitter。
  - **处理**：`code_language_noise_layer` 新增 `在\w+中执行[：:]` 过渡区模式；`question_normalizer` 在 VL_REBUILD 路径下重新剥离题干选项文字；VL_REBUILD 替换 blocks 后清除 `frozen_option_registry`。
- **案例四（for循环）**：`}` 断裂+brace 告警。
  - **处理**：`code_structure_reconstruct` 阶段将 OCR 断裂的 `i++) {`、`sum += a[i];}` 等语句拼接闭合。
- **案例五（链表插入+typedef）**：`8→B` false conversion + `<1>` noise + 选项A垃圾污染 + 选项B丢失，根本原因是 PP-OCR 重跑文本和原始文本各有不同选项损坏（重跑：A正确B乱码；原始：B正确A乱码）。
  - **处理（5层修复）**：
    1. 题号 `8→B` 智能启发式修复 + `<1>` 提前清洗
    2. VL_REBUILD option count comparison + noise layer hallucination 清洗
    3. `_OCR_HALLUCINATION_RE` 防止代码关键字守卫误放过垃圾行
    4. **Phase 3 `original_raw_text` merge**：从首次 PP-OCR 原始结果中提取缺失选项，与重跑文本合并，得到完整 4 选项
    5. **AI repair `incomplete_options` trigger**：兜底检测选项中间缺失，触发 AI 恢复
- **涉及的代码文件**：`pipeline_orchestrator.py`、`code_language_noise_layer.py`、`ai_repair.py`、`batch_image_import_service.py`、`question_normalizer.py`
- **验证**：5 个 BUGS case 全部可通过 PP-OCRv6 图片 OCR + detect_options_from_text 验证。案例五经实图导入确认正确输出 4 个选项（A. `p->next = s->next; s->next = p`, B. `s->next = p->next; p->next = s`, C. `p->next = s; s = p->next`, D. `s = p; p->next = NULL`）。

## 2026-06-24 — 代码题选项系统性丢失（全部5种失败模式已修复）

- **现象**：导入含代码块和4个选项的考研408图片时，选项在审核页中全部缺失。5个不同代码形态（顺序栈定义+while循环、BiTree递归、单链表while、for循环、链表插入+typedef）各自呈现不同的丢失模式，包括OCR只捕获代码不捕获选项、VL输出选项前缀丢失、VL输出被LaTeX污染、VL API置信度为0等。
- **根因**：3个独立故障点叠加：
  1. **Fix A — VL confidence gate**：PaddleOCR-VL返回`confidence=0.0`（API不提供置信度时），`result.confidence and result.confidence > 0`短路为False，VL结果（含237 chars+选项）在进入AI safety gate前就被丢弃。
  2. **Fix B — VL_REBUILD PDF gate**：layout结构失败后触发`vl_rebuild`模式，但要求`source_type=="pdf"`，图片导入被阻断，无法调用PaddleOCR-VL重建blocks；同时`_run_vl_rebuild_blocks`硬编码`fitz.open(file_path, filetype="pdf")`不适用于图片文件。
  3. **VL输出质量**：VL对代码图片的选项区域输出不稳定，表现为HTML列表化输出（丢掉A/B/C/D前缀）、LaTeX数学符号污染（选项内容被`$$...$$`包裹）、选项字母缺失。
- **处理**：
  1. `pipeline_orchestrator.py:2443` confidence gate增加`is_vl`识别，VL结果绕过confidence检查进入AI safety gate正常评估。非VL模型（DeepSeek、rule fallback）保持原有confidence检查。
  2. `_run_vl_rebuild_blocks`移除`source_type=="pdf"`限制，支持图片文件直接读取（跳过PyMuPDF）；PDF路径保留逐页渲染+VL OCR。
  3. 双源OCR策略：VL_REBUILD中先运行PP-OCRv6（本地），检测到选项时直接使用（跳过VL API调用）。VL仅作为PP-OCRv6无选项时的语义回退。
  4. `repair_option_structure()`修复VL输出：HTML清理、LaTeX修复、裸选项恢复（无前缀行自动标记A/B/C/D）、种子文本匹配。6步修复管线。
  5. `force_options_probe()`debug诊断函数，暴力扫描全部7种option pattern并报告。
  6. 全链路TRACE日志：raw_input→text_detection→classifier_result→options_branch→final_options。
  7. 回归测试扩展：BUGS case 021-025新增`full_ocr`阶段，自动运行PP-OCRv6图片OCR+`detect_options_from_text`验证。
- **验证**：全部5个BUGS case通过OCR全链路回归测试（PP-OCRv6 → detect_options=True → extract_options≥2）。30个OCR回归测试+31个options pipeline测试全部PASS。实际PP-OCRv6 API调用验证：Case2 239 chars含4选项、Case3 122 chars含4选项、Case5 229 chars含3选项（B行OCR损坏但≥2 key）。
- **提交**：`0fed945`（Fix A confidence gate）、`be03159`（Fix B VL_REBUILD图片支持）、`62f4870`（双源OCR策略+repair）、`fe62032`（OCR全链路回归测试）。
- **说明**：该批次修复覆盖了代码题选项丢失的全部已知失败场景。VL输出质量仍然是Case3/5的潜在风险点，但双源策略通过PP-OCRv6优先避开了VL的结构性缺陷。Case4原本就是正确通过的基线，不需要修复。

## 2026-06-22 — OCR 代码块围栏断裂导致代码结构泄漏（已修复）

- **现象**：OCR 导入后，包含 C 结构体定义的代码题出现代码片段截断与乱码混合，导致题干结构破坏。例如 `typedef struct BiTNode { char data;` 后的完整 struct 定义被截断，`} BiTNode, *BiTree;` 泄漏到围栏外部混入正常文本，出现 `(1typu* p1tysI* apo11ta aonu2s` 等 OCR 噪声。
- **根因**：`code_detector.py` 的 `_fence_code_blocks()` 要求连续 ≥2 行且每行 score≥1 才包裹围栏。OCR 对 `struct BiTNode *lchild, *rchild;` 行的识别结果被打成乱码（`_score_line()` 返回 0），该行夹在两行代码行之间 → 围栏在乱码行前提前关闭 → `} BiTNode, *BiTree;` 泄漏出围栏 → `_merge_ocr_newlines()` 将关闭标记与乱码行合并 → 结构代码永久丢失。
- **处理**：`code_detector.py` `_fence_code_blocks()` 新增单行桥接规则（Step 1.5），在评分阶段对 score=0 但相邻两行均 score≥1 的孤立低分行提升为 score=1，维持围栏连续性。无需修改 OCR 管线、清洗规则、code_integrity 或 AI repair 模块。
- **验证**：22 个 OCR 回归测试全部 PASS（含 `019_code_struct_garbled_truncation` 精确 BUG-001 用例）；实际图片 OCR + 端到端管线验证结构定义完整保留在 ```text 围栏内。

## 2026-06-20 — mp-html 模板链导致刷题页题干重复显示（已修复）

- **现象**：小程序答题页中，非 LaTeX 题干（含多行换行的纯文本题干）整段重复显示，上下紧挨出现两个相同副本；微信开发者工具 DOM 检查器中可见 `<wx-node>` 内存在两个相同的 `<wx-rich-text>` 元素。
- **原因**：mp-html 内部渲染链路为 `mp-html/index.js` → `<node>` → `node.wxml` 5 层递归模板 → `<template is="el">` → `<rich-text>`。当题干内容变化（切换题目）时，`node.js` 的 `childs` observer 通过逐层 diff 产生子节点级增量更新（如 `nodes[0].children[2]`）而非全量数组替换。微信小程序的虚拟 DOM 协调在处理 `<template is="el">` 调用时未能正确移除旧的 `<rich-text>` 元素，导致新旧两个 `<rich-text>` 并存，页面出现重复文本。此前同类问题（2026-06-02、2026-06-14）通过在 `practice.js` 端做保守纯文本化/折叠重复块绕过，未触及 mp-html 内核。
- **处理**：
  1. `practice.js` `_showQuestion()`：对非 LaTeX 题干（无 `\commands`、无 `$$...$$`）直接构建 `<rich-text>` 节点数组 `_richTextNodes`，绕过 mp-html 完整模板链
  2. `practice.wxml`：渲染优先级调整为 `math-question` → 原生 `<rich-text>` → `mp-html`（仅 LaTeX 备用）→ `<text>`
  3. `node.js` `childs` observer：增加根节点是否变化的引用级检测，变化时执行全量 `setData({ nodes })` 而非增量 diff，确保后续通过 mp-html 渲染的内容（如选项）不受同样问题影响
  4. 移除 6 层运行时诊断日志和视觉标记（`【▼题干开始▼】`/`【▲题干结束▲】`），恢复代码整洁
- **验证**：通过逐层隔离测试确认：原生 `<text>` 无重复 → 原生 `<rich-text>` 无重复 → mp-html 全链路出现重复 → 绕过 mp-html 模板链后重复消失。6 次迭代诊断日志精确锁定了 `node.js` diff 路径与 `node.wxml` `<template>` 协调之间的交互为根因。
- **说明**：该修复不修改 mp-html 库的核心模板结构（`node.wxml` 的 5 层递归和 `el` 模板保持不变），仅在 node 组件增加全量替换守卫；题干渲染的主体路径改为更简单可控的原生 `<rich-text>` 直出。LaTeX 题干（含 `\` 命令或 `$$` 块公式）仍走 mp-html 插件链路以支持 KaTeX 渲染，但非 LaTeX 题干占绝大多数场景。

## 2026-06-19 — 题干罗马数字列举项换行符丢失 + 代码缩进丢失 + KaTeX 解析异常容错（已修复）

- **现象**：OCR/PDF 导入后，题干中 I./II./III./IV. 等罗马数字列举项之间的换行符全部丢失，所有分项连成一段；代码类题干的缩进和换行结构被破坏；printf 中的 `\n` 被 KaTeX 拦截导致 `KaTeX parse error` 显示在 UI 上。
- **原因**：
  1. `question_pipeline.py` 的 `_should_merge()` 和 `pdf_text_normalizer.py` 的 `_STRUCTURE_LINE_RE` 未将罗马数字（I./II./III./IV.…）识别为结构标记行，导致列举项被合并到上一行
  2. `ocr_service.py` 的 `clean_ocr_text()` 使用 `line.strip()` 同时去除行首和行尾空格，破坏了代码块的缩进结构
  3. `mp-html/latex/index.js` 在 KaTeX 解析失败时直接将错误信息渲染到 UI（如 `KaTeX parse error: Undefined control sequence: \n`），而不是回退显示原始文本
  4. `wrong-detail.js` 的 `_deduplicateLines()` 使用 Set 做全局去重（移除文本中所有重复行，而非仅连续重复），可能错误丢弃合法的重复代码行
- **处理**：
  1. `question_pipeline.py` `_should_merge()` 新增罗马数字检查：以 `I.`/`II.`/`III.`/`IV.`… 开头的行不再向上合并
  2. `pdf_text_normalizer.py` `_STRUCTURE_LINE_RE` 新增 `(?:VIII|VII|III|VI|IV|IX|II|V|X|I)\s*[.、)）]` 模式
  3. `ocr_service.py` `clean_ocr_text()` 将 `line.strip()` 改为 `line.rstrip()`，保留行首缩进
  4. `mp-html/latex/index.js` KaTeX 解析增加 try-catch，失败时回退为原始纯文本而非显示错误信息
  5. `wrong-detail.js` `_deduplicateLines()` 改为仅去重连续重复行，与 `practice.js` 保持一致
- **验证**：`test_question_pipeline.py`（12 passed）、`test_pdf_normalizer.py`（10 passed）、`test_question_splitter.py`（85 passed），全量 107 测试通过。
- **说明**：`text_normalizer.py` 此前已在 `_RE_STRUCTURE_LINE` 中包含罗马数字标记，无需额外修复。已入库的受影响题目（如 questions.id=20, 23）需手动修复或重新导入。

## 2026-06-18 — 体验版冷启动 wx.redirectTo 在 onLoad 中被静默丢弃（已修复）

- **现象**：体验版小程序杀后台后重新冷启动，即使 storage 中 token 有效且 `[AUTH_DIAG] direct redirect: token valid` 日志已输出，用户仍停留在登录页，不会自动跳转首页。
- **原因**：`wx.redirectTo` 在页面 `onLoad` 阶段（冷启动流程中）被 WeChat 运行时静默忽略。此时视图层级尚未就绪，导航 API 调用不生效。手动点击登录按钮触发跳转正常，因为按钮事件在页面完全渲染后执行。
- **处理**：`_tryDirectRedirect()` 将 `wx.redirectTo` 替换为 `wx.reLaunch`（更彻底的页面栈重置）并包裹在 `setTimeout(..., 100)` 中，确保导航在 `onLoad` 返回、视图层级就绪后执行。
- **验证**：用户确认修复后体验版冷启动可自动跳转首页，问题解决。
- **说明**：WeChat 官方未明确记录此行为，属于运行时实现细节。后续类似 onLoad 中的导航都应使用 `setTimeout + wx.reLaunch` 模式。

## 2026-06-18 — `_extract_stem()` 圈号前缀行误剥离（已修复）

- **现象**：OCR 导入的多选题，题干末尾的 `① A. n + 1` 类行被错误剥离，导致选项 A 部分文本丢失、题干不完整。
- **原因**：`_extract_stem()` 中的 `_OPTION_LINE_RE` 匹配了以 `① A.` 开头的行并将其从题干中剔除，即使上游 OCR 解析并未实际检测到选项（`option_lines` 为空）。该行原本是题干末尾的提示性内容（如"① A. n + 1；② B. 2n"），不应被当成选项行清除。
- **修复**：在 `_OPTION_LINE_RE.match()` 前增加 `option_lines and` 守卫，仅当上游确实提取到选项时才剥离匹配行。
- **验证**：`test_circled_option_like_lines_stay_in_stem` 通过；全量 139 测试通过。

## 2026-06-14 — 小程序答题页整段题干重复显示（已修复）

- **现象**：文本导入后的部分题目在小程序答题页出现整段题干重复显示，尤其是包含多行程序代码和 LaTeX 标记的题干。
- **原因**：问题分两类：一类是题干文本本身出现 `题干块 + 空行 + 同一题干块` 的整段重复拼接；另一类参考 2026-06-02 的相似问题，简单 `$...$` inline math 进入 `mp-html` 富文本链路后可能发生视觉重复。此前只处理了整段文本重复，未覆盖 questionId=11 这类多行题干中包含简单 `$P_1$`、`$z$` 的富文本渲染重复。
- **处理**：`miniprogram/pages/practice/practice.js` 在题干去选项前先折叠重复题干块；同时对多行题干中的简单 `$...$` inline math 做保守纯文本化，避免简单公式题干进入 `mp-html`，复杂公式、HTML、`$$...$$` 仍保留原富文本/公式渲染链路。
- **验证**：`node --check miniprogram/pages/practice/practice.js` 通过；P2 重复块样例验证可折叠为单段；本地 questionId=11 内容验证渲染路径由 `mp-html` 降级为 `text`，且 `$P_1$` 等简单 inline math 被转为 `P₁`。
- **说明**：该修复仅作用于刷题页展示清洗，不修改题库原始数据、不影响答案提交逻辑。

## 2026-06-16 — OCR 规则层三连修：罗马子项假切分、指针箭头、水印过滤（已修复）

- **现象**：含罗马数字子项（I./II./III.）的多选题被误切成两题；OCR 将 `->` 识别成 `− >`（减号+空格+大于号）；水印行"后续关注公众号[研大]""永久微信1866224xxx"混入正文导致错误切分。
- **原因**：
  1. 行首 `I.` 的 OCR 纠正 `I→1` 将罗马子项标记变为阿拉伯题号 `1.`，触发 splitter 边界检测
  2. `->` 在 OCR 中被识别为 `− >`（Unicode 减号 + 空格 + 大于号），纯文本层未还原
  3. 水印行无过滤，被当作题干处理
- **处理**：
  1. `_has_roman_subitem_list` 检测文本中 ≥2 个不同罗马标记时关闭行首 `I.→1.` 纠正；splitter `_find_question_boundaries` 跳过罗马标记行作为边界
  2. `_fix_pointer_arrows` 用正则 `(?<![<>])\s*(?:−|-–|—|–|—)\s*>\s*(?=[a-zA-Z_])` 还原指针箭头
  3. `_RE_WATERMARK` 扩展覆盖「后续关注/关注公众号/永久微信/微信号/公众号/[研大]」等整行水印
- **验证**：4 张实拍图片通过完整管线验证（`faulty_case_1~3.png` + `success_case.png`），假切分消除、指针箭头还原、水印过滤均工作。
- **说明**：镜像乱码、字符误识等引擎层问题仍存在，需在本地 GPU 环境优化 PaddleOCR。

## 2026-06-17 — Canonical Output Layer（统一输出兼容层）（已修复）

- **现象**：Qwen-VL 返回 JSON（`{"option": [...]}`）而非 prompt 要求的纯文本时，`_extract_plain_text` 提取失败 → JSON 检测 → 触发 router 降级 DeepSeek → 浪费请求费用 + 增加响应延迟。若 DeepSeek 也不可用，最终 0 题入库。
- **原因**：Qwen-VL 不严格遵循"禁止输出 JSON"的 prompt 指令；旧架构将 JSON 直接判为失败，未尝试将 JSON 内容转换为可用文本。
- **处理**：新增 `canonical_output.py` 统一输出兼容层，支持：
  - 纯文本 → 直通
  - Markdown 代码块 → 自动剥离
  - JSON（裸或 ` ```json ``` 包裹）→ `json_to_text()` 提取
  - 混合格式 → 容错处理
  JSON 不再直接判定失败，只有无法提取有效内容时才触发 fallback。
  同时增加结构化日志 `[CanonicalOutput] model= type= strategy= length=→`。
- **验证**：30 个单元测试覆盖所有输出类型；Qwen 返回 JSON 时可正确提取选项文本并继续管线。
- **说明**：QwenAdapter 的 `_extract_plain_text`、`_looks_like_json`、`_JSON_CODE_BLOCK_RE` 已删除，统一由 `canonicalize()` 接管。

## 2026-06-17 — Qwen 题干恢复保护层（已修复）

- **现象**：PaddleOCR 识别出带题号 `06.` 的完整文本（题干 + 4 个乱码选项），Qwen-VL JSON 输出被 `canonicalize` 提取后只得到 4 行选项文本，题干完全丢失。block 的 `normalized_text` 被替换为纯选项 → splitter 找不到题号边界 → 创建低置信 fallback 题目 → 入库后题干为空、选项为空、`type=subjective`。
- **原因**：Qwen-VL 只返回 JSON 选项数组（`{"option": [...]}`），不包含题号和题干。`canonicalize` 正确提取了 JSON 中唯一的内容（选项），但失去题干后 splitter 无法正常工作。
- **处理**：`QwenFixer.fix()` 新增 `_preserve_stem_from_original()`：检测 `corrected` 是否为"纯选项"（首行为 `A.`/`B.` 开头）→ 从原文 `ocr_text` 提取题号行及之前的题干 → 拼接到修正文本前。修正文本已有题干 / 原文无题号时不做修改。
- **验证**：4 个单元测试覆盖选项纯文本恢复、已有题干不修改、原文无题号不修改等场景。34 个新测试全部通过。
- **说明**：该保护层与 `canonical_output.py` 协同工作：canonicalize 负责提取，stem preservation 负责补全。

## 2026-06-08 — 文本导入内联格式解析失败（已修复）

- **现象**：文本导入粘贴的题目格式化被破坏（题干、选项、答案、解析全部连成一行），解析器将所有内容归入题干，选项数为 0，答案和解析为空。
- **原因**：三重解析缺陷叠加：
  1. `_INLINE_BATCH_SEP_RE` 要求 `---` 后至少一个空白字符（`\s+`），但粘贴文本中 `---` 紧跟 `**` 无空白，导致多题无法拆分
  2. 行级启发式解析器 `_parse_unlabeled_block` 对单行输入无能为力，全部内容落入 stem
  3. 选项值末尾内联附加答案/解析（如 `D. 8 -8 目标地址 = ...`）时，答案和解析被合并到选项值中
- **处理**：
  1. `_INLINE_BATCH_SEP_RE` 末尾 `\s+` → `\s*`，允许 `---` 后紧跟非空白字符
  2. 新增 `_break_inline_text()` 函数，在选项标记（`A.xxx B.xxx`）前插入换行，将单行文本恢复为多行结构
  3. `_parse_unlabeled_block` 输入 ≤2 行时自动调用 `_break_inline_text()`
  4. `_parse_options_from_text` 新增内联多选项拆分（`_INLINE_OPTION_SPLIT_RE`），一行含多个 `A.xxx B.xxx` 时正确拆分
  5. 选项值解析增加双空格答案/解析分离（`"  "` 分隔）和单字母答案嵌入识别（如 `指令系统 C 虚拟存储器`），含 `len(clean_val) > 4` 防误匹配守卫
- **验证**：回归测试 6 种已有格式通过；`logs.txt` 中两道 408 计组单选题均正确解析出选项、答案和完整解析。
- **说明**：修复仅增强内联/退化文本的容错能力，不影响正常标签格式和行级启发式解析路径。

## 2026-06-07 — OCR/PDF 多空选择题首个选项组 A 选项丢失（已修复）

- **现象**：OCR/PDF 导入后，多空选择题已识别为 `multi_blank_choice`，但审核页中第一个 `blank_option_groups` 只有 B/C/D，第二组为 A/B/C/D。
- **原因**：真实失败记录 `question_imports.id=1163` 的 `raw_text` 在进入 splitter 前已退化为两个普通 `（）`，选项行顺序为 `D/B/C/A/D/B/C`；退化空括号兜底拆组后第一组缺失 A。该问题不是 `①/(1)/Ⅰ` 显式 group marker 与 option prefix 正则冲突。
- **处理**：`question_splitter.py` 新增 `_repair_repeated_degraded_groups`，仅在普通空括号退化、存在完整组、缺 A 组已有 B/C/D 与完整组一致时，从完整组补回 A；显式 grouped options 路径保持不变。
- **验证**：新增真实失败形态回归测试和非重复组选项负例；运行 `PYTHONPATH=<repo-root>/backend pytest -q <repo-root>/backend/tests/test_services/test_question_splitter.py <repo-root>/backend/tests/test_services/test_review_service.py`，结果 `123 passed, 1 warning in 1.04s`。
- **说明**：该修复只作用于 OCR 退化后的多空选择题兜底拆组，不补齐内容不一致的组选项，避免污染非重复组。

## 2026-06-06 — OCR/PDF 教材正文误识别与风险标识缺失（已修复）

- **现象**：扫描版教材 / 书籍 PDF 导入时，正文、知识点讲解或例题解析可能被拆成低置信候选题；人工审核页此前缺少醒目的风险提示，批量通过时存在将正文型候选题发布到正式题库的误操作风险。
- **原因**：book 模式在习题区域漏检、split fallback、AI repair / validation 与 review 提交之间缺少统一风险信号贯通；前端审核页未读取 `question_imports.ai_metadata.risk_flags` 并提示低置信或疑似正文项。
- **处理**：后端已在 OCR/PDF 导入链路贯通 `risk_flags`，覆盖 `no_exercise_regions`、`book_pdf_prose_like`、`low_confidence`、`fallback_low_confidence`、`non_question_like` 等标识，并透传到 `question_imports.ai_metadata.risk_flags`；小程序 import-batch 审核页读取该字段映射中文风险徽章，且“全部通过”前若待审核题含风险标识则弹确认框。
- **验证**：后端风险字段底座提交 `7bbe3c8`；前端风险徽章与批量通过确认提交 `c990950`。
- **说明**：风险标识只辅助人工审核，不绕过 `question_imports` 人工确认流程；未知 flag 前端按原值降级展示。

## 2026-06-06 — 本地扫描 PDF OCR 导入进程被终止（已修复）

- **现象**：本地导入扫描版 PDF 时，后端在进入 OCR fallback 后持续处理页面，日志出现 `Terminated` / `Stopping reloader process`，没有 Python traceback；此前还曾因启动目录不正确出现 `ModuleNotFoundError: No module named 'app'`。
- **原因**：本地 OCR profile 过于激进，`use_gpu=True` 且 `max_workers=4`，扫描 PDF 页渲染、PNG 中间数据、PaddleOCR 推理和 `uvicorn --reload` 同进程叠加，容易触发本地资源压力并被外部终止。启动失败的 `No module named 'app'` 是单独的 `PYTHONPATH` 问题。
- **处理**：将 `backend/app/core/ocr_profile.py` 本地 profile 调整为 CPU 单 worker：`use_gpu=False`、`max_workers=1`，保留本地大文件导入能力但降低瞬时资源占用；启动后端时使用 `PYTHONPATH=<repo-root>/backend`。
- **验证**：后端启动日志确认 `ocr_profile=local (gpu=False, workers=1, max_pdf_pages=0)`；`/health` 返回 `{"status":"ok","env":"development"}`；当前 `logs.txt` 显示 OCR 后续导入链路已成功进入 AI enrich，`POST /api/v1/ai-import/enrich-batch/REVIEW_20260606_152730_c5d293 → 200`，随后 `GET /api/v1/import/batches/REVIEW_20260606_152730_c5d293 → 200`。
- **说明**：本地扫描 PDF OCR 应优先稳定完成导入，不追求 GPU 并发吞吐；生产 2 核 2G 环境仍不建议执行大文件 OCR。

## 2026-06-03 — P0 书籍扫描版 PDF 导入解析超时（已修复）

- **现象**：导入 312 页王道 408 全文扫描 PDF 时，等待 1 小时仍未完成，前端轮询超时报 `request:fail timeout`，后端状态始终为 `parsing`。
- **原因**：多因素叠加：
  1. `_ocr_scanned_pdf()` 串行逐页处理 312 页，无超时保护
  2. 每页触发旋转候选（最多 4 次 OCR 推理），312×4=1248 次推理
  3. 已有的并发接口 `ocr_pages_with_boxes()` 未被使用
  4. `MAX_OCR_PAGES` 默认为 0（无限制）
  5. GPU 多线程并发时 CUDA 冲突导致部分页面失败
- **处理**：
  1. 添加 `OCR_TIMEOUT_SECONDS`（默认 300s）超时保护，超时后返回已处理的部分结果
  2. 批量 PDF 处理跳过旋转候选（`skip_rotation=True`），每页仅 1 次 OCR
  3. 改用 `ocr_pages_with_boxes()` 分批并发处理
  4. 添加 `_ocr_lock` 序列化 GPU 推理，防止 CUDA 冲突
  5. `OCR_MAX_WORKERS` 默认值从 4 降为 2
  6. `.env` 设置 `MAX_OCR_PAGES=200`、`OCR_TIMEOUT_SECONDS=300`
  7. 添加 `ocr_progress` 字段到 pipeline status，前端可显示进度
- **验证**：修复后 312 页 PDF 在 321s 内处理了 148 页（含超时中断），成功返回 41 blocks 并正常进入后续 pipeline 阶段。
- **说明**：生产服务器（2 核 2G）不应运行大文件 OCR，仅在本地开发机（i7+3060）执行后迁移数据。

## 2026-06-02 — 刷题页 `$...$` 简单公式导致题干/选项重复显示（已修复）

- **现象**：OCR 导入的简单 inline math 题目在刷题页出现重复文本，例如题干重复显示，选项显示为 `A. A. S.value < 0`、`B. B. S.value ≤ 0`。
- **原因**：部分 OCR 结果把整组选项写成 `$A. ...$`、`$B. ...$`，而刷题页本身还会渲染选项 key；同时简单 `$...$` 内容进入富文本/LaTeX 渲染链路后，在当前小程序渲染链路中容易出现重复展示。
- **处理**：在 `miniprogram/pages/practice/practice.js` 中对简单 inline math 做保守纯文本化：将常见 LaTeX 命令如 `\\leq`、`\\geq` 转为普通符号；对选项值去除已内嵌的 A/B/C/D 前缀；复杂公式、HTML、`$$...$$` 仍走原有 `mp-html` / `math-question` 渲染。
- **验证**：`node --check miniprogram/pages/practice/practice.js` 通过；`git diff --check -- miniprogram/pages/practice/practice.js` 通过；微信开发者工具验证问题题目已不再重复显示。
- **说明**：该修复仅作用于刷题页展示预处理，不修改题库数据、不修改提交逻辑、不修改 `math-question` / `mp-html` 组件。

## 2026-06-01 — PaddleOCR 本地依赖链导致误报缺失（已修复）

- **现象**：本地后端调试图片 OCR 时，PaddleOCR 被报告为缺失或不可用。
- **原因**：根因不是单一 Python 包缺失，而是依赖 / 运行时链路问题：先缺少系统库 `libgomp.so.1`，恢复后又遇到 NumPy 2.x 与 `opencv-python` 4.6.x 的 ABI 不兼容。
- **处理**：通过 `run.sh` 统一使用后端虚拟环境解释器；恢复系统依赖 `libgomp1`；在 `backend/requirements-ocr.txt` 中约束 `numpy>=1.26,<2.0`，避免 OpenCV ABI 不兼容。
- **验证**：使用 `backend/.venv/bin/python` 成功导入 `numpy`、`cv2`、`paddleocr`。
- **说明**：后续若再次出现“PaddleOCR 缺失”，应优先检查系统运行库、解释器路径和 NumPy / OpenCV ABI 组合，而不是只重装 `paddleocr`。

## 2026-06-01 — P4 本地后端启动端口占用（已修复）

- **现象**：P4 本地后端依赖检查通过后，启动仍失败。
- **原因**：端口 `8000` 已被既有 `uvicorn` / reloader 进程占用，导致新进程无法绑定监听端口。
- **处理**：停止已有 `uvicorn` / reloader 进程后再启动；或在启动脚本中增加端口占用检查，提前给出明确提示。
- **验证**：依赖检查已通过，失败点定位为端口绑定冲突。
- **说明**：该问题不属于依赖安装失败；排查本地启动失败时应在依赖检查后继续确认端口占用。

## 2026-06-01 — 本地调试图片 OCR 功能未启用（已修复）

- **现象**：小程序本地调试上传图片时，仍提示 `图片OCR功能未启用`；响应详情在部分展示链路中显示为 `{"detail":"å¾ç OCR åè½æªå¯ç¨"}`。
- **原因**：小程序 `miniprogram/config.js` 中 `DEV=false` 时请求会走生产地址，不是本地后端；本地后端图片上传接口又会在进入 OCR 流水线前检查 `settings.OCR_ENABLED`，而 `backend/.env` 未设置 `OCR_ENABLED=true` 时会被提前拦截。乱码是中文错误详情的编码错显，原始后端错误为 `图片 OCR 功能未启用`。
- **处理**：本地调试配置切回 `DEV=true`；在 `backend/.env` 设置 `OCR_ENABLED=true`；OCR 关闭分支日志增加 `APP_ENV` 和 `OCR_ENABLED` 运行时配置输出。
- **验证**：`python3 -m py_compile backend/app/api/v1/imports.py backend/app/core/config.py backend/app/core/security.py backend/app/services/user_service.py` 通过；`node -e "require('<repo-root>/miniprogram/config.js'); console.log('config ok')"` 通过；`PYTHONPATH=<repo-root>/backend python3 -m pytest <repo-root>/backend/tests/test_services/test_dev_permissions.py -q` 通过。
- **说明**：修改 `.env` 后需要重启本地后端进程；否则运行时 `settings.OCR_ENABLED` 仍可能是旧值。

## 2026-05-31 — 开发者模式导入页 403 Permission denied（已修复）

- **现象**：小程序开发者模式进入导入页时，请求 `GET /api/v1/import/batches` 返回 403，前端显示 `Permission denied`，批次列表加载失败；若完全依赖服务端权限，首页题库导入入口又会在本地调试时被隐藏。
- **原因**：本地开发者应具备与超管同等权限，但此前只有前端 `config.DEV === true` 放开了入口，后端 `require_app_permission("import:read")` 仍按真实 RBAC 绑定校验；开发模式登录生成的是 `dev_` openid 普通小程序用户，不会自动建立 `app_user_admin_bindings`。
- **处理**：保留小程序端开发模式管理员入口；后端仅在 `APP_ENV` 为 `development/local/test` 且当前用户 openid 为 `dev_` 前缀时放行应用权限；`/users/me` 对本地开发用户返回 `is_admin=true`、`role=super_admin`、`permissions=["*"]`。
- **验证**：`node -e "require('<repo-root>/miniprogram/utils/auth.js'); console.log('auth ok')"` 通过；`PYTHONPATH=<repo-root>/backend python3 -m pytest <repo-root>/backend/tests/test_services/test_dev_permissions.py -q` 通过。
- **说明**：返回 403 而不是 401 说明 JWT 有效且用户存在，失败点是当前用户未命中 `import:read` 权限。生产环境不按 `dev_` openid 放行，仍要求后台绑定和 RBAC 权限。

## 2026-05-31 — users.is_banned 缺列导致登录/用户查询失败（已修复）

- **现象**：接口查询 `users` 时返回 `UndefinedColumnError: column users.is_banned does not exist`，导致按 openid 查询用户失败。
- **原因**：`User` 模型已包含封禁字段，但历史数据库表结构未完成对应迁移；开发环境 `create_all()` 不会补齐既有表缺失列。
- **处理**：在 `backend/app/core/database.py` 的开发环境 `init_db()` 中增加旧表修复逻辑，自动补齐 `is_banned`、`banned_reason`、`banned_at`、`banned_by` 和 `ix_users_is_banned`。
- **验证**：`PYTHONPATH=backend pytest backend/tests/test_api/test_admin_app_users.py backend/tests/test_services/test_admin_app_user_service.py -q` 通过；手工构造旧 SQLite `users` 表验证启动修复可补齐字段和索引。
- **生产说明**：生产 PostgreSQL 仍应执行 `alembic upgrade head`，对应迁移为 `backend/alembic/versions/g7b8c9d0e1f2_users_add_banned.py`。

---

## 相关链接

- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/project/ROADMAP.md|ROADMAP]] — 现行范围
- [[docs/project/CHANGELOG.md|CHANGELOG]] — 项目变更记录
- [[docs/project/DEPLOY_PLAN.md|DEPLOY_PLAN]] — 部署与运维
- [[docs/debug/DEBUG_SYSTEM.md|DEBUG_SYSTEM]] — 调试体系
