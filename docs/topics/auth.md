# 认证、身份与账号安全

> 主题导航，更新于 2026-12-31。安全边界以代码、当前授权和专项 auth 记录为准。

## 先读

1. [多身份认证与四域入口](../auth/multi-identity-auth.md)
2. [账号安全简化](../auth/account-security-simplify_2026-11-29.md)
3. [账号绑定边界](../auth/account-binding-boundaries_2026-11-29.md)
4. [当前实现快照](../project/CURRENT_STATE.md)

## 当前模型

- `users.id` 拥有学习数据；`user_auth_identities` 保存登录身份，唯一键为 `provider + namespace + subject`。
- 普通用户身份：微信、本站验证邮箱、GitHub、可选账号密码（凭据表 `user_password_credentials`，首次设置由后端静默生成 `mg-...` 登录名）。
- 普通用户密码至少 8 个 Unicode 码点、至多 72 个 UTF-8 字节，不强制大小写/数字组合；登录继续接受既有密码；Admin 密码策略独立。
- `users.openid` 是迁移兼容字段，不再是唯一身份。
- 用户与 Admin 是隔离身份域；不共用 JWT、Cookie 或权限。
- 管理员使用用户名/密码，可选已验证邮箱 OTP；管理员与小程序学习账号的关联是独立能力。
- Web 会话使用 access token + HttpOnly refresh cookie；小程序普通用户登录仍只有微信，管理员关联确认和用户显式账号统一使用独立专用流程，不新增普通登录方式，也不签发 Admin JWT。

## 绑定与统一

| 能力 | 文档 |
|---|---|
| 普通用户多身份、邮箱/ GitHub/微信绑定 | [multi-identity-auth](../auth/multi-identity-auth.md) |
| 账号安全简化、密码设置/修改/删除 | [account-security-simplify](../auth/account-security-simplify_2026-11-29.md) |
| 普通用户账号统一/解绑边界 | [account-binding-boundaries](../auth/account-binding-boundaries_2026-11-29.md) |
| 管理员发起、小程序确认关联 | [admin-mini-binding](../auth/admin-mini-binding_2026-11-28.md) |
| 用户小程序绑定 | [user-mini-binding](../auth/user-mini-binding_2026-11-29.md) |
| Web 微信 OAuth/UnionID | [wechat-web-unionid](../auth/wechat-web-unionid_2026-11-28.md) |
| 四域生产切换 | [UNIFIED_WEB_PRODUCTION_2026-11-21](../auth/UNIFIED_WEB_PRODUCTION_2026-11-21.md) |

## 当前实现注意

- 管理端 `admin-frontend/src/lib/api/client.ts` 把 access token 存在 `sessionStorage`。这与“只存内存”的旧规则不同，属于待治理的实现事实；不要据此扩大持久化范围。
- 功能开关默认关闭：`WECHAT_WEB_ENABLED`、`AUTH_EMAIL_ENABLED`、`USER_MINI_BINDING_ENABLED`/`USER_MINI_BINDING_CLIENT_READY`、`ADMIN_MINI_BINDING_ENABLED`/`ADMIN_MINI_BINDING_CLIENT_READY`。生产是否开启必须查环境。
- 不允许因邮箱相同自动合并账号；不允许静默覆盖学习数据；不允许小程序签发 Admin JWT。
- 普通用户可选密码不等于开放管理员自注册。

## 历史证据

`auth/evidence/` 保存登录、绑定、滑块验证、四域切换和审查的截图/JSON/日志。它们是日期证据，不是当前配置。
