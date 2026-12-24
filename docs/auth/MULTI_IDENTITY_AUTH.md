# 多身份认证与四域入口

> 2026-11-28 最新范围修订：仅管理员 Web 与小程序学习账号的自助关联改为双端确认，允许专用小程序确认页和短码入口，无需网站应用或 UnionID。管理员最终确认与解绑仍在 Web，学习数据不合并，小程序不签发 Admin JWT、不新增登录方式。实施与发布要求见 [管理员双端确认关联](ADMIN_MINI_BINDING_2026-11-28.md)。下文“不做任何小程序确认”是历史约束，已在本功能范围内被替代；普通用户网站 OAuth/UnionID 不随本轮改变。

> 2026-11-28 当前任务：用户已确认网站应用 OAuth + UnionID 的 Web 微信方案，本地实现见 [Web 微信授权与 UnionID 关联](WECHAT_WEB_UNIONID_2026-11-28.md)。功能默认关闭，未部署；旧小程序绑定确认方案仍废止。下文“方式待定/无入口”为旧轮次记录，以本补充和当前代码为准。

> 更新时间：2026-11-20
> 2026-11-21 用户纠正：所有绑定和身份管理在 Web；小程序认证仅微信一键登录，不包含绑定确认或邮箱/GitHub 登录。微信 Web 绑定方式待定，旧小程序挑战方案已从本地源码移除，尚未发布该纠正。用户 Web 与 Admin 共用 `admin-frontend/`，旧 Web 工程已在本地授权删除。生产数据库现为 v25；21:56:24 的实际发布仍为前端 `f101d59d`、后端 `b4394006`，详见 [统一工程生产记录](UNIFIED_WEB_PRODUCTION_2026-11-21.md)。下述旧轮次验证按历史证据理解。

## 1. 身份边界

- `users.id` 继续拥有练习、错题、复习、番茄钟与知识点掌握度等学习数据。
- `user_auth_identities` 保存普通用户登录身份，唯一键为 `provider + namespace + subject`，同时限制同一用户在同一 provider/namespace 下只绑定一个身份。
- 微信身份的 `namespace` 使用当前 `WECHAT_APP_ID`，`subject` 为 openid；`users.openid` 已可空，仅作为迁移兼容字段。
- GitHub 身份仅按稳定数字用户 ID 识别，不使用可变 login 或邮箱定位账号。
- 邮箱身份只接受本站 OTP 验证后的规范化邮箱；GitHub 返回邮箱不自动成为本地邮箱登录身份。
- 同一邮箱可以分别存在于普通用户和 Admin 身份域，不产生跨域关联或权限。
- `users.lifecycle_status` 与 `user_identity_tombstones` 防止注销身份重新注册；封禁账号仍不能借新登录方式绕过。
- `user_consent_acceptances` 按用户、协议类型和版本记录同意事实。

普通用户默认使用邮箱 OTP、GitHub 或微信登录；Web 另提供账号密码入口（`v25_user_password_auth`），其 `password` 与 `email` 身份均归入 Web。Admin 仍使用独立用户名/密码，并可通过已验证邮箱 OTP 登录。

## 2. 普通用户入口

用户 Web 与小程序共用 `/api/v1`：

| 能力 | 接口 |
| --- | --- |
| 邮箱 OTP 开始/验证 | `POST /auth/email/start`、`POST /auth/email/verify` |
| 微信登录 | `POST /auth/login` |
| GitHub 登录 | `POST /auth/github/start`、`GET /auth/github/callback` |
| Web refresh/logout | `POST /auth/web/refresh`、`POST /auth/web/logout` |
| 小程序 refresh | `POST /auth/refresh` |
| 账号密码登录/注册 | `POST /auth/password/login`、`POST /auth/password/register/start|verify` |
| 账号密码修改/重置 | `POST /auth/password/change`（校验当前密码）、`POST /auth/password/reset`（消费 step-up token） |
| 绑定邮箱 | `/users/me/identities/email/bind/start|verify`（start 需 step-up token，重发可复用有效 `challenge_id`） |
| step-up | `/users/me/identities/email/step-up/start|verify`、`POST /users/me/identities/wechat/step-up/verify`；GitHub 为 `/users/me/identities/github/step-up/start|result` |
| 更换邮箱 | `/users/me/identities/email/change/start|verify` |
| 绑定 GitHub | `POST /users/me/identities/github/start`（请求体必须携带 `step_up_token`） |
| 微信 Web 绑定 | 方案待定，目前无可用入口；旧直接绑定及挑战 start/status/cancel/confirm 五条路由已从本地源码移除 |
| 解绑 | `DELETE /users/me/identities/{identity_id}`，请求体携带 `step_up_token` |

登录和注册共用前端入口。邮箱或 GitHub 首次验证可直接创建用户；客户端在发起验证前必须确认当前用户协议与隐私政策版本。新身份已属于其他用户时拒绝绑定，首期不做账号和学习数据自动合并。

邮箱和 GitHub 绑定入口仅在用户 Web 提供；小程序仅提供微信一键登录，不提供任何绑定确认、绑定码、邮箱/GitHub 登录或账号身份管理入口。微信 Web 绑定方式待用户后续确定，当前不开放。

`/auth/email/start`、`/auth/email/verify` 与身份邮箱验证请求的 `client` 现仅接受 `web`；旧的 `client=miniprogram` 邮箱 OTP 入口返回 422，不再签发小程序邮箱会话。

旧“Web 发起、小程序确认”方案已废止：确认页、挑战服务、小程序码服务、专用 schema、Web 生成/复制/轮询 UI 与五条相关路由已在本地删除；不再以发布小程序确认页解决历史 `invalid page`。已有微信身份、微信一键登录与学习数据保留，不做迁移或自动合并。用户未主动提出小程序开发需求前，不恢复这些功能，也不自行实施替代绑定方案。

至少保留一种登录身份；解绑的 step-up 必须来自准备保留的具体身份，身份变更在同一用户锁内串行执行。新增登录方式（首次绑定邮箱、绑定 GitHub）同样要求 step-up，避免被盗 access token 被升级为持久账号访问；邮件绑定 start 在 step-up/有效 bind challenge 之前不查询目标邮箱归属，绑定到其他账号的地址只在 verify 返回统一冲突，start 不能用于枚举已注册邮箱。换邮箱、解绑、绑定和解绑等安全变更会撤销既有 access/refresh 会话；换邮箱或解绑后要求重新登录，首次绑定邮箱会签发新会话。

### 2.1 普通用户类型与活跃端

- 用户类型按当前 `user_auth_identities` 集合实时计算：仅 `email`、`github` 或 `password` 为 `web`；仅 `wechat` 为 `miniprogram`；同时具备微信与任一 Web 身份为 `both`；无身份为 `unknown`。
- `users.registration_source` 记录首次创建账号的端（`web` 或 `miniprogram`），一次写入，不因后续绑定、解绑或登录改变；历史数据无证据时为 `NULL`。
- `users.last_active_client` 与 `users.last_active_at` 仅在成功签发普通用户会话时更新，允许值为 `web` / `miniprogram`；同一端 5 分钟内节流，写入失败不影响登录，旧时间戳不能覆盖新记录。
- 用户类型与活跃信息只用于运营识别，不参与鉴权、RBAC 或数据归属；Admin 会话不写普通用户活动。

## 3. OTP

- 6 位安全随机数字，有效期 5 分钟。
- 重发间隔 60 秒；新码发布后旧码失效。
- 单个挑战最多 3 次错误，超限失效。
- 摘要存储，不记录明文 OTP；用途、身份域、邮箱和挑战上下文隔离。
- 邮箱、IP、用户域和管理员域分别限流；Redis 不可用时 fail closed 返回 503。
- 发码先取得重发锁，再原子检查并同时预留各级额度；冷却或任一额度拒绝时不增加任何计数。预算拒绝会释放本次取得的锁；重发请求不能耗尽其他用户的全站预算。
- `AUTH_EMAIL_ENABLED=true` 时生产启动校验 SMTP 主机、端口、TLS 模式、发件邮箱和账号/密码成对配置。
- 验证码邮件与通知共用 MemoGrad 极简 HTML 版式，仅保留用途标题、可复制验证码、动态有效期和“请勿转发验证码。非本人操作，请忽略。”。管理员邮件保留独立主题前缀与“管理员”标识；纯文本副本保留相同关键信息。不改变发码、限流和校验逻辑。

生产真实 TLS 1.3／SMTP AUTH 235、应用发送路径及上线后邮箱发码 200 已通过；SPF、MX、DMARC DNS 存在。收件箱、正确 DKIM selector／实际收件头和供应商配额仍待确认，SMTP 接受不等于收件成功。

## 4. Admin 生命周期

- 新建管理员、代重置密码仅允许 `super_admin`；后端在 RBAC 之外再次校验角色。
- 新建或代重置使用临时密码，JWT `scope=password_change` 仅允许首登改密接口。
- Admin 历史邮箱统一迁移为未验证；必须先密码登录，再到 `/security` 提交当前密码并验证邮箱，之后才能使用 OTP 登录。恢复 Token 绑定当前密码/已验证邮箱指纹，相关凭据变化后不可再使用。
- 已登录管理员可验证、更换邮箱；换邮箱撤销旧会话。
- 已验证邮箱可用于忘记密码后的独立重置，并撤销旧会话。
- Admin 创建、代重置、邮箱变更、恢复和强制登出需要审计，且不得记录密码、OTP 或恢复 Token。

Admin OTP 接口位于 `/api/admin/v1/auth/email/*`。Admin refresh Cookie 为 host-only、`HttpOnly`、`Secure`（HTTPS/生产）、`SameSite=Lax`，不得设置跨子域 `Domain`。

## 5. 域名与会话

| 主机 | 页面 | API |
| --- | --- | --- |
| `xzshub.top` | 用户 Web | 同源 `/api/v1` |
| `admin.xzshub.top` | Admin Web | 同源 `/api/admin/v1` |
| `api.xzshub.top` | 不提供前端页面 | 小程序 `/api/v1`、静态资源、WebSocket |
| `www.xzshub.top` | 301 到 apex，保留 path/query | 不提供 |

用户 Web 与小程序的 access/refresh 机制不同：浏览器 refresh 使用 apex host-only Cookie，小程序继续使用返回的 refresh token。Admin 与用户 Token 的签名根、audience、路由依赖和 Cookie 均隔离。

普通用户只读浏览 Admin 题库与知识图谱时，不把用户 JWT 升级为 Admin JWT，也不创建 `readonly_admin` RBAC 角色或第三套只读会话。普通用户继续使用用户 token 与 `/api/v1/auth/web/refresh`；题库/图谱复用原 Admin 读取接口，由后端分别验证 Admin/用户身份，并只对普通用户开放明确的方法/路径白名单和安全投影。旧的独立只读方案见 [普通用户只读浏览：历史独立只读方案](ADMIN_READONLY_2026-11-21.md)。

共享 Web client 的 `scope` 只选择业务 URL 前缀；刷新依请求发起时的认证身份域和会话版本选择接口，普通用户调用 `/api/admin/v1/questions` 仍使用用户 refresh。身份切换后，旧请求的 401、刷新、登录和 bootstrap 结果不得覆盖或清除新会话。普通用户列表与详情同时要求题目已审核、启用及所属科目启用。

GitHub 固定回调在用户 Web 主机：`https://xzshub.top/api/v1/auth/github/callback`。OAuth 同时使用浏览器 HttpOnly state Cookie、S256 PKCE 与一次性服务端状态；绑定/step-up 固定用户及会话撤销水位。

历史题目、公式、头像 URL 不因域名调整批量改写。静态资源由对应主机反代到同一 FastAPI，云存储签名 URL 保持真实存储地址。

## 6. 迁移与部署

Alembic `v26_user_client_boundary` 在 `users` 上新增可空的 `registration_source`、`last_active_client`、`last_active_at`，并增加注册来源/活跃端合法值与活跃端-时间成对 CHECK 约束。历史数据保持 `NULL`，不按当前身份回填；升级和回滚均在 SQLite 临时库验证通过。

2026-11-22 07:12（Asia/Shanghai）生产已完成 `327d72c9` 发布与 v26 迁移。app／worker／scheduler／Admin／用户 Web 全部替换为新镜像，八容器 running 且重启数 0；`alembic current/heads` 为 v26，`alembic check` 无新增操作。备份、回滚镜像、数据库/契约/域名验证与剩余验收见[普通用户端边界生产发布](USER_CLIENT_BOUNDARY_DEPLOY_2026-11-22.md)。

Alembic `v24_multi_identity_auth`：

1. 新增普通用户身份、注销身份墓碑和协议接受记录。
2. `users.openid` 改为可空，新增 `lifecycle_status`。
3. 将真实微信身份回填到原用户 ID，排除注销占位和 `dev_*` 身份。
4. Admin 新增规范化邮箱、验证时间与 `must_change_password`；历史邮箱不继承验证状态。
5. 不改变原用户 ID、学习记录或其他业务数据归属。

生产顺序必须先构建包含 v24 的应用镜像，再使用新镜像执行 Alembic；发布前需完成数据库备份、恢复验证、四域证书 SAN、DNS、微信 request/upload/download/WebSocket 白名单和 GitHub/SMTP 控制台配置。源码通过测试不等于生产已切换。

2026-11-20 15:48:18 生产已切换为 `v24_multi_identity_auth`，app／worker／scheduler／Admin／用户 Web 与独立四域 Nginx 运行，真实 GitHub／SMTP 配置已注入；三个角色配置校验及实际生产 `alembic check` 通过。准备备份在生产同版 PostgreSQL／pgvector 隔离恢复后升级成功；正式停写另做最终备份，80 张既有业务表按原列集合指纹迁移前后完全一致，5 个微信身份仍指向原用户及 AppID／openid。历史 Admin 验证状态仍为未验证。

`python3 deploy/scripts/check-auth-domains.py xzshub.top --timeout 5` 已 **11/11 通过**，www 保留 path/query 做 301，各身份域的 401／隔离 404 正确。第三轮只有 2/11、缺少配置和 web 容器的观察为发布前历史，详见原报告。当前完整事实与剩余验收见[生产发布记录](AUTH_DOMAIN_PRODUCTION_2026-11-20.md)。

## 7. 本地验证边界

已通过：

- 空库 → v24 SQLite 全量迁移、外键检查、用户 ID 与学习设置保持、真实微信回填及墓碑排除；`current/heads` 均为 v24。
- SQLite `alembic check` 没有报告 v24 新表／字段漂移，但仍报告 14 项既有旧表 BigInt、索引和外键差异，因此该项不计为全绿。
- OTP、多身份、Admin 生命周期、Origin 隔离与认证 API 定向 pytest。
- Admin `typecheck`、Lint、2200 个 Vitest 测试和生产构建。
- 用户 Web `typecheck`、Lint、Vitest 和生产构建；Playwright 在 1280、390 与 320 像素宽度检查登录页，普通与协议错误状态均无横向溢出。GitHub 登录使用 GitHub Brand Toolkit 官方白色 Invertocat SVG，工作区文件与官方下载包逐字节一致。
- 小程序 AGENTS 所列全部 Node 回归、API 契约、路由转场和冷启动登录恢复回归。
- 第二轮私有 PostgreSQL 15.20 从 v23 升 v24，`current/heads/check` 全绿；v23 合成数据备份恢复后再次升级和 check 通过，并发解绑保留最后一种身份。未安装 pgvector，不替代向量服务和生产数据验收。
- 第二轮真实本地 SMTP plain/SSL/STARTTLS、拒收/超时，真实 Redis 额度原子预留与故障拒绝；本地 Nginx 1.24.0 的语法和 15 项路由、Compose 2.40.3 config 通过。没有启动生产版本容器。
- 第三轮补充本地 SMTP SSL/STARTTLS 内 AUTH、账号拒绝与不受信证书拒绝；本地模拟 GitHub provider 的真实 HTTP socket 验证 PKCE、code/profile 交换与拒绝场景；四域检查工具 9 项单测通过。

仍待真实账号／平台验收：

- GitHub start、S256 PKCE、host-only state Cookie、取消回调已通过；最终 token 无效 code 探针返回预期 `bad_verification_code`，authorize 为 302 到 GitHub 登录页。真实用户授权、成功回调与登录／刷新／退出尚未完成。
- SMTP AUTH 和生产发码已通过，实际收件箱、邮件头 SPF／DKIM／DMARC 与配额尚未完成；邮箱验码及绑定／换邮箱／解绑仍需持有邮箱的本人参与。
- 微信平台白名单、开发者工具／模拟器／真机及新小程序包发布尚未完成；现有 www API 地址会进入 canonical 301，不声称旧包兼容通过。
- 真实身份操作与学习数据的端到端业务验收尚未完成；已证明迁移保持全部既有业务数据与微信身份归属、542 个既有静态文件及 196 项公网资源检查通过。
- 回退前置条件与 v24 兼容镜像 current/heads 已验证；未实际回切生产、降级或恢复生产数据库，不计为整栈回退完成。

第三轮最新验证为认证定向 127 项、域名工具 9 项、PostgreSQL 集成 2 项、SMTP/Redis/GitHub transport 16 项（合计 154 项），用户 Web 完整 check 的 5 项测试与最终浏览器 13 状态通过。上一提交审查 No findings。登录错误定位、换邮箱验证后焦点返回、长昵称与长邮箱反馈已细化；详见第三轮报告。首轮 121 项、番茄钟 264 项、Admin 2200 项和小程序 11 组脚本为历史验证，未计入本轮。
