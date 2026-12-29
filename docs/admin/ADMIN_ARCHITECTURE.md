# 后台管理系统 — 总体架构设计

> 版本：v2.5（当前前端/权限/能力边界同步版） | 状态：核心 Admin 能力已实施 | 更新：2026-12-29
> 修订自审计报告 C1/C2、模块拆分调整；2026-05-29 根据维护者确认收敛为现有 FastAPI 后端内实现。
>
> - **变更原因**：Admin Backend 已确认遵循 `docs/PROJECT_RULES.md`，并入现有 FastAPI + SQLAlchemy + Alembic 技术栈；不再采用独立 `NestJS + Prisma + BullMQ` 后端方案。
> - **Phase 4 同步原因**：2026-05-29 根据已完成的科目树与导入管理实现，补充实际 router 注册、Subject/Import service 行为与 Redis 任务指针。
> - **Phase 6 同步原因**：2026-05-30 根据 `admin-frontend` 主要前端实现，补充 Next.js 16、React 19、React Query、Zustand 页面与 API client 约束；前端仅消费 `/api/admin/v1`，不修改后端。
> - **Phase 7+ 同步原因**：2026-06-10 根据 AI 解析设置页面配置接口实施，补充 `admin_ai_model_configs`、`admin_ai_configs` 表与对应路由。
> - **2026-08/09 同步原因**：系统运维接口改用 `system:read` / `system:write` / `system:backup` 权限；用户与 Admin JWT 使用隔离签名域；部署档案冲突时 fail-closed。
> - **2026-12-29 同步原因**：按当前 `admin-frontend/package.json`、API client、路由与后端 service 核对前端依赖、同源 Base URL、`sessionStorage` access token、按角色权限缓存和已实现的页面分类、通知管理、题目/图谱导出能力；2026-09-02 及更早的阶段性文字保留为历史语境。
> - **技术结论补充**：Admin 模块的实际 Python 文件位于 `backend/app/api/v1/admin_*.py`，由 `backend/app/api/admin/router.py` 聚合；文档中的 `api/admin/v1` 表示 URL 命名空间，不是目录路径。
> - **技术结论**：Admin API 统一挂载在 `/api/admin/v1`；ORM 使用 SQLAlchemy；数据库迁移使用 Alembic；Redis 按模块区分降级语义（JWT 黑名单、用户级 nbf 与 refresh 单次消费 fail-closed，角色权限缓存可回查 DB，在线状态为 best-effort）；审计日志先同步写入，异步任务当前使用既有 Redis 队列与 `task_outbox`，不引入 BullMQ。下文“Phase 1 队列能力延后”仅描述当时阶段。

---

## 一、系统定位

本后台管理系统（Admin Dashboard）是 2240AI 考研刷题小程序的运营中台，负责：

- 后台管理员账号与权限控制（RBAC）
- 普通用户管理（Web / 小程序 / 双端，查看 / 封禁）
- 题库审核 / 编辑 / 版本管理
- 科目树管理
- 通知管理（站内、邮件及双通道发送与投递状态）
- AI / OCR 任务监控
- 审计日志（Audit Log）
- 系统统计与报表、题目 CSV/DOCX 导出与知识图谱导出

**核心设计原则**：
- 长期运营型产品，权限优先 / 可维护性优先 / 不提前过度抽象
- **双身份系统严格隔离**：AppUser（普通用户）与 AdminUser（后台）使用不同 JWT、不同表、不同模块
- **零硬编码特权**：super_admin 走 role_permissions 表，不在代码中分支特殊处理（仅初始化与角色保护例外）
- **审计不变式**：Critical 操作必须同步事务内写入 audit_log，失败则操作回滚

---

## 二、双身份系统（重要）

```
┌──────────────────────────────┐  ┌──────────────────────────────┐
│        AppUser（普通用户）       │  │     AdminUser（后台账号）       │
├──────────────────────────────┤  ├──────────────────────────────┤
│ 表：users                     │  │ 表：admin_users               │
│ 标识：user_auth_identities    │  │ 标识：username + password     │
│ JWT type：app                 │  │ JWT type：admin               │
│ JWT 签发：FastAPI             │  │ JWT 签发：FastAPI             │
│ 模块：app-users（只读）        │  │ 模块：admin-users（CRUD）      │
│ 角色：无（不参与 RBAC）         │  │ 角色：super_admin / admin     │
└──────────────────────────────┘  └──────────────────────────────┘
                  │                                │
                  └─── 共享 PostgreSQL ────────────┘
                       共享 Redis（命名空间隔离）
```

**严格约束**：
- AppUser 不直接加入 `roles` 表，没有有效 `app_user_admin_bindings` 时不持有 RBAC 权限；有效映射会在 `UserResponse` 与 `require_app_permission` 中动态查询对应启用 Admin 账号的当前角色权限，用于受限 App 路由，但不会把 AppUser 变成 AdminUser，也不能访问 `/api/admin/v1`
- AdminUser 使用 username + password + RBAC 是后台管理系统的显式例外；该例外仅限 `/api/admin/v1`。AppUser 的登录身份由 `user_auth_identities` 承载（小程序微信、Web 微信、邮箱、GitHub、可选账号密码），`users.openid` 仅为迁移兼容
- `/api/admin/v1` 收到 `type: "app"` 的 JWT 直接拒绝；小程序端接口收到 `type: "admin"` 直接拒绝
- "用户管理"模块在文档与代码中拆分为：
  - `app-users` — 管理普通用户（类型、来源、活跃端、is_banned 等）
  - `admin-users` — 管理后台账号（角色、密码等）

---

## 三、前后端结构

```
┌─────────────────────────────────────────────────────────┐
│        Admin Frontend (Next.js 16 / React 19)            │
│   TypeScript + Tailwind + React Query + Zustand          │
│   Pages: dashboard/login/app-users/admin-users/...       │
└─────────────────┬───────────────────────────────────────┘
                  │ HTTPS + Bearer JWT (type: admin)
┌─────────────────▼───────────────────────────────────────┐
│  Existing FastAPI Backend                               │
│  ┌────────────┐  ┌────────────┐  ┌──────────────────┐   │
│  │ Admin Auth │  │ Admin APIs │  │ Audit/Observe    │   │
│  │ + RBAC     │  │ /admin/v1  │  │ Sync Phase 1     │   │
│  └─────┬──────┘  └─────┬──────┘  └────────┬─────────┘   │
│        │               │                   │             │
│  ┌─────▼───────────────▼───────────────────▼─────────┐  │
│  │ FastAPI dependencies + SQLAlchemy + Alembic + log  │  │
│  └─────┬─────────────────┬───────────────────────────┘  │
│         Base path: /api/admin/v1                         │
└────────┼─────────────────┼───────────────────────────────┘
         │                 │
   ┌─────▼──────┐   ┌──────▼──────┐
   │ PostgreSQL │   │ Redis 可选   │
   │ / SQLite   │   │(degraded)    │
   └────────────┘   └─────────────┘
```

**重要约束**：
- Admin Backend **并入现有 FastAPI Backend**，统一使用 `/api/admin/v1` 路由前缀，不创建新的 NestJS/Prisma/BullMQ 独立服务
- ORM 使用 SQLAlchemy；migration 使用 Alembic，与现有后端迁移体系保持一致
- Admin 模块不通过 HTTP 调用小程序端 API；如需复用 AI/OCR/题库逻辑，优先在同一 FastAPI 代码库内通过 service 层边界复用，并保持 `question_imports + 人工确认` 不变
- Redis 实例可共享，key 命名空间用前缀严格隔离（`admin:` / `app:`），互不读写；Redis 不可用时非关键能力必须降级
- Phase 1 当时不引入 BullMQ 或新队列依赖，审计日志先同步写入；后续异步能力已在现有 Redis 队列与 `task_outbox` 上落地，仍不引入 BullMQ

---

## 四、模块拆分

### Admin Backend (FastAPI)

```
backend/app/
├── api/v1/                    # Public 与 Admin API 实现（Admin URL 为 /api/admin/v1）
│   ├── admin_*.py             # Admin route modules
│   └── router.py              # Public router 聚合
├── api/admin/router.py        # Admin router 聚合入口
├── core/                      # 配置 / 数据库 / 安全 / JWT
├── models/                    # SQLAlchemy 模型（admin_users / roles / permissions ...）
├── schemas/                   # Pydantic 请求/响应模型
├── services/                  # Admin 业务逻辑与事务边界
└── utils/
backend/alembic/               # Alembic migrations
```

**实现映射**：
- NestJS Guard / Decorator 概念统一替换为 FastAPI dependencies（当前如 `get_current_admin`、`require_permissions`、`require_roles`）
- PrismaService 替换为现有 SQLAlchemy session / service 层事务控制
- ResponseInterceptor / GlobalExceptionFilter 替换为 FastAPI middleware / exception handler / response helper
- 不引入 BullMQ；当前异步任务使用 Redis 队列 + `task_outbox`，由 worker 处理并提供任务/队列/trace 运维 API。

**Phase 4 实现同步（2026-05-29；路由挂载于 2026-12-29 核对）**：
- 科目树接口由 `backend/app/api/v1/admin_subjects.py` 提供，导入管理接口由 `backend/app/api/v1/admin_imports.py` 提供；当前由 `backend/app/api/admin/router.py` 聚合，再经 `backend/app/api/router.py` 与 `main.py` 挂载到 `/api/admin/v1`。
- `backend/app/api/admin/router.py` 是当前 Admin router 聚合入口；最终挂载由 `backend/app/api/router.py` 与 `main.py` 完成。
- 科目树 service 使用 SQLAlchemy 维护 `subjects`，`path` 按 `code` 拼接（如 `math/math_advanced`），最大层级为 3；删除科目时会拒绝存在子科目或已有 `questions.subject = subjects.code` 引用的记录。
- 导入管理读取既有 `question_imports` 批次与题目明细；`/imports/{batchId}/enrich` 当前创建 AI 辅助任务状态和 `import.enrich` 审计日志，不直接写入 `questions`，也不绕过人工确认流程。
- 导入 AI 任务状态使用 `admin:ai:task:{taskId}` 保存 payload，并使用 `admin:ai:batch:{batchId}:task` 指向该批次最新任务；当前 TTL 为 86400 秒。

### Admin Frontend (Next.js)

**当前实现（2026-12-29 源码核对；2026-05-30 Phase 6 与 2026-10-02 记录为历史阶段）**：
- `admin-frontend` 使用 Next.js 16.4.6、React 19.3.1、TypeScript、Tailwind CSS 4、TanStack Query、Zustand、Radix UI、Lucide、Recharts、`react-force-graph-2d`/`d3-force` 与 Three/Theatre；依赖中没有 `@tanstack/react-table`。2026-05-30 记录中的 TanStack Table、`http://localhost:8000/api/admin/v1` 默认地址和仅内存 token 均已过时。
- 统一 Web 工程同时承载 Admin 与普通用户 Web；Admin scope 默认同源 `/api/admin/v1`（可由 `NEXT_PUBLIC_ADMIN_API_BASE_URL` 覆盖），用户 scope 默认 `/api/v1`（可由 `NEXT_PUBLIC_USER_API_BASE_URL` 覆盖），请求统一使用 `credentials: include`。
- 当前主要页面按功能包括：认证/账号（`/login`、`/account/login`、`/account`、`/profile`、`/security`、`/change-password`）；运营（`/dashboard`、`/app-users`、`/admin-users`、`/roles`、`/learning-analytics`、`/audit-logs`）；内容与学习（`/questions`、`/review`、`/subjects`、`/syllabus`、`/coverage`、`/exams`、`/mistakes`、`/imports/*`、`/formulas/*`）；洞察与配置（`/knowledge-graph`、`/recommendation/*`、`/ai-settings`、`/notification-management`、`/notifications/*`、`/system/tasks`）。完整页面以 `admin-frontend/src/app/**/page.tsx` 为准。
- 通知管理已实现站内、邮件和双通道发送，支持定时、编辑、删除、撤回及投递状态。题目库 CSV/DOCX 导出通过同步 HTTP 响应返回，知识图谱 PNG/JPG/SVG/HTML 在浏览器端生成，导入失败案例与 OCR 文本也提供导出入口；`export_tasks`/`export_snapshots` 承载的是用户错题 PDF/DOCX 异步导出，不能把这些 Admin 导出统称为异步任务，也不能继续按 2026 年初范围把这些能力列为未实现。
- 2026-10-02 起 access token 保存于 API client 内存、Zustand 登录状态及当前标签页 `sessionStorage`（键 `admin_access_token`）；刷新页面可复用仍有效 token，初始化优先请求 `/auth/me`。refresh token 仍由 host-only HttpOnly cookie 承载。
- 登录、自动刷新及清除 token 统一经过 `setApiAccessToken`，其变更回调同步更新 Zustand，避免刷新成功后后续请求仍携带旧 token、反复触发 `401 → /auth/refresh`。JSON 请求与文件下载共用此逻辑，同一时间的刷新仍使用 single-flight。
- `admin:refresh:used:{jti}` 是服务端的 refresh token 防重放标记，保留至被消费的旧 token 到期；不能通过删除标记来替代前端修复，也不应缩短其安全保留时间。
- 回归测试位于 `admin-frontend/src/lib/auth/auth-store.test.ts`，覆盖连续 JSON / 文件下载请求、并发 401、token 清除、刷新失败及 bootstrap 复用。

```
src/
├── app/
│   ├── (auth)/                  # Admin/用户登录、找回密码
│   ├── (admin)/                 # Admin Shell 与管理/共享业务页面
│   ├── agreements/              # 用户协议与隐私政策
│   ├── welcome/                 # 统一 Web 欢迎/引导页
│   └── 其他用户端共享路由
├── components/
│   ├── layout/、profile/         # Shell、导航与身份设置
│   ├── questions/、formulas/     # 题目与公式业务组件
│   └── ui/                      # Radix + 本地 UI 基础组件
├── lib/
│   ├── api/                     # fetch client + React Query API 封装
│   ├── auth/                    # 会话 bootstrap / 权限判断
│   ├── notifications/、learner/  # 通知与普通用户 Web 能力
│   └── permissions/
├── store/
│   └── auth-store.ts            # Zustand access token / user / permissions
└── lib/api/types.ts             # API DTO / view model 类型
```

---

## 五、数据流

```
用户操作
  │
  ▼
Next.js Page (React Query 发起请求，携带 access JWT)
  │
  ▼
FastAPI middleware / dependencies → CORS / RateLimit / RequestId
  │ 生成或透传 requestId；requestId 即全链路 traceId
  ▼
get_current_admin
  │ 1. 验证签名
  │ 2. 校验 type === "admin"
  │ 3. 严格检查 admin:jwt:blacklist:{jti}；Redis 不可用返回 503
  │ 4. 严格检查 admin:user:nbf:{userId} > token.iat；Redis 不可用返回 503
  ▼
require_roles / require_permissions dependencies
  │ 按 DB 中当前 admin_user.role_id 读取 admin:perm:role:{roleId}（含 role-version 比对）
  │ Miss / Redis 不可用 → 直接查 DB；版本失效更新为 best-effort
  ▼
FastAPI route → Service Layer
  │
  ├──► SQLAlchemy → PostgreSQL/SQLite（事务边界由 Service 显式控制）
  │
  ├──► Redis（鉴权黑名单与 nbf fail-closed；角色权限缓存回退 DB；在线观测 best-effort；其余按模块语义降级或拒绝）
  │
  └──► AuditLog（同步写入；detail.extra.requestId 关联应用日志）；异步业务任务另走既有 Redis 队列与 `task_outbox`
  │
  ▼
统一响应 helper / exception handler（X-Request-Id + meta.requestId）
  │
  ▼
前端错误提示 / 反馈展示同一 requestId
```

---

## 六、权限流（修订版）

```
JWT Payload（最小集，不包含 permissions）
{
  sub: adminUserId,
  type: "admin",
  roleId: 2,
  jti: uuid,
  iat, exp
}

请求进入
  │
  ▼
get_current_admin
  ├ 验证签名 + type === "admin"
  ├ 严格检查 admin:jwt:blacklist:{jti}；Redis 不可用返回 503
  └ 严格检查 admin:user:nbf:{userId}（强制全员失效）；Redis 不可用返回 503
  │
  ▼
require_roles
  └ 检查 user.roleId 对应的 role.name 是否满足要求
  │
  ▼
require_permissions
  ├ 读取 admin:perm:role:{roleId} = { version, permissions }
  ├ 对比 admin:role:version:{roleId}，不匹配则视为失效
  ├ Miss/失效/Redis 不可用 → 查 DB 重新加载 → 可用时回写 Redis（TTL 900s ± 10%）
  └ 检查 permissions 是否包含要求权限
  │
  ▼
Route 执行（业务 service 继续执行事务与业务约束）
```

### 6.1 当前安全边界（2026-08/09）

- App JWT 与 Admin JWT 使用独立签名密钥：可分别配置 `USER_JWT_SECRET`、`ADMIN_JWT_SECRET`；未配置时由 `APP_SECRET` 派生不同作用域密钥。
- JWT 校验同时检查 audience、issuer、token type、jti 黑名单和用户级 `nbf`；Admin API 拒绝 `type=app`，Public API 拒绝 `type=admin`。
- `DEPLOYMENT_PROFILE=cloud_api` 必须与 `APP_ENV=production` 配套；冲突或非法组合在启动阶段拒绝。
- 系统运维权限已从导入权限中独立出来：`system:read` 用于诊断/任务查询，`system:write` 用于重试/取消/执行维护任务，数据库备份额外要求 `system:backup`。
- 生产 `/health/metrics` 需要 `OBSERVABILITY_TOKEN`；公开健康端点不返回环境变量、备份目录或服务器文件路径。

**权限命名规范**：`resource:action`（小写 + 冒号；资源名使用连字符）
- `app-user:read` / `app-user:write` / `app-user:ban`
- `learning:read` / `learning:detail`
- `admin-user:read` / `admin-user:create` / `admin-user:update` / `admin-user:delete`
- `admin-user:force-logout` / `admin-user:reset-password`
- `question:read` / `question:write` / `question:delete` / `question:review`
- `question:batch_review`
- `subject:read` / `subject:write` / `subject:delete`
- `role:read` / `role:write` / `role:delete`
- `permission:read`
- `audit:read` / `user-security:read`
- `dashboard:read`
- `import:read` / `import:write`
- `notification:read` / `notification:send`
- `system:read` / `system:write` / `system:backup`
- `ai_setting:read` / `ai_setting:write`
- `sync:write` / `knowledge:read` / `knowledge:write` / `recommendation:read`
- `formula:*` / `formula-category:*`

完整权限清单见 [RBAC_RULES.md](./RBAC_RULES.md)。

---

## 七、审核流（含编辑回退状态机）

详细状态机见 [REVIEW_FLOW.md](./REVIEW_FLOW.md)。

简要流程：
```
导入 → pending → approved → editing → re_pending → approved
                       ↓                    ↑
                    archived         （需要 question:review）
```
- 编辑前自动写入 `question_versions` 快照
- 仅有 `question:write` 但无 `question:review` 的角色，编辑后题目自动进入 `re_pending`
- 同时持有两个权限的 admin 编辑后保持 approved（但仍写版本快照）

---

## 八、Redis 使用场景（详见 REDIS_PLAN.md）

| 场景 | Key 模式 | TTL |
|------|----------|-----|
| JWT 黑名单 | `admin:jwt:blacklist:{jti}` | 至 token 过期 |
| 用户级强制失效 | `admin:user:nbf:{userId}` | 30 天（覆盖式） |
| 角色权限集缓存 | `admin:perm:role:{roleId}` | 900s ± 10% |
| 角色权限版本号 | `admin:role:version:{roleId}` | 永久（覆盖式） |
| 登录节流（IP + 用户名） | `admin:login:fail:{sha256(ip\|username)}` | 默认 15min，可配置 |
| 登录跨来源失败监测 | `admin:login:account_fail:{hmac(username)}` | 默认 15min，仅告警不锁号 |
| 管理员在线状态 | `admin:online:{userId}` | 5min |
| OCR 任务状态 | `admin:ocr:task:{taskId}` | 1h |
| AI 任务状态 | `admin:ai:task:{taskId}` | 86400s（Phase 4 enrich） |
| AI 批次最新任务指针 | `admin:ai:batch:{batchId}:task` | 86400s |
| Dashboard 概览 | `admin:dashboard:overview:{date}` | 5min ± 10% |
| Dashboard 日聚合 | `admin:stats:daily:v2:{start}:{end}` | 5min ± 10% |
| Dashboard 题目统计 | `admin:dashboard:question-stats:v1` | 120s |
| 概览防穿透锁 | `admin:dashboard:overview:{date}:lock` | 10s |
| 接口限流 | `admin:ratelimit:{userId}:{endpointClass}` | 60s |

---

## 九、审计日志策略（修订版）

详细规范见 [AUDIT_LOG.md](./AUDIT_LOG.md)。

**分级写入**：

| Severity | 操作类型 | 写入策略 | 失败处理 |
|----------|---------|---------|---------|
| critical | 删除/批量/角色变更/super_admin相关 | **同步事务内** | 失败 → 业务回滚 |
| important | 编辑/封禁/审核 | 优先与业务更新同一 DB 事务；确需事务外时同步重试 | 事务内失败回滚；事务外补偿必须带版本/updated_at 条件，失败需告警并记录失败审计 |
| normal | 创建/更新简单字段 | Phase 1 同步写入；后续可评估异步队列 | 失败需记录错误日志，关键链路不得静默丢失 |
| low | 登录/登出/敏感查询 | Phase 1 同步或轻量 fire-and-forget（按接口确认） | 仅 error log |

---

## 十、后续扩展策略

1. **新角色扩展**（reviewer / content_editor）：roles 表 + role_permissions 绑定，无需改代码
2. **新权限扩展**：permissions 表新增条目 + 同步加入 super_admin 的 role_permissions（CI 自动校验）
3. **新模块扩展**：FastAPI router + service + schema 隔离，新增模块不影响已有模块
4. **多租户扩展**：admin_users 加 tenant_id 字段（保留预留位）
5. **MFA / 二次验证**：admin_users 加 mfa_enabled / mfa_secret（保留预留位）
6. **审计增强**：audit_log 已有 severity + 分区策略，无需改表结构

---

## 十一、不在本系统范围内（明确排除）

以下功能**当前仍不实现**；2026 年初阶段清单中的站内/邮件通知与题目导出已经落地，不再属于排除项：

- `question_banks`（题库分组管理）— Phase 7+ 再议
- 多租户支持
- MFA / 双因子认证
- API 网关 / 微服务拆分
- AI 自动审核题目
- 题目 Excel 导出（当前仅实现 CSV / DOCX；通知已实现站内、邮件和双通道）

---

## 相关链接

- [[docs/admin/ADMIN_API_SPEC.md|ADMIN_API_SPEC]] — 管理 API 合约
- [[docs/admin/DB_SCHEMA_ADMIN.md|DB_SCHEMA_ADMIN]] — 管理端数据模型
- [[docs/admin/RBAC_RULES.md|RBAC_RULES]] — RBAC 与身份域
- [[docs/admin/AUDIT_LOG.md|AUDIT_LOG]] — 审计记录
