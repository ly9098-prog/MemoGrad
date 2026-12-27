# 邮箱登录 IP 锁与滑块验证审查记录（2026-11-20）

## 范围与结果

工作树：`<workspace>`，分支 `codex/auth-domain-platform`，提交前基线 `add9d456`。

本轮完成独立 code-reviewer 审查、缺陷修复、重复及无消费状态清理，并按用户授权进行本地提交。Admin、用户 Web、小程序的邮箱验证码登录在首次发送和重发前都需要服务端签发的滑块票据；邮箱验证码错误按登录域、用途和 IP 累计。没有数据库迁移，没有读取或改写真实 `.env`，没有推送或生产部署。

## 接口与状态约束

| 登录域 | 生成挑战 | 验证挑战 | 发信接口 |
| --- | --- | --- | --- |
| 用户 | `POST /api/v1/auth/captcha/slider/start` | `POST /api/v1/auth/captcha/slider/verify` | `POST /api/v1/auth/email/start` |
| Admin | `POST /api/admin/v1/auth/captcha/slider/start` | `POST /api/admin/v1/auth/captcha/slider/verify` | `POST /api/admin/v1/auth/email/login/start` |

发信接口新增必填 `captcha_ticket`。服务端生成图片，答案 X 坐标只保存在 Redis；挑战和票据绑定登录域与请求 IP，票据只能使用一次。滑块成功签票和发信之间仍执行 IP 锁检查。Admin 邮箱激活、恢复，以及已登录用户绑定邮箱沿用各自认证流程，没有额外加入登录滑块（2026-11-26 起 Admin 恢复流程已要求滑块，见下文“安全审查修复”）。

| 配置 | 默认值 | 作用 |
| --- | --- | --- |
| `OTP_IP_LOCK_MAX_FAILURES` | `5` | 同作用域 IP 达到失败上限后锁定 |
| `OTP_IP_LOCK_SEC` | `900` | 失败计数窗口及锁定时间，单位秒 |
| `SLIDER_CAPTCHA_EXPIRE_SEC` | `120` | 滑块挑战和票据有效期，单位秒 |
| `SLIDER_CAPTCHA_MAX_ATTEMPTS` | `3` | 单个滑块挑战的最大错误次数 |
| `SLIDER_CAPTCHA_IP_HOURLY_LIMIT` | `40` | 同域同 IP 每小时生成挑战上限 |

配置已同步 `.env.example`、Settings、Compose 与生产配置校验器。Redis 已配置但不可用时，认证状态读写拒绝服务，不能静默切换进程内状态。只有明确关闭 Redis 的本地测试模式使用本地缓存。

## 审查与修复

独立 reviewer 首轮提出 6 项 P2 和 1 项 P3，后续复审补充租约与 CI 检查。以下代码缺陷已修复并经最终增量复审确认；纯视觉挑战的无障碍问题仍作为明确限制保留。

1. **固定颜色暴露缺口。** 删除固定 RGB 缺口轮廓与颜色填充，改为实际纹理与随机颜色、透明度混合。Pillow 渲染和编码移入线程池，避免占用异步事件循环。这只能关闭固定颜色扫描问题，不能据此声称抵抗图像匹配算法。
2. **IP 锁定后仍可继续发信。** 在重发锁、配额预留、挑战创建和 SMTP 之前检查锁定状态；测试确认拒绝请求不会调用 SMTP。
3. **多个挑战并发突破失败上限。** 同域、同用途、同 IP 串行决定认证结果；锁竞争直接返回 429。成功、失败计数、IP 锁定、挑战消费和签票均通过 Redis 原子提交。
4. **锁租约失效后旧请求继续提交。** Lua 在任何写入前检查 IP 锁、挑战锁的 owner，以及读取过的挑战、OTP active 指针或票据等期望值。失去租约、状态替换或过期时整次提交被拒绝，旧请求不能增减计数、消费挑战或签票。释放锁也核对 owner，不能误删 successor 的锁。
5. **取消后的迟到响应继续发信。** 两个 Web 组件使用请求代次、同步取消和卸载保护；小程序组件在取消和销毁后使旧响应失效。挑战期间限制修改邮箱、模式切换和返回操作。
6. **长轨迹溢出或丢失起点。** 三端降采样时保留起点，轨迹最多 64 点且包含实际终点；删除人为补时，使用真实计时。过快操作提示重试。
7. **测试假阳性与持续检查。** Admin 超长规范化邮箱测试补合法格式票据，确保仍因邮箱校验失败。CI 增加滑块单测与 Admin API 检查，Reliability 的认证集成步骤显式加入真实 Redis 测试并携带 `--run-integration`。

清理范围包括 Admin 与用户重复的 IP/错误映射辅助逻辑、重复失败计数逻辑、重复吞异常的锁释放代码，以及 Redis 中没有消费者的 `target_y`。小程序滑块提取成独立组件，登录页只负责开关与发信衔接。没有以本次定向清理宣称整个仓库不存在死代码。

## 验证证据

| 检查 | 实际结果 | 边界 |
| --- | --- | --- |
| 后端认证、Admin API、OTP、滑块、缓存、配置与代理定向回归 | **94 passed** | 本地 SQLite；1 项既有 Starlette TestClient 弃用警告 |
| 真实独立 Redis 集成 | **11 passed** | 测试自建 Unix socket/AOF Redis；未连接生产 |
| Admin `npm run check` | **2202 passed**，类型检查、lint、生产构建通过 | lint 为 0 error、72 项既有 warning；最后一次函数签名清理后额外 typecheck 通过 |
| 用户 Web `npm run check` | **5 passed**，类型检查、lint、生产构建通过 | 本地构建 |
| 小程序登录、组件路径、包质量、启动与游客专项 | **91 passed** | Node 契约测试及 JS 语法检查，不是真实微信运行时 |
| Chromium 交互 | **12 场景通过** | Admin/User × 1440/390px × 长拖动/90 次键盘调整/验证中取消；认证 API 为 mock |
| Python Ruff、compileall 与 Git diff | 通过 | 定向检查本轮文件 |

Redis 的 11 项包括同 IP 不同挑战并发上限、12 路票据消费仅 1 次成功、挑战与票据实际过期、签发/验证/票据消费/OTP 消费入口在 Redis 停止后拒绝，以及 **OTP/滑块 × 正确/错误 × IP/挑战租约失效** 的 8 个确定性案例。这 8 个案例在提交前暂停旧请求，使锁过期并由新 owner 接管，然后恢复旧请求，检查旧请求拒绝且挑战、计数与 successor 的锁保留。

Chromium 使用后端实际生成的图片，校验成功时发信请求恰好 1 次且携带票据，取消时为 0 次；检查起点、轨迹上限、横向溢出和 pageerror。它不替代真实 SMTP 投递或真人反机器人验收。

原始本地日志位于 `/tmp/auth-slider-backend-fenced-final.log`、`/tmp/auth-slider-fenced-redis.log`、`/tmp/auth-slider-admin-check.log`、`/tmp/auth-slider-web-check.log`、`/tmp/auth-slider-miniprogram.log`。本轮最终结果与调研记录副本保存在 `evidence/slider-captcha-2026-11-20/review/`。父目录的截图属于前期 4 场景检查，不能代替最终 12 场景的结果记录。

## 尚未完成的验收与限制

- **纯视觉挑战仍缺少非视觉替代途径。** 方向键和 Enter 解决键盘操作，但屏幕阅读器用户仍不能独立识别图片缺口，本轮未将其标记为已解决。
- **自建滑块不能保证抵抗图像求解与自动化轨迹。** 实际防线还依赖单次票据、域/IP 绑定、发信配额和验证码 IP 锁；没有完成专业反机器人效果评估。
- 扩大运行小程序页面预算检查时发现既有 `pages/home/home.js` 超过 800 行；本轮未修改首页或放宽门禁。上表 91 项属于本轮相关专项，不能称为小程序全仓门禁通过。
- 真实微信开发者工具、模拟器、真机、生产 SMTP/OAuth 与生产部署均未在本轮验收。

## 联网核对

本轮实读 Redis 官方文档（HTTP 200），核对租约不能被假定一直有效，以及服务端脚本原子执行的语义：

- [Distributed Locks with Redis](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/)
- [Scripting with Lua](https://redis.io/docs/latest/develop/programmability/eval-intro/)

采用提交时原子校验 owner 与期望状态，未仅通过延长锁 TTL 声称关闭租约问题。

## 提交与收尾

已完成本地提交 `1078720b12d3d110db9375eba82f33123aee7e92`：`feat(auth): guard email login with slider captcha and IP locks`，仅显式暂存 37 个任务文件。独立 reviewer 最终增量复审确认租约问题和 CI 遗漏关闭，未发现新增阻断问题；非视觉替代挑战继续作为未解决限制保留。本轮浏览器会话与两个 Next 预览进程已关闭。报告和证据依现有 ignore 规则保留本地，未强制加入提交。

## 小程序端范围撤回

用户随后明确滑块和跨挑战 IP 失败锁属于 Admin/Web 登录面，不应接入小程序。当前工作树已按此范围撤回小程序接入：

- 删除小程序 `slider-captcha` 组件、页面注册、WXML 引用和对应契约测试。
- 小程序邮箱验证码首次发送与重发恢复为直接调用 `/auth/email/start`，不提交 `captcha_ticket`。
- `EmailOtpStartRequest.captcha_ticket` 改为可选；`client=web` 或携带浏览器 `Origin` 的请求仍必须完成并消费滑块票据，`client=miniprogram` 的请求跳过滑块。
- 用户登录挑战记录客户端类型，验证时必须匹配；小程序验证码错误跳过跨挑战 IP 失败锁，但仍受单挑战错误上限、IP 发信频率、邮箱频率和域名日配额约束。
- Admin 和其他邮箱验证码流程继续默认启用 IP 失败锁。

验证结果：后端认证定向回归 **95 passed**，真实独立 Redis 集成 **12 passed**，小程序登录、组件、包质量、启动与游客专项 **89 passed**；Ruff、compileall、`git diff --check` 通过。未执行微信开发者工具或真机验收。上述撤回改动尚未提交或推送。

## 2026-11-26 go-captcha 迁移

Admin 前端（管理端登录、用户账号登录、邮箱 OTP 与安全设置共用的验证码组件）已从 `rc-slider-captcha` 换成 go-captcha：

- 前端使用官方 `go-captcha-react@1.0.5`（MIT）的 Slide 模式；`rc-slider-captcha` 已移除。
- 官方没有 Python SDK，因此 `backend/app/services/slider_captcha_service.py` 按 go-captcha v2 slide 的生成与校验逻辑实现等价流程；背景、拼图形状与高亮资源来自 `go-captcha-assets`（Apache-2.0），见 `backend/app/assets/go_captcha/NOTICE` 与 `LICENSE`。
- 接口路径不变，字段变更：start 返回 `image`、`thumb`、`width`、`height`、`thumb_width`、`thumb_height`、`thumb_x`、`thumb_y`；verify 请求为 `captcha_id`、`x`、`y`、`trajectory`。目标坐标仍只保存在 Redis，不下发浏览器。
- 保留域/IP 绑定、每小时签发限流、失败计数与锁定、单次票据，以及轨迹起点/终点校验；点位校验与 go-captcha `slide.Validate` 一致（padding=5）。
- 前端仍按容器宽度缩放图片与坐标；键盘验证改为独立预览加范围输入，确认时提交图像坐标。

验证：后端定向回归 **71 passed**（含滑块单测 10 项），真实独立 Redis 认证集成 **12 passed**；Admin `npm run typecheck`、ESLint、**2352** 项 Vitest 与 production build 通过。本地 Chromium 在评审修复后重新验收：「换一张」后重新拖动 go-captcha 拼图，`/auth/captcha/slider/verify` 返回 200；键盘模式两次按服务端实际 target 提交（224、167），均返回 200；随后的邮箱验证码发送返回 503 是本地未配置 SMTP 的既有环境限制，与滑块无关。评审补充的「换一张」重挂载、键盘预览坐标纯函数测试、错误 Y 与轨迹规则用例均已通过。

限制：没有官方 Python SDK，生成算法由本项目维护；图像匹配类自动化仍可能求解该视觉挑战，防线继续依赖票据、域/IP 绑定、签发配额与失败锁定。

部署注意：start/verify 字段不兼容，后端与 `admin-frontend` 必须同批发布；没有数据库迁移。后端镜像需包含 `backend/app/assets/go_captcha`（位于 `backend` 构建上下文，`.dockerignore` 未排除），生产构建后应确认该目录存在。`backend/app/assets/go_captcha/` 的 30 个文件是新增资源，提交时须一并 `git add`；否则 CI/新克隆环境会因缺少背景与拼图资源而无法通过滑块测试。生产 CSP 需保留 `style-src 'unsafe-inline'`（go-captcha 通过 ESM `styleInject` 注入 `<style>`）与 `img-src data:`（验证码图片为 data URI）；后续若收紧为 nonce/hash，须同步改造验证码样式注入。

## 2026-11-26 安全审查修复

对上述实现做白盒审查后修复 4 项问题（未部署生产，无数据库迁移）：

1. **M1 自动化与暴力尝试（部分缓解）。** 滑块失败锁改用独立配置 `SLIDER_CAPTCHA_IP_LOCK_MAX_FAILURES`（默认 5）与 `SLIDER_CAPTCHA_IP_LOCK_SEC`（默认 900），不再与 OTP 锁共用阈值。验证接口限流 `SLIDER_CAPTCHA_VERIFY_IP_HOURLY_LIMIT` 的定位是请求洪泛保护（默认 60 次/IP/小时/域），不是暴力猜测的主约束：失败锁已把错误猜测限制在约 20 次/小时/IP，若再按全部验证计数（含成功）限到 20，会误伤共享出口 IP（校园/运营商 NAT）的正常用户。注意：限流只能压低速率，不能消除图像求解；目标 X 的取值空间约 136–156 个位置、±5 容差即 11 个可命中值，剩余风险仍依赖票据单次性、域/IP/用途/邮箱绑定和 OTP 发信配额。
2. **M2 Admin 密码恢复无验证码。** `POST /api/admin/v1/auth/email/recover/start` 现要求 `captcha_ticket`，并在发信前消费 `domain=admin, purpose=recover` 票据；前端 `/forgot-password` 首次发送与重发都会先弹出滑块。
3. **L1 票据未绑定用途与邮箱。** 挑战和票据现在记录 `purpose` 与 `email_digest`，`consume_ticket` 校验域、用途、邮箱摘要与 IP。用途白名单：user `{login, register}`、admin `{login, activate, recover}`。跨用途或换邮箱复用票据一律按失效处理。`/auth/captcha/slider/start` 请求体新增必填 `purpose`、`email`。
4. **L2 注册冲突枚举。** 冲突检测从 `/register/start` 后移到 `/register/verify`：起始接口对已存在的用户名/邮箱同样返回 200 并发信，只有完成邮箱验证码校验后才返回统一的 `409 注册信息不可用，请检查后重试`，因此起始接口不再能用于枚举。注册起始接口新增按 IP 的小时限流 `PASSWORD_REGISTER_START_IP_HOURLY_LIMIT`（默认 10），且限流在消费票据之前执行。

前端所有 `SliderCaptcha` 调用点改为必传 `purpose` 与 `email`，并在滑块弹窗打开期间禁用邮箱输入，避免邮箱变化导致挑战被重新签发。新增配置已同步 `backend/.env.example`、`Settings`、`deploy/docker-compose.prod.yml` 与生产配置校验器。

### 残余风险处理（第二轮）

- **OTP 域级日配额被单 IP 耗尽（可用性）。** 新增每 IP 对域日配额的贡献上限 `OTP_USER_IP_DAILY_LIMIT`（默认 30）/ `OTP_ADMIN_IP_DAILY_LIMIT`（默认 10），与 email 小时、IP 小时、域日配额一起由 `reserve_rate_limits_strict` 原子预留；单 IP 被拒时不消耗域日配额。默认值下耗尽 user 日配额（100）至少需要 4 个 IP，admin（30）需要 3 个。
- **向任意地址喷洒验证码耗尽全局配额（可用性）。** 未认证入口中收件人没有已知账号（`user_id` 为空）时，额外从独立的 unknown 池预留：`OTP_USER_UNKNOWN_EMAIL_DAILY_LIMIT`（默认 40，域日配额 100）/ `OTP_ADMIN_UNKNOWN_EMAIL_DAILY_LIMIT`（默认 10，域日配额 30）。攻击者用任意地址喷洒最多消耗 40（user）/10（admin），其余配额保留给已有账号的登录、激活等邮件。`user_id` 由服务端查库决定，客户端无法伪造。注册起始接口不再查库，因此注册邮件始终计入 unknown 池（符合其面向新地址的语义）。已认证的邮箱变更/step-up 不计入 unknown 池，但仍受每 IP 日上限与 email/IP 小时配额约束。
- **验证码绕过后的发信放大。** 每 IP 日上限（30/10）与 unknown 池共同约束绕过滑块后的发信总量；即使滑块被自动化求解，单 IP 每天最多消耗 30（user）/10（admin）封验证码邮件，且向任意地址喷洒另有 40/10 的域级上限。
- **注册枚举（剩余部分）。** 见 L2：起始接口已不再返回冲突状态码；枚举需要先证明邮箱所有权。验证阶段仍返回 409，此时用户已证明邮箱归属，不构成匿名枚举。
- **共享出口 IP（校园/运营商 NAT）取舍。** 每 IP 日上限会限制同一出口 IP 后的多用户总量；如需放宽可调高 `OTP_*_IP_DAILY_LIMIT`，但不得超过对应域日配额（生产配置校验器会拒绝）。
- **图像求解。** 本地无法消除：go-captcha 是视觉挑战而非安全边界。账号安全仍由 6 位 OTP（单挑战 3 次、邮箱小时 5 次、IP 小时 20 次、域日配额）承担；滑块的作用只是提高自动化发信成本。
- **盲猜与失败锁。** 失败锁把错误尝试限制在 5 次/15 分钟（约 20 次/小时/IP），按每个猜测约 7.2% 命中率估算，单 IP 每小时约 1.4 次成功签票；票据只允许触发一次 OTP 发信，且仍受上述发信配额约束，因此盲猜不构成账号接管路径。

| 配置 | 默认值 | 作用 |
| --- | --- | --- |
| `SLIDER_CAPTCHA_VERIFY_IP_HOURLY_LIMIT` | `60` | 同域同 IP 每小时验证次数上限（洪泛保护） |
| `SLIDER_CAPTCHA_IP_LOCK_MAX_FAILURES` | `5` | 滑块失败达到该次数后锁定 IP |
| `SLIDER_CAPTCHA_IP_LOCK_SEC` | `900` | 滑块失败计数窗口与锁定时长，单位秒 |
| `PASSWORD_REGISTER_START_IP_HOURLY_LIMIT` | `10` | 注册起始接口同 IP 每小时上限 |
| `OTP_USER_IP_DAILY_LIMIT` | `30` | 单个 IP 对 user 域日配额的贡献上限 |
| `OTP_ADMIN_IP_DAILY_LIMIT` | `10` | 单个 IP 对 admin 域日配额的贡献上限 |
| `OTP_USER_UNKNOWN_EMAIL_DAILY_LIMIT` | `40` | 向无已知账号地址发信的 user 域日上限 |
| `OTP_ADMIN_UNKNOWN_EMAIL_DAILY_LIMIT` | `10` | 向无已知账号地址发信的 admin 域日上限 |

验证：后端定向回归（滑块服务、Admin API、身份流程、用户密码认证、OTP 服务、OpenAPI 合约、配置校验）**84 passed**，OTP 服务与配置校验器 **19 passed**；`tests/test_api` 全量 **869 passed**；真实独立 Redis 认证集成（登录安全 + 认证传输）**28 passed**；Admin `npm run typecheck`、ESLint、**2352** 项 Vitest 与 production build 通过。

**仍未解决的限制**：图像匹配仍可求解视觉挑战；掌握大量真实账号邮箱的分布式攻击仍可耗尽域日配额（unknown 池只约束对任意地址的喷洒）。

## 2026-11-26 界面调整（纯白风格、移除键盘验证、失败内联提示）

已发布 `23c70a3`（仅前端 admin/web）：滑块弹窗改为纯白商业风格；移除右上角「键盘验证」入口与整个键盘面板，滑块仅保留指针拖拽路径，前端键盘回退暂不可用。

已发布 `88a44ef`（仅前端 admin/web）：错误处理对齐阿里云/腾讯云滑块，不再渲染独立错误块和「重新加载验证」链接。
- 校验失败（HTTP 400/403/422）：滑轨变浅红、手柄箭头转红并复位到起点，轨道内显示「验证失败，请重新拖动」；同一挑战首次失败保留原图，第二次失败自动换图并显示「验证失败，已刷新图片」（服务端单挑战上限 3 次）。
- 频率限制（429）：轨道内显示「操作过于频繁，请稍后重试」，手柄复位。
- 网络/5xx：显示「网络异常，请刷新后重试」，手柄复位。
- 验证进行中：轨道内显示「正在验证…」。
- 图片加载失败：图片区域显示「加载失败，点击重试」覆盖按钮，不再占用卡片底部。
轨道状态文案通过 `role="status"` 实时区域对屏幕阅读器播报。后端接口与状态码未变，`HTTP_400` 的通用文案仍由后端错误契约决定，前端不再直接展示该文案。

验证：Admin `npm run typecheck`、ESLint、2352 项 Vitest、production build 通过；生产 admin/web 已重建，页面 200、构建产物与公网 chunk 含新提示文案且无键盘验证残留。
