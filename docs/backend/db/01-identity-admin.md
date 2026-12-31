# 身份、认证与后台权限

[返回数据库总览](../DB_SCHEMA.md)

## users

```python
class User(Base):
    __tablename__ = "users"

    id: int             # PK
    openid: str?        # 历史微信 openid 兼容字段（唯一、索引、可空）
    nickname: str?      # 微信昵称
    avatar_url: str?    # 微信头像 URL
    is_banned: bool     # 是否封禁，默认 False
    banned_reason: str? # 封禁原因
    banned_at: datetime?
    banned_by: int?     # FK → admin_users.id
    deleted_at: datetime? # 账号注销墓碑时间
    lifecycle_status: str # active / erasing / erased / anonymized
    registration_source: str? # web / miniprogram；首次注册来源，写入后不改
    last_active_client: str? # web / miniprogram；最近成功签发会话的客户端
    last_active_at: datetime? # 与 last_active_client 成对出现
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| openid | String(64) | UNIQUE, NULLABLE, INDEX；新 GitHub／邮箱用户不生成占位 openid |
| nickname | String(64) | NULLABLE |
| avatar_url | String(256) | NULLABLE |
| is_banned | Boolean | NOT NULL, default=False |
| banned_reason | String(256) | NULLABLE |
| banned_at | DateTime | NULLABLE |
| banned_by | Integer | FK(admin_users.id), NULLABLE |
| deleted_at | DateTime | NULLABLE；账号生命周期墓碑 |
| lifecycle_status | String(16) | NOT NULL, default=`active`, INDEX；v24 新增 |
| registration_source | String(16) | NULLABLE；`web` / `miniprogram`；v26 新增；首次创建写入 |
| last_active_client | String(16) | NULLABLE；`web` / `miniprogram`；v26 新增；必须与时间成对 |
| last_active_at | DateTime | NULLABLE；最近登录/刷新/重签发活动时间；v26 新增 |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

> `registration_source` 只记录首次创建来源，不随绑定、解绑或后续登录改变；`last_active_client` / `last_active_at` 只记录最近一次成功会话签发或刷新的客户端，按同端 5 分钟节流，不用于鉴权或赋权。历史记录保持 `NULL`，页面显示“暂无记录”。
>
> **账号生命周期（v26）：** `users.id`、学习记录和设置保持不变；`user_auth_identities` 是登录身份权威来源，`users.openid` 仅为迁移兼容。注销时清空昵称、头像、注册来源与活动元数据，并写入身份不可逆墓碑摘要；清理任务删除个人归属数据和异步载荷，用户行保留脱敏状态。连续不活跃账号匿名化时也清空这三类端侧元数据，不删除学习数据。已封禁身份不能通过邮箱或 GitHub 新入口重新注册。v26 已于 2026-11-22 完成生产迁移；本仓库 2026-12-28 核验的迁移 head 为 `v38_notification_channels`，生产运行事实以发布记录为准。

---

## user_auth_identities

```python
class UserAuthIdentity(Base):
    __tablename__ = "user_auth_identities"
    id: int
    user_id: int
    provider: str          # wechat / wechat_web / email / github / password
    namespace: str         # AppID、邮箱域或 provider 命名空间
    subject: str           # openid、规范化邮箱、GitHub 稳定数字 ID 或普通用户规范化登录名
    verified_at: datetime?
    last_authenticated_at: datetime?
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK |
| user_id | Integer | FK `users.id` `ON DELETE CASCADE`, NOT NULL, INDEX |
| provider | String(32) | NOT NULL, INDEX |
| namespace | String(96) | NOT NULL, default=`default` |
| subject | String(256) | NOT NULL |
| verified_at | DateTime | NULLABLE |
| last_authenticated_at | DateTime | NULLABLE |
| created_at / updated_at | DateTime | NOT NULL, server default |

`(provider, namespace, subject)` 与 `(user_id, provider, namespace)` 分别唯一。相同邮箱不会自动把 GitHub、微信或另一普通用户账号合并；身份已属于其他用户时拒绝绑定。普通用户 `password`/`user` 身份的 `subject` 保存 NFKC + 首尾空白清理 + `casefold` 后的规范化登录名：GitHub 等无用户名用户首次设置密码时，后端在用户锁与事务内生成 `mg-` 前缀加 12 位随机小写字母/数字的稳定别名（约 60 bit 随机量），不为空、不暴露内部数字 ID 或 GitHub login/邮箱，并与凭据同事务创建。生成过程跳过已有身份与墓碑并处理唯一约束碰撞，失败完整回滚；修改/重置密码不改写 `subject`，删除密码时同步删除凭据和身份。复用现有 `user_auth_identities` 与 `user_password_credentials` 约束即可，本轮无需数据库迁移。

## user_wechat_union_bindings

```python
class UserWechatUnionBinding(Base):
    __tablename__ = "user_wechat_union_bindings"
    id: int
    user_id: int           # FK → users.id（索引）
    namespace: str         # 稳定 Open Platform namespace
    unionid: str
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | FK `users.id` `ON DELETE CASCADE`, NOT NULL, INDEX |
| namespace | String(96) | NOT NULL |
| unionid | String(256) | NOT NULL |
| created_at | DateTime | NOT NULL, server default |

`(namespace, unionid)` 唯一（`uq_wechat_union_subject`），`(user_id, namespace)` 唯一（`uq_wechat_union_owner`）。该表只保存经服务端网站 OAuth 验证后的跨端归属，不是独立登录方式；同一 UnionID 命中不同既有用户时返回冲突，不自动合并。

## user_detached_wechat_identities

```python
class UserDetachedWechatIdentity(Base):
    __tablename__ = "user_detached_wechat_identities"
    id: int
    user_id: int           # FK → users.id（索引）
    provider: str          # wechat / wechat_web
    namespace: str
    subject_digest: str    # 不可逆摘要，不存明文 openid/unionid
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | FK `users.id` `ON DELETE CASCADE`, NOT NULL, INDEX |
| provider | String(32) | NOT NULL |
| namespace | String(96) | NOT NULL |
| subject_digest | String(64) | NOT NULL |
| created_at | DateTime | NOT NULL, server default |

`(provider, namespace, subject_digest, user_id)` 唯一（`uq_detached_wechat_subject`）。微信解绑与摘要写入同事务，防止同一微信静默重新注册；该表按用户清理解绑摘要，迁移 `v33_detached_wechat` 在有记录时拒绝破坏性降级。

## user_password_credentials

```python
class UserPasswordCredential(Base):
    __tablename__ = "user_password_credentials"
    id: int
    identity_id: int       # FK → user_auth_identities.id（唯一）
    password_hash: str
    password_changed_at: datetime
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| identity_id | Integer | FK `user_auth_identities.id` `ON DELETE CASCADE`, NOT NULL, UNIQUE |
| password_hash | String(256) | NOT NULL |
| password_changed_at | DateTime | NOT NULL, server default |
| created_at / updated_at | DateTime | NOT NULL, server default |

每条普通用户可选账号密码凭据只挂在一个 `password` 身份上；普通用户密码不写入 `users`，Admin 密码仍保存在独立 `admin_users` 域。

## user_identity_tombstones

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK |
| provider | String(32) | NOT NULL |
| namespace | String(96) | NOT NULL |
| subject_digest | String(64) | NOT NULL |
| created_at | DateTime | NOT NULL, server default |

`(provider, namespace, subject_digest)` 唯一。只保存不可逆摘要，用于阻止已注销或禁止复用的身份再次创建普通用户。

## user_consent_acceptances

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK |
| user_id | Integer | FK `users.id` `ON DELETE CASCADE`, NOT NULL, INDEX |
| document_type | String(32) | NOT NULL |
| document_version | String(32) | NOT NULL |
| accepted_at | DateTime | NOT NULL, server default |

`(user_id, document_type, document_version)` 唯一。登录或注册前必须提交当前协议版本；GitHub 与邮箱首次创建用户成功后写入同意事实。

---

## user_mini_binding_requests

```python
class UserMiniBindingRequest(Base):
    __tablename__ = "user_mini_binding_requests"
    id: str                 # String(32), 高熵请求 ID
    code_digest: str        # String(64), 六位码 HMAC 摘要（唯一）
    web_user_id: int        # FK → users.id（CASCADE）
    web_context: dict       # JSON，源 Web 会话/身份快照
    state: str              # 持久化 pending / bound / cancelled；过期状态由读取时按 expires_at 计算
    created_at: datetime
    expires_at: datetime
    user_id: int?           # FK → users.id（SET NULL），确认的小程序目标
    mini_context: dict?     # JSON，小程序确认身份摘要
    bound_at: datetime?
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | String(32) | PK |
| code_digest | String(64) | UNIQUE, NOT NULL |
| web_user_id | Integer | FK `users.id` `ON DELETE CASCADE`, NOT NULL |
| web_context | JSON | NOT NULL |
| state | String(20) | NOT NULL；服务层持久化 `pending` / `bound` / `cancelled`，读取接口在 `pending` 超时后投影为 `expired` |
| created_at / expires_at | DateTime | NOT NULL |
| user_id | Integer | FK `users.id` `ON DELETE SET NULL`, NULLABLE |
| mini_context | JSON | NULLABLE |
| bound_at | DateTime | NULLABLE |

索引 `ix_user_mini_binding_owner_state(web_user_id, state)`。迁移 `v32_user_mini_binding` 使用该表记录 Web→小程序显式账号统一，并新增 PostgreSQL 写保护触发器，拒绝继续写入已 `merged` 的源用户归属数据；目标用户被删除时保留请求审计但将目标外键置空。

## admin_mini_binding_requests

```python
class AdminMiniBindingRequest(Base):
    __tablename__ = "admin_mini_binding_requests"
    id: str                 # String(32), 高熵请求 ID
    code_digest: str        # String(64), 六位码 HMAC 摘要（唯一）
    admin_user_id: int      # FK → admin_users.id（CASCADE）
    admin_context: dict     # JSON，原管理会话与角色权限快照
    state: str              # pending / mini_confirmed / bound / cancelled / expired
    created_at: datetime
    expires_at: datetime
    user_id: int?           # FK → users.id（SET NULL）
    identity_id: int?       # FK → user_auth_identities.id（SET NULL）
    mini_context: dict?     # JSON，小程序侧确认快照
    confirmed_at: datetime?
    bound_at: datetime?
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | String(32) | PK |
| code_digest | String(64) | UNIQUE, NOT NULL |
| admin_user_id | Integer | FK `admin_users.id` `ON DELETE CASCADE`, NOT NULL |
| admin_context | JSON | NOT NULL |
| state | String(20) | NOT NULL；`pending` / `mini_confirmed` / `bound` / `cancelled` / `expired` |
| created_at / expires_at | DateTime | NOT NULL |
| user_id | Integer | FK `users.id` `ON DELETE SET NULL`, NULLABLE |
| identity_id | Integer | FK `user_auth_identities.id` `ON DELETE SET NULL`, NULLABLE |
| mini_context | JSON | NULLABLE |
| confirmed_at / bound_at | DateTime | NULLABLE |

索引 `ix_admin_mini_binding_owner_state(admin_user_id, state)`。管理员删除级联清理请求，学习和身份记录删除仅置空外键；状态机用于 Admin Web 与小程序学习账号双端确认，不新增 Admin 登录方式。

## user_security_events

```python
class UserSecurityEvent(Base):
    __tablename__ = "user_security_events"
    id: int
    actor_type: str          # user / anonymous / system
    actor_user_id: int?      # FK → users.id（SET NULL）
    actor_label: str?
    target_user_id: int?     # FK → users.id（SET NULL）
    target_label: str?
    action: str
    severity: str            # critical / important / normal / low
    status: str              # success / failed / blocked
    client_source: str?      # web / miniprogram / admin / system / unknown
    auth_provider: str?
    reason_code: str?
    request_id: str?
    ip: str?
    user_agent: str?
    detail: dict?
    occurred_at / created_at: datetime
    error_message: str?
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | BigInteger（SQLite: Integer） | PK, autoincrement |
| actor_type | String(16) | NOT NULL；CHECK `user` / `anonymous` / `system` |
| actor_user_id / target_user_id | Integer | FK `users.id` `ON DELETE SET NULL`, NULLABLE |
| actor_label / target_label | String(64) | NULLABLE |
| action | String(128) | NOT NULL |
| severity | String(16) | NOT NULL, default=`normal`；CHECK `critical` / `important` / `normal` / `low` |
| status | String(16) | NOT NULL, default=`success`；CHECK `success` / `failed` / `blocked` |
| client_source | String(16) | NULLABLE；非空时 CHECK `web` / `miniprogram` / `admin` / `system` / `unknown` |
| auth_provider / reason_code / request_id | String(32/64/64) | NULLABLE |
| ip / user_agent | String(45/256) | NULLABLE |
| detail | JSON | NULLABLE |
| occurred_at / created_at | DateTime | NOT NULL, server default |
| error_message | Text | NULLABLE |

创建时间为列级索引，并建有 `(created_at, action)`、`(target_user_id, created_at)`、`(actor_user_id, created_at)` 三个组合索引，支撑管理员安全事件筛选与分页。该表由 `v31_audit_learning_analytics` 引入。

---

## refresh_tokens

```python
class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id: int           # PK
    user_id: int      # FK → users.id（索引）
    token_hash: str   # 令牌哈希（唯一、索引）
    expires_at: datetime
    revoked_at: datetime?
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | FK(users.id), NOT NULL, INDEX |
| token_hash | String(64) | UNIQUE, NOT NULL, INDEX |
| expires_at | DateTime | NOT NULL |
| revoked_at | DateTime | NULLABLE |
| created_at | DateTime | server_default=now() |

---

## admin_users / roles / permissions

### roles

```python
class Role(Base):
    __tablename__ = "roles"

    id: int           # PK
    name: str         # 角色名（唯一、索引）
    display_name: str
    description: str?
    is_system: bool   # 系统内置角色，默认 False
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| name | String(64) | UNIQUE, NOT NULL, INDEX |
| display_name | String(64) | NOT NULL |
| description | Text | NULLABLE |
| is_system | Boolean | NOT NULL, default=False |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

### permissions

```python
class Permission(Base):
    __tablename__ = "permissions"

    id: int           # PK
    name: str         # 完整权限名（唯一、索引）
    resource: str     # 资源类型（索引）
    action: str       # 操作：read / write / admin
    category: str     # 分类（索引）
    description: str?
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| name | String(128) | UNIQUE, NOT NULL, INDEX |
| resource | String(64) | NOT NULL, INDEX |
| action | String(64) | NOT NULL |
| category | String(32) | NOT NULL, INDEX |
| description | String(256) | NULLABLE |
| created_at | DateTime | server_default=now() |

### role_permissions

```python
class RolePermission(Base):
    __tablename__ = "role_permissions"

    role_id: int       # PK, FK → roles.id (CASCADE)
    permission_id: int # PK, FK → permissions.id (CASCADE)
    granted_at: datetime
    granted_by: int?   # FK → admin_users.id
```

| 字段 | 类型 | 约束 |
|------|------|------|
| role_id | Integer | PK, FK(roles.id, ondelete=CASCADE) |
| permission_id | Integer | PK, FK(permissions.id, ondelete=CASCADE), INDEX |
| granted_at | DateTime | server_default=now() |
| granted_by | Integer | FK(admin_users.id), NULLABLE |

### admin_users

```python
class AdminUser(Base):
    __tablename__ = "admin_users"

    id: int           # PK
    username: str     # 用户名（唯一、索引）
    password_hash: str
    display_name: str?
    email: str?       # 展示/兼容邮箱，唯一
    email_normalized: str? # 小写去首尾空白后的唯一恢复邮箱
    email_verified_at: datetime?
    must_change_password: bool
    is_active: bool   # 默认 True
    role_id: int      # FK → roles.id
    last_login_at: datetime?
    last_login_ip: str?
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| username | String(64) | UNIQUE, NOT NULL, INDEX |
| password_hash | String(256) | NOT NULL |
| display_name | String(64) | NULLABLE |
| email | String(128) | UNIQUE, NULLABLE |
| email_normalized | String(128) | UNIQUE, NULLABLE, INDEX；v24 新增 |
| email_verified_at | DateTime | NULLABLE；非空表示本站已验证，可用于 OTP 登录与恢复 |
| must_change_password | Boolean | NOT NULL, default=False；首登或代重置后强制改密 |
| is_active | Boolean | NOT NULL, default=True |
| role_id | Integer | FK(roles.id), NOT NULL, INDEX |
| last_login_at | DateTime | NULLABLE |
| last_login_ip | String(45) | NULLABLE |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

> v24 将历史 `email` 回填为 `email_normalized`，但不回填 `email_verified_at`。因此历史邮箱不自动获得 OTP 登录或密码恢复资格；管理员必须先以密码登录并完成本站邮箱验证。普通用户邮箱与 Admin 邮箱即使文本相同，也属于不同认证域。

### audit_logs

```python
class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: int             # PK (BigInteger, SQLite 回退 Integer)
    operator_id: int?   # FK → admin_users.id（索引）
    operator_name: str? # 操作时快照
    action: str         # 操作名（索引）
    resource_type: str?
    resource_id: str?
    severity: str       # low / normal / important / critical（索引）
    detail: dict?       # JSON
    ip: str?
    user_agent: str?
    status: str         # success / failure
    error_message: str?
    created_at: datetime（索引）
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | BigInteger(SQLite: Integer) | PK, autoincrement |
| operator_id | Integer | FK(admin_users.id), NULLABLE, INDEX |
| operator_name | String(64) | NULLABLE |
| action | String(128) | NOT NULL, INDEX |
| resource_type | String(64) | NULLABLE |
| resource_id | String(64) | NULLABLE |
| severity | String(16) | NOT NULL, default="normal", INDEX；现用级别含 `low` / `normal` / `important` / `critical` |
| detail | JSON | NULLABLE |
| ip | String(45) | NULLABLE |
| user_agent | String(256) | NULLABLE |
| status | String(16) | NOT NULL, default="success" |
| error_message | Text | NULLABLE |
| created_at | DateTime | server_default=now(), INDEX |
