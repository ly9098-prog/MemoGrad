# 架构与运行时

> 主题导航，更新于 2026-12-28。架构事实以代码、K3s 清单和运行时配置为准。

## 先读

1. [系统总体架构](../architecture/SYSTEM_ARCHITECTURE.md)
2. [单节点 K3s 迁移运行手册](../operations/k3s-single-node-migration.md)
3. [生产架构](../architecture/PRODUCTION_ARCH.md)
4. [角色部署](../project/ROLE_DEPLOYMENT.md)
5. [API 路由结构](../architecture/API_ROUTER_STRUCTURE.md)

## 运行时形状

- 浏览器访问用户 Web 或 Admin；小程序访问同一套 Public API。
- 2026-12-27 起生产运行在单节点 K3s；Nginx 负责 TLS/域名路由，业务包含 Web/Admin、PostgreSQL 15、Redis 7、备份与后端三角色。旧 Compose 编排仅保留作回退资料，见[部署与运维 MOC](deployment-data.md)。
- 后端角色：`web`（HTTP）、`worker`（pipeline/reaper/AI prewarm）、`scheduler`（清理/导出/outbox/推荐指标/健康监控）。
- OCR daemon 独立轮询远程任务并在隔离子进程运行 PaddleOCR；不是 HTTP 入口的替代。
- 缓存/队列/限流/幂等/权限缓存使用 Redis；不可用时按功能降级或返回结构化错误。

## 域边界

| 域 | 入口 |
|---|---|
| 身份与权限 | [auth MOC](auth.md) |
| 题库、导入、AI/OCR | [导入与 AI MOC](import-ai.md) |
| 刷题、错题、复习、统计 | [学习闭环 MOC](learning.md) |
| Admin、RBAC、审核 | [Admin MOC](admin.md) |
| 部署、数据安全 | [部署与运维 MOC](deployment-data.md) |

## 兼容性记录怎么读

`architecture/*_COMPATIBILITY.md` 保存稳定契约和边界；同名 `*_HISTORY.md` 保存按编号的批记历史。两者是有意拆分：

- 改当前行为：先看 COMPATIBILITY 的契约，再看 HISTORY 是否解释了原因；
- 查旧决策：读 HISTORY 的日期批次；
- 不要把 HISTORY 中已完成的临时状态当成当前未完成项。

## 决策记录

- [architecture/adr/](../architecture/adr/)：12 条架构决策记录，含 [ADR-0012 知识库架构](../architecture/adr/0012-knowledge-base-architecture.md)。
- [adr/](../adr/)：早期 ADR 入口。
- 新决策只追加，不覆盖旧记录；写明上下文、选择、后果、替代关系和日期。
