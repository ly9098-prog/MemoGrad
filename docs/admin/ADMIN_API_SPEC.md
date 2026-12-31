# Admin API 规范

> 版本：v2.16（健康检查与发布边界修订） | 状态：Admin API 基础能力已上线，各批次发布时间见 `project/DEPLOY_CHANGELOG.md`；普通用户读取白名单为 2026-12-12 源码口径，通知管理按 2026-12-28 源码核对，健康端点按 2026-12-29 源码核对；目标环境是否启用以运行时 OpenAPI 和发布记录为准 | 更新：2026-12-30
> 2026-12-12 说明：下文变更记录中的“本地实现/未部署”是当时批次状态，不代表示当前环境。当前路由、权限和响应以源码/运行时 OpenAPI 为准，发布状态见 `project/DEPLOY_CHANGELOG.md`。
> 修订自审计报告 I8（统一 Stripe 风格）、I10（liveness/readiness）、C1（拆分 app-users 与 admin-users）
>
> - **变更原因**：2026-05-30 同步 Phase 7 新增 AI 解析设置与月度用量接口、权限要求和导入 enrich 前置拦截语义。
> - **变更原因**：2026-05-30 同步题库 Level 1 完全重复检测在导入批次详情 / 审核队列返回的重复字段，以及发布阶段拦截语义。
> - **变更原因**：2026-06-10 同步 AI 解析设置页面配置接口（`/ai-models`、`/ai-configs`）。
> - **变更原因**：2026-08-10 同步题目图片上传/替换/删除、快捷添加选项、keyword 匹配知识点名与别名，以及公式卡 API 与 PUT 版本号推导（行锁 + max 版本）。
> - **变更原因**：2026-08-29 同步系统运维细粒度权限、备份响应脱敏、用户/Admin JWT 签名域隔离与生产健康端点收敛。
- **变更原因**：2026-09-23 同步 408 考试管理接口、题目 CSV 直导入，以及生产 Base URL（`xzshub.top` / `api.xzshub.top`，不再使用 `api.2240ai.com`）。
- **变更原因**：2026-10-23 补齐 §3.8 批量答案补录 4 个端点（answers/preview、answers/apply、answers/image/preview、answers/image/apply，2026-07-12 起实现），并明确 preview_token 两段式与审计动作。
- **变更原因**：2026-11-17 AI 统计删除 `estimated_cost` 及固定估价公式，新增调用日志聚合的 `model_name`；不涉及数据库迁移。
- **变更原因**：2026-11-18 修复原文件手动恢复，新增批量失败图片重传；历史列表包含批量图片任务、失败及零题记录，详情补充分页元数据。本轮为本地实现，未部署。
- **变更原因**：2026-11-20 新增独立 Admin 主机、邮箱 OTP、已验证邮箱密码恢复、临时密码首登改密与 host-only refresh Cookie。源码、迁移和本地测试已完成，未部署生产。
- **变更原因**：2026-11-21 普通用户读取不再使用独立只读 JWT/Cookie 与 `/readonly/*` 业务副本。现改为复用原题库/图谱 Admin API，由后端按 Admin/普通用户身份域分别鉴权，并对普通用户限制方法/路径白名单、可见范围和响应投影；不进入 Admin RBAC，不涉及数据库迁移。
- **变更原因**：2026-12-28 同步通知管理：Admin 端新增 `notification:read` / `notification:send` 权限与 `/api/admin/v1/notifications*` 路由，覆盖收件人搜索、预览、图片上传、立即/定时发布、编辑、删除、撤回及邮件投递状态；完整契约以[通知中心](../backend/notifications.md)为准。
- **变更原因**：2026-12-29 按当前源码拆分 Admin 命名空间 `/api/admin/v1/health*` 与公开网关 `/health*`、`/api/v1/health`；修正 `/api/admin/v1/health/ready` 的 `dashboard:read` 鉴权与“进入 handler 后”的 HTTP 200 降级语义，并同步 `a064a942c` 的根 `/health/ready` 增强已随 `v5.6.3` 部署。

---

## 一、基础规范

### Base URL
```
开发：http://localhost:8000/api/admin/v1
目标生产：https://admin.xzshub.top/api/admin/v1
```

Admin 页面与 Admin API 只在 `admin.xzshub.top` 同源使用；该主机阻断 `/api/v1/`。用户 Web 在 apex 使用 `/api/v1`，小程序使用 `api.xzshub.top`。四域 Nginx/统一 Web 已于 2026-11-21 发布；当前环境配置以部署记录和运行时为准。

### 认证
受保护接口必须携带：
```
Authorization: Bearer <access_token>
```

Admin access token 的 `type` 必须为 `"admin"`，否则 401。普通用户 token 仍是用户身份域，不能作为 Admin token 使用；读取依赖先验证 Admin token，失败后独立验证普通用户 token，普通用户不持有 Admin Role 或 permission。

公开认证入口包括用户名/密码登录、邮箱 OTP 登录和邮箱恢复；Admin 健康端点只有 `/api/admin/v1/health/live` 公开，`/health/ready` 与 `/health/export*` 需要 `dashboard:read`。`/auth/refresh` 使用 host-only refresh Cookie；`/auth/email/activate/*` 需要当前 Admin access token。带 Cookie 的认证入口校验 `Origin` 必须精确等于 `ADMIN_WEB_BASE_URL`，不能复用用户 Web Origin。

### 协议版本
URL 携带 `/v1/`，后期升级为 `/v2/` 时保持向后兼容；不在 Header 中传版本号。

### Idempotency（O4，关键写操作支持）
关键写操作（如 `/imports/{batchId}/publish`、`/questions/batch-delete`）支持：
```
Idempotency-Key: <UUID>
```
服务端在 Redis 使用 `admin:idempotency:{userId}:{key}` 缓存请求结果 10 分钟，同一 key 重复请求返回相同结果。Redis 不可用时，关键批量写/关键幂等接口应拒绝 503；如某接口选择降级执行，必须在接口文档中明确“不提供幂等保证”，不得静默假装幂等。

### 二次验证（预留位）
敏感操作支持：
```
X-Confirm-Password: <bcrypt 验证用>
```
当前 Phase 不强制要求，未来引入时不破坏 API 兼容性。

### Request ID / Trace ID（全链路调试）

- Admin 对外统一使用 `requestId` 命名；`requestId` 即本系统的全链路 traceId，不额外暴露 `traceId` 字段。
- FastAPI middleware 负责生成或透传请求 ID，并在响应头写入 `X-Request-Id: <requestId>`。
- 业务 API 的成功/错误响应必须在 `meta.requestId` 返回同一值；前端错误提示与问题反馈只展示该 `requestId`。
- 健康检查可保持轻量：必须返回 `X-Request-Id`，响应体可不包 `meta.requestId`，且不写 audit_log。
- 日志与审计日志复用同一 `requestId`；审计日志暂写入 `audit_logs.detail.extra.requestId`，Phase 0/1 不新增 `audit_logs.trace_id` 列。

---

## 二、RESTful 命名规范

```
GET    /v1/{resource}           # 列表（分页）
GET    /v1/{resource}/{id}      # 单条详情
POST   /v1/{resource}           # 创建
PATCH  /v1/{resource}/{id}      # 部分更新
DELETE /v1/{resource}/{id}      # 删除

# 特殊操作用动词后缀
POST   /v1/imports/{batchId}/publish
POST   /v1/imports/questions/{importId}/approve
POST   /v1/app-users/{id}/ban
POST   /v1/app-users/{id}/unban
POST   /v1/auth/logout
POST   /v1/auth/refresh
```

**禁用模糊动词**：`/changeStatus`、`/update`、`/handle` 等。

---

## 三、完整 API 列表

### 3.1 认证 `/auth`

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| POST | `/auth/login` | 用户名+密码登录 | 公开 |
| POST | `/auth/email/login/start` | 向已验证管理员邮箱发送登录 OTP；不存在的邮箱不改变外部响应形态 | 公开 |
| POST | `/auth/email/login/verify` | 消费登录 OTP，返回 Admin access token 并设置 refresh Cookie | 公开 |
| POST | `/auth/email/activate/start` | 请求体含 `email` 与 `current_password`，密码核验后发送激活 OTP | 已登录 |
| POST | `/auth/email/activate/verify` | 验证邮箱、撤销旧会话并签发新会话 | 已登录 |
| POST | `/auth/email/recover/start` | 向已验证邮箱发送恢复 OTP | 公开 |
| POST | `/auth/email/recover/verify` | 消费恢复 OTP，签发 5 分钟一次性 `reset_token` | 公开 |
| POST | `/auth/recover-password` | 使用 `reset_token` 设置新密码并撤销旧会话 | 公开 |
| POST | `/auth/logout` | 登出：删除 refresh Cookie 并加入黑名单；access token 缺失或过期时仍可仅凭 refresh Cookie 完成 | 无需 Bearer（Origin 校验） |
| POST | `/auth/refresh` | 刷新 Access Token | 带 host-only refresh Cookie |
| GET  | `/auth/me` | 获取当前用户信息 + 权限列表 | 已登录 |
| POST | `/auth/change-password` | 修改密码（触发 nbf） | 已登录 |

**Admin 账号生命周期约束**：

- 新建管理员和代重置密码只允许 `super_admin`；临时密码会话使用 `scope=password_change`，除改密与读取必要身份信息外不能访问业务 API。
- 恢复 `reset_token` 固定当前密码哈希、规范化邮箱与验证时间的凭据指纹；任一凭据变化后拒绝旧 Token。
- 历史 `email` 迁移到 `email_normalized`，但不会自动变为已验证；只有本站 OTP 成功后写入 `email_verified_at`。
- Admin OTP 为 6 位数字、5 分钟有效、60 秒可重发、单个挑战最多 3 次错误，并与普通用户 OTP 的域、用途、限流和会话隔离。
- Admin 密码登录按 `(客户端 IP, 用户名)` 限流（默认 5 次/15 分钟），不对账号做跨源硬锁定，避免任何未认证调用者通过错误密码制造管理员登录 DoS；跨源失败达到阈值时写高严重度审计并告警，部署层另有 nginx `/api/admin/v1/auth/` 每 IP 限流。
- refresh Cookie 为 host-only、`HttpOnly`、生产 `Secure`、`SameSite=Lax`，不得设置 `.xzshub.top`。
- 邮箱激活、换邮箱、密码恢复、创建管理员和代重置必须写审计，且不得记录密码、OTP、挑战明文或恢复 Token。

### 3.1.1 普通用户读取白名单

普通用户复用以下原 Admin 读取接口；刷新仍使用用户 Web 的 `/api/v1/auth/web/refresh`，不存在 `/readonly/*` 业务路由或独立只读 refresh。

| 方法 | 路径 | 普通用户行为 | Admin 行为 |
|------|------|------|------|
| GET | `/questions` | 仅已审核、启用题；忽略 `import_batch_id`，搜索不匹配 OCR 原文/源文件/来源文件名；安全投影 | 原参数、原响应与原 RBAC |
| GET | `/questions/subject-options` | 安全科目树投影 | 原科目树响应 |
| GET | `/questions/{id}` | 未审核/停用返回 404；安全投影 | 原详情响应 |
| GET | `/knowledge/subjects` | 安全科目投影 | 原响应 |
| GET | `/knowledge/graph` | 仅统计已审核、启用题；去置信度/来源/诊断 | 原响应 |

约束：

- 白名单按 HTTP 方法 + 完整路径匹配，仅允许 `GET`；`HEAD`、尾斜杠、编码路径都不能扩大读面。普通用户即使拥有同名读取概念，也不能访问 `/knowledge/status`、版本历史、导出、写接口或其他管理路由，稳定返回 403。
- 普通用户响应经 `sanitize_question_content` 清洗 `source_snapshot_url`、`source_snapshot_full_page`、`visual_regions` 等 OCR/视觉元数据，且不返回题目导入批次、原始 OCR、源文件、审核状态、审计时间、图谱置信度、边来源或关系诊断字段；Admin 原响应保持兼容。
- 用户退出、安全变更或封禁导致的 `user:jwt:nbf` 水位变化立即拒绝旧用户 access；用户 refresh、logout 继续沿用 `/api/v1/auth/web/*` 的既有语义。
- 共享 Web 客户端调用上述题库/图谱读取接口时，`scope` 只选择业务 URL 前缀；用户 Web 携带普通用户 token，以 `scope: "admin"` 请求 `/api/admin/v1`，401 刷新仍按当前会话走 `/api/v1/auth/web/refresh`。
- 旧的独立只读方案仅作历史说明，见 [普通用户只读浏览：历史独立只读方案](../auth/ADMIN_READONLY_2026-11-21.md)。

### 3.2 健康检查（I10 修订，2026-12-29 源码核对）

Admin 命名空间下的路径均以 `Base URL` 为前缀，即 `/api/admin/v1/health*`：

| 方法 | 路径 | 描述 | 权限 | HTTP 状态 |
|------|------|------|------|-----------|
| GET | `/health/live` | 进程存活，不访问 DB/Redis | 公开 | 恒为 200 |
| GET | `/health/ready` | Admin DB/Redis 就绪摘要 | `dashboard:read` | 鉴权通过后 handler 返回 200；DB/Redis 探测异常通过响应体 `degraded` 表示；鉴权依赖可先返回 401/403/503/5xx |
| GET | `/health/export` | 导出任务、数据库与 Pub/Sub 健康摘要；异常信息不对外暴露 | `dashboard:read` | 鉴权通过后 handler 返回 200；DB 异常时响应体 `degraded`；鉴权依赖可先返回 401/403/503/5xx |
| GET | `/health/export/metrics` | 导出子系统指标 | `dashboard:read` | 200 |

以下“HTTP 200 降级”仅适用于已经通过 `dashboard:read` 鉴权并进入 handler 的请求。鉴权依赖会先严格读取 Redis 黑名单/nbf 并查询 Admin 用户与权限：凭证错误或不满足权限返回 401/403，Redis 故障返回 503，数据库故障会在 handler 前以未处理异常中断，不能称为“恒为 200”或独立的免鉴权就绪探针。

`/api/admin/v1/health/ready` 进入 handler 后只在 DB 正常时把状态判为 `ok`；其内部 Redis 探测失败不改变 `status=ok`，只把 `redis` 置为 `degraded`：

```json
// GET /api/admin/v1/health/live
{ "status": "ok" }

// GET /api/admin/v1/health/ready（DB 与 Redis 均正常）
{ "status": "ok", "db": "ok", "redis": "ok" }

// 鉴权通过且进入 handler 后，Redis 探测不可用但 DB 可用：HTTP 仍为 200
{ "status": "ok", "db": "ok", "redis": "degraded" }

// 鉴权通过且进入 handler 后，DB 探测不可用：HTTP 仍为 200，响应体降级
{ "status": "degraded", "db": "unavailable", "redis": "degraded" }
```

公开网关探针不属于 Admin Base URL：

| 方法 | 完整路径 | 描述 | 权限 | HTTP 状态 |
|------|----------|------|------|-----------|
| GET | `/health` | 旧版轻量存活响应 | 公开 | 200，`{"status":"ok"}` |
| GET | `/health/live` | 容器存活探针，不依赖外部服务 | 公开 | 200，`{"status":"ok"}` |
| GET | `/health/ready` | DB、Redis、Alembic head、staging、角色依赖、OCR 配置、队列与 draining 的综合 readiness | 公开 | 关键依赖失败为 503；退化但不影响接流时为 200 且 `degraded=true` |
| GET | `/api/v1/health` | 用户 API 域公开健康摘要 | 公开 | DB/Redis 正常为 200，否则 503；只返回 `status`、`version`、`timestamp` |

生产模式下根 `/health/ready` 只返回 `status` 与 `degraded`，不暴露依赖拓扑或内部错误；非生产环境附带 `checks`。`a064a942c` 为根 readiness 增加了 4 秒总超时、3 秒关键依赖超时、Alembic/staging/queue 短时缓存、远端 OCR 排除及 staging 空间不足降级；该实现已随 `v5.6.3` 部署生产。生产发布状态以 `project/DEPLOY_CHANGELOG.md` 和实际镜像为准。

### 3.2.1 系统运维 `/system` 与任务 `/tasks`

这些接口属于 Admin API，不能使用 `import:*` 权限替代：

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/system/health` | DB、Redis、AI 等系统健康聚合 | `system:read` |
| GET | `/tasks` | 查询任务及队列位置 | `system:read` |
| GET | `/tasks/{task_id}` | 查看任务详情 | `system:read` |
| GET | `/tasks/diagnostics` | 任务/Outbox/投影诊断；`redis.memory` 提供容量、上限、阈值及淘汰键读数（不可用时为 `null`） | `system:read` |
| GET | `/tasks/trace/{trace_id}` | 查询任务生命周期 | `system:read` |
| GET | `/tasks/queue-status` | 队列计数 | `system:read` |
| GET | `/tasks/scheduled` | 查看 scheduler 任务 | `system:read` |
| POST | `/tasks/{task_id}/retry` | 重试失败任务 | `system:write` |
| POST | `/tasks/{task_id}/cancel` | 取消任务 | `system:write` |
| POST | `/tasks/scheduled/{task_id}/run` | 手动执行维护任务 | `system:write` |
| GET | `/tasks/system/postgres-backup/history` | 查看 PostgreSQL 备份历史 | `system:backup` |

执行 `postgres_backup` 时除 `system:write` 外还必须具备 `system:backup`。备份响应只返回文件名、大小、时间、方法和数据库名，不返回服务器目录或绝对路径。

### 3.3 普通用户管理 `/app-users`（C1：与 admin-users 严格区分）

`/app-users` 管理全部普通用户（Web、小程序及双端），后台管理员仍只在 `/admin-users` 管理。路由与 `app-user:*` 权限标识保持不变。

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/app-users` | 列表，支持 `user_type=web\|miniprogram\|both` | app-user:read |
| GET | `/app-users/summary` | 一次返回总数、正常/封禁、指定 UTC 时间段新增及三类用户数 | app-user:read |
| GET | `/app-users/{id}` | 详情（含练题数 / 错题数 / 最近活跃） | app-user:read |
| PATCH | `/app-users/{id}` | 编辑运营备注/状态类字段 | app-user:write |
| POST | `/app-users/{id}/ban` | 封禁（Body: `{ reason }`） | app-user:ban |
| POST | `/app-users/{id}/unban` | 解封 | app-user:ban |
| GET | `/app-users/ai-policy` | 查看普通用户 AI 全局默认额度 | app-user:read + ai_setting:read + super_admin |
| PATCH | `/app-users/ai-policy` | 更新普通用户 AI 全局默认额度 | app-user:read + ai_setting:write + super_admin |
| GET | `/app-users/{id}/ai-policy` | 查看用户覆盖、全局默认、最终有效值和逐字段来源 | app-user:read + ai_setting:read + super_admin |
| PATCH | `/app-users/{id}/ai-policy` | 保存逐字段用户覆盖；`null` 表示继承默认，`-1` 表示该维度不限 | app-user:read + ai_setting:write + super_admin |
| PATCH | `/app-users/{id}/ai-policy/unlimited` | 将用户全部个人额度维度显式设为不限 | app-user:read + ai_setting:write + super_admin |
| DELETE | `/app-users/{id}/ai-policy` | 清空个人覆盖并恢复全局默认；保留递增版本和既有用量 | app-user:read + ai_setting:write + super_admin |

列表与详情返回 `user_type`、`registration_source`、`last_active_client`、`last_active_at` 及身份安全摘要 `identities[{provider,masked_subject,verified,created_at}]`。`user_type` 按身份集合实时计算；`registration_source` 与 `last_active_client` 为 `web`/`miniprogram` 或 `NULL`。类型筛选为互斥分类：双端用户只出现在 `both`，无身份用户只出现在“全部”。

`/app-users/summary` 必须携带 `created_from`、`created_to` UTC 边界；统计与列表采用相同的 `lifecycle_status != "merged"`、封禁状态、身份分类和有效管理员绑定口径。管理端使用这一聚合接口渲染目录计数与今日新增，避免为同一屏指标重复请求列表接口；静态 `/summary` 路由必须先于 `/{id}` 动态路由注册。

普通用户 AI 策略字段为重新生成冷却秒数、单题滚动 24 小时次数、账号滚动 24 小时次数、每日 Token、每月 Token 和普通用户 RPM。全局默认与用户覆盖均使用 `-1` 表示该维度不限；用户覆盖额外允许 `null` 表示继承默认。策略读写使用版本号做条件更新，静态 `/ai-policy` 路由必须先于 `/{id}` 动态路由注册。后台月度导题额度、并发、幂等、队列去重、超时和模型可用性等运行保护不因个人不限关闭。

恢复默认将全部覆盖字段设为 `null`，保留记录并递增版本号；不再删除后将版本归零。即使此前没有个人覆盖，恢复动作也创建一个继承默认的修订版本。旧页面的保存、设为不限和恢复请求继续按版本冲突返回 409。

### 3.4 后台管理员管理 `/admin-users`（C1）

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/admin-users` | 管理员列表 | admin-user:read |
| GET | `/admin-users/{id}` | 详情 | admin-user:read |
| POST | `/admin-users` | 创建（roleId 不能为 super_admin） | admin-user:create |
| PATCH | `/admin-users/{id}` | 更新（不可改自己的 role） | admin-user:update |
| DELETE | `/admin-users/{id}` | 停用（禁停用 super_admin / 自己） | admin-user:delete |
| POST | `/admin-users/{id}/force-logout` | 强制下线（更新 nbf） | admin-user:force-logout |
| POST | `/admin-users/{id}/reset-password` | 重置密码 | admin-user:reset-password |

### 3.5 角色管理 `/roles`

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/roles` | 角色列表 | role:read |
| GET | `/roles/{id}` | 角色详情（含权限） | role:read |
| POST | `/roles` | 创建角色（不可创建 super_admin） | role:write |
| PATCH | `/roles/{id}` | 更新角色信息（不含权限绑定） | role:write |
| PUT | `/roles/{id}/permissions` | 更新角色权限绑定 | role:write |
| DELETE | `/roles/{id}` | 删除角色（isSystem 不可删） | role:delete |

### 3.6 权限管理 `/permissions`

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/permissions` | 权限列表（含 category 分组） | permission:read |
| GET | `/permissions/by-category` | 按 category 分组 | permission:read |

### 3.7 题目管理 `/questions`

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/questions` | 列表（多维过滤；keyword 命中题干/解析/知识点名及别名） | question:read |
| GET | `/questions/{id}` | 详情 | question:read |
| GET | `/questions/{id}/versions` | 历史版本列表 | question:read |
| GET | `/questions/{id}/versions/{version}` | 某版本详情 | question:read |
| PATCH | `/questions/{id}` | 编辑（无实际字段变更不写版本/审计；知识点评关联表） | question:write |
| DELETE | `/questions/{id}` | 软删除（is_active=false） | question:delete |
| POST | `/questions/batch-delete` | 批量软删除（ids 上限 50） | question:delete |
| POST | `/questions/{id}/options` | 快捷添加选项（single_choice/multiple_choice） | question:write |
| POST | `/questions/{id}/images` | 上传/替换题干或选项图片（multipart） | question:write |
| DELETE | `/questions/{id}/images` | 删除题干或选项图片 | question:write |
| PATCH | `/questions/{id}/toggle-active` | 上下架（仅 approved 可激活；rejected 须走重审通过） | question:write |
| POST | `/questions/{id}/approve` | 已入库题目重审通过（仅 re_pending/rejected） | question:review |
| POST | `/questions/{id}/reject` | 已入库题目重审拒绝（仅 re_pending；reason 必填） | question:review |
| POST | `/questions/batch-approve` | 已入库题目批量重审通过（ids 上限 50；可选 reason） | question:batch_review |
| POST | `/questions/batch-reject` | 已入库题目批量重审拒绝（ids 上限 50；可选 reason，默认"批量重审拒绝"） | question:batch_review |
| POST | `/questions/{id}/rollback` | 回滚到指定版本并追加新版本 | question:write + question:review |
| POST | `/questions/embeddings/backfill` | 批量回填题目 embedding 向量 | question:write |
| GET | `/questions/embeddings/status` | 查看向量功能状态与 embedding 统计 | question:read |

> **首次导入审核不走 `/questions`**：pending import 审核全部在导入管理 `/imports`（§3.8，权限 `import:write`）。`/questions` 的 approve/reject/rollback 只处理已入库题目重审与版本回滚。

**`GET /questions` keyword 搜索（2026-08-09 同步）**：
- `keyword` 命中范围：`answer`、`analysis`、`raw_content` 模糊匹配，以及 `Question.id` 命中知识点的子查询。
- 知识点子查询：按 `question_knowledge_points` 关联 `knowledge_points`，命中 `knowledge_points.name ILIKE` 或 **`knowledge_points.aliases` JSON 数组逐元素匹配**（适配 `knowledge_points.aliases` 新增别名字段）。
- SQLite 用 `json_each`，PostgreSQL 用 `json_array_elements_text` 逐元素匹配，两端行为一致。

**`POST /questions/{id}/options`（2026-08-09 同步）**：
- Body：`{ "options": [{ "text": string, "key"?: string }, ...], "edit_reason"?: string }`，`options` 数量 1-26。
- 仅 `single_choice` / `multiple_choice` 题型支持。
- `key` 缺省时自动分配下一个空闲字母（A-Z）；显式 `key` 必为 `A-Z` 单字母。
- 选项合并大小写不敏感判重（历史小写 `key` 与自动大写字母视为同槽位），显式 key 冲突返回 422。
- 原有选项的富键（`semantic_role`、`is_question_image` 等）在合并时保留。

**`POST /questions/{id}/images`（上传/替换，2026-08-09 同步）**：
- multipart：`file`（图片，PNG/JPEG/WebP，最大 10MB，超出返回 413）、`target`、`replace_url`（可选，替换指定 URL）。
- `target` 取值：`stem` 或 `option:A`-`option:Z`（非法返回 400）。
- 图片流式写入临时文件 → 压缩（同 `compress_image`）→ 存入 question-assets 存储后端，`storage_key` 形如 `{question_id}/{uuid}.{png|webp|jpg}`，返回题目列表项。
- **先校验题目存在与权限，再上传**——非法请求不浪费对象存储往返。
- 题干图：在 `content.segments` 追加 `{type: "image", url, semantic_role: "content_image"}`（旧版 `{text,stem}` 内容自动升级为 segments）；`replace_url` 指定时替换匹配 segment。
- 选项图：将 `options[key]` 升级/追加 image segment（`semantic_role: "option_image"`），保留选项文本与既有富键。
- 写入 `question.update` 审计（severity=important）；替换后旧 URL 若不再被任何题目引用则由孤儿清理删除。

**`DELETE /questions/{id}/images`（删除，2026-08-09 同步）**：
- Body：`{ "target": string, "url": string, "edit_reason"?: string }`。
- 删除题干图：移除 `content.segments` 中匹配 URL 的 image segment。
- 删除选项图：移除 `options[key]` 中匹配的 URL 的 image segment；无剩余 image segment 且无其他富键时降级为平文本。

**图片孤儿清理**：删除/替换后调用 `AssetReferenceService` 扫描引用（含 `questions.content/image_url/options` 与 `question_imports`），`reference_count == 0` 才删文件。

### 3.8 导入管理 `/imports`

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/imports` | 导入批次列表 | import:read |
| GET | `/imports/{batchId}` | 批次详情（含题目分页） | import:read |
| GET | `/imports/pipelines` | 管线与批量图片处理任务的统一分页历史 | import:read |
| POST | `/imports/upload` | 上传文件创建导入管线（Excel/PDF/TXT/图片） | import:write |
| GET | `/imports/pipelines/{pipeline_id}` | 查询管线状态和质量报告 | import:read |
| GET | `/imports/pipelines/{pipeline_id}/stream` | SSE 推送 `status` 快照和 `done` 终态 | import:read |
| POST | `/imports/pipelines/{pipeline_id}/resume` | 重新上传原文件，恢复失败／暂停／中断管线 | import:write |
| POST | `/imports/batch-image/upload` | 创建批量图片任务 | import:write |
| GET | `/imports/batch-image/{job_id}` | 查询批量及逐图状态 | import:read |
| GET | `/imports/batch-image/{job_id}/stream` | SSE 推送批量图片的 `trace` 和 `done`，逐张结果以状态接口为准 | import:read |
| GET | `/imports/batch-image/{job_id}/ocr-text` | 下载批量任务的原始／清洗 OCR 文本，显式标记未缓存图片 | import:read |
| GET | `/imports/batch-image/items/{item_id}/ocr-text` | 下载单张图片已缓存的 OCR 文本，解析失败仍可下载 | import:read |
| POST | `/imports/batch-image/items/{item_id}/retry` | 重传单个失败条目的原图，保留成功条目 | import:write |
| GET | `/imports/review-queue` | 审核队列 | import:read |
| GET | `/imports/subject-options` | 科目选项 | import:read |
| GET | `/imports/questions/{importId}` | 导入题详情 | import:read |
| PUT | `/imports/questions/{importId}` | 修改导入题字段（含 status / review_note / parsed_*） | import:write |
| POST | `/imports/questions/{importId}/complete` | 单题 AI 补全（辅助，不绕过人工确认） | import:write |
| POST | `/imports/questions/batch-complete` | 批量 AI 补全（ids 上限 50） | import:write |
| POST | `/imports/{batchId}/answers/preview` | 答案串补录预览（解析答案串，不写入） | import:write |
| POST | `/imports/{batchId}/answers/apply` | 确认答案串预览结果并写入答案 | import:write |
| POST | `/imports/{batchId}/answers/image/preview` | 答案/解析图片预览（多图上传，mode=answer_only/answer_analysis） | import:write |
| POST | `/imports/{batchId}/answers/image/apply` | 确认图片预览结果并写入答案/解析 | import:write |
| POST | `/imports/questions/{importId}/approve` | 单题审核通过（审核即发布） | import:write |
| POST | `/imports/questions/{importId}/reject` | 单题审核拒绝 | import:write |
| POST | `/imports/{batchId}/approve` | 批次审核通过（逐题 Level 1 重复检测后发布） | import:write |
| POST | `/imports/{batchId}/approve-low-risk` | 仅通过 low risk 题目 | import:write |
| POST | `/imports/{batchId}/reject` | 批次审核拒绝 | import:write |
| POST | `/imports/{batchId}/publish` | 批次发布（写入正式 questions） | import:write |
| POST | `/imports/{batchId}/enrich` | 创建 AI 辅助处理任务（创建前检查全局 AI 开关与月度额度） | import:write |
| GET | `/imports/{batchId}/status` | 读取该批次最新 AI 任务进度（Redis/cache） | import:read |
| DELETE | `/imports/questions/{importId}` | 删除导入题 | import:write |
| DELETE | `/imports/{batchId}` | 删除整个批次 | import:write |
| POST | `/imports/questions-csv` | 导入题目导出 CSV，直接写入 `questions`（非 AI/OCR，不经 `question_imports` 审核） | import:write |

**批量图片幂等与文本下载（2026-11-18 补充）**：

- 上传 `request_id` 为可选的数据库幂等键，最多 64 字符；同键并发只有一个任务。文件 SHA-256、顺序、图片标识、科目、创建者、并发与识别选项参与指纹；新任务同键异参返回 409。旧式单图 batch/image 键使用相同校验；历史任务指纹为空时返回 409，明确无法确认完整输入，引导查询旧任务或使用新的导入标识，不将新文件静默丢弃。
- 重复响应 `duplicate=true` 返回原任务真实 `status`、`total` 和 `concurrency`。已确认受理（`execution_status=enqueued`）、已运行或终态不重新提交；尚未确认交接的 queued 且无 owner 的新任务可按相同键重传，使用原 task_id 幂等修复交接。已使用的 `batch_id/image_ids` 冲突返回 409；标识超长、空白或同请求图片 ID 重复返回 422。
- 队列明确拒绝与回执未确认分开处理。批量入队／补投及拒绝补偿受同一 DB 写锁串行化。Redis 连接／读取异常映射为 `redis_unavailable` 时，503 表示需要查询状态，不能推断任务未受理；服务端保留现有 owner，批量记录 `execution_status=enqueue_unknown`。曾不确定的任务不能因后续一次 queue_full 被关闭；批量原始上传可保留 request_id 重试。持续无法确认的普通管线／恢复请求仍需队列对账，本轮未新增自动 outbox 协议。
- 文本下载使用 `variant=raw|cleaned`（默认 cleaned），返回 UTF-8 `text/plain` 附件和 `Cache-Control: no-store`。批量按图片序号输出，包含 `cached: N/M`、来源文件名与状态；没有缓存的图片有明确占位。只读取 DB 已有 OCR 缓存，不重新调用 OCR 或 AI，不包含模型凭据、磁盘路径或人工审核结果。
- 任务／条目不存在返回 404；没有任何可导出文本返回 409；UTF-8 导出超过 10 MiB 返回 413，可逐张下载。此能力针对批量图片任务及条目，未增加普通 PDF／独立 pipeline 的文本导出或前端下载按钮。
- Schema 迁移为 `v20_batch_upload_idempotency`：增加 nullable 指纹与 request_id 唯一索引。迁移发现历史重复键会在 schema／数据修改前停止，不删除历史任务；部署执行须按既有备份与独立授权流程。

**批量答案补录端点（2026-07-12 起实现，管理端审核页已消费）**：
- preview → apply 两段式：preview 生成 `preview_token`（15 分钟 TTL）与 `operation_id`（1 小时幂等），apply 凭 token 确认后写入。
- 审计动作：答案串补录写 `import.batch_answer_fill`，图片补录写 `import.batch_answer_image_fill`。
- 前端消费：`admin-frontend/src/app/(admin)/imports/review/hooks/use-review-batch-answer-mutations.ts`、`use-review-image-answer-mutations.ts`。

**查询参数（Phase 4 实现，2026-05-29）**：
- `GET /imports`：`page`（默认 1，≥1）、`page_size`（默认 20，1-100）、`status`、`source_type`、`keyword`、`batch_id`（精确匹配）。
- `GET /imports/{batchId}`：`page`（默认 1，≥1）、`page_size`（默认 20，1-100）、`status`。
- `GET /imports/pipelines`：`page`、`page_size`、`status`、`source_type`、`sort_by`、`keyword`；只读取任务，不因零题或失败而排除。

**响应字段（摘要）**：
- 批次列表 item：`batch_id`、`source_type`、`source_file`、`total_count`、`pending_count`、`approved_count`、`rejected_count`、`published_count`、`ai_count`、`created_at`、`updated_at`。
- 批次详情 item：包含 `raw_data`、`parsed_content`、`parsed_options`、`parsed_answer`、`parsed_analysis`、`status`、`review_note`、`question_id`、`reject_reason`、`reviewed_by`、`reviewed_at`、`question_hash`、`duplicate_status`、`duplicate_of_question_id`、`duplicate_of_import_id`、`ai_generated`、`ai_source`、`ai_confidence`、`ai_metadata`、`ai_reviewed_at`、`ai_answer_flag` 等导入、重复检测与 AI 辅助字段。
- enrich 响应：`{ task_id, batch_id, status, created_at }`，其中 `status` 初始为 `pending`。
- status 响应：`{ task_id, batch_id, status, created_at, updated_at, total_count, processed_count, error_message }`。
- 批次详情同时返回 `page`、`page_size`、`total`、`total_pages`，供内容查看独立分页。
- 处理任务 item 保留 `pipeline_id`，增加 `run_type: pipeline | batch_image`、`batch_id`、`batch_ids`、`question_count`；批量任务还返回 `job_id`、`total_images`。没有唯一批次关联时 `batch_id` 为 `null`，不得以任务 ID 猜批次 ID。

**手动重传（2026-11-18）**：

- 两个恢复接口都接收 multipart `file`；沿用原任务 ID 和原参数，核对文件类型、大小与已保存的 SHA-256。批量接口每次只重传一个失败条目，同一任务通过数据库状态与执行 fencing 防止重复抢占。
- `resume` 可选参数为 `enable_ai_repair`、`enable_ocr_correction`、`confidence_threshold`、`image_fast_mode`、`subject`、`subject_id`；不传时保留原上下文／checkpoint 的设置。前端常规重试只发送原文件。
- 恢复上下文在现有 cache 中保存 7 天，旧任务可回退读取原队列 payload；若上下文不足，返回 `409 / IMPORT_RECOVERY_CONTEXT_EXPIRED`，前端引导新建导入，避免猜测原参数。内存 cache 不提供重启持久性保证。
- 不匹配的原文件返回 `400 / IMPORT_SOURCE_MISMATCH`；状态冲突返回 409，队列拒绝返回 503 并恢复可重试状态。公开错误码用于中文提示，内部异常细节不直接作为主要提示。
- 单图重传成功受理返回 `{job_id,item_id,status:"queued",review_batch_id,question_count,error_message}`。受理不代表 OCR 成功，继续使用状态／SSE 查询结果；成功图片和既有审核结果不重新提交。

**状态码与副作用**：
- `404`：批次不存在，或该批次没有可查询的 AI 任务状态。
- `422`：请求参数或业务规则不满足。
- `POST /imports/{batchId}/enrich` 写入 `admin:ai:task:{taskId}` 与 `admin:ai:batch:{batchId}:task`，TTL 当前为 86400 秒，并写入 `import.enrich` 审计日志；创建前受 AI 设置服务的全局开关与月度额度拦截。
- `POST /imports/{batchId}/approve` / `POST /imports/questions/{importId}/approve`（审核即发布）时逐题走 Level 1 完全重复检测；若 `subject_id + question_hash` 命中正式题库重复题，则将该导入题置为 `published` 并挂到已发布题目 `question_id`，不重复创建；发布失败回滚为 `pending` 留在审核队列。

**`/imports/{batchId}/enrich` 约束**：
- 当前实现仍通过后台任务状态承载 AI 辅助处理；不得直接调用小程序端 API。
- 不得直接调用小程序端 API；如需复用 AI/OCR 逻辑，必须先确认 service/worker 边界。
- AI/OCR 结果只能作为辅助任务状态或待确认字段，AI 失败只更新任务为 `failed`，不得影响 `question_imports` 人工确认流程。
- 不得绕过 `question_imports + 人工确认` 直接写入 `questions`。

**`POST /imports/questions-csv`（2026-09-13）**：

- 仅接受 `.csv`，否则 415。
- 权限 `import:write`。成功响应：`total_rows`、`inserted_count`、`skipped_count`、`first_question_id`、`last_question_id`。
- 文件过大：413，`error.code=QUESTION_CSV_TOO_LARGE`。行级校验失败：400，`error.code=QUESTION_CSV_VALIDATION_ERROR`，`detail` 为可展示的行/字段说明（该接口不走全局 detail 脱敏）。
- 这是题库导出 CSV 的回灌，不是把 AI/OCR 结果直接入库。

### 3.9 科目管理 `/subjects`

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/subjects` | 科目树 | subject:read |
| GET | `/subjects/{id}` | 科目详情 | subject:read |
| POST | `/subjects` | 创建科目 | subject:write |
| PATCH | `/subjects/{id}` | 编辑科目 | subject:write |
| DELETE | `/subjects/{id}` | 删除（有子科目或有题目引用时返回 422） | subject:delete |

**查询参数与请求体（Phase 4 实现，2026-05-29）**：
- `GET /subjects`：`include_inactive`（默认 `false`），返回树形 `items`。
- `POST /subjects` Body：`{ code, name, parent_id?, sort_order=0, is_active=true }`。
- `PATCH /subjects/{id}` Body：`{ code?, name?, parent_id?, sort_order?, is_active? }`，至少提供一个字段。

**响应字段**：`id`、`parent_id`、`code`、`name`、`level`、`path`、`sort_order`、`is_active`、`created_at`、`updated_at`；树节点额外包含 `children`。

**状态码与副作用**：
- `404`：科目不存在。
- `409`：`code` 冲突。
- `422`：层级超过 3、移动到自身/子孙节点、删除存在子科目或已有题目引用的科目等业务规则失败。
- 创建/更新/删除会写入 `subject.create` / `subject.update` / `subject.delete` 审计日志；`path` 当前按科目 `code` 拼接并在移动/改 code 时同步子树。

### 3.10 审计日志 `/audit-logs`（Phase 5 实现，2026-05-29）

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/audit-logs` | 列表（多维过滤） | audit:read |
| GET | `/audit-logs/{id}` | 详情（含 detail JSON） | audit:read |

**查询参数**：
- `page`（默认 1，≥1）
- `pageSize`（默认 20，1-100，查询别名 `pageSize`）
- `operatorId`
- `action`（支持 `*` 通配，内部转 `LIKE`）
- `resourceType`
- `resourceId`
- `severity`：`critical|important|normal|low`
- `status`：`success|failed`
- `from` / `to`（ISO datetime）

**响应字段**：
- 列表 item：`id`、`operator_id`、`operator_name`、`action`、`resource_type`、`resource_id`、`severity`、`status`、`ip`、`created_at`
- 详情 item：在列表字段基础上增加 `detail`、`user_agent`、`error_message`

**约束**：
- 默认仅查询近 183 天；未传 `from` 时从 `to`（默认当前时间）向前回溯 183 天
- 查询跨度超过 1 年返回 422
- `from > to` 返回 422

### 3.11 统计 `/dashboard`（Phase 5 实现，2026-05-29）

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/dashboard/overview` | 总览统计 | dashboard:read |
| GET | `/dashboard/daily` | 每日图表数据 | dashboard:read |
| GET | `/dashboard/questions-stats` | 题库分布 | dashboard:read |
| GET | `/dashboard/ai-stats` | 工作台基础 AI 摘要与趋势 | dashboard:read |

**`/dashboard/overview` 响应字段**：
- `users_total`
- `users_new_today`
- `questions_total`
- `questions_pending_review`
- `questions_approved`
- `imports_total`
- `imports_pending`
- `audit_critical_today`
- `cache`（当前缓存运行指标，来自 `app.core.cache.get_stats()`）

**`/dashboard/daily` 查询参数**：
- `from` / `to`（date）
- 默认近 7 天；跨度超过 1 年返回 422；`from > to` 返回 422

**`/dashboard/daily` 响应字段**：
- `date`
- `users_new`
- `questions_new`
- `imports_new`
- `audits_total`

**`/dashboard/questions-stats` 响应字段**：
- `by_subject`
- `by_review_status`
- `by_difficulty`
- 每个分组项结构为 `{ "name": string, "count": number }`

**实现备注**：
- `overview` 使用按上海日期分键的 `admin:dashboard:overview:{YYYY-MM-DD}` 与 `...:{date}:lock` 10 秒防穿透锁，Redis 不可用时直接查 DB；`daily` 使用 `admin:stats:daily:v2:{from}:{to}`，题目分布使用 `admin:dashboard:question-stats:v1`（120 秒），`refresh=true` 跳过读取并重算
- 当前实现为请求触发缓存 + 锁，不依赖 BullMQ 主动刷新

### 3.12 AI 解析设置 `/ai-settings`（Phase 7 实现，2026-05-30）

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/ai-settings` | 查看后台导题与补全控制 | ai_setting:read + super_admin |
| PATCH | `/ai-settings` | 更新后台 AI 开关或月度调用额度 | ai_setting:write + super_admin |
| GET | `/ai-settings/usage` | 查看当前或指定月份后台 AI 用量 | ai_setting:read + super_admin |
| GET | `/ai-settings/stats` | AI 运行汇总与每日趋势 | ai_setting:read + super_admin |

**查询参数**：
- `GET /ai-settings/usage`：`yearMonth`（可选，格式 `YYYY-MM`；不传时返回当前月）。

**设置字段（摘要）**：
- `ai_parse_enabled`：全局 AI 解析开关。
- `monthly_call_limit`：月度全局 API 调用额度；`0` 表示不限。
- `current_usage`：当前月用量快照。
- `remaining_calls`：剩余调用次数；不限额度时为 `null`。
- `updated_at`、`updated_by`：最近更新时间与操作者。

**用量字段（摘要）**：
- `year_month`、`call_count`、`limit_snapshot`、`created_at`、`updated_at`。

**AI 运行统计（2026-11-17）**：

- `/ai-settings/stats` 与 `/dashboard/ai-stats` 共用 `AdminAIStatsResponse`，`days` 范围为 1–90、默认 7。
- 响应包含 `today_calls`、`monthly_calls`、`success_rate`、`avg_latency_ms`、`total_tokens`、`model_name` 和 `daily_trends`。服务端返回精确 Token 整数，K/M/B 属于前端展示格式。
- 设置统计的质量、耗时、Token 与模型为上海时区本月汇总；工作台基础摘要的这四项为请求的近 `days` 日。两端点的 `today_calls`、`monthly_calls` 继续分别代表当日、本月，`daily_trends` 代表近 `days` 日，日期为 `MM/DD`。
- `model_name: string | null` 取汇总窗口内 `AiGenerationLog.model` 与 `AiChat.model` 合并后的最多调用名称，去掉首尾空格，同次数按名称排序。没有调用、最多调用名称缺失或为历史占位符 `openai-compatible` 时返回 `null`；不以当前默认模型填补历史记录。
- `estimated_cost` 已移除，固定的输入/输出占比与单价公式不再执行；这不是账单接口，无数据库 schema 变化。前端允许 `model_name` 缺失的旧响应，显示未知。

**执行边界（2026-11-23）**：
- 设置栏目只控制后台导题、补全及现有富化准入，不控制普通用户错题复盘、学习问答等额度；普通用户默认与个人覆盖统一在 `/app-users` 管理。
- 全局关闭时所有管理员均被拦截；`super_admin` 不绕过全局关闭。
- 月度额度超限时普通管理员被拦截；`super_admin` 仅绕过额度限制，实际调用仍计量。
- `GET /ai-settings`、`GET /ai-settings/usage` 在首次访问时不再隐式创建数据库记录；写入路径使用幂等 upsert 处理首次创建。
- 月度 `call_count` 只统计到达共享模型调用边界、即将发起外部模型请求的受控后台调用。缓存命中、纯规则处理、调用前拒绝不计数；兼容参数重试等产生的新外部调用按尝试计数。
- `limit_snapshot` 是该月用量行创建时的额度快照，“当前生效限额”独立取 `admin_ai_settings.monthly_call_limit`。月度计数链路启用前的历史调用没有补账，不能把历史零值解释为完整总量。

### 3.13 AI 模型配置 `/ai-models`（2026-06-10 新增）

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/ai-models` | 获取模型列表（不含 api_key，含 `api_configured: bool`） | ai_setting:read |
| PATCH | `/ai-models/{id}` | 更新模型字段（is_enabled / is_default / api_key / api_base_url） | ai_setting:write |

**GET `/ai-models` 响应字段（摘要）**：
- `id`、`name`、`display_name`、`provider`、`api_base_url`、`api_configured`（布尔，表示是否已配置 API key）、`is_enabled`、`is_default`、`sort_order`、`created_at`、`updated_at`。

**PATCH `/ai-models/{id}` 行为**：
- `api_key="****"` 时视为不修改（保留原值）。
- 传入非掩码 api_key 时使用 Fernet 加密存储（依赖环境变量 `AI_CONFIG_ENCRYPT_KEY`；未配置时以明文存储并记录警告）。
- 设为 `is_default=true` 时自动清除其他模型的 default 标志。
- 更新模型名称、Provider、API Key、Base URL、能力、启用/默认状态等会影响错题 AI
  路由的字段后，服务端立即强制重新探测该已保存模型；探测结果写入按配置 ID 与配置
  指纹隔离的共享健康状态。
- 保存事务先提交，再以 best-effort 方式发起探测；查询或共享健康存储异常会记录
  warning，不将已经成功的保存响应改成失败，也不会据此解除禁用。
- 写入审计日志 `action=ai_model_config.update, severity=normal`。

**POST `/ai-models/test-connection` 与错题 AI 的关系**：
- 请求携带 `model_id`，且 Base URL、API Key、模型名、Provider、`features` 与已保存
  配置完全一致时，测试结果同时更新错题 AI 共享健康状态。
- 带 `model_id` 的请求省略 API Key 或传入掩码时，服务端使用该已保存模型的凭据；
  只有解析后的完整配置匹配才更新共享健康。未保存的表单修改或参数不一致的测试
  只返回诊断结果，不解锁小程序的错题 AI 分析与 AI 老师。
- 只有测试通过才解除禁用；额度不足、鉴权/权限失败和模型不存在会保持禁用并进入
  5 分钟冷却。
- 服务端测试连接与错题分析共用同一条候选模型解析链；测试请求必须匹配已保存配置，
  避免管理员测试结果与用户实际模型路由不一致。小程序可用性查询在探测中返回
  `status=checking`；Admin 测试连接会等待探测完成，超过约 60 秒按超时处理，
  `latency_ms` 记录实际耗时。

**Seed 默认模型**：
| name | display_name | provider |
|------|-------------|----------|
| deepseek-v4-flash | DeepSeek V4 Flash | deepseek |
| gpt-4o | GPT-4o | openai |
| claude-3.5-sonnet | Claude 3.5 Sonnet | anthropic |

### 3.14 AI 配置键值对 `/ai-configs`（2026-06-10 新增）

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/ai-configs` | 获取全部配置键值，返回扁平 JSON | ai_setting:read |
| PATCH | `/ai-configs` | 部分更新配置项 | ai_setting:write |

**GET `/ai-configs` 响应**：
```json
{
  "configs": {
    "ocr_correction_prompt": "你是 OCR 文本纠错助手...",
    "ocr_strategy_math_formula": true,
    "completion_prompt": "你是考研题目补全助手...",
    "completion_auto_stem": true
  }
}
```
值会自动转换为 bool / int / str 类型。

**PATCH `/ai-configs` 请求体**：
```json
{
  "configs": {
    "ocr_strategy_digit_letter": false,
    "ocr_correction_prompt": "新的 prompt 内容..."
  }
}
```

**约束**：
- 不存在的 config_key 静默忽略（仅更新 `_DEFAULT_CONFIGS` 中定义的 20 个 key）。键可写不等于每项都被运行时消费；当前 OCR 侧生效边界见 [OCR 使用说明](../architecture/OCR_USAGE.md#51-ocr-纠错相关配置)。
- `ocr_correction_prompt` 和 `completion_prompt` 字段 max_length=5000，超长返回 422。
- 写入审计日志 `action=ai_config.update, severity=normal`。

**Seed 默认 config_key 清单（20 个）**：
```
ocr_correction_prompt, ocr_strategy_math_formula, ocr_strategy_punctuation,
ocr_strategy_digit_letter, ocr_strategy_space_newline, ocr_structure_question_type,
ocr_structure_options, ocr_structure_answer, ocr_structure_analysis,
ocr_filter_max_chars, ocr_filter_max_tokens, ocr_filter_sensitive,
ocr_fix_model, ocr_fix_strategy,
completion_prompt, completion_auto_stem, completion_auto_options,
completion_auto_answer_reasoning, completion_auto_knowledge_tags,
completion_repair_structure
```

### 3.15 公式卡 `/formulas`（2026-08-10 同步）

> 权限前缀使用连字符：`formula:read` / `formula:create` / `formula:update` / `formula:delete` / `formula:review` / `formula:import` / `formula-category:read` / `formula-category:write`。

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/formulas` | 公式卡列表（status / category_id / q / library_type 过滤，分页） | formula:read |
| GET | `/formulas/tags` | 公式标签列表（只读） | formula:read |
| GET | `/formulas/{card_id}` | 公式卡详情 | formula:read |
| POST | `/formulas` | 创建公式卡（status=draft，version=1，写 v1 快照） | formula:create |
| PUT | `/formulas/{card_id}` | 更新公式卡（内容变更重置 draft，写新版本快照） | formula:update |
| DELETE | `/formulas/{card_id}` | 软删除（published 需先下架；写删除快照） | formula:delete |
| POST | `/formulas/{card_id}/review` | 状态机操作（approve/reject/publish/offline/restore） | formula:review |
| POST | `/formulas/batch-review` | 批量状态机操作 | formula:review |
| GET | `/formulas/{card_id}/versions` | 版本历史列表 | formula:read |
| POST | `/formulas/{card_id}/check-duplicate` | 重复检测（同 category + 同 content_hash） | formula:read |
| POST | `/formulas/validate-latex` | 服务端 LaTeX 校验（危险命令 / 括号配平） | formula:read |
| GET | `/formulas/import-jobs` | 导入任务列表 | formula:import |
| GET | `/formulas/import-jobs/{job_id}` | 导入任务详情 | formula:import |
| GET | `/formulas/import-jobs/{job_id}/items` | 导入项分页（review_status 过滤） | formula:import |
| PUT | `/formulas/import-items/{item_id}/review` | 审核导入项 | formula:import |
| GET | `/formulas/{card_id}/graph-assets` | 图资产列表 + effective | formula:read |
| PUT | `/formulas/{card_id}/graph-assets/{asset_id}/metadata` | 更新图资产 alt_text / description | formula:update |
| POST | `/formulas/{card_id}/graph-assets/upload` | 上传/替换图资产（pure_formula 拒绝） | formula:update |
| DELETE | `/formulas/{card_id}/graph-assets/{source_type}` | 删除图资产（uploaded/template） | formula:update |
| POST | `/formulas/{card_id}/graph/preview` | 生成预览图（graph_status=draft） | formula:update |
| POST | `/formulas/{card_id}/graph/confirm` | 确认预览为正式资产（preview_token + card_version 乐观锁） | formula:update |
| POST | `/formulas/{card_id}/graph/regenerate` | 重新生成并替换正式资产 | formula:update |
| DELETE | `/formulas/{card_id}/graph/generated` | 仅删生成资产（保留手动上传） | formula:update |
| POST | `/formulas/graphs/generate-missing` | 批量补生成缺失图（返回 job_id 轮询） | formula:update |
| GET | `/formulas/graphs/generate-missing/{job_id}` | 批量补生成任务状态 | formula:read |
| GET | `/formulas/categories` | 分类树 | formula-category:read |
| POST | `/formulas/categories` | 创建分类 | formula-category:write |
| PUT | `/formulas/categories/{category_id}` | 更新分类 | formula-category:write |

**`PUT /formulas/{card_id}` 版本号与审计链（2026-08-09 同步，b0190943）**：
- 问题：`card.version` 可能滞后于审计链——publish 动作会在 `card.version + 1` 处写快照但**不递增列值**，导致按 `card.version + 1` 直接取号可能与 `uq_formula_card_versions_card_version` 唯一约束冲突。
- 修复：
  1. `SELECT ... FOR UPDATE` 行锁该卡片，串行化同一卡片的并发编辑，消除 select max→+1 的 TOCTOU 竞态。
  2. 从 `formula_card_versions` 取 `MAX(version)` 推导新版本号：`next_version = max(card.version, max_ver) + 1`。
  3. 写 `FormulaCardVersion`（action=update）与审计 `formula.update` 在同一事务内。
- 内容字段（formula_blocks）变更时重算 `content_hash`（SHA-256）。
- 状态为 `approved` / `rejected` 的卡片内容更新后重置为 `draft`。

### 3.16 408 考试 `/exams`（2026-09-23 同步）

前缀 `/api/admin/v1/exams`。试卷类型 `past_exam_choice` / `mock_choice`，状态 `draft` / `published` / `archived`。列表默认排除 `deleted_at` 非空的试卷。数字 `paper_id` 与 `public_id`（32 位 hex）各有一套等价路径。

| 方法 | 路径 | 描述 | 权限 |
|------|------|------|------|
| GET | `/exams/papers` | 列表。查询 `status`、`paper_type`、`year`（2000–2100） | question:read |
| POST | `/exams/papers` | 创建草稿 | question:write |
| GET | `/exams/papers/{paper_id}` | 详情 | question:read |
| GET | `/exams/papers/public/{public_id}` | 按 public_id 取详情 | question:read |
| GET | `/exams/past-exam-candidates` | 某年真题候选题。查询 `year` 必填 | question:read |
| PATCH | `/exams/papers/{paper_id}` | 更新元数据 | 角色 `admin` 或 `super_admin` |
| PATCH | `/exams/papers/public/{public_id}` | 按 public_id 更新元数据 | 角色 `admin` 或 `super_admin` |
| DELETE | `/exams/papers/{paper_id}` | 软删除 | 角色 `admin` 或 `super_admin` |
| DELETE | `/exams/papers/public/{public_id}` | 按 public_id 软删除 | 角色 `admin` 或 `super_admin` |
| PUT | `/exams/papers/{paper_id}/items` | 整卷替换题目 | question:write |
| PUT | `/exams/papers/public/{public_id}/items` | 按 public_id 替换题目 | question:write |
| POST | `/exams/papers/{paper_id}/items/quick-fill-past-exam` | 按年份候选快速组真题 | question:write |
| POST | `/exams/papers/public/{public_id}/items/quick-fill-past-exam` | 同上，public_id | question:write |
| POST | `/exams/papers/{paper_id}/items/refresh-past-exam` | 按当前题库刷新真题题目 | question:write |
| POST | `/exams/papers/public/{public_id}/items/refresh-past-exam` | 同上，public_id | question:write |
| DELETE | `/exams/papers/{paper_id}/items` | 清空题目 | question:write |
| DELETE | `/exams/papers/public/{public_id}/items` | 按 public_id 清空题目 | question:write |
| POST | `/exams/papers/{paper_id}/publish` | 发布 | question:write |
| POST | `/exams/papers/public/{public_id}/publish` | 按 public_id 发布 | question:write |
| POST | `/exams/papers/{paper_id}/restore` | 从归档恢复 | question:write |
| POST | `/exams/papers/public/{public_id}/restore` | 按 public_id 恢复 | question:write |
| POST | `/exams/papers/{paper_id}/archive` | 归档 | question:write |
| POST | `/exams/papers/public/{public_id}/archive` | 按 public_id 归档 | question:write |

规则：

- 软删除写 `deleted_at`，`is_active=false`，若当前不是 `archived` 则改为 `archived`。作答记录与审计保留。响应 `{status:"ok", public_id}`。审计动作 `exam.paper.delete`，严重级别 `critical`。
- 同一年未删除的真题：发布时不能已有另一份 `published`；从归档恢复时不能已有另一份 `draft` 或 `published`。
- 真题选择题必须正好 40 道 `single_choice`，每题 2 分。题号区间：数据结构 1–10、组成原理 11–22、操作系统 23–32、计算机网络 33–40。模拟卷最多 40 道，同样只允许 `single_choice`。
- 换题与状态动作的失败不走全局 detail 脱敏。换题校验失败时 `error.code` 为 `EXAM_PAPER_ITEMS_INVALID`（或 `EXAM_PAPER_NOT_FOUND` / `EXAM_PAPER_STATE_ERROR`）。状态动作失败时为 `EXAM_PAPER_ACTION_INVALID` 或上述 not-found / state 码。HTTP 仍是 404 / 409 / 422。

---

### 3.17 通知管理 `/notifications`（2026-12-28 同步）

- 查看历史/详情需要 `notification:read`；收件人搜索、预览、图片上传、立即/定时发布、编辑、删除与撤回需要 `notification:send`。
- 发送方式为 `station` / `email` / `both`，迁移为 `v35_station_notifications` 至 `v38_notification_channels`；完整端点、响应和邮件投递语义见[通知中心](../backend/notifications.md)。

## 四、统一响应结构（I8 修订：Stripe 风格）

**核心原则**：
- HTTP 状态码精确表达 HTTP 错误（200/400/401/403/404/422/429/500）
- 业务异常使用 HTTP 状态码 + 错误对象表达
- **不再混用业务 code**

### 成功响应（HTTP 200）

```json
{
  "data": { ... },
  "meta": {
    "requestId": "req_a1b2c3",
    "timestamp": "2026-05-26T10:00:00.000Z"
  }
}
```

### 分页列表响应（HTTP 200）

```json
{
  "data": {
    "items": [ ... ],
    "pagination": {
      "page": 1,
      "pageSize": 20,
      "total": 150,
      "totalPages": 8,
      "hasNext": true,
      "hasPrev": false
    }
  },
  "meta": { ... }
}
```

### 错误响应（HTTP 4xx / 5xx）

```json
{
  "error": {
    "type": "permission_denied",
    "message": "没有权限执行此操作（缺少 import:write）",
    "hint": "请联系超级管理员授权",
    "field": "permission"
  },
  "meta": {
    "requestId": "req_a1b2c3",
    "timestamp": "2026-05-26T10:00:00.000Z"
  }
}
```

---

## 五、HTTP 状态码与 error.type 映射

| HTTP | error.type | 含义 |
|------|------------|------|
| 200 | — | 成功 |
| 400 | `invalid_request` | 参数格式错误 / 类型错误 |
| 400 | `validation_failed` | 业务参数校验失败（同时返回 field） |
| 401 | `unauthorized` | 未登录 / token 无效 |
| 401 | `token_expired` | token 已过期 |
| 401 | `token_revoked` | token 已吊销（黑名单 / nbf） |
| 403 | `permission_denied` | 无权限 / 角色不足 |
| 403 | `resource_protected` | 系统资源不可操作（如删除 super_admin） |
| 404 | `not_found` | 资源不存在 |
| 409 | `conflict` | 资源冲突（如用户名重复） |
| 422 | `business_rule_violation` | 业务规则不允许（如有题目的科目不可删） |
| 429 | `rate_limit_exceeded` | 请求频率超限 |
| 500 | `internal_error` | 服务器错误 |
| 503 | `service_unavailable` | 第三方/依赖服务不可用 |

**校验失败响应示例**（field 标注）：
```json
{
  "error": {
    "type": "validation_failed",
    "message": "pageSize 必须 ≤ 100",
    "field": "pageSize"
  }
}
```

---

## 六、分页规范

### 请求参数

```
GET /v1/questions?page=1&pageSize=20&subject=math&status=pending
                 &sortBy=createdAt&sortOrder=desc
```

| 参数 | 类型 | 默认值 | 限制 |
|------|------|--------|------|
| page | number | 1 | ≥ 1 |
| pageSize | number | 20 | 1 ≤ x ≤ 100 |
| sortBy | string | createdAt | 白名单字段 |
| sortOrder | asc \| desc | desc | — |

### 过滤参数（各资源自定义）

题目列表过滤：
```
subject=408_ds&status=pending&questionType=choice
&keyword=操作系统&year=2023&importBatchId=batch_001
```

**题目列表实际查询参数（2026-08-10 同步，与代码一致）**：
- `GET /questions`：`page`、`page_size`、`subject_id`、`review_status`、`is_active`、`question_type`、`keyword`、`year`、`import_batch_id`。
- `keyword` 命中题干（raw_content/answer/analysis）与知识点名及别名（见 3.7）。
- 排序固定为 `updated_at DESC, id DESC`。

普通用户列表过滤：
```
keyword=张三&user_type=web&is_banned=false
&created_from=2026-01-01&created_to=2026-05-26
```

审计日志过滤：
```
operatorId=1&action=question.*&severity=critical
&from=2026-05-01&to=2026-05-26&status=success
```

**时间过滤跨度上限**：
- 一般列表：1 年
- 审计日志：1 年（超过返回 422）

---

## 七、批量操作规范（I3 修订）

> 2026-10-24 同步：题目批量接口包括 `POST /questions/batch-delete`（question:delete）与 `POST /questions/batch-approve` / `batch-reject`（question:batch_review，仅已入库重审）。首次导入审核仍走 `/imports/{batchId}/approve|reject|publish`；`/imports/questions/batch-complete` 是 AI 补全，不是审核。

```
POST /v1/questions/batch-delete
权限：question:delete
Body: { "ids": [1, 2, 3, ...] }  // 上限 50

响应：
{
  "data": {
    "successIds": [1, 2, 3, ...],
    "failedItems": [
      { "id": 12, "error": "题目不存在" },
      { "id": 23, "error": "状态不允许" }
    ]
  }
}
```

**规则**：
- 每条独立事务处理（默认）
- 单条失败不影响其他
- 整体写一条 audit_log（severity: critical）
- 支持 `Idempotency-Key` Header；Redis key 为 `admin:idempotency:{userId}:{key}`，TTL 10min
- Redis 不可用时，关键批量写接口返回 503，避免重复提交导致不一致

---

## 八、API 版本演进规范

- 当前版本：v1
- 不兼容变更必须发布 v2
- v1 至少维护 6 个月并行（与 v2 并存）
- 删除字段 → v2 之前先标记 `deprecated`（响应中包含 `deprecation` warning header）
- **同一版本内**不允许破坏性变更（仅追加字段）

---

## 九、CORS 与安全 Header

```
Access-Control-Allow-Origin: <配置中的 allowlist>
Access-Control-Allow-Credentials: true
Strict-Transport-Security: max-age=31536000
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Content-Security-Policy: default-src 'self'
```

**禁止**：
- 使用 `Access-Control-Allow-Origin: *`
- 在响应中泄露内部错误 stack trace（生产环境）
- 通过 GET 请求传敏感数据

---

## 十、不变式（Invariants）

1. 所有业务响应通过 FastAPI response helper 统一包装，**禁止**裸 JSON（health 探针例外）
2. 所有异常通过 FastAPI exception handler 统一处理，**禁止**手动 `return { error: ... }`
3. pageSize > 100 → 422
4. 批量操作 ids.length > 50 → 422
5. 任何 GET 接口不修改服务端状态
6. 任何 POST/PUT/PATCH/DELETE 必须对应 audit_log 记录（按 severity 分级）
7. 除 3.1.1 的共享只读白名单外，JWT type ≠ "admin" → 401

---

## Admin 知识图谱章节标记（2026-11-19）

`GET /knowledge/graph` 的 `nodes[]` 提供完整科目层级元数据，计算先于关系筛选、搜索、中心节点 BFS 与节点上限截取；总览热门主题和颜色补位不参与章节身份判定。复用 `knowledge_outline` 的确定性 parent 优先级与环拒绝策略，保留科目总节点参与父级判定，但其本身不归入章节；以活动考纲快照编号／排序及自然章节顺序呈现。

| 字段 | 含义 |
| --- | --- |
| `is_chapter_root` | 一级章节布尔标记，用于两档节点尺寸；科目总节点的直接章节即使无子节点也保留身份，否则使用有下级的根节点或带正式章节编号的根节点，独立散点不提升为章节 |
| `chapter_id` | 完整层级中的所属一级章节 ID；科目总节点／无章节归属的散点为 `null` |
| `chapter_order` | 同科目完整章节的从零开始排序；同章节的所有后代一致，无章节归属为 `null`，局部图不重新编号 |

`chapter_id` 用于章内／章间连线目标距离分类，`chapter_order` 用于从左到右的柔和布局引导。无 schema 迁移或权限变更；旧客户端可忽略新增字段，新客户端在旧服务缺少元数据时保留基础距离，不按颜色组臆测章节。

## 相关链接

- [[docs/admin/ADMIN_ARCHITECTURE.md|ADMIN_ARCHITECTURE]] — 管理端架构
- [[docs/admin/DB_SCHEMA_ADMIN.md|DB_SCHEMA_ADMIN]] — 管理端数据模型
- [[docs/admin/RBAC_RULES.md|RBAC_RULES]] — RBAC 与身份域
- [[docs/admin/AUDIT_LOG.md|AUDIT_LOG]] — 审计记录


## 2026-11-17：Admin 目录与覆盖报告的只读层级字段

现有 `GET /api/admin/v1/knowledge/syllabus/versions/{version_id}/catalog` 的 items，以及 `GET /api/admin/v1/coverage/report` 的 items，附加下列字段。现有查询参数、权限、写入协议与统计口径保持。

| 字段 | 类型/缺省 | 含义 |
| --- | --- | --- |
| parent_knowledge_point_id | int / null | 规范图谱选定的父知识点 |
| chapter_id | int / null | 根章节知识点 ID；孤立点不伪造章节 |
| chapter_name | string / null | 根章节展示名，保留已有导入节号 |
| outline_path | string[] / [] | 章节到当前节点的完整展示路径 |
| outline_depth | int / 0 | 当前节点相对根章节的层级 |
| outline_order | int / 0 | 按科目和自然章节顺序的遍历序号 |

目录展示使用规范知识点当前名称；覆盖报告中在成员有冻结快照时优先使用该快照名称。父子关系来自当前有效 parent 图谱，未引入按版本冻结图谱的新协议。两个接口复用同一只读投影；循环、跨科目边及缺失端点不会造成丢行或无限递归。未分类数据继续返回并由前端明确标注。该变更不需要数据库迁移。


### 规范知识点标签管理（2026-11-18）

Admin 前缀 `/api/admin/v1/knowledge/syllabus` 下新增以下 `knowledge:write` 接口，写入复用 Admin 审计。这里只维护规范 `knowledge_points`，不重写已保存的 `syllabus_knowledge_points` 快照。无需数据库迁移。

| 方法与相对路径 | 请求 | 行为 |
| --- | --- | --- |
| `POST /catalog/knowledge-points` | `subject_id`, `name`, 可选 `parent_knowledge_point_id`, `description`, `difficulty_level` (1–5) | 创建 408 核心科目标签，可添加同科目且启用的父标签 |
| `PATCH /catalog/knowledge-points/{id}` | 至少一个：`name`, `description`, `difficulty_level`, `is_active` | 只修改显式提交的规范字段；未提交字段保持原值。不修改科目或历史快照 |
| `DELETE /catalog/knowledge-points/{id}` | 无 | 仅删除未引用的标签及其传入父连接；有子节点、其他图谱边或任意 FK 消费者时返回 409，建议禁用 |

PATCH 请求不受字段顺序影响，省略字段不会被默认值覆盖；显式将 `description` 设为 `null` 才会清空说明。`name`、`difficulty_level`、`is_active` 不接受 `null`，空请求返回 422。`GET /versions/{id}/catalog` 增加可选 `include_inactive=true`（默认 false），响应每项附加 `is_active`。管理界面请求全部标签，用于重新启用；草稿成员保存继续只允许启用标签。生效/归档考纲的成员修改约束不变。名称去首尾空白，空白名称及越界难度返回 422；无写权限返回 403。提交成功后失效对应科目及全量 Public 知识点 list/tree 缓存。

### 2026-11-23 普通用户 AI 额度批量与初始默认值

- 继续复用 `GET/PATCH /api/admin/v1/app-users/ai-policy` 读取、保存全局默认额度；保存请求需携带 `version`、六项 `values` 和 `reason`，版本冲突返回 409。
- 新增 `GET /api/admin/v1/app-users/ai-policy/preset`，返回服务端初始默认的六项数值（冷却、重新生成次数、日/月 Token、分钟频率）。只读，无数据库写入；需超级管理员及 `ai_setting:read`。界面“填入初始默认值”只修改草稿，保存仍调用既有 PATCH。
- 新增 `PATCH /api/admin/v1/app-users/ai-policy/batch`，请求 `targets: [{user_id, version}]`、`action: update|unlimited|reset`、`reason`；update 必须带 `values`，其余操作禁止带 values。目标 1–100 位且不得重复；需超级管理员及 `app-user:read`、`ai_setting:write`。
- 批量按用户 ID 升序加锁，复用既有逐用户业务和审计；同一事务提交，任一版本冲突 409 或用户不存在 404 时整批回滚。成功返回逐用户详情。不会清空用量或修改全局默认。
- 管理端提供默认额度摘要、点击表格数据打开既有详情、自定义下拉框、批量自定义／不限／恢复默认。批量自定义明确替换所选用户全部六项覆盖，继承项可通过恢复默认恢复。
- 本轮未执行生产迁移或发布；无新增数据库结构。
