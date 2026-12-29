# 管理员 Web 与小程序学习账号双端确认

日期：2026-11-28，Asia/Shanghai。最新重构提交 `5ccae6fd` 已于22:04完成生产核验，资料弹层和六格关联页已同步Windows；新发起请求在小程序一次明确确认后直接绑定，无需返回Web。生产两个绑定开关保持true，使用新版开发/体验版验收。生产同时保留独立学习分析发布 `7a79807e` 及v31迁移，全局版本标记不覆盖。本轮真实微信闭环仍待用户操作验收。此前双端确认、中断及恢复发布内容均为历史记录，最新状态见末节。

> 2026-11-29 后续状态更正：本文记录 2026-11-28 发布时的边界，当时只提供 Admin Web 密码解绑。当前实现另支持小程序账号所有者通过 `POST /api/v1/auth/admin-binding/unlink` 提交当前用户会话、新鲜 `wx.login` 与关联摘要，以 `kind=admin` 解除管理映射或以 `kind=user` 解除普通 Web 身份关联。删除管理映射会保留学习会话，只让 `require_app_permission` 动态检查的 App 侧权限立即失效；只有 `kind=user` 解除普通 Web 身份关联才撤销既有用户会话。有效映射可授予对应启用 Admin 账号的当前 RBAC App 侧能力（如 imports 路由），但不签发 Admin JWT、不能访问 `/api/admin/v1`。两条解绑路径的当前完整边界见 [多身份认证与四域入口](multi-identity-auth.md) 和[关联操作发布记录](../operations/releases/profile-binding-layout-avatar-2026-11-29.md)。下文旧表述按日期保留。

## 流程与边界

Web 个人中心完成滑块验证后，生成 5 分钟请求与 6 位易辨字母数字码；自助解绑仍要求密码。滑块票据绑定当前管理员 access 会话、专用用途及 IP，只能消费一次。新请求在原管理会话快照内保存 completion_mode=mini，发码即授权此码对应的小程序确认完成关联；仍复核管理 access/refresh 撤销、截止时间和权限快照，不签发管理登录凭据。

小程序首页头像资料弹层提供「Web 管理端授权」状态与入口。输入关联码后，用户显式点击「确认绑定」，前端安全读取请求并调用新的 wx.login；后端用 code2Session 验证当前学习用户对应 AppID/OpenID 的已验证微信身份，复用原事务完成关系、审计、学习 refresh 撤销和 bound，不再要求返回 Web 最后确认。单纯输入、打开页面或恢复登录都不会自动同意。小程序自动更新原学习用户的会话与角色，Web 轮询自动显示结果。

发布前未标记 completion_mode 的旧请求维持原双端确认契约，仍支持旧10位码与32位请求ID，不将旧授权静默扩大。新六格支持键盘输入与粘贴；输入旧10位码时显示兼容布局。关联码只存 HMAC，不持久化明文。

不需要网站应用、UnionID、超级管理员代绑或数据库操作。不合并/迁移学习数据，不注册新管理账号，不签发 Admin JWT，不新增小程序邮箱/GitHub 登录。普通用户网站 OAuth/UnionID 与原能力开关保留。个人中心继续复用现有布局，原标签平滑过渡保留。

微信官方登录流程已重新在线读取核对（HTTP 200，正文包含 `wx.login`、`code2Session`、OpenID 与 UnionID）：https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html 。短码及双端同意是本项目的业务授权协议，不是微信提供的管理员绑定接口。

## 状态、事务与会话

`admin_mini_binding_requests` 保存高熵请求 ID、短码 HMAC 摘要、原管理会话摘要、有效期、确认身份及账号快照。短码明文只在生成响应中返回，不持久存储到前端或服务端。新请求在小程序单次明确确认事务中完成 `pending → bound`（事务内经过 mini_confirmed），旧请求保持 `pending → mini_confirmed → bound`；活跃请求可取消或过期；重新生成会取消同一管理员旧活跃请求。

同一管理账号的请求变更先锁管理用户；目标已固定时，按学习用户、请求、关联记录的顺序加锁，与既有注销清理的 user → request 顺序一致，避免注销与最终确认互相等待。未固定目标的请求没有学习用户外键归属，首次确认在管理用户序列化下锁定目标后提交。兼容 SQLite 和 PostgreSQL，既有 `app_user_admin_bindings` 的双向唯一约束继续兜底。一对一关联、成功审计、学习 refresh 撤销和请求 `bound` 在同一数据库事务提交。完成响应丢失后，原管理会话可再次完成或查询，返回同一结果而不重复写审计。

完成前复核管理端密码摘要、角色及权限集合、access/refresh 撤销和有效期、NBF 及浏览器 refresh 指纹；复核学习用户可用性、已确认微信身份、学习会话 NBF 和有效期。其他扫码者不能替换或撤销已固定目标。解绑要求当前管理密码，删除关系并撤销学习会话，保留身份和数据，取消旧活跃请求。

Redis NBF 更新先于 DB commit，Redis 故障拒绝并回滚 DB。两者不是跨存储原子事务：NBF 已成功，而后续校验或 DB commit 失败时，学习用户可能额外退出，但没有半完成绑定；重新登录并明确同意后可重试原有效请求，或在 Web 取消重建。本轮测试覆盖提交失败恢复及提交期间过期回滚。

发起、短码尝试、轮询和确认分别按 IP、账号、请求限流。未知/过期码对非归属用户返回一致提示；原 Web 会话读取受保护状态。Web 轮询退避 3–15 秒，页面隐藏暂停，终态、取消与卸载停止；认证失效停止轮询并提示错误。小程序确认请求不自动刷新后重放一次性 code。

## 接口与文件

| 身份域 | 接口 | 行为 |
| --- | --- | --- |
| Admin | `GET /api/admin/v1/auth/wechat-binding` | 能力、当前正式关联及原会话活跃请求 |
| Admin | `POST .../start` | 消费当前会话的滑块票据并生成请求/短码 |
| Admin | `GET .../requests/{request_id}` | 原管理会话查询 |
| Admin | `POST .../complete` / `POST .../cancel` | 兼容旧请求最终确认 / 取消 |
| Admin | `DELETE /api/admin/v1/auth/wechat-binding` | 当前密码验证并自助解绑 |
| User | `POST /api/v1/auth/admin-binding/lookup` | 已登录学习用户查看脱敏请求；终态仅固定用户可读 |
| User | `POST /api/v1/auth/admin-binding/decision` | 一次性微信 code + 明确同意后直接绑定新请求 / 拒绝 |
| User | `GET /api/v1/auth/admin-binding/current` | 当前学习用户的真实 Web 关联、管理账号与可用状态；no-store |

2026-11-28 试用修订：Admin `POST .../captcha/slider/start` 和 `.../verify` 复用现有滑块组件与挑战服务，`POST .../start` 改收 `captcha_ticket`，不再接收密码。Mini decision/preview 对已确认的本人请求提供 `status_token`；`POST /api/v1/auth/admin-binding/status` 以 request_id 与只读凭证返回 state/expires_at，不需要旧学习 bearer，也不返回账号或授予权限。

旧管理员 `/callback`、`/preview` 及普通用户 OAuth callback 内的管理员桥接已移除。不能将旧 OAuth proof 用于新 `/complete`。

Web 控制器位于 `admin-frontend/src/components/profile/use-admin-mini-binding.ts`，展示组件沿用原管理员关联区块。小程序页面为 `subpackages/account/admin-binding/index`，在独立普通子包内注册，复用既有微信登录恢复机制。服务拆分为持久化请求、管理员会话、学习身份核验、明确同意和关联变更，避免循环依赖。

## 分阶段发布与回退

1. 生产授权后备份 PostgreSQL 与 Redis，记录当前镜像版本；保持两个新开关关闭，先部署后端/Web 并迁移唯一 head `v30_admin_mini_binding`。迁移从 v29 仅新增请求表，不回填、删除或合并用户。
2. 为支持生产验收，先在后端启用 `ADMIN_MINI_BINDING_ENABLED=true` 和 `ADMIN_MINI_BINDING_CLIENT_READY=true`，使用含确认页的开发版/体验版连接生产 API；CLIENT_READY 表示本轮验收客户端已具备代码，不作为正式版发布证明。在开发者工具和真实微信体验版验收未登录恢复、明确拒绝、双端确认、撤销、冲突、到期、重新登录角色更新及窄屏界面。小程序个人主体码 API 未经账号能力实测，本次 `qr_code=null`，完整流程使用手动短码；不宣称扫码可用。
3. 验收通过后发布含新确认页的小程序正式版本，核验正式页面路径可达与请求 API 域名。无需设置 `WECHAT_WEB_ENABLED=true`，但现有小程序 AppID/Secret 必须有效。此发布顺序按用户最新要求修正，取代此前“正式版发布验收后才开放入口”的循环前置条件。
4. 回退先关闭两个开关，保留学习身份、正式关联和审计。优先回退应用镜像，保留 v30 请求表；若需要降级迁移，确认备份后回到 v29，仅丢弃本轮短时请求，学习用户、微信身份、UnionID 映射及正式关系不受影响。
5. 不清理 Docker、Next 或 npm 构建缓存。Web/后端已发布，未发布小程序；恢复库真实 PostgreSQL 迁移回环及生产 PostgreSQL/Redis 就绪检查通过，真实微信绑定、并发锁及完整跨存储业务流程仍需单独验收，不由模拟数据替代。

## 本地验证记录

具体命令、结果与剩余外部验收写入任务计划的本轮执行记录；运行时证据包含浏览器模拟 API 与小程序 VM fixture，明确区别于真实微信授权。迁移测试验证 v29 → v30 → v29 → v30 及旧用户/身份/关系保持。

## 代码审查修复（2026-11-28）

- 管理员绑定授权失败使用专门的 `AdminBindingSessionInvalid` 异常；管理端继续返回 401，小程序接口将其转换为 409 并提示在 Web 重新发起。有效的学习会话不会因另一端授权失效而被清理；学习端自身认证失效仍返回 401，缓存不可用仍返回 503。
- 小程序决策在取得请求锁后、锁定调用者学习账号前核对固定目标，其他学习用户直接返回 409，不再产生固定用户 → 另一用户的交叉锁顺序。同意和拒绝均受此约束。已在线核对 [PostgreSQL 15 显式锁文档](https://www.postgresql.org/docs/15/explicit-locking.html) 关于统一多对象加锁顺序的说明；本轮以调用链守卫验证错误目标不会获取第二个用户锁，未替代真实 PostgreSQL 并发测试。
- 小程序返回前台时合并状态补读；旧查询、同意/拒绝或微信登录回调结束后只补发一次查询，恢复当前状态与倒计时，不重放一次性微信 code。卸载后取消补读，补读失败保留显式重试入口。
- 修复前新增的 10 个后端回归和 4 个小程序生命周期场景均复现失败；修复后后端绑定专项 41 项、OAuth/路由/注销/依赖方向回归 59 项通过。小程序专项 15 项，登录恢复、API 合约/依赖、包体及页面预算检查另 67 项通过。首页此前新增入口造成的 3 行预算超限通过整理简短状态对象修正，未提高预算。
- Ruff 检查与格式检查、修改业务模块 300/50 预算、JS 语法及 `git diff --check` 通过。此处为代码审查完成时的历史记录；后续提交、生产发布及验收开放见下文，构建缓存未清理。

## 生产发布中断历史（2026-11-28，Asia/Shanghai；已恢复发布）

- 用户授权提交并更新生产。实现提交 `21e78da8`；发布前生产 revision 为 `31391b83`，schema 为 `v29_wechat_union_binding`，八个业务容器正常，主机 3.6 GiB 内存、无 swap、可用约 1.2 GiB，磁盘剩余 8.2 GiB。
- 已备份 PostgreSQL、Redis、变更前源码、配置摘要和五个应用镜像。证据目录 `<backup-dir>/admin-mini-21e78da8-20261128/`；PostgreSQL SHA256 `cd97a2e4dc19c278e6a11708f74d7b118da29df593559fe920b8ff16012984ca`，Redis SHA256 `7164482cec92dfe1dd178473d7717a31f88a2c089ee5f888f03cdff448d9e5f6`。完整 PostgreSQL 备份已恢复至独立库 `adminmini_restore_21e78da8`，v29、13 个用户、13 个身份及 1 个关联可读。
- 只同步本次 18 个运行/迁移/Compose 文件；未覆盖生产 `.env`、证书或密钥。配置解析确认两个新开关均为 false。后端三个镜像构建完成；前端最后可见日志为编译成功、开始 TypeScript 检查。
- 随后 SSH 连接中断；多次重连均在 banner exchange 超时，公网 health 在 TLS 握手超时，通用外网探测正常。疑似构建资源压力，尚未取得主机日志确认。不能将本轮报告为部署成功。生产数据库迁移、业务容器替换、Nginx reload 和 `.deploy-revision` 更新尚未执行；未清理任何构建缓存。
- 需通过云控制台恢复主机访问并检查本次构建进程和资源状态，优先恢复旧版服务。后续构建应限制资源或在服务器外完成；再执行静态资源保留、恢复库迁移演练、显式生产迁移及容器更新、健康与配置验收。旧镜像标签为 `deploy-{app,worker,scheduler,admin,web}:before-adminmini-21e78da8-20261128`。本地状态证据：`docs/auth/evidence/admin-mini-release-2026-11-28/status.json`。

## SSH 恢复后生产发布验收（2026-11-28 16:06，Asia/Shanghai）

- 用户告知 SSH 已恢复后继续原授权发布。主机重启后旧版服务与公网健康恢复；未取得上次失联的确定原因，不将旧 OOM 日志当作本次失联证据。复用已完成的三个后端镜像，前端使用 `pa-rounded-bounded` 构建器，硬限 1.75 GiB、Node 堆 768 MiB，执行 `next build --webpack` 成功。两个站点复用同一构建产物，BUILD_ID 为 `PJ3P1Co_IJDjiszAXJyFR`。仅在证据目录生成临时 Dockerfile，仓库 Dockerfile 未变更；未清理构建缓存。
- 恢复库 `adminmini_restore_21e78da8` 完成 v29 → v30 → v29 → v30，87 张既有表逐表行数与内容 SHA256 全部保持。随后用新 app 镜像显式升级生产到唯一 head `v30_admin_mini_binding`；13 个用户、13 个身份及 1 个既有正式绑定的行数与内容摘要保持。新表三条外键、主键、短码唯一约束及 owner/state 索引核对通过，当前请求表为 0 行。
- 18 个发布文件与本地提交 SHA256 一致；三个后端镜像内 14 个发布文件逐一匹配。两个前端均有 46 条页面路由，同源 API 配置通过。生产 `.env`、deploy.sh 和 Nginx 模板摘要保持不变；Compose 与本次提交一致，现有 `GUNICORN_WORKERS=1` 保持。
- 保留旧静态资源后以 `up -d --no-deps --no-build app worker scheduler admin web` 替换五个应用容器，Nginx 语法检查及 reload 通过。未重建 PostgreSQL/Redis，未执行 compose down 或删除卷。八个业务容器运行正常、restart=0，app/PostgreSQL/Redis healthy，五个应用启动日志未发现 Traceback、AttributeError、ModuleNotFoundError、FATAL、CRITICAL 或 OOM。
- 运行服务验收：`/health/live`、`/health/ready` 均 200，公网 API health 为 ok；Admin 绑定状态 200、enabled=false 且 no-store，关闭时发起请求返回预期 503；小程序 lookup/decision 无认证或使用 Admin token 均 401；网站微信能力仍为 false。验证使用仅进程内保留的 90 秒 Admin token，未输出或保存 token，未创建绑定请求或修改正式关系。
- 公网 Admin `/profile`、`/login` 和用户 `/account`、`/security`、`/account/login` 均 200。两站各 172 个旧静态文件全部 HTTP 200 且 SHA256 与备份一致；页面引用的新版静态资源 Admin 27 个、用户端 26 个全部 200。
- 全部验收通过后更新生产 `.deploy-revision=21e78da8`。最终镜像 ID、配置摘要、接口、迁移和静态资源结果已保存到本地 `docs/auth/evidence/admin-mini-release-2026-11-28/`，服务器完整证据及备份保留在 `<backup-dir>/admin-mini-21e78da8-20261128/`。回退脚本 `rollback.sh` 已做语法检查，使用保留旧镜像恢复应用并保留兼容的 v30 表；未实际执行回退。
- 当前交付范围是 Web/后端更新。`ADMIN_MINI_BINDING_ENABLED=false`、`ADMIN_MINI_BINDING_CLIENT_READY=false`，小程序正式版确认页及真实微信双端闭环仍待发布验收；个人中心保留入口并显示暂未开放，不能宣称真实微信绑定已可使用。隔离恢复库保留，未删除备份、用户数据或构建缓存。

## 按用户要求开放生产验收（2026-11-28 16:12，Asia/Shanghai）

- 用户指出入口关闭无法在生产验收，现修正发布顺序：先用新版小程序开发版/体验版验收生产后端，验收通过后再发布正式版。上节 16:06 的关闭状态及对应验证是历史，不是当前状态。
- 已将生产 `.env` 的 `ADMIN_MINI_BINDING_ENABLED`、`ADMIN_MINI_BINDING_CLIENT_READY` 定点设为 true。修改前私有备份仅保存在服务器 `<backup-dir>/admin-mini-21e78da8-20261128/production-acceptance/env-before`，未下载或入库；完整 Compose 配置比较确认只有 app 的这两个变量改变，其他配置保持。只用已有镜像重新创建 app 并重载 Nginx，未重新构建镜像或清理缓存。
- 使用仅进程内的 90 秒 Admin token 访问真实公网 `https://admin.xzshub.top/api/admin/v1/auth/wechat-binding`，返回 200、enabled=true、Cache-Control=no-store。live/ready、公网 health 及 Admin profile 均 200；普通用户网站微信能力仍 false，八个业务容器运行正常、restart=0。未代替用户生成绑定请求、输入密码或写入正式关系。
- 验收入口：刷新管理端 `/profile` →「登录与安全」→「微信小程序账号」→「绑定微信」，输入当前管理员密码生成 5 分钟短码。微信开发者工具导入当前 worktree 的 `miniprogram/`（AppID `YOUR_WECHAT_APP_ID`），保持 `LOCAL_DEBUG=false`；当前配置开发/体验/正式均走 `https://api.xzshub.top/api/v1`。打开新版小程序首页头像面板 →「关联 Web 管理账号」，输入短码并明确同意，返回原 Web 页面核对学习账号并最终确认。真机使用此代码的预览/体验版；旧正式版没有新确认页。
- 开关开放不等于真实微信流程已验收，也不等于小程序正式版已发布。后续仍需真实微信确认、角色更新、取消/到期/解绑及并发业务验收。结构化证据为同目录 `gate-change.json`、`verification.json`；初次发布的 `final-verification.json` 中旧 `.env` 摘要仍保留为历史，最新两项配置变更摘要见 `gate-change.json`。

## 生产试用反馈修复（2026-11-28）

- lookup 允许安全的 401 自动续签重读，一次性微信 code 决策继续禁止重放。未放宽后端学习身份认证；不能刷新的会话仍要求登录。
- 小程序同意后持有仅该请求可用的 HMAC 只读凭证，有效至请求到期后 60 秒，不落地存储、不用于任何写操作或登录。前台每 2 秒读取状态，网络错误退避到最多 8 秒，隐藏暂停、恢复立即补读、终态与卸载停止。此通道在绑定撤销旧学习会话后仍能读取最终结果；错误凭证不能耗尽合法凭证的账号限额。
- 读取 bound 后用新的 wx.login 更新同一学习用户的会话及角色；提交前检查预期 user ID，不能因当前微信身份变化而覆盖为另一账号。后台/卸载响应不提交，回前台可补做一次更新；失败保留「重新登录并返回首页」。重新登录 replace 当前页面栈，明确首页目标，不再跳回已完成的关联页。
- 页面继承原绿色体系，以渐进状态、双方账号连接关系、就近错误与倒计时组织内容。去掉重复同意勾选、手动结果刷新和生成码密码表单；保留小程序明确确认及原 Web 的最终账号核对。短码分组显示并可一键复制。
- 官方调研及修复计划在任务文档「生产试用问题修复计划」；Web 真实组件与模拟 API、Mini 控制器 VM 和 WXML/WXSS DOM 适配布局的证据在 `docs/auth/evidence/admin-mini-ux-2026-11-28/`。适配渲染截图不是微信开发者工具/真机截图，模拟 API 也不是生产微信授权结果。

## 试用修复生产发布完成（2026-11-28 21:10，Asia/Shanghai）

- 代码提交为 `0fec3fcd`。仅同步本次十个后端/Web 运行文件，三个后端运行容器内六个文件 SHA256 与发布清单一致。五个应用容器已替换，八个业务容器正常运行、restart=0、无 OOM，app/PostgreSQL/Redis healthy，启动日志异常检查通过。Nginx 语法及 reload 通过。
- 发布期间另一任务完成了学习分析与用户安全事件发布 `7a79807e`，数据库已为 `v31_audit_learning_analytics`，其 down_revision 为 v30。本轮没有执行迁移。最终校验最初按 v30 预期停止，未写版本标记；读取另一发布记录后，逐一复核其三个后端容器共 24 个文件摘要、两站学习分析和审计页路由均保留，再按真实 v31 状态完成验收。全局 `.deploy-revision` 保留 `7a79807e`；本轮 `0fec3fcd` 的运行内容与镜像 ID 记录于本轮 `final-verification.json`，不覆盖另一发布的标记。
- 管理端和用户端复用同一前端构建，BUILD_ID `_Km913j1AHZ1RH7wYbzMa`。保留生产已有额外页面和旧静态资源，两站各 172 个旧文件均公网 200 且 SHA256 与备份一致；当前页面引用的静态文件为 Admin 27 个、用户站 26 个，全部 200。
- 真实运行接口：live/ready 均 200；认证滑块挑战图片与绑定状态均 200，enabled=true；无效滑块票据 400、旧密码发起体 422、无效只读状态凭证 404。验证仅用进程内短期管理 token，未保存或输出凭据，未创建绑定请求或改动正式关系。公网 API health 及管理资料/登录、用户资料/安全/登录页面全部通过。
- `.env`、Compose、部署脚本和 Nginx 模板与本轮发布前摘要一致，两个绑定开关保持 true，普通用户网站 OAuth 保持关闭，`GUNICORN_WORKERS=1`。未清理 Docker、Next 或 npm 构建缓存，未停止 PostgreSQL/Redis，未删除卷。
- PostgreSQL/Redis 最新备份、原源码及旧镜像保留于 `<backup-dir>/admin-mini-ux-0fec3fcd-20261128/`。本轮 PostgreSQL dump 已通过目录读取检查，不声称本轮备份又做了一次完整恢复。由于存在另一项独立发布，回退脚本增加版本标记变更守卫，语法检查通过；当前会在任何还原操作前拒绝整组旧镜像回退，必须先审查合并发布内容，避免覆盖学习分析功能。未执行回退。
- Windows `<workspace>/miniprogram` 已定点同步关联页 JS/JSON/WXML/WXSS 和 `utils/auth.js`，五个文件 SHA256 与当前分支一致，无删除、无覆盖其他文件。保持 `LOCAL_DEBUG=false`。重新编译开发者工具项目或生成新的预览/体验版后连接生产 API；小程序正式版未代为发布。
- 本地验证：后端绑定专项 43 项，滑块/路由/Sentry/依赖方向 54 项，小程序相关 80 项，Web 209 文件/2393 项通过；类型检查、相关 lint、生产构建与预算检查通过。浏览器滑块与流程模拟 8 项通过，Mini 四种状态在 375/320px 的适配布局无溢出。真实微信输入短码、Web 确认、小程序自动更新角色和重新登录首页仍需用户在新版客户端复测。
- 结构化发布证据：`docs/auth/evidence/admin-mini-ux-2026-11-28/final-verification.json`、`public-verification.json`、`runtime-smoke.log`、`backups.sha256` 与 `windows-sync.json`。验证浏览器及本地临时服务已关闭，代码与交付记录提交在当前任务分支，未推送。


## 资料弹层与直接绑定重构（2026-11-28）

- 用户指定方案 C 浅色磨砂个人档案弹层：横向头像与标题、昵称20字计数、原生微信昵称填写入口、真实 Web 授权状态灯与文字、完成并应用。保留相册、隐私授权、自动保存及保存期间新草稿保护，删除原两列旧样式。保存状态放在标题下固定行，避免状态出现时面板高度弹跳。
- 方案1关联页采用 #F7FAF8、rgba(255,255,255,.85)、#1B4D3E，双端线性图标与六格居中，无步骤条或底部说明。一个真实原生输入驱动六格，支持聚焦、删除、粘贴、错误、按钮禁用和键盘完成。新请求一次明确确认完成，无需返回Web；旧请求显示兼容提示。
- 六位码保持足够大的字母数字空间，lookup、decision 均按账号/IP限流，逐码碰撞重选，数据库唯一约束冲突安全拒绝；现有并发、身份隔离、一对一、角色快照和提交前重验证保持。无新数据库迁移。
- 微信昵称使用用户主动选择的原生 nickname 填写能力，不能静默读取；「微信昵称」按钮聚焦原生输入并保留宿主建议。开发者工具只能手工输入，不能当作真实微信昵称填写验收。
- 图谱generation为2026-11-23T07:55:22Z，缺失/变化文件通过当前源码核查。官方 input、头像昵称能力与登录文档均在线HTTP200。Unslop依据为Damir Sokolovsky（@heydamir），CC BY 4.0。
- 本轮截图是当前WXML/WXSS的DOM适配布局，320/375px共12种组合无溢出；独立impeccable_finish_reviewer给出ship，仅覆盖所提供静态视觉，不认证微信原生键盘、昵称推荐与真实授权运行。无全站视觉世界变更，未新增虚构的全站设计规范。


## 直接关联新版生产发布完成（2026-11-28 22:04，Asia/Shanghai）

- 实现提交 `5ccae6fd`；仅定点发布5个后端/Web文件，三个后端运行容器内4个变更文件摘要一致。两站共用BUILD_ID `UyIck04PKsvXP1QZS4JQD`，48条路由完整。五个应用服务已替换，八个业务容器running、restart=0、无OOM，app/PostgreSQL/Redis healthy；Nginx检查与reload通过（既有http2指令弃用告警保留）。
- 生产认证滑块、Web状态、新小程序 `/current` 真实关系状态均200/no-store；无效票据400、旧密码体422、无效只读凭证404；六位码生成器检查通过，未写绑定请求或正式关系。验证凭据只保留于验证进程，限制90秒，不打印或入库。
- 公网API health和两站资料/登录/安全页面均通过。两站各368个旧静态文件均200且SHA256与备份相同；当前页面引用资源Admin27个、用户站26个均200。
- 生产数据库保持 `v31_audit_learning_analytics`，本轮无迁移；已有学习分析发布的24个后端文件摘要和两站额外页面继续保留。全局 `.deploy-revision` 保留 `7a79807e`，本轮实际镜像和 `5ccae6fd` 运行内容由独立 `final-verification.json` 记录。`.env`、Compose、部署脚本、Nginx模板摘要与本轮发布前一致，绑定开关true、网站OAuth关闭、Gunicorn1 worker均保持。
- 构建沿用受限 `pa-rounded-bounded` 构建器、webpack及已有缓存；未清理Docker/Next/npm缓存、未down数据库或删除卷。PostgreSQL dump和Redis RDB、原源码、五组旧镜像保留于 `<backup-dir>/mini-profile-direct-5ccae6fd-20261128/`；dump目录读取检查通过，本轮未再执行全量恢复。
- 回退脚本仅恢复本次5个源文件与旧应用镜像，不降级v31；执行前核对全局标记、当前应用镜像和源文件摘要，发现其他任务后续改动会拒绝。语法检查通过，未执行回退。
- Windows `<workspace>/miniprogram` 已同步18个运行文件/图标并逐一校验SHA256，无独立修改冲突、无删除。开发者工具重新编译或生成新的预览/体验版后验收；正式版未代发布。取消旧请求并重新滑块生成6位字母数字码，即可使用新直接绑定流程；旧10位码保留原确认契约。
- 后端55项绑定专项与54项相关回归分批通过；小程序173项与共享抽屉表面契约6项通过；Web2393项、类型检查、相关lint和生产构建通过。扩大测试发现一项未修改的学习报告抽屉断言基线失败，详情在 `preexisting-test.json`。截图仅为DOM适配静态证据，真实微信昵称推荐、键盘、绑定和权限更新仍需新版开发/体验版复测。
- 本轮完整本地证据位于 `docs/auth/evidence/mini-profile-direct-2026-11-28/`；验证浏览器已关闭。代码和交付记录提交于当前分支，未推送。


### 关联页方案 1C 视觉迭代（2026-11-28）

本次仅调整小程序 `subpackages/account/admin-binding/` 的页面结构、样式与背景配置。采用用户最新参考：#EFF5F2 页面底色、顶部状态横幅、#FFFFFF 圆角核心卡、0 12px 32px rgba(27,77,62,0.08) 柔影与右上几何斜纹；双端图标、标题、副标题和六格输入聚拢，底部确认按钮独立。状态条覆盖待绑定、待确认、等待旧 Web 确认、已关联、过期及取消，状态包含文字，不单靠色灯判断。新请求继续在小程序显式确认后直接完成，原控制器和服务端协议无修改。

绑定控制器25项回归通过；320×568、375×700和375×430三个视口共27组DOM适配布局检查通过，无横向溢出及卡片/操作重叠；极短屏内容较多时使用自然滚动。第二批确认提高小屏状态/副标题字号。页面JSON解析、diff检查通过；detector退出0且无输出，不将空输出描述为原生验收。截图不包含微信原生顶部栏，也不替代真实键盘和真机测试。

三个页面文件已定点同步 `<workspace>/miniprogram`，同步前均匹配原HEAD基线，SHA256逐个一致，无删除。开发者工具重新编译或重新生成预览后可见；此轮无Web/后端变更，无服务器重建，不清理构建缓存，未代发布小程序正式版。证据：`docs/auth/evidence/binding-1c-2026-11-28/`。Unslop参考来自 Damir Sokolovsky（@heydamir），CC BY 4.0。

方案1C独立视觉复核结论：`ship`。复核者只读查看12张最终截图，7张必需截图有效；未发现需修复的参考保真或窄屏视觉问题，结论仅覆盖DOM布局。详见本轮evidence目录visual-review.md。


### 微信原生按钮宽度与生产current404修复（2026-11-28）

用户真实截图暴露先前DOM适配器没有微信原生button默认宽度规则。头像和关闭按钮宽度被放大，导致标题逐字竖排、底部按钮仅占一部分宽度。本次紧凑按钮指定size=mini，并为头像/关闭按钮提供更高优先级的width/min/max/flex约束；昵称及关联按钮按内容宽度，主按钮保持内容区满宽，同步提升disabled/active规则优先级。保留原生nickname input、资料保存和真实授权状态逻辑。微信button官方文档在线读取200，核对size/default/mini语义；浏览器检查后置已知button:not([size="mini"]){width:184px}默认规则，三种宽度都能复现旧标题区宽度0。

验证：小程序相关82项通过，后端绑定55+滑块12+Sentry脱敏15共82项通过；320/375/430px共12组修复布局及3组旧版复现通过。独立视觉复核ship，限定带已知原生CSS的DOM视觉；不声称真微信运行时已验收。detector退出0/空输出、diff检查通过。两个页面文件已同步Windows且SHA256一致，无独立改动冲突、无删除。证据docs/auth/evidence/profile-native-current-fix-2026-11-28/。

生产初查确认全局发布已为4b525475，但10个Web/后端绑定文件与21e78da8早期版本一致，mini路由无current/status，公网current404属真实发布回退。此次按当前生产全量源码摘要先备份后定点恢复10文件，保留最新学习分析发布、v31及全局版本标记，不执行旧整组镜像回退。恢复包含滑块发码、六位码、直接关联、状态读取和current，避免只补current让其他协议继续不匹配。生产备份目录<backup-dir>/binding-route-profile-repair-20261128/，后续验收记录另附。

生产恢复验收完成（2026-11-28 23:41，Asia/Shanghai）：10个绑定源码恢复至5ccae6fd行为，五个应用服务新镜像运行，八个业务容器正常/restart0，app/PG/Redis healthy。有效登录凭据current200/no-store，匿名current401；Web状态/滑块200，无效票据400、旧密码体422、无效只读凭证404，六位码生成器通过；未创建绑定关系或绑定请求。两站BUILD_ID s3J2Ee_Ch_AhswTBM7g9j，48条既有路由全保留；两站各172个本轮替换前静态文件公网200且SHA256一致，新引用27/26个资源全200。

1645个生产源码/受保护配置摘要核对通过：只有计划10文件变化；独立学习分析运行24文件按本轮4b525475基线及旧镜像核验一致。旧7a79807e验收清单的摘要已被后续4b525475修改，最初旧摘要断言失败后改为正确部署前基线核验，未覆盖学习分析文件。数据库保持v31，无迁移，全局.deploy-revision保持4b525475；恢复绑定内容的精确SHA256写入生产.binding-release-manifest.json和本轮证据，后续发布应将此清单纳入完整性核对，避免旧工作区覆盖已上线绑定功能。

保留构建缓存、数据库/Redis与源码/镜像备份，未删除卷。23MiB dump目录可读，本轮不声称再次完整恢复；回退脚本语法通过并有版本/镜像/文件守卫，未执行。备份<backup-dir>/binding-route-profile-repair-20261128/。静态合并初次使用隔离buildx读取本地镜像失败，改用default构建器成功；编译仍复用受限pa-rounded-bounded和缓存，无清理。原生弹层修复提交361f4037，Windows两个文件摘要一致；正式小程序未代发布，真实微信原生编译、键盘和绑定闭环仍需用户在新编译版本验收。


### 关联滑块遮罩与失效会话恢复（2026-11-29，Asia/Shanghai）

Web绑定滑块此前只嵌入SliderCaptcha，未复用登录页Dialog外壳，造成页面向下展开。本轮复用Radix Dialog、Portal、全屏遮罩和344px居中白卡，遮罩和容器取现有登录样式；支持Escape/取消、焦点限制及关闭后返回绑定入口。验证后关闭弹窗并只提交绑定用途票据发码；取消不生成请求。保留入口挂载以确保Radix关闭时可稳定恢复焦点。

current401随后refresh401表示原学习会话已失效（绑定/解绑会撤销旧凭据），服务端继续严格拒绝。小程序将此状态与网络错误区分：取消旧草稿自动保存、使旧保存结果失效、同步首页游客/非管理员状态，资料弹层显示登录已失效，提供主动“重新登录并返回首页”和“暂不登录”。无token不读取current，终态后重试不再请求；普通网络故障仍保留草稿与重试。ensureValidToken对明确AUTH_REQUIRED/401不再等待后重试，网络故障仍有限重试。不通过静默重新登录掩盖身份撤销。

已在线核对Radix Dialog官方文档与微信登录状态文档（均可读取）；不把微信宿主登录态等同业务JWT有效性。本地真实Next页面使用API fixture验证18项：桌面/320px遮罩覆盖、居中、焦点入弹窗、Escape关闭与返回入口、取消不发码、真实拖拽后仅票据发码并显示6位码，无页面脚本错误。首次校验遇到控件重复标题strict selector、动画尚未稳定与Radix滚动条占位6px，修正测量条件；发现入口卸载导致焦点恢复失败后保留入口并复测通过，不以放宽焦点断言替代修复。

小程序相关133项通过（新增无token/撤销凭据/网络恢复/关闭竞态/不重复续签），Web组件12项、最终typecheck及相关ESLint通过，6组Mini DOM布局无横向溢出，首页799行预算保持。Mini截图仍为带微信已知默认button宽度的DOM适配，不是真机运行时。detector退出0且空输出；四个运行文件已同步Windows并逐一SHA256相等。证据docs/auth/evidence/binding-dialog-session-2026-11-28/（目录沿用本任务起始日，最终验收已跨至11月29日）。生产仅需两个Web文件，保护此前绑定清单及学习分析发布，发布结果另附。

独立只读视觉复核Kepler结论`ship`，四张必需截图有效；范围为本地Web真实组件/API fixture与Mini DOM失效态，不含真机和真实账号绑定。

本轮生产发布验收完成（2026-11-29，Asia/Shanghai）：代码31591f5c，仅两个Web文件定点同步，admin/web两容器已更新，app/worker/scheduler/nginx/PG/Redis镜像及容器ID不变；八个业务容器正常且restart0，API/PG/Redis healthy。两站BUILD_ID D6ATtpCJk9H43AmusYrYl，48条既有路由保留；各368个旧静态资源公网200且SHA256一致，新引用26/26个资源全200，5个资料/登录/安全页面200。当前登录凭据下current200/no-store、管理状态/滑块200、无效票据400、旧密码体422、无效只读凭证404；未写绑定关系/请求。

1646条部署前源码/受保护配置摘要核对，仅计划两个Web文件变化；此前恢复的绑定后端与独立学习分析保持。数据库v31、全局.deploy-revision=4b525475均保持，无迁移；.binding-release-manifest保留原后端与发布历史并扩展31591f5c的最新Web摘要，避免后续比对过时清单。构建缓存保留，未删除卷、未重启后端，不需新增数据库备份；Web源码/旧镜像/静态与清单备份在<backup-dir>/binding-dialog-session-20261129/。回退脚本有版本/文件/镜像/绑定清单守卫，语法通过，未执行。

验收脚本初次把未替换后端容器自启动以来的历史异常纳入本次前端发布，随后更正为前端切换时间以来核对，发布后五个应用服务未见关键异常；未据历史错误修改或覆盖其他业务。静态合并使用default构建器读取本地新镜像，编译使用受限pa-rounded-bounded和缓存，未清理。临时本地浏览器/Next服务已关闭，Windows四运行文件摘要最终一致，真实微信键盘/登录与实际绑定闭环仍待用户新版客户端复测，未代发布小程序正式版。
