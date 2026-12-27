# 认证与四域入口第二轮审查、验收及界面优化

> 日期：2026-11-20；分支：`codex/auth-domain-platform`。
> 工作树：`<workspace>`。
> 审查基线：`ed186da34d68a35c90f08f6f9fed6b6533fa4e96`；本轮提交：`0177fea9d017b90eef1af32952aaf95d6a775016`；12 个路径，896 行新增、175 行删除，提交后工作树干净。
> 授权范围：代码审查、推进现有任务、联网调研后的第二轮界面优化、本地提交；未推送、部署或修改生产配置和数据。

## 审查结论与修复

本轮按 review-agent 只读审查上一轮完整提交及相关调用和测试，再进入修复。发现两项可复现问题，新增 6 个回归用例先失败、修复后通过；审查范围内没有仍未处理的发现。

| 优先级 | 触发条件与影响 | 修复与验证 |
| --- | --- | --- |
| P1 | OTP 在重发冷却和额度检查前递增 IP、邮箱和全站计数。连续被拒的重发或局部超限请求仍消耗全站额度，可阻断其他用户收码 | 先取得重发锁，再用 Redis Lua 原子检查并同时预留各级额度；任一级拒绝时全部计数保持不变，并释放本次取得的锁。本地 fallback 保留同样语义。`email_otp_service.py`、`cache.py`；本地与真实 Redis 并发回归均通过 |
| P2 | Admin 邮箱登录和恢复允许原始长度小于 128 的国际化地址进入服务；IDNA 规范化后超过服务长度限制，未捕获的 ValueError 导致 500 | 将服务校验纳入既有 ValueError 处理，返回 422；登录、恢复两个接口分别覆盖。`admin_auth_email.py`、`test_admin_auth.py` |

发码预算仍按既有发送尝试语义计数；本轮解决的是被冷却或额度策略拒绝的请求不应扣费。Redis 故障继续 fail closed，不切换到进程内额度规避限制。

## 调研与设计方向

先实读并查看热门开源项目的在线登录入口，再执行 impeccable、ui-ux-pro-max、unslop 的现有界面细化流程。2026-11-20 调研时 GitHub API 返回 Supabase 115,170 stars、Cal.com 50,234 stars；该数字只作为当日选样依据。

- [Supabase 源码](https://github.com/supabase/supabase)与[在线登录页](https://supabase.com/dashboard/sign-in)：全宽 GitHub 按钮、轻分隔和单列邮箱表单。
- [Cal.com 源码](https://github.com/calcom/cal.com)与[在线登录页](https://app.cal.com/auth/login)：将身份动作放在同一认证序列，保持控件尺度一致。
- [Vercel Login](https://vercel.com/login)：标题、身份动作和邮箱表单的克制层级。
- [GitHub Brand Toolkit](https://brand.github.com/foundations/logo)：保留前轮已取得并核对的官方 Invertocat SVG。
- [Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)和[OTP 实现](https://github.com/supabase/auth/blob/master/internal/api/otp.go)：交叉核对重发节流与配额边界；项目修复结论仍以本地 RED/GREEN 复现为依据。
- [Python 3.11 smtplib](https://docs.python.org/3.11/library/smtplib.html)：核对 SMTP_SSL、STARTTLS、异常及超时行为。

Firecrawl CLI 在本机不可用，已改用现有联网抓取与浏览器；没有将不可访问的社交/社区门页记作有效案例。

本轮沿用既有身份和布局，设计模式为 Operate：

- **Product：** 为考研用户提供同一学习账号的登录及身份管理入口。
- **Character：** 安静、准确、有秩序。
- **World：** 沿用 MemoGrad 的蓝灰夜间登录表面和现有学习工作台。
- **Moments：** 官方 GitHub 动作与发送验证码后的当前验证步骤承担视觉重点。
- **Signature：** MemoGrad 文字标识与同一位置连续完成的邮箱步骤，保持账号和学习记录的连续感。

## 第二轮界面变化

| 层面 | 实际变化 |
| --- | --- |
| 间距与布局 | GitHub 与邮箱主控件统一为 48px；GitHub 图文间距 12px。更换邮箱表单紧接已连接身份，避免移动端跨越安全验证侧栏后才找到当前表单 |
| 颜色与图标 | 暗色登录背景收敛为蓝灰，官方 GitHub 图标不重绘；输入焦点及文字选区覆盖全局绿色继承。错误和普通提示分开着色 |
| 文案与层级 | 收码后标题变为“验证邮箱”，当前步骤隐藏 GitHub 和分隔线；更换邮箱未完成安全验证时，主动作明确显示“先验证当前邮箱”并复用既有验证流程 |
| 字体与细节 | 标题权重收敛为 600，身份计数保持一行，长邮箱可换行；设置页操作保留至少 44px 高度 |
| 状态与交互 | 请求期间禁用协议勾选；邮箱面板打开、挑战切换和 step-up 收码后聚焦相应输入。提交一次性安全凭证时立即清除本地已验证状态，避免显示已消费凭证仍可用 |
| 视觉与动效 | 保留已确认的极简单列、蓝灰轻玻璃与文字品牌，不添加图片、装饰、图标依赖或常驻说明；没有增加新动效 |

视觉验收只进行首轮桌面/手机批量检查与一次最终确认。最终 9 个状态覆盖 1280×800、390×844、320×568，均无横向溢出或 pageerror；所采集按钮/输入高度不低于 44px。登录、协议错误、长邮箱验证码、自动聚焦、账号、安全验证、更换邮箱发送及一次性凭证界面均走通；API 为本地模拟响应，不等同第三方联调。Impeccable detector 最终结果为 `[]`。

截图、布局指标与日志在 [第二轮证据目录](evidence/2026-11-20-round2/)；例如[桌面登录](evidence/2026-11-20-round2/login-desktop.png)、[320px 验证码](evidence/2026-11-20-round2/email-code-phone.png)、[手机换邮箱](evidence/2026-11-20-round2/security-change-phone.png)。

## 原待办的本地验收推进

### PostgreSQL 15.20

复用仓库 OwnedPostgres/owned_process，启动本任务专属临时数据库，不接受现有连接、数据目录或生产 URL：

1. 空库迁移至 v23，写入合成旧用户、管理员及番茄钟设置，执行 pg_dump 备份。
2. 升级到 `v24_multi_identity_auth`；`alembic current/heads` 均为 v24，`alembic check` 全绿。
3. 验证旧用户 ID、openid、微信身份归属及学习设置一致；历史 Admin 邮箱保持未验证。
4. 将 v23 备份恢复到另一个临时库，确认恢复后的 v23 数据，再升级 v24，`alembic check` 全绿。
5. 在真实 PostgreSQL 中并发解绑两种身份，只允许一次成功，最终保留一种已验证身份。

本地未安装 pgvector，迁移按既有策略跳过不可用的 vector 扩展；上述结果证明 v24 身份迁移与 ORM 合约，不代表生产全量数据、向量服务或原版本整栈回滚验收。恢复演练使用 v23 备份，没有执行 v24 downgrade。

### SMTP 与 Redis

- SMTP 使用真实本地 socket，覆盖 plain、SSL、STARTTLS 三种传输；临时自签名证书显式加入客户端信任并正常校验证书。
- 拒收与超时均转为既有安全错误；不输出供应商连接细节。
- 真实 OwnedRedis 验证 100 次冷却拒绝不扣全站额度，12 个并行其他用户严格遵守剩余预算，并保留 TTL。
- 前轮真实 Redis 的并发发码、单次验码、三次错误失效、OAuth state 一次消费和停机拒绝 5 组在本轮复跑通过。

本地 SMTP 不使用供应商账号、不向真实收件箱投递；SMTP AUTH、SPF/DKIM、发信域名、配额与主流邮箱可达性仍需实际环境验收。

### Nginx 与 Compose

用真实 Nginx 1.24.0 执行模板语法检查和 15 项路由验收，只替换临时域名、端口、loopback upstream 与临时四域证书：用户/Admin/API 边界、静态资源、www 301、HTTP→HTTPS 的 path/query、XFF 覆盖、HTML no-cache 与用户/API 两域 WebSocket 101 均通过。

Compose 2.40.3 使用示例环境和测试值执行 `config --quiet` 通过。没有 Docker daemon，没有 build/up 真实容器；本地 Nginx 1.24.0 与生产模板固定的 1.25-alpine 镜像不同，因此不代替生产容器验收。

## 本轮验证汇总

| 项目 | 结果 |
| --- | --- |
| 后端认证、配置、迁移、会话、Admin、注销与 Nginx 定向 pytest | 127 passed；1 条既有 Starlette/httpx 弃用提醒 |
| 私有 PostgreSQL 集成测试 | 2 passed |
| SMTP/Redis 传输集成测试 | 6 passed |
| pytest 合计 | **135 passed**；与上一轮 121/264 项结果分开统计 |
| Redis 并发/停机专项 | 5 组通过 |
| Python | 7 个变更文件严格 Ruff、4 个已格式化文件 format check、compileall 与新增业务函数 50 行预算检查通过；既有大文件仅格式化新增片段，未批量清理历史格式漂移 |
| 用户 Web | 最终 `npm run check` 通过：typecheck、Lint、5 个 Vitest、生产构建 |
| 浏览器 / Impeccable | 最终 9 状态通过；detector `[]` |
| 路由与工件 | Nginx 语法与 15 项路由检查、Compose config、CI YAML 解析、diff 空白检查通过 |
| CI 入口 | `reliability.yml` 固定清单加入 `test_multi_identity_postgres.py`、`test_auth_transports.py`；已本地执行，尚未在远程 CI 运行 |

本轮未修改 Admin 前端与小程序，未将上一轮 Admin 2200 项或小程序全量结果计入本轮测试数。临时浏览器、Web、PostgreSQL、Redis 与 Nginx 进程在各项验收后关闭；保留证据和构建缓存。

## 生产只读观察与剩余项

2026-11-20 公网 DNS、TLS 和 HEAD 检查：

| 域名 | 实际观察 |
| --- | --- |
| `xzshub.top` | DNS/TLS 校验通过；根路径返回 307 `/dashboard` |
| `www.xzshub.top` | DNS/TLS 校验通过；根路径返回 307 `/dashboard`，未实现规划中的 301 到 apex |
| `admin.xzshub.top` | DNS 可解析；TLS 证书主机名不匹配 |
| `api.xzshub.top` | DNS 可解析；TLS 证书主机名不匹配 |

这些观察说明新四域规划尚未上线。本地主目录认证相关环境变量只检查了是否存在，GitHub Client ID/Secret、SMTP 主机、账号、密码及发件邮箱均未提供；未读取或输出凭据值，也不据此推断生产凭据状态。

仍待完成：

- 真实 GitHub 应用、授权与回调；真实 SMTP AUTH、收件箱、SPF/DKIM 和配额。
- 生产四域证书 SAN、www canonical，以及目标 Nginx/Compose 容器运行。
- 微信平台白名单、开发者工具、模拟器与真机。
- 经独立授权的生产备份、恢复、迁移、发布，以及身份/学习数据/历史静态资源全链路验收。

任务状态见 `prompts/tasks/current_task.md` 第 13 节。本地 `docs/`、`prompts/` 沿用既有 Git 忽略策略，没有强行加入本次提交；代码、CI 和测试共 12 个任务路径进入提交。
