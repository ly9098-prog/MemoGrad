# 后端、API 与数据库

> 主题导航，更新于 2026-12-29。路由/字段的最终事实是代码与运行时 OpenAPI；本文只负责找入口。

## 先读

1. [当前实现快照](../project/CURRENT_STATE.md)
2. [API 总览](../backend/API_SPEC.md)
3. [数据库 Schema 总览](../backend/DB_SCHEMA.md)
4. [路由结构](../architecture/API_ROUTER_STRUCTURE.md)

## API 分册

| 范围 | 文档 |
|---|---|
| 通用认证、响应、错误码 | [00-conventions](../backend/api/00-conventions.md) |
| 认证、用户资料 | [01-auth-users](../backend/api/01-auth-users.md) |
| 题库、练习 | [02-questions-practice](../backend/api/02-questions-practice.md) |
| 错题、复习 | [03-wrong-review](../backend/api/03-wrong-review.md) |
| 行为、AI、统计 | [04-behavior-ai-stats](../backend/api/04-behavior-ai-stats.md) |
| 知识点、导入、RAG | [05-knowledge-import-rag](../backend/api/05-knowledge-import-rag.md) |
| 番茄钟、408、公式、游客、健康 | [06-pomodoro-exam-formula-guest](../backend/api/06-pomodoro-exam-formula-guest.md) |
| Admin API | [ADMIN_API_SPEC](../admin/ADMIN_API_SPEC.md) |

Public 前缀 `/api/v1`；Admin 前缀 `/api/admin/v1`；内部 OCR worker 前缀 `/api/internal/ocr-worker`。2026-12-29 本地 `APP_ENV=test` 静态导入为 497 个路由对象（含 WebSocket）和 496 个 OpenAPI operation；`cloud_api` 为 495 个路由对象、494 个 operation。旧接口已从路由表移除，不再提供 410 兼容层；两种计数口径和路径分布见 [CURRENT_STATE](../project/CURRENT_STATE.md#路由)。

## 数据库分册

| 范围 | 文档 |
|---|---|
| 总览、物理表注册表、设计原则 | [00-registry](../backend/db/00-registry.md) |
| 用户、身份、Admin/RBAC/审计 | [01-identity-admin](../backend/db/01-identity-admin.md) |
| 科目、AI 配置、题库、知识点 | [02-content-ai](../backend/db/02-content-ai.md) |
| 导入、pipeline、batch | [03-imports](../backend/db/03-imports.md) |
| 错题、复习、练习、AI 日志 | [04-learning-ai-logs](../backend/db/04-learning-ai-logs.md) |
| 番茄钟、水印、绑定、考试 | [05-operations-exams](../backend/db/05-operations-exams.md) |
| 通知、邮件投递与已读回执 | [通知中心](../backend/notifications.md) |
| Admin 表与迁移规划 | [DB_SCHEMA_ADMIN](../admin/DB_SCHEMA_ADMIN.md) |

源码有 94 个不同 `__tablename__`，157 个 Alembic 迁移；2026-12-28 核验的 head 为 `v38_notification_channels`。2026-12-27 K3s 切换停写基线曾核对 96 张 public 表、48,212 行；生产物理表数量是日期快照，不能从源码计数直接推断。

## 存储、同步与备份

- [STORAGE_DESIGN](../backend/STORAGE_DESIGN.md)：本地/COS 存储、题目图片、头像、公式图。
- [SYNC_LOCAL_TO_CLOUD](../backend/SYNC_LOCAL_TO_CLOUD.md)：本地到云端同步；跨环境按 `sync_uuid`，禁止用 numeric id。
- [postgres_backup](../postgres_backup.md)：PostgreSQL 备份与恢复。
- [REDIS_USAGE](../architecture/REDIS_USAGE.md)：Redis 使用和失败降级。

## 变更检查

- 新增路由：更新 API 索引 + 对应分册，并运行 OpenAPI/契约测试。
- 改模型/迁移：更新 Schema 分册；生产迁移先备份。当前 K3s 按[迁移运行手册](../operations/k3s-single-node-migration.md)生成并执行显式迁移 Job；旧 Compose 回退才使用 `deploy.sh migrate` 流程。
- 改错误码/分页/响应：同步 `00-conventions.md`，避免各分册自造格式。
