# GitHub Actions 发布单节点 K3s

`.github/workflows/deploy.yml` 的 Deploy 工作流提供按 release tag 手动发布镜像的入口，不再调用 Compose，不在生产主机构建，不公开 Kubernetes API，也不执行数据库 Schema 迁移。

## 首次配置

在 GitHub 仓库 Settings → Environments 创建 `production`，限制部署分支为 main；按运维安排设置所需审核人。工作流使用该 environment，代码没有额外强制审批步骤。

在 production 环境或仓库 Actions Secrets 中配置：

| Secret | 内容 |
| --- | --- |
| `DEPLOY_HOST` | 已核验的生产 DNS 名称或 IPv4 地址，SSH 使用 22 端口 |
| `DEPLOY_USER` | 固定为 `memograd-deploy`，SSH key 绑定强制命令 |
| `DEPLOY_KEY` | 专用无口令 SSH 私钥，禁止提交仓库 |
| `DEPLOY_KNOWN_HOSTS` | 从可信管理渠道取得并核对的服务器 OpenSSH known_hosts 记录，包含与 DEPLOY_HOST 匹配的主机标识 |

SSH 开启 StrictHostKeyChecking，使用可信渠道确认的 known_hosts 与专用私钥。以 root 所有、0755 权限安装 `deploy-ssh.sh`。部署用户的 authorized_keys 使用 `restrict,command="<deploy-root>/deploy/k3s/deploy-ssh.sh"`。sudoers 仅允许 `/usr/bin/python3 -I <deploy-root>/deploy/k3s/deploy_gateway.py *`。wrapper、gateway、release.py 及其父目录由 root 管理，部署用户无写权限。新版网关仅接受 `layers`、`upload-delta`、`upload`、`start` 和 `status`，每个命令都要求 `RUNID-ATTEMPT` 参数，拒绝 shell、端口转发、源码和可执行文件上传。

在仓库 Actions Variables 配置两个前端构建 origin：

| Variable | 当前生产值 |
| --- | --- |
| `USER_WEB_BASE_URL` | `https://xzshub.top` |
| `ADMIN_WEB_BASE_URL` | `https://admin.xzshub.top` |

两个 origin 也可以在运行 Deploy 时同时填写，覆盖仓库变量。普通 Publish 仍允许不填；通过 Deploy 调用时必须提供两个合法 HTTPS origin，并与服务器当前 app-env 中的生产 origin 一致。Runner 使用每次运行的 GITHUB_TOKEN 登录 GHCR。registry 模式由服务器使用单独预配置的只读拉取权限，上传内容只含发布元数据。

Environment、Secrets、Variables 应在首次发布前核实。安全加固后的工作流需要与服务器预装的网关一起更新。GitHub 完整构建与生产发布分别验收。

## 使用方法

每次发布先完成[客户端协议版本与登录发布检查](client-consent-release.md)：记录目标 SHA、实际客户端包、前端构建版本/镜像标签、后端有效配置及服务器工具版本。不匹配或未知先解决再发布；协议升级需先评审旧包兼容、维护切换和回退。发布后分别验收小程序、用户 Web 和 Admin 登录，健康 200 仅证明可达。

1. 将经过审查的代码及工作流合并到 main，在 main 历史中的目标提交创建语义化版本 tag，例如 `v3.6.7`。
2. Actions → Deploy → Run workflow，选择 main、填写 tag 和 image_transport，必要时填写两个构建 origin。默认 `offline` 自动尝试复用镜像层，`offline-full` 强制上传完整包，`registry` 的启用条件见下文。
3. 流程预检配置，固定 tag 的完整 commit SHA，确认它属于 origin/main 历史。Python 3.11 的 architecture、api、services 三个 Runner 完整分配该 revision 的 CI 回归清单。清单中的精确 pytest node ID、就绪边界集成参数和云 OCR 环境分别保留；不支持或缺失的参数与文件会阻断发布。发布源码与当前工具使用独立 checkout 目录。pip 下载缓存按依赖文件变化失效；K3s 工具、age 加密回归与严格 Kubernetes schema 验证在独立 tooling job 执行。
4. 与测试并行复用 Publish Container Images，checkout 固定 SHA 构建两个 linux/amd64 候选镜像，仅推送 candidate-RUNID-ATTEMPT 标签。已有发布镜像的完整 revision、version、source 和两个 origin 标签全部匹配时复用其 digest。候选构建和复用均经三组测试与 tooling 门禁后，promote 再次检查 Git tag、镜像标签并复制原 manifest/index 发布正式版本及 SHA 标签；保留原 digest 和附属证明。两个镜像仓库的标签提升分别执行，某一角色提升失败会阻断服务器部署，重跑仍重新验证两角色。
5. 收集实际 digest 并核对 revision。offline 模式在 Runner 用 skopeo 导出 OCI 包，保留镜像索引与附属证明并计算归档 SHA-256。registry 模式只生成含两个 GHCR digest、完整 revision、release_id 和空 archives 的 request.json。
6. 严格验证 SSH 主机，经网关上传所选模式的数据文件。offline 为 request 与两个 OCI 包，registry 只允许 request。网关限定文件名、类型、大小、磁盘余量及新建目录，收到完整包才允许启动发布。目录为 0700，文件为 0600，发布程序由服务器独立维护。
7. 独立 systemd notify 服务执行发布，准备阶段与维护阶段各有 30 分钟预算。镜像准备、Schema/dry-run 与维护任务等待完成后，发布主进程在停止入口前发送 READY=1，启动维护阶段计时。Actions 最多轮询 65 分钟，覆盖两阶段及 3 分钟停止宽限。当前源码的 deploy job 总时限为 360 分钟，打包和上传共享 280 分钟，具体见[发布耗时与优化](#发布耗时与优化)。只有服务成功退出，且匹配 release_id 的 result.json 为 succeeded，Actions 才成功。SSH 断线或 Actions 取消不直接杀死服务器发布进程。

`concurrency: production-k3s`、cancel-in-progress=false，服务器另有排他 flock。未取得锁的进程不能修改发布结果。排队仍遵循 GitHub concurrency 语义，不能把它当作不限长的部署队列。

Deploy 的 promote 与独立 Publish 的正式镜像写入，按镜像仓库共用 `release-images-<package>` job 并发组，避免同一仓库的正式标签同时改写。候选构建使用 run/attempt 独立并发组，仍可与测试及正式发布并行。Deploy 只提升指定精确版本与 SHA 标签，不更新主版本、次版本或 latest；因此重新部署历史版本不会倒退浮动标签。独立 Publish 保留其原有版本渠道与 publish_latest 策略，主动发布历史版本时仍须核对该策略。

## 服务器发布顺序

`release.py` 保留当前在线 Deployment 的配置、角色命令、资源和 PVC 绑定，仅替换应用及其数据检查 initContainer 的镜像。不更新 PostgreSQL/Redis Deployment、Secret 或持久化存储定义。

协议版本从发布 tag 的完整 SHA 对应的 `miniprogram/config.js` 读取，作为前端构建参数和镜像标签参与构建、复用与提升。仓库 `release.py` 在停写前检查前端协议标签，并与 `app-env` 中已显式配置的对应字段比较；缺标签或值不匹配则失败，不改写生产配置。字段未设置时仍需核对后端镜像默认值。服务器 `release.py` 须独立安装并核验，更新网关或应用镜像不代表此检查已在线生效。具体来源、现有保护边界、协议升级顺序及验收以[协议发布检查](client-consent-release.md)为唯一正文；不得先单改生产版本再等待客户端跟进。

停机前完成包权限/摘要、磁盘余量、当前健康、CRI digest、源码 revision、前端 origin 和 server dry-run 核验。offline 导入归档，registry 经 `k3s crictl pull` 拉取固定 digest 并复用 containerd 已有层。registry 预检为每个镜像保守预留 4 GiB 下载与解压预算，再保留 4 GiB 备份/运行余量，首次拉取前合计要求至少 12 GiB。每次拉取前按剩余镜像数重新检查，两个镜像准备完成后继续要求至少 4 GiB。该预算是固定估算，尚未读取真实镜像解压大小，也不因层缓存命中而调低。offline 保留按归档大小计算的空间预检。两种模式都在停写前验证镜像及剩余空间。预检 Pod 使用独立 `schema-probe-env` Secret，其中只有 PostgreSQL 只读角色的连接串。它读取 alembic_version，要求等于镜像 migration heads，并只读挂载文件卷核对候选 UID/目录权限。Schema 变更仍使用单独维护的 `schema-migration-env` 与维护窗口。

暂停并记录备份与证书 timer，等待维护 service 的 ActiveState/Job（包括 activating 的 oneshot）结束。依次停止 Nginx、五个应用角色，并等旧 Pod 全退出；执行一次停写完整备份。成功才应用零副本的候选 Deployment，恢复应用，等待全部就绪后恢复入口。八个 Deployment 和 HTTPS 健康通过、原活跃 timer 已恢复，才更新 CURRENT_IMAGE_RELEASE 并报告成功。

暂停前通过成功的 `systemctl show` 查询确认全部 timer 的 LoadState、ActiveState 与待处理 Job；查询失败、状态缺失或存在转换/排队状态时在停写前失败，不将通信错误视为 inactive。确认完毕后先将原始状态与计划恢复的活跃 timer 列表写入私密 `timer-state.json`，再执行暂停；恢复仅针对该列表。故障处理时可结合该文件确认哪些 timer 原先活跃。

发布中的备份最多等待 900 秒。启动、等待失败或中断时，发布程序先请求停止 memograd-backup.service（最多等待 60 秒），再读取 ActiveState 与 Job（最多等待 30 秒）。只有服务为 inactive/failed 且无待处理 Job 时才允许恢复旧业务。无法确认停止时，入口与业务继续停写，维护定时器保持暂停，PENDING_RELEASE 保留供运维处理。定时备份服务自身的 1800 秒启动时限仍适用于独立运行的备份。

单节点 Recreate 会有维护停机。传输和预检查在停机前完成，实际停机还取决于备份、退出和启动时长，不承诺零停机。

2027-01-01 `v5.6.6` 发布验证了 Schema 独立维护边界：Deploy `53015628874` 在 `server-dry-run-and-schema-check` 以 `Schema change requires a separate maintenance migration` 拒绝 v38→v41 变更，未停写且无 `PENDING_RELEASE`；owner 授权后以独立 schema-migration Job 完成 v38→v41（停机约 44 秒，停写备份已核对），再经 Deploy `53075717209` 记录正式发布。已完成的 schema-migration Job 于 2027-01-01T03:02:20Z 在归档日志（`migration-job.log`、`job-cleanup.txt`）后从 `memograd` namespace 删除，删除后 `k3s kubectl -n memograd get jobs` 显示 `No resources found`，当前无残留 Job；8 个应用 Deployment 仍均 1/1，`ops.sh health https://api.xzshub.top` 通过（8 个 Deployment Available，HTTPS `/health/live` 200）。

## 健康检查边界

2026-12-29 已随 `main@a064a942c` 提交，并经 `v5.6.3`（`cce2f3863`）生产部署；以下为当前已上线语义：

- API `/health/live` 仅检查 HTTP 进程响应。`/health/ready` 总等待预算为 4 秒，其中数据库、Redis、Alembic、staging 可写性、角色依赖和 OCR 静态配置共用 3 秒核心检查预算，超时返回 503 并取消检查。随后并行执行容量和队列诊断，每项刷新预算 250 毫秒。核心检查通过时，非核心诊断异常或超时返回 200、`degraded=true`。
- Alembic 版本、staging 可写性/容量和队列诊断按进程缓存，正常结果 60 秒，失败或降级结果 5 秒，并发刷新合并。镜像内不可变的 Alembic head 单独缓存，迁移目录解析和文件系统检查移出事件循环。存储故障最迟可能等待当前正常缓存到期才被发现。容量统计失败返回 `status=unavailable` 并标记降级。
- 容量和队列刷新由独立任务执行。请求最多等待每项 250 毫秒，超时后返回降级快照，取消清理在后台完成。清理期间每项诊断最多保留一个任务，缓存到期或新请求也会复用降级结果。HTTP lifespan 关闭刷新并有界等待清理，随后继续资源关闭流程。
- readiness 只验证 OCR 静态配置与云端隔离，不请求第三方 PaddleOCR。有效配置不代表上游 OCR 已通过真实识别验收；上游故障由 OCR 作业和显式诊断报告，不应让核心刷题 API 退出服务。无效的云端 OCR 配置仍按既有约束返回 503。
- 显式 PaddleX 连通性诊断统一使用同源 `/openapi.json`，仅 2xx 视为成功，401/403/404/429 不再误判成功。此路径沿用已有 PaddleX 客户端约定，并非已核验的 AIStudio 专用健康接口；若供应商不提供该路由，诊断会失败，需另行核对供应商接口，不据此判断真实 OCR 作业一定不可用。
- 队列诊断不可用返回 200、`degraded=true`，核心 DB/Redis 故障返回 503。`app.readiness` 独立记录 `health.readiness.changed`，正常、降级、不可用及恢复时输出状态变化，相同状态去重。健康端点访问日志保留失败、首条恢复和应用层耗时至少 1 秒的完成记录，常规成功记录被过滤。启用 DEBUG 时输出完整健康访问日志。
- 渲染器为 worker/scheduler 增加本地 exec startup/liveness/readiness 探针。进程完成初始化后每 10 秒写入 `ROLE_HEALTH_FILE`，校验协议版本 1、角色、PID、进程启动标识、受管常驻任务和 45 秒新鲜度。startup 每 10 秒最多失败 30 次，运行期每 15 秒最多连续失败 3 次。心跳写入遇到临时 I/O 错误后继续重试，一次故障期间只记录首条警告，恢复后记录一次日志，持续失败通过标记过期触发探针失败。退出时清理标记，清理失败记录警告。未配置标记路径的本地角色入口不写心跳。
- 发布程序根据在线 Deployment 的 startup/readiness 探针初始延迟、周期、单次超时及成功/失败阈值计算 rollout 等待窗口，加 120 秒初始化余量，最低 180 秒。按当前渲染清单，API 为 480 秒，worker/scheduler 各为 465 秒。kubectl 请求时限额外加 15 秒，命令进程时限额外加 30 秒，整个发布受维护阶段总预算约束。

**发布边界**：普通 Deploy 仅替换现有 Deployment 镜像，不会自动加入新环境变量和 exec 探针。API 的健康检查修复随新镜像生效；worker/scheduler 探针需先发布包含 `app.core.role_health` 的镜像，再单独审查并应用对应角色的清单差异，不能直接全量覆盖在线 Secret、PVC、镜像或其他运行配置。当前生产探针状态不得仅按渲染器源码推断。

仓库 `deploy/k3s/release.py` 的预检 Pod 会先要求候选镜像的 `ROLE_HEALTH_PROTOCOL` 为 1，在容器私有临时目录分别验证 worker/scheduler 的真实心跳、健康 CLI、退出清理及过期标记拒绝，再只读验证数据库 schema 和挂载权限。缺少模块、入口、心跳、协议版本不符或 CLI 行为异常时，在暂停维护任务和停止业务前阻断发布。该检查对每次发布生效，`v5.6.2` 等缺少协议的历史镜像会被拒绝；回退业务变更需基于包含协议 1 的源码构建新版本。2026-12-29 生产已安装包含该协议预检的 `release.py`（SHA-256 `2e5feebf…`，root 0600），并由 `v5.6.3` Deploy 实际执行通过；`deploy_gateway.py` 保持 `810fc992…` 未改。

## 失败处理

| 阶段 | 行为 |
| --- | --- |
| 导包、校验、Schema、dry-run | 原业务继续运行，流程失败 |
| 旧应用已停、候选尚未启动 | 尝试恢复原 Deployment 镜像，使用当前 K3s 数据卷，应用就绪后恢复入口；定时器恢复及失败结果落盘完成后才清除待处理标记 |
| 候选可能已有写入 | 关闭入口，保留镜像、数据和 PENDING_RELEASE；不自动运行旧镜像或迁移前 Docker 卷 |
| timer 恢复或最终发布记录失败 | 逐一尝试恢复其余 timer；候选可能已有写入时关闭并等待入口 Pod 退出，报告失败并保留待处理标记 |
| runner 断线、取消或超时 | 服务器服务独立执行；先查结果，不能立即重跑或清除待处理标记 |

操作目录为 `<deploy-root>/deploy/k3s/.generated/actions-RUNID-ATTEMPT`，单元为 `memograd-release-RUNID-ATTEMPT.service`。公开 result.json 包含状态、当前阶段、release_id、是否开始候选写入、是否恢复原应用，以及可选的首次失败阶段 failed_stage、累计秒数和阶段耗时。阶段名使用固定白名单，耗时只允许有界非负整数。failed_stage 在首次失败时固定，后续恢复和结果重写仍保留该值。网关在服务失败时也会返回经过过滤的结果，Actions 显示原始失败阶段。旧版无 failed_stage 的结果继续兼容。私密 operations.log、probe 诊断、Deployment 清单留在服务器，不上传 artifact 或打印到 Actions。

PENDING_RELEASE 从预检完成起持续保留。候选尚未写入且原业务已恢复时，只有维护定时器全部恢复、最终失败结果成功落盘后才移除标记。定时器恢复失败或结果无法落盘时，原标记继续阻止后续发布。检查 PENDING_RELEASE 后应先确认镜像、入口、写入与 timer 状态，不能删除标记来绕过保护。

收到 SIGTERM/SIGINT 时记录持续的中断标志与首次失败阶段，清理代码捕获异常后也会以失败退出并保留待处理标记。维护定时器在备份状态已确认后逐一尝试恢复。最终 CURRENT_IMAGE_RELEASE 写入使用独立的 record-release 阶段，阶段名同时纳入网关和 Actions 白名单。

发布中断使用专用 `ReleaseInterrupted` 异常，避免 Python 选择器将 InterruptedError 当作可重试的系统调用中断而吞掉。正常流程在外部命令前后与阶段切换前检查中断状态；恢复清理期间只记录后续信号，继续必要恢复并最终失败退出。统一失败处理同时覆盖 probe 清理、timer 恢复和最终记录；候选已启动时尝试关闭入口并确认 Pod 退出，失败现场与待处理标记保留。入口关闭操作自身失败时仍需运维核查。

发布 JSON 记录使用同目录唯一的 0600 临时文件，完成文件 fsync 后原子发布，再 fsync 父目录；排他记录通过硬链接保证已有标记不被覆盖。写入失败时清理本次临时文件，旧版固定 `.tmp` 残留不会阻塞后续写入。磁盘故障仍会使本次发布失败，不自动删除历史文件或待处理标记。

### 候选已写入后的一次性向前恢复

`PENDING_RELEASE` 存在时，普通 `--execute` 和 `--check-only` 仍默认拒绝，错误为“an earlier release needs review”；网关只接受 `layers|upload-delta|upload|start|status`，没有创建或消费恢复授权的接口。只有在受信任主机上由 root 显式一次性核准“某个具体失败发布”和“某个具体后继提交”，后续正常 `main` Deploy 才可在原 `release.lock` 保护下接续。

核准前必须同时满足：

1. `PENDING_RELEASE` 是私有的规范文件，且其 `directory` 精确指向同目录 `actions-RUNID-ATTEMPT`；该失败目录的 `request.json`、`result.json` 和归档仍完整，`result.json` 为 `status=failed`、`new_writers_started=true`、`recovered=false`，`failed_stage` 只允许 `start-candidate-writers` 或 `restore-public-edge`。
2. 实际 8 个 Deployment 均 1 副本且 `availableReplicas=readyReplicas=1`，无 `unavailableReplicas`；app/worker/scheduler 镜像完整 digest 等于失败请求的后端镜像，admin/web 等于前端镜像，五个角色 `memograd.io/source-revision` 等于失败请求 revision。公网健康检查通过。
3. 数据库 `alembic_version` 可读且格式合法；后继镜像的 migration heads 仍由正常 Deploy 在停写前 schema probe 与数据库比对，不合规会在任何停机前失败。
4. 失败发布窗口内存在成对的数据库和主机备份：请求文件 mtime 与结果文件 mtime 之间各至少一份 `sealed-*` 与 `sealed-host-*`，目录私有、文件恰为 `backup.tar.age`、`manifest.json`、`COMPLETE`，manifest 的 source 和 SHA-256 与实际密文一致，两者时间差不超过 300 秒。

受信任主机操作顺序（本轮只记录，不代替协调方执行）：

1. 在 `.generated/tools-forward-recovery-<UTC>/` 备份现有 `release.py`、`deploy_gateway.py` 和文件权限；核对备份可读、哈希一致后才允许替换。若服务器网关仍是旧版本，先按既有顺序更新 `release.py`，再更新 `deploy_gateway.py`；只替换 `release.py` 时不改网关。
2. 将 `e452e9686` 的 `deploy/k3s/release.py` 以 root:root、0600 原子安装，执行 `sha256sum` 与交付记录核对，并运行 `python3 -m py_compile`。`release.py` SHA-256 为 `2e5feebfa7d7621335f0455c8751f006e2fac07f023e861941f4fde7bab32a31`；`deploy_gateway.py` 本次未改，应与当前 `810fc992f505e1eb1dd03f3f391d467fd70b107bdcda0dc5b23de514bc230d9f` 一致。不得通过网关或 Actions 上传服务器程序。
3. 执行 `python3 -I /opt/22408-ai/deploy/k3s/release.py --approve-forward-recovery --failed-release <RUNID-ATTEMPT> --successor-revision <完整40位SHA>`。该命令自行获取 `release.lock`，重新执行上述 1–4 项只读检查，只写 `.generated/FORWARD_RECOVERY_APPROVAL`（root 0600），不修改 PENDING、Deployment、数据库、备份或 CURRENT；任一检查失败时不留下 partial approval。
4. 核对 approval 的 `failed_release_id`、`failed_directory`、`failed_request_sha256`、`failed_result_sha256`、`successor_revision` 与现场一致；`PENDING_RELEASE`、失败目录和 `CURRENT_IMAGE_RELEASE` 均未变化。
5. 对包含该后继 revision 的正式 tag 走正常 `main` Actions Deploy。服务器发布程序在获取原 `release.lock` 后再次完整校验，任何现场或备份变化都会在镜像准备、停写前失败，旧 PENDING 和 approval 保留。
6. 校验通过后，在 `.generated/forward-recovery/actions-<失败ID>-by-actions-<后继ID>/` 保留旧 PENDING 内容、approval、原失败 request/result 哈希、实际镜像、schema 版本、备份名称与 SHA-256 的 `evidence.json`；随后用原子 rename 将 PENDING 替换为后继发布标记，整个过程不存在 PENDING 缺失窗口，最后删除 approval。随后才进入正常镜像导入、停写、备份、启动和 `record-release`。
7. 只有后继发布真正通过公开健康、timer 恢复和 `record-release` 后才更新 `CURRENT_IMAGE_RELEASE`。任何提前失败都不会把失败候选写成 CURRENT，也不会自动运行旧候选镜像或恢复旧备份覆盖新写入。

失败处理：

- 核准检查失败：不生成 approval，PENDING、服务、备份和 CURRENT 不变；修正条件后重新核准。
- 现场与 approval 不匹配、失败结果或备份哈希变化、后继 revision 不同：正常 Deploy 在停写前失败，PENDING 与 approval 保留；必须重新核对后重新核准，不能改 PENDING 或 approval 绕过。
- PENDING 替换期间磁盘或 `os.replace` 失败：原子 rename 未完成，旧 PENDING 与 approval 保留；已完成的历史证据只读，修复存储后重试。
- 替换完成但后继发布在写入前失败：按普通发布失败清理后继 PENDING，历史证据保留，approval 已一次性消耗；重试需重新核准。
- 后继发布在候选可能写入后失败：关闭入口并保留新的 PENDING，不自动回退旧镜像或旧备份；按“候选可能已有写入”人工复核。
- 另一个发布或核准持有 `release.lock`：命令立即失败，不写任何标记；不能并发放行。

`ROLE_HEALTH_PROBE` 与当前集群兼容性：2026-12-29 向前恢复时线上 app/worker/scheduler 为失败候选 `fab61851...`（`app.core.role_health` 协议为 1），`schema-probe-env` 仅含 `DATABASE_URL`，数据库 `alembic_version=v38_notification_channels`，该次 schema 阶段已在 7 秒内通过；当前（2027-01-01）生产为 `v5.6.6`（`f2029feca`），`alembic_version=v41_review_schedule_mastered_at`，无 `PENDING_RELEASE`。本工具的 probe 只使用候选镜像自带模块、标准库和容器内临时目录，不启动应用启动钩子；后继镜像若缺少协议 1 仍会在停写前被拒绝。服务器工具更新后应先用只读 `kubectl exec` 在现有候选容器执行同一 probe，再走正式授权。

## 发布耗时与优化

按 [GitHub 托管 runner 的 6 小时上限](https://docs.github.com/en/actions/reference/limits)，deploy job 最多运行 360 分钟。检出上限 5 分钟；从打包开始计时，打包与上传合计最多 280 分钟（打包步骤最多 40 分钟），余下时间留给 `start`、65 分钟监控和清理。offline 使用这段共享时间的余额，registry 仅上传元数据，上传仍最多 60 分钟。上传开始时记录实际可用秒数。以 406,560,435 字节为例，持续 27,000 字节/秒约需 251 分钟；若打包超过 29 分钟或带宽继续下降，仍可能超时。该调整不提高链路速率。

Runner 的 `upload_release.py` 监督 tar、pv、SSH 三个进程。每 15 秒记录累计字节数、耗时、平均速率和预计剩余时间。估算使用文件总大小和本地 pv 计数，包含管道缓冲和 tar 封装误差，不代表服务端已落盘。两分钟后若预计超出预算，发出一次预警并继续传输。pv 每秒提供计数，连续 120 秒无增长即失败，包括等待服务器确认的时间；重复计数和 SSH 保活不延长等待。外层 [GNU timeout](https://www.gnu.org/software/coreutils/manual/html_node/timeout-invocation.html) 的 15 秒强杀宽限覆盖上传器内部 5 秒终止与回收窗口。上传失败或超时均不调用 `start`；若 Actions 日志只显示断线或取消，仍须先查服务器状态。子进程原始诊断保持私密。

上传耗时也写入 Actions Summary。服务器监控每 30 秒报告等待时长，新网关返回经过白名单过滤的阶段快照，最终成功时将各阶段耗时写入日志和 Summary。阶段耗时以单调时钟累计，定时器恢复在独立的 restore-maintenance-timers 阶段采样。

上传后的 SSH start 请求最多等待 30 秒，超时发送 TERM，5 秒后仍未退出则发送 KILL。连接超时或返回失败时，Actions 报告排队状态未确认。请求可能已在服务器创建独立服务，重试前必须核查该 release_id 对应单元和受保护发布结果。

镜像准备后的磁盘检查之外，维护任务等待结束后、停止入口与业务写入前再次验证至少 4 GiB 余量。检查失败会恢复已暂停的定时器并结束本次发布。备份实际增长和其他主机进程的后续磁盘占用仍受运行时环境影响。

网关以 `Type=notify`、`NotifyAccess=main`、`TimeoutStartSec=1800`、`RuntimeMaxSec=1800` 启动服务。READY=1 由发布主进程通过 systemd 通知 socket 发送，发送失败时恢复已暂停的 timer 并在停写前退出。服务器升级必须先安装并核验新版 `release.py`，再安装并核验新版 `deploy_gateway.py`：旧发布程序不会发送 READY=1，若先启用新网关，服务会在启动等待 1800 秒后失败。回退顺序相反，先将网关恢复为兼容的旧版本，再回退 `release.py`。新版发布程序在没有 NOTIFY_SOCKET 的旧 oneshot 服务下仍可执行，旧网关的原 30 分钟总预算继续生效。接口依据见 [systemd.service](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html) 与 [sd_notify](https://www.freedesktop.org/software/systemd/man/latest/sd_notify.html)。

仓库侧并行与计时在使用新工作流后生效。服务器内部阶段计时需经受信任的运维渠道配套更新 root 管理的 `release.py` 和 `deploy_gateway.py`；现有上传网关不会安装或执行仓库上传的脚本。新工作流兼容旧网关的空进度响应和无耗时的最终成功响应；服务器工具升级前只能区分上传与服务器总等待时间。

2026-12-29 已独立完成上述服务器工具升级，源码与 `b6c2e3aaf` 一致。持有发布锁，先备份后按 release.py、deploy_gateway.py 顺序原子替换并核验；旧文件与状态清单保存在 `.generated/tools-upgrade-20261228T185526Z/`。生产只读发布预检、历史成功结果查询、非法网关命令拒绝以及真实 systemd notify/资源属性检查通过；八个 Deployment 配置和发布标记未改变，公网检查通过。新工具的实际分阶段耗时将在后续 Deploy 中采集，本次没有再次触发业务发布。

2026-12-28 的 Deploy `52205116984` 中，回归测试约 14 分 22 秒，依赖安装约 44 秒，前端/后端镜像构建分别约 3 分 8 秒 / 1 分 23 秒。上传与服务器监控合计 76 分 21 秒，服务启动后的轮询最多 35 分钟，由此可推出启动轮询前约有 41 分钟以上等待；其上传与启动具体耗时在旧工具下无法细分。当前主清单共 581 个文件或 node ID，architecture 分配 119 项，api 67 项，services 395 项；api 另执行 3 个就绪边界文件，services 另执行云 OCR 边界文件。测试分组与镜像复用的 Actions 侧收益已由下方 `v5.6.2` Deploy 验证；`registry` 增量拉取仍待生产验收。

2026-12-29 的 Deploy `52355473130` 首次使用新工作流完成 `v5.6.2` 发布。整个 run 约 14 分 58 秒；deploy job 从 18:21:00 UTC 到 18:27:45 UTC，共约 6 分 45 秒。三组后端回归并行执行，最慢的 api 分片约 6 分 57 秒；两个候选镜像构建约 1 分 9 秒，通过全部门禁后提升正式标签。Runner 打包约 35 秒，offline 包为 406,558,387 字节，上传 290 秒（约 1.40 MB/s），排队 2 秒，服务器监控 66 秒。生产旧网关仍按 offline 协议接收并成功发布；该轮服务器工具未升级，因此没有服务端分阶段计时，registry 增量拉取也尚未实测。

CI 的后端使用 Python 3.12，Deploy 回归使用 Python 3.11，本轮保留发布回归，不直接以 CI 成功替代。若后续复用测试证明，必须核对同一完整 SHA、可信工作流、测试范围及运行环境。缓存机制见 [setup-python 官方说明](https://github.com/actions/setup-python#caching-packages-dependencies)，并行门禁语义见 [GitHub jobs.needs](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idneeds)。

## 离线复用镜像层

在获授权的维护窗口经受信任渠道安装并核验新版 `deploy_gateway.py`。Runner 使用 main 上的工作流与 `oci_delta.py`。服务器仅需配套网关，沿用现有发布程序和 SSH wrapper。首次验收选择 `offline`，核对 Actions Summary 的 `Offline delta` 复用数量、节省字节数、上传耗时和最终发布结果。旧网关、查询超过 30 秒、基线缺失、校验失败或无可复用层时，Runner 在上传前自动选择全量包。

`layers` 只返回 `CURRENT_IMAGE_RELEASE` 指向的成功发布中两个私有归档的 [OCI blob](https://github.com/opencontainers/image-spec/blob/main/image-layout.md#blobs) 摘要。每个归档先验证 SHA-256，最多选取 256 个至少 1 MiB 的 blob。Runner 仅省去同一角色中摘要相同的内容，保留 tar 头、填充、索引和其余数据。传输仍使用原三个文件名，两个差量文件各以一行 JSON 记录待填回的偏移和摘要。

`upload-delta` 按还原后的大小检查 2 GiB 单文件上限和 4 GiB 磁盘余量。网关从当前归档填回数据，核对两个完整归档的 SHA-256 后才写入 `UPLOADED`。传输中途若基线丢失、归档损坏或校验失败，本次上传失败。按失败处理核实状态后，可选 `offline-full` 重新 dispatch。后续发布可用这次成功的完整包作为基线。

本地合成验证中，前后端两包共 387 MiB 镜像内容，假定其中 370 MiB 可复用。含外层 tar 的传输量从 405,831,680 降至 17,858,560 字节，两个归档还原后通过发布程序校验。新版网关已按校验和基线原子安装；经受限部署用户执行 `layers 52355473130-1`，当前成功基线两个归档各返回 7 个可复用 blob。线上节省量取决于实际镜像层命中情况，真实差量发布仍待下一次 Deploy 验收。

## 启用 registry 增量拉取

1. 经现有受信任运维渠道更新 root 管理的工具：先安装并核验新版 `release.py`，再安装并核验新版 `deploy_gateway.py`。旧网关无法接收 registry 的 request-only 包，会在上传阶段拒绝；升级顺序不能颠倒，回退时也必须先恢复网关再恢复发布程序。
2. 验证服务器访问 GHCR 的链路和私有包只读拉取权限。K3s 从 `/etc/rancher/k3s/registries.yaml` 加载 registry 配置，凭据由服务器独立维护。K3s 配置变更及所需服务重启按生产维护流程执行。
3. 在已授权维护操作中，用服务器的 CRI 拉取并检查已知固定 digest，确认 CRI repoDigests、linux/amd64、源码标签、前端 origin、磁盘余量和耗时。当前本地回归使用模拟 CRI，尚未验证生产 GHCR 凭据、链路或真实层缓存命中。
4. Dispatch Deploy 并显式选择 registry。Runner 只上传 request.json，服务器在停写前预拉两个镜像并执行全部候选检查。拉取失败、镜像不匹配或空间不足时保留原业务；失败原因留在私密 operations.log。新镜像可能写入后的恢复仍遵循前述失败处理。
5. 若预拉阶段失败，确认服务最终结果、业务健康与 PENDING_RELEASE 状态后可选择 offline 重新发布。offline 继续支持无 registry 凭据的旧服务器路径。

两种传输模式已实现并在本地回归验证；服务器发布程序与网关于 2026-12-29 完成配套安装，registry 的生产只读认证配置、真实拉取与缓存命中仍待独立验收。继续使用 offline 不需要变更 registry 凭据。公开依据见 [K3s 私有仓库配置](https://docs.k3s.io/installation/private-registry) 与 [Buildx manifest 复制](https://github.com/docker/buildx/blob/master/docs/reference/buildx_imagetools_create.md)。

## 验证与限制

- 2027-01-01 `v5.6.6` Deploy `53075717209` 成功（release_id `53075717209-1`，`elapsed_seconds=57`，阶段耗时 2/6/7/0/7/16/0/11/3/0/0/0 秒），8 个 Deployment 1/1、Pod 0 重启，`alembic_version=v41_review_schedule_mastered_at`，内部 readiness 与公网五项入口 200，Sentry 3.x 初始化成功。此前 Deploy `53068012497` 在 upload 阶段因远端 120 秒无数据触发 `no upload byte progress for 120s` 失败，未发出 start、无 `PENDING_RELEASE`，生产保持 `v5.6.6` 镜像；未做逐功能生产验收、小程序真机验收或恢复演练。
- 2026-12-29 `v5.6.3` Deploy `52506927563` 完成首次生产受控向前恢复接续与新版服务器工具验收：12 个 job 全部成功，服务器侧耗时 63 秒（非停机时长，含完整阶段计时），旧失败 `52486148175-1` 归档证据并接续为 `52506927563-1`；新镜像 readiness、公网入口、timer 与备份均通过，且 `CURRENT_IMAGE_RELEASE` 仅在成功 `record-release` 后更新。
- 2026-12-29 发布链路收口批次通过完整 K3s 回归 393 项、119 个 subtest，无跳过。新增 annotated tag 强制刷新与轻量本地 tag 替换回归、上传子进程忽略 SIGTERM 时的外层超时回收回归，并验证已回收进程不会再次收到进程组信号。Deploy job 现为 180 分钟、上传总时限 60 分钟且外层强杀宽限 15 秒；Actionlint v1.7.12（未启用 ShellCheck）、Ruff lint/format、Python 编译和严格文档链接检查通过。随后由 Deploy `52355473130` 在生产完成验证；服务器配套工具升级已于同日晚些时候独立完成。
- 2026-12-29 已通过 Deploy `52355473130` 发布 tag `v5.6.2`、revision `b6c2e3aaf`。工作流记录 `K3s release succeeded`；公网 API 健康、用户 `/welcome`、Admin `/login` 与 `/welcome` 及 Admin 受保护接口 401 边界均通过。整体 run 约 14 分 58 秒，deploy job 约 6 分 45 秒；服务器仍使用旧工具，仅记录 Actions 侧上传、排队与监控耗时。
- 2026-12-29 深度审查修复批次通过完整 K3s 回归 389 项、119 个 subtest，无跳过。新增真实命令等待期间的 SIGTERM/SIGINT、收尾关闭入口、待处理标记恢复、JSON 写入失败重试/持久化、timer 状态快照及正式标签并发组契约验证。Actionlint（未启用 ShellCheck）、Ruff lint/format、30 个 Python 文件编译和严格文档链接检查通过。服务器工具已独立安装；仍需下一轮生产 Deploy 验收新工具的实际阶段耗时，registry 的 GHCR 联合链路也尚未启用。
- 2026-12-29 清理中断与备份退出确认修复批次通过完整 K3s 回归 370 项、119 个 subtest，无跳过。独立进程真实信号回归覆盖 SIGTERM/SIGINT 与四个触发位置；备份异常回归覆盖停止确认、服务仍激活、排队 Job、停止超时和查询失败；最终记录写入失败记录为 record-release。Actionlint、Ruff、Python 编译和文档链接检查通过。服务器工具已安装并通过只读及短生命周期 systemd notify 检查；真实备份/恢复与完整生产发布链路仍待下一轮 Deploy 验收。
- 2026-12-29 发布失败恢复修复批次通过完整 K3s 回归 354 项、119 个 subtest，无跳过。新增定时器与结果写入同时失败仍保留标记、首次失败阶段保留与白名单过滤、顶层写入失败受控退出、SSH start 强制超时回归。Actionlint、Ruff lint/format、Python 编译与文档检查通过。服务器工具已安装；完整失败恢复与真实耗时仍待下一轮生产 Deploy 验收。
- 2026-12-28 停写边界与上传守护修复批次通过完整 K3s 回归 340 项、119 个 subtest，无跳过。新增维护等待后磁盘下降、定时器恢复成功/失败耗时、计时写入失败仍恢复定时器、上传停滞/确认超时/取消清理回归。使用真实 pv 1.8.5、tar 与本地 SSH 替身完成单文件和三文件传输及确认超时冒烟验证；真实 SSH 上传已由 `v5.6.2` Deploy 验证，新版服务器分阶段计时仍待下一轮 Deploy。
- 2026-12-28 超时/磁盘/日志修复批次通过完整 K3s 回归 327 项、119 个 subtest，无跳过。新增真实 Unix 通知 socket（文件路径及 abstract 地址）和保持输入打开的日志管道测试，覆盖停写前通知、通知失败恢复、三处磁盘不足及运行中状态。配套服务器工具随后已安装；systemd 管理器上的完整两阶段超时与 registry 生产拉取仍待后续验收。
- 2026-12-28 本地提速批次通过完整 K3s 回归 314 项、119 个 subtest，包含 age 加密往返和严格 Kubernetes schema 校验；Actionlint v1.7.12、Ruff lint/format、compileall 与文档链接检查通过。后端三个主清单分组实际 collect-only 分别收集 1024、1009、7734 个用例，就绪边界 70 个、云 OCR 30 个，合计 9867 个。已验证清单覆盖和边界参数，尚未在 GitHub Runner 执行该批分组，生产提速幅度待发布验收。
- 此流程只发布业务镜像。Schema、配置、K3s 升级和数据恢复需独立维护流程。
- 导包和备份占用磁盘，空间不足在停机前拒绝。镜像、操作包、历史 systemd 单元不在本轮自动删除，需按回退策略定期清理。
- CI 使用校验 SHA-256 的 actionlint 验证全部工作流，运行打包、受限 SSH 网关、systemd 状态、候选版本和故障恢复测试。CI、Deploy 和 Publish 的外部 Action 均固定到完整 Git commit SHA。
- 2026-12-28 已通过 GitHub Actions Deploy `52205116984` 发布 tag `v5.6.1`、revision `e2a7a571f`。工作流记录 `K3s release succeeded`；公网 health、用户 `/welcome`、Admin `/login`/`/welcome` 和管理端用户汇总接口均通过发布后检查。单节点 Recreate 期间观察到短暂入口不可达并自动恢复；Deploy 步骤耗时约 76 分钟，工作流日志未提供内部阶段耗时。
- 2026-12-28 已通过 GitHub Actions Deploy `52167904340` 完成首次远程完整构建、受限 SSH 上传和单节点 K3s 生产发布，目标为 tag `v5.6.0`、revision `9ffaa3a63`。发布 run 全阶段成功，生产 8 个 Deployment 就绪，公网健康与官网 3D 浏览器验收通过。

2026-12-27 本地验证：设置 K3S_SCHEMA_DIR 后，完整 K3s 工具测试 244 项、119 个 subtest 通过；Deploy、Publish、CI 三个工作流通过 actionlint v1.7.12；Ruff lint/format 与 diff 空白检查通过。2026-12-28 发布前修正 Deploy 门禁，目标 revision 现复用 CI 的后端静态架构、就绪边界与云 OCR 画像回归套件，K3s 工具继续独立验证；工作流测试 53 项、readiness 69 项与 cloud OCR 30 项本地通过，完整 Deploy run `52167904340` 全绿。

官方依据：[复用工作流](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows)、[工作流语法与 concurrency](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)、[skopeo copy](https://github.com/containers/skopeo/blob/main/docs/skopeo-copy.1.md)、[systemd-run](https://www.freedesktop.org/software/systemd/man/latest/systemd-run.html)。本轮已联网核对这些接口，并只读核对生产 ctr import 参数及维护 service 状态。
