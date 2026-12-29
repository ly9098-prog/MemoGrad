# 架构与运行时

> 主题导航，更新于 2026-12-29。架构事实以代码、K3s 清单和运行时配置为准。

## 先读

1. [系统总体架构](../architecture/SYSTEM_ARCHITECTURE.md)
2. [单节点 K3s 迁移运行手册](../operations/k3s-single-node-migration.md)
3. [生产架构摘要与历史 CI 边界](../architecture/PRODUCTION_ARCH.md)
4. [角色部署](../project/ROLE_DEPLOYMENT.md)
5. [API 路由结构](../architecture/API_ROUTER_STRUCTURE.md)

## 运行时形状

- 浏览器访问用户 Web 或 Admin；小程序访问同一套 Public API。
- 2026-12-27 起生产运行在单节点 K3s；Nginx 负责 TLS/域名路由，业务包含 Web/Admin、PostgreSQL 15、Redis 7、备份与后端三角色。旧 Compose 编排仅保留作回退资料，见[部署与运维 MOC](deployment-data.md)。
- K3s 8 个 Deployment：`postgres`、`redis`、`app`、`worker`、`scheduler`、`admin`、`web`、`nginx`。`app` 是 HTTP 后端；内置 SQLite 只作 K3s 控制面 datastore，业务数据仍是 PostgreSQL 15/pgvector 与 Redis 7。
- 可选 `ocr_worker.daemon` 在独立环境轮询远程任务并在子进程运行 PaddleOCR；不在当前 8 个 Deployment 中，当前 `worker` 的 `OCR_EXECUTION_BACKEND=disabled`。
- `a064a942c` 新增 readiness 预算、worker/scheduler 心跳和角色健康协议 1 预检，已随 `v5.6.3` 部署；普通 Deploy 只替换镜像，在线角色 exec 探针清单以实际 Deployment 为准。见 [CURRENT_STATE](../project/CURRENT_STATE.md#健康检查与发布协议-1已随-v563-部署) 与 [健康检查边界](../operations/k3s-github-actions.md#健康检查边界)。
- 缓存/队列/限流/幂等/权限缓存使用 Redis；不可用时按功能降级或返回结构化错误。
- `PRODUCTION_ARCH.md` 前半部分是当前生产摘要；其后原文为 2026-06-24 三层 CI Gate / 四层 Pipeline 历史记录，不再描述现行 CI 或 OCR 状态。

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
