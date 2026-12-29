# 部署与运维文档

> 本目录集中维护当前生产运行手册、发布记录和机器证据。生产操作必须先获得单独授权。

## 当前生产入口

- [单节点 K3s 迁移运行手册](k3s-single-node-migration.md)：当前单 server / SQLite 架构、迁移步骤、备份、回退、Stern 日志与只读快捷指令。
- [GitHub Actions 发布](k3s-github-actions.md)：按 release tag 发布镜像、Secrets/Variables 与失败处理。
- [客户端协议版本与登录发布检查](client-consent-release.md)：每次发布核对小程序包、Web 构建和后端有效配置，评审协议升级兼容与回退，并分别验收三端登录。
- [部署方案](../project/DEPLOY_PLAN.md)、[发布记录](../project/DEPLOY_CHANGELOG.md)、[部署问题史](../project/DEPLOY_BUGS_HISTORY.md)。

## 发布证据

- [K3s / Kubernetes 迁移前评估（历史）](../architecture/K3S_K8S_DEPLOYMENT_ASSESSMENT_2026-12-27.md)：保留迁移前的容量、成本和方案比较；其“继续使用 Compose”结论已被 2026-12-27 当天完成的单节点 K3s 迁移取代。
- [个人中心关联发布记录](releases/profile-binding-layout-avatar-2026-11-29.md)
- `releases/` 下的 JSON 摘要按日期保存，只证明当时发布环境；不得用历史记录覆盖当前实现。
- 旧 Compose 配置、脚本和数据卷仅保留作回退资料，旧入口受 `deploy/k3s/.generated/ACTIVE` 拦截。

## 相关入口

- [部署、环境与数据安全](../topics/deployment-data.md)
- [数据库备份与恢复](../postgres_backup.md)
- [Redis 使用与降级](../architecture/REDIS_USAGE.md)
