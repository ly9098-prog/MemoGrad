# 统一 Web 工程生产发布与验收（2026-11-21）

用户在本轮明确授权“继续验证，生产授权允许”。北京时间 **21:40:47** 完成统一 Web、后端三角色和 Nginx 切换，**21:56:24** 完成登录页跨域入口的前端补充发布。生产数据库保持 `v25_user_password_auth`，本轮未执行迁移。真实账号登录仍有验收缺口，不将服务器发布等同于身份业务全链路完成。

**发布后的需求纠正：** 用户明确要求小程序认证只保留微信一键登录，全部绑定和身份管理在 Web，微信 Web 绑定方式待定。旧“Web 发起、小程序确认”方案、相关五条接口及旧 `web-frontend/` 已在本地源码撤下，纠正尚未提交或部署；下文镜像及公网证据仍对应上述已发布版本。历史 `invalid page` 不再列为需要发布小程序确认页解决的缺陷。

## 发布范围与实现

- 用户域和 Admin 域均运行 `admin-frontend/` 产物，继续使用两个容器与独立的身份域、Cookie、refresh。发布时旧源码目录尚保留，之后已按用户明确授权在本地删除；生产 `web` 服务仍从统一工程构建。
- 两个前端注入 `ADMIN_WEB_HOST=admin.xzshub.top`；用户域 `/` 跳转 `/questions`，Admin 域 `/` 跳转 `/dashboard`。用户登录为 `/account/login`；用户域旧 `/login`、`/settings` 分别保留 query 跳转 `/account/login`、`/account/settings`。
- 用户域 Nginx 只代理五条 Admin 业务 GET：题目列表、科目选项、正整数题目详情、图谱科目、图谱数据。其它 Admin 路径及 POST/PUT/DELETE 继续在用户域返回 404；后端再检查身份、权限、可见数据和字段投影。匿名白名单请求按现有后端契约返回 403。
- GitHub 失败回调直接返回 `/account/login?auth_error=…`，避免根路由丢失提示。两登录页使用构建期 `NEXT_PUBLIC_USER_WEB_BASE_URL`、`NEXT_PUBLIC_ADMIN_WEB_BASE_URL` 生成正确跨域入口。

本轮新增提交已推送：`19b6a068`（统一部署和代理）、`b4394006`（OAuth 错误与探针修正）、`f101d59d`（身份切换入口）。此前业务提交 `e8414e0e` 与 Sentry 修复 `5b5ff6b0` 随本次发布生效。

| 角色 | 源码版本 | 实际镜像 |
| --- | --- | --- |
| app / worker / scheduler | `b439400682f0f2d557ebec4e02d935900f4eb908` | `sha256:f92c10b1e5843671214989fedd1b648fc33658fc617c05ba513e3ac3b3169340` |
| admin / web | `f101d59d5b3a2c2e61f9e854cf7946270e4bcaa9` | `sha256:f8183e9f4b65bb8cc65e26304dd52b3679d4b12ddf3248d1b7b2c48e27f65ab0` |

后端在实际旧 app 镜像上叠加当前源码与已有迁移；生产与候选 `requirements.txt`、`requirements.lock` 完全一致。候选 **897 个 Python 源码文件**哈希与发布源码一致，三个角色生产配置校验通过。前端依赖锁与生产一致，在本机显式注入生产同源 API 和两站地址完成构建，再在实际 Alpine 运行基底组装；原生 Sharp 加载通过。构建环境中的本地 `.env.local` 未复制，编译资源已验证不包含本地 API 地址。

## 备份与回滚

远端受保护证据目录为 `<backup-dir>/unified-web-20261121-68d32631`，目录及私有文件仅现场使用。

- PostgreSQL 归档 **23,429,241 字节**，SHA256 `97d80343c052deca840a4014e619bfca1737e085559ec12e829bbe347536d424`；TOC 校验后，在相同 PostgreSQL 镜像、无网络/无宿主端口的隔离容器完整恢复，**85 张 public 表、v25** 校验通过。隔离恢复容器已停止并保留。
- Redis RDB 归档 **32,104 字节**，同步备份成功；保留持久化状态证据。
- 旧运行镜像、变更前源码、两轮前端静态资源、服务器环境和证书受保护归档已保留；服务器 `.env` 与两份证书/私钥的 **3 个文件哈希不变**。
- 生产 PostgreSQL、Redis 的容器 ID、镜像和数据卷保持，未执行数据库恢复、schema 迁移/降级或用户数据删除。
- 回滚入口 `python3 <backup-dir>/unified-web-20261121-68d32631/activate.py` 默认只做预检；显式 `--rollback` 恢复本轮两次发布前的源码与五个应用角色旧镜像，并重建 Nginx，不恢复数据库。默认预检通过，未实际回切生产。

## 验证结果

| 范围 | 结果与限制 |
| --- | --- |
| 本轮后端定向测试 | 域名探针、Nginx、身份流共 **39 passed**；Ruff、compileall、diff 检查通过 |
| 最终 Admin 全量门禁 | 类型检查、Lint、**190 files / 2239 tests**、生产构建通过；74 个既有 Lint warning |
| 最终 GitHub Actions | `f101d59d` 的 [CI 44910501805](https://github.com/ly9098-prog/MemoGrad/actions/runs/44910501805) 与 [Reliability Gate 44910501855](https://github.com/ly9098-prog/MemoGrad/actions/runs/44910501855) 全部 success |
| 隔离运行预检 | **18 项**根路由/兼容入口/页面/方法与路径边界通过；172 项原两站旧静态资源 HTTP/哈希通过 |
| 公网域名探针 | **18/18**，严格 TLS、www 保留 query、五条共享读取认证门槛和三个身份域隔离通过 |
| 额外公网边界 | **12/12**，含写方法/导出拒绝、双域根路由、GitHub start/取消回调、host-only state Cookie、两个 refresh 的外域 Origin 拒绝 |
| 新页面资源 | 用户登录、两协议页、Admin 登录 **4 页 / 48 个资源引用**与文档 no-cache 通过 |
| 旧资源保留 | 最终镜像含此前统一构建及两站资源，**201/201** 公网 HTTP/哈希通过；替换前已合入镜像，避免 Next 启动后追加资源仍 404 |
| 业务静态文件 | **542 个**题图/公式/头像哈希保持，无缺失 |
| 浏览器 | 1280px/390px 用户密码、邮箱、注册与 Admin 两登录模式，加 GitHub 取消提示、双向跨域入口，共 **12 个状态**通过，无横向溢出或 pageerror；匿名 bootstrap 的 401 不计为脚本异常 |
| 运行状态 | 八个生产容器运行、0 重启、无 OOM；检查日志未发现 Traceback、ERROR/FATAL 等；readiness `ok / degraded=false` |

独立 code-reviewer 发现的匿名状态码预期、旧域名测试 fixture 和 OAuth 错误提示三项已修复关闭；最后对跨域入口修正复核 No findings。此复核不代替真实用户授权、邮箱收件或微信扫码。

## 供应商与人工边界

- **SMTP**：生产配置完成严格 TLS、AUTH **235**、NOOP **250**；本轮未发送邮件。真实有人收件的邮箱、验证码成功登录、邮件头 SPF/DKIM/DMARC 仍未验收。
- **GitHub**：实际凭据与 httpx transport 对刻意无效 code 返回 HTTP 200 / `bad_verification_code`；公网 start 返回 S256 PKCE 和 host-only / Secure / HttpOnly / SameSite=Lax state Cookie；取消回调与页面提示通过。未获取真实 GitHub token，也未代表用户完成授权或建立测试账号。
- **微信历史探针**：旧确认方案使用实际 token/正式码调用返回 **`invalid page`**，AppID 哈希一致。未关闭 `check_path` 规避平台要求，未绑定真实微信账号。该方案随后被用户明确否定，确认页与接口已从本地源码移除，不再要求用户发布该页。
- 用户后来提供开发者工具访问令牌，授权检查确认版本匹配、登录未过期；由已推送提交建立的隔离副本共 1304 个文件哈希一致，旧确认页 WXML/WXSS 局部编译与一次页面 data 读取通过。后续截图/交互因中断未完成，不能记为模拟器流程通过。用户纠正后立即停止此路线，未覆盖原 Windows 工作区，未上传或发布小程序；令牌不写入文档。
- 真正的用户/管理员登录、会话刷新/退出、已登录用户题库与图谱、邮箱/GitHub 身份绑定/解绑仍需使用专用真实账号完成。匿名路由、UI、供应商协议与 CI 不计为这些流程的完成证据。微信 Web 绑定方式待定，不列为当前真实扫码验收任务。

## 发布后本地范围纠正验证

本地后端路由退役/身份流程 **29 项**与微信登录会话 **5 项**通过，小程序登录/游客/安全/路由 **64 项**通过。统一工程 `npm run check` 完整通过，**190 files / 2238 tests**，Lint 为 0 errors / 74 个既有 warning；严格 Ruff、compileall、工作流 YAML 与全部引用测试路径校验通过。独立审查提出的旧 Web CI 门禁、README 路径，以及 Web 两协议残留确认方案说明已修正。

本轮没有重新部署；上文生产镜像与远端 Actions 结果保持原有归属，不能用本地通过替代本轮尚不存在的远端结果。旧绑定验证用的 Windows 隔离副本已移至临时证据目录保留，1304 文件哈希一致，未覆盖原 Windows 项目。

## 证据入口

机器证据与 12 张无登录态截图位于 [本地证据目录](evidence/unified-web-2026-11-21/)。私有环境文件、Cookie 值、OTP、Secret、Token、数据库内容、完整容器 inspect 与证书私钥均未复制进本地文档。

当前余项是本轮需求纠正的源码交付，以及专用真实账号的 Web 登录、收件和授权验收。微信 Web 绑定方式待定，不恢复小程序绑定开发或发布任务。旧 Web 源码的 46 个受跟踪文件与本地可重建产物已授权删除；47 个源码/增量缓存文件归档在 `/tmp/memograd-unified-20261121-68d32631/web-retirement/web-frontend-source.tar.gz`，逐项哈希校验通过，目录最终不存在。生产两站服务仍保留。
