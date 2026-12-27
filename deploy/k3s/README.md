# 单节点 K3s

适用于现有 4 核 / 约 4 GB 主机的部署与迁移工具。2026-12-27 生产已切换为 K3s v1.37.4+k3s1，单 server / SQLite，八个业务 Deployment 各一个实例。

正式操作步骤、维护窗口与回退条件见[迁移运行手册](../../docs/deployments/K3S_SINGLE_NODE_MIGRATION.md)。

后续镜像发布见 [GitHub Actions 发布说明](../../docs/deployments/K3S_GITHUB_ACTIONS.md)，包括首次配置与失败处理。

- `render.py`：从生产 Compose 的已解析 JSON 生成 Kubernetes JSON 清单，无第三方 Python 依赖；保留角色配置与现有 Nginx 模板。
- `package_release.py`：在 CI runner 打包固定 digest 的 OCI 镜像，生成带归档 SHA-256 的私密请求。
- `release.py`：本机发布状态机，预检查、候选 Schema 核验、停写备份、分阶段启动，不自动迁移数据库。
- `package_release.py`：从 GHCR 拉取固定 digest 镜像并生成本地私有 OCI 发布包（`backend.oci.tar`、`frontend.oci.tar`、`request.json`）。
- `release.py`：在主机侧校验私有包，暂停维护定时器、停写并备份，导入镜像后按 Recreate 更新 Deployment，失败时按写入状态恢复或保持入口关闭。
- `migrate_data.py inventory`：只读记录实际 Docker 卷和基础镜像 digest。
- `migrate_data.py copy`：拒绝运行中的源卷、已有目标和空间不足；离线复制并验证文件内容、权限和属主。
- `backup.sh`：通过本机 K3s 备份 PostgreSQL 与 Redis，生成受保护的文件并验证格式。
- `snapshot_host.py`：通过 SQLite 在线备份 API 保存控制面状态，并保护恢复密钥、配置、证书与文件卷；保留 14 天且每类至少三份完整备份，忽略未完成或含额外文件的目录。
- `ops.sh`：本机 root 执行 status、health、reload-nginx；健康检查覆盖实际非零副本与 HTTPS 存活接口。
- `firewall.sh`：只维护专用双栈 INPUT 链，限制外部网卡访问 K3s 管理和覆盖网络端口。
- `memograd-backup.service/timer`：每日 03:30 后随机延迟最多五分钟执行数据库与主机备份。
- `k3s-config.yaml.example`：单 server / SQLite 配置，禁用与现有入口冲突的组件。

渲染文件包含真实凭据，只能写入受保护且被忽略的 `.generated/` 目录；不要打印或提交。生产安装、停写、数据复制和切流须在明确批准的维护窗口内执行。

本次安装、停写和切流已经用户授权并执行。生产 `.generated/ACTIVE` 记录本次操作目录，`CURRENT_RELEASE` 记录清单目录；二者都不提交。源 Docker 服务、socket 与专用 containerd 已停止并禁用自动启动，源卷保留。新环境已有写入，回退须先停止新写入并以新数据为准，不能直接启动旧卷。

## 生产目录与同步边界

`/opt/22408-ai` 只保留最小运行时布局：

- `deploy/`：K3s 工具、受保护的 `.generated/` 发布/回退记录、回退 Compose 与 Nginx 模板。
- `backend/.env`：服务器侧生产配置。
- `cert/`、`certbot/`：Nginx 挂载的 TLS 证书与 ACME webroot。
- `scripts/postgres_backup.py`：旧回退备份镜像的依赖脚本。
- `logs/`、`.docker/`：旧 `postgres-backup.service` 的日志与配置目录。
- 每日备份输出在 `/var/backups/memograd-k3s`，不在仓库同步范围内。

GitHub `Deploy` 工作流只将 `request.json`、`backend.oci.tar`、`frontend.oci.tar`、`release.py` 上传到 `deploy/k3s/.generated/actions-<run_id>-<attempt>/`。上传前会强制校验发布包只包含这四个文件，出现额外文件时直接失败。禁止将仓库根目录 `rsync` 到 `/opt/22408-ai`，禁止对服务器目录使用整树 `--delete`。`.deployignore` 是人工同步工具时的 rsync 白名单过滤器，只允许 `deploy/` 与 `scripts/postgres_backup.py`，不是发布入口；一次性更新运维工具时只上传明确审查的单个文件（如 `deploy/k3s/*`、`deploy/nginx/nginx.conf.template`），不要覆盖服务器侧 `.env`、证书、`.generated/` 或备份。
