# 认证与用户

[← 返回 API 规范索引](../API_SPEC.md)

## 认证

### POST `/auth/login`

小程序微信 code 登录。请求必须同时提交当前协议版本和同意事实：

```json
// Request
{
  "code": "wx_login_code",
  "accepted_terms": true,
  "agreement_version": "2026-12-26",
  "privacy_version": "2026-12-26"
}

// Response
{
  "access_token": "jwt_token_string",
  "refresh_token": "refresh_token_string",
  "expires_at": 1790000000,
  "user": {
    "id": 1,
    "nickname": "考研人",
    "avatar_url": "https://...",
    "email": "user@example.com",
    "email_verified": true,
    "identities": []
  }
}
```

首次微信身份验证自动创建用户。响应字段以 `TokenResponse` 和 `UserResponse` 为准。

登录错误使用统一 `{"error": {"code", "message", "retryable"}}` 契约：微信 code 无效或已消费时返回 `401 WECHAT_LOGIN_CODE_INVALID`（`retryable=false`），提示用户重新点击微信登录；微信登录配置缺失、网络失败或上游服务异常返回 `503 WECHAT_LOGIN_UNAVAILABLE`，`retryable=true`，提示检查网络后重新发起。错误响应不包含微信上游详情、AppSecret 或原始异常。code 是一次性凭证，客户端不得在网络或服务故障后自动重放同一 code。

邮箱登录/注册：

1. `POST /auth/email/start` 提交邮箱（`client=web`）、协议同意与版本，返回 `challenge_id`、`expires_in`、`resend_after`。
2. `POST /auth/email/verify` 提交 `challenge_id`、6 位 `code` 与 `client`。
3. 仅 `client=web` 可用，返回 `WebTokenResponse` 并设置用户域名 host-only refresh Cookie；小程序邮箱 OTP 返回 422，小程序只使用 `POST /auth/login` 微信一键登录并接收 `TokenResponse`。
4. 已有邮箱身份进入原用户；首次验证自动创建普通用户；不得按相同邮箱静默合并两个既有用户。

GitHub：

- `POST /auth/github/start` 返回固定 GitHub 授权地址与一次性 state。
- 发起请求须提交 `accepted_terms` 与当前 `agreement_version`、`privacy_version`；缺失或过期分别返回 422 和稳定错误码 `REGISTRATION_CONSENT_REQUIRED`、`REGISTRATION_CONSENT_OUTDATED`。GitHub OAuth 未配置或 state 存储不可用时返回 503。`return_to` 仅接受站内路径，最长 2048 字符。Web 登录页收到过期错误时清除同意勾选并提示刷新后重新阅读同意，不自动重放旧版本。
- 回调固定于 `USER_WEB_BASE_URL` 下的 `/api/v1/auth/github/callback`，使用稳定 GitHub 数字 ID 登录/注册；发起浏览器的 host-only state Cookie、S256 PKCE 和服务端一次性 state 同时校验。
- 绑定入口只允许已登录用户调用；状态绑定用途与用户上下文。

身份管理接口见 `/users/me/identities/*`。更换邮箱、解绑、首次绑定邮箱、绑定 GitHub 以及密码设置/删除均要求一次性有效 `step_up_token`；修改密码改为校验有效 access token 与当前密码，重置密码需要单次操作授权。当前 Web 主流程通过 `/auth/account-approval/captcha/slider/start|verify` 与 `POST /auth/account-approval` 获取授权：后端校验有效 access token、同用户 HttpOnly refresh Cookie、滑块票据及可保留的已验证身份后签发单次会话操作授权；它不代表重新证明待保留身份的所有权。新增邮箱仍须 OTP，第三方绑定仍须 OAuth，旧 GitHub/微信身份 step-up 接口继续兼容。GitHub step-up 使用 `/users/me/identities/github/step-up/start` 与 `/result`；邮箱更换/绑定重发可提交原有效 `challenge_id`，仅能继续同一已授权变更。邮箱绑定 start 在操作授权校验前不查询目标邮箱归属，其他账号已绑定的地址只在 verify 返回统一冲突，因此 start 不能用于枚举邮箱。GitHub 绑定 start 的请求体必须携带 `step_up_token`，回调状态由该已授权 start 创建。邮箱绑定验证仅接受 `client=web`；身份变更后撤销既有 access/refresh 会话，至少保留一种身份。

账号密码（provider `password`）：

- `POST /auth/password/login` 接受用户名或邮箱作为 `account`，与邮箱 OTP、GitHub、微信身份共用同一用户；不存在的账号执行等成本 bcrypt 模拟，响应不区分账号状态。
- `POST /auth/password/register/start` 需滑块票据、协议同意和满足强度策略（≥12 位、含大写/小写/数字、≤72 字节）的密码；`/register/verify` 消费邮箱 OTP 后才做用户名/邮箱冲突检查。
- `POST /auth/password/change` 需要有效 access token 和当前密码，成功后撤销全部用户会话并删除 refresh Cookie。
- `POST /auth/password/reset` 需要有效 access token 与单次操作授权；当前 Web 流程由 `/auth/account-approval` 在有效 access token、同用户 HttpOnly refresh Cookie 和滑块校验后签发，旧版身份 step-up token 仍可兼容。成功后撤销全部用户会话并删除 refresh Cookie；仅持有被盗 access token 不能重置密码。

普通用户只读浏览：

- 普通用户继续使用 `/api/v1` 登录、refresh 与身份管理，不创建第三套只读 token。
- 题库/图谱读取复用 `/api/admin/v1` 原接口；后端先验证 Admin token，再独立验证普通用户 token，并只允许 5 条 `GET` 路径白名单；`HEAD`、版本历史、导出和写接口返回 403。
- 普通用户只得到已审核、启用和去敏后的数据；题目 `content` 会移除 `source_snapshot_url`、`visual_regions` 等 OCR/视觉元数据，响应不返回源文件/导入批次/审核字段；Admin 原响应与 RBAC 不变。
- 旧的 `/auth/admin-handoff` 与 `/readonly/*` 已退役，仅保留历史说明。

OTP 固定为 6 位、5 分钟、60 秒可重发、最多 3 次错误；邮箱/IP/身份域分别限流。Redis 或 SMTP 不可用时返回 503，不绕过验证。

### GET `/users/me`

获取当前用户信息。

### PUT `/users/me`

```json
// Request
{
  "nickname": "新昵称",
  "avatar_url": "https://..."
}
```

---
