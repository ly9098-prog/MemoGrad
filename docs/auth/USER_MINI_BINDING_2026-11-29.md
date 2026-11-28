# 用户 Web 与小程序显式账号统一

日期：2026-11-29，Asia/Shanghai。方案经用户“开始实施”授权。

## 产品行为

用户在共享个人中心「登录与安全」验证已有邮箱或 GitHub，阅读并同意统一说明，再滑块验证获取 5 分钟有效的六位关联码。小程序首页头像中的「Web 账号」沿用同一关联页；普通用户请求显示 Web 用户端、双方账号和统一说明，必须显式确认，随后用新的 wx.login 证明微信身份，直接完成事务。管理端继续使用独立权限映射；普通用户流程不签发管理令牌或转移管理权限。

以原小程序 users.id 为主。Web 的 email/password/GitHub 身份保留 identity.id 并转移归属，密码凭据外键随身份保持。可迁移学习表采用服务内显式白名单；不覆盖、不删除原记录。源 Web 用户进入 merged 生命周期，原刷新令牌撤销；两端旧访问令牌通过 NBF 失效。小程序自动续登同一原 ID，Web 通过只读凭据获知完成后跳至 /account/login?linked=miniprogram，使用原 Web 登录方式重新登录。结果凭据和短码不能签发登录令牌。

## 数据与兼容边界

- 同类身份、同题状态、单用户偏好／学习档案等唯一约束重叠时，整个事务阻止，不选择某一方覆盖。不同步任务、导入、导出、策略覆盖或其他未审定归属数据也会阻止。已发布的任务 outbox 不能证明执行完成，当前同样保守阻止；这不是覆盖式通用合并工具。
- 原同意记录与刷新令牌历史保留原归属；请求持久化 source/target、同意版本与迁移计数，保留审计依据。解绑微信不会恢复原 Web 账号或拆回记录。
- PostgreSQL 归属列写入触发器与用户锁配合：正在写入的事务先结束，再执行迁移；迁移后到达的旧请求不能在 merged ID 下重建数据。后续增加新的归属表须同时审定迁移策略与写入守卫。
- 小程序 lookup 必须声明 supports_user_unification；decision 必须同时声明当前同意版本。旧客户端会收到更新提示，禁止沿用旧的一键确认跳过账号统一说明。旧管理端请求和旧六／十位码仍兼容。
- 独立开关 USER_MINI_BINDING_ENABLED / USER_MINI_BINDING_CLIENT_READY，不启用 WECHAT_WEB_ENABLED。客户端能力校验不能仅靠发布开关。

## 复用与 API

个人中心没有复制。Web 复用 useMiniBinding 的生命周期、轮询退避、可见性暂停、取消和倒计时，复用 MiniBindingCaptchaDialog；不同认证域保持各自 API 和证明。小程序复用原 admin-binding 页面及登录／会话恢复控制器。

| 接口 | 说明 |
| --- | --- |
| GET /api/v1/auth/mini-binding | Web 用户能力状态 |
| POST /api/v1/auth/mini-binding/start | Web 会话 + 单次 step-up + 用户域滑块票据 + 明示同意 |
| POST /api/v1/auth/mini-binding/status | 只读 Web 结果凭据，无凭据签发能力 |
| POST /api/v1/auth/mini-binding/cancel | 原 Web 用户认证，用户锁后锁请求 |
| POST /api/v1/auth/admin-binding/lookup、decision、status | 同一小程序协议按服务端请求类型分流 |
| GET /api/v1/auth/admin-binding/current | 分别返回管理映射和普通用户 Web 身份状态 |

## 验证与发布

Web 浏览器使用真实页面和模拟 API：1280/360 两种屏宽、遮罩弹窗、焦点恢复、双证明与明示同意请求、六位码、无横向溢出、内存凭据和完成后正确的用户登录跳转，共 17 项。证据见 evidence/user-mini-binding-2026-11-29。小程序控制器测试和 Windows 源码哈希已核对；这不等同真实微信授权或微信审核发布。

数据库迁移基于生产已有 v31_audit_learning_analytics，引入 v32_user_mini_binding。先在独立 PostgreSQL 测试库执行迁移→回退→再迁移与并发守卫测试，生产不写测试学习账号、不代用户执行真实账号合并。生产采用现有源码加本轮补丁，保留独立审计／学情功能、旧静态资源和构建缓存；发布记录后补。

## 生产发布记录

2026-11-29（Asia/Shanghai）已发布 `b2a62e60`。两站前端 BUILD_ID `ETFaNNf80rtmEDu1cwxVW`，48 个旧路由全部保留；后端 schema `v32_user_mini_binding`，用户与管理两组关联开关开启，网站 OAuth 仍关闭。核验 1,795 个源文件／配置与 978 个原后端运行文件，独立审计和学情功能、旧静态资源保持；8 个容器均运行且零重启，API/PostgreSQL/Redis 健康。公开页面 200，匿名访问绑定 API 返回 401 为正常鉴权保护。生产没有写测试学习账号或执行真实微信账号合并。

证据：`evidence/user-mini-binding-2026-11-29/production-verification.json`。服务器备份 `/data/backups/user-mini-binding-20261129/` 含数据库 dump、源码／镜像和回退守卫。回退保留 v32 与 merged 写入守卫，不倒灌数据库、不拆回已被用户确认的账号。构建缓存未清理。

补充审查：使用 AI 诊断现有生产者租约，在用户锁内阻止正在生成的诊断参与迁移，并在提交前清除两端独立诊断结果；避免旧分析在迁移后重新发布。新增该并发边界测试，普通用户 19 项全部通过。

Windows 的 `D:\workspace\postgraduate-ai\miniprogram` 已同步最新客户端。微信开发者工具仍需重新编译；微信体验版／正式版的上传和审核并未由本轮自动执行。旧客户端遇到普通用户关联码会要求更新，不能跳过统一说明。

增量修复 `2b2c6206` 已部署 app／worker／scheduler，后端镜像 `sha256:a5657861312eec4e97298b84ecfe27cc5e3feb2f61272da4f86b6abd95369557`，零重启、API 健康。独立 PostgreSQL 完整账号统一流程再次通过；前端、数据库和缓存容器保持主发布镜像，20 个增量源文件与发布清单哈希全部一致，公开健康检查和双端个人中心均 200。证据为 `diagnosis-production-verification.json`；回退脚本 `/data/backups/user-mini-diagnosis-20261129/rollback-diagnosis.sh` 已检查语法，尚未执行。
