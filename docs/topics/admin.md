# Admin 后台与治理工作区

> 主题导航，更新于 2026-12-29。Admin 与用户身份域隔离；权限和审计不能由前端自造。

## 先读

1. [Admin 架构](../admin/ADMIN_ARCHITECTURE.md)
2. [Admin API](../admin/ADMIN_API_SPEC.md)
3. [RBAC 规则](../admin/RBAC_RULES.md)
4. [审计日志](../admin/AUDIT_LOG.md)

## 页面与能力

当前源码有 50 个 `page.tsx`，其中 42 个在 `(admin)` 分组，覆盖：

- 身份/权限/审计：账号、管理员、用户、角色、审计、安全；
- 内容/导入：题目、试卷、考纲、知识图谱、公式、公式分类、批量图片、文本导入、审核、历史、维护；
- 分析/推荐：Dashboard、覆盖率、学习分析、推荐实验/指标/报告/策略；
- 系统：AI 设置、通知管理、任务队列；
- 用户态：`/practice`、`/mistakes`（仅在 learner 模式可用）；
- 登录/协议：登录、注册/登录入口、忘记密码、用户协议、隐私。

精确路由以 `admin-frontend/src/app/` 为准；源码计数不等于生产构建路由数。

## 规则入口

| 任务 | 文档 |
|---|---|
| UI 通用规则、权限、危险操作 | [ADMIN_UI_RULES](../frontend/ADMIN_UI_RULES.md) |
| 当前设计 token/基础组件事实 | `admin-frontend/src/app/globals.css`、`admin-frontend/src/components/ui/`；规则见 [ADMIN_UI_RULES](../frontend/ADMIN_UI_RULES.md) |
| 设计系统实施历史 | [ui-refactor/design-system](../ui-refactor/design-system.md) |
| UI 迁移与验收历史 | [ui-refactor/migration-report](../ui-refactor/migration-report.md) |
| 审核流程 | [REVIEW_FLOW](../admin/REVIEW_FLOW.md) |
| RBAC | [RBAC_RULES](../admin/RBAC_RULES.md) |
| 审计 | [AUDIT_LOG](../admin/AUDIT_LOG.md) |
| 导入兼容 | [ADMIN_IMPORT_COMPATIBILITY](../architecture/ADMIN_IMPORT_COMPATIBILITY.md) |
| 知识治理兼容 | [ADMIN_KNOWLEDGE_GOVERNANCE_COMPATIBILITY](../architecture/ADMIN_KNOWLEDGE_GOVERNANCE_COMPATIBILITY.md) |
| 身份/用户/权限/审计兼容 | [ADMIN_IDENTITY_COMPATIBILITY](../architecture/ADMIN_IDENTITY_COMPATIBILITY.md) |
| 运营页面兼容 | [ADMIN_OPERATIONS_COMPATIBILITY](../architecture/ADMIN_OPERATIONS_COMPATIBILITY.md) |
| 内容页面兼容 | [ADMIN_CONTENT_COMPATIBILITY](../architecture/ADMIN_CONTENT_COMPATIBILITY.md) |
| Dashboard 兼容 | [ADMIN_DASHBOARD_COMPATIBILITY](../architecture/ADMIN_DASHBOARD_COMPATIBILITY.md) |

## 当前实现注意

- 后端 `ADMIN_PERMISSION_DEFINITIONS` 当前为 49 项，默认 `admin` 角色 32 项；前端定义 44 个 `PermissionKey`，`*` 通配。`adminRoutes` 为 24 项，`adminNavigation` 顶层 6 项、展开后 24 个路由项；客户端守卫在 `admin-shell.tsx`，应用根目录没有 `middleware.ts`。后端 RBAC 仍是最终门禁。
- API client 统一处理 trace/request ID、credentials、超时和 401 refresh；请求不得绕过。
- Admin 登录不使用小程序微信；Admin 与普通用户 Token/身份域不能混用。
- `ADMIN_API_SPEC`/`DB_SCHEMA_ADMIN` 里旧的“未部署/本地”字样已按 2026-12-12 事实更正；历史发布时间仍以 DEPLOY_CHANGELOG 为准。
- access token 当前持久化在 `sessionStorage`，与旧“只存内存”规则冲突；这是待治理风险，不应扩大。
- 通知管理位于 `/notification-management`，按 `notification:read` / `notification:send` 控制查看与发送；契约见[通知中心](../backend/notifications.md)。
