# 多身份认证与四域入口

> 更新时间：2026-12-30（当前源码核对）
>
> 当前范围：
> - 2026-12-30：普通用户首次设置密码不再要求填写登录账号；后端静默生成并持久化稳定随机别名（`mg-...`），已有本站已验证邮箱时优先以邮箱作为重新登录标识，未验证邮箱不能用于密码登录。普通用户密码策略为至少 8 个 Unicode 码点、至多 72 个 UTF-8 字节，不再强制大小写/数字组合；Admin 密码策略保持独立不变。
> - 普通用户与 Admin 仍是彼此隔离的身份域；Admin 不通过小程序关联、网站 OAuth 或 UnionID 获得登录能力或权限。
> - 网站微信 OAuth + UnionID 已实现，`WECHAT_WEB_ENABLED` 默认关闭；开启后用于网站微信登录、已登录 Web 用户绑定及微信 step-up。网站 AppID 对应 `wechat_web` 身份，不得与小程序的 `wechat` 身份混用。
> - 普通用户 Web 与小程序已有账号的“账号统一”通过双端认证、六位码和显式同意完成，`USER_MINI_BINDING_ENABLED` + `USER_MINI_BINDING_CLIENT_READY` 默认关闭；它会把受支持的学习数据显式迁移至当前小程序账号，与 OAuth 的自动身份接续不是同一流程。
> - Admin Web 与小程序学习账号的关联通过双端确认完成，`ADMIN_MINI_BINDING_ENABLED` + `ADMIN_MINI_BINDING_CLIENT_READY` 默认关闭；无需网站 OAuth 或 UnionID，只写 `app_user_admin_bindings`，不合并学习数据、不签发 Admin JWT、不新增 Admin 登录方式。
> - 2026-11-29 发布记录显示生产已部署至 `v33_detached_wechat`，用户端与管理端两组小程序关联开关均已开启，`WECHAT_WEB_ENABLED=false`；实际环境仍以运行时配置和发布记录为准。
>
> 历史记录：2026-11-20/21 阶段曾记录“所有绑定只在 Web”“小程序不做任何绑定确认”“微信 Web 方式待定/无入口”“不做显式账号统一”等约束；它们已被 2026-11-28/29 的双端确认与 UnionID 实现替代，不再代表当前能力。下文第 6.2、7 节继续按日期保留当时发布与验证证据。

## 1. 身份边界

- `users.id` 继续拥有练习、错题、复习、番茄钟与知识点掌握度等学习数据。
- `user_auth_identities` 保存普通用户登录身份，唯一键为 `provider + namespace + subject`，同时限制同一用户在同一 provider/namespace 下只绑定一个身份。
- 小程序微信身份使用 provider `wechat`、namespace `WECHAT_APP_ID`、subject openid；网站微信身份使用 provider `wechat_web`、独立网站 AppID/openid。`users.openid` 已可空，仅作为迁移兼容字段。
- `user_wechat_union_bindings` 保存经服务端微信授权验证的 `(namespace, unionid) → user_id` 映射；它不是独立登录方式，不允许覆盖或自动合并属于不同用户的既有身份。`user_wechat_union_bindings` 与 `user_auth_identities` 共同约束微信跨端归属。
- `user_detached_wechat_identities` 保存解绑微信身份的不可逆摘要，阻止旧微信重新静默注册；不保存明文 OpenID/UnionID。
- GitHub 身份仅按稳定数字用户 ID 识别，不使用可变 login 或邮箱定位账号。
- 邮箱身份只接受本站 OTP 验证后的规范化邮箱；GitHub 返回邮箱不自动成为本地邮箱登录身份。
- 可选账号密码凭据保存在 `password` provider 对应的 `user_password_credentials` 表，通过 `identity_id` 绑定单一普通用户身份；普通用户密码不写入 `users`。对应的 `password`/`user` 身份 `subject` 为规范化登录名：旧客户端自定义用户名仍兼容，新用户首次设置时由后端静默生成 `mg-...` 稳定随机别名；已验证邮箱可作为密码登录入口，未验证邮箱不可。
- 同一邮箱可以分别存在于普通用户和 Admin 身份域，不产生跨域关联或权限。
- `users.lifecycle_status`、`user_identity_tombstones` 与解绑摘要防止注销或解绑身份重新注册；封禁、注销或 `merged` 账号均不能借新登录方式绕过。
- `user_consent_acceptances` 按用户、协议类型和版本记录同意事实。

普通用户可使用邮箱 OTP、GitHub、小程序微信登录和可选账号密码；网站微信登录/绑定需开启 `WECHAT_WEB_ENABLED` 并配置独立网站应用与 `WECHAT_OPEN_PLATFORM_NAMESPACE`。Admin 仍使用独立用户名/密码，并可通过已验证邮箱 OTP 登录；Admin 与普通用户之间不存在自动身份合并。

## 2. 普通用户入口

登录协议的版本来源、客户端构建、生产配置与升级/回退要求统一见[客户端协议版本与登录发布检查](../operations/client-consent-release.md)。当前 `validate_registration_consent` 严格比较两份版本；小程序旧包和浏览器旧产物不会随 API 部署自动更新。协议过期必须由用户重新阅读并确认，不自动补同意或替换版本重试。该约束针对普通用户入口，Admin 独立登录需另行验证。

用户 Web 与小程序共用 `/api/v1`：

| 能力 | 接口 |
| --- | --- |
| 邮箱 OTP 开始/验证 | `POST /auth/email/start`、`POST /auth/email/verify` |
| 微信登录 | `POST /auth/login` |
| GitHub 登录 | `POST /auth/github/start`、`GET /auth/github/callback` |
| Web refresh/logout | `POST /auth/web/refresh`、`POST /auth/web/logout` |
| 小程序 refresh | `POST /auth/refresh` |
| 账号密码登录/注册 | `POST /auth/password/login`、`POST /auth/password/register/start|verify` |
| 账号密码设置/修改/重置 | `POST /auth/password/set`（消费 step-up token）、`DELETE /auth/password`、`POST /auth/password/change`、`POST /auth/password/reset` |
| 绑定邮箱 | `/users/me/identities/email/bind/start|verify`（start 需 step-up token，重发可复用有效 `challenge_id`） |
| step-up | `/users/me/identities/email/step-up/start|verify`、`POST /users/me/identities/wechat/step-up/verify`；GitHub 为 `/users/me/identities/github/step-up/start|result`；网站微信为 `/users/me/identities/wechat/web/step-up/start|result` |
| 更换邮箱 | `/users/me/identities/email/change/start|verify` |
| 绑定 GitHub | `POST /users/me/identities/github/start`（请求体必须携带 `step_up_token`） |
| 网站微信 OAuth（条件开放） | `GET /auth/wechat/capabilities`、`POST /auth/wechat/start`、`GET /auth/wechat/callback` |
| 网站微信绑定（条件开放） | `POST /users/me/identities/wechat/start`（需当前 Web 会话与 step-up）、`POST /users/me/identities/wechat/web/step-up/start|result` |
| 用户 Web↔小程序账号统一（条件开放） | Web：`GET /auth/mini-binding`、`POST /auth/mini-binding/start|status|cancel`、`POST /auth/mini-binding/captcha/slider/start|verify`；小程序：`POST /auth/admin-binding/lookup|decision|status`（按请求类型分流） |
| Admin↔小程序学习账号关联（条件开放） | Admin：`/api/admin/v1/auth/wechat-binding*`；小程序：`GET /api/v1/auth/admin-binding/current`、`POST /api/v1/auth/admin-binding/lookup|decision|status|unlink` |
| 解绑 | `DELETE /users/me/identities/{identity_id}`，请求体携带 `step_up_token` |
| 关联解绑（条件开放） | Web 管理员：`DELETE /api/admin/v1/auth/wechat-binding`（当前管理员密码）；小程序账号所有者：`POST /api/v1/auth/admin-binding/unlink`（`kind=admin|user`、当前用户会话、新鲜 `wx.login` 与关联摘要） |

普通用户首次设置密码时只输入新密码并完成滑块确认，不填写登录账号。`POST /auth/password/set` 在同用户锁和同一事务中创建 `password`/`user` 身份与凭据；无 `username` 或为空白时由后端生成无个人信息的随机别名，规避已有身份与墓碑并对唯一约束碰撞最多尝试 8 次，失败不留下半成品。登录名一旦生成，在登录、OAuth 刷新、修改或重置密码时保持不变；删除密码按现有生命周期移除对应身份和凭据，之后重新设置可生成新的唯一别名。设置响应在保留 `status`/`reauthentication_required` 的同时返回最终登录标识 `login_account`、`login_account_type`（`email`/`username`）和 `email_verified`：存在本站已验证邮箱时优先返回规范化邮箱，否则返回生成的别名或旧客户端提交的规范化用户名。邮箱密码登录只接受 `verified_at` 非空的 `email` 身份；既有密码的登录校验仅保留 bcrypt 72 字节上限，不受新设置策略影响。管理员密码仍独立使用 12 位且含大小写字母和数字的策略。

登录和注册共用前端入口。邮箱或 GitHub 首次验证可直接创建用户；客户端在发起验证前必须确认当前用户协议与隐私政策版本。新身份已属于其他用户时拒绝绑定；普通身份绑定不会自动合并两个既有账号，只有下方单独列出的显式账号统一流程才会迁移学习数据。

邮箱、GitHub、账号密码和网站微信身份管理入口均仅在用户 Web 提供。小程序登录仍仅支持微信一键登录，不提供邮箱/GitHub/账号密码登录，也不签发 Admin JWT；但小程序 `subpackages/account/admin-binding` 同一确认页会按 `request.kind` 承载管理端关联确认与普通用户 Web/小程序账号统一确认，二者只消费一次性关联请求/短码并依赖服务端开关，不能替代登录身份管理。

`/auth/email/start`、`/auth/email/verify` 与身份邮箱验证请求的 `client` 现仅接受 `web`；旧的 `client=miniprogram` 邮箱 OTP 入口返回 422，不再签发小程序邮箱会话。

2026-11-21 的旧直接绑定/挑战方案已废止：旧 `POST /users/me/identities/wechat/bind*`、`POST /auth/wechat/bind/confirm` 等路由保持未注册（404）。当前双端确认使用 `admin_mini_binding_requests`、`user_mini_binding_requests` 的独立短码/状态机，不恢复旧挑战表或旧路由。

至少保留一种已验证登录身份，身份变更在同一用户锁内串行执行。身份变更接口仍接收一次性 `step_up_token`；当前 Web 账号设置主流程通过有效 access token、同用户 HttpOnly refresh Cookie 和一次性滑块调用 `/api/v1/auth/account-approval`，服务端确认存在可保留的已验证身份后签发单次操作授权。该授权代表“当前浏览器会话同意本次操作”，不代表再次证明邮箱、GitHub 或微信身份所有权；新增邮箱仍须真实 OTP，绑定 GitHub/微信仍须完成对应 OAuth。旧的 GitHub/微信身份 step-up 接口保留兼容，不能把新审批授权表述为身份所有权证明。邮件绑定 start 在操作授权/有效 bind challenge 之前不查询目标邮箱归属，绑定到其他账号的地址只在 verify 返回统一冲突，start 不能用于枚举已注册邮箱。换邮箱、解绑、绑定和解绑等安全变更会撤销既有 access/refresh 会话；换邮箱或解绑后要求重新登录，首次绑定邮箱会签发新会话。

### 2.1 普通用户类型与活跃端

- 用户类型按当前 `user_auth_identities` 集合及有效管理端 Web 绑定实时计算：`email`、`github`、`password`、`wechat_web` 或有效 `app_user_admin_bindings` 形成 Web 能力；仅 `wechat` 且无 Web 能力为 `miniprogram`；同时具备 `wechat` 与任一 Web 能力为 `both`；无身份为 `unknown`。内部合并的 `merged` 用户在列表中排除。
- `users.registration_source` 记录首次创建账号的端（`web` 或 `miniprogram`），一次写入，不因后续绑定、解绑或登录改变；历史数据无证据时为 `NULL`。
- `users.last_active_client` 与 `users.last_active_at` 仅在成功签发普通用户会话时更新，允许值为 `web` / `miniprogram`；同一端 5 分钟内节流，写入失败不影响登录，旧时间戳不能覆盖新记录。
- 用户类型与活跃信息只用于运营识别，不参与鉴权、RBAC 或数据归属；Admin 会话不写普通用户活动。

### 2.2 网站微信 OAuth 与 UnionID（已实现，默认开关关闭）

- 独立配置 `WECHAT_WEB_ENABLED`、`WECHAT_WEB_APP_ID`、`WECHAT_WEB_APP_SECRET`、`WECHAT_WEB_CALLBACK_URL` 与 `WECHAT_OPEN_PLATFORM_NAMESPACE`；网站 AppID 必须不同于小程序 AppID，回调固定为用户 Web 主机 `/api/v1/auth/wechat/callback`。
- `GET /auth/wechat/capabilities` 无缓存返回当前是否可用且不泄露凭据；`POST /auth/wechat/start` 在协议同意后发起 OAuth，`GET /auth/wechat/callback` 由服务端消费一次性 state、换取 `openid`/`unionid`。缺少 `unionid` 或 ownership 冲突均拒绝。
- 已有普通用户在 Web 绑定微信时先完成 step-up，再通过 `POST /users/me/identities/wechat/start` 发起；现有微信可完成 Web step-up。网站微信登录只接续已有 UnionID/身份归属，找不到归属时返回 `wechat_not_linked`，不会静默新建或合并账号。
- `user_wechat_union_bindings` 保证 `(namespace, unionid)` 与 `(user_id, namespace)` 各自唯一；同一 UnionID 命中其他既有用户时返回冲突，不自动合并学习数据或身份。
- 该模块已包含在已部署代码与 v29 数据表中，但 `WECHAT_WEB_ENABLED` 默认 `false`；是否向用户开放只能以目标环境开关及配置校验结果为准。细节见 [Web 微信授权与 UnionID 关联](wechat-web-unionid_2026-11-28.md)。

### 2.3 用户 Web 与小程序账号统一（显式合并，双端确认）

- 能力开关为 `USER_MINI_BINDING_ENABLED` 与 `USER_MINI_BINDING_CLIENT_READY`，两者及微信小程序配置同时满足才开放；默认均为 `false`。`GET /auth/mini-binding` 只调用 `require_movable_source` 检查源账号是否具备迁移资格（已有小程序归属、成功合并历史或解绑微信身份的账号会被阻止），命中时返回 `can_start=false` 与 `blocked_reason`；其余成功响应只含 `enabled/account/request`，不会预跑完整冲突扫描。学习同步任务是否结束、未完成会话、唯一约束、未登记数据域与两端数据重叠在 `lookup` 预览（`merge.plan`）和 `decision` 确认阶段检查，任一异常 fail closed。
- 已登录 Web 用户经滑块票据、`accept_unification=true` 与显式统一说明生成六位码；已登录小程序学习账号输入短码/请求 ID并明确同意，同时提交一次性微信 code 证明当前微信身份。两个请求分别由 Web 与小程序的真实会话控制，不能仅凭短码登录。
- 确认后校验两端账号、现有学习数据、唯一约束、未结束会话与 outbox/投影状态；仅支持集可审计地迁移到当前小程序账号，任一未登记数据域、进行中任务、同步冲突或身份冲突均 fail closed，不覆盖。
- 源 Web 账号置为 `lifecycle_status=merged`，其受支持学习记录和身份迁移至目标账号；不自动回填、不拆分已合并记录，也不允许把同一批历史记录再次迁往其他微信。完成会撤销旧会话，Web 需重新登录；解绑微信不会拆分学习记录。实现与发布证据见 [用户端双端确认](user-mini-binding_2026-11-29.md)。
- 小程序账号所有者可用 `POST /api/v1/auth/admin-binding/unlink`、`kind=user`、当前用户会话、新鲜 `wx.login` 证明和 `user_link_key` 解除普通 Web 身份关联；后端不拆分已合并的学习记录，并撤销既有用户会话，响应返回 `reauthentication_required=true`。

### 2.4 Admin 与小程序学习账号关联（双端确认，不合并学习数据）

- 能力开关为 `ADMIN_MINI_BINDING_ENABLED` 与 `ADMIN_MINI_BINDING_CLIENT_READY`，并依赖小程序 AppID/Secret；默认均为 `false`。原管理会话、当前密码/角色权限、会话水位与滑块票据一起约束 Web 端发起，不依赖网站 OAuth、UnionID 或 `super_admin` 身份。
- Admin Web 在 `/api/admin/v1/auth/wechat-binding` 创建请求；已登录小程序学习账号通过 `/api/v1/auth/admin-binding/lookup|decision|status` 查看脱敏请求并使用一次性微信 code + 明确同意确认。当前新请求在小程序确认事务内同步校验原 Admin 会话并完成 `pending → bound`；旧 `mini_confirmed` 状态仍可由 Web `/complete` 完成。
- 关联写入 `app_user_admin_bindings`，每名管理员与每名学习用户各至多一条；绑定、审计、请求终态与必要的学习会话撤销在同一事务提交。它不合并学习数据、不签发 Admin JWT，学习用户仍不能访问 `/api/admin/v1`，也不新增 Admin 登录方式；但 `require_app_permission` 会依据有效映射动态查询对应启用 Admin 账号的当前角色权限，授权访问使用该依赖的受限 App 管理路由（例如 `/api/v1/imports/*`、`/api/v1/ai-import/generate`）。Web 管理员通过 `DELETE /api/admin/v1/auth/wechat-binding` 解绑时须校验当前管理员密码；小程序账号所有者也可通过 `POST /api/v1/auth/admin-binding/unlink`、`kind=admin`、当前用户会话、新鲜 `wx.login` 证明与 `admin_link_key` 解绑。两种路径都写管理员审计，删除映射后这些动态权限立即失效，保留管理员账号、微信身份、学习数据与学习会话。细节见 [管理员双端确认关联](admin-mini-binding_2026-11-28.md) 和[关联操作发布记录](../operations/releases/profile-binding-layout-avatar-2026-11-29.md)。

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

### 6.1 当前身份相关迁移与部署状态（2026-12-29 核对）

- `v29_wechat_union_binding`：新增 `user_wechat_union_bindings`，只记录服务端验证过的跨应用 UnionID 归属，不回填无法证明的历史映射。
- `v30_admin_mini_binding`：新增 `admin_mini_binding_requests`，承载 Admin Web 与小程序学习账号的双端确认状态机。
- `v31_audit_learning_analytics`：新增 `user_security_events` 及 `user-security:read`、`learning:read`、`learning:detail` 权限。
- `v32_user_mini_binding`：新增 `user_mini_binding_requests`；PostgreSQL 同时安装 `reject_merged_user_write` 触发器，阻止写入已 `merged` 源账号的归属数据。
- `v33_detached_wechat`：新增 `user_detached_wechat_identities`，保存解绑微信身份的不可逆摘要；有保护记录时拒绝破坏性降级。
- 当前源码 Alembic head 为 `v38_notification_channels`。2026-11-29 生产发布记录已升级到 `v33_detached_wechat`，`USER_MINI_BINDING_ENABLED`、`USER_MINI_BINDING_CLIENT_READY`、`ADMIN_MINI_BINDING_ENABLED`、`ADMIN_MINI_BINDING_CLIENT_READY` 为 `true`，`WECHAT_WEB_ENABLED` 为 `false`；运行时状态仍应以目标环境和发布记录核验。
- 2026-11-28/29 的绑定功能与验收证据分别见 [管理员双端确认关联](admin-mini-binding_2026-11-28.md)、[Web 微信授权与 UnionID 关联](wechat-web-unionid_2026-11-28.md)、[用户端双端确认](user-mini-binding_2026-11-29.md) 与 [账号边界发布记录](../operations/releases/account-boundaries-2026-11-29.json)。

### 6.2 v24/v26 历史发布记录（按日期保留）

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

## 7. 历史验证边界（2026-11-20 至 2026-11-22，按日期保留）

以下项目只代表对应日期和提交的验证证据，不覆盖 2026-11-28/29 新增的 UnionID、管理员双端确认、用户账号统一或解绑摘要边界；当前功能的测试与发布证据以上节链接为准。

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
