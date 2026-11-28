# 管理端关联微信小程序账号补齐

日期：2026-11-28（Asia/Shanghai）；分支：codex/shared-personal-center。

用户授权：实现遗漏内容并更新部署；保留 Docker 构建缓存。

## 实现范围

1. 复用 app_user_admin_bindings 一对一关联；学习数据仍归原 users.id，管理端与用户端认证凭据保持各自边界。
2. 管理端基本资料直接显示“微信小程序账号”分组，提供绑定状态、绑定入口和解绑。密码验证后通过已确认的微信网站 OAuth 证明账号归属，必须命中原有小程序学习身份。
3. 复用网站应用固定用户域回调；管理员授权 state 仅转送至固定 Admin 回调，在 Admin 主机校验 host-only state Cookie 和原浏览器会话后领取授权结果。最终需要已登录管理员确认目标账号，不在第三方回调中直接绑定。
4. 密码复核、会话撤销、单次 state/确认凭据、过期、冲突拒绝、一对一并发约束和审计一并覆盖。解绑仅移除关联，学习身份和记录保留。
5. 平台未配置时入口仍显示，并说明网站应用尚未配置。不得将未完成真实平台验收报告为可用扫码绑定；不得擅自生成或替换生产凭据。

## 验证与发布

- 后端身份关联/路由测试覆盖成功、取消、错误 Cookie、重放、错误管理员、已撤销会话、未知微信、封禁/注销及关联冲突。
- 前端覆盖入口常显、能力关闭、失败/确认/解绑及窄屏；执行类型、lint、测试与生产构建。
- 新增安全的路由检查脚本，通过 app.openapi() 读取最终 API，不再遍历 app.routes 私有包装对象。处理诊断错误并以非零状态退出，避免未捕获的命令异常形成生产业务告警。
- 本轮 Sentry 事件 89730eec3b56417e942cfa547ef62449 来自上一轮部署命令的 app.routes 枚举，错误时间 03:35:54；修正诊断工具后在生产复验，不修改/过滤正常服务异常监控。
- 发布前核对生产版本、备份和镜像回滚标签；先构建并验收，再替换实际变更服务。预计无新迁移。保留全部 Docker 构建缓存。

## 已知平台限制

生产网站微信能力返回 enabled=false，缺少网站应用配置。代码与入口可部署；真实网站授权、扫码以及原小程序账号 UnionID 渐进补齐需平台配置后验证。

## 已完成实现与本地证据

- 管理端新增状态、密码验证启动、固定主机回调、预览、确认及解除关联接口。复用 app_user_admin_bindings，不新增迁移，不合并用户或学习记录。原 access JTI、refresh Cookie 指纹、refresh 消费/黑名单、密码版本、角色、停用和 nbf 均纳入授权校验。
- 基本资料页直接展示微信小程序账号区块，能力关闭时仍显示入口及配置说明。授权结果通过 URL fragment 返回，加载时立即清除；必须明确确认目标学习账号后关联。解绑需管理端当前密码，保留学习身份和记录。
- 标签切换采用同一网格内叠放两面板，以较高面板稳定容器高度；隐藏面板 inert/aria-hidden，表单保持挂载。截获当前个人中心标签锚点更新历史记录，避免原生锚点滚动；约 200ms 淡入/轻位移，减少动态效果时关闭。
- 浏览器 fixture 验证可见但禁用入口、错误密码、授权后确认、单次提交、解绑及窄屏无横向溢出。桌面 1440×1050 的滚动容器高 1124px、面板高 879.125px，窄屏 390×844 对应 1545px、890.3125px；各连续采样 18 帧，高度和 scrollTop 变化均不超过 1px。未保存名称、快速往返及浏览器后退通过。reduced-motion 的 transition-duration 为 0s。
- 前端全量 209 文件 / 2393 测试通过；lint 0 错误、81 条既有警告。Webpack 生产构建通过；最终 typecheck 单独复验，避免与 dev 类型生成同时运行。
- 使用项目锁定 FastAPI 0.162.5 / Starlette 1.10.0 的隔离环境，关联、普通用户微信、管理员资料、UnionID、路由检查共 71 项测试通过。原系统 FastAPI 0.111 导致无认证状态码测试为 403 而预期 401，已通过锁定版本排除环境误报。密码复核后的管理员行锁更新另作定向复验。
- 路由检查采用 FastAPI 公共 app.openapi()["paths"]，不读取 _IncludedRouter.path；嵌套路由前缀及不访问 routes 私有对象的回归通过。失败捕获后退出码非零，不关闭正常 Sentry 监控。官方依据：https://fastapi.tiangolo.com/how-to/extending-openapi/ 。
- 本轮未修改小程序客户端；实际微信平台授权仍受上述生产配置限制。

## 生产发布与验收（2026-11-28 04:19～04:25 CST）

- 代码提交：`31391b83`；生产 `.deploy-revision` 已更新。app/worker/scheduler/admin/web 完成替换，Nginx reload；PostgreSQL、Redis 和 Nginx 容器没有替换。没有执行迁移。
- 新 app 镜像先通过公开 OpenAPI 路由检查后再替换服务。部署后通过正式诊断脚本再次列出全部 5 条管理员微信关联路径，无 `_IncludedRouter.path` 异常，Sentry 保持启用。
- 八容器均 running、restart=0，app/PostgreSQL/Redis healthy；内部 `/health`、`/health/live`、`/health/ready` 均 200，readiness `degraded=false`。公网用户健康、Admin `/profile`、用户 `/account` 均 200。
- 无认证访问关联状态：Admin 域 401；用户域/API 域均 404。普通微信能力仍为 `{"enabled":false}`；没有伪报扫码可用。
- 前端生产 BUILD_ID：`A8rO_3KlE69QBKePZ1rI0`。检查部署 chunk 命中“微信小程序账号”、wechat-binding、panelStack、overflow-anchor:none。公网生产产物配合只读身份 fixture 的桌面/窄屏逐帧验证通过：实际 main 滚动容器高分别 1124px、1545px，scrollTop 45/320px，18 帧无高度或滚动跳变。此验证没有使用真实账号或完成真实微信授权。
- 发布后 app/worker/scheduler/admin/web 日志未命中 Traceback、CRITICAL、FATAL、Unhandled、Uncaught、AttributeError、[ERROR]。
- 受保护 `.env`、Compose、deploy.sh、Nginx 模板前后 SHA256 相同。按用户要求未清理缓存；Build Cache 从 8.288GB 增至 8.737GB，磁盘剩余约 8.2GB。

发布过程限制：生产仅 3.6GiB 内存、无 swap。构建 TypeScript 阶段出现内存压力，04:12～04:16 左右多次 SSH banner/HTTPS 探测超时；当时还未执行容器替换。主机后来自行恢复，完整镜像构建成功，随后执行替换及验收。后续发布应将 Next.js 编译迁往独立构建主机或 CI，避免继续让生产服务和构建争抢内存；此次未擅自修改主机内存/swap/Compose 配置，也未停止数据库或清理构建缓存。

证据与回退：

- 证据目录：`/data/backups/admin-wechat-31391b83-20261128/`（备份、源码清单、构建日志、路由、页面响应、运行状态、配置哈希、镜像清单）。
- PostgreSQL：目录内 `postgres.dump`，`pg_restore --list` 校验通过；SHA256 `86343101d9771568a3897f3deacbddd1d92243019b0d283da376ab7dd5f416f3`。
- 旧源码：目录内 `source-before.tar.gz`，SHA256 `fd792dca8723e1da05dc354823ea31ddf80bc3bbcb1e841a936329bb862dd1b5`；新增文件列表见 release-files.txt。
- 回退镜像标签：`deploy-{app,worker,scheduler,admin,web}:before-admin-wechat-31391b83-20261128`。无数据库迁移时可按各服务恢复镜像并 reload Nginx；不应仅改 `.deploy-revision` 伪装回退，也不应覆盖生产配置。
- 新镜像：app `sha256:c47373045560baad0f5bec9043ed58512ed22f3d7e250070bb7e947b72db6d0b`；Admin `sha256:265b07d71401206de9fadca2e43c97e39c23ba8061de2b161ac2889e4e144828`；Web `sha256:606a47868ddd7bd24da64129b80b7b735c59b4f57f4d7a654b720da97e334fc9`。
