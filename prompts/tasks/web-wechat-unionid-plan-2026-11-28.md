# Web 微信登录与小程序身份关联实施计划

日期：2026-11-28（Asia/Shanghai）

分支：`codex/web-wechat-unionid`

授权：用户确认“微信开放平台网站授权 + UnionID”方案，要求创建分支、先落计划再执行。

## 目标与边界

- 普通用户在 Web 完成微信登录、绑定及身份管理；Admin 身份域独立。
- 小程序只保留现有微信一键登录，不恢复小程序绑定/确认页。
- 网站应用和小程序的 openid 按各自 AppID 隔离；UnionID 按微信开放平台账号隔离，作为跨应用关联依据。
- 只关联同一账号或首次出现的身份；两个已有用户产生冲突时明确拒绝，不自动合并、迁移或覆盖学习数据。
- 保留旧小程序 openid 登录及历史学习记录；正常登录时渐进补齐平台返回的 UnionID。
- 功能默认关闭；网站应用审核、微信登录权限、同一开放平台账号归属、真实回调域名需平台侧验收。
- 不读取或改写生产凭据，不部署、不提交、不推送。工作区已有的小程序、同步脚本及 current_task 等改动保留。

## 已核实的依据（实施前）

- `backend/app/services/user_service.py` 当前通过 code2Session 仅提取小程序 openid。
- `backend/app/services/identity_service.py` 已有用户锁、身份唯一性与跨账号冲突拒绝。
- `backend/app/api/v1/auth_oauth.py` / `services/github_oauth_service.py` 提供 OAuth、浏览器 Cookie、一次性 state、敏感操作验证与回调模式。
- `admin-frontend/src/app/(admin)/account/settings/page.tsx` 的微信入口为静态占位。
- 官方网站登录：https://developers.weixin.qq.com/doc/oplatform/Website_App/WeChat_Login/Wechat_Login.html
- 官方授权返回：https://developers.weixin.qq.com/doc/oplatform/Website_App/WeChat_Login/Authorized_Interface_Calling_UnionID.html
- 官方 UnionID：https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/union-id.html
- 官方文档已在线读取：网站应用需审核及微信登录权限；同一开放平台账号下 UnionID 唯一；绑定开放平台的小程序可通过 wx.login/code2Session 获取 UnionID。

## 实施顺序

1. **架构与契约核对**：使用知识图谱 Verify 层级定位身份模型、会话、OAuth、配置、测试及前端入口；对证据路径检查覆盖率；确认迁移 head 与现有客户端分类。
2. **身份关联基础**：增加最小必要的 UnionID 持久化和迁移；服务端核验 provider 返回值；处理历史补齐、首次身份接续、跨用户冲突、封禁/注销与并发唯一性。不得把网站 openid 写成小程序 openid。
3. **Web OAuth**：增加默认关闭的配置与能力检测；实现登录、绑定、必要的微信 Web 敏感操作验证及回调；复用现有 Origin、会话撤销水位、一次性 state/HttpOnly Cookie、限流和错误回跳；无需新增依赖。
4. **Web UI**：按现有登录/账号设置视觉加入微信入口；平台不可用时明确反馈；协议确认、绑定前验证、回调刷新、取消、冲突、历史小程序用户未补齐 UnionID 的说明均需覆盖。
5. **测试与审查**：覆盖身份关联矩阵、唯一性/冲突、旧账号保持、OAuth replay/state/会话隔离、开关关闭、供应商错误及前端回调处理；对认证方案做独立审查并验证意见。
6. **验收与文档**：后端 compileall、严格 Ruff、相关 pytest、迁移升级/回滚；前端 typecheck/lint/test/build；补充 docs 中认证、配置与发布前平台验收说明；将真实执行结果回写本文件。

## 关键验收场景

| 场景 | 预期 |
| --- | --- |
| 原小程序用户再次微信登录 | 原 user ID 与学习记录保留；可信 UnionID 渐进补齐 |
| Web 微信登录命中已补齐的小程序账号 | 进入原账号，无额外用户 |
| Web 微信登录未找到关联 | 提示先在小程序登录以补齐 UnionID，不创建空账号，避免旧用户误入重复账号 |
| Web 绑定未占用微信 | 当前账号保留，安全验证与会话更新生效 |
| Web B 绑定已属于 A 的微信 | 冲突拒绝，不迁移 A/B 的任何数据 |
| 旧小程序账号尚无 UnionID，Web 无法证明关联 | 给出重新登录小程序的引导；不猜测 openid 或隐式覆盖 |
| 回调 state 错误/过期/重放/浏览器不符 | 拒绝并保留安全边界 |
| 用户封禁/注销/身份墓碑 | 不得借新登录方式绕过 |
| 功能未配置或关闭 | 核心邮箱/GitHub/小程序登录保持可用；微信 Web 入口明确不可用 |

## 执行记录

- 已创建任务分支，实施前写入本计划。
- 实施收敛：未知 UnionID 的网站“登录”不自动注册。原因：旧小程序用户尚未补齐 UnionID 时，无法从网站 openid 判断该微信是否已有学习账号。新 Web 用户可在已有邮箱/GitHub 账号上显式绑定微信，随后小程序首次登录接续同一 user ID；已有小程序用户先正常登录补齐，再用 Web 微信登录原账号。
- 身份设计：`wechat` 保存小程序 AppID/openid，`wechat_web` 保存网站 AppID/openid；独立 UnionID 归属表以开放平台账号 namespace 隔离。两个微信通道合并显示为一种登录方式，解绑时一并移除，避免残留映射重新关联。
- 独立审查：已尝试调用 reviewer，但平台自动安全审核以“可能涉及网络安全风险”拒绝执行；未得到独立模型结论，改以接口/数据库回归验证收敛。
- 迁移核对纠正：当前分支已有 `v28_practice_answer_timing`，新增迁移改为 `v29_wechat_union_binding` 并依赖该 head。首次扩大回归发现新增迁移误接 v27 导致多 head，已修正依赖；不修改原有 v28 迁移。
- 工作区隔离：执行期间共享检出被外部操作切回 `main` 并清理任务分支。已以当前 main 为基点创建独立 worktree `/home/lmh/.codex/worktrees/web-wechat-unionid/postgraduate-ai`，重新建立本任务分支；逐文件 SHA256 确认迁移一致，再只移除原检出中的本任务补丁和新文件。原检出保留用户的 `current_task.md`、同步脚本和内存脚本改动。
- 已完成：身份基础、Web OAuth、UI、迁移、CI 固定测试清单、认证/前端/项目规则文档同步。未添加运行时依赖；未改小程序页面或登录入口。
- 后端分批验收去重共 155 项通过：扩大回归 152 项，包括身份、OAuth、账号注销、管理端用户分类、历史迁移、微信旧绑定接口不可用、Sentry 脱敏及依赖方向；独立 worktree 内身份/微信/监控 48 项复验通过；增加 2 个非法 state（含 Unicode）用例后的微信路由 20 项通过；最终职责收敛后身份与路由 35 项复验通过。新增提交前撤销会话时回滚绑定的回归亦通过。
- 迁移：`v29_wechat_union_binding` 为唯一 head；临时 SQLite 从既有 v28 升级、降级回 v28、再次升级通过，既有用户和身份行保持。历史 v24 全量迁移回归通过。
- 管理端 `npm run check` 全部通过：typecheck、lint、208 文件/2387 项 Vitest、生产 build。Lint 0 error/81 warning，含既有代码的 effect/图片提示；未扩大处理这些既有告警。
- 浏览器：Playwright CLI 以生产构建和模拟 API 验证协议同意前不发起授权、邮箱 step-up 后绑定、绑定回调刷新、微信通道分组、冲突反馈、微信 step-up 后绑定邮箱、开关关闭；1280px/320px 共 8 个状态无横向溢出，无 pageerror。证据在 `docs/auth/evidence/wechat-web-2026-11-28/`，均为 fixture；Impeccable detector 返回 `[]`。
- 后端 compileall、应用 Ruff（项目 CI 忽略项）及所有本次修改 Python 的严格 Ruff 通过；新业务模块和函数均满足 300 行/50 行预算。`git diff --check` 通过。验证用浏览器及临时 3388 端口服务已关闭。
- 仓库 `/docs/` 默认忽略，相关正文和浏览器证据为本地交付；按用户要求新建的本任务文档已单独加入 Git intent-to-add，供分支差异审阅。未提交、推送或部署。
- 环境限制：未运行真实 PostgreSQL/Redis 组合验收；缓存测试使用进程内隔离模式，微信 HTTP 交换使用模拟响应，不能替代生产平台联调。
- 真实平台验收待完成：开放平台资质与应用关联、网站回调、真实微信扫码/登录、跨端账号及真机验收。
- 已完成提交和生产部署：提交 `af0039c5`，生产 `v29_wechat_union_binding` 已迁移，`WECHAT_WEB_ENABLED=false`，能力接口返回关闭。八个容器 `restart=0`，公网 API health、Admin 资料页和用户资料/安全页均 200。PostgreSQL 备份 SHA-256 `90fd87ad...a761`、Redis 备份 SHA-256 `8813a39f...124f`；回滚标签 `deploy-{app,worker,scheduler,admin,web}:before-wechat-personal-af0039c5-20261128`。按用户要求未清理 Docker 构建缓存。生产证据 `/data/backups/wechat-personal-af0039c5-20261128/`。
