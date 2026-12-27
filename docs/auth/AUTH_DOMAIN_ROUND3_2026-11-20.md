# 认证与四域入口第三轮审查、验收及界面优化

> 日期：2026-11-20；分支：`codex/auth-domain-platform`。
> 工作树：`<workspace>`。
> 审查目标：上一轮提交 `0177fea9d017b90eef1af32952aaf95d6a775016`，相对父提交 `ed186da34d68a35c90f08f6f9fed6b6533fa4e96` 的完整 12 路径差异。
> 本轮提交：`803d91c58430996d61a6ff71014ec87062beeeba`；8 个路径，500 行新增、26 行删除，提交后工作树干净。
> 授权范围：代码审查、推进现有任务、联网调研后的第三轮界面优化、本地提交。生产核对仅执行只读操作；未推送、部署、修改生产配置或执行生产迁移。

## 审查结论

**No findings.** 按 review-agent 对上一轮完整差异、相关调用及测试进行了只读审查，未发现符合“由该提交引入、可复现且应修复”条件的问题。审查完成后再执行本轮任务推进与界面细化，没有把既有界面问题列为上一提交的回归。

本轮浏览器检查发现长邮箱成功提示会撑宽 320px 页面，已修复；这属于本轮界面验收中确认的既有问题。真实供应商授权、投递和生产发布仍未验收，详见下文边界。

## 调研依据与设计方向

本轮先实读以下公开页面，再调整界面。调研来源与状态保存在 [sources.json](evidence/2026-11-20-round3/research/sources.json)。

| 来源 | 本轮用途 |
| --- | --- |
| [Supabase 登录页](https://supabase.com/dashboard/sign-in) | 核对 GitHub、分隔线与邮箱的单列认证顺序，保留现有极简结构 |
| [Cal.com 登录页](https://app.cal.com/auth/login) | 参考身份动作与邮箱表单的一致层级，不另建营销布局 |
| [shadcn/ui Input OTP](https://ui.shadcn.com/docs/components/base/input-otp) | 核对验证码输入的标签与状态；保留现有单输入控件，不引入组件依赖 |
| [WAI 表单反馈](https://www.w3.org/WAI/tutorials/forms/notifications/) | 区分字段错误与服务错误，将错误关联到具体控件并提供可执行反馈 |
| [GitHub OAuth 官方文档](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) | 核对 code exchange、回调与 PKCE 协议测试 |
| [Python 3.11 smtplib](https://docs.python.org/3.11/library/smtplib.html) | 核对 SMTP SSL、STARTTLS、账号认证与失败语义 |

Firecrawl CLI 不可用，搜索连接器返回额度限制，GitHub 仓库 API 返回限流；随后直接读取上述官方页面。未取得本轮实时 stars 数量，不用历史热度或未验证的数字作为设计依据。ui-ux-pro-max 本地检索用于表单标签、反馈和焦点外观；精确焦点返回查询未命中时采用 WAI 官方资料。

五行方向：

- Product：同一个 MemoGrad 学习账号的登录与身份管理。
- Character：安静、准确、有秩序。
- World：现有蓝灰登录与浅色 Mint 学习工作台。
- Moments：当前验证码步骤，以及安全验证后继续原操作。
- Signature：文字品牌与连续单列表单。

按 impeccable、ui-ux-pro-max、unslop 做有限细化，继续复用现有组件、认证状态和官方 GitHub SVG；不添加依赖。

## 第三轮界面变化

1. 登录错误区分邮箱、验证码和协议控件。未同意协议时仅标记并聚焦协议框，不再把邮箱误标为无效；网络或服务错误保留为整体反馈；验证码 400/422 错误定位到验证码。
2. 验证码步骤点击“更换”后，保留邮箱内容并返回邮箱输入焦点；首次打开登录页不主动抢焦点。字段标签从 13px 调整为 14px，错误边框只作用于对应字段。
3. 更换邮箱时完成安全验证后，返回已填写的新邮箱输入；请求进行中或仍处于安全验证码步骤时，避免邮箱表单争抢焦点。安全验证标签明确为“当前邮箱的 6 位验证码”。
4. 设置页昵称与用户 ID 分行显示。长昵称最多两行，`title` 保留完整内容；长邮箱反馈允许在容器内换行。

首轮批量浏览器检查中，320px 的安全验证成功提示将页面撑到 498px；为 flex 文本补充 `min-width: 0` 与 `overflow-wrap: anywhere` 后，最终同状态为 `scrollWidth=clientWidth=320`。保留 [首次溢出截图](evidence/2026-11-20-round3/step-up-first.png) 和 [最终截图](evidence/2026-11-20-round3/verified-return-narrow.png)。完成一次集中修复和最终确认后停止视觉迭代。

最终截图包括 [桌面登录](evidence/2026-11-20-round3/login-desktop.png)、[验证码错误](evidence/2026-11-20-round3/otp-error.png)、[窄屏安全验证](evidence/2026-11-20-round3/step-up-narrow.png) 与 [验证后继续换邮箱](evidence/2026-11-20-round3/verified-return-narrow.png)。

## 原待办的本地验收推进

### SMTP AUTH、证书与 GitHub 协议

复用第二轮本地真实 socket 测试设施，将 `test_auth_transports.py` 从 6 项扩为 16 项：

- SMTP SSL 与 STARTTLS 内执行账号认证，记录 TLS → AUTH → DATA 顺序；账号拒绝时不提交邮件。
- 不受信的 SMTP 证书被拒绝，不能通过关闭 TLS 校验掩盖问题。
- 通过本地模拟 GitHub provider 的真实 HTTP socket 核对 S256 PKCE、code/verifier、固定回调、客户端凭据和 profile 请求头。
- Token HTTP 拒绝或错误载荷不继续获取 profile；缺少稳定数字 ID 的 profile 被拒绝。

这些测试没有连接真实 GitHub 授权端，也没有向供应商 SMTP 或真实收件箱投递。真实 Redis 预算与私有 PostgreSQL 身份迁移测试在本轮一并通过；本地 PostgreSQL 15.20 不带 pgvector，不能替代生产数据及向量服务验收。

### 四域只读发布检查

新增纯标准库工具 `deploy/scripts/check-auth-domains.py`：

```bash
python3 deploy/scripts/check-auth-domains.py xzshub.top --timeout 5
```

工具并行执行 11 个无凭据 HTTPS GET，验证证书和主机名，不跟随重定向，不输出响应正文、Cookie 或凭据。检查用户与管理登录、API 无页面、未认证 401、跨身份域 404、www 保留 path/query 的 301，以及 API health。全部符合目标时退出 0；任一不符合时输出 JSON 并退出 1。它不识别前端构建版本，也不替代真实登录、Cookie 和业务链路验收。

新增 9 项单元测试覆盖 TLS 校验要求、跨域边界泄漏、旧重定向、path/query 丢失、TLS/超时和错误 CLI 域名输入。reliability CI 的固定清单已接入新测试；本轮只在本地执行，远程 CI 尚未运行。

## 验证结果

| 范围 | 本轮结果与证据 |
| --- | --- |
| 后端 | **154 passed**：原认证定向 127、域名工具 9、PostgreSQL 集成 2、SMTP/Redis/GitHub transport 16；[日志](evidence/2026-11-20-round3/backend.log) |
| Python 静态检查 | 3 个新增/变更 Python 文件严格 Ruff、format check、compileall 与 `git diff --check` 通过；新部署工具满足 300/50 AST 预算，最长函数 33 行 |
| CI 配置 | workflow YAML 解析通过，3 个认证测试路径均存在并携带 integration flag；[记录](evidence/2026-11-20-round3/yaml.log) |
| 用户 Web | `npm run check` 的类型、Lint、5 项 Vitest 与生产构建通过；[日志](evidence/2026-11-20-round3/web.log) |
| Impeccable | 一次手动 detect 返回 `[]`；[结果](evidence/2026-11-20-round3/impeccable.json) |
| 浏览器 | 最终 standalone 服务上 **13 个状态**通过；1280×800、768×1024、390×844、320×568；无横向溢出，所测按钮和非 checkbox 输入高度至少 44px，`pageErrors=[]`；[指标](evidence/2026-11-20-round3/metrics.json)、[日志](evidence/2026-11-20-round3/browser.log) |

浏览器覆盖登录四档、协议错误、服务失败、验证码错误、设置页、当前邮箱安全验证码、安全验证后返回桌面/窄屏、新邮箱验证码和仅绑定 GitHub 的账号。API 使用模拟响应；预期 401/503/400 会产生网络日志，不能表述为“控制台无错误”。本地 Python 为 3.12.3；CI 配置为 3.11，本轮未运行远程 CI。后端有 1 条既有 Starlette/httpx 弃用提醒，Web 有既有 Vitest 配置加载提醒；检查均成功退出。

首轮及第二轮的 Admin、小程序、Nginx/Compose 和备份恢复结果见 [首轮报告](AUTH_DOMAIN_REVIEW_2026-11-20.md) 与 [第二轮报告](AUTH_DOMAIN_ROUND2_2026-11-20.md)，不重复计入本轮数量。本轮未修改 Admin、小程序或后端业务模块。

## 生产只读核对与剩余项

### 公网四域

新增工具对生产实际运行，**仅 2/11 符合目标**，整体退出 1；这是当前发布缺口，不能计为本地单元测试失败。原始结果见 [域名检查 JSON](evidence/2026-11-20-round3/production-domains.json)。

| 观察 | 实际结果与含义 |
| --- | --- |
| `xzshub.top/login` | 200，TLS 校验通过；单凭状态不能证明新用户 Web 已部署 |
| 主域 `/api/v1/users/me` | 401，未认证状态符合目标 |
| `admin.xzshub.top`、`api.xzshub.top` | TLS 验证失败，未继续绕过校验证明路由 |
| `www.xzshub.top/login?from=domain-check` | 200，目标应为保留 path/query 的 apex 301；第二轮根路径观察为 307 `/dashboard`，两次路径不同 |
| 主域 `/api/admin/v1/auth/me` | 401，目标跨身份域阻断应为 404；这不等于已绕过管理员认证 |

### 容器、Nginx、迁移与配置

通过既有 SSH 连接执行只读核对，只保留运行状态、版本和配置存在性，不记录凭据值。结果见 [运行时 JSON](evidence/2026-11-20-round3/production-runtime.json)。

- 指定名称 `deploy-app-1`、`deploy-admin-1`、`deploy-nginx-1` 存在且运行；规划中的 `deploy-web-1` 不存在。本次没有据此推断所有其他命名的容器。
- Nginx 镜像为 `nginx:1.25-alpine`；`nginx -T` 成功退出，当前 `server_name` 为 `xzshub.top www.xzshub.top api.xzshub.top`，没有独立的 admin 主机配置。语法通过不等于目标隔离已部署。
- `alembic current` 成功退出，生产当前为 **`v23_database_consistency`**，尚非 v24。
- 当前 app 容器未提供 `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`、`SMTP_HOST`、`SMTP_USERNAME`、`SMTP_FROM_EMAIL`、`USER_WEB_BASE_URL`、`ADMIN_WEB_BASE_URL`；`AUTH_EMAIL_ENABLED` 未启用。这是当前进程配置的存在性检查，不推断服务器文件或外部控制台状态。

仍待完成：真实 GitHub 应用授权与回调、供应商 SMTP AUTH/投递、SPF/DKIM 和配额；四域证书与 DNS/路由生效、www canonical、生产用户 Web 容器；微信白名单、开发者工具和真机；经独立授权的生产备份恢复、v24 迁移、发布及身份/学习数据/静态资源全链路验收。

## 交付与接续

本轮 8 个代码路径按任务范围本地提交；临时 PostgreSQL/Redis、浏览器和 standalone 服务按所有权关闭，构建缓存与证据保留。`docs/` 与 `prompts/` 按现有忽略策略在主目录本地维护，没有 force-add，也不会随本轮提交推送。

当前任务入口：[current_task.md](../../prompts/tasks/current_task.md)（仓库根 `prompts/tasks/current_task.md`，不在 `docs/` 内）。生产发布仍需独立授权。
