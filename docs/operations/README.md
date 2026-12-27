# 部署与运维文档

> 本目录集中维护当前生产运行手册、发布记录和机器证据。生产操作必须先获得单独授权。

## 当前生产入口

- [单节点 K3s 迁移运行手册](k3s-single-node-migration.md)：当前单 server / SQLite 架构、迁移步骤、备份与回退。
- [GitHub Actions 发布](k3s-github-actions.md)：按 release tag 发布镜像、Secrets/Variables 与失败处理。
- [部署方案](../project/DEPLOY_PLAN.md)、[发布记录](../project/DEPLOY_CHANGELOG.md)、[部署问题史](../project/DEPLOY_BUGS_HISTORY.md)。

## 发布证据

- [个人中心关联发布记录](releases/profile-binding-layout-avatar-2026-11-29.md)
- `releases/` 下的 JSON 摘要按日期保存，只证明当时发布环境；不得用历史记录覆盖当前实现。
- 旧 Compose 配置、脚本和数据卷仅保留作回退资料，旧入口受 `deploy/k3s/.generated/ACTIVE` 拦截。

## 相关入口

- [部署、环境与数据安全](../topics/deployment-data.md)
- [数据库备份与恢复](../postgres_backup.md)
- [Redis 使用与降级](../architecture/REDIS_USAGE.md)
