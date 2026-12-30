# Deploy Bugs History — 部署问题与修复记录

> 2026-11-08 自 `docs/project/DEPLOY_PLAN.md` §9 拆分，编号沿用原 §9.x（含原始排列顺序 9.1/9.2/9.5/9.3/9.4）。
> 现行部署操作见 `docs/project/DEPLOY_PLAN.md`；生产发布记录见 `docs/project/DEPLOY_CHANGELOG.md`；产品缺陷史见 `docs/project/BUGS_HISTORY.md`。

---

## 2026-12-30 CI docker-build 使用阿里云 pip 镜像 ReadTimeout

- 现象：CI run `52759623348`（dependabot PR #69）的 `docker-build` 在 `Build app Docker image` 以 `ReadTimeoutError` 失败（`https://mirrors.aliyun.com/pypi/simple/` 读取超时，步骤耗时 4062 秒）；run `52759397334` 的同一 70+ 分钟仍未完成，日志显示下载小 wheel 也要数十秒。
- 根因：`backend/docker/Dockerfile` builder 阶段两处 `pip install` 将 `-i` 硬编码为阿里云镜像，GitHub-hosted runner 访问该镜像慢或超时；CI `docker-build`、Publish 和 Deploy 复用同一后端 Dockerfile 构建路径。
- 修复：Dockerfile 增加 `PIP_INDEX_URL`（默认仍为 `https://mirrors.aliyun.com/pypi/simple/`）、`PIP_TIMEOUT=120`、`PIP_RETRIES=5` 构建 ARG，`requirements.lock` 与 OCR 安装均使用这些 ARG，保留 `--require-hashes`、依赖版本与 TLS 校验；`deploy/docker-compose.prod.yml` 的 `app`/`scheduler`/`worker` 用 `${PIP_INDEX_URL:-https://mirrors.aliyun.com/pypi/simple/}` 传入；`publish-images.yml` 后端 `build_args` 与 CI `backend/.env.ci` 设置 `PIP_INDEX_URL=https://pypi.org/simple/`。本地默认行为不变。
- 验证：`backend/tests/test_deploy_dockerfile_pip_tls.py` 与 `test_deploy_requirements_lock.py` 7 项通过；`deploy/k3s/tests` 全量 446 项通过、5 项跳过（严格 schema 未配置 1 项、本机缺 age 4 项）、119 个 subtest 通过，另用 v1.35.0 严格 Kubernetes schema 单独补跑渲染校验 1 项通过；actionlint v1.7.12 按 CI 固定 SHA-256 校验后通过。本机无 Docker，未能执行 `docker compose config` 或真实镜像构建，改由回归测试解析 Compose 与 `.env.ci` 并核对 `${PIP_INDEX_URL:-...}` 默认/覆盖结果；知识库 `build` 与 `check --strict` 通过（非研究断链 0、锚点失配 0，本地证据缺失仅为既有未入库项）。

---

## 2026-12-29 Deploy 52486148175 候选写作者启动失败（已现场恢复并由 v5.6.3 受控接续收口）

- 现场证据：`actions-52486148175-1/result.json` 为 `failed`，`failed_stage=start-candidate-writers`，`new_writers_started=true`、`recovered=false`；`start-candidate-writers` 耗时 180 秒，`backup-with-writers-stopped` 16 秒已完成。候选 app Pod `0/1`，`require-migrated-data` 曾因缺少 staging `.memograd-migrated` BackOff；补回标记重建后 app 启动，但 `17:59:25 staging.sweep count=1` 再次删除标记，`17:59:27` 起 `/health/ready` 持续 503。
- 根因：readiness 的 Alembic 脚本路径在 `71f729181` 抽离后错误解析到 `/app/app/alembic`；同时 staging 启动清理把迁移哨兵当旧临时文件删除。两项共同使候选 app 无法就绪，发布按“候选可能已写入”策略关闭入口并保留 `PENDING_RELEASE`。
- 恢复：在现有数据卷上补回 `/var/lib/memograd-k3s/staging_data/.memograd-migrated`，对运行中的候选 app 做可逆路径链接使 readiness 返回 200，再手动将 nginx 恢复为 1 副本；未删除 `PENDING_RELEASE`、未运行旧镜像、未恢复迁移前卷、未重发 Deploy。核实结果：8 个 Deployment Available，app/nginx 1/1，域名根 307、www 301、admin 307、api `/health/live` 200、根 `/health/live` 200、`/health` 200；备份定时器 active，磁盘余量 11G。
- 永久修复：`3ed28724f` 修正 readiness 路径为 `../../alembic`，清除 staging 清理对 `.memograd-migrated` 的删除，并补精确回归；178 项相关测试通过。发布前 `CURRENT_IMAGE_RELEASE` 仍指向 v5.6.2 的 `52355473130-1`，候选镜像 `2803928fe` 未形成新成功发布记录；现场缓解不替代正式发布。
- 向前恢复工具：`86dcd27da30c8e86c83a74b81e4c8e1ae8cd0c8b` 为 `release.py` 增加受信任主机侧一次性核准 `--approve-forward-recovery --failed-release <ID> --successor-revision <完整SHA>`。核准与原发布预检都在 `release.lock` 下复核 PENDING、失败 request/result（仅接受 `new_writers_started=true` 且 `failed_stage` 为 `start-candidate-writers`/`restore-public-edge`）、失败结果与请求哈希、实际 8 个 Deployment 的镜像/revision/可用性、公网健康、`alembic_version`，以及失败窗口内成对的 `sealed-*`/`sealed-host-*` 备份（manifest source 与密文 SHA-256 校验）。后继正常 Actions Deploy 在原子 rename 前保留旧 PENDING、approval、request/result 哈希和观测状态到 `.generated/forward-recovery/`，PENDING 替换全程不缺失；approval 只在此次接续时消耗，CURRENT 仍只由真实成功的 `record-release` 更新。网关白名单未新增命令，未核准 PENDING 仍默认拒绝。`e452e9686` 进一步保证：向前恢复期间若后继发布在任何写入前失败，入口会关闭且绝不会自动重启失败的旧候选，新 PENDING 与历史证据保留。
- 验证：`release.py` 相关回归 127 项通过，完整 `deploy/k3s` 回归 444 项通过、5 项跳过；生产只读执行同一 `ROLE_HEALTH_PROBE`（app 容器退出 0），新工具对实际失败发布 `52486148175-1` 的只读复核返回 8 个角色镜像、`v38_notification_channels` 和成对备份 `sealed-20261229T094834Z-fbAGec`/`sealed-host-20261229T094847Z-qlstsci1`，未写 approval、未改标记、未重启或发布。
- 生产收口：`.generated/tools-forward-recovery-20261229T110010Z/` 备份旧工具，root 0600 安装 `release.py`（`2e5feebf…`）；root 0600 的 `FORWARD_RECOVERY_APPROVAL` 一次性绑定 `52486148175-1` 与 `cce2f38636c2d146b92c5ce4dfaa178ac9ee2c9a`。Deploy `52506927563`（2026-12-29 UTC 11:04:24–11:41:17，12 个 job 成功）将旧失败 `52486148175-1` 接续为 `52506927563-1`，旧 PENDING/approval 哈希与 `.generated/forward-recovery/actions-52486148175-1-by-actions-52506927563-1/` 归档一致，活动核准与 PENDING 已消耗，`CURRENT_IMAGE_RELEASE` 仅在新发布成功后指向新 revision；`result.json` 为 `succeeded/complete`。最终镜像 digest：backend `sha256:14a5a56397f9e0e9e69ee723073737dd62ead86270eb3670428d50f5da9d70c9`，frontend `sha256:1b017bbcc7c9af1787027a5d54e136228989ab984ed21cd3659c58e843d87861`。8 个 Deployment 与 Pod Ready、0 重启；新镜像内 `/app/alembic/env.py` 与 staging 哨兵存在、临时 `/app/app/alembic` 已消失，集群内 `/health/ready` 200、`degraded=false`，公网 `/health/live`、`/api/v1/health`、管理登录与欢迎页跟随重定向均 200；备份与证书 timer active、offsite 保持 inactive，停写备份 `sealed-20261229T114035Z-wmZ5AS` 与 `sealed-host-20261229T114048Z-ic1s7knv` 的 COMPLETE/manifest 密文 SHA-256 已核对，未做恢复演练。详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md#2026-12-29--v563-生产事故恢复与受控接续发布cce2f3863--deploy-52506927563)。

---

## 2026-12-29 客户端协议与部署版本错配的复发防范（文档与规范）

既有邮箱、微信及 GitHub 登录记录显示，客户端源码、构建参数、实际包和后端运行配置分别维护，单端测试或健康检查不能证明登录兼容。已证实的 `2026-11-20`/`2026-12-26` 错配与个别仅有通用 422 的待定请求，继续按 [BUGS_HISTORY](BUGS_HISTORY.md) 和[真机记录](../operations/miniapp-device-regressions_2026-12-29.md)保留证据边界。

新增[客户端协议版本与登录发布检查](../operations/client-consent-release.md)作为唯一操作正文，并接入根/前端规范、项目规则、认证与运维入口及文档维护矩阵。要求每次核对目标 SHA、实际包、构建/镜像标签与后端有效配置；协议升级评审旧包兼容、切换及回退；三端登录和受保护页面分别验收。明确 Web 构建时固化、Secret 更新生效条件及服务器预检独立安装边界。本次仅更新文档与规范，未新增自动门禁或执行生产部署。

验证现有回归：发布契约 124 项、后端协议/登录 25 项、小程序 91 项、Web 协议错误处理 8 项通过，共 248 项，无跳过。知识库构建通过；严格检查仍报告 `MINIPROGRAM_REVIEW_CLEANUP_2026-12-28.md` 的两处既有证据断链，新增链接无断链，锚点失配为 0。真实登录与生产配置未在本轮复验。

---

## 2026-12-29 v5.6.3 离线复用镜像层

首次 `v5.6.3` Deploy 的离线包又受慢速传输限制，`upload_release.py` 日志已能确认持续有进度并正确在预算耗尽后停止。为减少后续传输量，Runner 新增 `oci_delta.py`，通过受限网关查询当前成功基线的 OCI blob 摘要，只发未命中部分；网关还原后校验两个完整归档 SHA-256，再允许启动发布。支持 `offline-full` 强制全量以及旧网关自动回退；无法还原时不会写入 `UPLOADED`。

本地 405,831,680 字节合成包在假定 370 MiB 层可复用时生成 17,858,560 字节差量传输，还原归档通过 `release.validate_request`。K3s 回归 439 项、119 个子测试通过，Actionlint、Ruff 和编译通过。生产网关已从与 HEAD 一致的校验和基线原子更新，受限部署用户只读查询 `layers 52355473130-1` 成功，两个归档各返回 7 个可复用 blob；真实差量发布仍待下一次 Deploy 验收。

---

## 2026-12-29 v5.6.3 离线包持续传输仍触发上传超时

首次 [Deploy 52453428796](https://github.com/ly9098-prog/MemoGrad/actions/runs/52453428796) 使用 `v5.6.3`（`71f729181`）的 406,560,435 字节 offline 包。3593.4 秒时 pv 累计 99,086,336 字节，平均 27,574 字节/秒，按此速率传完约需 246 分钟。触发失败的是上传命令的 3600 秒硬限制，清理后共 3605 秒；并未触发 120 秒停滞保护或 180 分钟 job 超时。工作流在 `start` 前退出。慢速链路的具体原因未确认。

本地修复将 deploy job 设为 360 分钟，打包与上传共用 280 分钟，预留 65 分钟发布监控及检出、排队与清理时间。registry 上传仍单独限制在 60 分钟以内。日志增加预计剩余时间、超时预警和超时退出提示，保留无进度终止及进程组回收。详见[发布耗时与优化](../operations/k3s-github-actions.md#发布耗时与优化)。

使用故障样本验证预算、预警和超时不发 `start`，K3s 回归 424 项及 119 个子测试通过，Actionlint、Ruff 和 Python 编译通过。修复尚未推送或生产验证。[重试 52462651609](https://github.com/ly9098-prog/MemoGrad/actions/runs/52462651609) 仍使用旧工作流，不作为本次修复的验收依据。

---

## 2026-12-29 Reliability Gate 小程序体积预算修复

`main@9d6dbb15d` 的 Reliability Gate `52367257304` 在 `admin-build` 阶段失败：`study` 分包为 1540.9 KiB，超过 1536.0 KiB 上限；全包媒体源码为 245.9 KiB，超过 190 KiB 上限。失败来自新增小程序资产和分包代码，并非 YAML 语法或 GitHub Actions 基础设施异常。

提交 `72129ccca6f6d49508d6084ac2872dfebccc5bd8` 将两张公式背景图保持 756×1344 原分辨率并重编码为 WebP，单文件分别由 60,490 和 27,162 字节降至 13,336 和 7,984 字节；同时将 `study` 与 `exam` 中字节级重复且无内部依赖的三个 quiz-runner 纯模块去重到 `miniprogram/utils/quiz-runner/`。未修改体积预算、未跳过构建检查，也未删除功能资产。

修复后 `study` 为 1533.4 KiB、全包媒体源码为 181.2 KiB，完整小程序 Node 回归为 3579 passed、5 skipped，Reliability `admin-build` 本地重放通过。CI `52371142245`、Reliability Gate `52371142257`、CodeQL `52371141312` 均成功。该提交晚于已发布 tag `v5.6.2`（`b6c2e3aaf`），因此不包含在 `v5.6.2` Release 中，也没有为它移动 tag 或重新部署生产。

---

## 2026-12-29 annotated tag 发布与上传超时清理修复

`v5.6.1` 的 Release 自动触发 Publish `52280896309` 在解析 tag 时失败：checkout 已把 annotated tag 解引用成本地对象，随后 `git fetch` 写入同名本地 tag 时因对象形态不同而拒绝覆盖。Deploy 的 tag 解析采用相同写法，也存在同类风险。当前两处均在确认远端不可变 tag 时使用 `--force` 刷新本地 ref，并新增真实 Git 仓库回归：远端为 annotated tag、本地为较轻量 tag 时必须成功解析到同一 commit。

上传守护原先在成功和失败清理路径都会对可能已回收的 PID 发送 `killpg`，存在 PID 复用竞态。当前发送 TERM/SIGKILL 前先检查 `poll()`，回归确认已回收进程不会再次收到进程组信号。外层上传限制设为 60 分钟，强杀宽限设为 15 秒，给上传器内部 5 秒的 TERM 等待和 KILL 回收留出余量；回归使用忽略 SIGTERM 的 SSH 替身确认子进程仍被回收。Deploy job 总时限同步提高到 180 分钟，覆盖最坏打包、上传和监控预算。`v5.6.2` Deploy `52355473130` 与 Release 触发的 Publish `52373586532` 随后均成功解析 annotated tag，确认修复在真实链路生效。

---

## 2026-12-29 深度审查：命令等待中断、收尾失败与标签互斥

真实子进程在发布程序等待 subprocess.run 输出期间发送 SIGTERM/SIGINT，复现 Python 选择器捕获 InterruptedError 后继续执行发布，直到 finally 才失败。当前改为专用 ReleaseInterrupted 异常，并在命令前后和阶段切换前检查中断；恢复清理期间记录信号并继续必要操作，最终失败退出。回归覆盖镜像准备与停写备份期间的真实命令等待，要求中断后不启动候选写入，备份中断须先确认服务停止再恢复旧业务。

原异常边界未覆盖 timer 恢复和 CURRENT_IMAGE_RELEASE 写入，导致发布失败但候选入口仍开放。当前统一失败处理覆盖收尾，候选可能写入后关闭并等待 Nginx Pod 退出，保留待处理标记；标记移除后出现异常时尝试排他重建，防止失败发布失去阻断。入口关闭命令失败仍保留现场，需运维核查。

固定名称 `.tmp` 在 fsync 或 rename 失败后残留，导致后续写入永久 FileExistsError。当前使用唯一 0600 临时文件、异常清理、原子替换/排他硬链接，以及文件和父目录 fsync；排他写入在完整内容持久化前不公开半截 JSON。测试覆盖同步失败、替换失败、重试、旧临时文件共存及已有标记保护。

timer 查询从将所有非零 is-active 当作未运行，改为成功的 systemctl show 及明确字段校验；先核对全部 timer，再持久化 timer-state.json 中的初始状态和活跃列表，之后才暂停。状态查询失败、字段缺失和排队/过渡状态均在停写前拒绝。

Deploy promote 与独立 Publish 的正式镜像写入共用按 package 的 job 并发组，候选构建保留 run/attempt 独立组。历史版本 Deploy 只更新精确版本和 SHA，不改写主次版本与 latest 浮动标签。独立 Publish 保留原有显式发布渠道策略。`v5.6.2` Deploy `52355473130` 已验证三组并存门禁、候选镜像构建、按 digest 提升、离线发布和 Actions 计时；Release Publish `52373586532` 已成功发布正式版本与 `latest`。同一镜像仓库的强制并发争用尚未压测，新版服务器工具也尚未完成一轮完整生产停写发布。

---

## 2026-12-29 清理中断、备份退出确认与最终记录阶段修复

清理 probe 或写入定时器计时时捕获普通异常，原 SIGTERM/SIGINT 处理器抛出的 InterruptedError 可能被吞掉，流程继续提交成功。当前处理器在抛异常前记录持续中断标志和首次失败阶段。清理恢复流程结束后再次检查标志，终止请求统一以失败退出并保留 PENDING_RELEASE。回归在独立 Python 子进程中发送真实 SIGTERM、SIGINT，覆盖 probe 清理、定时器结果写入、定时器命令与备份启动阶段。

发布等待备份的 900 秒超时只结束 systemctl 客户端，systemd 独立运行的备份可能继续执行。当前在备份启动、等待失败或中断后请求停止服务，并核对 ActiveState 为 inactive/failed 且 Job 为空或 0，再允许恢复旧业务。停止请求超时、查询失败、服务仍激活或存在排队 Job 时，业务和入口维持停写，维护 timer 维持暂停，保留标记供人工处理。停止和状态查询分别受 60 秒、30 秒限制。

最终 CURRENT_IMAGE_RELEASE 写入从定时器恢复阶段拆出，使用 record-release 阶段并同步公开白名单，写入失败可独立归因。配套服务器工具已于 2026-12-29 安装并通过只读预检与短生命周期 systemd notify 验证；record-release 及完整恢复链路仍待下一次生产 Deploy 验收。

---

## 2026-12-29 发布失败标记、首次失败阶段与启动超时修复

旧异常路径在恢复维护定时器之前清除 PENDING_RELEASE，若定时器恢复与结果写入同时失败，重新创建标记的代码无法执行。当前整个清理过程保留原标记，只有原业务仍安全、定时器恢复完毕、最终失败结果成功落盘才清除。定时器失败或持久化失败均保留标记，阻止下一次发布。顶层结果写入失败采用受控退出，公开日志只保留固定诊断。

清理阶段会改变当前 stage，为保留根因新增可选 failed_stage，在首次失败时固定，之后的清理、定时器次生故障和结果重写均保持首次值。服务端网关及 Actions 只接收白名单阶段，同时兼容旧版结果。回归覆盖 Schema、镜像准备、维护等待的原始阶段以及定时器次生故障。

SSH start 请求增加 timeout 30 秒和 5 秒终止宽限。SSH 保持连接但远端命令未结束时也可按时退出。由于服务器可能已创建独立服务，错误信息明确要求重试前核查服务状态。回归使用忽略 TERM 的 SSH 替身验证强制终止；新版网关已在生产通过查询与非法命令拒绝检查，真实 start 超时分支及新版服务器的完整阶段耗时仍待下一次生产 Deploy 验收。

---

## 2026-12-28 停写前复检、上传停滞与定时器计时修复

复审在本地模拟了维护任务等待期间磁盘由 12 GiB 降至 3 GiB，旧流程仍继续停写。当前在等待结束、停止 Nginx 前再次检查至少 4 GiB 余量，检查失败时恢复定时器并在停写前退出。offline 与 registry 两种方式共用该边界。

SSH 保活只确认连接响应，无法判断发布包是否继续传输。Runner 新增 upload_release.py，读取 pv 每秒输出的字节计数，连续 120 秒没有增长即终止上传，也覆盖包已发送但服务器迟迟没有确认的情况。进度立即输出并每 15 秒刷新，失败和取消会终止并回收 tar、pv、SSH 进程组。回归发现 InterruptedError 会被选择器当作系统中断吞掉，取消处理改用 KeyboardInterrupt 后执行统一清理。测试覆盖持续传输超过停滞阈值、重复计数、阻塞传输、阻塞确认、子进程错误与取消。

定时器恢复此前计入 restore-public-edge，失败时才切换阶段，导致耗时归属错误。当前在恢复前进入 restore-maintenance-timers，分别统计成功与失败耗时。计时结果写入失败时仍继续尝试恢复定时器。v5.6.2 Deploy `52355473130` 已确认 Actions 侧上传 290 秒、排队 2 秒、监控 66 秒且整体部署约 14 分 58 秒；当时服务器仍是旧工具，因此服务端分阶段耗时要待下一次 Deploy 验收。

---

## 2026-12-28 镜像准备超时、磁盘预算与上传日志缓冲修复

旧网关为整个发布设置 30 分钟 oneshot 超时。新增 registry 拉取最多消耗两个 9 分钟窗口，可能挤占停写备份和重启阶段的时间。发布服务现使用 Type=notify，准备阶段最多 30 分钟，镜像与 Schema 检查、维护任务等待完成后，由主进程在停写前发送 READY=1，再开始独立的 30 分钟维护预算。通知失败会在停写前退出并恢复 timer。Actions 监控调整为 65 分钟，deploy job 时限调整为 150 分钟。

registry 请求没有 OCI 归档，旧空间公式只得到 4 GiB 余量。当前为每个镜像预留固定 4 GiB 下载/解压估算预算，另保留 4 GiB 备份/运行余量。首次预检要求至少 12 GiB，每次拉取前按剩余镜像数重新检查，完成后再次检查 4 GiB 余量。该估算尚未根据真实镜像大小或缓存层调整。

上传进度中的 tr 与 sed 在管道下缓冲输出，导致 pv 已产生记录但 Actions 长时间不可见。使用 stdbuf -o0 与 sed -u 修复，并以保持输入打开的真实子进程测试验证即时输出。回归同时覆盖通知 socket、通知失败恢复、空间不足在首次拉取前/两次拉取间/准备后阻断，以及 active/running 不被误判为发布成功。新版服务器工具已完成安装；其两阶段超时、磁盘复检与真实服务端上传时机仍待下一次生产 Deploy 验收。

---

## 2026-12-28 发布并行与标签门禁修复

Deploy 优化草稿将镜像构建与测试并行后，复用的 Publish 工作流仍在构建时更新正式版本、主次版本及 SHA 标签。某组测试失败时，服务器发布虽被阻断，仓库标签却可能提前改变。

当前实现使用 run/attempt 独立候选标签。三个回归分组与独立工具测试全部成功后，promote 核对已固定的 Git tag、revision、version、source 和构建 origin，再按 digest 复制 manifest/index。镜像复用通过相同标签核验取得 digest，发布门禁继续执行。分组测试自动分配源 revision 的 CI 清单，保留精确 node ID 和独立边界参数。

相关契约由 `deploy/k3s/tests/test_workflow.py`、`test_regression.py`、`test_release_images.py` 覆盖，包括漏项、缺失文件、非法参数、registry 错误回退、错误标签阻断、digest 一致和旧网关兼容。registry 模式另覆盖 request-only 上传边界、不可变引用和停机前拉取失败。后续 `v5.6.2` Deploy `52355473130` 已按该门禁完成生产发布：整次运行约 14 分 58 秒、deploy job 约 6 分 45 秒，三组后端回归中最慢的 api 分片约 6 分 57 秒；默认 `offline` 路径得到真实链路验证，`registry` 模式仍待生产验收。

---

## 9. 2026-08-15/16 部署问题与修复记录

> 本节记录本次全量部署过程中发现并修复的生产问题，供后续部署参考。

### 9.1 生产 Redis 任务队列无消费者（worker 服务缺失）— 重大

**现象：** 任务健康监控持续报 `ANSWER_PROJECTION_BACKLOG` + `QUEUE_STALLED`；practice_records 多条无 `answer_behaviors` 投影回执，对账器每小时重建修复任务但无人执行。

**根因：** 生产 compose 只有 web + scheduler，**没有 `worker` 服务**。`run_dispatcher_v2`（Redis `taskq:v2:*` 唯一消费方）仅在 `PROCESS_ROLE=worker` 时启动；scheduler 的 outbox dispatcher 只负责把 outbox 发布到 Redis，不消费。因此掌握度/Leitner/自适应/推荐反馈等派生状态从未更新。

**修复：** `deploy/docker-compose.prod.yml` 新增 `worker` 服务（与 scheduler 同镜像，`python -m app.worker_main`，mem_limit 384m，挂 `exports_data` 卷）。

**验证：** worker 启动后 `v2 Dispatcher started`，投影积压清零，健康监控 `Async task health recovered`。

> ⚠️ **`deploy.sh update-all` 只重建 app+scheduler+admin，不覆盖 worker。** worker 需单独执行：
> ```bash
> docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml build worker
> docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml up -d --no-deps worker
> ```

### 9.2 worker 服务生产校验要点（启动被拦截的坑）

worker 启动经过两道校验，缺一不可：

| 校验 | 要求 | 坑 |
|------|------|-----|
| `production_config_validator` | `OCR_USE_GPU` 必须显式 `false`（对所有角色强制，config 默认 True） | 漏配即拒绝启动 |
| 同上 | `EXPORT_DIR` 目录可写 | 必须显式 `EXPORT_DIR=<deploy-root>/exports` 且挂 `exports_data` 卷（首次挂载继承镜像 chown 的 app:app）；漏配会按相对路径 `var/exports` 创建失败 |
| `OcrRuntimeConfig`（`_init_worker_dependencies` 无条件调用 `get_runtime_config()`） | `OCR_EXECUTION_BACKEND=disabled` 时无需 remote token | 若为 `paddlex_http` 且 production，强制要求 `remote_auth_token` |

**OCR 配置原则：** 服务器 OCR 仅由 **web 进程经外部 API**（PaddleOCR-VL aistudio，paddlex_http）完成，worker 不承载 OCR。因此 worker 环境硬编码：

```yaml
OCR_USE_GPU: ${OCR_USE_GPU:-false}
OCR_EXECUTION_BACKEND: "disabled"
```

> ⚠️ `OCR_EXECUTION_BACKEND` 必须**硬编码 `disabled`**，不可写 `${OCR_EXECUTION_BACKEND:-disabled}`——服务器 `.env` 的 `paddlex_http` 会覆盖变量默认值，导致 worker 再次因缺 `remote_auth_token` 拒绝启动。

### 9.5 函数图像真机渲染慢优化（2026-09-20）

**现象：** 管理端上传的函数图像在miniprogram函数图像列表页（`subpackages/formulas/library`）与速记卡阅读页（`subpackages/formulas/reader`）真机渲染明显缓慢，列表滚动时图像逐张长时间空白。

**根因（按影响排序）：**
1. **上传主图未压缩**：`formula_graph_asset_service` 曾按原图存储（最大 8000×8000、10MB），PNG 无损未优化；生成型图像固定 1600×1000 PNG。真机经 HTTPS 拉取数 MB 图像耗时数秒。
2. **列表页加载大图**：`graphPreviewUrl` 优先取 `graphImageUrl`（全尺寸主图），而列表卡片显示区仅 360rpx 高。
3. **阅读页无渐进加载**：仅挂大图 URL，慢网络下长时间空白。

**修复：**
- 后端上传路径（`backend/app/services/formula_graph_asset_service.py`）：主图统一缩放至长边 ≤1600（`MAX_STORED_DIMENSION`）并 PNG `optimize` 重编码；缩略图同样 `optimize`。仅影响新上传。
- 存量回填（`backend/scripts/backfill_formula_graph_image_size.py`，`--dry-run`/`--apply`）：本地存储（`STORAGE_BACKEND=local`）的就地重压缩，同对象键覆写并更新 DB 宽高/大小；外部对象存储 URL 自动跳过。服务器执行：
  ```bash
  cd <deploy-root>/backend
  docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml exec app \
    python scripts/backfill_formula_graph_image_size.py --dry-run   # 先预览
  # 确认后再 --apply
  ```
- 小程序列表页：`graphPreviewUrl` 改为 `resolveGraphPreviewUrl()`（缩略图优先，无缩略图回退主图），逻辑收敛在 `subpackages/formulas/utils/formula-graph.js`。
- 小程序阅读页：`formula-card` 组件渐进加载——先显示缩略图，页内隐藏 preloader `<image>` 预载主图，`bindload` 后切换为主图；主图失败时保留缩略图。状态机 `computeDisplayGraphUrl()` 与列表页共用。
- 小程序阅读页图像显示比例（同日补充修复）：`.fc-graph-image` 曾带历史遗留的 `transform: scale(1.12)`（整体放大 12% 并被 `overflow:hidden` 裁边），且主图用 `widthFix` 按自然比例撑高，加载完成后区块突然变高。现改为**固定宽高比视口**：`fc-graph-viewport` 用内联 `padding-bottom:{{graphViewportRatio}}%` 钉住高度（比例取 `graph_asset.width/height`，钳制 25%–125%，缺元数据回退 75% 即 4:3），图像统一 `aspectFit` 填充（`computeGraphViewportRatio()` 位于 `formula-graph.js`）。缩略图→主图切换零布局跳动，异常长图在视口内 letterbox 显示而非拉伸卡片。
- nginx `/static/formulas/` 已有 `expires 30d; Cache-Control public, immutable`（URL 含内容寻址段），压缩后字节数下降直接减少真机首屏流量；无需改动。

**持久化：** `deploy/docker-compose.prod.yml` 中 app、scheduler、worker 都挂载命名卷 `formulas_data:/app/static/formulas`。运行期上传写在卷内 `graphs/{id}/uploaded`，容器重建不丢图。空卷首次挂载会带入镜像里已有的公式静态文件。

**AI 预热题图：** `prewarm_analysis` 在 worker 中运行，必须与 app 共享 `question_assets_data` 卷；app 与 worker 共同挂载 `/app/static/question-assets`（生产启动校验要求该目录可写）。否则 worker 无法从本地读取运行期上传的题图，在远程抓取不可用时会将有题图的题目误判为 `vision_input_missing`。仅修改 Compose 文件不会更新运行中的容器；应用时需单独重建 worker 容器（不删除卷），并按需手动重试已经进入死信队列的任务。

**2026-11-06 共享 AI 健康与预热重试修复（后端已发布，客户端与真实任务待复验）：** 旧版成功标识仅 30 秒有效，过期后的 `checking` 与实际服务故障均返回不可重试的 `ai_service_unavailable`，预热 worker 将尝试预算缩为 1 并立即死信，手动重试继续继承此预算。新逻辑共享成功状态 30 分钟、5 分钟后按需后台刷新且保留有效入口；实际成功续期，失败按类型冷却，配置指纹继续隔离。检查中、暂时故障与状态存储不可用沿现有队列有界退避，管理员重试历史可用性死信时恢复至少 3 次尝试。app 与 worker 已配套更新，真实连接探测和跨容器共享 Redis 状态通过，详见 `docs/project/DEPLOY_CHANGELOG.md` §0.2；未重放历史死信或验证真实题目预热。后续从后台审计入口逐条重试，观察原因和最终缓存，不能把点击重试当成成功。

**回填脚本提交注意：** `.gitignore` 第 98 行忽略 `backend/scripts/`，该目录既有脚本均为 `git add -f` 跟踪；新脚本需同样 `git add -f backend/scripts/backfill_formula_graph_image_size.py`。

**暂存目录：** `WORKER_SCRATCH_DIR=/tmp/scratch` 用容器 1777 `/tmp` 临时区即可，**不要挂命名卷**（命名卷 root 属主，非 root 的 app 用户不可写）。

### 9.3 `ai_service.py` `analyze_error` 的 `model_name` 未定义 bug

**现象：** worker 的 prewarm 任务（以及同步 `/api/v1/ai` 错因解析）全部失败，日志 `NameError: name 'model_name' is not defined`。

**根因：** `result.get("model", model_name or "")` 的默认值会先于 `.get` 求值，而 `model_name` 从未定义，导致任何成功到达该行的 AI 解析都抛 NameError。

**修复：** 两处（`_meta` 与返回响应）改为 `result.get("model", "")`。`chat_with_db_model` 返回始终含 `model` 键，默认值不会触发。

### 9.4 容器时区与北京时间时差

**现象：** 容器日志时间比北京时间慢 8 小时。

**根因：** 服务器系统时区是 `Asia/Beijing`（正确），但 Docker 容器默认 UTC（TZ 为空）。

**修复：** compose 给 app/scheduler/worker/admin 设 `TZ: Asia/Shanghai`。**安全性**：DB 时间戳一律 `utcnow()`（显式 UTC，不受进程 TZ 影响）；APScheduler 显式 `AsyncIOScheduler(timezone="UTC")` 调度不变；产品时区（study_day/pomodoro）用显式 UTC+8 换算。裸 `datetime.now()` 仅用于 ID 后缀/瞬时 Redis 状态/时长差，无入库污染。

> admin 镜像缺 tzdata，容器内 OS `date` 仍显示 UTC；但 Node 进程尊重 `TZ`，SSR 显示北京时间正确，无需处理。

---

---

## 相关链接

- [[docs/project/DEPLOY_PLAN.md|DEPLOY_PLAN]] — 部署架构、流程与环境变量（现行操作）
- [[docs/project/DEPLOY_CHANGELOG.md|DEPLOY_CHANGELOG]] — 生产发布与部署变更记录
- [[docs/project/BUGS_HISTORY.md|BUGS_HISTORY]] — 产品缺陷历史归档
- [[docs/project/CHANGELOG.md|CHANGELOG]] — 项目变更记录
- [[docs/INDEX.md|INDEX]] — 文档总索引
