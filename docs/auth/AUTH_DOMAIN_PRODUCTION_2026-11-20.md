# 认证与四域生产发布记录（2026-11-20）

北京时间 2026-11-20 **15:48:18** 完成生产运行切换，数据库已为 `v24_multi_identity_auth`。四域严格 HTTPS 检查 11/11、196 项历史静态资源 HTTP 与内容哈希检查通过。真实 GitHub 账号授权、邮箱收件箱和微信运行时仍待验收，不能将本次发布等同于全部身份业务流程验收完成。

本轮授权来自用户要求继续实际生产配置、备份恢复、v24 迁移、发布和验收，以及随后填写 SMTP／GitHub 配置并要求测试；未执行 Git push 或微信小程序上传发布。

北京时间 **17:45** 另行发布 Admin 个人信息与玻璃登录稳定提交 `c951c178`；四域复查仍为 11/11，Admin 页面与匿名 API 边界通过，216 个旧 Admin 静态资源全部保留。本次没有数据库迁移。生产服务器 `backend/.env` 中的 SMTP 授权码与 GitHub Client Secret 已按操作记录更新，SMTP AUTH／NOOP、GitHub 凭据探针、OAuth 起始与 callback／PKCE 均通过；认证配置与历史安全状态见私有安全档案。详细发布结果见 [ADMIN_PROFILE_LOCAL_2026-11-20.md](ADMIN_PROFILE_LOCAL_2026-11-20.md#生产发布)。

同日晚间追加 Admin-only 镜像 `sha256:3a0f624462d1e2e0f4babd3529c53e9cabe889ab3969c06af4ad96cdd3e6df95`，移除个人信息侧栏入口的选中与悬停蓝色背景；上一镜像保留为 `deploy-admin:before-sidebar-nohover-20261120`。Admin 全量检查、最终生产构建、实际公网 CSS 规则检查及旧静态路径保留校验通过，数据库与后端角色未变。

## 已生效的入口

| 域名 | 生产行为 | 验证 |
| --- | --- | --- |
| `https://xzshub.top` | 普通用户 Web；未登录根路径直接呈现用户登录；同源 `/api/v1` | `/login` 200；用户 API 匿名 401；Admin API 404 |
| `https://admin.xzshub.top` | Admin Web；密码与邮箱验证码登录；同源 `/api/admin/v1` | `/login` 200；Admin API 匿名 401；用户 API 404 |
| `https://api.xzshub.top` | 小程序 REST、静态资源与 WebSocket | 根路径 404；健康 200；用户 API 匿名 401；Admin API 404 |
| `https://www.xzshub.top` | 301 到 apex | `/login?from=domain-check` 完整保留 path／query |

四域 A 记录均指向 `<production-host>`。新证书 SAN 覆盖 apex、www、admin、api；有效期为 UTC 2026-11-20 05:55:32 至 2027-02-18 05:55:31。四域 HTTP ACME 挑战、新证书签发和严格 TLS 公网回读通过。证书继续使用现有文件名，私钥及旧证书只保留在受保护备份中。

新 Nginx 模板已通过 **force-recreate** 重新渲染并上线，语法检查通过；并非只 reload 旧 rendered 配置。认证与静态入口继续覆盖客户端自带的 X-Forwarded-For。

## 源码、构建与配置

认证业务基线提交为 `803d91c58430996d61a6ff71014ec87062beeeba`。本次修复用户 Web 锁文件后，最终本地提交为 **`b1b9d12b2de745a15f032c0eb25113da1bb8cc57`**，仅改变 `web-frontend/package-lock.json`，未推送。

生产源对照确认任务涉及的 35 个既有运行文件与认证父基线一致后，按清单同步 93 个运行／部署文件；另外两份生产私有差异保持。没有全仓覆盖、同步 `.env` 或覆盖并行小程序代码。最终清单在远端 `release/final-runtime-manifest.json`。

| 角色 | 最终镜像 ID | 构建方式 |
| --- | --- | --- |
| app／worker／scheduler | `sha256:0ed538dbd260d6f837883d12de11f55752730ccb6d0887c5c98d938300341ce7` | 实际旧 v23 镜像仅叠加 41 个认证运行／迁移文件，依赖保持；1,031 个 Python 路径散列一致 |
| Admin | `sha256:1d21eb91bd51cfc4d8f0859f7ca8f4ce328a2b2edb804de1f129d30ee79bb030` | 生产构建后，在启动前合入全部旧静态资源，再由新构建覆盖同名路径 |
| 用户 Web | `sha256:8c5f845a19e7f74711c948bc27897dbba2a3e0250a6a50b56bd0ce9378c57ca7` | 修正锁文件后的 Docker 生产构建 |

首次用户 Web Docker 构建在 `npm ci` 被锁文件的嵌套 `picomatch` 解析不一致拒绝。通过 `npm install --package-lock-only` 生成一致锁文件，直接依赖不变，未放宽安装校验；本地 clean install、typecheck、lint、5 项 Vitest 和生产构建通过，随后生产 Docker 构建通过。Admin 保留层首次使用 container builder 无法解析 daemon 本地镜像标签，命中镜像源 403；改用 Docker daemon 本地镜像构建成功，没有修改镜像源或关闭 TLS。

真实配置以键级合并写入生产 `.env`，权限 0600，未输出密码／Secret。新配置与 Compose JSON roundtrip 一致，三个后端角色生产配置检查通过；现网 app 回读确认邮箱启用、GitHub 凭据成对存在和 callback 精确匹配。

## 备份、恢复与迁移

受保护远端根目录：`<backup-dir>/auth-domain-20261120-803d91c5`，权限 0700。

- 保存原容器／镜像身份、原源码、环境及部署配置、证书和私钥；保留所有旧运行镜像与构建缓存。
- 准备归档 `database-prepare.dump` 为 **23,392,944 字节**，SHA256=`0f452ecb51325ae09beca45d8b4b55de31196559d0f9e20682c748f05d61bc41`，TOC 验证通过。
- 准备归档在 `--network none`、无宿主端口的临时数据库容器完整恢复。镜像与实际生产一致：**PostgreSQL 15.18／pgvector 0.8.6**。恢复后的 v23→v24、`alembic current/heads/check` 通过。
- 迁移演练按既有列集合核对 **80 张业务表**，行数与排序行摘要迁移前后完全一致。临时容器已移除，恢复数据目录保留。
- 正式切换先停止 app／worker／scheduler 写入，再生成 `database-cutover.dump`，同为 **23,392,944 字节**；SHA256=`9fe34706713f0cdbb55ecb5c76867af9a6ee0d31d8bff1cfedb96590a5cb4ef0`，TOC 通过。完整恢复演练针对准备归档，未把最终归档的 TOC 检查描述为再次完整恢复。
- 用新镜像显式执行生产 v24，随后 `alembic check` 通过。按停写前相同既有列集合，**80 张业务表指纹全部相等**；不将新增身份表计入“既有表不变”比较。
- 实际生产有 5 个历史用户，5 条微信身份均保持原 `user_id + AppID + openid` 对应；Admin 历史验证邮箱数为 0，未自动继承验证。只进行发码与授权起始探针，未创建测试用户或学习记录。

PostgreSQL 与 Redis 的容器 ID、镜像和数据卷保持原值。没有执行 Compose down、prune、schema downgrade 或恢复生产数据库。

## SMTP 与 GitHub 供应商验收

### SMTP

- 生产服务器对阿里云 SMTP 465 完成严格证书验证及 TLS 1.3；SMTP AUTH 返回 **235**，NOOP 返回 **250**。
- 通过候选实际 `email_delivery.send_auth_email` 代码路径，向配置的发件地址自发自收一封主题为 **`MemoGrad SMTP 验收 · 803d91c5`** 的测试邮件，供应商接受投递。
- 上线后调用真实 `POST https://xzshub.top/api/v1/auth/email/start`，同样仅发送至配置的发件地址：**200**，产生挑战，有效期 300 秒、重发间隔 60 秒；未输出 OTP 或挑战值，未完成验码登录。
- 发件域 SPF TXT 存在，内容为 `v=spf1 include:spf1.dm.aliyun.com -all`；MX 与 DMARC TXT 存在。DNS 存在性不等同于实际收件邮件 SPF／DKIM／DMARC 结果。
- 仅尝试 `aliyun._domainkey` selector 得到 NXDOMAIN，无法据此判断实际 DKIM 未配置；正确 selector、收件头 `Authentication-Results`、供应商账号配额及真实收件仍待确认。发件地址也不一定是有人查收的邮箱。

SMTP 地址与 TLS 模式已核对阿里云[官方 SMTP 接入点](https://help.aliyun.com/zh/direct-mail/smtp-endpoints)。

### GitHub

- 生产已注入用户填写的 Client ID／Secret，固定回调为 `https://xzshub.top/api/v1/auth/github/callback`。
- 真实 start 接口 **200**；授权地址为 GitHub，callback 匹配，S256 PKCE 存在；浏览器 state 与 Cookie 一致，Cookie 为 apex host-only、Secure、HttpOnly、SameSite=Lax，并限于 `/api/v1/auth/github`。取消授权返回预期 303。
- 初期两种 HTTP 客户端 token POST 曾读超时；同期 DNS、严格 TLS 和 GitHub API GET 成功。比较无效客户端、GET／POST、DNS 地址及本机出口后保留原始结果，未把超时误报成凭据错误，没有写入固定 GitHub IP、改 DNS 或传送 Secret 给公共代理。
- **最终现网实际 httpx transport** 使用已填凭据和刻意无效 code，**0.74 秒返回 HTTP 200／`bad_verification_code`**，为预期拒绝响应；GitHub authorize 接口 **302 到 github.com/login**。因此当前传输探针已通过，早期超时属于历史观察，不能继续写成当前持续阻塞，也不能由一次成功推断长期出口稳定性。
- 上述无效 code 检查没有获得 token、读取真实 GitHub profile 或完成用户登录。浏览器外部 provider 请求曾超时，现有 Linux 浏览器也没有用户的 GitHub 会话；真实用户授权与成功回调仍待验收。

核对了 GitHub 官方[授权流程](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)、[token 错误说明](https://docs.github.com/en/apps/oauth-apps/maintaining-oauth-apps/troubleshooting-oauth-app-access-token-request-errors)和[连接排查](https://docs.github.com/en/get-started/using-github/troubleshooting-connectivity-problems)，实读证据随本报告保存。

## 生产运行与浏览器验证

- app、worker、scheduler、Admin、用户 Web、Nginx 均运行，0 次重启、无 OOM；内部 live／ready 为 200，readiness `status=ok, degraded=false`。启动日志未检出 Traceback／FATAL／ERROR。
- 三个持久静态卷中题图 **306**、公式 **235**、头像 **1**，共 **542** 个既有文件无缺失、无哈希变化。
- Admin 新镜像保留全部 **187** 个旧静态文件且哈希一致，新构建 **154** 个文件完整；合并后共 **216** 个文件。实际公网对 187 个旧 Admin 文件逐项 GET／哈希验证，加上题图／公式／头像各 1 个样本在三个主机上的 9 项检查，共 **196/196** 通过。
- 真实生产 Chromium 在 1280px／390px 检查用户登录、Admin 密码和邮箱验证码，共 6 个状态，无横向溢出、无 pageerror。截图等待入场动画结束后采集。匿名 refresh 返回 401 属预期认证结果，未将浏览器控制台网络 401 描述为脚本异常或零网络错误。
- 页面、资源和身份边界探针没有替代真实管理员登录、邮箱验码、GitHub 授权、绑定／换邮箱／解绑或微信运行时验收。

## 回退入口与边界

`python3 <backup-dir>/auth-domain-20261120-803d91c5/release/rollback-runtime.py` 默认只检查前置条件；实际回退需显式添加 `--execute`。脚本根据数据库 revision 选择旧镜像或 v24 兼容旧镜像，恢复受保护原源码／配置及旧 Admin，保留扩展后的有效证书，不自动降级 schema 或恢复数据库。

v24 兼容旧镜像 `deploy-app:rollback-auth-v24-803d91c5`，ID=`sha256:88c92cf3a4cb9b1775a2837f3b7bd1907cdb14199d075a7957ab9ec7cead3063`，只给旧运行代码补入 v24 迁移及其导入模块。隔离恢复库 `current/heads` 通过；上线后回退前置条件检查也通过。**未实际切回生产，不称为整栈回退验收完成**；旧功能回退也不提供新版本的多身份功能。

## 后续人工与平台验收

1. 用本人 GitHub 账号完成一次真实授权、成功回调和会话刷新／退出。若需沿用原微信学习数据，先在原微信账号“账号与登录”中绑定邮箱，再用该邮箱进入 Web 并绑定 GitHub；首次直接 GitHub 登录会建立独立账号，首期没有自动合并。
2. 使用有人实际查收的测试邮箱确认收到验证码，并检查邮件头 SPF／DKIM／DMARC；在阿里云控制台确认 sender 状态、正确 DKIM selector、账号配额和发送统计。SMTP 接受不等于收件箱收到。需要真实账号完成登录、绑定／换邮箱／解绑及会话撤销后，才能勾选身份业务全链路。
3. 历史管理员先用密码登录管理端，在 `/security` 主动验证邮箱，再验收邮箱验证码登录。当前没有已验证的历史管理员邮箱；公开发码不会创建或激活管理员，账号仍仅由超管创建分发。
4. 微信平台配置 request／uploadFile／downloadFile 为 `https://api.xzshub.top`，socket 为 `wss://api.xzshub.top`，在开发者工具、模拟器和真机检查新 API、微信／邮箱登录、原账号学习数据及静态资源。本轮未访问平台控制台、覆盖 Windows 小程序工作区或上传发布；现有已发布小程序包尚未更新，旧 www API 地址现会命中 canonical 301，不能将四域服务器通过视为旧包兼容性通过。

## 证据

- 本地机器证据：[production-evidence.json](evidence/production-2026-11-20/production-evidence.json)、[四域 11 项](evidence/production-2026-11-20/production-domains-result.json)、[浏览器状态](evidence/production-2026-11-20/browser/acceptance.json)、[根路径入口](evidence/production-2026-11-20/browser/root-routing.json)。
- 本地证据仅包含脱敏结果、公开文档和无登录态截图，不包含 `.env`、OTP、Cookie 值、Secret、Token、私钥或容器全量 inspect。
- 远端保留两份数据库归档、源码／配置／证书归档、构建／迁移／日志、原始校验清单及恢复入口。目录内 `*.private.*` 只能在受保护现场读取，未复制进本地公开证据。
