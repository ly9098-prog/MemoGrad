# 多身份认证与四域入口审查、优化记录

> 2026-11-20；工作树：`<workspace>`。
> 本地提交：`ed186da34d68a35c90f08f6f9fed6b6533fa4e96`；分支 `codex/auth-domain-platform`；提交后工作树干净。
> 用户授权范围：代码审查、一轮界面优化、本地提交。尚未推送、部署、执行生产迁移或开通第三方服务。
> **后续更正（文档扫描 2026-12-29）**：下表“解绑必须证明保留身份”描述的是 2026-11-20 当时实现。2026-11-29 账号安全流程简化后，当前 Web 主流程以有效会话、同用户 HttpOnly refresh Cookie 和一次性滑块经 `/auth/account-approval` 签发单次操作授权，不再重新证明待保留身份的所有权；新增邮箱仍须 OTP、第三方绑定仍须 OAuth，最后一种身份保护不变。当前口径见 [多身份认证](multi-identity-auth.md) 与 [账号安全简化](account-security-simplify_2026-11-29.md)。

本轮直接审查完整任务差异及相关调用、模型、迁移、部署与测试；审查阶段只读，随后进入修复和优化阶段。下列发现均已修复；未发现仍未处理的 P0/P1。验证范围和模块边界见后文，不据此宣称生产验收完成。

## 发现与修复

| 优先级 | 发现及触发条件 | 处理结果与主要源码 |
| --- | --- | --- |
| P1 | GitHub 回调使用 API 子域，浏览器 host-only refresh Cookie 无法供 apex 用户站点恢复会话 | 回调固定为 `USER_WEB_BASE_URL + /api/v1/auth/github/callback`；配置校验拒绝 API 子域回调。`auth_oauth.py`、`github_oauth_service.py`、`production_config_validator.py` |
| P1 | OAuth state 未绑定发起浏览器，且缺少 PKCE；并发回调可能重复读取状态 | 增加 HttpOnly host-only state Cookie、S256 challenge、服务端 verifier；消费状态必须原子删除成功；绑定与 step-up 校验用户状态和会话撤销水位。`auth_oauth.py`、`github_oauth_service.py` |
| P1 | 并发解绑可各自通过身份数量检查，移除最后一种身份；微信解绑后旧 openid 仍可能恢复该身份 | 先锁定同一用户，再读取和变更身份；解绑微信清空遗留 openid；注销身份也遵循同一串行化边界。`identity_service.py` |
| P1 | 换邮箱挑战可提交到绑定接口，同一账号可出现多个同类邮箱 | 消费挑战时校验操作上下文；ORM 与未发布 v24 同时增加 `(user_id, provider, namespace)` 唯一约束；换邮箱固定原邮箱并处理并发占用。`auth_identity_bind.py`、`auth_identity_security.py`、`user_auth.py` |
| P1 | 解绑的安全验证可以来自将被移除的身份，且网页缺少 GitHub step-up 路径 | step-up 绑定具体身份、会话水位和一次性消费；解绑必须证明保留身份；增加 GitHub step-up start/result 与网页入口。`user_auth_service.py`、`auth_identity_security.py`、`security-settings.tsx` |
| P1 | 已签发的 Admin 密码恢复 Token 在密码或已验证邮箱变更后仍可使用；邮箱激活没有再次核对密码 | 恢复上下文固定当前凭据指纹；激活请求必须提交当前密码，并补齐审计。`admin_email_auth_service.py`、`admin_auth_email.py`、Admin `/security` |
| P1 | 生产 worker/scheduler 未收到新增的必需浏览器 Origin，启动校验会失败 | 三类后端角色均注入用户/Admin Origin；新增 Web CI 检查；全量发布先创建新前端 upstream，再重建 Nginx；各主机详细 readiness 限制一致。Compose、CI、部署脚本、Nginx 模板 |
| P2 | 更换邮箱开始时消耗 step-up，之后无法重新发送验证码 | 允许持有同用户、同目标与同原邮箱的有效挑战继续重发，不重新授予敏感操作权限。`auth_identity_security.py`、`email_otp_service.py` |
| P2 | 迁移与运行时邮箱规范化不一致，宽松 local part 允许地址分隔符 | 统一保留 local part 大小写、规范化域名；限制 dot-atom、长度及非法字符。`email_address.py`、v24 |
| P2 | 用户 Web access token 过期后不能透明刷新，延迟响应可能在退出后恢复旧会话 | 共享一次 refresh、请求最多重试一次；认证版本阻止陈旧响应回写；临时网络失败保留当前认证状态。`api.ts`、`auth-store.ts` |
| P2 | 小程序有绑定 API，但用户没有可达入口完成微信/邮箱关联 | 首页增加“账号与登录”；复用已有登录页面的邮箱 OTP 与微信动作完成主动绑定。核对原用户、阻止账号切换后的延迟响应写入，冲突时保留原会话。小程序 home/login 与恢复契约测试 |
| P2 | 番茄钟快照未限定当前微信 AppID，且邮箱用户被写入伪造的微信快照 | 仅从当前 namespace 的微信身份读取；没有该身份时保留 NULL，不伪造 openid。补充两类回归并运行受影响的番茄钟测试。`pomodoro_service.py` |

同时修复了认证会话测试没有初始化身份表、注册模型导入遮蔽 FastAPI app 的夹具问题；未将测试夹具失败冒充业务失败。

## 一轮界面优化

- 用户登录继续采用已确认的蓝灰暗色与单列极简结构：文字品牌、登录标题、官方 GitHub 按钮、分隔线、邮箱 OTP、协议。没有增加小程序 logo、模式切换或常驻说明。
- 使用 GitHub Brand Toolkit 原始白/黑 Invertocat SVG，分别用于登录动作与浅色账号页；两份文件均与官方下载包逐字节一致。
- 统一验证码重发倒计时，发送后自动聚焦；协议在新标签页打开以保留验证码状态；补齐用户与 Admin 登录、激活、恢复、改密表单在请求期间的输入/切换禁用，以及错误与成功反馈。
- 手机控件保持 44/48px 操作高度；改善小字号、长邮箱换行和长昵称两行上限；账号页删除无用动效和遗留样式。Admin 保留原有蓝灰方向。
- 小程序绑定复用现有表单和会话写入逻辑，没有额外引入 UI 依赖。

## 本轮验证

| 验证 | 实际结果 |
| --- | --- |
| 认证/API/生命周期/配置/Nginx/SQLite 迁移定向 pytest | 121 passed；1 条既有 Starlette/httpx 弃用提醒 |
| 番茄钟生命周期、快照、归属和学习日统计 pytest | 264 passed；2 条既有 `utcnow` 弃用提醒 |
| Python | `compileall`、全应用 Ruff correctness、56 个变更 Python 文件严格 Ruff、25 个新增 Python 文件格式检查通过 |
| Admin | `npm run check` 通过：类型检查、Lint、2200 个 Vitest、生产构建；Lint 有 72 条非阻断提醒，任务触及文件中的两条 effect 提醒已在 base 存在 |
| 用户 Web | `npm run check` 通过：类型检查、Lint、5 个 Vitest、生产构建 |
| 小程序 | 11 组 Node 脚本全部通过，包含 AGENTS 所列脚本、API 契约、20 项登录/绑定恢复用例、首页提示与路由转场、31 项历史渲染回归；变更页面 JS 语法检查通过 |
| 真实临时 Redis | 5 组检查通过：12 请求并发发码只投递一次；12 请求并发验码只成功一次；第三次错误使挑战失效；12 回调并发消费 state 只成功一次；Redis 停止后 OTP fail closed |
| 浏览器 | 本地 Playwright 覆盖 1280、390、320px 登录布局、协议错误、长邮箱 OTP、自动聚焦、账号首页、邮箱安全验证、更换邮箱表单与 Admin 邮箱入口；无横向溢出，最终页面无 JavaScript 异常。API 为本地模拟响应，不代表第三方联调 |
| 界面检测 | 本周期只运行一次手动 Impeccable detector，结果 `[]`；后续长昵称两行上限用浏览器计算值确认 |
| 其他工件 | Bash 语法、Compose/CI YAML 解析、官方图标字节核对和 `git diff --check` 通过；无 Docker/Nginx 二进制，未运行容器与 `nginx -t` |

临时 Redis 只监听本地独立 Unix socket，没有连接或清理生产 Redis，检查完成后已停止。

## 未完成的环境验收

真实 GitHub OAuth、SMTP/SPF/DKIM/配额与收件箱投递、PostgreSQL v24 迁移及恢复演练、四域 DNS/证书、生产 Compose/Nginx、微信开发者工具/真机与平台白名单仍未验收。SQLite 全迁移回归通过；既有 `alembic check` 所报告的旧表结构差异不在本轮修复范围，不把它记为全绿。

## 模块边界

OAuth 身份解析下沉至 `github_identity_service.py`，路由只处理 state、回调和 Cookie；注销身份的摘要与查询独立于可用身份变更。OTP 的发布/失败清理与验码预算分别聚合在专用函数；换邮箱授权由认证服务承载。最终通过 AST 检查，新增后端业务模块均不超过 300 行，函数均不超过 50 行；不将既有大模块的历史债务混入本轮。

## 核验来源

- [GitHub OAuth 授权与 PKCE](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)
- [OWASP OAuth2 Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html)
- [PostgreSQL 行锁](https://www.postgresql.org/docs/15/explicit-locking.html#LOCKING-ROWS)
- [GitHub 官方标识](https://brand.github.com/foundations/logo)

本地 `docs/` 与 `prompts/` 沿用仓库忽略策略，不强行加入 Git；代码、部署工件和相应测试进入本次任务提交。任务接续位置仍为 `prompts/tasks/current_task.md`。
