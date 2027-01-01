# 单节点 K3s 迁移运行手册

决策日期：2026-12-27。已复用现有 4 vCPU / 约 3.57 GiB / 40 GB 单机，迁移到一个 K3s server 与内置 SQLite。生产已于当日 18:40（UTC+8）恢复公网访问；本次实际执行与验收见文末记录。以下分阶段命令作为迁移步骤保留，不代表需要再次执行。

## 授权与架构边界

用户已决定采用单节点 K3s，并已明确允许清理旧备份和镜像，以及本次生产安装、网络修改、停写、复制和切流。后续生产变更仍按明确批准的维护窗口执行。不要把本手册中的命令当作已经执行的记录。

- API、worker、scheduler 保持分离且各一个实例，API 使用一个 Gunicorn worker，worker 并发与导出并发均为 1。
- PostgreSQL 15/pgvector、Redis 7 和文件都保留单机持久化，不新增云数据库、对象存储或额外服务器费用。
- 复用现有 Nginx TLS/域名路由模板。Nginx 通过 hostNetwork 使用 80/443，保留客户端来源 IP；其他服务只使用 ClusterIP。
- 禁用 K3s 默认 Traefik、ServiceLB、动态 local-storage；使用绑定指定节点、Retain 策略的静态 local PV。
- local PV 的容量声明用于绑定匹配，不是磁盘配额；所有本地卷仍共享主机文件系统，必须监控真实磁盘余量。
- 生产只拉取带 digest 的镜像；不在该主机执行 Next.js 或后端镜像构建。已有本地文件卷不会被 Kubernetes 自动从镜像初始化，因此部署前必须完成迁移标记与文件校验。
- 这是单机部署，不提供主机故障容错。首版采用 Recreate，发布和首次迁移均允许维护停机，不承诺零停机。

## 资源与预检查

2026-12-27 实测内存 3655 MiB，已有约 2 GiB Swap，系统盘使用率 86%。业务容器内存上限合计 2624 MiB；请求合计 752 MiB，未包含 init container、K3s、操作系统或备份操作。这些预算不是性能保证。

17:23（UTC+8）只读复查：系统盘使用率变为 80%，可用约 8.3G，构建缓存 15.05 GB、标记可回收 12.73 GB；cgroup 为 v2，SELinux 当前已为 Disabled，主机未检测到 k3s。待复制的九个卷合计约 0.79 GiB，按下述规则至少需约 8.79 GiB 再加镜像预拉取空间，当前仍未满足复制门槛。本次没有执行清理或修改 SELinux，切换前需重新测量，不能把这些短时值作为固定容量。

先清点与按回退策略治理构建缓存、旧镜像。不得执行删除业务卷、清空 Docker 全部状态或覆盖服务器环境配置的操作。镜像预拉取后，复制工具还要求目标文件系统有“源数据字节数 + 8 GiB”可用空间；剩余空间低于阈值必须停止，不能依靠 reflink 节省量强行继续。

维护前记录以下只读信息：

~~~bash
free -m
df -h /
docker system df
docker stats --no-stream
systemctl list-timers --all
getenforce
ss -lntup
~~~

核对 OpenCloudOS 9.6 的 cgroup、内核与目标 K3s 版本兼容，核对 K3s SELinux 策略包与自定义数据目录/证书挂载标签，不以关闭 SELinux 排障。云安全组及防火墙不得将 6443、10250 或 Flannel 端口公开到互联网；80/443 与 SSH 保留既有访问策略。单节点不需要公开节点间 VXLAN 或 etcd 端口。

配置示例容忍宿主机 Swap，但不依赖 Pod 使用 Swap；不能把 Swap 当作额外可调度物理内存。验证峰值负载时同时观察换出速率与磁盘等待。

以下命令记录初始迁移过程。当前渲染需要额外传入 `--security-config`，配置和恢复步骤见[安全维护与恢复](../../deploy/k3s/README.md#安全维护与恢复)。

## 1. 在 CI 准备镜像

本次首次切换实际采用当前运行镜像的离线导出/导入，没有同时升级业务。下述 CI 流程用于准备后续候选镜像。`registry.local/memograd/*` 是此次离线镜像在 containerd 中的名称，不代表存在可供远程拉取的仓库。

使用现有 Publish Container Images 工作流发布同一份已审查源码的后端、前端镜像。前端通过工作流输入，或仓库变量 USER_WEB_BASE_URL / ADMIN_WEB_BASE_URL，设置正确的两个 HTTPS Origin。它们属于构建期参数，不能仅在 Pod 环境变量里补救错误构建。

记录两个镜像的完整 registry 引用及 sha256 digest，分别设置 K3S_BACKEND_IMAGE、K3S_FRONTEND_IMAGE。后端三个角色使用同一 digest；Admin 与用户 Web 使用同一前端 digest。确认镜像与源 Compose 使用相同 PostgreSQL major、后端运行 UID/GID、schema 和文件路径。

基础 PostgreSQL、Redis、Nginx 镜像 digest 由源容器只读盘点得到，首轮不同时升级基础镜像。源镜像若没有 RepoDigests，盘点会失败，必须先确认可复现的镜像来源，不能改用浮动 tag 绕过。

## 2. 保护配置并生成清单（只读准备）

迁移前只按显式文件清单将已审查的 `deploy/k3s/` 工具同步到生产目录，禁止把仓库根目录 `rsync` 到 `<deploy-root>`，再从生产实际 Compose 解析环境。以下命令在服务器以受保护目录运行，配置包含明文凭据，禁止终端输出、CI artifact 上传或提交。目录里的文件名仅用于本次迁移，重新盘点请使用新的目录，禁止覆盖上一份记录。

~~~bash
cd <deploy-root>
umask 077
mkdir -m 700 deploy/k3s/.generated
docker compose -p deploy -f deploy/docker-compose.prod.yml --env-file backend/.env --profile manual \
  config --format json > deploy/k3s/.generated/compose.json
python3 deploy/k3s/migrate_data.py inventory \
  --compose-json deploy/k3s/.generated/compose.json \
  --output deploy/k3s/.generated/inventory.json
python3 deploy/k3s/render.py \
  --compose-json deploy/k3s/.generated/compose.json \
  --inventory deploy/k3s/.generated/inventory.json \
  --backend-image "$K3S_BACKEND_IMAGE" --frontend-image "$K3S_FRONTEND_IMAGE" \
  --node-name memograd-1 --pull-secret registry-pull \
  --output deploy/k3s/.generated/release
~~~

渲染保留角色各自的环境变量、JWT/加密密钥与云端 OCR 配置，校验三个角色的关键凭据一致性；仅固定进程角色、API/worker/导出并发与退出时间。不要轮换密钥或顺便修改登录能力开关。配置 Secret 与 Pod template 校验值一起生成，后续修改配置必须重新生成 release，不能只修改 Secret 而不更新 Pod。

盘点必须启用现有 `manual` profile。`backup` 是服务名，不能把它当作 profile 名；默认解析会移除仅由备份服务引用的 `backup_data` 定义，即使实际 Docker 卷仍存在。本次切换另以运行中容器的环境变量补全配置并保留原始解析快照，避免只读取环境文件而遗漏实际运行设置。

00 文件是命名空间，10 是持久卷，20 含 Secret 与路由配置，30 是数据库服务，40 是应用，50 是入口，60 是默认暂停的显式迁移 Job。应用和入口初始都为零副本，渲染或 apply 不会自动切流。

## 3. 维护窗口：备份、停止源服务

先验证 PostgreSQL 原生备份、Redis 原生备份及文件备份能够在隔离环境恢复，并将备份复制到其他主机或存储位置。同机旧卷只是回退副本，不是独立灾备。

暂停并记录旧自动发布与备份 timer/cron，避免切换期间 helper 容器重新挂载源卷。确认正在执行的 OCR、导出和 worker 任务已处理或具备可重试状态。先停止入口与业务，再停止数据服务；不得删除源容器或源卷。

~~~bash
docker compose -p deploy -f deploy/docker-compose.prod.yml --env-file backend/.env \
  stop -t 120 nginx web admin scheduler worker app
docker compose -p deploy -f deploy/docker-compose.prod.yml --env-file backend/.env \
  stop -t 120 postgres redis
~~~

确认日志显示正常退出。若任意服务被强制终止，先处理任务状态与数据恢复检查，不能直接进入复制。确认没有构建任务后，在已授权窗口正常停止专用 BuildKit 容器并记录名称，以免它与 K3s 安装争用内存；此时保留 Docker daemon，复制工具仍需查询源卷。生产停机从入口停止开始计算。

## 4. 安装单节点 K3s 与准备镜像

示例配置位于 deploy/k3s/k3s-config.yaml.example。本次已选用并实机验证 v1.37.4+k3s1，通过主机启动、server dry-run 与业务启动检查。后续升级仍须单独确认固定版本，禁止跟随 latest 自动升级。

在已授权窗口中，将审查后的配置安装到 /etc/rancher/k3s/config.yaml，权限 0600。下载并审查官方安装脚本，通过 INSTALL_K3S_VERSION 指定确认版本后执行；完成必要的 SELinux 包、网络和镜像仓库配置。安装步骤会改变主机服务和网络，不能在未授权阶段执行。

保持 kubeconfig 为 0600，启用 Secret 静态加密；不把 kubeconfig 或 server token 发到聊天、日志或仓库。用本机 k3s kubectl 确认 memograd-1 Ready。通过 containerd 预拉取两个应用镜像和三个已记录基础镜像；私有镜像的节点拉取认证与后续 imagePullSecret 分别配置，禁止使用跳过 TLS 校验的镜像源。

检查内存与磁盘满足预算，再执行复制。Pod Swap、SELinux 挂载与仓库连通性任何一项存疑时停止，先在隔离环境验证。

## 5. 离线复制数据

~~~bash
python3 deploy/k3s/migrate_data.py copy \
  --inventory deploy/k3s/.generated/inventory.json \
  --data-root /var/lib/memograd-k3s \
  --confirm-host-writers-stopped
~~~

复制要求 root，使用实际 Docker volume Mountpoint；拒绝普通 local 以外的卷驱动、仍在运行的源服务、已有目标路径、空间不足与外部符号链接。源卷根目录必须是真实目录，任何已有根迁移标记都需要人工审查。工具保留文件权限、UID/GID 并核对内容摘要，全部卷完成后才发布整批完成标记；所有有状态服务必须同时通过整批标记和各自卷标记才能初始化。部分失败时保留现场，不删除数据目录，不使用已有目标重试。

--confirm-host-writers-stopped 是操作者对“源容器、宿主机 cron/timer、导入脚本等所有写入者均已停止”的明确确认。工具轮询 Docker 状态并复检文件，但不会冻结文件系统；这些检查不是并发写入下的原子快照保证。若无法停用全部写入者，必须改用经过验证的存储快照方案，不能继续此离线复制流程。不要冻结承载复制目标的整个根文件系统，也不要把只读 bind mount 当作阻止其他挂载点写入的措施。

覆盖 PostgreSQL、Redis AOF/RDB、staging、导出、题图、公式、头像、通知图片及已有 backup_data。证书与 ACME 目录继续从原路径只读挂载；旧 Nginx 生成配置不复制，使用相同模板重新生成，日志输出走容器日志。

复制成功后，检查 Docker 没有其他仍需运行的业务容器；若仅用于本项目，在本次授权范围内停止 docker.service 与 docker.socket，释放 daemon 占用，再启动 K3s 业务。保留其安装、配置、镜像、源容器和源卷，回退时恢复服务；不要删除 /var/lib/docker。若 Docker 还承载其他业务，则不能直接停它，必须重新核算两套运行时并存预算。

> 2027-01-02 更新：owner 已明确放弃旧 Docker 回退资料，`/var/lib/docker` 与 `/var/lib/containerd` 已经授权删除，上句“不要删除 /var/lib/docker”仅作为迁移当时的历史记录保留，不再是当前约束。删除前的只读校对与删除后验收见 [DEPLOY_CHANGELOG](../project/DEPLOY_CHANGELOG.md) 的 2027-01-02 条目。

## 6. 分阶段启动与验收

先应用命名空间，并在该命名空间创建 registry-pull Secret。建议从现有受保护的 Docker config.json 文件创建，避免把凭据放在命令行或终端输出。若所有镜像均公开，可重新渲染时省略 --pull-secret。

~~~bash
k3s kubectl apply -f deploy/k3s/.generated/release/00-namespace.json
k3s kubectl -n memograd create secret generic registry-pull \
  --from-file=.dockerconfigjson=/root/.docker/config.json \
  --type=kubernetes.io/dockerconfigjson
k3s kubectl apply --dry-run=server -f deploy/k3s/.generated/release
k3s kubectl apply -f deploy/k3s/.generated/release/10-storage.json
k3s kubectl apply -f deploy/k3s/.generated/release/20-config.json
k3s kubectl apply -f deploy/k3s/.generated/release/30-data.json
k3s kubectl -n memograd rollout status deployment/postgres --timeout=300s
k3s kubectl -n memograd rollout status deployment/redis --timeout=300s
k3s kubectl apply -f deploy/k3s/.generated/release/40-apps.json
k3s kubectl apply -f deploy/k3s/.generated/release/50-edge.json
~~~

在启动业务角色前，使用相同后端镜像核对 alembic current / heads。仅在 schema 确实需要前进且已审核兼容性时应用 60-migrate.json，再显式解除 Job 的 suspend；它不是每次发布自动执行的步骤，也不能与旧业务并行执行。成功 Job 的同名不可变字段在下一次迁移前需单独处理。

~~~bash
k3s kubectl -n memograd scale deployment/app deployment/worker deployment/scheduler \
  deployment/admin deployment/web --replicas=1
k3s kubectl -n memograd rollout status deployment/app --timeout=300s
k3s kubectl -n memograd rollout status deployment/admin --timeout=300s
k3s kubectl -n memograd rollout status deployment/web --timeout=300s
~~~

核对 worker/scheduler 的角色日志、数据库与 Redis 心跳、队列积压以及任务完成证据。`a064a942c` 已加入本地协议 1 exec 探针并随 `v5.6.3` 部署镜像；普通 Deploy 只替换镜像，在线 worker/scheduler 的 exec 探针清单须以实际 Deployment 为准。不能只把“进程活着”包装成任务链路健康，仍须执行真实的异步任务与导出验收。API liveness 使用 /health/live，readiness 使用 /health/ready，均带生产 Host。

检查源 Nginx 已停止、80/443 空闲后，启动新入口。该动作会恢复公网访问；若需要封闭验收，应先在已授权入口/安全组策略下限制访问。

~~~bash
k3s kubectl -n memograd scale deployment/nginx --replicas=1
k3s kubectl -n memograd rollout status deployment/nginx --timeout=120s
k3s kubectl -n memograd get pods,pvc
k3s kubectl top nodes
k3s kubectl top pods -n memograd
~~~

验收包含：用户/Admin 登录隔离、微信与已有绑定开关、刷题提交与统计、题图/头像/通知图片、上传与导出、OCR 外部请求、worker 重试、WebSocket/SSE、真实 IP 与限流、www 跳转、私有健康接口不公开，以及重建 Pod 后文件保留。不要使用仅 /health/live 成功作为通过依据。

覆盖业务高峰、备份与一次维护发布观察内存、Swap 速率、磁盘、事件和 OOM；没有 K3s 运行数据前不承诺容量或吞吐提升。

## 7. 回退边界

当前新环境已接受业务与后台任务写入。原 Docker 卷仅保留为迁移前副本，下面的“无新写入”快速回退条件已经不成立。

新环境尚未接受业务、后台任务或 schema 写入时，可以停止所有新应用、入口与数据库 Pod，等待其完全退出并释放端口，再恢复 Docker daemon，使用原 Compose 与原卷恢复。先验证端口和数据服务，再恢复入口，禁止两套消费者或入口同时运行。

一旦新库发生业务写入、后台任务执行或 schema 变更，原卷就是过期副本。此时必须先停新入口与全部写入，以新库/新文件为权威，经审核导出恢复或反向复制到全新回退卷，再调整 Compose 挂载并验收；不得直接启动旧卷并丢弃新增数据。镜像回退也不等于数据库回退。

新旧卷、镜像与备份在验收和保留期结束前都不删除。本工具不自动执行卸载、prune、反向覆盖或恢复。

> 2027-01-02 更新：旧 Compose 运行时目录 `/var/lib/docker` 与 `/var/lib/containerd` 已按 owner 授权删除，该保留约定不再适用于这两个目录；K3s 数据与文件卷 `/var/lib/memograd-k3s`、PVC 与 `/var/backups/memograd-k3s` 备份未受影响。

## 8. 切换后的运维

- `deploy/k3s/backup.sh memograd <backup-dir>` 生成 PostgreSQL 业务库、`postgres-globals.sql` 全局角色与 Redis 原生备份并校验格式；脚本不恢复、不加密、不清理历史文件。数据库与 Redis 是独立时间点，不是跨系统原子快照。仍需配置磁盘告警并定期做恢复演练。
- 已安装 `memograd-backup.timer`，每日宿主机本地时间 03:30 后随机延迟最多五分钟运行。service 依次执行数据库/Redis 备份、`snapshot_host.py` 主机快照和 `seal_backup.py --remove-plaintext` 加密。主机快照覆盖 K3s SQLite、server token、Secret 加密配置、业务配置、证书与六个文件卷，并生成 SHA-256 manifest；原生集和 `sealed-*` 加密集均清理超过 14 天的旧备份且至少保留最近三份完整集，不处理含额外文件、符号链接或没有 COMPLETE 的目录。
- `sync_backups.py` 与 `memograd-backup-offsite.service/timer` 已提供，目标由 `/etc/memograd-backup/offsite.json` 配置并需先手动验证 service；生产尚未配置目标，因此当前不能视为已启用自动异机灾备。
- SQLite 目标使用 DELETE journal 并显式关闭源/目标连接后才生成 manifest；不能依靠 sqlite3 连接的上下文管理器来关闭句柄，也不能将稍后会消失的 WAL/SHM 文件写入完整备份清单。源 K3s 仍使用其原有 WAL，不修改源 journal 模式。
- 文件卷需要独立备份；要求与业务库严格一致时，在维护停写状态备份。K3s SQLite 数据目录与 server token、Secret 加密配置也必须按官方方案保护，不由业务数据库脚本代替。
- 替换旧 Docker 专用备份 timer/cron、健康检查与证书续期后的 reload 动作。Nginx 模板/证书更新后受控重建或 reload 新 Pod；ConfigMap 与 Secret 更新不能代替完整发布。
- 仅更新业务镜像时，由 GitHub Deploy 上传固定 digest 的 OCI 包，再由 `release.py` 完成停写备份、导入镜像和 Recreate 发布；配置或清单变更仍需重新渲染受保护的新 release。Recreate 会带来维护停机，新清单默认零应用副本，不直接向运行中命名空间无检查地全量 apply。
- 备份/迁移 Job 额外占用内存，应安排错峰；旧 Docker 与 BuildKit 的停用和保留镜像策略在完成回退验证后另行处理，不在安装 K3s 时顺便清理。

> 2027-01-02 更新：旧 Docker 与 BuildKit 运行时数据的清理已完成：owner 授权后删除 `/var/lib/docker`（约 2.5G）与 `/var/lib/containerd`（约 11G），主机根分区使用率由 75% 降至 42%；此后不再具备回退到 2026-12-27 迁移前 Compose 运行时的能力。记录与证据见 [DEPLOY_CHANGELOG](../project/DEPLOY_CHANGELOG.md)。

### 日常日志与只读快捷指令（2026-12-29）

root 运维 shell 已安装 Stern `v1.35.0`（linux/amd64）至 `/usr/local/bin/stern`。安装时核验了官方 [v1.35.0 发布包](https://github.com/stern/stern/releases/tag/v1.35.0) 的 `checksums.txt`（SHA-256 `e538f558bf0ed36f2fa9ec7d42edee1cbb00e8a7004fb460ed0c8701df58b68d`）和 `stern_1.35.0_linux_amd64.tar.gz`（SHA-256 `03729b01a8fcfab25f6ea53389bd38bc37400ff86d90cd2dcda541f248cf843e`）；安装后的二进制 SHA-256 为 `b90f069d7e084d7355114f38a7eaac7f1f592ac5da3f95d8b81226b34ee74bcc`。

`/root/.kube/config` 是指向 `/etc/rancher/k3s/k3s.yaml` 的软链接，沿用以 root 所有的 `0600` 文件，不复制或扩展凭据。快捷指令定义在 root 所有、权限 `0600` 的 `/root/.k3s-shortcuts.sh`，由 `/root/.bashrc` 中的标记块加载；重新登录或执行 `source ~/.bashrc` 后生效。首次配置前的 `.bashrc` 备份为 `/root/.bashrc.pre-k3s-shortcuts-20261228T200539Z`。这些命令只对 root 配置，命名空间可由 `MEMOGRAD_K3S_NAMESPACE` 覆盖，默认 `memograd`。

| 快捷指令 | 用途 |
| --- | --- |
| `kp` | 查看所有命名空间的 Pod、节点与重启次数。 |
| `kpn [namespace]` | 查看指定命名空间 Pod，省略时使用默认命名空间。 |
| `kdn [namespace]` | 查看指定命名空间 Deployment。 |
| `kall [namespace]` | 汇总 Deployment、Pod、Service、PVC 与 Job。 |
| `kevents [namespace] [行数]` | 按时间查看事件，默认最近 40 条。 |
| `kdesc <pod> [namespace]` | 查看 Pod 详情。 |
| `kshell <pod> [namespace] [container]` | 进入 Pod 的 `sh`。 |
| `klog [Pod 正则] [Stern 参数...]` | 跟随默认命名空间日志；无参数时跟随全部 Pod。 |
| `klogsn <namespace> [Pod 正则] [Stern 参数...]` | 跟随任意命名空间日志。 |
| `kerr [Pod 正则] [Stern 参数...]` | 仅显示 `ERROR`、`CRITICAL`、`FATAL`、`Traceback` 或 `Exception` 行。 |
| `kns`、`knodes`、`k`、`kg` | 分别查看命名空间、节点，或直接调用 `k3s kubectl` / `get`。 |

`klog`、`klogsn`（以及 `klogs` 别名和继承 `klog` 的 `kerr`）默认使用 raw 输出，带北京时间戳，不显示 Stern 的 Pod 与容器名前缀；默认跟随全部 Pod、最近 15 分钟且最多 100 行。Pod 正则必须放在首位，附加 Stern 参数放在其后。需要区分来源 Pod 或自定义模板时，直接运行 `stern`。

```bash
kp
kpn kube-system
kdn
kdesc <pod-name>
klog app
klog 'app|worker'
klog . --since=1h --tail=200 --no-follow
klogsn kube-system coredns
kerr app
```

2026-12-28 UTC（2026-12-29 UTC+8）生产验证通过：官方校验和、`stern --version`、默认 kubeconfig 直连，以及 `kp`、`kpn`、`kall`、`kdesc`、`klog`、`klogsn`、`kerr` 均有实际运行证据；raw 输出已确认移除 Pod/容器前缀。验证期间 8 个业务 Deployment 保持 `1/1` 就绪，业务 Pod 重启次数均为 0，未重启 K3s 或业务 Pod。`k`、`kg` 与 `kshell` 仍可执行写入或交互操作，不属于只读命令，生产变更继续遵守既有授权、发布和审计边界。

## 验证记录与官方依据

安装前本地验证覆盖渲染与配置一致性、固定镜像、角色/卷/探针契约、私密文件权限、运行中源卷拒绝、离线复制内容与权限、备份脚本语法。实际主机安装、server dry-run、恢复演练与运维验收结果见文末；本次未使用私有远程仓库拉取，SELinux 沿用宿主机原有 Disabled 状态，未为迁移修改它。

本地 schema 校验使用 Kubernetes 1.35 的严格稳定 API schema，覆盖生成的 Namespace、PV、PVC、Secret、ConfigMap、Deployment、Service 与 Job；清单未使用更新的实验性字段。该校验不能代替目标 K3s 版本的 server dry-run 与实际运行验收。

2026-12-27 本地验证：迁移/渲染/备份共 66 项测试通过（包含严格 schema 与故障注入），既有部署身份域、Nginx 转发和路由检查 18 项通过；Ruff、格式、Python 编译、Shell 语法与 diff 空白检查通过。独立子代理复现并修复了源/目标符号链接、备份卷缺失判定、局部标记发布以及备份临时文件清理边界；未进行真实 K3s 安装或数据库恢复演练。

## 已授权磁盘清理记录（2026-12-27）

用户明确允许清理服务器磁盘，包括旧备份和旧备份镜像。实际执行了两个 BuildKit builder 的未使用缓存回收，以及逐一核对后的旧回退镜像和旧备份删除；没有执行全系统 prune、卷删除、服务重启、K3s 安装或切流。

| 项目 | 清理前 | 清理后 |
| --- | --- | --- |
| 根文件系统使用率 | 80% | 54% |
| 可用空间（statvfs） | 8.219 GiB | 18.764 GiB |
| Docker 镜像数量 | 73 | 39 |
| Docker 镜像统计体积 | 10.47 GB | 7.771 GB |
| Docker 构建缓存统计体积 | 15.05 GB | 4.451 GB |

文件系统实际净释放 10.544 GiB；两个 builder 分别报告回收 10.6 GB、2.305 GB，因共享层与统计口径不同，不将 Docker 分类数值相加作为净释放量。

删除了 34 个旧镜像涉及的 60 个标签，以及 12 月 20–23 日的 4 份 PostgreSQL 备份和 11 月 30 日的 1 份 Redis 快照。保留所有源容器所用镜像、每个服务最近两个独立回退版本，以及当前 deploy-backup 镜像。保留 12 月 24–26 日的 3 份 PostgreSQL 备份和最新两份 Redis 快照；PostgreSQL 备份核对 manifest 中的摘要并通过完整 archive 读取，Redis 通过 redis-check-rdb。它们尚未代替隔离环境的完整恢复演练。

历史 PostgreSQL archive 由 17 版工具生成，15 版 pg_restore 报 archive header 1.16 不支持；核验改用现有备份镜像中的 PostgreSQL 17.12 客户端，且保留该镜像供后续恢复使用。旧 manifest 是历史备份记录，未为删除历史文件而覆盖其内容；服务器保存了独立清理计划与删除清单。

清理后 9 个原容器的 ID、镜像、启动时间和重启计数均与清理前一致，HTTPS /health/live 返回正常。当时已满足约 0.79 GiB 源数据加 8 GiB 余量的磁盘复制门槛；预拉镜像后仍须重新检查。截至该清理时点（切换前），生产 K3s 安装、停写复制和切流尚未执行；当天后续结果见[实际切换与验收记录](#实际切换与验收记录2026-12-27)。

- [单 server / SQLite 架构](https://docs.k3s.io/architecture)
- [K3s 配置与版本固定](https://docs.k3s.io/installation/configuration)
- [主机与网络要求](https://docs.k3s.io/installation/requirements)
- [私有镜像仓库配置](https://docs.k3s.io/installation/private-registry)
- [Secret 静态加密](https://docs.k3s.io/security/secrets-encryption)
- [K3s 数据与 token 备份恢复](https://docs.k3s.io/datastore/backup-restore)

## 本次切换准备记录（2026-12-27）

- 固定 K3s v1.37.4+k3s1。二进制和对应 amd64 airgap 系统镜像从官方 GitHub release 获取，本机及生产服务器两端均通过官方 sha256sum-amd64.txt 校验。
- 首次切换导入当前运行的 Docker 镜像，避免同时升级业务。后端三个镜像的 RootFS、平台与运行配置等价，仅 Compose 标签不同；两个前端同样等价。导入后需重新取得 containerd 的 manifest digest，不直接把 Docker image ID 当作可拉取的 manifest digest。
- 已生成 PostgreSQL 与 Redis 原生备份。PostgreSQL 在隔离、无网络、无公开端口的相同 PG15/pgvector 镜像中成功恢复 96 张 public 表；Redis 通过 redis-check-rdb。650 个媒体/业务文件已打包并完成解包检查。三份备份均已异机保存并核对 SHA-256。
- 本地新增运维、防火墙与在线 SQLite 快照验证后，共 93 项测试及 119 个 subtest 通过。
- 18:32（UTC+8）开始停止源入口和写入者。后续结果以切换完成记录为准。

GitHub 直连下载发生超时和限流，本次转为从同一官方 release 的 CDN 分段下载、完整拼接并校验，未更换 K3s 版本或镜像来源。

## 实际切换与验收记录（2026-12-27）

| 阶段 | UTC+8 时间 / 结果 |
| --- | --- |
| 停止旧入口与写入者 | 18:32:00 |
| 九卷离线复制全部验证完成 | 18:34:52 |
| K3s 控制面启动 | 18:34:54 |
| 新业务角色启动 | 18:38:45 |
| 公网健康检查恢复 | 18:40:07 |
| 首次维护停机 | 约 8 分 6 秒 |

实际拓扑为一个 memograd-1 节点、K3s v1.37.4+k3s1、SQLite 与内置 containerd。八个业务 Deployment 均为一个实例并就绪。Docker service/socket 与原专用 containerd 已停止并禁用自动启动，源容器、源数据卷和回退镜像保留；没有增加服务器或云数据库费用。

- 当前运行镜像按 linux/amd64 导出，导入后逐一对比源镜像完整运行 Config、RootFS diff_ids、OS 与架构，并以 containerd manifest digest 固定引用；所有最终镜像均由 CRI 成功解析。Docker 的 image ID、manifest digest 和 config digest 可能不同，不能直接比较成同一种标识。
- 七份清单全部通过目标 API server dry-run。九卷离线复制核对文件内容、权限与 UID/GID，迁移完成标记仅在整批通过后发布。
- 在启动新业务写入前逐表核对 96 张 public 表，共 48,212 条记录，与源停写基线完全相同。Alembic revision 仍为 v38_notification_channels，本次没有执行 Schema 升级。
- Redis PING 成功；API、worker、scheduler 分别在其实际 Pod 环境中执行 SELECT 1，并完成共享 Redis 命名空间的隔离临时键连通性验证，验证键已清理。
- 外部验证用户 Web /welcome、Admin /questions、Next.js 静态资源正常；www 跳转、未登录 401、管理 API 边界 404、私有 readiness 对外 403 与既有行为一致。API 内部 readiness 与公网 health/live 均为 200。
- 题图与公式图经公网读取后摘要等于迁移卷中的原文件；只读诊断 Pod 经过两次创建，确认 metadata.uid 不同，挂载相同两个 PVC 后文件摘要一致。诊断 Pod 已删除，业务 Pod 未为此重启。
- 节点 MemoryPressure、DiskPressure、PIDPressure 均为 False，业务 Pod 采样时重启次数均为 0。一次采样业务 Pod 内存合计约 863 MiB、主机可用内存约 1.7 GiB；19:06 最后巡检可用内存约 1.45 GiB、Swap 使用约 128 MiB，磁盘约 66% 使用、剩余约 14 GiB。这些是负载快照，不是高峰容量或性能提升承诺。
- 专用 IPv4/IPv6 防火墙链与启动依赖已安装，外部探测 443 可用、6443 与 10250 不可访问；管理与覆盖网络端口未公开。Secret 静态加密状态为 Enabled。
- 旧 PostgreSQL Docker timer 已禁用；新 memograd-backup.timer 已启用，数据库/Redis 与主机快照均已实机生成。Certbot 两个续期钩子已改为 K3s Nginx 校验与重载并实际执行通过，续期 timer 已恢复。
- 首轮备份验收发现 exec stdin 归档目录校验超时、SQLite 目标连接未关闭导致 manifest 引用短暂 WAL/SHM 两个问题。均已修复并增加回归约束；不以进程退出码为唯一通过条件，需额外核对完整摘要与可读取的 SQLite 快照。原因与验证见 [BUGS_HISTORY](../project/BUGS_HISTORY.md)。

本次未使用真实用户账号执行登录、刷题提交、微信 OAuth、付费 OCR 或完整导出任务，不能把基础设施和连通性检查当作这些业务全流程验收。未进行宿主机重启或主机故障演练；单节点仍不提供主机故障容错。

本机每日自动备份与长期异机同步是两件事。本次已将停写数据库备份与迁移前文件备份复制到操作者本机并核对摘要；后续定期异机同步仍需连接选定的可靠存储位置并启用对应 timer。当前 `memograd-backup.timer` 负责本机备份、快照与 age 加密，自动异机同步目标尚待配置。

最终通过的主机备份生成于 UTC 10:59:44（UTC+8 18:59:44）。该快照的八个数据/配置文件共约 73.7 MB，随后完整复制到操作者本机，全部 SHA-256 匹配，state.db 可独立打开并通过 quick_check，journal 为 DELETE，含 1,477 条当时的 Kine 记录。两端均无 state.db WAL/SHM 依赖。首轮有缺陷的主机快照不计入通过结果。

19:06 最后巡检：八个业务 Pod 全部 Ready、零重启，九个 PVC 全部 Bound；公网健康正常。下次数据库备份定时为 12 月 28 日 03:31（UTC+8），证书续期 timer 已启用。服务器工具与本地源码逐文件 SHA-256 一致。95 项工具测试和 119 个 subtest、Ruff lint/format、Shell/Python 语法与 diff 空白检查通过；本次没有执行真实用户业务写入验收或高峰压测。

### 后续仅更新业务镜像

首次配置和逐阶段失败处理见 [GitHub Actions 发布说明](k3s-github-actions.md)。发布网关调用服务器预装的 `release.py`。

当前 GitHub `Deploy` 工作流已切换到 K3s：默认 `offline` 模式在测试与固定 digest 镜像发布通过后上传 `request.json`、`backend.oci.tar`、`frontend.oci.tar` 三个数据文件；可选的 `registry` 模式只上传 `request.json`，由服务器在停写前拉取固定 digest。包上传至 `<deploy-root>/deploy/k3s/.generated/actions-<run_id>-<attempt>/` 后，通过受保护 systemd-run 执行 `release.py`；模式选择与服务器准备见 [GitHub Actions 发布说明](k3s-github-actions.md)。脚本会暂停维护定时器，停止 Nginx 与业务写入，执行停写备份，导入或拉取并校验镜像，按 Recreate 应用候选 Deployment，检查就绪并恢复入口；失败时根据是否已有新写入执行恢复或保持入口关闭。工作流不会复制源码、文档、测试或本地缓存。

涉及配置、清单或 Schema 变更时，使用 ACTIVE 指向目录中的 compose-manual.json 和 inventory-k3s.json 作为配置基线，调用 `render.py` 生成新的私密 release 并执行 server dry-run；不能篡改旧快照。经过审核的 Schema 变更才显式执行迁移 Job，普通镜像更新不执行数据库迁移。初始应用清单为零副本，不要无检查地对在线环境全量 apply。备份和证书续期已按 K3s 运行；旧 Compose `deploy/scripts/deploy.sh` 仍由 ACTIVE 标记拒绝，Compose 镜像、容器与卷只作为回退资料保留。

### 生产目录边界与清理记录（2026-12-27）

19:53（UTC+8）完成 `<deploy-root>` 最小化清理：移出并删除 110 项非部署文件，释放约 1.10 GB（1,096,408,281 字节）。清理后根目录只保留 `deploy/`、`backend/.env`、`cert/`、`certbot/`、`scripts/postgres_backup.py`、`logs/` 与 `.docker/`；Docker 回退卷、镜像、K3s 状态目录及 `<backup-dir>` 未改动。删除隔离期间及删除后复验：8 个 Deployment 均为 Running、重启次数未增加，9 个 PVC 为 Bound，`ops.sh health` 返回成功，`memograd-backup.timer` 保持 enabled/active。

禁止把仓库根目录 `rsync` 到 `<deploy-root>`，不要使用整树 `--delete`，也不要把 `backend/`、`admin-frontend/`、`miniprogram/`、`sql/`、`static/`、`assets/`、`docs/`、`tests/`、`tasks/`、`tools/`、`utils/`、本地缓存、`.codebase-memory`、`.admin-runtime-*` 或旧备份重新同步到服务器。`.deployignore` 是人工同步运维工具时的 rsync 白名单过滤器，只允许 `deploy/` 与 `scripts/postgres_backup.py`；正常发布走 GitHub Deploy 网关（默认 offline 三文件，registry 仅 request）。服务器侧 `.env`、证书、`deploy/k3s/.generated/` 和 `<backup-dir>` 必须由服务器侧维护，不得被同步覆盖。
