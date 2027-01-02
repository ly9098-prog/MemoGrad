# 部署、环境与数据安全

> 主题导航，更新于 2027-01-02。生产操作必须单独授权；本文不是执行授权。

## 先读

1. [运行与发布记录](../operations/README.md)
2. [K3s 迁移运行手册](../operations/k3s-single-node-migration.md)
3. [部署方案](../project/DEPLOY_PLAN.md)
4. [生产发布记录](../project/DEPLOY_CHANGELOG.md)
5. [部署问题史](../project/DEPLOY_BUGS_HISTORY.md)

## 生产形状

- 当前生产入口：`deploy/k3s/` 的单 server K3s 与内置 SQLite；当前运行 `v5.6.7` / `1560a2167`（Deploy `53244973429`，release_id `53244973429-1`；2027-01-02 为纯应用镜像发布、无 Schema 变更，同日维护窗口另行落地 `#85` 的配置层变更，2027-01-01 已由 v38 经 v39/v40 维护迁移升至 v41，停机约 44 秒），运行与回退见[迁移运行手册](../operations/k3s-single-node-migration.md)。
- `a064a942c` 的健康探针与角色健康协议 1 改动已随 `v5.6.3` 部署并延续至 `v5.6.7`；服务器 `release.py` 仍为 `2e5feebf…`、网关仍为 `810fc992…`，在线角色探针清单以实际 Deployment 为准。
- 2027-01-02 维护窗口已把 `render.py`、`hardening.py` 与 nginx 模板更新为含 `#85` 的版本，并应用 `nginx-template` ConfigMap 与 `app`/`nginx` 两个 Deployment：`--forwarded-allow-ips` 为固定网段、`/api/internal/` 独立 60r/m 限流、Admin 主机对该前缀返回 404；镜像 digest、tag 与 `source-revision` 未变，证据见 [DEPLOY_CHANGELOG](../project/DEPLOY_CHANGELOG.md)。
- 2027-01-01 已完成的 `schema-migration` Job 已在归档日志（`migration-job.log`、`job-cleanup.txt`）后于 2027-01-01T03:02:20Z 从 `memograd` namespace 删除，删除后 `k3s kubectl -n memograd get jobs` 显示 `No resources found`，当前无残留 Job；本次停写备份 `sealed-20270101T011545Z-elwFYf`/`sealed-host-20270101T011558Z-e7bjisir` 与正式发布备份均已核对 `COMPLETE` 与 manifest SHA-256，详见 [DEPLOY_CHANGELOG](../project/DEPLOY_CHANGELOG.md)。
- 生产 K3s 运行 Web/Admin、Nginx、PostgreSQL 15 + pgvector、Redis 7 与 `app`/`worker`/`scheduler`；备份由宿主机 systemd timer 执行。K3s 使用内置 SQLite 作为集群 datastore，不以 SQLite 替代业务 PostgreSQL。
- 生产必须 `APP_ENV=production`、`DEPLOYMENT_PROFILE=cloud_api`，真实凭据由运维提供。
- 旧 Compose 容器、镜像与数据卷仅保留作回退资料；`deploy/k3s/.generated/ACTIVE` 会拦截旧发布入口。

## 数据安全

- 跨环境数据同步按 `sync_uuid` 匹配，禁止按 numeric id 直接改生产库。
- 生产迁移前备份；恢复/回退走已验证的备份和演练流程，不承诺未演练的自动回滚。
- 不删除数据库、Docker volume、备份或用户文件，除非已确认备份、影响范围和授权。
- 不把 `.env`、Token、密码、私钥、AppSecret、AI/OCR 凭据、生产连接串写入文档/日志/测试。
- 旧 Compose 回退注意：`deploy.sh migrate` 在旧 app 容器内执行；新迁移先 build 新镜像，再 `docker compose run --rm app alembic upgrade head`。当前 K3s 的 Schema 变更须按运行手册重新生成带显式迁移 Job 的 release。
- 旧 Compose 的 `nginx.conf` 是文件级 bind mount；rsync 换 inode 后需 `--force-recreate`。

## 快速定位

| 任务 | 文档 |
|---|---|
| 架构、流程、环境变量 | [DEPLOY_PLAN](../project/DEPLOY_PLAN.md) |
| K3s 迁移、回退与发布 | [operations/README.md](../operations/README.md) |
| GitHub Actions 发布与健康边界 | [k3s-github-actions.md](../operations/k3s-github-actions.md)（含[健康检查边界](../operations/k3s-github-actions.md#健康检查边界)） |
| 发布批次、镜像、回滚标签 | [DEPLOY_CHANGELOG](../project/DEPLOY_CHANGELOG.md) |
| 部署故障历史 | [DEPLOY_BUGS_HISTORY](../project/DEPLOY_BUGS_HISTORY.md) |
| 数据库备份/恢复 | [postgres_backup](../postgres_backup.md) |
| Redis 使用/降级 | [REDIS_USAGE](../architecture/REDIS_USAGE.md) |
| 环境验收计划 | [ENV_ACCEPTANCE_PLAN_2026-10-31](../project/ENV_ACCEPTANCE_PLAN_2026-10-31.md) |
| 生产 AI/身份发布记录 | [production records](../project/)、[auth records](../auth/) |
| 当前 head | `v41_review_schedule_mastered_at`（2027-01-01 生产维护迁移与仓库 Alembic 链核验一致）；历史记录可能引用 v33/v38 |

## 读发布记录的规则

- 每条记录是当时事实，不自动代表当前运行状态。
- “已提交”“已构建”“已部署”“已真机验收”是不同状态，不能互相替代。
- 顶部 DEPLOY_PLAN 的日期快照可能早于最新发布；以 DEPLOY_CHANGELOG 最新条目和当前运行时为准。
