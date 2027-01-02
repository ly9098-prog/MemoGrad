# Deploy Changelog — 生产发布与部署变更记录

> 2026-11-08 自 `docs/project/DEPLOY_PLAN.md` 拆分（原 §0.1–0.3、§6–§8），章节编号沿用原文件，外部引用按号检索仍有效。
> 现行部署架构、流程与环境变量见 `docs/project/DEPLOY_PLAN.md`；部署问题与修复记录见 `docs/project/DEPLOY_BUGS_HISTORY.md`。
> 2026-10-23 变更：移除原 §9.6/§9.7 两条生产补录番茄钟记录（一次性运维操作，留痕移至 docs/project/CHANGELOG.md）。

---

## 2027-01-02 — #85 配置层落地：Nginx 内部前缀限流与 forwarded_allow_ips（维护窗口，镜像未变）

- **授权与范围**：按 owner 指令“更新生产清单，让 #85 的 nginx 限流和 forwarded_allow_ips 生效”执行，对应 `v5.6.7` 条目列出的待授权项。只更新生产 `deploy/k3s/render.py`、`deploy/k3s/hardening.py`、`deploy/nginx/nginx.conf.template` 三份工具文件、私密 `security.json`，以及 K3s 的 `nginx-template` ConfigMap 与 `app`/`nginx` 两个 Deployment 的相应字段；不换镜像、不改 tag、不重新 dispatch Deploy、不执行数据库迁移，未改 PostgreSQL/Redis/PVC 与 Secret 的数据值。
- **变更前只读核对**：服务器 `render.py`（`e8bcd759…`）与 nginx 模板（`0d88c3ac…`）仍是 #85 之前版本，`forwarded_allow_ips`、`internal_worker` 计数均为 0；线上 app `--forwarded-allow-ips=*`；线上 ConfigMap 模板 666 行，无 `/api/internal/` 专属限流与 Admin 404；无 `PENDING_RELEASE`，无在途 `release.py`/`deploy_gateway.py` 进程；`ACTIVE` 仍为 `cutover-20261227-RfLZCI`；8 个 Deployment 均 1/1，公网五项入口 200。
- **工具安装**：从仓库安装三份已审查文件，`render.py` SHA-256 `ddc947268b84acca35a232a7d1215c47e59dfbfacbd57afab9d012ce352b727c`、`hardening.py` `413fb07fd25bda74fc1f58b1c50b220afdab9cdb7030a7e1566564e663e960c7`、`nginx.conf.template` `2d315dcf1e8d73d93a48960d4ad7deb81342ba13b5948da9bb723d1fe181bba7`，权限与属主沿用 `0644 root:root`；旧文件全部保留在回滚目录。
- **私密信任列表**：`security.json` 增加 `forwarded_allow_ips` 后原子替换，仍为 `0600 root:root`（SHA-256 `5a09add67be54510911be0e6eb2c09492005c9e7fa0a769fb57f105b61c4069d`），取值为 `127.0.0.1/32,172.16.0.0/12,10.42.0.0/16,10.43.0.0/16,10.1.0.13/32`；节点 `memograd-1` 的 `10.1.0.13` 是 edge `hostNetwork` 经 ClusterIP 直连 app 的对端地址，其余为渲染器默认网段。既有数据库、Redis 与预检凭据未改动。
- **重新渲染**：以 `ACTIVE` 的 `compose-manual.json` 与 `inventory-k3s.json` 为基线，沿用本次发布镜像 backend `63a0c933…`、frontend `452f6abc…` 与 `--node-name memograd-1`，渲染到新的私有目录（`0700 root:root`）。渲染出的 11 个 Secret 与线上键值逐一相同，未发生凭据轮换；`10-storage.json`、`25-network.json`、`30-data.json`、`60-migrate.json` 未应用。
- **上线前验证**：把候选模板投到现有 nginx Pod 的临时目录，替换 `${PRODUCTION_DOMAIN}`、`${PRODUCTION_CERT_NAME}`、`${AI_PROXY_READ_TIMEOUT_SEC}` 三个变量后以临时 `nginx.conf` 执行 `nginx -t`，除既有 `listen ... http2` 弃用告警外语法通过；确认 `limit_req_zone ... zone=internal_worker ... rate=60r/m` 与三处 `location ^~ /api/internal/` 就位。
- **应用与滚动**：`kubectl apply` 更新 `nginx-template` ConfigMap（模板由 666 行增至 732 行、26,117 字符，`internal_worker` 出现 3 次），并把 `nginx` Pod 模板注解 `memograd.io/config-sha256` 由 `e1b171ef…` 改为 `5e53f695…` 触发 `Recreate`（`nginx-5df87c888d-84949` → `nginx-7d8f9d8f85-cgbqx`）；随后仅替换 `app` 容器 `command` 中的 `--forwarded-allow-ips`，`app` 由 `app-775d5889b4-zqpqd` 滚动到 `app-f8bcd5987-dhkcj`。两个 Deployment 的镜像 digest、`memograd.io/security-sha256` 与 `source-revision=1560a2167` 均未变。
- **模板补齐项**：仓库模板还含 `location = /` 的 apex→`/welcome`、admin→`/dashboard` 307 规则，线上旧 ConfigMap 缺这两段；本次一并带入，实测根路径行为与变更前一致（apex 307 `/welcome`、admin 307 `/dashboard`）。
- **部署后验收**：8 个 Deployment 均 1/1 且 `generation=observedGeneration`，8 个 Pod Running，`app`/`nginx` 重启 0；集群内 `/health/ready`（带生产 Host）200 `{"status":"ok","degraded":false}`；公网 `api`/apex 的 `/health/live`、`/api/v1/health`、Admin `/login`、`/welcome` 均 200；`app` 与 `nginx` 近 10 分钟日志无 traceback/critical/fatal，无 `[emerg]`/`[alert]`。
- **限流与暴露面实测**：`admin.xzshub.top/api/internal/__probe` 返回 404（Nginx 直接拒绝）；apex 80 次并发探测为 63×404 + 17×429，`api.xzshub.top` 同规模为 4×404 + 76×429，`internal_worker` 60r/m 生效；同期 `api.xzshub.top/api/v1/health` 40 次并发与限流后复测全部 200，通用 `/api/` 桶未受影响；`POST /api/internal/ocr-worker/jobs/claim` 在 apex 与 `api.` 返回 401、在 admin 返回 404，说明该前缀已代理到后端鉴权而非被入口误杀。
- **客户端地址透传**：外网请求在 app 访问日志中记录真实客户端地址（如 `171.39.76.105`），未塌缩成节点地址；从节点本机伪造 `X-Forwarded-For: 1.2.3.4` 的请求仍记为 `101.33.231.186`，伪造头未被信任，收紧后的信任列表覆盖真实链路。
- **备份与回滚**：变更前的 `cm-nginx-template.json`（`123b369a…`）、`deploy-app.json`（`8cbcdcbe…`）、`deploy-nginx.json`（`5320067e…`）与 `security.json`（`a66dce37…`）、`render.py`（`e8bcd759…`）、`nginx.conf.template`（`0d88c3ac…`）原始副本存放在服务器私有目录 `.generated/config-refresh-20270102T1150Z-cfg/rollback/`（目录 `0700 root:root`）；渲染产物、候选模板与变更前后 nginx 生成配置同目录留档，回滚即恢复两份 Deployment 字段与 ConfigMap 原文后重新滚动。
- **未生效与边界**：`30-data.json` 未应用，Redis Deployment 的 `args` 仍为线上原值（保留 `redis-server` 前缀）。这与渲染器输出的写法（`args` 以 `--appendonly` 开头）在镜像 entrypoint 层等价，不是缺陷：镜像 `/usr/local/bin/docker-entrypoint.sh` 在首个参数以 `-` 开头时执行 `set -- redis-server "$@"`，实测容器 PID 1 为 `redis-server *:6379`，`--aclfile` 也由 `configure_redis()` 追加；未应用该清单只是避免 `Recreate` 策略下为纯文本漂移重启 Redis、重载 AOF，后续若因换镜像或改 `maxmemory` 需要动 Redis 时再一并应用即可；网络策略与存储清单未动；nginx 容器日志未检索到 `limit_req` 告警行，限流以 429 响应码为证据，错误日志目标/级别待确认；未做逐功能生产验收、小程序真机验收或恢复演练，offsite 备份仍按配置 inactive。

## 2027-01-02 — v5.6.7 生产发布（1560a2167 / Deploy 53244973429）

- **授权、版本与门禁**：按 owner 指令“更新部署”执行。目标 tag `v5.6.7` 的 annotated tag object 为 `0c2963ad4bc35f5ac786f1294a02ece7d4d427cc`，指向 revision `1560a2167336a568d938bca1754e973a76f874eb`（当时 `origin/main` HEAD）；该提交上三项门禁全部 success：CI `53243461055`、Reliability Gate `53243461022`、CodeQL `53243460599`。发布范围为纯应用镜像，无 Alembic 迁移（`v5.6.6..v5.6.7` 在 `backend/alembic/versions/` 下无新增文件），生产库保持 `v41_review_schedule_mastered_at`。
- **内容范围**：`#83` legacy v1 指标重复计数修复并桥接 scheduler 队列指标（`313190055`）；`#85` 加固 Redis 队列、管理端审计与内部 Worker 暴露面（`bc50a181f`）；`#84` 欢迎页第四幕/热点/透明顶栏可读性修复与 CI 浏览器回归（`1560a2167` 合并提交）；以及依赖升级 PR `#72`–`#82` 与 `#75`（apscheduler 3.10.4→3.11.4）。
- **Deploy 运行**：Deploy run `53244973429`（`main`、`workflow_dispatch`、`image_transport=offline`）于 2027-01-02T03:56:28Z 触发、07:30:50Z 完成，12 个 job 全部 success。release_id 为 `53244973429-1`；`result.json` 为 `status=succeeded`、`stage=complete`、`new_writers_started=true`、`recovered=false`、`elapsed_seconds=65`。阶段耗时（秒）：preflight 2、import-and-verify-images 14、server-dry-run-and-schema-check 7、pause-maintenance-timers 0、stop-edge-and-writers 7、backup-with-writers-stopped 16、apply-candidate-deployments 0、start-candidate-writers 12、restore-public-edge 3、restore-maintenance-timers 0、record-release 0、complete 0。
- **归档与受保护发布结果**：发布归档 SHA-256 为 backend `9508f984fd72a4eaaa26ca2cce699e09980f85141898c7f7f1f5e468e82a7731`、frontend `fae504e46417f5613288cc3a0e900a3804359fe741bc1227dcb5d85323625617`；无 `PENDING_RELEASE`，`CURRENT_IMAGE_RELEASE` 指向 `actions-53244973429-1` 与 revision `1560a2167`。
- **运行镜像**：backend `ghcr.io/ly9098-prog/postgraduate-exam-ai-backend@sha256:63a0c93362582f2118644283313f14f4345ee973b524a4c8e60d9760e830a599`（`app`/`worker`/`scheduler`），frontend `ghcr.io/ly9098-prog/postgraduate-exam-ai-admin@sha256:452f6abc12b05e9ac463366aa942eb252ae302fcdc893e5e1d1bcb50f477ebb9`（`admin`/`web`）；`request.json`、`CURRENT_IMAGE_RELEASE` 与 8 个 Deployment 实测 digest 三者一致。app Deployment 的 `memograd.io/source-revision` 注解为 `1560a2167336a568d938bca1754e973a76f874eb`。
- **部署后验收**：8 个 Deployment 均 1/1；应用 Pod（`admin`/`app`/`nginx`/`scheduler`/`web`/`worker`）均 Running 且 0 重启，`postgres`、`redis` 为原 Pod 未替换；集群内 `/health/ready`（带 `Host: api.xzshub.top`）返回 200 `{"status":"ok","degraded":false}`；`alembic_version` 仍为 `v41_review_schedule_mastered_at`，本次无 Schema 变更；宿主机 `/var/lib/memograd-k3s/staging_data/.memograd-migrated` 为 `root:root` 0444 且存在，容器内 `/app/staging/.memograd-migrated` 与 `/app/alembic/env.py` 存在；公网 `https://api.xzshub.top/health/live`、`https://xzshub.top/health/live`、`https://xzshub.top/api/v1/health`、`https://admin.xzshub.top/login`、`https://xzshub.top/welcome` 均 200；app 启动日志为 `Sentry initialized: env=production, traces_sample_rate=0.1, profile_session_sample_rate=0.05`，`Sentry init failed` 计数为 0。
- **定时器与停写备份**：`memograd-backup.timer` active、`certbot-renew.timer` active、`memograd-backup-offsite.timer` inactive（按配置）；本次暂停并恢复的正是 backup 与 certbot 两个 timer（见 `actions-53244973429-1/timer-state.json`）。停写备份为数据库 `sealed-20270102T073001Z-2Xd3RA`（`backup.tar.age` SHA-256 `48361e4b18e896bfeff81dd5d4c6ee5d92ebe1a11f7fa486ecbe27a76ee92e3b`，`postgres.dump` 36,117,401 字节）与主机快照 `sealed-host-20270102T073014Z-44rcqm6f`（`backup.tar.age` SHA-256 `160d5c26448da80a722b423c77327933d7e17732d77e3d0190bdc50f556347c1`，`state.db` 11,112,448 字节），两者均有 `COMPLETE` 标记。根盘 40G 中已用 19G、可用 22G（46%）。
- **已知边界**：`#85` 还改动了 `deploy/k3s/render.py`（Redis 改为固定启动参数、渲染 Secret 去掉仅供旧 Compose ACL 入口使用的 Redis 凭据变量）、`deploy/nginx/nginx.conf.template`（`/api/internal/` 独立 `limit_req` 60r/m、Admin 主机对该前缀返回 404）以及新增的 `forwarded_allow_ips` 安全配置项；这些属于清单/配置层变更，普通镜像 Deploy 只替换镜像、不调用 render，因此本次发布未使其生效，线上 app 的 `--forwarded-allow-ips` 仍为 `*`，`/api/internal/` 限流与 Admin 404 也尚未生效。未做逐功能生产验收、小程序真机验收或恢复演练；offsite 备份仍按配置 inactive。

> 后续更正（2027-01-02）：上述未生效的配置层变更已由同日维护窗口落地，`--forwarded-allow-ips` 已收紧、`/api/internal/` 60r/m 限流与 Admin 404 已生效，镜像与 tag 未变；操作与验收见本页顶部“#85 配置层落地”条目。

## 2027-01-02 — 清理旧 Docker/containerd 回退资料（单节点 75% 降至 42%）

- **授权与范围**：owner 明确答复“放弃旧 Docker 回退资料，Deploy 重新上传”，据此执行 2027-01-01 条目列出的待授权项；仅清理主机上的旧 Compose Docker 运行时数据，不改代码、K8s 清单、镜像或 tag，不部署，不重启 Pod 或节点，未动数据库与持久卷。生产拓扑为单节点 K3s（节点 `memograd-1`，`v1.37.4+k3s1`，SQLite + 内置 containerd），当前版本 `v5.6.6`，revision `f2029fecaea75e5f975715dfacf3062d691e3fd8`，Deploy `53075717209`。
- **删除前只读校对**：`docker.service`、`docker.socket`、`containerd.service` 均为 inactive 且 `enabled=disabled`；无 `dockerd`、`docker-containerd` 或引用 `/var/lib/docker` 的进程；无指向这两个目录的挂载点，也无进程持有其中文件的 fd；`/etc/systemd/system`、`/etc/cron.d`、`/etc/crontab`、`/usr/lib/systemd/system` 中无引用这两个路径的单元；9 个 PVC 对应的 PV 均为 `spec.local.path=/var/lib/memograd-k3s/*`，与旧 Docker 目录无关，删除不影响 K3s 持久卷。
- **删除对象**：`rm -rf /var/lib/docker`（约 2.5G：9 个容器目录、17 个卷，含 `deploy_pgdata`、`deploy_pgdata_prod`、`deploy_redisdata_prod`、`deploy_nginx_config`、`deploy_nginx_logs`、`deploy_staging_data`、`deploy_worker_scratch_data`、`buildx_buildkit_pa-rounded-bounded0_state`、`metadata.db` 等）与 `/var/lib/containerd`（约 11G，moby 命名空间，262 个 overlayfs 快照）。两者均为 2026-12-27 迁移前的旧 Compose Docker 运行时数据。
- **删除前后根分区**：删除前 `/dev/vda1` 共 42,881,495,040 B、已用 31,752,867,840 B、可用 11,128,627,200 B、使用率 75%；删除后已用 17,762,619,392 B、可用 25,118,875,648 B、使用率 42%；本次净释放 13,990,248,448 B（约 13.0 GiB），两个目录均已不存在。
- **验收**：服务器 `ops.sh health https://api.xzshub.top` 返回 All 8 Deployments are Available with active replicas 且 HTTPS health/live 返回 200；节点 MemoryPressure/DiskPressure/PIDPressure 均为 False、Ready 为 True；8 个 Pod 均 1/1 Running、重启次数均为 0（postgres/redis 5 天，其余 14 小时）；9 个 PVC 均 Bound；应用容器内 `/health/live` 返回 200、`/health/ready` 返回 200 `{"status":"ok","degraded":false}`；PostgreSQL `pg_isready` 接受连接；Redis 日志 5 分钟内 0 条 error/fatal/warning；app 与 worker 近 10 分钟日志 0 条 error/traceback；`memograd-backup.timer` 与 `certbot-renew.timer` 均 active。
- **后果与边界**：删除后不再具备回退到 2026-12-27 迁移前 Compose 运行时（旧容器、旧镜像层、旧命名卷）的能力；K3s 数据库与文件卷 `/var/lib/memograd-k3s` 及 `/var/backups/memograd-k3s` 备份不受影响。当前可离线回退的镜像为后端 `16f646abb`（`v5.6.5`）、`14a5a5639`（`v5.6.3`）与前端 `1b017bbc`（`v5.6.3`）；`v5.6.5` 前端镜像本机已无，owner 已接受后续如需回退 `v5.6.5` 前端则经 Deploy 重新上传。本次未部署、未打 tag、未重启 Pod 或节点、未动数据库与持久卷、未动备份定时器。
- **证据**：服务器 `/root/memograd-disk-cleanup-20270102.log`（删除前尺寸与卷清单、删除后 `df`、目录不存在、Deployment/Pod/PVC 核对）；上一轮日志 `/root/memograd-disk-cleanup-20270101.log` 保留。

## 2027-01-01 — 生产主机磁盘清理（K3s 单节点 82% 降至 75%）

- **授权与范围**：按 owner 授权执行生产主机磁盘清理；仅处理主机上的历史发布归档、旧应用镜像与系统日志，不改代码、K8s 清单、镜像或 tag，不部署，不重启 Pod 或节点，未动数据库与持久卷。生产拓扑为单节点 K3s（节点 `memograd-1`，`v1.37.4+k3s1`，SQLite + 内置 containerd），当前版本 `v5.6.6`，revision `f2029fecaea75e5f975715dfacf3062d691e3fd8`，Deploy `53075717209`。
- **清理前后根分区**：`/dev/vda1`（40G）清理前已用 35,076,718,592 B、可用 7,804,776,448 B、使用率 82%；清理后已用 31,801,077,760 B、可用 11,080,417,280 B、使用率 75%。
- **删除 1：历史发布目录中的 OCI 归档**：在 6 个历史发布目录 `actions-52167904340-1`、`actions-52205116984-1`、`actions-52355473130-1`、`actions-52486148175-1`、`actions-52506927563-1`、`actions-52780840564-1` 中各删除 `backend.oci.tar` 与 `frontend.oci.tar` 两个归档；各目录的 `request.json`、`result.json`、`operations.log`、`previous-deployments.json`、`desired-deployments.json`、`timer-state.json`、`UPLOADED` 等证据保留。当前发布目录 `actions-53075717209-1` 未改动（含归档）。
- **删除 2：旧应用镜像**：用 `k3s crictl rmi` 删除 9 个既非当前也非回退版本的旧应用镜像（4 个后端、5 个前端），镜像条目由 28 降至 19。保留当前 `v5.6.6` 后端 `069fa2485`、前端 `123af0cf9`，回退后端 `16f646abb`（`v5.6.5`）与 `14a5a5639`（`v5.6.3`）、回退前端 `1b017bbc`（`v5.6.3`）。`v5.6.5` 的前端镜像此前已不在本机，因此前端可离线回退点为 `v5.6.3`；回退到 `v5.6.5` 前端需经 Deploy 重新上传镜像。
- **删除 3：主机日志**：执行 `journalctl --vacuum-size=64M`；`/var/log/messages`、`/var/log/secure`、`/var/log/cron` 各截断至最近 2 MiB。
- **保留项**：`/var/lib/docker`（约 2.5G）与 `/var/lib/containerd`（约 11G，moby 命名空间，旧 Docker 镜像库）按迁移手册作为回退资料保留；`/var/backups/memograd-k3s`（36 份，约 1.7G）按 14 天保留策略全部保留；`.generated/ACTIVE` 指向的 `cutover-20261227-RfLZCI`（约 1.1G）保留；PVC、Secret、Deployment 清单与备份定时器均未改动。
- **验收**：服务器 `ops.sh health` 返回 All 8 Deployments are Available with active replicas 且 HTTPS `/health/live` 返回 200；节点 MemoryPressure/DiskPressure/PIDPressure 均为 False、Ready 为 True；8 个 Pod 重启次数均为 0；公网 `https://api.xzshub.top/health/live` 返回 200、`https://api.xzshub.top/health/ready` 返回 403（既有鉴权行为）、`https://xzshub.top/` 返回 307、`https://admin.xzshub.top/` 返回 307。
- **证据**：服务器 `/root/memograd-disk-cleanup-20270101.log`（清理前后 `df`、删除清单、`crictl rmi` 输出）。
- **边界与待授权项**：未部署、未打 tag、未重启 Pod 或节点、未动数据库与持久卷。如确认放弃旧 Docker 回退资料，可再释放约 13 GiB（`/var/lib/containerd` 与 `/var/lib/docker` 合计），需 owner 单独授权。

## 2027-01-01 — 生产数据完善：2027 真题卷改名、40 题知识点关联与 embedding 补齐

- **授权与范围**：owner 明确授权本次生产数据写入，仅改数据（试卷标题、知识点关联、向量），不改代码、Schema、K8s 清单、镜像或 tag，不重新部署。对象为 `questions.id` 4885–4924（`exam_papers.id=20`，`question_versions.id` 8749–8788）。
- **试卷改名**：`exam_papers.id=20` 的 `title` 由“2027 年 408 真题（选择题）”改为精确文本“2027真题（回忆版）”，同步 `updated_at`；`paper_type=past_exam_choice`、`year=2027`、`status=published`、`version=1`、`public_id=89f7cf58ada3439388ae65293efb1ff4` 均未变。
- **知识点映射**：以生产库 `knowledge_points` 中 `is_active` 且科目 7/8/9/10 的全部 499 条（132/135/104/128）为唯一候选集，逐题阅读题干、选项、答案与解析后映射到叶子级节点；每题 1 行，`role=main`、`weight=1`、`position=0`、`source=imported`（本批 `questions.source` 是试卷来源自由文本，不属关联表 `imported/sync/admin` 词表，故取保守值），版本级同时写 `syllabus_knowledge_point_id=knowledge_point_id`（与库内既有 6660 行口径一致）。写入时在 SQL 内以 JOIN `knowledge_points.subject_id = questions.subject_id AND is_active` 做硬校验，并以 `NOT EXISTS` 幂等跳过已存在的题目/版本。共新增 `question_knowledge_points` 40 行、`question_version_knowledge_points` 40 行，均 0 跳过。40 题使用 36 个不同叶子节点；被多题共用的节点为 指令集体系结构（194，3 题）、内部排序算法的比较（125，2 题）、TCP连接管理（478，2 题）。逐题映射表（题号、question_id、科目、知识点 id、考纲全路径、判断依据、次考点）见 `docs/project/EXAM2027_MCQ_KNOWLEDGE_MAPPING.md`。
- **embedding 补齐**：复用仓内既有实现 `app.services.vector_retrieval_service.backfill_question_embeddings`（即 Admin `POST /api/admin/v1/questions/embeddings/backfill` 的后端逻辑），在 app 容器内以只读配置受控执行，未打印或写入任何密钥。运行参数 `after_id=4884`、`limit=40`；dry-run 先确认目标集为 40 且 `model_id=70`、`embedding_dim=1024`，正式运行 `created=40、updated=0、skipped=0、failed=0`。`content_text` 沿用既有字段顺序（科目/题型/难度/知识点/题干/选项/解析摘要），已含映射后的知识点名；`content_hash` 用同一 `sha256` 算法，`embedded_at` 为 `2027-01-01 04:46:44Z`；`question_type=single_choice`、`subject_id` 与题目一致。
- **备份（写前）**：对 `exam_papers`、`question_knowledge_points`、`question_version_knowledge_points`、`question_embeddings` 做 PostgreSQL custom 格式备份至 `/var/backups/memograd-k3s/manual-2027-mcq-metadata-20270101T043649Z/`（目录 0700、文件 0600）：`memograd_2027_mcq_metadata.dump`（23,985,581 字节，`pg_restore --list` 82 行/4 个 TABLE DATA 校验通过）、`restore.list`、`SHA256SUMS`。dump SHA-256 `f62266a4ee989f5d42cf0056c1f0b3da470ee1a65328dc84bd6b8844e72ab01d`；`restore.list` SHA-256 `e12b162f0badc2cede2ab8ab4b858bb54de71e8d69a863157f15334855340515`（`sha256sum -c` 通过）。
- **前后行数**：`exam_papers` 20→20，`questions` 4840→4840，`question_knowledge_points` 4800→4840（+40），`question_version_knowledge_points` 6660→6700（+40），`question_embeddings` 4797→4837（+40，其中 `model_id=70` 4797→4837）；目标区间外各表无变化。
- **验收（应用内 service 只读路径，等价 Admin `/questions` 与 `/exams`，未使用/未泄露管理员会话）**：`list_exam_papers(year=2027)` 仅返回 1 卷且 `title` 为“2027真题（回忆版）”；`get_exam_paper_detail(20)` 返回同名标题与 40 个题项；`list_admin_questions(import_batch_id=PAST_EXAM_2027_RECALL_20270101)` 返回 `total=40` 且 40 题全部能读到知识点（缺失 0）；`get_admin_question_detail` 抽查 8 题（每科 2 题：4885/4889、4897/4903、4908/4914、4918/4924）知识点均合理。数据侧校验：40 题各 1 行、科目不匹配 0、孤儿 0、题目级与版本级知识点差异 0、重复 0；embedding 40/40 为 `model_id=70`、`embedding_dim=1024`、`vector_dims=1024`、`vector_norm<>0`、`content_hash` 长度 64，无重复 `(question_id, model_id)`。HNSW 索引 `ix_question_embeddings_embedding_hnsw` 存在且在常数向量 + 关闭 seqscan 的只读事务中可正常用于 `ORDER BY embedding <=> ...` 近似检索（自匹配距离 0，近邻值合理）；当前 4837 行规模下生产规划器仍选择顺序扫描，属预期行为。
- **边界与未完成项**：题目来源为“回忆版”，题干与官方真题可能存在差异；保持“每题 1 个主知识点”的既有约定，多考点题目的次考点仅在映射表备注中标注，不额外写入关联行（如以 ISA 为载体的 3 题、设备管理综合题）；未使用管理员会话登录 Admin 页面人工点击核验（本次无会话凭据），改用与页面相同的 service 只读路径验证；本次未改任何应用代码、未新增 Alembic 迁移、未推送 tag、未重新部署。

## 2027-01-01 — 生产数据变更：导入 2027 年 408 真题选择题（回忆版）并新建真题卷

- **授权与范围**：owner 明确授权本次生产数据写入（题库与试卷）。仅新增数据，不改部署配置、K8s 清单、镜像或 tag，不重新部署，不修改任何既有试卷。来源页面 `https://www.csgraduates.com/study_methods/408quiz/2027/`，标题与正文均标注“回忆版”，与官方真题可能存在差异。
- **抓取与解析**：静态 Hugo 页面；`div.td-content` 内 `h3#选择题` 下四个 `h4` 科目段，每题 `h5#N`，题干在随后的 `<p>`，选项在 `.choice-container`，答案与解析在同节后续元素；并用“选择题答案速对”折叠表交叉校验。40 题三处答案（`data-answer`、解析 `correct-answer-text`、速对表）全部一致。解析产物保存于工作区外临时目录（`chmod 700`）供逐题核对。
- **题目写入**：40 题，新增 `questions.id` 4885–4924、`question_versions.id` 8749–8788；科目分布（按页面题号）数据结构 11、组成原理 11、操作系统 10、计算机网络 8。复用 `question_csv_import_service.import_questions_csv`（与模型约束一致，`content` 使用 `render_mode=segments` 的 text/code/table_data/image 段，`options` 为 A–D 字典，`answer` 为字母，`source=2027年统考真题（回忆版）`、`source_type=past_exam`、`source_file=2027408.pdf`、`year=2027`、`review_status=approved`、`is_active=true`、`difficulty=3`）。公式由页面 KaTeX HTML 反向重建为 LaTeX（`\frac`/上下标/`\binom`）；含代码题保留 `code` 段、含表格题保留 `table_data` 段；10 张题干/解析图从站点加密图资源解密并渲染为 PNG，写入题图卷 `/app/static/question-assets/2027/qN_fK.png`（约 728KB），公网 `https://xzshub.top/static/question-assets/2027/...` 返回 200 `image/png`。
- **幂等与事务**：写入前按 `sync_uuid`（`uuid5` 确定性生成）、题干指纹 `question_hash`、`source_question_no` 三重判重，重复则跳过（本次无重复跳过项）；题目导入与建卷在同一异步事务内完成，任一步失败整体回滚。写入后 `questions` 4800→4840（+40）、`question_versions` 6761→6801（+40），`question_knowledge_points` 4800 与 `question_imports` 45 均未变化（未映射知识点、未写导入暂存行）。
- **新建真题卷（/exams）**：`exam_papers.id=20`，`public_id=89f7cf58ada3439388ae65293efb1ff4`，名称“2027 年 408 真题（选择题）”，`paper_type=past_exam_choice`、`year=2027`、`duration_sec=4500`（沿用既有真题卷 75 分钟约定）、`status=published`、`version=1`；`exam_paper_questions` 40 行、题号 1–40、每题 2 分、总分 80。按仓内既有 2025/2026 真题卷固定 10/12/10/8 布局设置 `section_subject_id`（题号 1–10 数据结构、11–22 组成原理、23–32 操作系统、33–40 计算机网络）；因页面把第 11 题仍归为数据结构，该题在卷内落在组成原理题号区间（`section_subject_id=8`，题目自身 `subject_id=7`），与既有真题卷处理一致。`exam_papers` 19→20、`exam_paper_questions` 760→800，既有 2025/2026 等试卷未改动。
- **备份**：写入前对受影响表（`questions`、`question_versions`、`question_knowledge_points`、`question_imports`、`exam_papers`、`exam_paper_questions`）做 PostgreSQL custom 格式备份至 `/var/backups/memograd-k3s/manual-2027-mcq-import-20270101T041307Z/`（目录 0700、文件 0600）：`affected_tables.dump`（9,155,532 字节，`pg_restore --list` 113 项 TOC 校验通过）、`affected_tables.list`、`pre_row_counts.txt`、`SHA256SUMS`；dump 的 SHA-256 `152d9b9ddac896e4cb51f011862e5a23dc8f1784dbb8763b45d2bb73989d7243`，主机与容器内一致。
- **验收（应用内 service 只读路径，等价 Admin /questions 与 /exams，未使用/未泄露会话 token）**：`list_exam_papers(year=2027)` 返回 1 卷（40 题、总分 80、`published`）；`get_exam_paper_detail(20)` 返回 `question_count=40`、`total_choice_score=80.0`、`validation_errors=[]`、position 1–40 连续、40 题互不重复、`version_is_current` 与 `is_active` 全为真；`list_admin_questions(year=2027)` 返回 `total=40`；抽查 Q1（数据结构）、Q12（组成原理）、Q23（操作系统）、Q33（计算机网络）的题干/选项/答案/解析与页面一致；全 40 题 278 段 LaTeX 经 KaTeX `throwOnError` 渲染 0 错误；重复检查 40 条记录 40 个不同 `source_question_no` 与 40 个不同 `question_hash`。
- **边界与未完成项**：页面为“回忆版”，与官方真题可能略有出入；公式为 KaTeX HTML 反向重建（非原始 TeX），已用 KaTeX 严格渲染校验；题干/解析配图以 PNG 呈现，解析中嵌入的表格降级为 `|` 分隔文本、代码降级为换行文本；题目知识点未映射（`question_knowledge_points` 未新增，知识点练习/知识图谱不覆盖）；难度统一取 3。因 Admin `/exams` 写入需管理员会话鉴权、且真题卷固定题号布局会触发服务层按 10/12/10/8 蓝图重排，建卷采用直接 ORM 写入并复用 `validate_exam_paper` 校验与 `AuditLog(exam.paper.create/publish)` 留痕；本次未改任何应用代码、未新增 Alembic 迁移、未推送 tag、未重新部署。

> 后续更正（2027-01-01）：该批 40 题的“知识点未映射”已被同日“生产数据完善：2027 真题卷改名、40 题知识点关联与 embedding 补齐”取代，映射表见 `docs/project/EXAM2027_MCQ_KNOWLEDGE_MAPPING.md`。

## 2027-01-01 — v5.6.6 生产发布与 v38→v41 Schema 维护迁移（f2029feca / Deploy 53075717209）

- **授权、版本与门禁**：按 owner 指令“把本地 venv 升到 3.0.1，门禁通过后直接发布 v5.6.6”执行；Deploy `53015628874` 因 schema 预检失败后，owner 明确选择“授权迁移并发布”，在维护窗口停写备份后运行 schema-migration Job 升至 v41，再重新 dispatch Deploy `v5.6.6`。发布 tag `v5.6.6` 的 annotated tag object 为 `89b48df412d36bef9e8a8019be61bbd58dc6bac2`，指向 revision `f2029fecaea75e5f975715dfacf3062d691e3fd8`（当时 `main` HEAD），包含 sentry-sdk 3.x 初始化修复（`ff10286b6` 与 `f2029feca`，详见 [BUGS_HISTORY](BUGS_HISTORY.md)）；本地 `backend/.venv` 的 sentry-sdk 从 `2.75.0` 升至 `3.0.1`（与生产一致）。目标提交 `f2029feca` 的 CI `53012628323`、Reliability Gate `53012628403`、CodeQL `53012628207` 全部成功。发布范围为应用镜像 + 一次数据库 Schema 维护迁移（v38→v41）；无部署工具变更（`release.py` SHA-256 仍为 `2e5feebf…`，`deploy_gateway.py` 仍为 `810fc992…`），无配置或网关改动。
- **Deploy 53015628874 失败（2026-12-31T18:18Z dispatch，18:54:16Z failure）**：失败阶段为 `server-dry-run-and-schema-check`，探针报 `AssertionError: Schema change requires a separate maintenance migration`。原因是生产库 `alembic_version=v38_notification_channels`，而候选镜像（`f2029feca`）heads 为 `v41_review_schedule_mastered_at`；`v5.6.5` 之后 `main` 合入复习调度（`9303061be`），新增 `v39_review_interval_policy`、`v40_review_session_occurrences`、`v41_review_schedule_mastered_at` 三个迁移。该失败未进入停写：`new_writers_started=false`，无 `PENDING_RELEASE`，`CURRENT_IMAGE_RELEASE` 未变，生产仍运行 `v5.6.5` 且健康。证据目录 `.generated/actions-53015628874-1/`（`probe.log`、`probe-diagnostics.json`、`result.json`）。
- **v38→v41 维护迁移（2027-01-01T01:15:40Z–01:16:24Z，停机约 44 秒）**：使用服务器 `render.py` 以 `v5.6.6` 镜像 digest 重新渲染 `60-migrate.json` 到 `/opt/22408-ai/deploy/k3s/.generated/schema-migration-20270101T0115Z/`（`compose-manual.json`、`inventory-k3s.json`、`security.json`）。维护脚本以 transient systemd 单元 `memograd-schema-migration-20270101` 运行并持有 `release.lock`；顺序为暂停 `memograd-backup.timer` 与 `certbot-renew.timer`（`offsite` 按配置 inactive）→ 停 `nginx` 与 `app`/`worker`/`scheduler`/`admin`/`web` 并等待旧 Pod 退出 → 停写备份 → schema-migration Job 执行 `alembic upgrade head` → 核对 schema 与数据 → 应用候选 Deployment（`v5.6.6` 镜像，revision `f2029feca`）→ 恢复 `nginx` 与应用 → 健康检查 → 恢复定时器。停写备份 `sealed-20270101T011545Z-elwFYf`（数据库）与 `sealed-host-20270101T011558Z-e7bjisir`（主机快照）均为 `COMPLETE`，manifest SHA-256 核对通过。
- **迁移与数据核对**：Alembic 输出 `v38_notification_channels → v39_review_interval_policy → v40_review_session_occurrences → v41_review_schedule_mastered_at`，耗时 7 秒。迁移后 `review_schedules` 552 条全为 `sm2_v1`，`review_records` 1349 条全为 `sm2_v1`，`review_session_occurrences` 1349 条；`review_schedules.mastered_at` 非空 418 条、`mastered=true` 426 条（8 条孤儿排期按迁移设计保持 `NULL`）。迁移后 8 个 Deployment 均 1/1，内部 `/health/ready` 返回 200 `{"status":"ok","degraded":false}`，公网四项入口/健康检查均 200，app 日志记录 `Sentry initialized` 且无 `Sentry init failed`，staging 标记与 `/app/alembic/env.py` 存在，定时器恢复 active。证据与脚本保留在 `.generated/schema-migration-20270101T0115Z/`（`maintenance-result.json`、`backup-check.json`、`migration-job.log`、`maintenance-journal.log` 等）；已完成的 schema-migration Job 于 2027-01-01T03:02:20Z 在归档 Job 日志到同目录 `migration-job.log` 并写入 `job-cleanup.txt` 后从 `memograd` namespace 删除，删除后 `k3s kubectl -n memograd get jobs` 显示 `No resources found`，当前无残留 Job；8 个应用 Deployment 仍均 1/1，`ops.sh health https://api.xzshub.top` 通过（8 个 Deployment Available，HTTPS `/health/live` 200）。维护迁移后生产即运行 `v5.6.6` 候选镜像（旧 `v5.6.5` 代码启动与 readiness 会校验 Alembic head，无法在 v41 上运行），随后通过 Deploy `53075717209` 完成正式发布记录。
- **Deploy 53068012497 失败（2027-01-01T01:17:27Z dispatch，02:20:48Z failure）**：失败阶段为 `upload`。`pv` 已送出完整 tar 流 44,175,360 字节后远端 120 秒无数据，触发 `no upload byte progress for 120s`；总耗时 3254 秒、平均约 13.6 KB/s，`start` 未发出。服务器侧无 `actions-53068012497-1` 目录（网关清理了未完成上传），无 `PENDING_RELEASE`，`CURRENT_IMAGE_RELEASE` 未变；无 OOM、磁盘或接口错误，属 SSH 上传链路瞬时停滞。生产保持运行 `v5.6.6` 镜像。
- **Deploy 53075717209 成功（2027-01-01T02:26:19Z dispatch，02:50:39Z success）**：目标 tag `v5.6.6`、revision `f2029fecaea75e5f975715dfacf3062d691e3fd8`、`image_transport=offline`、`main`；release_id 为 `53075717209-1`，`result.json` 为 `status=succeeded`、`stage=complete`、`elapsed_seconds=57`。阶段耗时（秒）：preflight 2、import-and-verify-images 6、server-dry-run-and-schema-check 7、pause-maintenance-timers 0、stop-edge-and-writers 7、backup-with-writers-stopped 16、apply-candidate-deployments 0、start-candidate-writers 11、restore-public-edge 3、restore-maintenance-timers 0、record-release 0、complete 0。本次停写备份 `sealed-20270101T024951Z-yai0Z8`（数据库）与 `sealed-host-20270101T025004Z-5lw8278v`（主机快照）。
- **发布后验收（约 2027-01-01T02:51Z）**：无 `PENDING_RELEASE`；`CURRENT_IMAGE_RELEASE` 指向 `actions-53075717209-1` 与 revision `f2029feca`；镜像为 backend `ghcr.io/ly9098-prog/postgraduate-exam-ai-backend@sha256:069fa2485209577ed4db4c6bb6d031186c31fe700a13869f049d313645f97813`、frontend `ghcr.io/ly9098-prog/postgraduate-exam-ai-admin@sha256:123af0cf95ef20695b038fc24f47fce0fc2bf14fbde8f9956139c51a46e54baf`；8 个 Deployment 均 1/1、Pod 0 重启；`alembic_version=v41_review_schedule_mastered_at`；内部 `/health/ready` 200 且 `degraded=false`；公网 `https://api.xzshub.top/health/live`、`https://xzshub.top/health/live`、`https://xzshub.top/api/v1/health`、`https://admin.xzshub.top/login`、`https://xzshub.top/welcome` 均 200；app 日志记录 `Sentry initialized: env=production, traces_sample_rate=0.1, profile_session_sample_rate=0.05` 且无 `Sentry init failed`；宿主机与容器内 staging `.memograd-migrated` 标记及 `/app/alembic/env.py` 存在；`memograd-backup.timer` active、`certbot-renew.timer` active、`memograd-backup-offsite.timer` inactive（按配置）；根盘剩余约 7.9G。
- **边界**：未做逐功能生产验收或小程序真机验收，未做恢复演练；offsite 备份仍按配置 inactive。

## 2026-12-31 — v5.6.5 生产更新与离线差量上传（2a21a49a4 / Deploy 52780840564）

- **授权、时间与版本**：按 owner 指令“更新部署”执行。Deploy 于 2026-12-30 15:28:01 UTC 触发，2026-12-31 02:13:46（Asia/Shanghai；UTC 2026-12-30 18:13:46）完成。目标 tag `v5.6.5` 的 annotated tag object 为 `3bf0fc6c733306d2a54c9fe666100eb267ece311`，指向 revision `2a21a49a412a25666b303aa544ddc0a9adf8fdba`；`v5.6.5` 无 GitHub Release。目标提交的 CI `52777185512`、Reliability Gate `52777185362`、CodeQL `52777183818` 均成功。
- **Deploy 运行**：Deploy run `52780840564`（`main`、`workflow_dispatch`、`run_attempt 1`、`image_transport=offline`，上传采用 `upload-delta` 差量复用）12 个 job 全部成功，总耗时约 2 小时 45 分 45 秒。`upload-delta` 共传输 273,742,252 字节、耗时 9300 秒（约 29.5 KB/s）；服务器发布监控 66 秒，`result.json` 记录 `elapsed_seconds=63`。慢因是 GitHub runner 到服务器的上传链路，非服务端 CPU/磁盘。运行证据：https://github.com/ly9098-prog/MemoGrad/actions/runs/52780840564
- **受保护发布结果**：release_id 为 `52780840564-1`；`result.json` 为 `status=succeeded`、`stage=complete`、`new_writers_started=true`、`recovered=false`；`CURRENT_IMAGE_RELEASE` 指向 `actions-52780840564-1` 与 revision `2a21a49a4`，无 `PENDING_RELEASE`。
- **运行镜像**：backend 为 `ghcr.io/ly9098-prog/postgraduate-exam-ai-backend@sha256:16f646abbfcd9bc4f173db9539ade2b2d9729b217d0300a5845a87554fe5b425`（`app`/`worker`/`scheduler`）；frontend 为 `ghcr.io/ly9098-prog/postgraduate-exam-ai-admin@sha256:b3c37aa21b190e3f8fe525a0e771992b3ae004b4f4a588a2486977b4b6f0668b`（`admin`/`web`）。containerd 实测 backend imageID 与该 digest 一致；frontend 平台 manifest imageID 为 `sha256:414ca7dc73fbccfcd013bdf5633c8bca0736444f0f32ed30dea30d576d574765`，是发布镜像 index 对应的平台 manifest，revision 标签为 `2a21a49a4`、协议标签为 `2026-12-26`，非版本不一致。
- **部署后验收**：8 个 Deployment 均 1/1，8 个 Pod 均 Running/Ready 且 0 重启；集群内 `/health/ready` 返回 200 `{"status":"ok","degraded":false}`；公网 `/health/live`、`/api/v1/health`、Admin `/login`、`xzshub.top/welcome` 均返回 200。
- **迁移与部署工具**：host `/var/lib/memograd-k3s/staging_data/.memograd-migrated` 为 `root:root` 0444 且存在；app 容器内 `/app/staging/.memograd-migrated` 与 `/app/alembic/env.py` 存在，临时 `/app/app/alembic` 链接不存在。本次无数据库 Schema 迁移；`deploy/k3s/release.py`、`deploy_gateway.py`、`.github/workflows/deploy.yml` 相对 `cce2f3863` 无变更（`release.py` 仍为 `2e5feebf…`，网关 `810fc992…`）。
- **定时器与备份**：`memograd-backup.timer` active、`certbot-renew.timer` active、`memograd-backup-offsite.timer` inactive（按既有配置）。新备份 `sealed-20261230T181306Z-nfMrVR` 与 `sealed-host-20261230T181318Z-gvo0vajr` 均为 `COMPLETE`，manifest 密文 SHA-256 与实测文件一致（`4682972e2abf0d86e1cd17bab38a1e5c1b0d0287bf41afba60cb1c19649f7750` 与 `029b990608f830333fa597e277ada4cf33e97eeb6b735c580a9328b36a67520c`）；`actions-52780840564-1/previous-deployments.json` 保留上一版 Deployment 快照。
- **范围与边界**：`v5.6.3..v5.6.5` 包含知识点练习（Web 与后端）、小程序学习/考试/阅读模式与包体修复、认证登录与微信服务异常处理、文档及 CI/PyPI 修复、dependabot `minimatch` 升级；不包含部署工具变更或数据库迁移。本次仅核对部署、镜像、健康检查、备份与上述记录，未执行逐功能生产验收或小程序真机验收。

## 2026-12-30 — 测试通知物理清理（通知 ID 2–6）

- **授权与时间**：按用户“帮我清理这些发送给 id=1 的用户的测试邮件，物理删除”执行。操作时间为 2026-12-30 00:39–00:40（Asia/Shanghai；UTC 2026-12-29 16:39–16:40）。
- **目标记录**：通知 ID 2–6，标题依次为“测试邮件”“测试邮件2”“测试邮件3”“测试邮件333”“测试邮件555”；五条记录均为 `audience=selected`、`status=revoked`、`recipient_count=1`，唯一收件人为 `user_id=1`。
- **执行**：在受信任主机以单个 PostgreSQL 事务并带保护条件执行 `DELETE FROM notifications WHERE id IN (2,3,4,5,6)`。外键 `ON DELETE CASCADE` 同步清理 `notification_recipients` 5 行、`notification_read_receipts` 4 行和 `notification_email_deliveries` 4 行；同时删除通知 ID 4 引用的孤儿图片 `/app/static/notification-images/ba6bac8173734fa499df898423c6b80f.jpg`（46,095 字节）。
- **删除前备份**：服务器目录 `/var/backups/memograd-k3s/manual-notification-cleanup-20261229T163947Z/` 为 `root:root`、目录权限 0700、文件权限 0600，包含 `notification_tables.dump`（四张通知表的 PostgreSQL custom 格式备份，18,443 字节；`pg_restore --list` 已确认包含 4 项 `TABLE DATA`）、`rows_before.txt`、原图片副本和 `SHA256SUMS`。需要时可据此恢复四张表和图片；本次未做恢复演练。
- **保留范围**：通知 ID 1（QQ 交流群广播，`audience=all`、`status=sent`、`recipient_count=29`）及其 3 条已读回执未删除；`audit_logs` 中 11 条通知相关审计记录全部保留。此次无 Schema 迁移、容器镜像变更或应用重启。
- **删除后验收**：`notifications` 仅剩 ID 1；`notification_recipients` 0 行、`notification_email_deliveries` 0 行、`notification_read_receipts` 3 行且均属 ID 1；数据库无图片引用。应用日志无新增错误，公网 `/health/live`、`/api/v1/health`、Admin 登录页 `/login` 和欢迎页 `/welcome` 均返回 200。

## 2026-12-30 — v5.6.4 Release 与镜像发布（3f34d6ee4 / Publish 52563691265）

- **正式 Release**：创建并发布 GitHub Release `v5.6.4`，指向 annotated tag `v5.6.4` 对应的 revision `3f34d6ee477647eb9c0bf8ec9dcf147cea9a55f2`；Release 为公开、非预发布且设为 Latest。Release 自动触发的 Publish Container Images `52563691265` 全部 job 成功，已发布 `5.6.4`、`5.6`、`5`、`v5.6.4`、`sha-3f34d6ee` 与 `latest` 镜像标签。固定镜像为 backend `ghcr.io/ly9098-prog/postgraduate-exam-ai-backend@sha256:a62989cbbc4367f1c927c1a4e6aa3290fe0d5a6fa37f7438a1b6aeddee911a48`、frontend `ghcr.io/ly9098-prog/postgraduate-exam-ai-admin@sha256:c038f13b310a772aa15059ec48d64b3d879586b90cee8ee6e292ca3453cb1621`。
- **内容范围**：`v5.6.3..v5.6.4` 包含小程序学习报告与复盘交互修复（`1cb472933`）、打包副本媒体一致性校验（`824e77e4d`）、README 小程序预览总览更新（`0c55b954b` 等）以及知识库本地未入库证据链接分类与失效链接修复（`3f34d6ee4`）；无数据库迁移、后端接口、部署工作流或发布工具变更。
- **验证与边界**：这次 Release 仅发布镜像，未再次执行生产部署，生产仍以上一次 `v5.6.3` Deploy `52506927563` 为准；`v5.6.4` 生产升级需按手册手动选择 tag 运行 Deploy。目标 revision 的 CodeQL `52563484386` 成功；CI `52563484864` 在记录时仍在运行（`docker-build`、`lint-and-audit`），最终结果以 GitHub Actions 为准。知识库 `check --strict` 为非研究类本地断链 0、锚点失配 0。

## 2026-12-29 — v5.6.3 生产事故恢复与受控接续发布（cce2f3863 / Deploy 52506927563）

- **授权与范围**：按“继续 v5.6.3 紧急生产恢复／向前恢复”执行。先恢复既有生产入口并保护现场，再以保留实际业务数据和失败记录的向前恢复路径完成 `v5.6.3` 发布。目标 tag 为 `v5.6.3`，完整 revision 为 `cce2f38636c2d146b92c5ce4dfaa178ac9ee2c9a`；发布范围仅为应用镜像，无数据库 Schema 迁移。
- **首次失败与根因**：Deploy `52486148175` 的 `52486148175-1` 在 `start-candidate-writers` 阶段失败（该阶段 180 秒、`backup-with-writers-stopped` 16 秒、`new_writers_started=true`、`recovered=false`），候选 app 无法就绪且入口关闭。根因是 `71f729181` 抽离 readiness 后 Alembic 路径错误解析到不存在的 `/app/app/alembic`，以及 staging 启动清理将超过 24 小时的 `.memograd-migrated` 哨兵当临时文件删除；两项共同导致 `/health/ready` 持续 503 和重建 Pod 的 `require-migrated-data` BackOff。
- **抢修与证据保留**：现场在原数据卷补回 staging 哨兵，对运行中候选 app 使用可逆容器内链接恢复 readiness，并恢复 nginx 入口；未删除 `PENDING_RELEASE`、未回退旧镜像或旧备份、未覆盖候选已产生的认证写入。源码修复 `3ed28724f` 将 readiness 的 Alembic 路径改为 `../../alembic`，并让 staging 清理跳过 `.memograd-migrated`；相关 178 项测试及 59 项 `--run-integration` 就绪测试通过。原失败目录的 `request.json`、`result.json` 与旧 `PENDING_RELEASE` 保留，归档哈希一致。
- **向前恢复工具与一次性核准**：`release.py` 新增仅受信任主机 root 可用的 `--approve-forward-recovery --failed-release <ID> --successor-revision <完整 SHA>`。核准在 `release.lock` 下复核 PENDING/失败结果/写入状态、8 个 Deployment 实际镜像与 revision、公网健康、`alembic_version`、失败窗口内成对 `sealed-*`/`sealed-host-*` 备份的 manifest 与密文 SHA-256；通过后仅写 root 0600 的 `.generated/FORWARD_RECOVERY_APPROVAL`，不修改 PENDING、应用数据或 CURRENT。未核准 PENDING 默认继续拒绝，网关白名单不变，工作流调用者不能自行放行。工具与回归提交为 `86dcd27da`、`e452e9686`，文档与最终提交为 `e9c568e14`、`cce2f3863`；完整 `deploy/k3s` 回归 444 项通过、5 项跳过，`release.py` 专项 127 项通过。
- **生产工具安装与核准**：UTC 11:00 左右在 `.generated/tools-forward-recovery-20261229T110010Z/` 备份原 `release.py`（`d3a8ee1c…`，0644）与 `deploy_gateway.py`（`810fc992…`，0644），核对哈希与权限；原子安装新 `release.py` 为 root:root 0600（SHA-256 `2e5feebf…`）并编译通过，网关未改。随后以 `--failed-release 52486148175-1 --successor-revision cce2f386…` 生成一次性核准 `FORWARD_RECOVERY_APPROVAL`（SHA-256 `1f287e05…`，root 0600），绑定失败 request/result 哈希与后继 revision；当时 PENDING 和 `CURRENT_IMAGE_RELEASE` 保持原值。
- **受控接续发布**：`main@cce2f3863` 的 CI `52503547529`、Reliability Gate `52503547593`、CodeQL `52503546793` 全绿；对 `cce2f3863` 打 `v5.6.3` tag 并运行 Deploy `52506927563`（2026-12-29 UTC 11:04:24–11:41:17，12 个 job 全部成功）。服务器在既有 `release.lock` 下再次校验，原子归档旧 PENDING、approval 与 evidence 至 `.generated/forward-recovery/actions-52486148175-1-by-actions-52506927563-1/`；旧 PENDING 哈希 `1e7df17a…`、approval 哈希 `1f287e05…` 与归档一致。新发布 `52506927563-1` 消费活动 approval 与 pending，`result.json` 为 `status=succeeded`、`stage=complete`，服务器发布耗时 63 秒（非停机时长）；`CURRENT_IMAGE_RELEASE` 仅在 `record-release` 成功后指向 `actions-52506927563-1`，旧失败记录与 evidence 保留。
- **运行镜像与验收**：Actions、request、CURRENT 与 Pod 实测 digest 一致：backend `ghcr.io/ly9098-prog/postgraduate-exam-ai-backend@sha256:14a5a56397f9e0e9e69ee723073737dd62ead86270eb3670428d50f5da9d70c9`，frontend `ghcr.io/ly9098-prog/postgraduate-exam-ai-admin@sha256:1b017bbcc7c9af1787027a5d54e136228989ab984ed21cd3659c58e843d87861`。8 个 Deployment 与全部 Pod Ready、0 重启；新 app 容器内 `/app/alembic/env.py` 与 `/app/staging/.memograd-migrated` 存在，临时 `/app/app/alembic` 已不存在；集群内 `/health/ready` 返回 200 且 `degraded=false`，公网 `/health/live`、`/api/v1/health`、管理登录与欢迎页跟随重定向均 200。
- **备份、定时器与边界**：备份与证书 timer active，异机备份 timer 如原 inactive；停写新备份 `sealed-20261229T114035Z-wmZ5AS` 与 `sealed-host-20261229T114048Z-ic1s7knv` 已核对 `COMPLETE` 与 manifest 密文 SHA-256。未执行数据库迁移、未恢复旧备份、未恢复旧候选镜像，未做恢复演练；旧工具备份保留供独立回退，本次成功发布已形成新的 `CURRENT_IMAGE_RELEASE`。

## 2026-12-29 — v5.6.2 Release、镜像发布与发布门禁修复（b6c2e3aaf / 72129ccca）

- **正式 Release**：创建并发布 GitHub Release `v5.6.2`，指向 annotated tag `v5.6.2` 对应的 revision `b6c2e3aaf36c689143f159e3777beb8f5d3e7734`；Release 为公开、非预发布且设为 Latest。Release 自动触发的 Publish Container Images `52373586532` 全阶段成功，已发布 `5.6.2`、`5.6`、`5`、`v5.6.2`、`sha-b6c2e3aa` 与 `latest` 标签；本次 Release 构建的固定镜像为 backend `ghcr.io/ly9098-prog/postgraduate-exam-ai-backend@sha256:caa933d58ba780fe6e8a463e01849edf70b8e172bb7a778b089cfb742f34f85b`、frontend `ghcr.io/ly9098-prog/postgraduate-exam-ai-admin@sha256:b95628329f7675669bee61abc6d014c303df8f862f188fe5ac57e89e9010b527`。
- **发布链路验证**：`v5.6.2` 的 Deploy `52355473130` 与 Release 触发的 Publish `52373586532` 均成功解析 annotated tag，验证了 `--force` 刷新本地 tag、不可变 revision 校验和正式镜像渠道发布。Release 构建没有再次执行生产部署；生产仍为 release_id `52355473130-1` 及其固定镜像 digest，数据库保持 `v38_notification_channels`。
- **后续门禁修复**：`main` 的 `9d6dbb15d` 在 Reliability Gate `52367257304` 中因小程序包预算失败：`study` 分包 1540.9 KiB 超过 1536.0 KiB，媒体源码 245.9 KiB 超过 190 KiB。提交 `72129ccca6f6d49508d6084ac2872dfebccc5bd8` 将两张公式背景图以原分辨率重编码为 WebP，并去重 `study`/`exam` 共用的三个 quiz-runner 模块；未放宽预算或跳过门禁。最终 `study` 为 1533.4 KiB、媒体源码为 181.2 KiB，小程序定向与全量回归通过。
- **修复后验证**：修复提交的 CI `52371142245`、Reliability Gate `52371142257`、CodeQL `52371141312` 全部成功。该修复提交晚于 `v5.6.2` tag，不包含在 `v5.6.2` Release 中，也没有重新部署生产；`v5.6.2` tag 与生产版本均未为此移动或重写。

## 2026-12-29 — 生产 K3s 发布工具独立升级（b6c2e3aaf）

- **授权与范围**：按“进行处理”独立更新生产 root 管理的 `release.py` 与 `deploy_gateway.py`；源文件来自已发布基线 `b6c2e3aaf36c689143f159e3777beb8f5d3e7734`。UTC 执行时间为 2026-12-28 18:55:26（北京时间 2026-12-29 02:55:26）。通过已保存并匹配的生产 IP 主机身份、专用管理密钥连接；未修改受限 Actions SSH 入口或主机信任配置。
- **变更前检查**：服务器两文件摘要与历史 `e2a7a571f` 完全一致，无漂移；无 PENDING_RELEASE、在途 Actions Deploy 或正在运行的发布进程。持有现有 `release.lock` 后执行安装；八个 Deployment 均为 1/1。
- **备份与顺序**：旧文件及前后状态清单保存在服务器私有目录 `/opt/22408-ai/deploy/k3s/.generated/tools-upgrade-20261228T185526Z/`。先原子安装并核验 `release.py`，再安装并核验网关，保留 root 所有及原有 0644 权限；安装失败会按网关、发布程序的反向顺序恢复旧文件，本次未触发恢复。
- **安装摘要**：`release.py` SHA-256 为 `d3a8ee1c0ae00ba9121603e3001459506cf4643b4fcb2d84c5fe7049343c76a4`；`deploy_gateway.py` 为 `a3e51cae0ea498db99423b711d9d69c3c1c4f35fed8f642b0e1a6b0d357ceb85`。与仓库源码逐字节一致，wrapper 摘要保持不变。
- **验证**：本地完整部署工具回归 393 passed、119 subtests，无跳过。生产 Python 3.11.6 编译候选源码成功；新版 `release.py --check-only` 针对现有发布请求通过只读拓扑、健康、权限与空间预检；新版网关查询 `52355473130-1` 返回成功，非法命令返回拒绝。真实短生命周期 systemd notify 单元验证 READY=1、NotifyAccess、超时及资源属性，检查后自动回收。
- **业务状态与公网**：前后八个 Deployment 的 UID、generation 和完整 spec 摘要一致；原活跃的备份与证书 timer 仍活跃，异机备份 timer 仍 inactive；ACTIVE、CURRENT_RELEASE、CURRENT_IMAGE_RELEASE 摘要不变，无 PENDING_RELEASE。API `/health/live`、用户 `/welcome`、Admin `/login` 与 `/welcome` 均返回 200。
- **边界**：保留 `v5.6.2` 业务镜像及 release_id `52355473130-1`，没有重新发布、停写、迁移、重启 K3s 或配置 registry 凭据。新工具用于后续发布；其完整停写/备份/恢复链路及 registry 增量拉取尚未以新一轮生产 Deploy 验收。备份目录的 manifest.json 记录摘要、状态和回退顺序。

## 2026-12-29 — v5.6.2 发布链路优化与生产更新（b6c2e3aaf）

- **授权与范围**：按“110，然后更新部署”执行。推送 `main` 提交 `b6c2e3aaf36c689143f159e3777beb8f5d3e7734`，创建并推送 annotated tag `v5.6.2`。发布包含 K3s 发布工作流与工具优化、测试和知识库记录；自 `v5.6.1` 以来没有业务运行代码或数据库 Schema 变更。本次使用 `image_transport=offline`，服务器现有网关和 `release.py` 未在本次升级。
- **版本门禁**：目标提交 `b6c2e3aaf` 的 CI `52355424644`、Reliability Gate `52355424648`、CodeQL `52355423614` 均成功。Deploy run `52355473130` 完成 resolve、三组后端回归、K3s 工具测试、候选镜像构建与提升、offline 打包、受限 SSH 上传、服务器发布和成功结果回收。运行证据：https://github.com/ly9098-prog/MemoGrad/actions/runs/52355473130
- **运行镜像**：backend 为 `ghcr.io/ly9098-prog/postgraduate-exam-ai-backend@sha256:29f1676300291900d3388663a9cd6ada35c1dbe0dfe5712ccfd7df262ac0d41d`，frontend 为 `ghcr.io/ly9098-prog/postgraduate-exam-ai-admin@sha256:b6fe2b0638ba7222ff28f0f28b217a55dce8855385957d2c08fbee7a8e973c11`。release_id 为 `52355473130-1`。
- **发布耗时**：工作流从 18:12:47 UTC 至 18:27:45 UTC，共约 14 分 58 秒；deploy job 为 18:21:00 UTC 至 18:27:45 UTC，共约 6 分 45 秒。offline 包为 406,558,387 字节，上传 290 秒（约 1.40 MB/s），排队 2 秒，服务器监控 66 秒；三组回归中最慢的 api 分片约 6 分 57 秒。上一版 `v5.6.1` 的 deploy job 约 76 分钟。服务器未安装新版工具，因此本轮只有 Actions 侧上传、排队和监控计时，没有服务端分阶段耗时。
- **公网验收**：`https://api.xzshub.top/health/live`、`https://api.xzshub.top/health`、`https://api.xzshub.top/api/v1/health`、`https://admin.xzshub.top/login`、`https://xzshub.top/welcome`、`https://admin.xzshub.top/welcome` 均返回 200；`https://api.xzshub.top/api/v1/health` 返回 `{"status":"ok"}`，`/health/live` 返回 `{"status":"ok"}`。`https://xzshub.top/` 按既有行为以 307 跳转 `/welcome`；未认证请求 Admin 域 `/api/admin/v1/app-users/summary?created_from=2026-01-01&created_to=2026-12-29` 返回 401。
- **兼容与边界**：新 Runner 以原 offline 三文件协议上传，旧网关接收并返回成功；Actions 对新版阶段耗时字段保持可选兼容。本次未启用 registry 增量拉取、未执行数据库 Schema 迁移、小程序上传或真实账号登录态全流程验收。
- **回退**：本次没有 Schema 变更；如需回退运行版本，可按现行 offline 流程从 `v5.6.1` 重新 dispatch Deploy。服务器工具升级或回退仍须遵守“先升级 `release.py` 再升级 `deploy_gateway.py`；回退时反向执行”的顺序。

## 2026-12-28 — v5.6.1 生产更新（e2a7a571f）

- **授权与范围**：按“更新生产部署”执行。发布 tag `v5.6.1`，对应完整 revision `e2a7a571f02631e9cc4aa9dbce8e473abab4d8e9`，覆盖自 `v5.6.0` 以来的安全整改、Admin 权限边界修复、用户汇总接口与前端残留清理。发布范围仅为业务镜像；`v5.6.0..v5.6.1` 无 Alembic 迁移，也无 K3s 工具、部署编排或生产 origin 变更。
- **版本门禁**：目标 revision `e2a7a571f` 的 CI `52202255105`、Reliability Gate `52202255095`、CodeQL `52202254736` 均成功。Deploy run `52205116984` 完成 resolve、后端回归、双镜像构建、不可变 digest 收集、受限 SSH 上传和服务器侧发布，工作流日志记录 `K3s release succeeded`。运行证据：https://github.com/ly9098-prog/MemoGrad/actions/runs/52205116984
- **运行镜像**：backend 为 `ghcr.io/ly9098-prog/postgraduate-exam-ai-backend@sha256:5540331380eccd99992ca9c9cc7f5b0270b3f8dc7a63c5da5c9c79258cc48486`，frontend 为 `ghcr.io/ly9098-prog/postgraduate-exam-ai-admin@sha256:9ceb1f80650f94c6d78c9bfd12cb03d2b9289fe99636a59c3b7198b44f6ebbfe`。release_id 为 `52205116984-1`。
- **公网验收**：`https://api.xzshub.top/health/live`、`https://api.xzshub.top/health`、`https://api.xzshub.top/api/v1/health`、`https://admin.xzshub.top/login`、`https://xzshub.top/welcome`、`https://admin.xzshub.top/welcome` 均返回 200；`https://xzshub.top/` 按既有行为以 307 跳转 `/welcome`。
- **功能验收**：未带凭据请求 Admin 域新接口 `GET /api/admin/v1/app-users/summary?created_from=2026-01-01&created_to=2026-12-28` 返回 401，证明新增路由已加载且鉴权边界正常；生产 `/app-users` 对应静态 chunk 包含 `/app-users/summary`、`created_from` 与 `created_to`。
- **维护切换观察**：本轮为单节点 Recreate 发布。监控在 03:27 UTC 附近捕获到短暂入口不可达，03:28 UTC 已恢复且全部公网验收通过；Deploy 步骤总耗时约 76 分钟，工作流日志未展开上传与服务器阶段的细粒度耗时，延迟原因尚未确认。
- **边界与回退**：本次未执行数据库 Schema 迁移、小程序上传或真实账号登录态全流程验收；无 Schema 变更，因此无需数据库回退。如需回退运行版本，可按现行流程从 `v5.6.0` 重新 dispatch Deploy。

## 2026-12-28 — 官网触屏巡游修复与 K3s 首次 GitHub Actions 发布（9ffaa3a63 / 580f204be）

- **授权与范围**：按“更新部署”执行。发布 tag `v5.6.0`，对应 revision `9ffaa3a630b9da37a3b82f48c3fba6b75bd4eee3`，包含官网触屏巡游等待与滑动切幕修复。部署工作流修复提交 `580f204be` 已推送 `main`；本次未执行数据库迁移、小程序上传或 Nginx 配置变更。
- **发布门禁修复**：Deploy 原先后端门禁执行全量 `pytest tests/` 并在发布前失败。现改为复用 CI 的后端静态架构、就绪边界和云 OCR 画像回归套件，补齐测试环境、内存 SQLite、空 Redis/Sentry 与暂存目录变量；K3s 工具继续独立执行完整测试及严格 Kubernetes schema 校验。
- **GitHub Actions**：`d9e9fc22d` 与 `580f204be` 修复工作流后，Deploy run `52167904340` 全阶段成功，包含 resolve、test、两镜像构建、OCI 打包、受限 SSH 上传与服务器独立发布。运行证据：https://github.com/ly9098-prog/MemoGrad/actions/runs/52167904340
- **运行镜像**：backend 为 `ghcr.io/ly9098-prog/postgraduate-exam-ai-backend@sha256:5274e9bb1480d6945301d6198eb5ea4db49d07ecd2b72d9442467d01dfdedaff`，frontend 为 `ghcr.io/ly9098-prog/postgraduate-exam-ai-admin@sha256:a9354bee0e9e44cd72f8f64586f64419e61d001aea69546c1036064a6fb27819`。app/worker/scheduler 使用 backend 镜像，admin/web 使用 frontend 镜像；nginx/postgres/redis 镜像未变。
- **发布结果**：release_id `52167904340-1`，`result.json` 为 `status=succeeded`、`stage=complete`、`new_writers_started=true`、`recovered=false`。8 个 Deployment 均 1/1 就绪，Pod 均 Running 且 `restartCount=0`，无 `PENDING_RELEASE` 或残留 Job。备份与证书 timer 恢复 active/enabled，异机同步 timer 保持 inactive/disabled。
- **公网与浏览器验收**：`https://xzshub.top/health/live`、`https://api.xzshub.top/health/live`、`https://xzshub.top/welcome`、`https://admin.xzshub.top/welcome` 均返回 200。官网 `/welcome` HTML SHA-256 由 `00c03c8ca2d49c9396b2d8d759fdeab472430963fcfa7ca09545480e88bfd154` 变为 `5ea9a7e3f7d6717946a8a6cf19495032b2f0afa73bf704b5b637317564c55754`，引用的 17 个静态资源全部返回 200，其中 6 个为新构建 chunk。Chromium 在桌面 1365×900、触屏平板 834×1194、触屏手机 390×844 下均完成 3D 就绪、第二幕至第三幕切换及往返触屏滑动，控制台、页面与 WebGL 错误均为 0。
- **数据与主机状态**：生产 Alembic current/heads 均为 `v38_notification_channels (head)`，未执行迁移；根盘使用 27.14 GiB / 39.94 GiB，可用 12.80 GiB。
- **日志观察**：worker、scheduler、admin、web、nginx 近 15 分钟 ERROR/CRITICAL/FATAL/Traceback 匹配为 0。app 启动时记录 1 条 `Sentry init failed: Unknown option 'profiles_sample_rate'`，来自既有 `backend/app/core/sentry.py` 初始化代码，未阻塞启动、健康检查或本次发布，需单独处理。
- **回退点**：服务器保留发布前 Deployment 快照 `/opt/22408-ai/deploy/k3s/.generated/actions-52167904340-1/previous-deployments.json`，其中旧镜像为 backend `sha256:21969283f60a48045e6f33134668175603981c4138e79be444d1e13ff12269b6`、frontend `sha256:12d121f142ba234e6dc5ba09a422bce64fff93e8f8c19fd4b381e472f2ef05b1`。
- **边界**：已完成无头 Chromium 的桌面、触屏平板和触屏手机自动化验收，未在真实手机 Firefox 或 iPad Chrome 上复测；公开官网 `xzshub.top` 已验证 3D，`admin.xzshub.top` 保持既有管理端严格 CSP。

## 2026-12-03 — 学习报告 A1 重构、审查收尾与后端发布（7586a6fe / 79125039 / dfc8e51b / efbd1c3e / bf428885 / 24f8016e）

- **授权与范围**：按“再优化一轮细节和交互 → 代码审查 → 修复并清理死代码 → 提交然后更新部署”执行。学习报告改为双环与开放错因矩阵，错因统计新增 `by_subject[].type_counts`；清理旧图表控制器、未引用洞察构建器和不再使用的页面字段。仅同步 2 个后端运行文件 `app/schemas/error_diagnosis.py`、`app/services/error_diagnosis_service.py`，无依赖、Compose、Nginx 模板或 Alembic 迁移。
- **代码审查收口**：发现并移除 `dashboard.wxss` 错因矩阵高亮规则后的孤立 `}`；`test-v6-ui-refinements.js` 新增 WXSS 块平衡检查，避免同类无效样式再次进入提交。后端矩阵测试补充真实 `unknown` 行，验证 `type_counts` 与科目总数可推导，且未把未知原因伪装为已分类原因。
- **本地验证**：后端 `compileall`、Ruff、矩阵契约测试 1 项通过；小程序 v6 交互回归、v10 失分预算、组件路径 77 处引用、包质量、7 组渲染 fixture 108 项、render invariant 45 项通过；`git diff --check` 通过。
- **发布与运行验收**：生产使用缓存 `deploy.sh update` 替换 app/worker/scheduler 并重建 Nginx；镜像 app `sha256:fbfddef1…`、worker `sha256:ca76178e…`、scheduler `sha256:8deeb535…`，均 running、`restart=0`、OOM=false，app healthy。三角色容器内 2 个运行文件 SHA256 与本地 `c0384d3b…`、`b9db01f0…` 完全一致。内部 `/health/ready` 为 `{"status":"ok","degraded":false}`；`xzshub.top`、`api.xzshub.top` 的 live/health 与用户域 `/dashboard` 均 200；Alembic current/heads 均为 `v33_detached_wechat (head)`；近 30 分钟 ERROR/CRITICAL/FATAL/Traceback 匹配 0。OpenAPI 已包含 `type_counts`。
- **CI 门禁**：`bf428885` 将新增矩阵测试纳入固定 CI 清单，`24f8016e` 将学习报告 v6/v10 静态回归纳入 Reliability Gate。最终 `24f8016e` 的 CI、Reliability Gate、CodeQL 均为 success。
- **证据与回退**：证据 `<backup-dir>/learning-report-a1-79125039-20261203-223324/`，含前后容器/镜像/源码哈希、健康与 OpenAPI、Alembic、日志、CI 地址和 `rollback.txt`；回滚标签 `deploy-{app,worker,scheduler}:before-learning-report-a1-79125039-20261203-223324`。`.deploy-backend-revision=24f8016e`。后续 `dfc8e51b`、`efbd1c3e`、`bf428885`、`24f8016e` 只改小程序样式/回归、后端测试和 CI，后端运行面未变，无需二次重建。
- **边界**：小程序尚未上传微信平台，学习报告新界面需重新编译/发布后对用户可见；本轮未做微信开发者工具或真机交互验收。

## 2026-12-03 — 首页四科掌握度可靠证据聚合（e2ae0199）

- **授权与范围**：按“提交并部署”执行。提交 `e2ae0199 fix(study-hub): 修正科目掌握度可靠证据聚合` 已推送 `main`。仅同步 2 个后端运行文件 `app/schemas/study_hub.py`、`app/services/study_hub_service.py`，另同步同提交的 3 个测试文件；无依赖、Compose、Nginx 模板或 Alembic 迁移。
- **根因与修复**：计组不存在知识点缺失，135 个有效知识点、1056 道已审核题均有映射。旧实现将全部 92 个已观测知识点的置信度直接平均；47 个知识点仅 1 次观测，平均置信度 `0.2826`，长期低于 `0.3` 展示门槛。整科分数与置信度现只聚合达到可靠门槛的知识点，并要求至少 3 个可靠知识点；新增 `reliable_point_count`，`observed_point_count` 仍保留全部已练知识点。
- **本地验证**：后端 Study Hub、架构门禁与 OpenAPI 契约 136 项通过；小程序首页 15 项通过；Ruff、格式检查、`compileall` 和 `git diff --check` 通过。
- **发布方式**：生产源文件与本地父提交逐文件一致后同步，SHA256 全部一致；备份 `<backup-dir>/study-hub-mastery-e2ae0199-20261203-151921/backend-runtime-before.tgz`。标准 `deploy.sh update` 缓存构建并替换 app/worker/scheduler、重建并 reload Nginx，未执行数据库迁移。
- **运行验收**：app/worker/scheduler running、`restart=0`，app healthy；镜像 app `sha256:b36650e7a8c94e086d83b4f76f44988642a52491eba8383f0df3741de5109bd7`、worker `sha256:9482d124a079b6c06288e856accb51c6a1ea6e9abec9486777fab5ce5546bbcd`、scheduler `sha256:a5d8face86bfddb7ba7de1055137bba714d9d7d9b2e0877fab30340472360545`。容器内 2 个运行文件 SHA256 与提交一致；内部 `/health/ready` 返回 `{"status":"ok","degraded":false}`，xzshub.top、www.xzshub.top 跟随重定向、api.xzshub.top 的 `/health` 均 200；Alembic current/heads 均为 `v33_detached_wechat (head)`；三角色近 15 分钟日志无 ERROR/CRITICAL/FATAL/Traceback。
- **业务验证**：生产容器对用户 1 只读调用新聚合服务，计组返回 `status=developing`、`mastery_score=44.3`、`confidence=0.61`、`observed=92`、`reliable=30`，首页将显示 `44% / 持续巩固`。
- **证据与回退**：证据 `<backup-dir>/study-hub-mastery-e2ae0199-20261203-151921/`，含部署日志、前后容器/镜像/源码哈希、健康与业务投影、`release-images.yml`、`rollback-images.yml`、`rollback.txt`。回滚标签 `deploy-{app,worker,scheduler}:before-study-hub-e2ae0199-20261203-151921`；`.deploy-backend-revision=e2ae0199`。

## 2026-12-03 — 错题本 AI 洞察证据与行动建议（1522d588）

- **范围**：延续用户已授权的代码审查、根因修复、提交推送和后端部署流程。洞察从科目汇总改为版本绑定的具体错题、真实作答和复习证据，模型建议包含可验证引用、练习方法与自测标准；服务端统计掌握题数，前端区分规则/模型分析。详细实现与限制见 `docs/backend/wrong-book-ai-insights-v2.md`。
- **发布**：已推送 `main` 的 `1522d588`。部署前14个运行文件的生产基线与本地父提交一致；代码备份为 `/root/memograd-release-1522d588/backend-app-before.tgz`，SHA256 `8c452d9c20f16c19bb62b243dd62c50509a957ff714412619c4dc769cb0e8ced`。仅增量同步14个后端运行文件，使用标准 `deploy.sh update` 缓存构建和更新app/worker/scheduler及Nginx，无依赖、数据库schema或数据迁移。
- **本地验证**：证据/接口/统计架构/后台任务43项通过；统计服务与计费、账号注销和账号统一回归分别通过。小程序相关142项、页面/模块架构门禁、组件路径、会话缓存和既有渲染回归通过。独立审查发现的代表题版本错配、退出缓存残留、考试期间缓存展开和只读预览付费追问入口已修复并定向复核无遗留finding。GitHub本次运行尚未完成，不能据此宣称CI通过。
- **验收**：标准部署脚本的app/Nginx健康和scheduler进程检查通过；生产容器中使用只读PostgreSQL事务和不存在的用户进行证据查询冒烟，通过，并确认版本2及新增接口加载。真实模型建议语义效果、微信开发者工具/真机体验未验收。
- **小程序**：源码已推送，尚未上传微信平台发布，新洞察详情和代表题入口需发布小程序后用户可见。
- **最终确认**：容器内14个文件SHA256与 `1522d588` 一致，`.deploy-backend-revision=1522d588`；公网跟随域名重定向后的 `/health/live` 返回200，内部 `/health/ready` 返回200且 `degraded=false`。生产未保留本轮新命名的旧镜像标签，回退依据部署前源码备份和原有构建流程。GitHub发现新增入口的固定委托数量断言未同步，已在 `332fa396` 更新，并通过完整错题本/详情Node测试组；该提交仅变更测试，不需再次部署后端，远端检查仍待完成。

## 2026-12-02 — 复习结果知识点、AI 复盘事实校验、刷题页 LaTeX 修复（4e060872）

- **授权与范围**：按“代码审查 → 修复并清理死代码 → 提交并推送 → 部署后端”执行。后端生产自 `025054de` 更新至 `4e060872`，仅同步运行面 6 个文件：`app/ai/answer_grounding.py`、`app/schemas/review_scheduler.py`、`app/services/ai/analysis_answer_check.py`、`app/services/ai/analysis_validation.py`、`app/services/ai_service.py`、`app/services/review_scheduler.py`。无依赖变更、无 `Dockerfile`/Compose/脚本变更、无 Alembic 迁移。
- **根因与修复**：① 今日复习接口从不返回知识点且小程序丢弃该字段——后端按 revision 复用 `load_revision_kp_names` 批量装载 `knowledge_points`（本地库 4092 道 active 题的最新版本均有知识点，无需补数据）。② 单选解析被 grounding 矛盾检测误判为漏选（“正确答案12，你漏选了12”“B树/C语言”），重新生成恒失败——改为无确定缺漏事实不判矛盾、选项键独立 token 识别并排除 CJK 术语、数值文本不参与扫描、`answer_check` 允许权威选项文本等价回填。③ 刷题页裸下标 `_10` 已在源码修复并在本轮之前提交，设备端需重新构建小程序。
- **变更前校验**：服务器 6 个文件 sha256 与 `025054de` 完全一致（无本地漂移），同步后与本地 HEAD 逐文件 sha256 一致，属最小增量替换。
- **部署与回滚**：使用标准 `deploy.sh update`（缓存构建 app/worker/scheduler，重建并 reload Nginx，未 `git pull`、未迁移）。变更前为 `deploy-{app,worker,scheduler}:latest` 打回滚标签 `before-review-kp-ai-latex-20261202-235423`。部署后 app 容器 `restart=0` 且 healthy，worker/scheduler `restart=0`；容器内 6 文件哈希与提交一致；公网 `https://xzshub.top/health` 与 `https://api.xzshub.top/health` 均 200，内部 `/health/ready` 返回 `{"status":"ok","degraded":false}`；三角色近段日志无 traceback/critical/fatal。`.deploy-backend-revision=4e060872`。
- **仍未生效**：小程序 UI 部分（练习结果展示知识点、今日复习刷题页 LaTeX）需重新构建并在微信开发者工具/平台发布后对用户生效；本轮仅部署后端，未发布小程序。Issue 2（AI 复盘重新生成）为纯后端，已随本次部署生效。

## 2026-12-01 — 练习结果与详情预览后端边界（86d1e1cb / b9542f08）

- **授权与范围**：按“提交然后更新部署”执行。生产仅同步后端运行面 `backend/app/api/v1/questions.py` 与 `backend/gunicorn.conf.py`；题目详情接口增加可选正整数 `question_version_id`，并返回真实作答版本，避免旧作答与新题版本混用。小程序源码、测试与 CI 清单已提交在功能修订中，但生产服务器更新不包括微信客户端发布。
- **首发与修复**：`86d1e1cb` 首次构建替换后，服务健康但启动日志出现 Gunicorn 26 默认控制套接字无法写入非 root `$HOME/.gunicorn` 的 ERROR。该套接字未被本部署使用；提交 `b9542f08` 显式设置 `control_socket_disable = True`，在生产 Gunicorn 26.2.0 执行 `--check-config` 通过后再次发布，启动错误消失。
- **发布方式**：缓存执行 `deploy.sh update`，重建 Nginx 并替换 app／worker／scheduler。最终镜像为 app `sha256:3234b5c774bf1599ecc134b843a763d0b2a5bf598da26c0fe437ce7392134f0d`、worker `sha256:4754e415eca2115630455d9c4f0533919528899904615d2036f8c98f3348d829`、scheduler `sha256:3bdd7e50ffb2a9ab7c81aea245f6c0ce01b14790eac242a6f8de4a8ddb4a155c`；三容器 running、`restart=0`，app healthy。
- **运行验证**：三角色内题目接口源码 SHA256 与本地一致（`903b243d…`），Gunicorn 配置 SHA256 一致（`2e889941…`）；OpenAPI 中 `question_version_id` 为可选 query 参数且 `exclusiveMinimum=0`。内部 `/health/live` 与 `/health/ready` 均 200，readiness `degraded=false`；公网用户域 live、API health/live 三个端点均 200；最终相关日志 ERROR／CRITICAL／FATAL／Traceback 为 0。
- **数据库与配置**：Alembic current/heads 均为 `v33_detached_wechat (head)`，未执行迁移。`backend/.env`、生产 Compose、部署脚本与 Nginx 模板哈希与发布前一致。admin／web／postgres／redis 保持原容器；Nginx 按脚本重建。根盘 29G/40G（71%），剩余 12G。
- **备份与回退**：证据 `<backup-dir>/practice-result-review-86d1e1cb-20261201-031452/`，含部署前后容器/镜像、运行时源码哈希、健康/OpenAPI/Alembic/日志检查、受保护配置哈希、部署日志和 `rollback.txt`；回滚标签 `deploy-{app,worker,scheduler}:before-practice-result-review-86d1e1cb-20261201-031452`。`.deploy-backend-revision` 更新为 `b9542f08`。
- **边界**：本轮未推送 Git、未上传或发布微信小程序、未执行真机验收、未连接真实用户账号完成详情版本接口的交互烟测。

## 2026-11-30 — 依赖升级上线（27ae1704：PyMuPDF 2.2 / FastAPI 0.165 / pgvector 0.5.1 / cos-sdk 1.9.46 / zustand 5.1 / tailwind-merge 3.7.1）

- **授权与范围**：按“需要部署，确认不回滚”执行。发布内容为 `58b35b21`、`d8e153ba`、`27ae1704` 三个依赖提交，仅同步 4 个依赖清单（`backend/requirements.txt`、`backend/requirements.lock`、`admin-frontend/package.json`、`admin-frontend/package-lock.json`），其余服务器源码维持 `2ddbffaf` 基线；未改数据库结构、Nginx 模板与 `.env`。
- **回滚点**：镜像标签 `deploy-{app,worker,scheduler,admin}:before-deps-27ae1704-20261130-deps`；文件与旧 revision 备份 `<backup-dir>/deps-27ae1704-20261130-deps/`。
- **首次尝试中断**：`update-all` 在 admin 前端 `npm run build` 阶段内存耗尽（3.6G 无 swap），SSH 与站点失联约 25 分钟，用户重启服务器后恢复。中断时后端三镜像已构建完成但容器未替换，admin 未替换。
- **恢复措施**：新增 2G `/swapfile` 并 `swapon`，避免 Next.js 构建再次触发 OOM；随后按服务分步发布。
- **发布方式**：`deploy.sh update` 替换 app／worker／scheduler 并重建 Nginx + reload；`update-admin`、`update-web` 分别替换前端容器。
- **运行时验证**：`deploy-app-1` 内 `fastapi 0.165.0`、`pgvector 0.5.1`、`cos_python_sdk_v5 1.9.46`、`pymupdf 2.2`（`import pymupdf` 0.278s，2.0 时期为 0.680s）；admin/web 镜像内 `zustand ^5.1.0`、`tailwind-merge 3.7.1`。
- **服务验证**：6 个业务容器 running、`restart=0`，app healthy；容器内 `/health/live` 200；公网 `www`/`admin` 域 200、`/health/live` 200；worker 日志正常初始化 v2 Dispatcher 与 prewarm；内存占用 app 283.7MiB/512MiB、worker 106MiB/384MiB。
- **版本标记**：`.deploy-revision` 更新为 `27ae1704`；服务器 4 个依赖文件 md5 与提交逐一核对一致。
- **边界**：未推送本轮 `main` 的本地合并历史，未部署小程序，未做登录态全流程验收。

## 2026-11-30 — 生产磁盘深度清理（保留构建缓存）

- **授权与范围**：按“清理服务器磁盘空间，镜像构建缓存不能清，旧备份可以清，悬空镜像可以清和部署无关的内容可以清”执行。仅运维清理，无代码、镜像构建、数据库迁移与容器替换；8 个业务容器全程未重启。
- **旧镜像**：按“保留当前版本、上一版回滚镜像、运行中的基础镜像”策略删除 211 个历史版本标签（235→21 个镜像），并清理 2 个悬空镜像层（116.1MB）；保留 `deploy-app/worker/scheduler:latest`、`deploy-admin:learner-review-fixes-c3c56d0a`、上一版 `practice-batch-revision-a958f86b`、`back-to-top-align-571c4d0d`、`pgvector/pgvector:pg15`、`redis:7-alpine`、`nginx:1.25-alpine`、`moby/buildkit`、`node:22-alpine`、`alpine` 基础层。
- **部署无关内容**：删除 4 个 8 天前退出的 preflight/restore 测试容器；删除 4 个无容器引用的匿名遗留卷（381.3MB，含 3 个 pgvector 空数据目录与 1 个旧 unified 恢复卷）；删除无脚本引用的 `deploy-backup:latest` 镜像；删除 `/data/build/practice-mistakes-9c3842d6` 旧前端构建产物（126MB）与 9 月旧清理记录目录；清理 `/tmp` 中 7 天前的部署日志与一次性脚本。
- **日志**：`logrotate -f` 轮转，`messages`/`secure`/`cron` 各截断至保留最近 2MB，`journalctl --vacuum-size=64M`；`/var/log` 由 523MB 降至 93MB。
- **保留**：Docker 镜像构建缓存 **未清理**（297 条 / 11.06GB，可回收 8.55GB）；`deploy_pgdata_prod`、`deploy_redisdata_prod`、`deploy_*_data` 全部业务卷未动；`<backup-dir>` 中最新两版发布证据与 `postgres`/`redis` 备份目录未动；`<deploy-root>` 部署目录与受保护配置未动。
- **补充清理**：再删除 2 个遗留 `memograd-frontend` 镜像与 2 个 2 年前 `deploy-nginx` 旧标签（运行中的 `nginx:1.25-alpine` 保留）。
- **结果**：根盘 36G/40G（89%，4.8G 可用）→ 22G/40G（55%，19G 可用），释放约 14GB；镜像 235→15 个。
- **验证**：8 个业务容器 running、`restart=0`；公网 `api.xzshub.top/api/v1/health`、用户域与 Admin 域 `/practice`、`/mistakes` 均 200；容器内 `/health/live`、`/health/ready` 200 且 `degraded=false`；postgres `accepting connections`、redis `PONG`；admin/app 近 20 分钟日志 error/traceback 均为 0。
- **证据**：`<backup-dir>/disk-cleanup-20261130-0511/`，含清理前后 `df`、`docker system df`、镜像/容器/卷清单、删除计划与删除结果、轮转日志、`summary.txt`。

## 2026-11-30 — 刷题恢复与错题复习缺陷修复（c3c56d0a / 56bada81）

- **授权与范围**：按“需要”授权提交并更新生产部署，交付本轮代码审查后的 BUGS、内聚耦合与复用性修复。前端 `c3c56d0a` 涉及 32 个文件，后端 `56bada81` 涉及 5 个文件；数据库结构、Nginx 模板、认证配置与受保护 `.env` 未改。
- **缺陷修复**：`safeReturnTo` 拒绝 ASCII 控制字符并校验最终 origin，关闭 `return_to=%2F%09%2Fevil.example` 可跳外域的开放重定向；`shouldOfferPracticeResume` 仅接受 `answering`/`submitting`，交卷后不再提示“未交卷”；提交快照（sessionId/payload/finishedAt）随草稿持久化，服务端已成功但响应丢失时可幂等重试；新增 `SET_USED_TIME` 覆盖语义，退出练习不再丢当前题用时，开始页停留时间不再计入练习时长；草稿恢复上限改为 token TTL 减 5 分钟。
- **错题复习**：后端 `/wrong-questions` 新增 `due_only`，复用 `_wrong_next_review_subquery()` 同时完成到期过滤与排序，删除重复的 `_wrong_due_condition`；前端由“最多 20 次串行分页扫描 + 客户端到期过滤”改为单次 `page_size=100` 并按一级科目分组，消除跨科目复习失败与静默漏题；错因筛选统一为后端九类 canonical taxonomy。
- **复用与死代码**：新增 `lib/question-images.ts`、`lib/learner/question-text.ts`、`lib/learner/practice-prefs.ts` 共享模块，`QuestionAnswerDisplay` 移出 `/questions` 路由私有目录；清理 `ScoreRing`、`LegacyQuestionImages`、`shanghaiTodayEnd`/`isWrongQuestionDue`/`sortWrongQuestionsByDue`、`commonSubjectAncestor`、`WrongQuestionErrorType`、不可达 `lg:hidden` 按钮、`traceId`、`data-practice-summary`、`settle` 导出等死代码。
- **验证（提交前）**：`npm run typecheck`、生产构建、`git diff --check`、后端 `ruff check` 通过；`npx vitest run` 2461 通过、1 失败为既有无关项（`account-settings.test.ts` 文案断言，由 `36b56ddd` 引入）；后端聚焦 pytest 98 项通过；ESLint 0 error / 77 warning（基线 79）。
- **发布方式**：后端由标准 `deploy.sh update` 缓存构建并替换 app/worker/scheduler，重建 Nginx 并 reload，三容器 running、`restart=0`，app healthy，未执行数据库迁移（Alembic current/heads 均为 `v33_detached_wechat (head)`）。前端因生产机内存仅 3.6G，沿用本机生产构建 + 服务器轻量镜像封装：镜像 `sha256:dfd113f22bb6065062ae7467bf047d6a9542cfbf4ed38a0c6bf05b95f1cc34ed`，admin/web 均运行 `deploy-admin:learner-review-fixes-c3c56d0a`，`restart=0`，BUILD_ID `O-Yku23Fk_Mv_zDvo1NMb`。
- **验证（发布后）**：轻量容器预检 `/practice`、`/mistakes`、`/dashboard`、`/account/login`、`/login` 均 200；8 个公网入口正常（`/practice`、`/mistakes`、API health 200，根路径与 `/login` 307 到登录/仪表盘属预期）；`check-auth-domains.py` 18/18 通过且 `ok=true`；`/practice` 15 个、`/mistakes` 16 个当前 JS 在用户域、Admin 域与本地构建三方 SHA256 全部一致；构建产物无 `http://localhost:8000` 等开发地址；无会话浏览器访问四个入口均按预期重定向到登录页，无页面 JS 异常；admin/web/app/worker/scheduler 均 running、`restart=0`，近 15 分钟日志无 error/traceback/fatal。
- **边界**：未推送远端、未部署小程序、未使用生产账号完成登录态全流程验收；根盘 90%→89%。
- **证据与回退**：`<backup-dir>/learner-review-fixes-c3c56d0a-20261130-0457/`，含发布前后容器/镜像/revision、受保护配置哈希、构建产物与 BUILD_ID、镜像预检、公网检查、域名边界、日志扫描、`release-images.yml`、`rollback-images.yml`、`rollback.txt`、清理清单与清理结果；回滚标签 `deploy-admin:before-learner-review-fixes-c3c56d0a-20261130-0457`、`deploy-web:before-learner-review-fixes-c3c56d0a-20261130-0457`。`.deploy-revision=c3c56d0a`。

## 2026-11-30 — 返回顶部按钮对齐练习侧栏（571c4d0d）

- **授权与范围**：按“返回顶部按钮移动位置，移到图示的居中位置”执行。仅修改 `admin-frontend/src/components/learner/practice/practice-session.tsx` 一个文件；后端、数据库、Nginx 和认证配置未改。
- **实现**：桌面端按钮不再贴页面右缘，改为与练习页右侧 292/320px 进度栏的中线精确对齐；通过练习根容器 CSS 变量复用栅格栏宽，避免在按钮上重复维护魔法宽度。移动端仍保持视口水平居中。按钮维持 48×48px，距底部 32px。
- **验证**：`tsc --noEmit`、生产构建通过；ESLint 0 错误（79 项既有 warning）；全量 Vitest 2454/2455 通过，唯一失败仍为既有账号页“使用/共享”文案断言，与本次改动无关。生产浏览器只读 mock 在 1920/1440/1280/1024 宽度下按钮中心与侧栏中心均一致（1722/1242/1082/840），390px 移动端居中；3 秒后自动隐藏，重新滚动后点击可回到顶部（`scrollTop=0`）。
- **提交**：`571c4d0d fix(practice): 对齐返回顶部按钮与练习侧栏`，位于本地 `main`，未推送远端。
- **发布方式**：本机生产构建 + 服务器轻量镜像封装。镜像 `sha256:7e39ecbb0edc06948172607fcb8a6ff391f3172877fb988811291de1c62234e2`，admin/web 均运行 `deploy-admin:back-to-top-align-571c4d0d`，`restart=0`；BUILD_ID 均为 `Nu-UbiPH5hQFT7aO9PaQy`。
- **验证与边界**：部署前轻量容器 `/practice`、`/mistakes`、`/dashboard`、`/account/login`、`/login` 均 200；部署后 8 个公网入口 200、18/18 域名边界通过、`/practice` 15 个 JS 在用户域/Admin 域/本地构建三方哈希一致；admin/web 近 10 分钟日志无 error/exception/traceback/fatal。无数据库迁移；app/worker/scheduler/postgres/redis/nginx 未替换，受保护 `.env`、Compose 哈希未变；根盘 90%（4.3G 可用）。未推送、未部署小程序、未使用生产账号完成完整登录态操作。
- **证据与回退**：`<backup-dir>/back-to-top-align-571c4d0d-20261130-0309/`，含发布前后容器/镜像/revision、源码哈希、构建产物、镜像预检、公网检查、静态 chunk 哈希、域名边界、生产浏览器截图与 `verification.json`、`release-images.yml`、`rollback-images.yml`、`rollback.txt`；回滚标签 `deploy-admin:before-back-to-top-align-571c4d0d-20261130-0309`、`deploy-web:before-back-to-top-align-571c4d0d-20261130-0309`。`.deploy-revision=571c4d0d`。

## 2026-11-30 — 批量提交 revision 题目 ID 契约修复（a958f86b）

- **授权与范围**：按“修复报错”“提交并更新部署”执行。仅后端 3 个运行文件与 3 个测试文件变更：`batch_submission.py`、`batch_persistence.py`、`batch_wrong_book.py` 及对应回归测试；数据库、admin/web、Nginx 模板和认证配置未改。
- **根因**：批量提交已改为基于不可变 `QuestionRevisionView`，但批改、PracticeRecord 落库、错题诊断仍读取 ORM `Question.id`，生产真实流量在 `POST /api/v1/practice/batch-submit` 抛出 `AttributeError: 'QuestionRevisionView' object has no attribute 'id'` 并返回 500。
- **修复**：三处统一改用 `question_id`；新增 `tests/practice/test_batch_submission_revision_view.py`，使用真实 `QuestionRevisionView` 覆盖批改、响应构建、错题诊断。相关 practice 1132 项、API 50 项通过，Ruff、格式化与 `git diff --check` 通过。
- **提交**：`a958f86b fix(practice): 修复批量提交 revision 题目 ID 契约`，位于本地 `main`，未推送远端。
- **发布方式**：同步 6 个文件到 `<deploy-root>` 并 SHA256 核对；标准 `deploy.sh update` 缓存构建并替换 app/worker/scheduler，重建 Nginx 并 reload。app/worker/scheduler 镜像分别为 `sha256:bd5d615d2d1d5be6df895ff125198c2ecceff8beed27076c10ff480581d58f82`、`sha256:59d35d291ae4e8e2748cd8cf76b3c910682b9e19d35fe620bb7aea58f7ef01b2`、`sha256:7026c940588ad1f0699b26028be30fbb310703858c873e9ad8d8b19a19d770`，三容器 running、`restart=0`，app healthy。
- **验证**：部署后真实生产流量 `POST /api/v1/practice/batch-submit` 返回 200（此前同一请求 500），耗时 359ms；容器内 revision-view 烟测通过；三个公网 health 入口均 200；app/worker/scheduler 近 10 分钟 ERROR/CRITICAL/FATAL/Traceback/AttributeError 均为 0；Alembic current/heads 均为 `v33_detached_wechat (head)`，无迁移。
- **边界**：admin/web 仍运行 `deploy-admin:mistakes-review-ux-4debadf5`，postgres/redis/nginx 容器未替换；`.env`、Compose、部署脚本与 Nginx 模板未修改。未推送、未部署小程序、未使用生产账号完成完整刷题全流程验收。
- **证据与回退**：`<backup-dir>/practice-batch-revision-a958f86b-20261130-025605/`，含发布前后容器/镜像/revision、源码哈希、部署日志、烟测/健康/日志检查、`release-images.yml`、`rollback-images.yml` 和 `rollback.txt`；回滚标签 `deploy-{app,worker,scheduler}:before-practice-batch-revision-a958f86b-20261130-025605`。`.deploy-revision=a958f86b`。

## 2026-11-30 — 错题本公式、学科层级与统一复习（4debadf5）

- **授权与范围**：按“英文变量名中文化、数学公式用 LaTeX/KaTeX 渲染”“去掉按科目复习，统一全部复习并提供 10/20/30/全部 题数”“优化学科下拉层级”“输入框问题”执行。仅 `admin-frontend/` 9 个文件变更；后端、数据库、Nginx 和认证配置未改。
- **公式与中文化**：错题卡片题干由纯文本改为 `MathFormula`/KaTeX 渲染，`A_0`、`A_{15}`、`4K×4` 等上下标和乘号正常排版；同时保留详情抽屉原有的公式渲染。复核页面可见文本，英文下划线变量为 0；`knowledge_gap`、`misread`、`calculation_error` 等错因均已映射为中文。
- **统一复习**：移除“按科目复习”下拉，改为 `10 / 20 / 30 / 全部` 四档题数选择和一个统一复习按钮。点击后按当前筛选分页读取错题列表，按到期时间升序、错题次数降序筛选今日到期题；同一父科目下的子科目合并为一个批次，取最深公共父科目作为练习范围，单次最多 50 题。实测 30 道到期题生成 30 个唯一题目 ID，以 `subject_id=2`（计算机综合）进入练习并正常加载 0/30；跨一级科目时提示先在筛选中选择一个科目范围。
- **学科下拉层级**：父科目加粗并在右侧显示方向数；子方向缩进 18px，增加 L 形连接线，不再使用“— ”文本前缀。下拉高度上限 320→420，11 个选项完整显示不截断。
- **输入框**：知识点筛选输入框统一为 40px 高，与科目下拉、日期选择器对齐；左侧增加搜索图标，有内容时显示清除按钮，支持回车提交和 `Enter` 键语义。
- **提交**：`b5a7cba7 feat(mistakes): 统一复习入口并完善公式与筛选层级`，随后 `4debadf5 fix(mistakes): 完整展示学科下拉层级`；均位于本地 `main`，未推送远端。
- **发布方式**：本机生产构建 + 服务器轻量镜像封装。最终镜像 `sha256:7933ae528f9e6e6aedef2304cbc373b4c51e3725a302e362cd559b0ba63ec027`，admin/web 均运行 `deploy-admin:mistakes-review-ux-4debadf5`，`restart=0`；BUILD_ID 均为 `ImCLOHbiVlkGkokV4kyZ7`。b5a7cba7 的发布证据与镜像保留，最终线上为 4debadf5。
- **验证**：27 项相关 Vitest、类型检查、生产构建通过；Impeccable 检测 0 项。8 个公网入口均 200，18/18 域名边界检查通过且 `ok=true`；`/mistakes` 当前 16 个 JS 在用户域、Admin 域与本地构建三方 SHA256 全部一致。生产浏览器只读 mock 验收：三个筛选控件均 40px；可见英文下划线变量 0；两张公式卡片各渲染 4 个 KaTeX 节点；学科下拉 11 项完整、子项缩进 18px；清除按钮可用；选择“全部”后 URL 为 `subject_id=2&count=30`、30 个唯一题目 ID、返回 `/mistakes`，练习页加载 0/30；控制台错误 0。admin/web 近 15 分钟日志无 error/traceback/fatal。
- **边界**：无数据库迁移；app/worker/scheduler/postgres/redis/nginx 未替换，受保护 `.env` 与 Compose 哈希未变；生产源文件已同步并 SHA256 核对。未推送、未部署小程序、未使用生产账号完成真实登录态全流程验收。
- **证据与回退**：最终证据 `<backup-dir>/mistakes-review-ux-4debadf5-20261130-0232/`，含发布前后容器/镜像/revision、源码哈希、构建产物、隔离预检、公网检查、静态 chunk 哈希、域名边界、`release-images.yml`、`rollback-images.yml` 和 `rollback.txt`；回滚标签 `deploy-admin:before-mistakes-review-ux-4debadf5-20261130-0232`、`deploy-web:before-mistakes-review-ux-4debadf5-20261130-0232`。`.deploy-revision=4debadf5`。

## 2026-11-30 — 刷题设置布局与错题层级交互优化（7fe8667c）

- **授权与范围**：按“刷题设置页现在又太小了”“01、02、03 模块的比例不协调”“错题的标题和内容分级不明显”“错题的右侧无法点击跳转”“更新部署后清理服务器磁盘，不清理镜像构建缓存，可清理旧备份”执行。仅 `admin-frontend/` 6 个文件变更：`practice-setup.tsx`、`mistakes-list.tsx`、`mistakes-overview.tsx`、`mistakes-workspace.tsx`、`learners/mistakes.ts` 及其测试；后端、数据库、Nginx 和认证配置未改。
- **刷题设置页**：桌面内容宽度由 `max-w-6xl` 扩至 `max-w-[1400px]`；高屏（≥900px）下配置卡最小高度按 `100dvh - 12rem` 填充，并把 01/02/03 三段按内容权重 `3.2:3:1` 分配剩余高度。1920×1080 实测三段高度 380/359/147，配置卡 888、页面无滚动；1280×800 仍为 272/232/110，主区 `scrollHeight=clientHeight=800`，不重新引入滚动条。
- **错题层级**：任务流组头提升为 14px/600 并在题数外增加独立胶囊与分隔线；题干预设为 15px/500、最大宽度 880px，元信息保持 11px；错因代码由原始英文映射为“知识点不会 / 审题错误 / 计算错误”等中文，未知代码回落“未分类”。卡片改为整行覆盖按钮，右侧状态、掌握环和空白区域均可打开详情；详情/重练按钮提升为带文字的动作并保持独立点击。
- **右侧跳转**：“复习顺序”各分组改为可点击行，点击后切换到任务流并平滑滚动到对应分组；空分组保持禁用。已掌握分组显示箭头提示，避免看起来可点但无响应。
- **提交**：`7fe8667c fix(learner): 优化刷题设置布局与错题层级交互`，位于本地 `main`；未推送远端。
- **发布方式**：本机生产构建 + 服务器轻量镜像封装，生产机不执行 `npm ci` 或 Next 构建。新镜像 `sha256:9d56428d965075be31ff1c4ee6db57066869e39230f56a560423c8bb389597d3`，admin/web 均运行 `deploy-admin:practice-layout-7fe8667c`，`restart=0`；BUILD_ID 均为 `WFoK6s-HN2MAqzzVL7T17`。生产源文件已同步 6 个并 SHA256 核对。
- **验证**：相关 23 项 Vitest、类型检查、生产构建通过；Impeccable 检测 0 项。8 个公网入口均 200，18/18 域名边界检查通过且 `ok=true`；`/practice` 当前 15 个 JS 在用户域、Admin 域与本地构建三方 SHA256 全部一致。生产浏览器只读 mock 验收：三段比例正常、两档视口均无滚动；点击“高频错题”后目标组顶部为 16px；点击卡片最右侧可打开“错题详情”，详情含题干且不含 `knowledge_gap` 原始代码；控制台错误 0。admin/web 近 15 分钟日志无 error/traceback/fatal。
- **磁盘清理**：按“保留当前与上一版、11 月 29 日以来备份、`postgres`/`redis`”策略，删除 36 个早于 2026-11-29 的备份目录（688.6MB），并移除 `practice-compact-15cc2a8f`、`subject-tree-ab952e4d` 两版旧前端备份中的冗余 `image/` 与构建包（235.6MB）；旧回滚镜像标签仍保留。`<backup-dir>` 1.7G→682M，根盘可用 4.5G→5.5G（89%→87%）。**未清理 Docker 镜像构建缓存，未删除运行镜像或卷**。
- **边界**：无数据库迁移；app/worker/scheduler/postgres/redis/nginx 未替换，受保护 `.env` 与 Compose 哈希未变；清理清单见证据目录 `cleanup-plan.json` 与 `cleanup-result.json`。未推送、未部署小程序、未使用生产账号完成真实登录态全流程验收。
- **证据与回退**：`<backup-dir>/practice-layout-7fe8667c-20261130-0158/`，含发布前后容器/镜像/revision、源码哈希、构建产物、隔离预检、公网检查、静态 chunk 哈希、域名边界、清理前后磁盘、`release-images.yml`、`rollback-images.yml` 和 `rollback.txt`；回滚标签 `deploy-admin:before-practice-layout-7fe8667c-20261130-0158`、`deploy-web:before-practice-layout-7fe8667c-20261130-0158`。`.deploy-revision=7fe8667c`。

## 2026-11-30 — 刷题退出返回与错题分级展示（13ad7d09）

- **授权与范围**：按“退出按钮为什么返回的不是练习配置页而是首页”“选择题量滑块时鼠标没有变成手”“/mistakes 页面数据没有分级、数据太散乱”执行。仅 `admin-frontend/` 4 个文件变更：`practice-workspace.tsx`、`ui/slider.tsx`、`mistakes-list.tsx`、`mistakes-workspace.tsx`；后端、数据库、Nginx 和认证配置未改。
- **实现**：练习默认退出目标由 `/dashboard` 改为 `/practice`；退出时中止在途请求、清空提交快照、重置状态、重新读取草稿并展示“上次练习未交卷”恢复卡，不再自动打开退出题目；来自 `/mistakes` 等深链的 `return_to` 保持原目标。题量滑块根节点、轨道、手柄统一 `cursor-pointer`，禁用态为 `cursor-not-allowed`。“全部错题”新增按科目分组列表，组头显示科目与题数，组内卡片移除重复科目名；每页由 20 调至 50，减少跨科目分页碎片，任务流视图保持原有优先级分组。
- **提交**：`13ad7d09 fix(practice): 修复退出返回并优化错题分级展示`，位于本地 `main`；未推送远端。
- **发布方式**：本机生产构建 + 服务器轻量镜像封装，生产机不执行 `npm ci` 或 Next 构建。新镜像 `sha256:44c2706d86c6f19469704521b7fafe901ea7fe881cf09f208d8f1675657cb290`，admin/web 均运行 `deploy-admin:practice-exit-group-13ad7d09`，`restart=0`；BUILD_ID 均为 `ONo3RWasPZpOC8LFiqSyK`。
- **验证**：相关 23 项 Vitest、类型检查、生产构建通过；Impeccable 检测 0 项。8 个公网入口均 200，18/18 域名边界检查通过且 `ok=true`；`/practice` 当前 15 个 JS 在用户域、Admin 域与本地构建三方 SHA256 全部一致。生产浏览器只读 mock 验收：滑块三层 `cursor=pointer`；开始练习后退出仍停留在 `/practice`，配置页可见且恢复卡出现；错题全部视图组头为“数据结构、高数、计算机组成原理、英语”，首卡不再重复“数据结构 ·”，移动端主区 `scrollHeight=2565/clientHeight=812` 可正常滚动；控制台错误 0。admin/web 近 15 分钟日志无 error/traceback/fatal。
- **边界**：无数据库迁移；app/worker/scheduler/postgres/redis/nginx 未替换，受保护 `.env` 与 Compose 哈希未变；生产源文件已同步 4 个并 SHA256 核对；根盘 89%（4.8G 可用）。未推送、未部署小程序、未使用生产账号完成真实登录态刷题全流程验收。
- **证据与回退**：`<backup-dir>/practice-exit-group-13ad7d09-20261130-0052/`，含发布前后容器/镜像/revision、源码哈希、构建产物、隔离预检、公网检查、静态 chunk 哈希、域名边界、`release-images.yml`、`rollback-images.yml` 和 `rollback.txt`；回滚标签 `deploy-admin:before-practice-exit-group-13ad7d09-20261130-0052`、`deploy-web:before-practice-exit-group-13ad7d09-20261130-0052`。`.deploy-revision=13ad7d09`。

## 2026-11-30 — 刷题配置页紧凑化与答题界面精简（15cc2a8f）

- **授权与范围**：按“高度有些偏高导致重新滚动条”“题目左上角的冗余文本过多”“底部这块内容移除”“返回顶部按钮左移达到居中并放大”执行。仅 `admin-frontend/` 3 个文件变更：`practice-setup.tsx`、`subject-tree-picker.tsx`、`practice-session.tsx`；后端、数据库、Nginx 和认证配置未改。
- **实现**：配置页把章节编号与标题并入一行，压缩科目/模式/题量区块的上下留白，科目子方向在宽屏改为四列，独立科目改为两列紧凑选项；1280×800 下主区域 `scrollHeight=clientHeight=800`，不再出现滚动条。题目卡片头部移除重复的“第 X / Y 题”和知识点行，仅保留序号徽标、题型与作答状态；删除题目列表末尾“已到最后一题”整块；返回顶部按钮由右下角改为底部居中，尺寸 40→48px，图标同步放大。
- **提交**：`15cc2a8f fix(practice): 压缩配置页高度并精简答题界面`，位于本地 `main`；未推送远端。
- **发布方式**：本机生产构建 + 服务器轻量镜像封装，生产机不执行 `npm ci` 或 Next 构建。新镜像 `sha256:3833dca9f842be0352179ae85e68da850536d3dcab62372a8eb66d0eaf3813b9`，admin/web 均运行 `deploy-admin:practice-compact-15cc2a8f`，`restart=0`；BUILD_ID 均为 `WUJsCDkLebg0uCMZavoR6`。
- **验证**：类型检查、生产构建、18 个相关测试通过；Impeccable 检测 0 项。7 个公网入口均 200，18/18 域名边界检查通过；新静态 chunk `38ae15ub1u9v-.js` 用户/Admin/本地三方 SHA256 均为 `88b65621e00dacddea16b6c04a2cc0f029556d8d98b1f38dc61f9bf632c2e1c9`。生产浏览器只读 mock 验收：配置页 1280×800 无纵向滚动，旧题号文本、知识点行和“已到最后一题”均不存在，返回顶部按钮 48×48、中心 x=637（视口中心 640），控制台错误 0。
- **边界**：无数据库迁移；app/worker/scheduler/postgres/redis/nginx 未替换；生产源文件已同步并哈希核对；未推送、未部署小程序、未使用生产账号完成真实刷题全流程验收。
- **证据与回退**：`<backup-dir>/practice-compact-15cc2a8f-20261130-002820/`，含发布前后容器/镜像/revision、源码哈希、构建产物、公网检查、静态 chunk 哈希、域名边界、浏览器验收、`release-images.yml`、`rollback-images.yml` 和 `rollback.txt`；回滚标签 `deploy-admin:before-practice-compact-15cc2a8f-20261130-002820`、`deploy-web:before-practice-compact-15cc2a8f-20261130-002820`。`.deploy-revision=15cc2a8f`。

## 2026-11-30 — 刷题科目层级选择重构（ab952e4d）

- **授权与范围**：按“可以”确认科目层级预览后提交并发布。仅 `admin-frontend/` 4 个文件变更：`practice-setup.tsx`、新增 `subject-tree-picker.tsx`、`subjects.ts` 及新增 `subjects.test.ts`；后端、数据库、Nginx 模板和认证配置未改。
- **实现**：科目选择由文件树式列表改为“父科目索引 + 子方向两列网格”：移除 `01.1` 路径编号、竖向导轨、连接线、折叠箭头和嵌套卡片；父科目整科选中显示“全部 · N 个方向”，选中子方向时父级显示“已选 · 名称”。保留最近科目、禁用态、键盘焦点和 320/375px 响应式布局。
- **提交**：`ab952e4d feat(practice): 优化科目层级选择`，位于本地 `main`；未推送远端。
- **发布方式**：继续采用本机生产构建 + 服务器轻量镜像封装，生产机不执行 `npm ci` 或 Next 构建。新镜像 `sha256:037d31971f48808bc8b8c8b69f29905e7301da6b50ac1df1416a9ce2ad10f5cc`，admin/web 均运行 `deploy-admin:subject-tree-ab952e4d`，`restart=0`；BUILD_ID 均为 `KS2QEb3AHKu0uwM-wo5aw`。
- **验证**：`tsc --noEmit`、生产构建、18 个相关测试通过；全量测试 `2452/2453` 通过，唯一失败为既有个人中心文案断言（“使用”与“共享”差异），与本次无关；Impeccable 检测 0 项。公网用户域 `/practice`、`/mistakes`、`/dashboard`、`/account/login`，Admin 域 `/mistakes`、`/login` 和 API `/health/live` 均 200；18/18 域名边界检查通过；新静态 chunk `2pso-iyinc5pz.js` 在用户/Admin 域哈希均为 `e9504fb74ab8df747de76d153fd10e509d3d887b3c39532fb4a57fc23fea8700`，与本地一致；admin/web 近 15 分钟日志无 error/traceback/fatal。使用只读 mock 会话在生产浏览器渲染 `/practice`，父科目、4 个子方向、数学分组均存在，子方向切换到“数据结构”后摘要同步，无控制台错误、无横向溢出。
- **边界**：无数据库迁移；app/worker/scheduler/postgres/redis/nginx 未替换；生产源文件已同步并 SHA256 核对；未推送、未部署小程序、未使用生产账号完成真实刷题全流程验收。
- **证据与回退**：`<backup-dir>/subject-tree-ab952e4d-20261130-000707/`，含发布前容器/镜像/revision、源码哈希、构建产物、发布后容器/镜像/公网检查/静态 chunk 哈希、`release-images.yml`、`rollback-images.yml` 和 `rollback.txt`；回滚标签 `deploy-admin:before-subject-tree-ab952e4d-20261130-000707`、`deploy-web:before-subject-tree-ab952e4d-20261130-000707`。`.deploy-revision=ab952e4d`。

## 2026-11-29 — 刷题与错题本前端重构（9c3842d6）

- **授权与范围**：按“提交然后更新生产部署”执行。发布刷题配置/竖向答题、退出后草稿不再自动开局、错题本任务流与圆环掌握度、题量滑块及复习/布局位移修复。仅 `admin-frontend/` 前端变更；后端、数据库、Nginx 模板和认证配置未改。
- **提交**：`9c3842d6 feat: 重构刷题与错题本页面体验`，已快进合并到本地 `main`；未推送远端。
- **发布方式**：本机内存不足以在 3.6G 生产机执行标准 `deploy.sh update-admin` 的完整 Next 构建；首次尝试在服务器内构建时出现高负载和短暂不可用，已恢复并改用**本地生产构建 + 服务器轻量镜像封装**。源文件已同步到 `<deploy-root>/admin-frontend/` 并通过哈希核对；新镜像 `sha256:8246cc1ef51a2824dc0d347539e9d04f17ee1549a7257a201d13fc0e62cc79e6`，admin/web 均运行 `deploy-admin:practice-mistakes-9c3842d6`，`restart=0`。
- **验证**：admin/web BUILD_ID 均为 `oECP71e8hdrJgpKAsj7r4`；两容器 running，app/postgres/redis healthy；公网用户域 `/practice`、Admin 域 `/mistakes` 均为 200，根路径 307 到 `/dashboard`，登录页 200，API `/health/live` 200；18/18 域名边界检查通过。公网静态 chunk 含“开始一组练习”“把错题变成得分点”“仅随机模式生效”，构建产物无 localhost API 地址。
- **布局/交互复核**：`/practice` 首屏加载位移约 0.0013 CLS，科目/模式切换 0；`/mistakes` 任务流/全部切换 0 CLS；320px 开始练习后 `main.scrollTop=0`，恢复草稿直接定位且当前题稳定；交卷结果页和“再来一组”均回到顶部。答题计时不再触发整卷 50 题卡片重渲染（`QuestionCard` memo + 稳定回调）。
- **边界**：无数据库迁移；app/worker/scheduler/postgres/redis/nginx 未替换；未推送、未部署小程序、未做生产账号下真实刷题/错题全流程验收。
- **证据与回退**：`<backup-dir>/practice-mistakes-9c3842d6-20261129-230917/`，含发布前容器/镜像/BUILD_ID/源码哈希、release override 和构建产物；回滚标签 `deploy-admin:before-practice-mistakes-9c3842d6-20261129-230917`、`deploy-web:before-practice-mistakes-9c3842d6-20261129-230917`。`.deploy-revision=9c3842d6`。后续在低内存生产机发布前端应优先使用本机构建产物封装镜像，不要在服务器执行全量 `npm ci` + `next build`。

## 2026-11-27 — 普通练习逐题时间与顺序采集（ce45f9db）

- **授权与范围**：按“提交并更新部署”执行。后端7个运行文件定向发布；并行Web页面改动不在本次发布内。Git功能提交ce45f9db，未推送。原有迁移smoke的悬空fixture修复已纳入提交。
- **备份与发布**：生产1108个后端基线文件哈希与ac769c84一致；保留旧源码与app/worker/scheduler镜像，缓存构建新镜像。业务库备份23,663,931字节，SHA256 `91862e9e9f99250119a7fc0524af13eb1cfe6f6d8137f67623bf9452b01cbf34`，临时库完整恢复并验证1327条practice_records、177个practice_sessions及FK后删除。新镜像one-off执行Alembic v27→v28，然后替换三角色并reload nginx。
- **结果**：`v28_practice_answer_timing`，practice_records新增可空JSON answer_timing及可空practice_session_id外键（SET NULL），历史不回填；原1327条记录两列仍NULL。app healthy，worker/scheduler running，restart=0/OOM=false；三镜像7文件哈希一致；启动以来三角色日志ERROR/CRITICAL/FATAL/traceback行数0。readiness=ok/degraded=false，两域health=200、未鉴权records=401、两站dashboard=200。
- **镜像**：app `sha256:54f8a73ee6ecafe01bcfedf9641f0ce8469ae3a227da2ef12684d0558595f39a`；worker `sha256:c77848a34047e63a25efa6b20e15f7c35f1bc078380dab76827b2acacc01087d`；scheduler `sha256:e82783af0ed0c76bfceeee37ea865068e64b0158a23e84d25881f75f1ae3d3d0`。
- **边界**：admin/web/nginx/PostgreSQL/Redis容器ID及.env/Compose/部署脚本/nginx模板哈希未变；未写真实用户答题、未训练、未发布小程序。首次内部readiness缺Host返回400，补正确Host后通过。新采集须小程序发布后开始，不将后端上线等同于真机端到端通过。
- **证据与回退**：`<backup-dir>/practice-timing-ce45f9db-20261127/`，含备份、恢复验证、发布manifest、迁移/构建日志、verification/postcheck、rollback.txt；旧镜像标签`deploy-{app,worker,scheduler}:before-practice-timing-ce45f9db-20261127`。回退使用旧镜像并保留可空v28列，不自动恢复业务备份覆盖现网。`.deploy-revision=ce45f9db`，组件文件另标admin/web仍ac769c8。

## 2026-11-26 — 登录与身份认证安全审查修复（ac769c8）

- **范围**：后端 + admin/web 前端 + nginx。修复登录审查的 3 项 P2 与 6 项 P3：Admin 登出改为幂等并在无 access token 时也解码撤销 refresh Cookie；移除全局账号锁定（防 DoS），改为 per-(IP, 用户名) 限流、跨来源失败突增审计（`system.login_failure_burst`）与 nginx 认证端点 per-IP 限流（`auth_user`/`auth_admin` 30r/m、burst 20、429）；首次绑定邮箱与 GitHub 绑定强制 step-up，OAuth state 记录并在回调复核；密码超 72 字节在 schema 层按 UTF-8 统一 422，缺失用户走 dummy bcrypt 抹平时序，登录失败统一 401；邮箱绑定/更换在 step-up 授权之后才检查目标归属，绑定 start 不再返回他人邮箱冲突；OTP 验证成功不再重置共享 IP 失败计数；Admin 限流 key 改为 HMAC-SHA256 摘要（大小写敏感、定长），杜绝 Redis key 注入；新增用户 `POST /auth/password/change|reset`（改密校验当前密码、重置消费 step-up，均撤销会话并清 Cookie）与设置页「登录密码」入口；登录页 URL 提示改 `useSyncExternalStore`，协议接受后自动续跑被中断动作。
- **发布**：本地提交 `ac769c8`（未推送），执行 `deploy.sh update-all`（构建并替换 app／worker／scheduler／admin／web，force-recreate nginx）。新镜像 app `sha256:37318c86d669`、worker `sha256:eaaa993cb32b`、scheduler `sha256:e2ec12348ef2`、admin `sha256:e23d14390fd0`、web `sha256:dda37b9128a0`；BUILD_ID admin `03GB5_a6JrZUoyyKefRvc`、web `03GB5_a6JrZUoyyKefRvc`。
- **验证**：八容器 running、`restart=0`，app/postgres/redis healthy；apex `/api/v1/health` 200、两域登录页 200；Admin 无 bearer 登出 200 并回写 `Max-Age=0` Cookie，用户 `/auth/web/logout` 同样清 Cookie；`/auth/password/change|reset` 未授权 401；Admin 73 字节密码 422 统一校验错误、普通错误密码 401；连续 40 次认证请求第 22 条起 429、登录页仍 200；两前端 `.next/static/chunks` 含「登录密码」入口；10 分钟日志 traceback／critical／fatal／unhandled 为 0；nginx 渲染配置含 3 处 `limit_req`。
- **边界**：数据库 `v27_user_ai_policy (head)`，无迁移；`.env`／`docker-compose.prod.yml`／`deploy.sh` 哈希未变；未推送、未部署小程序、未发送真实邮件、未做真实浏览器 step-up 全流程验收。
- **备份与回退**：证据 `<backup-dir>/authfix-ac769c8-20261126-2233/`（`evidence.txt`、`rollback.txt`、部署日志）；回滚标签 `deploy-{app,worker,scheduler,admin,web}:before-authfix-ac769c8`。`.deploy-revision` 已更新为 `ac769c8`。

## 2026-11-26 — 增强消息提示玻璃拟态质感（1851e35）

- **范围**：仅前端。`AuthToast` 在上一版本基础上去掉“实心灰”观感：底色改为两层 135° 灰白渐变（约 40–52% 透明度，透出页面深色背景），叠加 58%→10%→透明的斜向镜面高光；描边改为方向性（上 58%／左 44%／其余 26%），增加顶部内高光与底部内沿，`backdrop-filter` 提升到 `saturate(200%) blur(32px)`；关闭按钮改为 30% 白色圆形玻璃底以在明暗两侧保持可见，info 图标加深。保留不支持 backdrop-filter 的 94% 回退。
- **发布**：本地提交 `1851e35`（未推送），只同步一个样式文件后执行 `deploy.sh update-admin` 与 `update-web`。新镜像 admin `sha256:2687db4ce7cef897d967452fdc5bb1a6728734bf919f826dd5a4c7b22d955df6`、web `sha256:9f41df24c2af8d023717935d9e7d9ab0a8f9d68fa82b96a17fb3547b4ef9ca89`；BUILD_ID 均为 `YJKGSz7CGzlcz-aOHI5QO`。
- **验证**：两容器 running、`restart=0`；admin 首页/登录、用户登录、API health、Admin 滑块 start 均 200；构建产物与公网 CSS chunk `1dzujb0e65bq8.css` 含 `saturate(200%)` 规则；近 8 分钟日志无 error/traceback/fatal；app／worker／scheduler／postgres／redis／nginx 未替换，受保护配置哈希未变。
- **边界**：无数据库迁移；未推送、未部署小程序、未在真实浏览器（含 Safari）验收。仅前端、无数据变更，未新增数据库备份。
- **备份与回退**：证据 `<backup-dir>/toast-glass2-1851e35-20261126-2101/`；回滚标签 `deploy-{admin,web}:before-toast-glass2-1851e35-20261126-2101`。`.deploy-revision` 已更新为 `1851e35`。

## 2026-11-26 — 消息提示改为 Apple 风格玻璃拟态（22f06bb）

- **范围**：仅前端。登录页右上角 `AuthToast` 由浅蓝实底改为 Apple 风格白灰玻璃：`#f5f5f7` 78% 底 + `saturate(180%) blur(20px)` 背景模糊、1px 半透明白描边与顶部内高光、16px 圆角、`#1d1d1f` 正文；移除 info/success/danger 彩色图标底片，仅以中性/绿/红图标区分；关闭按钮改为 28px 圆形静默控件；入场改为自上落下 + 轻微缩放，保留 reduced-motion 与不支持 backdrop-filter 的回退。参考 `VoltAgent/awesome-design-md` 的 Apple 设计规范。
- **发布**：本地提交 `22f06bb`（未推送），只同步一个前端样式文件后执行 `deploy.sh update-admin` 与 `update-web`。新镜像 admin `sha256:33bab825b4995f1b10697ae1d43a190d11a2c29a1ad953aee86b19a752dd5a65`、web `sha256:75e8b779cc11f2cab97d3fb66e45330cec7d0c1cedaa8e4478075fbf8e30c460`；BUILD_ID 均为 `0JI6N6Xt-2qerULS6chl4`。
- **验证**：两容器 running、`restart=0`；admin 首页/登录、用户登录、API health、Admin 滑块 start 均 200；构建产物与公网 CSS chunk `39t4a29hjf_91.css` 含玻璃模糊规则；近 8 分钟日志无 error/traceback/fatal；app／worker／scheduler／postgres／redis／nginx 未替换，受保护配置哈希未变。
- **边界**：无数据库迁移；未推送、未部署小程序、未在真实浏览器（含 Safari backdrop-filter）验收。仅前端、无数据变更，未新增数据库备份。
- **备份与回退**：证据 `<backup-dir>/toast-glass-22f06bb-20261126-2050/`（`evidence.txt`、`rollback.txt`）；回滚标签 `deploy-{admin,web}:before-toast-glass-22f06bb-20261126-2050`。`.deploy-revision` 已更新为 `22f06bb`。

## 2026-11-26 — 滑块失败提示改为轨内反馈（88a44ef）

- **范围**：仅前端。滑块校验失败不再渲染独立错误块与「重新加载验证」链接，改为阿里云/腾讯云式内联反馈：失败时滑轨浅红、手柄箭头转红并复位，轨道内显示「验证失败，请重新拖动」；同一挑战第 2 次失败自动换图并显示「验证失败，已刷新图片」；429 显示「操作过于频繁，请稍后重试」；网络/5xx 显示「网络异常，请刷新后重试」；校验中显示「正在验证…」。图片加载失败改为图片区域「加载失败，点击重试」按钮。状态文案通过 `role="status"` 播报。后端契约未变，通用 400 文案不再直接展示。
- **发布**：本地提交 `88a44ef`（未推送），只同步两个前端源码后执行 `deploy.sh update-admin` 与 `update-web`。新镜像 admin `sha256:b5513bef64aabf1985f57e64876590fd78ae0e1639fa58b4dc9196a427069c5f`、web `sha256:0dad8ece27610ce8a67767b30eaa0530e0afd2a2df83ffb06610bd5201c19373`；BUILD_ID 均为 `-XiFuRux9Xg07f8OVHljI`。
- **验证**：两容器重建后 running、`restart=0`；admin 首页／登录、用户登录、API health、Admin 滑块 start 均 200；构建产物与公网 JS chunk 含「验证失败，请重新拖动」「加载失败，点击重试」标记，且 `.next` 中无「键盘验证」残留；近 8 分钟 admin／web 日志无 error／traceback／fatal；app／worker／scheduler／postgres／redis／nginx 未替换；四个受保护配置哈希未变。
- **边界**：无数据库迁移；未推送、未部署小程序、未在真实浏览器完成一次拖拽失败验收。仅前端、无数据变更，未新增数据库备份。
- **备份与回退**：证据 `<backup-dir>/captcha-feedback-88a44ef-20261126-2037/`（`evidence.txt`、`rollback.txt`）；回滚标签 `deploy-{admin,web}:before-captcha-feedback-88a44ef-20261126-2037`。`.deploy-revision` 已更新为 `88a44ef`。

## 2026-11-26 — 滑块验证码纯白商业风格与移除键盘验证（23c70a3）

- **范围**：仅前端。滑块验证码弹窗由深蓝卡片改为纯白卡片（344px、发丝描边、12px 圆角），验证图 8px 圆角，底部改为 44px 浅灰滑轨 + 白色方形滑块与「向右拖动滑块填充拼图」轨道文案；文字三档中性色、品牌钢蓝强调，错误/重试/取消态同步重做。移除右上角「键盘验证」切换按钮及整个键盘面板（range 输入、方向键提示、确认按钮），滑块只保留拖拽路径。后端验证契约未变。
- **发布**：本地提交 `23c70a3`（未推送），只同步三个前端源码后执行 `deploy.sh update-admin` 与 `update-web`。新镜像 admin `sha256:6b51850cf98c24812b5ab1b2d74c2ea2ae0dd4e6a03e6e6b20d82ec804dcf896`、web `sha256:b0dddd090000fbdfd615f8896246240fe1b461e533f3878ef151d4cdeb9b6dd2`；BUILD_ID 均为 `8EjHTzfgZFEncWN3rxluE`。
- **验证**：两个容器重建后 running、`restart=0`；admin／用户登录／API health 均 200；公网 `/login` 引用的 CSS chunk `02kq12wgqn9mt.css` 含新轨道文案；构建产物内无「键盘验证」残留；Admin 滑块 start 200；近 10 分钟 admin／web 日志无 error／traceback／fatal；app／worker／scheduler／postgres／redis／nginx 容器与镜像未替换；`backend/.env`、Compose、部署脚本与 nginx 模板哈希未变。
- **边界**：无数据库迁移（Alembic 保持 `v27_user_ai_policy`），未推送、未部署小程序、未在真实浏览器完成一次拖拽验收。键盘回退移除后滑块仅支持指针操作，键盘用户暂无可达路径。
- **备份与回退**：本轮仅前端、无数据变更，未新增数据库备份（沿用 11-26 上午 `postgraduate_postgres_20261126_100541.dump`）。证据 `<backup-dir>/white-captcha-23c70a3-20261126-2017/`（`evidence.txt`、`rollback.txt`）；回滚标签 `deploy-{admin,web}:before-white-captcha-23c70a3-20261126-2017`。`.deploy-revision` 已更新为 `23c70a3`。

## 2026-11-26 — go-captcha 滑块验证替换与认证限流加固（dd382ec0）

- **范围**：Admin／用户端滑块验证码由 `rc-slider-captcha` 替换为 `go-captcha` v2（后端 Pillow 移植 + `go-captcha-react@1.0.5`），覆盖 Admin 登录、用户登录、注册、邮箱验证码与安全设置入口。挑战票据绑定域（user／admin）、用途（login／register／activate／recover）、邮箱摘要与 IP 摘要；新增 Admin 密码恢复滑块、注册冲突延迟到验证码校验后返回、滑块校验限流作为洪泛保护、OTP 按 IP 日配额与未知收件人独立池。
- **发布**：本地提交 `dd382ec0`（未推送，本地 main 领先 origin 1 个提交）。`deploy.sh update-all` 构建并替换 app／worker／scheduler／admin／web，重建 nginx。运行镜像：app `sha256:d5ad5b15520ba5112f9d9b30ce5b3a04e71844e0471ab6d4dc4da8502373456b`、worker `sha256:e317fe5ee1de04bb4ec953afc3273647abaa58f438638ed0e1dc88a307f4461d`、scheduler `sha256:fa6202631def1851a5f74721bbcec8280f640fbe0d35edc6544dcc0c7bbe2e7e`、admin `sha256:479f8e6e3eea924256b3a0474d456a71d7d42d6cf881f9956b2015326ca06de7`、web `sha256:0949302ab4d80527367a484ad2bc40a6f699e5bf861200b4da10502e3dd03f7a`；BUILD_ID 均为 `8S_Yzp8NZF3ZFC53glUX`。
- **验证**：八个业务容器 running、`restart=0`，app／postgres／redis healthy；内部 `/health/live` 200、`/health/ready` 200 且 `degraded=false`；公网 `https://xzshub.top/health/live`、`https://api.xzshub.top/api/v1/health` 均 200，用户／Admin `/dashboard` 跟随跳转后 200。三角色五个运行源码哈希与本地一致（`config.py` 4c5d8b…、`email_otp_service.py` e8d598…、`slider_captcha_service.py` 6a6bbe…、`admin_auth_email.py` 783e01…、`auth_email.py` 94c9e5…）；新配置在 app 内生效（verify 60/h、issue 40/h、max attempts 3、lock 5/900s、IP 日 30／10、unknown 池 40／10、注册 start 10/h）；`/app/app/assets/go_captcha` 30 个文件。滑块 start 双端 200 返回图片与 captcha_id，无 Origin 时 200（非浏览器路径交由限流与鉴权），错误 Origin 403，伪造 captcha_id verify 400／缺轨迹 422；admin／web 客户端 chunk 含 `captcha_id` 调用。六个容器近段日志 traceback／critical／fatal／unhandled／exception 为 0（web 日志中的 Next.js `Server Reference ID` 报错来自外部扫描器伪造 POST，非本轮代码）。此前 app 容器内 `formula_chapter_fix.py` 占满 CPU 的遗留进程已随容器替换消失，当前容器 CPU 正常。
- **边界**：Alembic current/heads 均为 `v27_user_ai_policy (head)`，未执行迁移；未推送、未部署小程序、未发送真实邮件、未在浏览器中人工完成一次真实滑块拖拽。`backend/.env`（2525 字节，11-20）、Compose、部署脚本与 nginx 模板哈希未变。
- **备份与证据**：PostgreSQL `<backup-dir>/postgraduate_postgres_20261126_100541.dump`（23,662,538 字节，SHA256 `e4609972ee0e6fbede5c18002ffc0a3a5e42c75d2424f5c0b45312e80a5b5020`），Redis `<deploy-root>/redis_backups/redis_20261126_180545.rdb`（52,914 字节，SHA256 `7ddd3c5f534a21b90eae7c9a29cabd02e4a333a2dc07b78208e8de97b585a2a4`）。证据目录 `<backup-dir>/auth-go-captcha-dd382ec0-20261126-184500/`（`evidence.txt`、`rollback.txt`）；回滚标签 `deploy-{app,worker,scheduler,admin,web}:before-gocaptcha-dd382ec0-20261126`（admin 旧镜像元数据缺失，以 `docker commit` 从旧容器生成 `9829d864dc10`）。`.deploy-revision` 已更新为 `dd382ec0`。

## 2026-11-23 — 错题 AI 复盘重新生成与额度保护（f1099696）

- **范围**：强制重新生成在模型提示中加入有界上一版内容并改变采样温度；重复内容、格式或答案事实校验失败不覆盖旧复盘。账号 60 秒 1 次、稳定题目 ID 滚动 24 小时 3 次、账号滚动 24 小时 20 次由生产 Redis 原子准入，恢复任务共用付费限制，原有每日／月度 Token 预算保留。
- **发布**：本地提交 `f1099696`（未推送）。app／worker／scheduler 镜像 `sha256:9d6fa39f9dd96f3bfa6402aef5e096c5af19838c5b646a87306a00d0c2c10c43`、`sha256:6e48917bc892283f5bd83c22c8f59ab57e94b9b86fc2c5304c348ac46cd77077`、`sha256:7f907f84601c070887f2bdd2dc03331072bda332dc37b71158220eb508eb481e`；三容器 running、restart=0，app healthy，Nginx 重建并 reload。
- **验证**：三角色 Prompt `v5-grounded-regeneration`，11 个运行源码每角色 11/11 哈希一致；内部 live／ready 200 且未降级，公网 API health 200；真实 Redis 临时准入首请求允许、次请求限流并已清理测试键；Alembic 保持 v26，无迁移；受保护配置哈希不变，近段日志无异常。
- **边界与回退**：未调用真实付费模型，未上传或发布小程序客户端。数据库和 Redis 均已备份。证据 `<backup-dir>/backend-ai-regeneration-f1099696-20261123-060000/`；旧镜像已冻结标签，`rollback.sh` 直接恢复旧运行时镜像，不执行重新构建。

## 2026-11-23 — AI 老师切换与缺失正文恢复后端发布（34fff6e3）

- **范围**：发布 Prompt `408-teacher-v9-compact-action-output`。切换讲解方式会重新请求并显示加载状态，失败重试不复用旧成功缓存；仅“只有 title+summary、缺正文”的响应最多补生成一次，两次生成共用 45 秒预算并分别记录用量；失败原因区分正文缺失、截断、格式异常、内容过滤和额度不足。练习结果与错题详情复用共享请求、展示转换与正文组件。
- **发布**：本地提交 `34fff6e3`（未推送），只同步本轮五个后端运行源码后执行标准 `deploy.sh update`。app／worker／scheduler 镜像分别为 `sha256:0ed5789160511cd0db67bb41eedaa34318cf33912f798190a2e8a67de5049eff`、`sha256:1b93bb99e045d154f5f97fbbb858062b555f873d7d7e2f4954b54ad9df280dc2`、`sha256:0411fe665011182a0c6f8758e71e0d63f2a5f55a5b6391d70cee7b2e26bca633`。三容器 running、restart=0，app healthy；Nginx 按脚本重建并 reload。
- **验证**：三角色均导入 Prompt v9，五个运行源码摘要与本地一致。内部 `/health/live` 和 `/health/ready` 均为 200，ready `degraded=false`；`https://xzshub.top/health/live` 与 `https://api.xzshub.top/api/v1/health` 均返回 200。PostgreSQL／Redis／admin／web 容器未替换；八个容器 running、restart=0。三角色近段日志无 traceback／critical／fatal／exception，生产 `.env`、Compose 与部署脚本哈希未变。
- **边界**：Alembic current/heads 均为 `v26_user_client_boundary (head)`，未执行迁移；未推送、未调用真实 AI 模型、未上传或发布小程序客户端，线上生成成功率、真实模型内容质量与真机仍未验收。
- **证据**：`<backup-dir>/backend-ai-teacher-34fff6e3-20261123-041800/`；回滚标签 `deploy-app:before-ai-teacher-34fff6e3-20261123-041800`、`deploy-worker:before-ai-teacher-34fff6e3-20261123-041800`、`deploy-scheduler:before-ai-teacher-34fff6e3-20261123-041800`，回滚命令见证据目录 `rollback.txt`。

## 2026-11-23 — AI 老师残片校验后端发布（9d512be4）

- **范围**：发布 Prompt `408-teacher-v8-substantive-action-body`。后端拒绝“题干明确”等孤立极短正文，保留完整短句、关系式、复杂度表达与多个不同短要点；结构化 summary 仅展开已知教学键，避免标题/摘要元数据冒充正文。未改变生成题结构校验、逐项讲解权威答案校验、考试边界或模型调用次数。
- **发布**：本地提交 `9d512be4`（未推送），只同步 `prompts_408_teacher.py` 与 `ai_teacher_408_service.py` 后执行 `deploy.sh update`。app／worker／scheduler 镜像分别为 `sha256:42dcbd916a129088423a7957d411c20baf280dd4623757da5a08a2af8ebcfec1`、`sha256:f1adc4f36697629e4d62ad2a918be64e75224c0ef9486f6f4da1d65187d037ef`、`sha256:7665941dcf2406aa44eb972858cefac84b30b90eee8a482018b8aab5d87b7f41`。三容器 running、restart=0，app healthy；Nginx 按脚本重建并 reload。
- **验证**：三角色容器均导入 Prompt v8；两个运行源码哈希与本地一致（`f6a6db…`、`9d75d1…`）。内部 `/health/live` 为 `{"status":"ok"}`、`/health/ready` 为 `{"status":"ok","degraded":false}`；`https://xzshub.top/health/live` 与 `https://api.xzshub.top/api/v1/health` 均返回 200。PostgreSQL／Redis／admin／web 容器 ID 未替换；八个容器 running、restart=0。三角色近段日志无 traceback／critical／fatal／exception，生产 `.env`、Compose 与部署脚本哈希未变。
- **边界**：Alembic current/heads 均为 `v26_user_client_boundary (head)`，未执行迁移；未推送、未调用真实 AI 模型、未部署小程序客户端，模型 v8 实际内容质量与真机仍未验收。
- **证据**：`<backup-dir>/backend-ai-teacher-9d512be4-20261123-024821/`；回滚标签 `deploy-app:before-ai-teacher-9d512be4-20261123-024821`、`deploy-worker:before-ai-teacher-9d512be4-20261123-024821`、`deploy-scheduler:before-ai-teacher-9d512be4-20261123-024821`。

## 2026-11-23 — AI 老师模型检查等待（2a248a30）

- **范围**：三个老师入口先查询共享 availability；checking 时最长等待 65 秒后继续原动作，切题或离页取消。仅生成前明确 checking 拒绝允许额外提交一次，普通网络失败、额度与配置故障不自动重发。后端在健康门禁拒绝或取消时释放 Token 预留。
- **发布**：后端 app／worker／scheduler 镜像 `sha256:6b654ef2af4e`、`sha256:8a4e0b98b7e3`、`sha256:ba05a4a32cb7`；三容器 running、restart=0，源码哈希一致，公网 health 与 readiness 200，`degraded=false`。
- **边界**：未迁移，数据库保持 `v26_user_client_boundary`；未推送、未调用真实模型、未发布小程序。证据 `<backup-dir>/backend-ai-teacher-2a248a30-20261123-002620/`。

## 2026-11-22 — AI 老师完整性校验与自适应抽屉（16b26c88）

- **范围**：提交 `16b26c88`，Prompt `408-teacher-v7-complete-action-body`。后端拒绝单独 title/summary 和明确标记为 length/max_tokens/content_filter 等未完成响应；客户端同样拒绝摘要残片且不缓存失败。老师抽屉改为测量自然内容，短内容收缩、长内容限高滚动。
- **发布**：北京时间 23:54 构建并替换 app／worker／scheduler，镜像 `sha256:b1ad64dcff43`、`sha256:04fb314…`（完整值见 DEPLOY_PLAN）、`sha256:6953608a8684`。三容器 running、restart=0；app 容器内源码哈希与本地一致，live／ready 200，ready `degraded=false`，公网 health 200。Nginx 随标准流程重建并正常提供 API。
- **未变更**：未执行数据库迁移，Alembic 保持 `v26_user_client_boundary`；未推送、未发布小程序、未调用真实模型，未验收真机抽屉手势和实际模型下一次生成。
- **证据**：`<backup-dir>/backend-ai-teacher-16b26c88-20261122-235408/`。

## 0. 生产发布记录

> 服务器迁移状态与当前生产入口见 `docs/project/DEPLOY_PLAN.md` §0。

### 2026-11-22：错题 AI 逐项讲解修复、后端发布与磁盘清理

#### 2026-11-22 22:31：v6 单讲解对象兼容后端发布

- **发布结果**：本地提交 `e8af1e12`（未推送），只同步 `prompts_408_teacher.py` 与 `ai_teacher_408_service.py` 后执行 `deploy.sh update`。Prompt 版本 `408-teacher-v6-single-lesson-envelope`；app／worker／scheduler 镜像分别为 `sha256:7087beabdf94ebb4a2bb8681c16b2dd4399367bb6568db5bfe7446a7db39c461`、`sha256:9383e60ce94f40e80c8a5a686cec2b64e0da9eb2cd2395b5a52207ac439abe98`、`sha256:c7e96bcddbfe3fd6666e98d9907389c38bbf618a4eb19952976f24f238583a87`。三容器 running、restart=0；Nginx 按更新脚本重建并重载。
- **验证**：远端两个运行源码哈希与本地一致，容器内确认 v6 与单对象数组兼容入口；app live／ready 均为 200，公网 `/api/v1/health` 跟随 `www` 到主域跳转后为 200，Nginx 本机 HTTPS 探针跟随跳转为 200。三角色近十分钟日志未发现 traceback／critical／unhandled／startup failed。
- **生产契约重放**：不调用模型，只读读取最新 `408_teacher:explain_correct` 已保存响应，在新 app 容器中解析为顶层数组 1 项、3 组讲解且有效内容为真；今日早些时候同结构的响应曾被旧解析器拒绝。
- **边界**：PostgreSQL 保持 `v26_user_client_boundary (head)`，未执行迁移；admin／web／PostgreSQL／Redis 容器未替换，小程序客户端未发布，未做微信模拟器或真机验收。证据目录 `<backup-dir>/backend-ai-teacher-e8af1e12-20261122-223051/`，发布后根盘 24G／59%，未做清理。

#### 2026-11-22 21:49：v5 数组兼容后端发布

- **发布结果**：本地提交 `e124bd1f`（未推送），同步 `prompts_408_teacher.py` 与 `ai_teacher_408_service.py` 后执行 `deploy.sh update`。Prompt 版本 `408-teacher-v5-option-json-shapes`；app／worker／scheduler 镜像分别为 `sha256:40a614d68942`、`sha256:3ff9cdafbe88`、`sha256:59d960fba353`，三容器 running、restart=0，Nginx 按既有脚本重建。
- **验证**：两个运行源码远端哈希与本地一致；容器内 Prompt 版本确认；内部 readiness 与公网 `/health/live` 均为 200，三角色近段日志无 traceback／critical／fatal。未迁移、未推送、未调用真实 AI 模型、未做实机验收。
- **证据**：`<backup-dir>/backend-ai-teacher-e124bd1f-20261122-214831/`。

- **发布结果**：本地提交 `0e2c90badcc8cb0105c6b433eb14a07ca6029470`（未推送），同步两个后端运行文件后执行 `deploy.sh update`。Prompt 版本为 `408-teacher-v4-option-grounding`；app／worker／scheduler 镜像分别为 `sha256:d070e5be326e`、`sha256:cb33bab15388`、`sha256:55cd56e2d261`，三个容器 running、restart=0。
- **验证**：三个运行镜像内的 Prompt 与服务文件哈希均与本地一致；app readiness 为 `{"status":"ok","degraded":false}`，`https://xzshub.top/health/live` 与 `https://api.xzshub.top/api/v1/health` 均返回 200。容器日志未发现 traceback／critical／fatal／exception；生产 Alembic current/heads 均为 `v26_user_client_boundary`，未执行迁移。`backend/.env`、生产 Compose 与部署脚本哈希保持不变。未调用真实 AI 模型，未执行微信真机验收。
- **空间清理**：删除 135 个历史 `deploy-app/worker/scheduler/admin/web` 非 `latest` 镜像标签、全部悬空镜像及 20 个旧发布备份目录。根盘由 35G／87% 降至 23G／56%，释放 13,293,641,728 bytes；镜像由 91 个降至 17 个，备份目录由 2,477,545,252 bytes 降至 208,708,512 bytes。
- **保护范围**：Docker Build Cache 保持 6.827GB 未清理；当前运行镜像、所有运行容器、数据卷、PostgreSQL/Redis 容器均保留。备份保留 `<backup-dir>/postgres`、`<backup-dir>/redis`、最新完整数据库快照 `user-boundary-20261122-327d72c9`、最新前端发布快照 `auth-origin-f83623be-20261122-210257` 及本轮证据目录；保留数据库 dump／Redis RDB／源码快照 SHA256 校验通过。
- **证据**：`<backup-dir>/backend-ai-teacher-0e2c90ba-20261122-211727/`，含部署前后容器／磁盘／Docker 状态、受保护配置哈希及 `cleanup/cleanup-plan.json`、镜像删除和清理前后空间数据。

### 2026-11-22：修复管理后台首页数据不显示

- **根因**：`AdminShell` 在登录态初始化完成后无条件执行 `queryClient.clear()`。生产环境 effect 只运行一次，工作台刚发起的查询被清出缓存，页面停留在加载骨架；开发模式 StrictMode 会重跑 effect，因而掩盖了问题。后端与网络均正常。
- **修复**：按会话键仅在实际身份变化或退出登录时清理缓存，初次 `anonymous` 到已登录的引导阶段不再清空。初版提交 `1d1592d7`；审查发现 `/login` 重新登录时 Shell 未挂载、仍可能保留上一管理员缓存，遂将清理前移到 auth store 身份提交前（`419ff07f`），覆盖登录页重新登录和 access mode 切换。新增 `session-cache` 与会话隔离回归用例。
- **验证**：本地生产构建复现并验证修复；`npm run check` 通过；发布 `admin`／`web`，两容器健康，18/18 域名检查通过。生产 `/dashboard` 打开后无需刷新即渲染 3,403 题、7 用户、AI 统计等数据，控制台 0 错误。最终镜像 Admin=`sha256:987d7f63…`、Web=`sha256:f82fd4e9…`，未执行数据库迁移。

### 2026-11-22：管理员与用户邮箱验证码登录组件复用

- **发布结果**：本地提交 `f742f095`，仅同步 4 个前端源码文件后重建 `admin` 与 `web` 服务；两个容器健康检查通过，Nginx 自动 reload，未执行数据库迁移，后端与 PostgreSQL／Redis 未改动。
- **变更内容**：新增共享 `email-otp-login-form` 与 `resend-code-button`，管理员和用户登录页统一为单邮箱表单、弹窗滑块、6 位自动提交、倒计时重发与右上角提示；登录成功后的 900 ms 提示窗口内保持表单禁用，验证码倒计时归零后停止计时器。
- **镜像与验证**：Admin=`sha256:d6cb6774868b6161dc07d1f0b7743693e3c18ca0cc8e93a046766981b00c0017`，Web=`sha256:10326f973ac4d85ef64cef3ffb63ab85361633d898592a9c463fc20749bb8434`；两个镜像的 SSR chunk 与登录 HTML 均包含共享组件文案。Admin `npm run check`（typecheck／lint／test／build）通过，定向测试 2 文件／32 用例通过，`check-auth-domains.py` 18/18 通过，`https://admin.xzshub.top/login` 与 `https://xzshub.top/account/login` 均为 200。

### 2026-11-20：Admin 侧栏选中态与服务器空间治理

- Admin `/profile` 个人信息入口不再显示选中或悬停蓝色背景，只保留键盘焦点环。Admin typecheck、lint（0 error／72 既有 warning）、185 文件／2202 测试和最终生产构建通过。
- Admin-only 镜像为 `sha256:3a0f624462d1e2e0f4babd3529c53e9cabe889ab3969c06af4ad96cdd3e6df95`，容器 0 重启；公网实际 CSS 不含选中或悬停背景规则，候选镜像保留全部 231 个发布前静态路径。回退标签 `deploy-admin:before-sidebar-nohover-20261120`。
- 生产服务器清理过期 `/tmp` SQL／日志、发布临时上下文并回收 journal，约释放 481 MB。Docker 镜像、卷、数据库备份和 17.43 GB 镜像构建缓存均保留；后续 Admin 发布新增约 350 MB 镜像／缓存空间。

### 2026-11-20：Admin 个人信息与认证配置更新

- **发布结果**：生产发布 `c951c17887a15fd5149b90181dcfd6fb98b7d1ea`，包含 Admin `/profile`、旧 `/security` 跳转和恢复后的玻璃登录框。数据库保持 `v24_multi_identity_auth`，没有执行迁移。只重建 app、worker、scheduler、Admin；PostgreSQL／Redis 容器身份不变，app healthy，Nginx reload 与四域 11/11 通过，216/216 旧静态资源 HTTP 与哈希通过。
- **认证配置**：用户直接在生产服务器更新 SMTP 与 GitHub 值，最终以服务器 `backend/.env` 为事实源，权限保持 0600；认证配置与历史安全状态见私有安全档案。SMTP `465/SSL` AUTH 与 NOOP `250`、GitHub 无效 code 探针 `bad_verification_code`、OAuth 起始与固定 callback／S256 PKCE 均通过。
- **备份回退**：受保护备份为 `<backup-dir>/profile-20261120-c951c178`；回退脚本默认仅预检，保留数据库及当前供应商密钥。

### 2026-11-20：四域认证入口、用户 Web 与 v24 发布

- **发布结果**：按本轮用户生产操作授权，北京时间 15:48:18 完成 app／worker／scheduler／Admin／用户 Web 及四域 Nginx 切换，数据库 `v24_multi_identity_auth`。严格 HTTPS 11/11、196 项旧静态资源 HTTP／哈希通过；内部 live／ready 200、`degraded=false`，所有角色 0 重启，无启动错误标记。
- **源码与镜像**：认证业务基线 `803d91c5`；用户 Web 锁文件最小修复单独提交 `b1b9d12b2de745a15f032c0eb25113da1bb8cc57`，未推送。生产按 93 文件清单同步，保留两份非任务私有差异；后端仅在实际旧 v23 镜像叠加 41 文件，不改变依赖。app 三角色 image=`sha256:0ed538dbd260d6f837883d12de11f55752730ccb6d0887c5c98d938300341ce7`；Admin=`sha256:1d21eb91bd51cfc4d8f0859f7ca8f4ce328a2b2edb804de1f129d30ee79bb030`；Web=`sha256:8c5f845a19e7f74711c948bc27897dbba2a3e0250a6a50b56bd0ce9378c57ca7`。
- **域名与认证**：四域 SAN 已签发，www 301 保留 path/query；用户／Admin／API 的身份边界生效，新 Nginx 通过 force-recreate 渲染。真实 GitHub／SMTP 配置已安全注入；SMTP TLS 1.3／AUTH 235、应用发送与生产邮箱发码 200 通过。GitHub 起始、PKCE、state Cookie／取消回跳通过，最终现网 token 探针用刻意无效 code 得到预期 `bad_verification_code`，authorize 302 到 GitHub 登录页；早期读超时保留为历史记录，真实授权未完成。
- **数据与保护**：准备备份在生产同版 PostgreSQL 15.18／pgvector 0.8.6 无网络容器完整恢复后升级/check 通过；正式停写最终备份、生产 v24 与 check 通过。80 张既有业务表原列指纹一致，5 个微信身份保持原 user／AppID／openid；历史 Admin 邮箱没有自动验证。PostgreSQL／Redis 容器和卷不变，542 个既有业务静态文件无缺失／改写，Admin 187 个旧静态文件启动前烘焙入新镜像并逐项公网验收。
- **备份回退**：`<backup-dir>/auth-domain-20261120-803d91c5`；准备和最终 dump 各 23,392,944 字节，最终 SHA256=`9fe34706713f0cdbb55ecb5c76867af9a6ee0d31d8bff1cfedb96590a5cb4ef0`。`release/rollback-runtime.py` 默认仅预检，显式 `--execute` 恢复旧运行与配置但不降级／恢复数据库；v24 兼容旧镜像 current/heads 与上线后回退前置检查通过，未实际生产回切。保留旧镜像、证书、恢复数据与构建缓存。
- **待验收**：真实 GitHub 成功回调、实际收件箱及邮件头／供应商配额、身份操作全链路、微信白名单／开发者工具／真机／小程序新包。历史 Admin 先密码登录 `/security` 验证邮箱；沿用原微信学习数据需先在原账号绑定邮箱，不自动合并独立注册账号。未推送或发布小程序。
- **证据**：[完整生产报告](../auth/AUTH_DOMAIN_PRODUCTION_2026-11-20.md)，脱敏机器结果及真实生产浏览器截图在 `docs/auth/evidence/production-2026-11-20/`。此前 v23 与第三轮只读报告作为历史保留。

### 2026-11-20：数据库全表审查修复、v23与存量收敛

- **授权及发布结果**：用户对完整备份、本批部署、v23迁移、37题修复、97已有向量重建和过期导出清理明确回复“确认”。北京时间00:17:03恢复readiness，00:21:12向量重建完成，00:32:23完成两域名82项HTTP验收（含58静态资源）。app/worker/scheduler正常且0重启，readiness `ok`、`degraded=false`，Nginx检查与平滑reload通过。
- **源码与镜像**：以实际已上线`469223ce37ef085709c36d538eea64f56201220b`及旧运行镜像为基础，仅叠加18个本批后端运行源码/迁移文件（10更新/8新增/0删除），保留预算owner解耦等已上线修复；依赖不变。镜像`deploy-app:database-v23-20261120`，ID=`sha256:624d8c352b5cde25a37abe19f0767b06bb3fc50d8f8ea9271061936c2cbf3c9e`，三个后端角色共用，1,012个预期Python路径散列一致。当前分支并行小程序提交和Admin代码未发布，本任务未提交或推送Git。
- **结构与数据**：生产Alembic=`v23_database_consistency`，81表/1,091字段/387索引/139有效外键；`alembic check`通过。导入question_id为Integer及SET NULL，清空5个不存在目标的引用并保持其他所有字段；行为记录可空唯一、NULL variant部分唯一与原子upsert、科目RESTRICT均上线。37题修复生成31新版本、6复用，重复37条均no-op；全3,403题实质问题0，当前跨科目KP/导入悬挂/空聚合重复/过期导出残留均0。
- **向量与清理**：先验证整份97条UUID/模型/内容清单，再以20/20/20/20/17条提交重建，97成功/0失败；全量在架已审核题复核无过期向量。现模型总量仍3,284，116条缺向量保留，未扩大生成。1条expired元数据经CLI清理，文件/快照原已不存在；清理服务把幂等的“文件已不存在”计为存储成功，不等同于删除了一份仍存在的用户文件。
- **历史与保护**：旧3,903版本、3,757版本KP整行摘要保持；练习、考试、复习、错题等8表的既有版本绑定摘要保持；17条历史跨科目关联不改写。当前旧摘要失配2,615单独计数保留。Admin/PG/Redis/Nginx容器身份及8个环境/部署/证书等文件指纹不变；未使用真实账号制造测试业务数据，未删除空表、兼容列或原审查49个索引候选。
- **备份及回退**：`<backup-dir>/database-consistency-20261120-v23`，准备与停写后两份PG归档各23,344,850字节并验证TOC；准备备份在无网络临时容器完整恢复，生产同版PG15.18/pgvector0.8.6的v23/schema与10表历史/绑定摘要检查通过，临时容器已移除。停写备份SHA256=`ac234139a7c5ea6d99982c9562abd49a00fdce3637bce187c55be96439f434e3`。`release/rollback.py`按当前head选择旧运行镜像；v23兼容镜像`deploy-app:rollback-v23-20261120`仅补迁移元数据，新/兼容镜像三角色配置检查和回退保护检查均通过。未实际回切正式服务、降级或恢复生产数据库；断开的孤儿引用恢复仍依赖备份。
- **验证与证据**：此前475项本地验证；在实际线上469223ce基线上补做160个定向用例覆盖，修正旧预算owner/向量返回结构的测试夹具后最终17项复验通过（含10真实pgvector），Ruff/compileall通过，不累计重叠用例为额外总量。服务器保留迁移/schema/逐批向量/清理/历史/服务日志及恢复入口；本地[修复交付](../audit/PRODUCTION_DATABASE_REPAIR_2026-11-19.md)、[机器结果](../audit/evidence/production-database-repair-result-2026-11-20.json)，聊天`database-review/production-results`保存17份汇总JSON、整合源码补丁及82项HTTP证据。

### 2026-11-19：main 推送与前后端更新（469223ce）

- **最终结果：北京时间23:17完成验收，生产与已推送main一致，提交`469223ce37ef085709c36d538eea64f56201220b`。** app／worker／scheduler／admin均运行该提交，0次重启；readiness `ok`、`degraded=false`。Admin BUILD_ID=`Y96mHro9DXLDE1zpbzfa4`。生产数据库保持`v22_merge_import_owner`，本次未执行迁移或数据库恢复。
- **推送及门禁修复：** 首先推送8b5ba254，随后提交b3bcfa6e／c31ee66c／05a479e6／469223ce，修复真实CI暴露的合并节点相对回退歧义、旧owner替身与断言、取消测试无限等待及既有行数门禁。保留原模块预算；practice路由的固定输入准入AST与原50行适配器预算分别验证。队列purge移除冗余变量，投影宽限期复用现有运行时模块，学习计划提取同模块账号锁定检查；无新依赖或迁移。并行`codex/database-consistency-repair`工作区及未提交v23没有纳入。
- **最终CI：** [CI](https://github.com/ly9098-prog/MemoGrad/actions/runs/44548871793)、[Reliability Gate](https://github.com/ly9098-prog/MemoGrad/actions/runs/44548871857)、[CodeQL](https://github.com/ly9098-prog/MemoGrad/actions/runs/44548871945)全部success。静态／非GPU主清单8954 passed／13环境跳过；附加69／30项回归通过，另41 passed／59既有xfail。可靠性包含真实私有PostgreSQL／Redis及默认租约下Worker被杀后的恢复验证。本地8967项分段覆盖及修复回归汇总8955通过／12跳过；不同环境结果分别保留，不合并成单次运行。
- **镜像预检：** 固定Git归档SHA256=`9564836c61ad7f9f64b6d47a6c798ad998d2d2bf80781a16137a22e45dcb23ab`；后端1004个Python文件指纹、三个角色生产配置、五模块导入／五目录写权限及隔离500／预检CORS、安全头、关联编号和认证禁缓存验证通过。Admin隔离六页面／34资源检查及35个路由清单条目通过。
- **线上验收：** 两域名82项HTTP／当前资源检查通过，含58项JS／CSS；另140项补充检查通过，含122个旧静态资源逐文件内容哈希、版本标签、匿名鉴权与安全头。v22 owner列／索引、request canonical唯一索引及legacy索引移除状态正确。10个受保护文件指纹与PostgreSQL／Redis／Nginx容器基线不变；Nginx检查与reload通过，未重建数据库或缓存容器，未写入真实业务配置。
- **旧资源404修复：** 启动后复制的旧文件存在于容器，但Next.js16.4.6生产静态索引在启动时建立，旧BUILD_ID manifest返回404。已将旧资源烘焙到Admin兼容镜像，并以当前构建文件覆盖同名路径；先隔离验证全部122文件及当前页面，再仅替换Admin并reload。源码／构建ID／revision标签保持；原始镜像保留为`deploy-admin:source-469223ce`，最终兼容镜像为`deploy-admin:release-469223ce-static-retained`，亦指向正式release／latest标签。没有通过回退业务代码解决。
- **最终镜像：** app／worker／scheduler=`sha256:302fdb055c1690f37f7d9f8e72c666f0b678cee3af0bebce2cb6c014c844504f`；Admin=`sha256:19f13954495ab0d5f20a1618de01619563a8d54f1ad90e9b9b70e24a36d8037a`。
- **备份与回退：** 服务器`<backup-dir>/main-20261119-8b5ba254`（目录沿用最初快照名，metadata最终提交为469223ce）。准备与切换前两份PG dump各23,344,850字节且均经pg_restore目录校验；24个待更新原文件恢复哈希和四个旧镜像身份校验通过。源同步1新增／24更新／0删除，保留三个服务器私有文件。回退入口：`python3 <backup-dir>/main-20261119-8b5ba254/release/ops.py rollback`，恢复旧源码／镜像，数据库保持v22；本次未实际执行整站回退／数据库恢复，未清理镜像／缓存／卷。
- **证据：** 服务器`release-summary.json`／`acceptance.json`／`extra-acceptance.json`／`ci-checks.json`／`static-retention.json`；本地副本位于`<local-home>/.codex/visualizations/2026/11/19/01a1f2de-adf7-7600-8915-acf63e6abafb/deployment-469223ce`。验收为健康、公开接口、鉴权边界与静态资源，未使用真实账号执行业务写入；本次部署范围为后端及管理端，未发布微信小程序。

### 2026-11-19：Admin 顶部圆角与前后端 v22 发布完成

- **最终结果：20:27:41上线81e71883，生产数据库v22_merge_import_owner。** Admin BUILD_ID=TRi0hGy-iEendoy1DWkas；app／worker／scheduler／admin均已更新且0重启。Nginx检查／reload通过，Postgres／Redis／Nginx容器基线与10个受保护文件保持。
- **验收：** 82项HTTP／资源检查、线上真实JS／CSS配模拟API的24项跨页面检查与2项圆角衔接检查通过。两个域名58项JS／CSS均可用；readiness ok／degraded=false；v22 owner列／索引和request canonical唯一索引正确，legacy索引已移除。圆角外侧与侧栏背景一致，展开和收起截图均已查看；无业务配置写入。
- **迁移与回退：** 生产升级0.570秒；此前真实dump隔离PG v20-v22-v20-v22、两表5秒锁超时回滚、历史行hash／计数保持、旧运行镜像直接读取v22均通过。修复回退依赖post-migration日志的问题；独立review mock复演通过，最终No findings。未实际生产回切或还原数据库。
- **最终工件：** <backup-dir>/admin-rounded-20261119-81e71883，3199文件归档SHA256=f5e907b31605c54c86eeeb61263eb359c3d1faa9121ed857e3713a50fe3bd0a7。prepare／activation前两份dump各23,344,529字节并有pg_restore清单，源码备份和v22兼容回退镜像保留。本地/tmp/pa-rounded-v22-*保存验收／浏览器／截图。未推送，主目录并行dirty与原Dockerfile定向stash保留；构建缓存未清理，builder停止，根盘15G可用。

准备阶段记录（以下临时版本与阻塞均已被上述最终结果替代）：

- 用户授权圆角、提交、前后端部署及迁移。UI提交9f0ce56e；最终快照730f9e59包含main依赖／安全修复及发布审查补齐的旧队列归属校验。Admin2200测试／24项浏览器断言、相关后端800项、修复后Worker187项通过，独立修复复核No findings；不表述为全量后端门禁无遗留。
- 工件：<backup-dir>/admin-rounded-20261119-730f9e59，3194文件提交清单，归档SHA256为5a092782bfabfa2dd0aabb45621e1e53a89a866515e31d6ae8e1f121d0ff3bc3；前置9f0ce56e目录留有23,344,470字节新dump及pg_restore清单，已复制到最终目录，未覆盖旧回退。后端镜像完成，Admin构建未确认完成。
- 阻塞：约19:30起SSH／HTTPS持续超时，19:39复测其他外网正常但生产仍超时。两轮Admin构建发生重叠，资源调度不当；真实原因和进程状态需恢复后读资源／内核日志，不直接认定OOM。已中止本地构建连接并暂停后续发布；从未调用activate.py，未执行生产v21迁移／四服务切换。
- 迁移保护：PG15.15独立实测5秒lock_timeout遇锁中止且事务回滚，15秒单SQL／45秒总预算；解除锁后0.849秒升v21并回填。生产最后可读outbox40条均published、0长事务。最终dump隔离PG回环、v21兼容回退实际构建／角色预检、最终上线验收尚待恢复后执行。
- 下一步：通过云控制台恢复实例，核验原7服务和v20；以单轮受限构建继续发布。保留构建缓存，不自动降级／恢复数据库，不将本记录视为上线成功。当前本地工作区干净，main并行修改保留，未推送。
- 19:49续进：用户重启后7服务及readiness正常、数据库仍v20，无残留构建；未发现前次启动OOM日志。补充提交14b6847c修正圆角可见边界：统一shell与侧栏背景，24项浏览器回归及2项圆角衔接检查通过。最终发布工件将改用14b6847c；构建改为专用单核／1792MiB／max-parallelism=1的BuildKit，已核验实际容器资源限制。仍未切换生产或执行v21。
- 用户纠正v22后：核实main已提交486083c2、本地库已v22，生产仍v20；合并固定的已提交5bfeaaaf／486083c2为81e71883，主目录25处并行dirty未纳入。目标改为v22_merge_import_owner；工件<backup-dir>/admin-rounded-20261119-81e71883，3199文件归档SHA256=f5e907b31605c54c86eeeb61263eb359c3d1faa9121ed857e3713a50fe3bd0a7。前后端镜像完成，前端／依赖与14b逐字一致，后端覆盖4处运行源码，镜像1003个Python文件哈希校验通过。149回归通过／12 PG专用跳过，正在重做v22实dump隔离验证；此前v21通过结果不视作v22验收。
- v22实dump回环已通过：两表锁超时回滚、v20-v22-v20-v22、历史计数与outbox／导入批次完整行hash不变、canonical唯一索引存在且legacy移除、新旧6角色／6前端隔离页通过。独立审查发现回退依赖post-migration日志的护栏缺陷，已改为迁移前固定镜像身份并验证clone v22，回退按证据／镜像ID／head检查；正在最后复核与重跑，生产仍v20。

### 2026-11-19：Admin 装饰边线、死代码与生产磁盘清理

用户授权去掉各页主内容区域内无用竖线、清理Admin前端死代码、提交部署，并清理生产旧备份／悬空镜像和磁盘空间，明确保留构建缓存；随后补充授权清理更早历史回退镜像。

- 代码：提交`924e947ab4a29d2c694fe8911e2da67dd916f25e`（`refactor(admin): 移除页面装饰边线并清理死代码`），19个前端文件净减少3042行。移除共享ManagementPage装饰伪元素的左右边框，保留业务分隔；删除8个无消费者旧组件／工具模块、废弃UI片段和专用CSS。保留仍被跨端同步脚本使用的LaTeX映射、运维／合约脚本；不变更依赖、锁文件、API或数据库。提交留在本会话隔离工作区，未推送，未覆盖main上并行依赖提交与同文件未提交修改。
- 发布：北京时间 **18:05** 上线`deploy-admin:release-924e947a`，BUILD_ID `JWFTPeckgKakr3F_hDOfx`。源码归档SHA256 `11c05ccf9f18326c89fdaf8498c7726e9d4d4a7ef395c9ee386661ab0a9e2b03`；生产修改前19个目标文件哈希均与提交父版本996198ca匹配，先备份和隔离容器验收，再替换Admin及平滑reload Nginx，8个废弃源码按清单删除，无全量目录清理。保留上版静态资源和回退脚本。
- 验证：完整Admin check通过185文件／2200测试、类型检查及33路由构建，ESLint0 errors／73既有warnings；最后移除未使用审计标签函数后再次通过类型检查与4项定向测试。30个页面在1440／390两档共60组模拟API浏览器检查通过，边框宽度均0、无横向溢出／运行时错误；线上真实JS／CSS配模拟API的6组检查通过。上线后与空间清理后两个域名80项HTTP／资源检查均通过，内部readiness正常且未降级、Admin0重启。未用真实账号写业务配置。
- 空间清理：精确清单位于`<backup-dir>/admin-cleanup-20261119-924e947a/cleanup-plan.json`。删除24处旧备份／部署归档（文件总计1,282,912,068 bytes）、50个过期标签对应44个旧镜像及1个已退出的验收容器；随后仅执行dangling image prune，无额外回收项。释放10,059,681,792 bytes（9.37GiB），清理后根盘40G，已用23G／可用18G／57%；镜像57→13，`<backup-dir>`降至191M。
- 保留与保护：保留当前／上一版Admin发布的回退链、后端v20兼容回退及其Admin配套镜像、11月19日两份数据库备份和较新Redis备份。两份当前数据库备份经PG15 pg_restore --list验证；11月12日保留归档为v1.16格式，PG15不支持读取，本轮仅校验PGDMP头，未恢复演练。清理前后133条BuildKit缓存ID与15.21GB总量保持不变，未运行builder／buildx／system prune，未删除数据卷；7个运行容器ID／镜像／重启数不变，8个受保护配置／证书／Dockerfile哈希不变。
- 回退与历史记录：本次Admin可用`python3 <backup-dir>/admin-cleanup-20261119-924e947a/release.py rollback`恢复原镜像和19个文件后reload Nginx；本次未执行回切。`admin-model-catalog-20261119-996198ca`与`admin-backend-20261119-4e4dfca9`备份保留。更早条目描述的回退目录／镜像可能已清理，应以本次cleanup-plan中保留清单为准，不能继续假定旧记录的工件存在。
- 证据：服务器本轮目录含source-manifest、source-before.tar.gz、baseline、构建／验收日志、release.py、cleanup.py、cleanup-plan.json及cleanup-acceptance.json；本地`/tmp/pa-admin-cleanup-{check.log,browser-report.json,live-browser-report.json,acceptance.json}`与`/tmp/pa-admin-space-cleanup-acceptance.json`。

### 2026-11-19：Admin 模型目录启用优先排序

沿用用户本会话提交部署授权，接续左侧模型目录优化。提交`996198ca2eab7bd9d34e640c2442d7d78abb7737`（`fix(admin): 模型目录优先展示启用模型`）仅包含3个Admin文件，已快进本地main，未推送。

- 行为：启用模型始终排在停用模型之前，包含已保存本机顺序及停用默认模型；各组内继续支持拖动与上下移动。跨组拖放无效，组边界移动按钮禁用；保存启用状态后自动归组，保留当前选中项与排序时的未保存草稿。不改变后端调用优先级。
- 发布：北京时间 **17:33** 上线`deploy-admin:release-996198ca`，BUILD_ID `vhnkHVbL9mVsOBQ9AWqxO`。归档SHA256 `fcbdb19a715726a1dbd780c6ba745c39a0e68048a009fe8e03878cf0a2e734b6`；先备份并完成隔离容器检查，再仅替换Admin及平滑reload Nginx，保留旧静态资源。
- 验证：完整Admin check通过185文件／2200测试、类型检查与生产构建；ESLint 0 errors／75既有warnings。两个域名80项HTTP检查通过，含58项JS／CSS资源；内部readiness正常、Admin 0重启。本地及线上真实JS／CSS配隔离模拟API分别17项浏览器断言通过，含桌面／窄屏、真实拖动、跨组边界、刷新、草稿及状态归组，未修改真实模型配置。
- 保护与回退：`<backup-dir>/admin-model-catalog-20261119-996198ca/`保留3个原文件、旧镜像`deploy-admin:before-996198ca`、源码归档／manifest、旧静态资源、基线、构建日志与`acceptance.json`。`python3 release.py rollback`可恢复原Admin镜像和目标源码后reload Nginx，本次未实际执行回切。8个受保护文件指纹及app／worker／scheduler／PostgreSQL／Redis／Nginx容器ID、镜像、重启数不变，无数据库操作，既存Dockerfile未提交改动保留。
- 证据：`/tmp/pa-model-enabled-check.log`、`/tmp/pa-model-enabled-browser-report.log`、`/tmp/pa-admin-model-996198ca-acceptance.json`、`/tmp/pa-model-enabled-live-browser-report.log`及`/tmp/pa-model-enabled-live-{desktop,mobile}.png`。

### 2026-11-19：Admin 模型目录左侧拖动排序与详情精简

用户明确要求手柄位于模型条目左侧，并授权提交及部署。已在本地 main 提交 `791c071f0fec9833f6c47c87185aed4dd9eb6368`（`feat(admin): 支持模型目录拖动排序并精简详情`），仅包含6个Admin文件，作者／提交者lmh，无AI attribution，未推送。保留既存Dockerfile权限修复与原开发目录并行改动。

- 行为：手柄位于条目左侧，移动弹层向右展开；支持原生拖动、键盘方向键和点击上／下移动，触屏目标44px。目录顺序按账号保存在本机并同步同源标签页，搜索／筛选保留隐藏项原位置；保留未保存草稿。右侧已移除“API端点 → 模型网关 → 能力绑定”概览条及专用代码／样式。未修改模型调用优先级、API或数据库。
- 发布时间：北京时间 **17:09**。从提交归档（SHA256 `4ebaf2cc7f5b3d118a89591d680bfb27c1b9139c124170f7dda86a2479e94b55`）构建 `deploy-admin:release-791c071f`，生产BUILD_ID `Ln3rATliNjlauRKCr261q`；先经隔离容器的5个关键页面HTTP检查和产物内容检查，再仅替换Admin容器，校验／平滑reload Nginx，并保留上一版静态资源以兼容已打开页面。
- 备份与回退：`<backup-dir>/admin-model-catalog-20261119-791c071f/`，含源归档／清单、旧镜像标签 `deploy-admin:before-791c071f`、2个原文件、6目标清单、旧静态资源、8个受保护文件哈希、7服务基线、构建日志、`acceptance.json`与`release.py`。回退入口为`python3 release.py rollback`（先核对保护基线，恢复原Admin镜像及本轮源文件并reload Nginx）；本次未触发回退，不表述为已演练生产回切。
- 验证：本地 `npm run check` 185文件／2195测试、类型检查及33路由构建通过，ESLint 0 errors／75既有warnings；39项本地浏览器检查通过。线上两个域名80项HTTP检查通过，含58项JS／CSS资源；内部readiness正常且未降级，Admin 0重启、启动日志无异常。线上真实JS／CSS配隔离模拟API的10项浏览器断言通过，含左侧手柄、真实拖放、草稿、刷新恢复和窄屏移动；未使用真实管理员凭据或修改生产模型配置。
- 保护核对：app／worker／scheduler／PostgreSQL／Redis／Nginx六个容器ID、镜像及重启数与本次发布前相同；8个配置／证书／Dockerfile等受保护文件哈希不变。宿主源文件差异精确为6个Admin文件，不执行数据库操作、全量同步或清理。`npm ci`报告7项moderate依赖审计问题，锁文件未变更，未在本轮UI任务中升级依赖；Compose既有卷标签及Nginx http2弃用警告保留。
- 本地证据：`/tmp/pa-model-catalog-left-check.log`、`/tmp/pa-model-catalog-left-browser-report.json`、`/tmp/pa-admin-model-791c071f-acceptance.json`、`/tmp/pa-admin-model-791c071f-live-browser-report.json`与`/tmp/pa-admin-model-791c071f-live-{desktop,mobile}.png`。

### 2026-11-19：main Admin 前后端发布与 v20 迁移

用户授权更新生产 Admin 前后端，并单独确认 v20 数据库迁移。本轮从干净 main 提交 `4e4dfca9213767dd4da1f31fdb2b8c5cb3050f93` 导出源码并独立构建，未同步原开发目录的并行未提交变更。北京时间 **15:13** 完成准备，**15:22** 首次切换，修复 scheduler 镜像目录权限后于 **15:50** 完成最终验收。正式后端镜像包含本轮 Dockerfile 权限修复，该补丁已保留在 main 工作区，尚未提交／推送。

- 最终镜像：app／worker／scheduler 共用 `deploy-app:release-4e4dfca9-runtime-dirs`，ID `sha256:7da427ba0ccbb53abae453707c73108851d4ff73410b3f29cde39dd99c6b5776`，保持各自角色入口。Admin 为 `deploy-admin:release-4e4dfca9`，ID `sha256:663a9eacb44007b88d3fe015c988e9539e0421772e6938cd5fdb9125f60921f1`，BUILD_ID `KhOu2lqNRd1K6jE0Ffqhh`。初始后端镜像 `f56f3871441b` 保留以便追溯。
- 备份与证据：`<backup-dir>/admin-backend-20261119-4e4dfca9/`；初始数据库归档及 `database-before-activation-20261119-152144.dump` 均为 23,334,475 bytes、`pg_restore --list` 通过，后者 SHA256 `aa706bada339f05c4bebf1e27d72d2f4800e8ce5820bf2bc0c2f9f61134498ea`。旧源码归档 2,890,252 bytes，构建文件补充归档 163,845 bytes；保留四个原运行镜像标签、构建／切换日志、`acceptance.json`、`runtime-fix.json`、`rollback-v20-preflight.json` 及运维脚本。
- 发布门禁：合并阶段 Admin 2178 项、TypeScript、lint 及生产构建通过；本轮额外后端导入／OCR／AI 回归 104 项通过。新后端生产配置与数据库只读连接验证成功；新 Admin 隔离容器内七个页面 HTTP 200 且含静态资源引用，测试容器已移除。此检查不等同于真实管理员业务写入验收。
- v20 迁移：用户明确确认后，用新镜像显式执行 `alembic upgrade v20_batch_upload_idempotency`；新增可空 `submission_fingerprint VARCHAR(64)` 和 `uq_import_batch_jobs_request_id` 唯一索引，SQL 复核均存在、Alembic head 正确。迁移前生产三条批次均无 request_id、重复组为零；未手工改写或删除历史批次。
- 发布故障与修复：首次 scheduler 未挂载 question-assets 卷，镜像只预建 avatars，非 root 用户无法在 root 所有的 static 目录下创建 question-assets。恢复旧 scheduler 的尝试又被 `db=v20 / image head=v19` 的严格版本校验拒绝，未恢复数据库。最终 Dockerfile 统一预建三个静态目录并设为 app 所有；实际生产配置下 web／worker／scheduler 同步及异步校验均通过后替换三个后端容器。修复仅涉及镜像目录准备，未放宽运行用户、权限检查或迁移校验。
- 线上验收：北京时间 15:50，82 项 HTTP 检查全部通过，含两个域名的七个页面、健康／公开科目／鉴权边界及 58 个 JS／CSS 资源检查；内部 readiness `status=ok, degraded=false`，四个应用容器均 0 次重启，当前启动日志未检出 Traceback／FATAL／未捕获异常。新 FastAPI 0.162.5 的 HTTPBearer 对匿名 Admin API 返回 401 与 Bearer challenge，已核对运行库实现并纠正最初按旧版 403 编写的四项断言；首轮失败报告保留为 `acceptance-initial-contract-403.json`。
- 保护核对：PostgreSQL／Redis／Nginx 容器 ID、镜像及重启次数与发布前一致；十个配置／证书／受保护文件哈希一致。按清单创建 131、更新 231、定向移除七个淘汰源码文件，并保留三份私有文件／系统元数据；额外 Dockerfile 权限覆盖记录于 `runtime-fix.json`。未使用目录级 `--delete`，未覆盖环境、证书、Compose、Nginx 或部署入口，未推送或发布小程序。
- v20 兼容回退：在三个旧后端镜像上仅补入 v20 迁移元数据及目录权限，保留旧运行代码，生成 `deploy-{app,worker,scheduler}:rollback-v20-4e4dfca9`；三个角色的生产同步／异步校验全部通过。`release/rollback.sh` 已改为使用这些镜像及原 Admin 镜像，并先校验数据库 head，再等待就绪和 reload Nginx；不会自动降级 schema、恢复数据或宿主源码。最终回退脚本未实际执行，不将配置预检描述为完成生产回切演练。
- 验收边界：未使用真实管理员凭据执行登录／保存／导入写入，未以真实用户创建测试任务。源码和目录权限补丁均留存；当前工作区 Dockerfile 差异检查通过，补丁尚未提交，原开发目录并行改动未被纳入发布。

### 2026-11-13：Admin 题库消息清理 Illegal invocation 修复发布

用户回复“确认并提交”，授权提交及生产 Admin 发布。提交 `61b8a86b fix(questions): 修复消息清理导致的页面崩溃` 仅包含 `use-question-feedback.ts` 及同名回归测试，作者/提交者均为 lmh，无 AI attribution，未推送。生产只同步运行时 hook，保留其他已上线代码与配置，使用服务器既有 `deploy/scripts/deploy.sh update-admin` 和 Docker layer cache 构建、替换 Admin，并校验/平滑重载 Nginx。

- 北京时间 **2026-11-13 22:36** 完成发布与 HTTP 验收；Admin 新镜像 `sha256:090c3b73566f0c016dd880834d2235d2d012bd6b41240190d7a5fd356640fcf8`，BUILD_ID 从 `3LeVemKSM13B_AxwB41TF` 更新为 `q8wjLBcY4TlIk2RYQ8VIu`。运行时文件 SHA256 为 `d58530229337d6de1d5a91b0e55e5f276727f930dbea64051763787c6781ac73`；启动日志无错误标记、Admin 0 次重启。
- 备份与回退：`<backup-dir>/admin-feedback-20261113-61b8a86b/`，含原 hook、发布文件、7 个容器基线、513 个 Admin 源文件哈希、25 份配置/证书哈希、构建日志及 HTTP/浏览器验收 JSON。旧镜像保留为 `deploy-admin:before-feedback-61b8a86b`（`9019f0b6a7b5`）。`rollback.sh` 恢复原 hook 和旧 Admin 镜像标签，使用 `--no-deps --no-build admin` 替换前端并 reload Nginx；本次未触发回退。
- 保护核对：源文件哈希对照仅 hook 改变；app、worker、scheduler、PostgreSQL、Redis、Nginx 六个容器的 ID、镜像、启动时间与重启次数均不变；25 份配置/证书哈希均不变。未执行迁移、数据库写入、全量同步、小程序发布或清理；构建后根盘可用约 7.8GiB。
- 验证：提交前定向回归再次 **7/7**；最终实现的前置完整验证为 **150 文件 / 1874 项通过**、typecheck 通过、全仓 lint 0 errors / 138 warnings、改动两文件 lint 0 warnings、33 页生产构建通过。服务器构建成功且使用缓存；Compose 原有卷归属警告保留，未扩展修复。
- 公网验收：两个域名题库页、登录页、live 与 JS/CSS 资源共 **36 项 HTTP 检查通过**，题库 HTML 保持 no-cache；内部 readiness 为 `status=ok, degraded=false`。两个域名匿名 Admin API 均维持 HTTP 403。
- 浏览器验收：22:38 由 Chromium 155 加载真实生产新构建及原问题 URL，API 全部拦截为合成管理员/题目数据、剪贴板写入也由浏览器夹具替代；不使用真实凭据、不向生产转发测试 API 请求。实际点击复制后提示自动消失和手动关闭均通过，题库组件继续存在，pageerror 为 0。证据 `browser-acceptance.json`；这不替代真实管理员登录、保存等业务写入验收。
- 现有常驻标签页仍可能执行部署前代码，需要刷新一次加载新构建；不把服务器替换等同于浏览器内存代码已自动更新。根因与历史缓存归因更正见 `docs/project/BUGS_HISTORY.md` 2026-11-13 条目。

### 2026-11-13：科目禁用治理与 Admin 审核工作台发布

用户明确授权部署科目治理及 `/review`，本轮发布 `950c3c87`、`60077a85`、`1454f068`。后端五个目标文件分别叠加至各角色原镜像；Admin 在独立本地目录生产构建，API 基址为 `/api/admin/v1`，保留服务器独立的侧栏修复（SHA256 `247f30923c50506dc49c5803d368c77f91393ca24375f037b4a1b3007a93cc3b`）。23 个源码文件按清单同步及 SHA256 核验，未同步无关未跟踪文件。

- 2026-11-13 18:18（Asia/Shanghai）完成 app、worker、scheduler、admin 四个容器替换，随后 Nginx 校验及 graceful reload。新镜像短 ID 分别为 `cab272b29845`、`ce727cf1ec73`、`aca0a5566623`、`9019f0b6a7b5`；Admin BUILD_ID 为 `3LeVemKSM13B_AxwB41TF`。PostgreSQL、Redis、Nginx 容器 ID 均未改变。
- 本地验证：相关后端 **387 passed**；Admin typecheck 通过、lint **0 errors / 137 warnings**、**151 个测试文件 / 1875 tests passed**，当前工作区与保留线上侧栏修复的独立生产构建均通过。独立构建首次因 node_modules 外部符号链接被 Turbopack 拒绝，改用独立依赖副本后通过，未修改业务实现。
- 上线验收：内部 live/ready 均 200，readiness `status=ok, degraded=false`；四个容器重启次数均 0，启动日志未检出 ERROR/Traceback/Error。两个公网域名 `/health`、`/review`、`/subjects`、`/login`、游客科目接口均 200，审核页 15 个 JS/CSS 资源各自可用。Admin 科目与题目接口匿名访问保持现有 HTTP 403 边界；首次探针误期望 401，核对 HTTPBearer 既有实现后按实际契约通过。
- 科目只读验收：生产 10 个科目目前全部启用；正式刷题目录与数据库启用范围一致，使用新 `practice:subject_tree:student:v2` 缓存键。逐科目在内存副本上禁用，10 种场景均排除该科目及后代，未更改生产开关。
- 备份及回滚：`<backup-dir>/subjects-review-20261113/`，含约 23 MiB 数据库自定义格式备份（已通过 pg_restore --list 检查）、旧源码归档、四个原镜像回退标签、源码校验清单、构建日志及发布说明。`rollback.sh` 恢复四个运行镜像及 latest 标签并 reload Nginx，不自动恢复数据库或源码；源码回退归档另行保留。
- 边界：未迁移，数据库 head 保持 `v19_pomodoro_subject_allocations`；未修改业务数据、生产配置或依赖；未推送、未上传发布小程序。未执行真实管理员审核写入、生产科目开关切换或微信真机验收。Compose 既有卷标签与 Nginx http2 弃用警告保留，未扩大任务修复。

### 2026-11-13：Admin 侧边栏修复发布与受限磁盘清理

用户明确授权更新 Admin 部署并清理服务器磁盘，要求保留 `<deploy-root>` 下部署相关文件及镜像构建缓存。本轮仅同步 `admin-frontend/src/components/layout/sidebar.tsx`，对应本地提交 `1310c479`；未推送该前端分支。先备份原文件并标记旧镜像，再运行服务器既有 `deploy/scripts/deploy.sh update-admin`，沿用 Docker layer cache。生产构建生成 33 个页面，仅替换 Admin 容器，随后校验并 graceful reload Nginx。

- 回退文件与证据：`<backup-dir>/20261113_admin_sidebar_1310c479/`，含 `sidebar.before.tsx`、`before.json`、部署与清理日志、清理前后清单和 `deployment-result.json`。旧镜像保留为 `deploy-admin:rollback-20261113-sidebar`，本轮未执行回退。
- 新 Admin 镜像：`sha256:56c5d7f7bf9e724a4b67df08ceb7c419e00a1cc82251bde11be79d4b0a09771c`；BUILD_ID 从 `HSn5ylBsrKAoIrVFRnPUd` 更新为 `eTWP37ZUAKhan1_MiJRKo`。服务器源文件 SHA256 与本地一致，Admin 0 次重启、启动日志未检出 ERROR/uncaught/unhandled/exception。
- 运行验收：公网 `/login`、`/health/live` 均 200，公网 `/health/ready` 保持 403；服务器经本机 Nginx 的 `/` 为 307，`/login`、live/ready 为 200；带生产 Host 的 app 内部 readiness 为 `status=ok, degraded=false`。未使用真实管理员账号验证侧边栏点击行为；发布前本地前端类型检查与 1,873 项测试通过，lint 为 0 错误、138 条警告。
- 保护核对：app、worker、scheduler、PostgreSQL、Redis、Nginx 六个容器的 ID、镜像、启动时间及重启次数均保持原值；26 份部署配置与证书文件哈希不变，基线 3,547 个部署目录文件无缺失。未执行迁移、数据库修改、全量 rsync 或 `--delete`。
- 清理仅调用 `journalctl --vacuum-time=14d` 和 `dnf clean all`，未执行任何 Docker prune、镜像删除或卷删除；`/tmp` 中的 SQL、诊断文件以及部署备份均保留。DNF 报告移除 0 个文件；journalctl 实际删除 5 个归档系统日志，报告回收 242.6 MiB，清理前后文件系统空闲增加 254,210,048 字节（约 242.4 MiB）。
- 清理估算偏差：最初按文件 mtime 估算为 4 个 journal 归档，但 journalctl 的实际回收集合为 5 个，导致一次后置集合断言失败。未重跑清理；后续独立只读验收确认删除对象均在 `/var/log/journal/`，部署文件无缺失，构建缓存无减少。该持久化日志目录实际最早保留记录为北京时间 **2026-11-01 12:32:56**，不能表述为完整保留最近 14 天；其他现存系统文本日志未清理。
- 原有 203 条 BuildKit 缓存记录全部保留，构建后为 208 条，清理前后均为 208 条。最终可用空间约 7.9 GiB；没有为扩大回收空间而删除回退镜像、业务数据、部署文件或构建缓存。

### 0.1 科目目录匿名读取修复发布（2026-11-06）

北京时间 2026-11-06 01:07，用户单独授权后完成：仅将 `backend/app/api/v1/practice.py` 的 `/practice/subjects` 依赖改为可选身份；此前游客匿名请求生产仍返回 403。以旧运行 app 镜像为基底离线叠加该文件，无依赖、迁移或配置变更；仅重建 app 并校验/重载 Nginx，Admin、scheduler、worker、PostgreSQL、Redis 均未重建。

- 备份：`<backup-dir>/subject-auth-20261106/`，含主机/容器原文件、前后容器清单、构建与验收日志；旧镜像 `deploy-app:before-subject-auth-20261106`（`sha256:4363193b71d4e3e65672caf59d76f96c2ed72c97970d712732f231dd39b8e347`）。
- 新镜像：`deploy-app:subject-auth-20261106`，亦标记为 `deploy-app:latest`，ID `sha256:86fc21843df44840f2f1bad1c735dda81c282df9d47182b1c4b30cbc46d7d4b5`。发布文件 SHA256 `e527f2473516075299328af90816f6b822e3f46134f7ad491b1f287ee2ba5613`。
- 验证：发布前 pytest 54 项、严格 Ruff、compileall 通过；app healthy、0 次重启、内部 live/ready 200；两个生产域名匿名科目目录 200，包含高数、线性代数、英语和政治，错误凭据 401，正式出题/提交/收藏仍拒绝匿名访问，游客科目接口 200。具体结果 `acceptance.json`。
- 回退：服务器执行 `bash <backup-dir>/subject-auth-20261106/rollback.sh`，恢复备份源文件与旧镜像、重建 app、重载 Nginx，随后复验内部健康；本次检查通过，未实际触发回滚。没有数据库 schema/data 变更，不需要数据库回滚。
- 边界：未部署小程序或 Admin，未提交/推送，未开展模拟器/真机及审核验收。后续常规构建使用已同步的服务器源码，勿误回退此可选身份修复。

### 0.2 共享 AI 健康与预热重试发布（2026-11-06）

北京时间 2026-11-06 02:57—03:03，用户授权“部署更新”后完成后端发布。仅更新 AI 健康缓存、真实调用健康反馈、预热失败分类与队列重试预算相关的 8 个文件；分别以 app、worker 原运行镜像为基底离线叠加，不升级依赖、不迁移数据库。先替换 worker，再替换 app，随后检查并重载 Nginx。Admin、scheduler、PostgreSQL、Redis 和 Nginx 容器 ID 均保持原值。

- 备份与证据：`<backup-dir>/ai-health-20261106/`，含原主机/容器文件、镜像标签、前后容器清单、文件 SHA256 清单、构建/验证日志和 `acceptance.json`。旧镜像保留为 `deploy-app:before-ai-health-20261106`、`deploy-worker:before-ai-health-20261106`。
- 新 app：`deploy-app:ai-health-20261106`（同时标记 `latest`），ID `sha256:fadb5f8f6b7ce40633f0b6a2303806415241f8aeb9b5f10735377d8e9acceb31`；新 worker：`deploy-worker:ai-health-20261106`（同时标记 `latest`），ID `sha256:6ca2618b7452578d749afe6b00d32baeb55640e60468270bb7e83709179d74f0`。两容器及主机上的 8 个文件均匹配发布清单。
- 发布前定向 pytest **122 passed**；镜像预检验证成功租期 1800 秒、刷新间隔 300 秒、检查中重试至少 65 秒、历史可用性死信重试预算至少 3 次。预检曾因工件目录权限和旧 COPY 缓存失败，均发生在生产替换前；改为逐文件 COPY 并显式设置 0644 后，通过非 root 用户预检才执行切换。
- 运行验收：app `healthy`、角色 `web`；worker 运行、角色 `worker`；均 0 次重启、启动日志无 traceback。带生产 Host 的内部 live/ready 均 200；两个生产域名 live、公开科目目录和游客科目均 200，科目树共 10 个节点、包含高数和线性代数；无效身份仍为 401。
- 真实模型共享状态：仅按正常准入触发一次健康探测，完成后模型 69 为 `available / enabled=true`，成功租期 1800 秒。随后从 worker 独立进程只读检查，读到同一 `updated_at` / `healthy_until`，确认跨容器共用 Redis 状态；未清空缓存或修改模型配置。证据 `health-smoke-app.log`、`health-smoke-worker.log`。这是连接探测，不等同于真实题目的复盘生成或预热成功。
- 历史任务：验收时 V2 `prewarm_analysis` 死信 3 条；本轮未手动或批量重放，也未以真实用户数据创建测试任务。历史死信需后续从 Admin 审计入口逐条重试并检查最终缓存。
- 回退入口：服务器执行 `bash <backup-dir>/ai-health-20261106/release/rollback.sh`，恢复原主机文件和旧镜像、重建 app/worker、复验存活并重载 Nginx。本次未触发生产回退；无数据库变更。
- 客户端边界：错题详情目录与 Windows 项目镜像核对一致，本轮未复制镜像文件。官方 WCC 与编译模板回归已通过；原 `cli.bat` 出现递归错误，直接使用 Windows Node 可读取 CLI 帮助，但预览初始化因预期用户配置目录的 `Default/.cli` 不存在而失败。未上传、发布或提审小程序；模拟器、真机及真实复盘生成仍待验证。未提交、推送。

### 0.3 AI 审查后修复与策略收敛发布（2026-11-06）

北京时间 2026-11-06 03:34 完成发布验收。本轮仅在 §0.2 镜像上叠加三个文件：`app/services/ai/prewarm_transition.py`、`app/services/worker_task_types.py`、`app/services/task_queue_v2_dead_retry_contract.py`。预热模块负责恢复历史可用性死信预算，worker 任务类型模块选择策略，通用队列不再解析 AI 错误文本；既有预算、重试次数重置、任务版本与 fencing 行为保留。没有新增模块、依赖或迁移。

- 备份：`<backup-dir>/ai-cohesion-20261106/`，保留主机/容器原文件、前后容器清单、原镜像及验收日志；旧镜像标签为 `deploy-app:before-ai-cohesion-20261106`、`deploy-worker:before-ai-cohesion-20261106`。
- 新 app：`deploy-app:ai-cohesion-20261106`（亦标记 `latest`），ID `sha256:f1749399f334179b8c0fe4634c5a1870192975bbbe588c33f2a7dc95cff88a14`；新 worker：`deploy-worker:ai-cohesion-20261106`（亦标记 `latest`），ID `sha256:2dff20ce51bbf074fbbb08cd6e992bfbc7cfe4cf09146cb47ef6365ece8b405b`。
- 发布前后端相关回归 **596 passed**，本轮三个业务文件及两份测试严格 Ruff、app compileall 通过；镜像用原非 root 用户离线验证三个文件 SHA256、历史预算恢复、其他任务隔离及此前 1800 秒成功租期/300 秒刷新间隔。
- 线上三个文件在主机、app、worker 均匹配清单；app healthy、worker running，分别为 web/worker，0 次重启、启动日志无 traceback。内部 live/ready 200；两个生产域名 live、科目/游客科目均 200，科目树仍有 10 个节点；无效身份 401。其余容器 ID 不变，未重建 Admin/scheduler/数据库/Redis，Nginx 仅检查并 reload。证据 `acceptance.json`。
- 回退：`bash <backup-dir>/ai-cohesion-20261106/release/rollback.sh`，恢复三个源文件与 §0.2 运行镜像，重建 app/worker 后复验存活并 reload Nginx。本轮未触发回退，未迁移或手动重放历史任务；队列计数仅作验收时快照，不能推断历史任务已生成成功。
- 小程序：修复隐藏时清掉重试计时器、返回命中失败缓存却不恢复检查的问题，并隔离隐藏前在途响应；暂停/恢复及剩余冷却计算归既有可用性模块。相关 Node 定向 **66 passed**，全量 **2703 passed**，渲染 **31/31**；页面 502 行、20 个模块及架构守卫保持通过。
- 客户端交付：三个运行文件先备份到 `<backup-dir>`，再定向同步 Windows 工程；错题详情 25 个源码文件与 WSL 核对一致。CLI 调用按实际开发者工具路径识别已有用户配置，凭据仅传入当前进程环境，未修改工具安装文件或持久配置；官方 CLI 预览编译成功，总包 4,576,419 字节、主包 441,331 字节。二维码 `D:\tmp\ai-cohesion-20261106\preview.png`。未上传正式开发版本、发布或提审，真机操作与真实题目生成仍待复验。无 Git 提交/推送。


---

## 6. 数据库迁移审计

> 审计日期：2026-06-28
> 目的：确认本地 SQLite（开发/OCR 导入）数据能否安全迁移到生产 PostgreSQL

### 6.1 环境对比

| 项目 | 本地开发 | 生产服务器 |
|------|---------|-----------|
| 数据库引擎 | SQLite | PostgreSQL 15 |
| 数据库文件 | `backend/postgraduate.db` | `postgres` 容器持久卷 |
| Alembic 版本 | `u9v8w7x6y5z4` | `u9v8w7x6y5z4` |
| question_imports 行数 | 65 | 132 |
| questions 行数 | 22 | 24 |
| subjects 行数 | 5 | **0（未初始化）** |
| 用户数 | 68（dev 测试用户） | 1（真实微信用户） |

### 6.2 Schema 兼容性

| 表 | 结论 |
|----|------|
| `question_imports` | ✅ 列完全匹配 |
| `questions` | ✅ 列完全匹配 |
| `subjects` | ✅ 列完全匹配（但生产未初始化） |

本地 SQLite 虽然 Alembic 版本落后，但实际 Schema 已通过 SQLAlchemy 模型自动同步，与生产 PostgreSQL 一致。

### 6.3 迁移注意事项

| 注意点 | 说明 |
|--------|------|
| **ID 偏移** | 生产 `question_imports` 最大 ID=132，`questions` 最大 ID=24；导入数据需从之后开始 |
| **subjects 表** | 生产 subjects 为空，需先插入种子数据（math2, exam408, english 等 5 条） |
| **布尔类型** | SQLite 存 `0/1`（INTEGER），PostgreSQL 需转 `false/true`（boolean） |
| **JSON 字段** | SQLite 存 JSON 为 TEXT，写入 PostgreSQL `json` 列时需确保已是合法 JSON |
| **时间戳** | 两边均用无时区时间戳，格式兼容 |
| **用户关联** | `question_imports` 不直接关联 `user_id`，无需处理用户映射 |

### 6.4 推荐迁移策略

```
本地 OCR 导入（快） → 导出 question_imports（JSON 序列化）
  → 调整 ID（从生产 max_id+1 开始）
  → 转换类型（0/1 → boolean，TEXT → JSON）
  → 写入生产 PostgreSQL
  → 初始化 subjects 种子数据
  → 已验证：生产 question_imports 和 questions 表结构 100% 兼容
```

---

## 7. 本次生产强化部署说明（2026-07-25）

> 本节记录 2026-07 的历史生产强化部署事项；服务器已停用，以下内容仅供技术背景参考，不作为当前服务器操作步骤。

### 7.1 新增环境变量

| 变量名 | 类型 | 必填 | 默认值 | 生产推荐值 | 敏感 | 非法启动行为 |
|--------|------|------|--------|-----------|------|------------|
| `PROCESS_ROLE` | 字符串 | 否 | `web` | `web` / `worker` / `scheduler` | 否 | 生产禁止 `all`，否则启动失败 |
| `PDF_MAX_FILE_SIZE_BYTES` | 整数 | 否 | 200MB | 5MB (5242880) | 否 | — |
| `PDF_MAX_PAGES` | 整数 | 否 | 600 | 30 | 否 | 超过 cloud 上限 30 导致启动失败 |
| `PDF_MAX_PAGE_PIXELS` | 整数 | 否 | 4096×4096 | 4096×4096 | 否 | — |
| `PDF_MAX_DECODED_BYTES` | 整数 | 否 | 50MB | 50MB | 否 | — |
| `PDF_RENDER_DPI` | 整数 | 否 | 150 | 150 | 否 | — |
| `PDF_MAX_RENDER_PAGES_CONCURRENT` | 整数 | 否 | 5 | 1 | 否 | cloud 超过 1 导致启动失败 |
| `PDF_RENDER_PAGE_WINDOW` | 整数 | 否 | 0（全部） | 1 | 否 | cloud 为 0 导致启动失败 |
| `DB_POOL_SIZE_WEB` | 整数 | 否 | 3 | 3 | 否 | 总预算超过 MAX_CONNECTIONS 导致启动失败 |
| `DB_MAX_OVERFLOW_WEB` | 整数 | 否 | 5 | 5 | 否 | 同上 |
| `DB_POOL_SIZE_WORKER` | 整数 | 否 | 2 | 2 | 否 | 同上 |
| `DB_MAX_OVERFLOW_WORKER` | 整数 | 否 | 3 | 3 | 否 | 同上 |
| `DB_POOL_SIZE_SCHEDULER` | 整数 | 否 | 1 | 1 | 否 | 同上 |
| `DB_MAX_OVERFLOW_SCHEDULER` | 整数 | 否 | 2 | 2 | 否 | 同上 |

> **总预算计算**：`(DB_POOL_SIZE_WEB + DB_MAX_OVERFLOW_WEB) × GUNICORN_WORKERS + DB_POOL_SIZE_WORKER + DB_MAX_OVERFLOW_WORKER + DB_POOL_SIZE_SCHEDULER + DB_MAX_OVERFLOW_SCHEDULER ≤ MAX_CONNECTIONS`（默认 50）

### 7.2 部署顺序（含角色隔离）

本次引入 `PROCESS_ROLE` 和 `BoundedExecutor`，推荐按以下顺序部署：

1. **停止新导入** — 前端灰度停止或 API 返回 503（可选，非必需）
2. **备份** — `bash deploy/scripts/deploy.sh backup`（PostgreSQL + Redis RDB）
3. **数据库迁移**：
   ```bash
   cd <deploy-root>
   bash deploy/scripts/deploy.sh migrate
   ```
   v10 迁移创建 5 个复合索引（带 `CONCURRENTLY`），不阻塞生产读写。
4. **部署 scheduler** — `PROCESS_ROLE=scheduler` 容器，启动后验证 /health
5. **部署 worker** — `PROCESS_ROLE=worker` 容器，启动后验证 readiness
6. **部署 web** — `PROCESS_ROLE=web` 容器，启动后验证 readiness
7. **恢复流量** — 验证 SSE、导入、OCR 核心链路功能正常

### 7.3 回滚方案

| 组件 | 回滚操作 | 说明 |
|------|---------|------|
| 应用代码 | 回滚代码 → 重新 `deploy.sh update` | 不执行 `down` 或删除 volume |
| 数据库 | `alembic downgrade v9`（仅临时数据库） | **生产禁止 downgrade**，v10 索引非破坏性变更，保留无害 |
| Redis 队列 | 新旧 enqueue payload 兼容 | 新 worker 可读旧 payload，旧 worker 忽略新字段 |
| Fencing generation | 新 worker 写新 generation，旧 worker 隔离 | `execution_generation` 递增后旧 worker 写操作被 fencing |
| SSE | 平滑降级 | Web 端无 SSE 时轮询 /batch-image/{job_id} 终态 |
| OCR | 禁止回滚到 legacy OCR | 旧 OCR 代码（本地 PaddleOCR 进程）已删除 |

### 7.4 启动自检清单

生产启动时 `production_config_validator` 自动执行以下检查，失败则拒绝启动：

| 检查项 | 条件 | 失败后果 |
|--------|------|---------|
| APP_SECRET 强度 | 长度≥32 且非默认值 | 启动失败 |
| DATABASE_URL | postgresql+asyncpg | 启动失败 |
| CORS_ORIGINS | 非通配符 / 非 localhost | 启动失败 |
| REDIS_URL | 设置且 PING 可达（异步） | 启动失败 |
| PROCESS_ROLE | web/worker/scheduler 之一，非 all | 启动失败 |
| 部署 profile | cloud_api（生产必须） | 启动失败 |
| PDF 规则 | window>0, concurrency=1, pages≤30 | 启动失败（cloud） |
| DB 连接预算 | ≤ MAX_CONNECTIONS | 启动失败 |
| OCR 规则 | GPU=false, backend=paddlex_http/disabled | 启动失败 |
| 迁移版本 | alembic at head（异步） | 启动失败 |
| 目录可写 | staging, static 目录 | 启动失败 |

> 自检在 `lifespan` startup 阶段执行，约 3-5 秒完成（含 Redis PING 和 DB 查询）。
> 失败日志格式：`Production configuration validation failed:` 后逐行列明原因。

---

## 8. 生产强化 Batch 8–11 更新事项（2026-07-26）

> 本节记录 2026-07 的历史生产强化部署事项；服务器已停用，以下内容仅供技术背景参考，不作为当前服务器操作步骤。

### 8.1 新增环境变量

| 变量名 | 类型 | 必填 | 默认值 | 生产推荐值 | 敏感 | 说明 |
|--------|------|------|--------|-----------|------|------|
| `SLOW_QUERY_MS` | 整数 | 否 | 500 | 500 | 否 | 慢查询阈值（毫秒），超过后记录 `app.db.slow_query` |
| `STAGING_DISK_QUOTA` | 整数 | 否 | 2GB | 2GB | 否 | Staging 目录磁盘配额，启动时校验剩余空间 |
| `AUDIT_LOG_CLEANUP_ENABLED` | 布尔 | 否 | true | true | 否 | 审计日志自动清理开关 |
| `AUDIT_LOG_RETENTION_DAYS` | 整数 | 否 | 180 | 180 | 否 | 审计日志保留天数 |
| `AUDIT_LOG_CLEANUP_BATCH_SIZE` | 整数 | 否 | 1000 | 1000 | 否 | 单次清理批大小 |

### 8.2 数据库变更

**Alembic 迁移**（合并两个 head）：
- `812ba6628ff1` — 合并 `v10_export_tasks` 和 `v14_execution_generation_fencing` 两个 head 为单链
- 合并仅限于版本历史修复，不产生 schema 变更

**连接预算验证**（`production_config_validator` 内置）：
```
预算 = (DB_POOL_SIZE_WEB + DB_MAX_OVERFLOW_WEB) × GUNICORN_WORKERS
     + DB_POOL_SIZE_WORKER + DB_MAX_OVERFLOW_WORKER
     + DB_POOL_SIZE_SCHEDULER + DB_MAX_OVERFLOW_SCHEDULER
     ≤ MAX_CONNECTIONS(default 50)
```
默认 2 worker 环境：`(3+5)×2 + (2+3) + (1+2) = 16+5+3 = 24` 连接

启动时打印到日志：`DB connection budget: web=8/worker x 2 workers=16 + worker=5 + scheduler=3 = 24 total`

### 8.3 指标端点新指标

`/health/metrics` 新增以下 Prometheus 指标：

| 指标名 | 标签 | 类型 | 说明 |
|--------|------|------|------|
| `scheduler_running` | name=pomodoro/audit_cleanup | gauge | 调度器运行状态 |
| `staging_orphan_count` | 无 | gauge | 孤立的 staging 对象数（有 .data 无 .meta.json） |

### 8.4 部署顺序

```
1. 备份: bash deploy/scripts/deploy.sh backup   # PostgreSQL + Redis RDB
2. 数据库迁移: bash deploy/scripts/deploy.sh migrate
3. 部署 app (任意 PROCESS_ROLE):
   - scheduler → 验证 /health/ready
   - worker → 验证 /health/ready (not draining, OCR backend 正确)
   - web → 验证 /health/ready
4. 验证核心链路: SSE, 导入, OCR, 刷题
```

### 8.5 回滚方案

| 场景 | 操作 | 说明 |
|------|------|------|
| 应用代码 | 回滚代码 → `deploy.sh update` | 不要 `down` 或删 volume |
| 数据库 | `alembic downgrade 812ba6628ff1` | 合并迁移无害，downgrade 为 no-op |
| 连接池配置 | 仅改环境变量后重启 | 无 schema 影响 |
| 指标端点新增 | 无害 — 旧 Prometheus 忽略未知指标 | 无依赖风险 |
| 调度器 LeaseHandle | 旧代码兼容（仍返回 bool） | 新旧 worker 可共存 |

### 8.6 启动自检：Schema 分歧检查

应用启动时自动检测已知的运行时 DDL 列是否缺失（仅 PostgreSQL）：

```
信息列检查:
  questions      → question_hash, sync_uuid, sync_version
  question_imports → question_hash, duplicate_status, duplicate_of_question_id, duplicate_of_import_id
  users          → is_banned, deleted_at
```

- 非阻塞：仅记录 `WARNING` 日志，不影响启动
- 仅运行在 PostgreSQL（SQLite 跳过）
- 诊断结果示例：
  ```
  Schema divergence (runtime DDL not in Alembic): question_imports.duplicate_of_question_id, users.is_banned
  ```

> 这些列由 `database.py` 中的 `_ensure_*` 运行时 DDL 函数创建。
> 生产迁移到 `cloud_api` profile 后 `init_db()` 被跳过，若 Alembic 迁移未覆盖则可能缺失。
> 当前生产库已在旧版本中由 `init_db()` 补全，新部署需确保 Alembic 覆盖。

### 8.7 性能审计：EXPLAIN ANALYZE

核心查询的 EXPLAIN ANALYZE SQL 脚本位于 `backend/docs/explain_analyze.sql`。
在生产 PostgreSQL 上运行以验证查询计划。

覆盖的查询：
1. Leitner 到期选择 — ORDER BY random() 成本
2. 错题列表 — 4 个标量子查询
3. 科目统计 — 双 OUTER JOIN + GROUP BY 表达式
4. 学习趋势 — 按天聚合索引使用
5. SM-2 到期复习 — partial index 使用
6. Dashboard v2 — 双列 JOIN

### 8.8 部署后验证清单

| 步骤 | 命令 | 预期 |
|------|------|------|
| 1. 检查单个 head | `alembic heads` | 仅 `812ba6628ff1 (head)` |
| 2. 验证 readiness | `curl /health/ready` | `status: ok` |

容器内 readiness 检查必须使用生产域名 Host 头，例如：

```bash
curl -H "Host: xzshub.top" http://127.0.0.1:8000/health/ready
```

若该探针失败，先用相同 Host 头请求保留的旧运行镜像。旧镜像也失败说明探针或配置有问题；只有新镜像失败而旧镜像通过，才按回滚流程处理。公网 `/health/ready` 受 nginx 保护，通常返回 403，不以它替代容器内探针。
| 3. 验证角色日志 | `docker compose logs app` | 显示当前角色及组件清单 |
| 4. 检查 schema 分歧 | `docker compose logs app` | 无 `Schema divergence` 警告 |
| 5. 检查指标 | `curl /health/metrics` | 包含 `scheduler_running`, `staging_orphan_count` |
| 6. EXPLAIN ANALYZE | 运行 `docs/explain_analyze.sql` | 查询计划使用索引 |
| 7. OCR 回退验证 | 触发 OCR 导入 | 日志无 forbidden backends 警告 |

### 8.6 服务器 .env 推荐值（完整版）

```bash
# 环境
APP_ENV=production
DEPLOYMENT_PROFILE=cloud_api
PROCESS_ROLE=web            # 按角色拆分为 web/worker/scheduler

# 密钥
APP_SECRET=...
AI_CONFIG_ENCRYPT_KEY=...                      # AI 模型凭据加密密钥（凭据存 DB admin_ai_model_configs）

# 数据库
DATABASE_URL=postgresql+asyncpg://user:<db-password>@postgres:5432/postgraduate
DB_POOL_SIZE_WEB=3
DB_MAX_OVERFLOW_WEB=5
DB_POOL_SIZE_WORKER=2
DB_MAX_OVERFLOW_WORKER=3
DB_POOL_SIZE_SCHEDULER=1
DB_MAX_OVERFLOW_SCHEDULER=2

# Redis
REDIS_URL=redis://redis:6379/0

# 导出（export 功能）
EXPORT_FEATURE_ENABLED=true          # 导出功能全局开关
EXPORT_WEBSOCKET_ENABLED=true        # WebSocket 实时推送
EXPORT_ALLOW_ALL_USERS=true          # 允许所有用户导出（设为 false 需配置白名单）
EXPORT_ALLOWED_USER_IDS=             # 白名单用户 ID（逗号分隔，EXPORT_ALLOW_ALL_USERS=false 时生效）

# OCR
OCR_ENABLED=true
OCR_EXECUTION_BACKEND=paddlex_http
OCR_REMOTE_URL=https://paddleocr.aistudio-app.com/ocr
OCR_REMOTE_TOKEN=...

# 微信
WECHAT_APP_ID=...
WECHAT_APP_SECRET=...
WECHAT_SUBSCRIBE_POMODORO_TEMPLATE_ID=...

# 调度器
POMODORO_NOTIFY_ENABLED=true
POMODORO_NOTIFY_PAGE=pages/pomodoro/pomodoro
POMODORO_SCHEDULER_INTERVAL_SEC=60

# Gunicorn
GUNICORN_WORKERS=2
MAX_CONNECTIONS=50

# PDF（云环境）
PDF_RENDER_PAGE_WINDOW=1
PDF_MAX_RENDER_PAGES_CONCURRENT=1
PDF_MAX_PAGES=30
PDF_MAX_FILE_BYTES=5242880

# 日志
SQL_ECHO=false
SQL_LOG_LEVEL=WARNING
SLOW_QUERY_MS=500
```

---

---

## 相关链接

- [[docs/project/DEPLOY_PLAN.md|DEPLOY_PLAN]] — 部署架构、流程与环境变量（现行操作）
- [[docs/project/DEPLOY_BUGS_HISTORY.md|DEPLOY_BUGS_HISTORY]] — 部署问题与修复记录
- [[docs/project/CHANGELOG.md|CHANGELOG]] — 项目变更记录
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/architecture/PRODUCTION_ARCH.md|PRODUCTION_ARCH]] — 生产架构
- [[docs/INDEX.md|INDEX]] — 文档总索引
