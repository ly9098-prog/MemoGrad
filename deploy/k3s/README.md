# 单节点 K3s

适用于现有 4 核 / 约 4 GB 主机的部署与迁移工具。2026-12-27 生产已切换为 K3s v1.37.4+k3s1，单 server / SQLite，八个业务 Deployment 各一个实例。

正式操作步骤、维护窗口与回退条件见[迁移运行手册](../../docs/operations/k3s-single-node-migration.md)。

后续镜像发布见 [GitHub Actions 发布说明](../../docs/operations/k3s-github-actions.md)，包括首次配置与失败处理。

- `render.py`：从生产 Compose 的已解析 JSON 生成 Kubernetes JSON 清单，无第三方 Python 依赖；保留角色配置与现有 Nginx 模板。
- `package_release.py`：从 GHCR 拉取固定 digest 镜像并生成本地私有 OCI 发布包（`backend.oci.tar`、`frontend.oci.tar`、`request.json`）。
- `oci_delta.py`：Runner 根据当前成功发布的镜像层摘要生成离线差量包，受限网关在服务器还原并核对完整归档。
- `release.py`：在主机侧校验私有包、候选 Schema 与预检结果，暂停维护定时器、停写并备份，导入镜像后按 Recreate 更新 Deployment；失败时按写入状态恢复或保持入口关闭，不自动迁移数据库。候选已写入且原业务已人工恢复的失败发布，可由 root 在主机侧用 `--approve-forward-recovery --failed-release <ID> --successor-revision <SHA>` 一次性核准指定后继发布；PENDING 默认仍阻断，网关不提供该入口，详见[发布说明](../../docs/operations/k3s-github-actions.md#候选已写入后的一次性向前恢复)。
- `migrate_data.py inventory`：只读记录实际 Docker 卷和基础镜像 digest。
- `migrate_data.py copy`：拒绝运行中的源卷、已有目标和空间不足；离线复制并验证文件内容、权限和属主。
- `backup.sh`：通过本机 K3s 备份 PostgreSQL 与 Redis，生成受保护的文件并验证格式。
- `snapshot_host.py`：通过 SQLite 在线备份 API 保存控制面状态，并保护恢复密钥、配置、证书与文件卷；保留 14 天且每类至少三份完整备份，忽略未完成或含额外文件的目录。
- `ops.sh`：本机 root 执行 status、health、reload-nginx；健康检查覆盖实际非零副本与 HTTPS 存活接口。
- `firewall.sh`：只维护专用双栈 INPUT 链，限制外部网卡访问 K3s 管理和覆盖网络端口。
- `hardening.py` / `harden_host.py`：独立数据库运行角色、Redis ACL、预检只读 Secret、NetworkPolicy 与应用容器权限，支持维护窗口内切换与恢复原配置。
- `deploy_gateway.py` / `deploy-ssh.sh`：专用 SSH key 的固定入口，只接收三个发布数据文件，运行服务器安装的发布程序。
- `seal_backup.py`：使用 age 公钥在私有临时目录加密备份，完成并校验后原子重命名为 `sealed-*`；失败、残留临时目录和旧 partial 可在下次运行时安全重试，日常备份成功加密后清除本次明文。
- `sync_backups.py` / `memograd-backup-offsite.*`：通过固定 SSH 主机身份自动复制已完成的加密备份，目标由 `/etc/memograd-backup/offsite.json` 配置；同步服务不会强制再执行一次备份，对应 timer 已纳入发布与加固维护暂停，发布流程还会等待同步 service 结束。
- `delete_database.py`：按精确临时库名清理，先导出、检查并加密备份，保留系统库和业务库，使用普通 DROP DATABASE。
- `memograd-backup.service/timer`：每日 03:30 后随机延迟最多五分钟执行数据库与主机备份。
- `k3s-config.yaml.example`：单 server / SQLite 配置，禁用与现有入口冲突的组件。

渲染文件包含真实凭据，只能写入受保护且被忽略的 `.generated/` 目录；不要打印或提交。生产安装、停写、数据复制和切流须在明确批准的维护窗口内执行。

本次安装、停写和切流已经用户授权并执行。生产 `.generated/ACTIVE` 记录本次操作目录，`CURRENT_RELEASE` 记录清单目录；二者都不提交。源 Docker 服务、socket 与专用 containerd 已停止并禁用自动启动，源卷保留。新环境已有写入，回退须先停止新写入并以新数据为准，不能直接启动旧卷。

> 2027-01-02 更新：owner 已授权放弃旧 Docker 回退资料，`/var/lib/docker` 与 `/var/lib/containerd` 已删除，旧容器、镜像层与命名卷不再保留；回退只能依靠 K3s 卷、`/var/backups/memograd-k3s` 备份与可重新上传的镜像。详见 [DEPLOY_CHANGELOG](../../docs/project/DEPLOY_CHANGELOG.md) 的 2027-01-02 条目。

## 生产目录与同步边界

`<deploy-root>` 只保留最小运行时布局：

- `deploy/`：K3s 工具、受保护的 `.generated/` 发布/回退记录、回退 Compose 与 Nginx 模板。
- `backend/.env`：服务器侧生产配置。
- `cert/`、`certbot/`：Nginx 挂载的 TLS 证书与 ACME webroot。
- `scripts/postgres_backup.py`：旧回退备份镜像的依赖脚本。
- `logs/`、`.docker/`：旧 `postgres-backup.service` 的日志与配置目录。
- 每日备份输出在 `<backup-dir>`，不在仓库同步范围内。

GitHub `Deploy` 的离线模式经受限网关上传 `request.json`、`backend.oci.tar`、`frontend.oci.tar`。默认 `offline` 优先复用镜像层，`offline-full` 强制传完整包，`registry` 仅传请求。`deploy_gateway.py` 和 `release.py` 由 root 独立安装和更新。运维文件按精确文件清单更新，服务器侧 `.env`、证书、`.generated/` 或备份使用各自的维护流程。

## 安全维护与恢复

渲染新配置时需提供 `--security-config <deploy-root>/deploy/k3s/.generated/security.json`。此私密 JSON 包含 `redis_app_password`、`redis_admin_password`、`database_url`、`schema_probe_url` 和保留的 `migration_database_url`。业务数据库用户为 `memograd_app`，预检用户为 `memograd_probe`。Redis 业务用户为 `app`，维护用户为 `maintenance`，默认用户关闭。Navicat 的 SSH 隧道继续连接 ClusterIP，Redis 连接需使用维护用户与受保护配置中的凭据。

在接收方安装 age 并生成恢复 identity，私钥保存在服务器以外的安全位置。将其公钥写入服务器 `/etc/memograd-backup/recipients`，安装 age 后，再安装更新的备份 service。运行 `harden_host.py --execute` 前确认处于维护窗口；工具捕获 SIGTERM/SIGHUP/SIGINT，先备份并 server dry-run，再停写、切换凭据、应用策略、检查健康并恢复 timer。失败恢复使用同一组现有 PVC，同时原子恢复 `backend/.env`，原配置保留在 `.generated/security-时间戳/`。

恢复备份时，在隔离且受保护的环境执行 `age -d -i /安全位置/identity -o backup.tar backup.tar.age`，按 manifest 核对各文件 SHA-256，然后按原生 PostgreSQL、Redis、SQLite 恢复步骤演练。解密出的配置包含生产密钥，恢复后清理暂存明文。备份 retention 为 14 天且每类至少三份。

数据库备份还包含 `postgres-globals.sql`，用于在空的隔离实例中先恢复角色，再用 `pg_restore` 恢复业务库与对象权限。全局角色文件包含敏感凭据摘要，与其他原生备份一起加密保管。恢复 K3s 后，配置与 Schema 维护使用备份的 `security.json` 重新渲染当前安全清单。

异机同步配置包含 `host`、`user`、`path` 三个字段，并在同目录配置权限 0600 的 `offsite_key` 与可信 `known_hosts`。目标需预先建好专属目录。首次手动验证 `memograd-backup-offsite.service` 成功后启用对应 timer。同步保留远端历史文件，远端保留策略由目标存储配置。尚未提供目标时，自动异机同步属于待配置项。

当前策略隔离 Pod 入站通信，允许已有后端向数据库和 Redis 建连。出站流量保留 DNS、OAuth、邮件和 AI/OCR 等现有依赖，hostNetwork Nginx 与宿主机 SSH 隧道遵循 Kubernetes 的节点流量语义。SELinux 由操作系统维护流程处理，需要先验证 K3s SELinux 包、自定义数据卷与证书目录标签，以及重启恢复方案。

2026-12-27 UTC 安全维护验收通过。8 个业务 Deployment 就绪，两个网站和 API HTTPS 健康返回 200，备份与证书 timer 活跃。当前数据库/角色备份与完整主机快照已加密复制到操作者本机并完成解密与摘要校验；隔离 PostgreSQL 恢复 96 张表成功，应用角色非超级用户，预检角色无法更新业务表。用于验证的 Pod、网络策略和本地明文暂存均已清理。复审后的备份、加固、网关、渲染、发布脚本及同步 unit 已同步到生产并核对 SHA-256，`<deploy-root>` 及其运维目录恢复为 root 所有；生产当前没有 `schema-migration` Job。自动异机同步尚需提供目标；宿主机缺少 `k3s-selinux`，SELinux 启用须另行完成策略安装、卷标签与重启验证。生产镜像发布需在 GitHub 手动触发 Deploy。
