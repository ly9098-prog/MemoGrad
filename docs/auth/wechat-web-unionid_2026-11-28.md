# Web 微信授权与 UnionID 关联

> 2026-12-29 状态校正：网站 OAuth/UnionID 机制继续用于普通用户网站微信登录与身份绑定，但当前生产 `WECHAT_WEB_ENABLED=false`，真实网站应用与跨端账号验收仍未完成。管理员关联学习账号已改用独立的 [Web 与小程序双端确认](admin-mini-binding_2026-11-28.md)，不依赖网站应用配置；2026-11-29 生产记录已确认普通用户统一与管理员关联两组开关为 `true`、Schema 为 `v33_detached_wechat`，见[账号边界发布证据](../operations/releases/account-boundaries-2026-11-29.json)。本文 2026-11-28 当时“新流程未随本轮提交或部署”的表述已被后续发布取代；下文旧管理员网站授权及“不增加小程序确认页”仅保留为历史事实。

日期：2026-11-28（Asia/Shanghai）。当日状态：代码与 `v29` 迁移已部署到生产 `af0039c5`；网站功能默认关闭，真实微信网站应用与跨端账号验收仍未完成；管理员关联在 2026-11-29 后续改造为独立双端确认并已发布。

## 范围

用户已确认采用微信开放平台网站应用授权，替代原“方式待定”的 Web 微信占位。所有绑定与身份管理在 Web；小程序只保留现有微信一键登录，不新增绑定确认、账号管理或其他登录方式。Admin 不增加微信登录。

## 身份与数据归属

- `wechat` 身份继续以小程序 AppID 为 namespace、openid 为 subject。
- `wechat_web` 身份使用独立的网站 AppID/openid，属于 Web 用户分类。拥有两端身份后分类为 `both`。
- `user_wechat_union_bindings` 记录可信 UnionID 对应的普通用户，以 `(namespace, unionid)` 及 `(user_id, namespace)` 唯一约束保持归属。namespace 是运维为同一微信开放平台账号设置的稳定非密钥标识，不能随意修改。
- UnionID 来自后端与微信的 code/token 交换，不接受浏览器自行声明的 openid/UnionID，不按昵称、邮箱或 numeric id 推测匹配。
- 正常小程序登录会渐进补齐 UnionID；没有 UnionID 或没有配置开放平台 namespace 时，保留既有 openid 登录路径。
- Web 微信登录仅进入已识别的原账号。未知 UnionID 提示先在小程序重新登录，不创建空白用户，以免历史账号尚未补齐时误注册重复账号。
- Web 邮箱/GitHub 账号可显式绑定尚未占用的微信，其后小程序首次登录接续该 user ID。已有小程序身份却尚未补齐 UnionID 的账号，必须先正常小程序登录，不能用另一个微信抢先声明归属。
- 跨账号冲突拒绝；不迁移、覆盖或自动合并两边的学习记录。
- 两端微信通道在账号设置中作为一种登录方式展示；解绑时一起删除两个通道、UnionID 映射和兼容 openid。必须保留至少一种其他已验证登录方式；2026-11-29 账号安全流程简化后，当前主流程由有效 Web 会话、HttpOnly refresh Cookie 和一次性滑块签发单次操作授权，不再要求重新证明待保留身份的所有权。解绑后原学习记录仍归当前用户。
- 注销写入 UnionID 墓碑，防止换一个应用 openid 重新注册绕过。封禁/注销用户不可通过跨端关联恢复会话。

## Public API

以下均为 `/api/v1` 下普通用户接口：

| 方法/路径 | 作用 |
| --- | --- |
| `GET /auth/wechat/capabilities` | 无缓存的开关/配置可用性，不泄露凭据 |
| `POST /auth/wechat/start` | 当前协议同意后发起网站微信登录 |
| `GET /auth/wechat/callback` | 微信回调，服务端消费 state、换取可信身份 |
| `POST /users/me/identities/wechat/start` | 当前 Web 会话 + 一次性 step-up 后发起绑定 |
| `POST /users/me/identities/wechat/web/step-up/start` | 用已有微信身份完成 Web 安全验证 |
| `POST /users/me/identities/wechat/web/step-up/result` | 读取 HttpOnly 短时验证结果 |

旧 `/wechat/bind/*` 和小程序确认接口仍不注册。现有小程序 `POST /auth/login` 以及微信 code step-up 保留。

网站 OAuth 使用官方 `snsapi_login`、固定回调、随机一次性 state、host-only/HttpOnly/SameSite=Lax Cookie。微信网站接口未文档化 PKCE，本实现不假定其支持；GitHub 现有 PKCE 不变。绑定和验证还关联原用户、会话撤销水位及发起浏览器 refresh Cookie 摘要；会话切换或撤销后回调拒绝。发起按 IP/用户严格限流，Redis 不可用时拒绝。绑定成功撤销旧会话并签发新的 Web 会话。

微信接口要求在 query 中携带 AppSecret/code；HTTPX 日志和 Sentry 的事件、breadcrumb、transaction span 对这些微信 URL 的查询部分脱敏。

## 配置与迁移

`backend/.env.example` 已提供变量名，真实值不得写入仓库：

- `WECHAT_WEB_ENABLED=false`（默认）；
- `WECHAT_WEB_APP_ID`、`WECHAT_WEB_APP_SECRET`：网站应用独立凭据；
- `WECHAT_APP_ID`、`WECHAT_APP_SECRET`：现有小程序凭据；
- `WECHAT_OPEN_PLATFORM_NAMESPACE`：共享开放平台账号的稳定标识，最长 96 字符；
- `WECHAT_WEB_CALLBACK_URL`：必须等于 `USER_WEB_BASE_URL + /api/v1/auth/wechat/callback`；
- `WECHAT_WEB_STATE_TTL_SEC=300`：允许 60～600 秒。

迁移为 `v29_wechat_union_binding`，前置当前分支的 `v28_practice_answer_timing`。只新增映射表，不回填无法证明的 UnionID，也不改旧用户/学习记录。回滚删除新映射表，不删除既有用户、学习记录或 AppID/openid 身份；回滚会丢失本表内已采集的跨端映射，须按生产变更流程备份并在回滚前关闭功能。

## 发布前真实平台验收（待完成）

1. 网站应用审核及微信登录权限已通过。
2. 网站应用与小程序确实绑定同一微信开放平台账号；此事实无法从本地自定义 namespace 自动证明。
3. ✅ 生产固定回调域名、HTTPS 和 Nginx `/api/v1/auth/wechat/*` 路由已核对。
4. ✅ 生产已备份，并由包含 `v29` 的新镜像执行迁移；功能保持关闭。
5. 正常小程序登录能在后端收到 UnionID，原 user ID 和学习记录保持。
6. 获单独发布授权后启用开关；真实扫码/电脑微信确认、取消、登录、绑定、冲突、安全验证、解绑、刷新/退出与小程序真机接续验收。

本地 fixture、SQLite 和模拟微信 HTTP 响应不能替代以上平台与生产验收；PostgreSQL/Redis 真实环境验证状态见任务执行记录。

## 生产部署结果

2026-11-28 03:35（Asia/Shanghai），生产由 `ce45f9db` 更新至 `af0039c5`。`v29_wechat_union_binding` 已通过新 app 镜像显式迁移，数据库 current/head 均为该版本；新映射表当前为 0 行，既有用户与学习数据未改写。`WECHAT_WEB_ENABLED` 未启用，能力接口返回 `{"enabled":false}`。

上次发布中，`update-all` 在迁移前就替换了 app，启动自检因数据库版本落后拒绝启动。这是发布顺序错误，不能视为正常发布步骤。随后改用新镜像执行 `alembic upgrade head`，再替换 app、worker、scheduler，八个容器恢复为 `restart=0`；app、PostgreSQL、Redis healthy，scheduler 进程存活。公网 API health、Admin `/profile`、用户 `/account` 与 `/account/settings` 均返回 200，两端构建 ID 均为 `fDonuJ4ihgxGXbu3qHKP1`，路由清单大小为 3060 字节。后续有迁移的发布必须先构建，再用新镜像显式迁移，最后替换运行服务。

备份：

- PostgreSQL：`/var/lib/docker/volumes/deploy_backup_data/_data/postgraduate_postgres_20261127_192453.dump`，22.6 MB，SHA-256 `90fd87ad58b0fb1e5b14ef04c21ab78b1afbfb4444f816e5f075171ad4e2a761`；`pg_restore --list` 校验通过，1042 个 TOC 条目。
- Redis：`<deploy-root>/redis_backups/redis_20261128_032457.rdb`，SHA-256 `8813a39f070f4a3c739943ba5dae0d290249c00df09e885f7dd7c553bbb7124f`。
- 回滚标签：`deploy-{app,worker,scheduler,admin,web}:before-wechat-personal-af0039c5-20261128`。

新镜像 app 为 `sha256:b9ab79d5ad1c4c3d2fee2f0f4c53fdc0a06052e53db9cfab91fb2d6cd6bee823`、admin 为 `sha256:5c8eb4aef3bb08461679281577c7d20a8071ee3162438677e6b0e06df553050f`、web 为 `sha256:5b985fb6ff941f4da97c32a3cd1939bc5f7201ba72906ccfe19f1f559a5f9c9d`。受保护的 `.env`、Compose、部署脚本与 Nginx 模板哈希未变。按用户要求保留 Docker 构建缓存，未执行缓存清理。部署后 app、worker、scheduler、admin、web、nginx 日志未发现 traceback、critical、fatal、unhandled、uncaught 或 nginx error。

生产证据保存在 `<backup-dir>/wechat-personal-af0039c5-20261128/`。本轮未启用或验证真实微信网站应用扫码、跨端 UnionID 接续、解绑和小程序真机流程；小程序客户端未随本次部署发布。

## 官方依据

管理员关联补齐、个人中心标签过渡和诊断告警修复见 [本轮任务与验收记录](../../prompts/tasks/admin-wechat-binding-2026-11-28.md)。`af0039c5` 只完成普通用户身份绑定与共享页面，未覆盖管理员自助关联，原完成范围说明不完整。

2026-11-28 04:19（CST）已发布 `31391b83`，补齐 Admin 基本资料页的关联入口、官方 OAuth 授权后预览确认及密码验证解绑，并优化基本资料/登录与安全标签过渡。没有新迁移，原 `v29` 保持；实际微信网站应用仍未配置，真实授权待平台设置后验收。公开路由诊断脚本已在新镜像和运行中容器验证；八容器 restart=0，readiness 正常，缓存未清理。备份、构建期资源压力、生产产物验证边界及回退标签均记录在上述任务文档。

- [网站应用微信登录](https://developers.weixin.qq.com/doc/oplatform/Website_App/WeChat_Login/Wechat_Login.html)
- [网站授权接口与 UnionID](https://developers.weixin.qq.com/doc/oplatform/Website_App/WeChat_Login/Authorized_Interface_Calling_UnionID.html)
- [小程序 UnionID 机制](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/union-id.html)
