# RBAC 权限系统设计规范

> 版本：v2.7（权限总数、默认 admin 与角色缓存现状同步版） | 状态：已实施 | 更新：2026-12-29
> 修订自审计报告 C1（移除 normal_user）、C3（super_admin 走 role_permissions）、C4（删除方案 B）、I5（双维度限流）、I6（role-version）、I9（用户级 nbf）
>
> - **变更原因**：2026-05-30 同步 Phase 7 新增 `ai_setting:read` / `ai_setting:write` 权限、seed 覆盖与 AI 解析额度绕过语义。
> - **变更原因**：2026-08-29 新增 `system:read` / `system:write` / `system:backup`，并将用户/Admin JWT 签名域隔离。
> - **变更原因**：2026-11-21 明确普通用户读取不属于 Admin RBAC 角色；复用原 Admin 题库/图谱 API，但仅允许方法/路径白名单并返回安全投影。
> - **变更原因**：2026-12-28 同步通知管理权限 `notification:read` / `notification:send`；`v35_station_notifications` 将其绑定到 `super_admin` 与默认 `admin`，不依赖 `app-user:read`。
> - **变更原因**：2026-12-29 按 `ADMIN_PERMISSION_DEFINITIONS` 与 `ADMIN_ROLE_PERMISSION_NAMES` 核对为 **49 项权限**、默认 `admin` **32 项权限**，并同步按角色缓存键 `admin:perm:role:{roleId}`；旧 `admin:perm:user:{userId}` TypeScript 示例仅保留为历史伪代码。

---

## 一、角色定义

| 角色 | 标识 | 描述 |
|------|------|------|
| 超级管理员 | `super_admin` | 拥有所有权限（**通过 role_permissions 表绑定，非硬编码**），不可被删除或降权 |
| 普通管理员 | `admin` | 拥有题库管理、用户查看等运营权限 |

**重要说明（当前实现）**：
- 普通用户（AppUser，含 Web、小程序及双端）不通过 Admin JWT 访问后台，不进入 AdminUser 的 RBAC 授权链
- 普通用户不是 Admin RBAC 角色，也不持有 Admin permission。普通用户 token 与 Admin token 分别验证；复用原 Admin 题库/图谱读取 API 时，后端只允许明确的 `GET` 路径白名单（题库列表、科目树、题目详情、图谱科目、图谱），`HEAD`、版本历史、导出和其他管理接口返回 403
- `roles` 表仍由 bootstrap 保留一个 `user` 系统角色，用于应用侧兼容权限集合；它不是后台管理员角色
- AppUser 与 AdminUser 是两个完全独立的身份系统，详见 [ADMIN_ARCHITECTURE.md](./ADMIN_ARCHITECTURE.md) §二

**扩展预留（后期按需启用）**：
- `reviewer`：专职审核员，只有审核权限
- `content_editor`：内容编辑，只能编辑题目不能审核
- `readonly_admin`：只读管理员，用于数据分析

若需要“编辑后必须复审”的职责分离，应启用 `content_editor` + `reviewer` 组合；默认 `admin` 是写入、审核、批量审核一体的运营角色，编辑题目时不会进入 `re_pending`。

扩展方式：仅需在 roles 表新增记录并绑定 permissions，**无需改动任何代码**。

---

## 二、权限清单

### 普通用户管理（AppUser，后台 RBAC 资源）
| 权限标识 | 说明 |
|---------|------|
| `app-user:read` | 查看普通用户列表和详情 |
| `app-user:write` | 编辑普通用户 |
| `app-user:ban` | 封禁/解封普通用户 |
| `learning:read` | 查看普通用户学情概览 |
| `learning:detail` | 查看普通用户答题、错题与复习明细 |

### 后台管理员管理（AdminUser）
| 权限标识 | 说明 |
|---------|------|
| `admin-user:read` | 查看后台管理员列表 |
| `admin-user:create` | 创建后台管理员 |
| `admin-user:update` | 编辑后台管理员 |
| `admin-user:delete` | 停用后台管理员 |
| `admin-user:force-logout` | 强制后台管理员下线 |
| `admin-user:reset-password` | 重置后台管理员密码 |

### 题目管理
| 权限标识 | 说明 |
|---------|------|
| `question:read` | 查看题目列表和详情 |
| `question:write` | 创建和编辑题目（编辑后若无 review 权限则进 re_pending） |
| `question:delete` | 删除题目（软删） |
| `question:review` | 审核题目（通过 / 拒绝） |
| `question:batch_review` | 批量审核题目 |

### 科目管理
| 权限标识 | 说明 |
|---------|------|
| `subject:read` | 查看科目树 |
| `subject:write` | 创建和编辑科目 |
| `subject:delete` | 删除科目（无题目时） |

### 角色 / 权限管理
| 权限标识 | 说明 |
|---------|------|
| `role:read` | 查看角色列表 |
| `role:write` | 创建/编辑角色及其权限绑定 |
| `role:delete` | 删除非系统角色 |
| `permission:read` | 查看权限列表 |

### 导入管理
| 权限标识 | 说明 |
|---------|------|
| `import:read` | 查看导入批次列表 |
| `import:write` | 触发 AI 解析、管理导入任务 |

### 审计与统计
| 权限标识 | 说明 |
|---------|------|
| `audit:read` | 查看审计日志 |
| `user-security:read` | 查看普通用户安全事件 |
| `dashboard:read` | 查看统计概览 |

### 系统运维
| 权限标识 | 说明 |
|---------|------|
| `system:read` | 查看系统健康、任务、队列和 trace 诊断 |
| `system:write` | 重试/取消任务，执行允许的定时维护任务 |
| `system:backup` | 查看与执行 PostgreSQL 备份；备份操作需额外校验 |

### AI 设置
| 权限标识 | 说明 |
|---------|------|
| `ai_setting:read` | 查看后台 AI 控制、月度用量及普通用户 AI 策略 |
| `ai_setting:write` | 更新后台 AI 控制、月度额度及普通用户 AI 默认/个人覆盖 |

### 通知管理
| 权限标识 | 说明 |
|---------|------|
| `notification:read` | 查看通知发送历史、收件人与邮件投递状态 |
| `notification:send` | 搜索收件人、预览、上传图片、发布/定时/编辑/删除/撤回通知 |

### 其他已注册能力
| 权限标识 | 说明 |
|---------|------|
| `sync:write` | 执行本地到云端的数据同步 |
| `knowledge:read` | 查看知识图谱与知识状态数据 |
| `knowledge:write` | 管理考纲版本与知识点范围 |
| `recommendation:read` | 查看推荐策略、实验、指标与报表 |
| `formula:read` / `formula:create` / `formula:update` | 查看、创建、编辑公式 |
| `formula:review` / `formula:publish` / `formula:delete` / `formula:import` | 审核、发布、删除、导入公式 |
| `formula:ai-generate` | 使用 AI 生成公式 |
| `formula-category:read` / `formula-category:write` | 查看与管理公式分类 |

> 当前 `backend/app/services/admin_bootstrap_service.py` 的 `ADMIN_PERMISSION_DEFINITIONS` 共定义 **49 项权限**。本文早期版本中的下划线写法（如 `app_user:read`、`admin_user:write`）已废弃。

---

## 三、角色 - 权限初始映射（C3 修订）

**关键变更**：`super_admin` **必须**通过 `role_permissions` 表绑定所有权限，**代码中不允许任何 `if (isSuperAdmin) return true` 特权分支**（除"角色变更保护"与"删除自身保护"两处）。

### Seed 脚本逻辑

```python
# backend/app/services/admin_bootstrap_service.py（本地 bootstrap 示意；生产权限由迁移维护）
def seed_roles_and_permissions(session):
    permissions = load_all_permission_names()
    super_admin = upsert_role(name="super_admin", is_system=True)
    bind_all_permissions(super_admin, permissions)

    admin = upsert_role(name="admin", is_system=True)
    bind_permissions(admin, ADMIN_PERMISSIONS)
```

实现可随 FastAPI 初始化脚本调整，但不变式是：`super_admin` 必须通过 `role_permissions` 表绑定全部权限，不能靠代码硬编码放行。

### CI 强制校验

每次权限定义变更后，CI/迁移校验必须确认 `super_admin` 在 `role_permissions` 中拥有全部权限。当前仓库没有 `seed-permissions.ts` 或 `check:super-admin-coverage` 这类 Node CLI；初始化由 FastAPI bootstrap 与 Alembic 迁移负责，校验应通过 Python 测试或数据库查询完成。

```sql
SELECT COUNT(*) = (SELECT COUNT(*) FROM permissions)
FROM role_permissions rp
JOIN roles r ON r.id = rp.role_id
WHERE r.name = 'super_admin';
```

### admin 角色初始权限

```
admin = [
  app-user:read, app-user:write, app-user:ban,
  notification:read, notification:send,
  question:read, question:write, question:delete, question:review, question:batch_review,
  subject:read, subject:write, subject:delete,
  import:read, import:write,
  system:read,
  audit:read,
  dashboard:read,
  sync:write, knowledge:read, knowledge:write, recommendation:read,
  formula:read, formula:create, formula:update, formula:review,
  formula:publish, formula:delete, formula:import, formula:ai-generate,
  formula-category:read, formula-category:write,
]
```

`ADMIN_ROLE_PERMISSION_NAMES` 当前共 32 项，不包含 `admin-user:*`、`role:*`、`permission:read`、`system:write`、`system:backup`、`ai_setting:*`、`user-security:read`、`learning:*`。`super_admin` 仍通过 `role_permissions` 显式绑定全部 49 项权限，由启动/bootstrap 与 Alembic 迁移共同维护。

---

## 四、三层权限控制实现

> 本节及后续 JWT/缓存代码块中的 TypeScript/NestJS 片段均为历史伪代码，用于表达授权不变式，不能直接复制运行。当前实现使用 `backend/app/core/admin_security.py` 的 FastAPI dependencies、PyJWT 与可选 Redis cache。

### 4.1 接口级（FastAPI dependencies）

```python
@router.get("/subjects")
async def list_subjects(_=Depends(require_permissions("subject:read"))): ...

@router.post("/imports/{batch_id}/enrich")
async def create_import_enrich_task(
    current_admin=Depends(require_permissions("import:write")),
): ...
```

执行顺序：`get_current_admin → require_roles（如需要）→ require_permissions → 业务逻辑`

**关键**：权限依赖内部统一检查用户通过 `role_permissions` 获得的权限集合，不应有 `if (isSuperAdmin) return true` 分支。super_admin 之所以拥有全部权限，是因为 seed 阶段在 role_permissions 表中显式绑定了全部权限。

**Phase 4 权限同步（2026-05-29）**：
- 科目树模块：`GET /subjects`、`GET /subjects/{id}` 使用 `subject:read`；`POST/PATCH /subjects` 使用 `subject:write`；`DELETE /subjects/{id}` 使用 `subject:delete`。
- 导入管理模块：`GET /imports`、`GET /imports/{batchId}`、`GET /imports/{batchId}/status` 使用 `import:read`；`POST /imports/{batchId}/enrich` 使用 `import:write`。

**Phase 7 权限同步（2026-05-30）**：
- AI 设置模块：`GET /ai-settings`、`GET /ai-settings/usage`、`GET /ai-settings/stats` 同时要求 `super_admin` 与 `ai_setting:read`；`PATCH /ai-settings` 同时要求 `super_admin` 与 `ai_setting:write`。
- `super_admin` 通过 seed 获得全部 `ai_setting:*` 权限；业务侧只允许其绕过月度额度，不允许绕过全局 AI 解析关闭。

**普通用户 AI 策略（2026-11-23）**：
- `/app-users/ai-policy` 与 `/app-users/{id}/ai-policy` 的读取要求 `super_admin`、`ai_setting:read` 和 `app-user:read`。
- 保存、设不限和恢复默认要求 `super_admin`、`ai_setting:write` 和 `app-user:read`。
- 普通用户目录列表仍使用原 `app-user:read` 权限；缺少 AI 策略权限的管理员不应因此看到策略入口或让整个列表返回 403。

### 4.2 页面级（当前实现：AdminShell + route-access）

当前仓库没有 `middleware.ts`、`withPermission` HOC 或 `PermissionGuard`。页面级可见性由 `admin-frontend/src/components/layout/admin-shell.tsx`、`sidebar.tsx`、`src/lib/routes.ts` 与 `src/lib/route-access.ts` 实现：

- 未登录时由 `AdminShell` 跳转到 `/login` 或 `/account/login`。
- `canViewRoute(route, permissions, isSuperAdmin)` 按路由的 `permission`、`anyPermission` 和 `superAdminOnly` 判断；无权限时跳转到第一个可见路由，缺省为 `/account`。
- 这只是前端 UX 门禁；后端 `require_permissions` 始终是授权权威。

以下早期 HOC 示例仅保留为历史伪代码，当前代码中不存在：

```typescript
// 历史伪代码：middleware.ts + withPermission HOC，当前已被 AdminShell/route-access 替代
export default withPermission('app-user:read')(AppUsersPage)
```

### 4.3 按钮级（React 组件）

当前页面从 `useAuthStore((state) => state.permissions)` 读取权限，并调用 `hasPermission(permissions, permissionKey)` 控制按钮和操作入口；部分页面仅允许 `super_admin` 时还会同时检查 `role.name`。后端仍对每个写操作独立授权，不能只依赖前端隐藏按钮。

---

## 五、Super Admin 初始化方案（C4 修订）

### 5.1 安全设计原则

- super_admin 不能通过任何 API 接口创建或自我提升
- 初始化只能通过**服务器端 CLI 脚本**或**DB 直写**完成
- 所有 super_admin 创建必须写入 audit_log（severity=critical）
- 密码**必须从 stdin 读取**，不允许通过 CLI 参数传入（防止落入 shell history）

### 5.2 本地开发环境初始化

```bash
cd backend
# 开发环境管理员由应用 bootstrap 创建；生产环境不得依赖默认账号。
# 生产管理员应通过受控的服务器运维流程创建，并保留审计记录。
```

脚本内部逻辑：
1. 检查 DB 中是否已存在 super_admin → 存在则**直接退出**（幂等保护，避免误初始化第二个）
2. 从 stdin 读取密码（隐藏输入）
3. bcrypt 哈希（rounds=12）
4. 创建 admin_user 记录（role_id = super_admin）
5. 写入 audit_log：`{ operatorId: null, action: 'system.init_super_admin', severity: 'critical', ip: '<bootstrap>' }`
6. 打印事务 ID 与 admin_user.id，便于审计

### 5.3 生产环境推荐方案

**方案 A（首选）：SSH + 容器内 Python CLI**

```bash
# SSH 进入生产服务器
ssh <production-host>

# 通过受控的服务器运维流程执行（不暴露任何 HTTP endpoint）
# 具体命令以当前部署脚本与管理员 bootstrap 实现为准。
# 脚本会自动检测已存在则退出，幂等
```

**方案 B（已删除，原因见审计报告 C4）**：~~docker-compose 环境变量种子~~ ❌ 严重不安全，**禁止使用**。

**方案 C（备用）：直连 DB 手动写入**

```bash
# 1. 通过受控的服务器端 Python 运维流程生成密码 hash
# 密码从 stdin 读取，禁止放入命令行参数或 shell history

# 2. 连接生产 DB
psql $PRODUCTION_DATABASE_URL

# 3. 手动 INSERT
BEGIN;
INSERT INTO admin_users (username, password_hash, display_name, role_id, is_active, created_at, updated_at)
VALUES (
  'superadmin',
  '$2b$12$...',
  '超级管理员',
  (SELECT id FROM roles WHERE name = 'super_admin'),
  TRUE,
  NOW(),
  NOW()
);

INSERT INTO audit_logs (operator_id, action, resource_type, severity, ip, created_at)
VALUES (LASTVAL(), 'system.manual_super_admin_init', 'system', 'critical', '<manual>', NOW());

COMMIT;
```

### 5.4 安全约束（代码层强制）

```typescript
// 历史伪代码，仅表达约束；实际实现位于 backend/app/services/admin_*.py。

// 1. 任何 API 不得创建/变更为 super_admin
async createAdminUser(dto: CreateAdminUserDto, operator: AdminUser) {
  const role = await this.prisma.role.findUnique({ where: { id: dto.roleId } });
  if (role?.name === 'super_admin') {
    throw new ForbiddenException('super_admin 只能通过 init-super-admin.ts 脚本创建');
  }
  // ... 其他逻辑
}

// 2. 任何 API 不得删除/封禁/修改 super_admin（包括 super_admin 互删）
async deleteAdminUser(id: number, operator: AdminUser) {
  const target = await this.prisma.adminUser.findUnique({
    where: { id }, include: { role: true }
  });
  if (target?.role.name === 'super_admin') {
    throw new ForbiddenException('不可删除 super_admin 账号');
  }
  if (target?.id === operator.id) {
    throw new UnprocessableEntityException('不可删除自己');
  }
  // ...
}

// 3. 任何角色更新不得包含 super_admin
async updateAdminUserRole(id: number, newRoleId: number) {
  const newRole = await this.prisma.role.findUnique({ where: { id: newRoleId } });
  if (newRole?.name === 'super_admin') {
    throw new ForbiddenException('不可通过 API 将用户提升为 super_admin');
  }
  // ...
}
```

---

## 六、JWT 安全设计（C2 修订）

### 6.1 JWT Payload（最小集）

```typescript
{
  sub: number,         // adminUserId
  type: "admin" | "admin_refresh", // access 与 refresh token 分型
  iss: string,          // settings.JWT_ISSUER
  aud: "memograd-admin", // settings.ADMIN_JWT_AUDIENCE
  roleId: number,      // 仅 ID，不放 name
  jti: string,         // UUID，用于黑名单
  iat: number,
  exp: number,
}
```

**严禁**在 Payload 中放：
- `permissions[]`（权限收回失效问题，详见审计报告 C2）
- `role.name`（角色重命名后失效）
- 任何敏感数据（password、email、session_key 等）

### 6.2 Token 生命周期

- Access Token：`2h`，`type=admin`
- Refresh Token：`7d`，`type=admin_refresh`（存储在 HttpOnly + Secure + SameSite=Lax Cookie）
- 登出：将 access token 的 jti 写入 `admin:jwt:blacklist:{jti}`（TTL = 剩余有效期）
- 密码修改：立即更新 `admin:user:nbf:{userId} = now()`，所有签发于此前的 token 失效

### 6.3 用户级强制失效（I9 新增）

```typescript
// 强制踢出某用户的所有会话；标记覆盖当前 access(2h) 与 refresh(7d) 的最长生命周期
await redis.set(`admin:user:nbf:${userId}`, Date.now() / 1000, 'EX', 30 * 24 * 60 * 60);

// JwtAuthGuard 校验
const nbf = await redis.get(`admin:user:nbf:${userId}`);
if (nbf && jwt.iat < parseInt(nbf)) {
  throw new UnauthorizedException('会话已强制失效，请重新登录');
}
```

当前实现使用严格 Redis 读取/写入；Redis 不可用时鉴权与强制失效返回 `503`，不能降级为“无 nbf 标记”。

应用场景：
- 修改密码 / 重置密码
- 怀疑账号被盗
- 角色变更（敏感时启用）

### 6.4 登录失败限流（当前实现：按 `(IP, username)` 限流，账号级仅监测）

当前实现位于 `backend/app/api/v1/admin_auth.py`：

```
admin:login:fail:{sha256(ip|username)}      → 失败次数，TTL=ADMIN_LOGIN_WINDOW_SEC（默认 15min）
admin:login:account_fail:{hmac(username)}   → 跨来源失败监测，TTL 同上，但不会硬锁定账号
admin:login:alert:{hmac(username)}          → 跨来源告警去重锁，TTL 同上
```

规则：

- 只有 `(IP, username)` 达到 `ADMIN_LOGIN_MAX_FAILURES`（默认 5）才返回 429 与 `Retry-After`；密码错误返回 401。
- 账号级计数用于跨来源暴力尝试告警，不用于全局锁号，避免未认证调用者制造管理员登录 DoS；部署层另有 nginx 限流。
- 登录成功后清除对应 `(IP, username)` 与账号级失败计数；错误响应不泄露密码校验过程。
- 具体阈值由 `ADMIN_LOGIN_MAX_FAILURES`、`ADMIN_LOGIN_WINDOW_SEC` 控制。

以下为早期独立 IP/账号锁定的历史伪代码，当前已由上面的实现替换：

```typescript
// 历史伪代码，非当前实现
const userKey = `admin:login:fail:user:${dto.username}`;
const ipKey = `admin:login:fail:ip:${ip}`;
```

---

## 七、权限缓存一致性（I6 修订：role-version 机制）

### 7.1 当前设计（2026-12-29 源码核对）

当前实现位于 `backend/app/core/admin_security.py`，权限集按**角色**缓存，不再按用户缓存：

```
admin:role:version:{role_id}  → uuid（无 TTL，首次读取时懒创建，角色权限变更时覆盖）
admin:perm:role:{role_id}     → { version, permissions[] }，TTL=900s ± 10%
```

- 用户到角色的映射不缓存：每次鉴权都已从 DB 读取当前 `AdminUser`，`require_permissions` 使用该行的当前 `role_id`；因此用户换角色后会直接查询新角色的权限集。
- 同一角色的管理员共享同一份权限集缓存；角色权限变更只需刷新一个 role version 并删除一个 role 缓存项。
- `admin:role:version:{role_id}` 不存在时按需生成 uuid；缓存项只有在 `version` 与当前 role version 完全一致且 `permissions` 为列表时才命中。
- Redis 不可用或 strict cache 读写失败时返回 `None` 并回退实时 DB 查询；认证/授权不会把不可用 Redis 当作“已有全部权限”。

### 7.2 当前读取流程

1. `resolve_admin_token` 验证 JWT、黑名单与用户级 `nbf`，并从 DB 读取当前有效管理员行。
2. `require_permissions` 调用 `_get_permission_names(db, current_admin.role_id)`。
3. `_get_role_version(role_id)` 读取 `admin:role:version:{role_id}`；缺失时生成并写入 uuid，Redis 不可用时返回 `None`。
4. version 可用时读取 `admin:perm:role:{role_id}`；版本匹配直接复用，失配或 miss 则从 `role_permissions`/`permissions` 查询。
5. 查询成功后以 `900s ± 10%` 抖动 TTL 回写；任何缓存异常只降级为查 DB。

### 7.3 角色权限变更时

- 数据库中的 `role_permissions` 更新是权威事务；提交后调用 `bump_role_version(db, role_id)`。
- 若 version 标记存在，使用新 uuid 覆盖并删除 `admin:perm:role:{role_id}`；若标记尚不存在，则没有可引用的缓存，无需额外无效化。
- 失效动作是 best-effort：Redis 故障不影响已经提交的 DB 角色变更；若无效化因短暂故障失败，旧缓存最长受约 15 分钟 TTL 约束。
- 该设计不需要 `SCAN`，也不需要枚举或逐个删除所有同角色用户缓存。

### 7.4 单个用户角色变更

当前没有 `admin:perm:user:{userId}` 缓存项需要清理。管理员角色仍由管理员更新接口写入受保护字段；下次鉴权从 DB 读取新的 `role_id` 后自然使用新角色权限集。

### 7.5 历史伪代码（旧按用户缓存方案，非当前实现）

以下 TypeScript/NestJS 示例保留用于说明旧 `admin:perm:user:{userId}` 设计，已被 7.1–7.4 的按角色实现替代，不能作为现行实现或排障依据：

```typescript
// 历史伪代码：旧版按用户缓存，当前已替换为 admin:perm:role:{roleId}
async getUserPermissions(userId: number): Promise<string[]> {
  const cacheKey = `admin:perm:user:${userId}`;
  const cached = await redis.get(cacheKey);
  if (cached) {
    const currentVersion = await redis.get(`admin:role:version:${cached.roleId}`);
    if (cached.version === currentVersion) return cached.permissions;
  }
  const { roleId, permissions } = await this.loadFromDB(userId);
  const version = await this.ensureRoleVersion(roleId);
  await redis.set(cacheKey, JSON.stringify({ roleId, version, permissions }),
                  'EX', 900 + Math.floor(Math.random() * 90));
  return permissions;
}
```

---

## 八、敏感操作二次验证（预留位）

以下操作未来需引入"重输密码"或"MFA"二次验证：

- 删除 super_admin（虽然代码已禁，但保留位）
- 批量操作 ≥ 50 条
- 修改角色权限绑定
- 导出全量数据

**当前 Phase 不实现**，但 API 设计需预留 `X-Confirm-Password` Header 位置，避免未来加时不兼容。

---

## 相关链接

- [[docs/admin/ADMIN_ARCHITECTURE.md|ADMIN_ARCHITECTURE]] — 管理端架构
- [[docs/admin/ADMIN_API_SPEC.md|ADMIN_API_SPEC]] — 管理 API 合约
- [[docs/admin/DB_SCHEMA_ADMIN.md|DB_SCHEMA_ADMIN]] — 管理端数据模型
- [[docs/admin/AUDIT_LOG.md|AUDIT_LOG]] — 审计记录
