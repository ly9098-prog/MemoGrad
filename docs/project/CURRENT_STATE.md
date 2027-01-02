---
title: 当前实现快照（2027-01-01）
type: current
status: active
owner: backend
updated: 2027-01-02
tags: [current, architecture, api, database, admin, miniprogram, deploy]
canonical: true
---

# 当前实现快照（2027-01-01）

> 用途：给新成员、维护者和 Agent 一个“现在到底有什么”的起点，减少从历史文档和旧索引中拼凑事实。
> **版本边界**：生产运行 revision 为 `1560a2167336a568d938bca1754e973a76f874eb`（annotated tag `v5.6.7`，Deploy `53244973429`，release_id `53244973429-1`）；健康检查、role health、OCR readiness 与 K3s 发布协议 1 沿用 `v5.6.3` 已部署基线。2027-01-01 已执行一次 v38→v41 Schema 维护迁移，2027-01-02 的 `v5.6.7` 为纯应用镜像发布、无 Schema 变更，生产库保持 `alembic_version=v41_review_schedule_mastered_at`；后续文档提交不改写生产版本。
> **核验方式（2026-12-29）**：静态扫描当前工作树的 `backend/`、`admin-frontend/`、`miniprogram/`、`deploy/` 与 `.github/workflows/`；直接导入路由并生成 OpenAPI，使用 AST/文件遍历统计测试与模型，离线执行 `alembic heads`。生产版本、CI 和公网结果沿用已有发布记录，本轮未重新查询生产数据库或公网服务。
> **本轮边界**：当前实现仅完成静态核验与计数，未执行完整测试套件、真实账号登录态全流程、小程序真机或生产发布验收。“已实现”表示当前工作树源码存在；“已验证”只指已有 CI、发布运行或历史验收记录确认的事实。
> **发布记录**：`1560a2167` 的 CI `53243461055`、Reliability Gate `53243461022`、CodeQL `53243460599` 均成功；Deploy `53244973429` 已发布 `v5.6.7`（annotated tag object `0c2963ad4…`），release_id `53244973429-1`，`result.json` 为 `status=succeeded`/`stage=complete`/`elapsed_seconds=65`，8 个 Deployment 与 Pod 就绪、0 重启，本次为纯应用镜像发布、无 Alembic 迁移。上一版 `v5.6.6`（`f2029feca`、Deploy `53075717209`、release_id `53075717209-1`）与 `v5.6.5`（Deploy `52780840564`）作为生产基线保留；`v5.6.6` 发布前的两次失败 Deploy（`53015628874` schema 预检、`53068012497` upload 中断）均未停写或形成 `PENDING_RELEASE`，v38→v41 维护迁移于 2027-01-01T01:15:40Z–01:16:24Z 完成（停机约 44 秒）。发布证据、镜像 digest 与迁移数据核对见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。`#85` 的 `render.py`、nginx 模板与 `forwarded_allow_ips` 属清单/配置层变更，本次镜像发布未使其生效；工作流成功不等于所有安全告警已由 GitHub 重扫关闭。
> **服务器发布工具**：`v5.6.6` 与 `v5.6.7` 发布时服务器 `release.py` 仍为含角色健康协议 1 预检的 `2e5feebf…`，`deploy_gateway.py` 仍为 `810fc992…`；两次发布均无部署工具、配置或网关变更，发布后无 `PENDING_RELEASE`。2027-01-02 维护窗口另把服务器 `render.py`（`ddc94726…`）、`hardening.py`（`413fb07f…`）与 nginx 模板（`2d315dcf…`）更新为含 `#85` 的版本并在私密 `security.json` 固定 `forwarded_allow_ips`；`release.py` 与网关未变。

## 1. 产品与服务面

MemoGrad / 22408AI 是考研刷题与题库治理系统，当前包含：

- `backend/`：Python 3.11+、FastAPI、SQLAlchemy 2.0 Async、Alembic；App API、Admin API、异步任务、OCR/AI/导入、导出、复习与统计。
- `admin-frontend/`：Next.js 16.5.3、React 19.3.1、TypeScript 5、Tailwind CSS 4；同时承载用户 Web、`/welcome` 产品官网与管理后台。
- `miniprogram/`：原生微信小程序；主包 2 页 + 12 个分包内 26 页，共 28 个注册页面。
- `deploy/`：单节点 K3s 工具、受限发布网关、Nginx、旧 Compose 回退资料及备份/健康检查脚本。
- 当前 K3s 运行 8 个 Deployment：`postgres`、`redis`、`app`、`worker`、`scheduler`、`admin`、`web`、`nginx`。`app` 是 HTTP 后端；K3s 的 SQLite 仅作控制面 datastore，业务数据仍使用 PostgreSQL 15/pgvector 与 Redis 7。
- `app.ocr_worker.daemon` 是可选外部 OCR 进程，不在当前 8 个 Deployment 中；当前 K3s 的 `worker` 配置为 `OCR_EXECUTION_BACKEND=disabled`。数据库与文件备份由宿主机 systemd timer 执行。

## 2. 技术版本（源码/锁文件）

| 组件 | 当前值 | 证据 |
|---|---|---|
| Python | `>=3.11` | `backend/pyproject.toml` |
| FastAPI | 0.165.0 | `backend/requirements.txt` |
| SQLAlchemy | 2.0.30 | `backend/requirements.txt` |
| Alembic | 1.20.1 | `backend/requirements.txt` |
| pydantic-settings | 2.16.3 | `backend/requirements.txt` |
| Next.js | 16.5.3 | `admin-frontend/package.json` |
| React / React DOM | 19.3.1 | `admin-frontend/package.json` + lock |
| TypeScript | `^5`（lock 5.9.3） | `admin-frontend/package.json` |
| Tailwind CSS | `^4`（lock 4.3.5） | `admin-frontend/package.json` |
| TanStack Query / Table / Zustand | 5.108.4 / 9.3.8 / 5.1.1（lock） | `admin-frontend/package-lock.json` |
| Three.js / Theatre.js | 0.188.0 / 0.7.2（lock，用于 `/welcome`） | `admin-frontend/package-lock.json` |
| Vitest / ESLint | 4.1.12 / 9.39.5（lock） | `admin-frontend/package-lock.json` |
| 小程序依赖 | 仅 devDependency `acorn@8.19.2`；Lottie 为 vendored 文件 | `miniprogram/package.json`、`subpackages/animation/lottie-vendor/` |

> 精确版本以 `requirements.lock`、`package-lock.json` 和包声明为准。

## 3. API 与数据面

### 路由

- Public API 前缀：`/api/v1`。
- Admin API 前缀：`/api/admin/v1`。
- 内部 OCR worker：`/api/internal/ocr-worker`。
- **路由对象**（2026-12-29 静态导入 `router.routes`，含 WebSocket）：本地 `APP_ENV=test` 下 Public 214（213 HTTP + 1 导出 WebSocket，含 2 条仅本地档案挂载的 RAG 路由）、Admin 270、内部 OCR worker 9、应用健康检查 4，合计 497；`APP_ENV=production` + `DEPLOYMENT_PROFILE=cloud_api` 扣除 2 条 RAG 后 Public 为 212（211 HTTP + 1 WebSocket），合计 495。
- **OpenAPI operation**（按 `path + HTTP method` 计数，不含 WebSocket 与静态挂载）：本地 `app.openapi()` 为 441 paths / 496 operations，其中 `/api/v1` 203/213、`/api/admin/v1` 225/270、内部 OCR worker 9/9、应用健康检查 4/4；`cloud_api` 为 439 paths / 494 operations（`/api/v1` 201/211）。
- `app.routes` 本地共 505 项、`cloud_api` 共 499 项；上述合计外另有 4 个静态目录 `Mount`，本地还包含 `/openapi.json`、`/docs`、`/docs/oauth2-redirect`、`/redoc` 4 个开发路由。同一 path 可挂多个 HTTP method，所以 OpenAPI operation 数与 path 数不同；路由对象数也不能与 operation 数混用。

证据：`backend/app/api/v1/router.py`、`backend/app/api/admin/router.py`、`backend/app/api/internal/ocr_worker.py`、`backend/app/main.py`。

### 数据库

- ORM（2026-12-31 静态复核）：54 个模型模块（排除 `__init__.py`），51 个含表，95 个不同 `__tablename__`。
- Alembic：160 个迁移文件；离线 `alembic heads` 唯一 head 为 `v41_review_schedule_mastered_at (head)`。
- 历史核验口径：2026-11-20 生产审查记录为 81 张物理表；2026-12-27 单节点 K3s 切换停写基线为 96 张 public 表、48,212 行，迁移版本已是 `v38_notification_channels`。这两个数字均为日期快照，本轮未直接连接生产库。
- 生产迁移口径（2027-01-01）：维护迁移已将生产库由 `v38_notification_channels` 经 v39/v40 升至 `v41_review_schedule_mastered_at`；迁移后 `review_schedules` 552 条、`review_records` 1349 条均为 `sm2_v1`，`review_session_occurrences` 1349 条，`review_schedules.mastered_at` 非空 418 条而 `mastered=true` 426 条（8 条孤儿排期按设计保持 `NULL`），详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
- 主要数据域：身份/Admin/RBAC、题库/版本/知识点、导入/pipeline/batch、错题/复习/练习/行为、AI 日志/模型配置、番茄钟/水印/绑定/考试、通知与邮件投递、推荐/学习计划/导出/向量。

证据：`backend/app/models/`、`backend/alembic/versions/`、`docs/backend/DB_SCHEMA.md`、`docs/backend/notifications.md` 及[K3s 迁移运行手册](../operations/k3s-single-node-migration.md)。

## 4. 身份与认证

- 普通用户学习数据所有者为 `users.id`；登录身份由 `user_auth_identities` 承载，唯一键为 `provider + namespace + subject`。
- 已实现身份：微信、本站验证邮箱、GitHub、可选账号密码（provider `password`，凭据在 `user_password_credentials`）。首次设置普通用户密码时可由后端静默生成稳定随机登录名，并优先返回已验证邮箱作为重新登录标识；未验证邮箱不能用于密码登录。
- `users.openid` 是迁移兼容字段，不再是唯一身份来源。
- Web 会话使用 access token + HttpOnly refresh cookie；用户与 Admin 使用隔离的 JWT/身份域。
- Admin 使用独立用户名/密码，可选已验证邮箱 OTP、JWT、Cookie、RBAC 与审计。
- Web 微信 OAuth/UnionID、普通用户 Web↔小程序显式账号统一、管理员 Web↔小程序学习账号关联均有独立代码路径与开关：`WECHAT_WEB_ENABLED`、`USER_MINI_BINDING_ENABLED`/`USER_MINI_BINDING_CLIENT_READY`、`ADMIN_MINI_BINDING_ENABLED`/`ADMIN_MINI_BINDING_CLIENT_READY`，源码默认均为 `false`，生产状态须查环境。账号统一仅在双方明确同意、冲突检查通过后迁移白名单数据；管理员关联不迁移学习数据、不签发 Admin JWT，但有效映射会经 `require_app_permission` 动态授予受限 App 路由权限，删除映射保留学习会话并立即使权限失效；所有流程都不得自动合并账号。
- **当前管理端实现**：`admin-frontend/src/lib/api/client.ts` 将 access token 持久化到 `sessionStorage`（键 `admin_access_token`）。旧 UI 规则写成“只存内存”与实现不一致；本轮已修正文档并保留安全风险说明，未改代码。

证据：`backend/app/models/user.py`、`user_auth.py`、`user_password.py`、`backend/app/api/v1/auth_password.py`、`auth_email.py`、`auth_oauth.py`、`admin-frontend/src/lib/api/client.ts`。

## 5. 学习闭环

- 刷题：随机/顺序/智能练习、知识点专项、错题重练；练习提交有单题和批量；逐题时间采集已实现。Web 用户端 `/practice/knowledge` 按知识点练习页（2026-12-30）读取知识地图目录与去重题量，以 `knowledge_point_id` + `include_descendants` 发起随机练习，整科目概览不直接发起练习。
- 错题：列表、统计、任务流、详情、诊断/错因、批量掌握、重练；软删除。
- 复习：按排期版本调度；存量 `sm2_v1` 保持质量 0–5、EF 下限 1.3、早期 1/6 天间隔，新错题默认 `retention_v2`（连续正确 1/2/4 天后进入适应性低频维护，同一上海自然日只推进一次）；今日概览按学习计划和考期提供软预算与考前降载，建议剩余扣除今日完成（含手动掌握并按题去重），容量耗尽显示 0 与超额但仍可继续，队列按逾期/薄弱/到期交错防饥饿；Web `/mistakes/review` 与小程序 `review-today` 共用 `/review/today/*`、`grade-batch` 和 `master/unmaster`，旧版本/冲突可刷新任务且同份提交幂等，批内重复 occurrence/request_id 返回稳定 `REVIEW_BATCH_DUPLICATE`，每条排期按用户全局锁与规范题目锁顺序串行，错题批量读取前先取用户锁且取得题目锁后重读实体，手动掌握/撤销锁内重读并拒绝 inactive 行（`changed=false` 无写入），v40 为存量 ReviewRecord 回填 `__legacy_pre_v40__` claim 使旧重放不计费，ReviewSessionOccurrence 与原 ReviewRecord 原子提交并保证同一 occurrence 最多计时一次，错误结果使用所属排期的 `algorithm_version`（无归属为 `unknown`）；v41 由排期自身持有掌握事件 `review_schedules.mastered_at`，孤儿排期也能掌握并计入今日完成，降级删除该列且孤儿时间戳不可恢复（降级前须整库备份并归档）；变式由最新权限版本提供并只走普通练习；练习选题的 Leitner 与复习调度是不同机制。
- 统计看板：总览、学科、趋势、行为、遗忘、AI 诊断、Dashboard、成长；错题 AI 洞察当前为 `WRONG_BOOK_INSIGHT_VERSION = "v2"`，走 `/api/v1/stats/ai-diagnosis`，有 60 天证据边界、LLM 尝试和规则降级。
- 408：试卷/题目/作答/历史/软删除；学习中心、知识地图、知识路径、自适应学习有对应模型/路由。知识地图 `overview` 科目汇总提供 `trainable_question_count`、`subjects/{id}` 节点提供 `subtree_trainable_question_count`，均为活跃考纲内按题去重（2026-12-30）。
- 番茄钟：会话、学科分配、暂停区间、用户设置、统计；统计只计已结束会话。
- 公式/导出：公式卡、分类/版本、函数图、PDF/DOCX 异步导出；PDF 始终可用，DOCX/WebSocket 受标志控制。

证据：`backend/app/services/sm2_service.py`、`review_scheduler.py`、`practice_service.py`、`stats_service.py`、`ai/prompts_learning.py`、`api/v1/review.py`、`stats.py`、`exports.py`、`miniprogram/app.json`。

## 6. 通知中心与产品官网

- 通知中心已包含站内通知、邮件通知和双通道发送（`station` / `email` / `both`）；管理端支持广播/定向、定时发布、编辑/删除待发送通知、撤回已发送通知、富文本块、图片上传、收件人预览和邮件投递状态。
- 数据模型为 `notifications`、`notification_recipients`、`notification_read_receipts`、`notification_email_deliveries`；对应迁移为 `v35_station_notifications` 至 `v38_notification_channels`。
- 普通用户接口在 `/api/v1/notifications`，Admin 接口在 `/api/admin/v1/notifications`；邮件通道默认关闭，需 `NOTIFICATION_EMAIL_ENABLED=true` 及有效 SMTP 配置，代码中存在不代表生产已启用或真实送达已验证。
- 用户 Web 根路径按 Host 分流：Admin Host 进入 `/dashboard`，其他 Host 进入 `/welcome`。`/welcome` 以 Three.js + Theatre.js 实现 `考研 408 / 专项练习 / 错题复盘 / 小程序一览` 四幕场景，包含桌面、触屏与降级路径，并保留奶蛙打招呼、连点逗笑等彩蛋交互。
- 品牌标识、README 预览与奶蛙彩蛋动图在 `v5.6.0` 标签之后的 `d2b69a35d`、`f106e294e` 提交中更新；`f106e294e` 已通过 CI/Reliability/CodeQL，生产发布与浏览器验收见[部署记录](DEPLOY_CHANGELOG.md)。

证据：`backend/app/models/notification.py`、`backend/app/services/notifications_*`、`admin-frontend/src/app/welcome/`、`admin-frontend/src/app/page.tsx`、`docs/backend/notifications.md`。

## 7. OCR、AI 与导入

- 导入链路：`question_imports` + `import_pipelines`/chunks + batch jobs + 人工审核；不存在纯 AI 自动入库。
- OCR 纠错固定为 `PaddleOCR-VL → OpenAI-compatible LLM（Qwen/GLM 等由数据库配置选择）→ rule fallback`；每个候选经过安全/质量门禁。
- AI 凭据不通过环境变量提供；`admin_ai_model_configs` 存加密 key，启用/软删除由 Admin API 管理；生产要求 `AI_CONFIG_ENCRYPT_KEY`。
- 导入入口覆盖文本、Excel、PDF、批量图片、OCR；异步任务由 worker/scheduler/OCR daemon 承担。生产 `cloud_api` 的 PDF 只处理文本层，扫描 PDF 前置 OCR 由 `load_scanned_pdf()` 明确拒绝：非空 blocks 可继续，空 blocks 失败，且不会自动转交图片/批量图片的 `OCRGateway` 路径补扫。
- 受部署配置控制的 AI/OCR/向量能力不可用时，核心刷题不依赖它们。

证据：`backend/app/features/ocr_fix/router.py`、`pipeline_orchestrator.py`、`backend/app/services/model_config_resolver.py`、`production_config_validator.py`、`backend/app/models/admin_ai_config.py`。

## 8. Admin 与客户端

### Admin

- `admin-frontend/src/app` 共 50 个 `page.tsx`；其中 42 个位于 `(admin)` 分组，覆盖身份/权限、题库/导入、公式/知识治理、推荐/学习分析、系统任务与通知管理。
- API client：统一 JSON/blob、60 秒超时、trace/request ID、`credentials: include`、401 refresh 重试；Admin/用户两个 base。
- RBAC：前端定义 44 个 `PermissionKey`，`*` 通配；`adminRoutes` 为 24 项；`adminNavigation` 顶层为 6 项（1 个直接路由 + 5 个分组），展开后共 24 个路由项；通知权限为 `notification:read` / `notification:send`。客户端路由守卫在 `admin-shell.tsx`，应用根未发现 `middleware.ts`。
- 253 个 Vitest 测试文件（2026-12-29 静态遍历 `src/**/*.test.ts`），Vitest 配置仅包含 `src/**/*.test.ts`；本轮未执行 `npm run check`。
- 设计 token 源：`src/app/globals.css`；基础组件 `src/components/ui/`；布局 `src/components/layout/`。

### 小程序 / 用户 Web

- 小程序：2 主包页面（`pages/home`、`pages/login`）+ 12 分包、26 分包页面，共 28 个注册页面；主包/分包边界是发布约束。
- 分包：study 5、exam 4、account 3、agreement 3、formulas 2、knowledge 2、export 2；dashboard/pomodoro/animation/productivity/plan 各 1。`account` 分包提供通知列表与详情。
- 测试（2026-12-29 静态计数）：395 个顶层 `tests/test-*.js` 脚本；`miniprogram/tests/` 下所有 `.js` 合计 412 个；`render_regression/` 有 7 个 JSON 渲染 fixture（另有 `run.js`）；没有统一 `npm test`。
- 配置：`LOCAL_DEBUG=false`；体验/正式 API 都指向 `https://api.xzshub.top/api/v1`；`enableMathImage=false`；错题导出和导出 WebSocket 默认开启；用户 Web 与 Admin 共用 `admin-frontend/`，用户 Web 的根路径已改为 `/welcome`。
- 设计 token 源：`miniprogram/styles/tokens.wxss`、`styles/components.wxss`、`app.wxss`；`app.json` 当前窗口背景 `#F4F4EE`。

证据：`miniprogram/app.json`、`miniprogram/config.js`、`miniprogram/styles/`、`admin-frontend/src/app/`、`admin-frontend/src/lib/`。

## 9. 部署、健康检查与运行默认值

### 生产与发布基线

- 生产入口：单节点 K3s v1.37.4+k3s1（单 server；内置 SQLite 仅作集群 datastore，应用数据为 PostgreSQL 15/pgvector 与 Redis 7）；8 个 Deployment 为 `postgres`、`redis`、`app`、`worker`、`scheduler`、`admin`、`web`、`nginx`。GitHub Actions 经受限网关发布固定 digest 镜像，由服务器侧 `release.py` 导入并更新，见[迁移运行手册](../operations/k3s-single-node-migration.md)和 [GitHub Actions 发布](../operations/k3s-github-actions.md)。旧 `deploy/scripts/deploy.sh` 受 `deploy/k3s/.generated/ACTIVE` 标记拦截，仅保留作回退资料。
- 生产运行版本：tag `v5.6.7`（annotated tag object `0c2963ad4…`）、revision `1560a2167336a568d938bca1754e973a76f874eb`；Deploy run `53244973429`（`image_transport=offline`）已完成，release_id 为 `53244973429-1`，8 个 Deployment/Pod 就绪、0 重启，镜像 digest、readiness、公网健康、备份与受保护结果核对通过，详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。本次为纯应用镜像发布、无 Schema 变更，生产 `alembic_version` 保持 `v41_review_schedule_mastered_at`（2027-01-01 v38→v41 维护迁移，停机约 44 秒）；`#85` 的 `forwarded_allow_ips`、`/api/internal/` 限流与 Admin 404 已由同日维护窗口随配置层落地生效（镜像与 tag 未变，见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md) 的“#85 配置层落地”条目）。
- GitHub workflow 共 4 个：`ci.yml`（主质量门禁）、`reliability.yml`、`deploy.yml`（tag + 固定 commit 发布）与 `publish-images.yml`（镜像构建/发布）。部署不自动执行 Schema 迁移。
- 生产配置必须满足 `APP_ENV=production` 且 `DEPLOYMENT_PROFILE=cloud_api`。
- 后端角色：`app`（HTTP）、`worker`（pipeline/reaper/AI prewarm）、`scheduler`（清理/导出/outbox/通知派发/邮件投递/推荐指标/健康监控）；可选 `ocr_worker.daemon` 独立轮询远程 OCR 并在子进程运行 PaddleOCR。K3s 渲染器将 `worker` 的 `OCR_EXECUTION_BACKEND` 设为 `disabled`。
- 本地默认 `APP_ENV` 是 `production`，`DATABASE_URL` 默认 SQLite；这只适用于本地兼容，不代表生产配置。
- 常用能力默认：`OCR_ENABLED=False`、`VECTOR_ENABLED=False`、`VECTOR_MODE=off`、`WECHAT_WEB_ENABLED=False`、`AUTH_EMAIL_ENABLED=False`、`NOTIFICATION_EMAIL_ENABLED=False`、`USER_MINI_BINDING_ENABLED=False`、`USER_MINI_BINDING_CLIENT_READY=False`、`ADMIN_MINI_BINDING_ENABLED=False`、`ADMIN_MINI_BINDING_CLIENT_READY=False`。
- 导出/自适应：`EXPORT_DOCX_ENABLED=True`、`EXPORT_WEBSOCKET_ENABLED=True`；`ADAPTIVE_LEARNING_ENABLED`、`ADAPTIVE_INTERVAL_ENABLED`、`ADAPTIVE_DIFFICULTY_ENABLED`、`ADAPTIVE_PATH_ENABLED`、`ADAPTIVE_WEIGHT_ENABLED` 默认开启，`ADAPTIVE_DRY_RUN=False`。
- 质量/安全：`UNIFIED_SAFETY_MODE=shadow`、`DOMAIN_QUALITY_GATE_MODE=off`、`QUALITY_GATE_ENFORCE_ENABLED=False`、`STRUCTURE_FREEZE_MODE=legacy`；生产是否覆盖需查环境，不能从代码默认值推断。

### 健康检查与发布协议 1（已随 v5.6.3 部署）

- **状态边界**：以下改动已随 `v5.6.3`（`cce2f3863`，Deploy `52506927563`）部署，生产 `/health/ready` 返回 200 且 `degraded=false`；普通 Deploy 只替换镜像，不会自动把新探针或新环境变量写入在线 Deployment，在线角色探针以实际 Deployment 清单为准。完整语义与升级顺序见[健康检查边界](../operations/k3s-github-actions.md#健康检查边界)。
- **API readiness**：`/health/live` 只检查 HTTP 进程响应；`/health/ready` 总预算 4 秒，其中 DB、Redis、Alembic、staging 可写性、角色依赖与 OCR 静态配置共用 3 秒核心预算，超时取消并返回 503。核心通过后并行执行 staging 容量与队列诊断，每项 250 毫秒并发刷新预算；异常或超时返回 200、`degraded=true`。
- **缓存与日志**：Alembic 版本、staging、容量与队列按进程缓存，正常 60 秒、失败/降级 5 秒并合并并发刷新；不可变 Alembic head 单独缓存，迁移目录解析与文件系统检查移出事件循环。队列不可用或容量失败标记降级；`app.readiness` 仅在状态变化时记录 `health.readiness.changed`，健康访问日志保留失败、首条恢复和至少 1 秒的慢请求，DEBUG 下完整输出。
- **OCR readiness**：`/health/ready` 只校验 OCR 静态配置与云端隔离，不请求远端 PaddleOCR；无效云端 OCR 配置仍为 503。显式 PaddleX 连通性诊断统一请求同源 `/openapi.json` 且仅 2xx 成功；该路由不等于真实识别验收，也不作为核心刷题 API 的准入依赖。
- **worker/scheduler 心跳**：角色健康协议版本为 `ROLE_HEALTH_PROTOCOL=1`。进程初始化后每 10 秒向 `ROLE_HEALTH_FILE` 原子写入协议、角色、PID/进程启动标识、单调更新时间及受管任务健康状态；校验脚本要求角色与 PID 匹配、受管常驻任务非空且未结束、标记不超过 45 秒。临时 I/O 失败持续重试并只记录首条警告与首次恢复，退出时清理标记。K3s 渲染器为 `worker`/`scheduler` 增加 `/tmp/memograd-{worker,scheduler}-health.json` 和 `python -m app.core.role_health --check <role>` exec 探针：startup 每 10 秒、最多失败 30 次；liveness/readiness 每 15 秒、最多失败 3 次；单次超时 5 秒。
- **发布预检协议**：仓库 `deploy/k3s/release.py` 的只读预检 Pod 会先导入候选镜像的 `ROLE_HEALTH_PROTOCOL`，要求值为 1 且 `check_role_health` / `monitor_role_health` 可调用，再验证 Alembic head 与挂载权限；缺失模块、入口或协议不符会在暂停维护定时器和停止业务写入前阻断，`v5.6.2` 等旧镜像会被拒绝。服务器当前安装的 `release.py`（`2e5feebf…`）已包含这项检查，并由 `v5.6.3` 候选镜像于停写前实际验证通过。

证据：`backend/app/core/config.py`、`deployment_profile.py`、`production_config_validator.py`、`backend/app/main.py`、`backend/app/core/{readiness_cache,readiness_response,runtime_task_registry,role_health,ocr_health}.py`、`backend/app/services/{ocr_readiness,ocr_paddlex_http_client,readiness_dependency_probes}.py`、`.github/workflows/deploy.yml`、`deploy/k3s/render.py`、`deploy/k3s/release.py`。

## 10. 文档校正记录

### 2027-01-02

| 漂移 | 处理 |
|---|---|
| 本页生产版本仍写 `v5.6.6@f2029feca`、Deploy `53075717209` | 更新生产为 `v5.6.7@1560a2167`、Deploy `53244973429`、release_id `53244973429-1`；补充纯应用镜像发布无 Schema 变更与生产 `alembic_version` 保持 v41 |
| `#85` 的 render/nginx/`forwarded_allow_ips` 属配置层变更，镜像发布后仍未生效 | 同日维护窗口重新渲染并以补丁方式应用 `nginx-template` ConfigMap 与 `app`/`nginx` 两个 Deployment：`--forwarded-allow-ips` 收紧为固定网段、`/api/internal/` 60r/m 限流与 Admin 404 生效；镜像 digest、tag 与 `source-revision` 未变 |
| 依赖升级后技术版本仍写 Next.js 16.4.6、Zustand 5.1.0、acorn 8.19.0，且仍称未安装 `@tanstack/react-table` | 按 `admin-frontend/package.json`/lock 与 `miniprogram/package.json` 同步为 Next.js 16.5.3、`@tanstack/react-table` 9.3.8、Zustand 5.1.1、acorn 8.19.2；同步 README、SYSTEM_ARCHITECTURE、ADMIN_ARCHITECTURE 与 Admin README 的版本号 |

### 2027-01-01

| 漂移 | 处理 |
|---|---|
| 本页生产版本仍写 `v5.6.5`、迁移状态仍为 v38 | 更新生产为 `v5.6.6@f2029feca`、Deploy `53075717209`、release_id `53075717209-1`；补充 v38→v41 维护迁移、停机约 44 秒、数据核对、两次失败 Deploy 与服务器工具未变；Sentry 3.x 初始化修复纳入生产基线 |
| 生产迁移 head 仍按 v38 快照描述 | 当前生产与仓库唯一 head 均为 `v41_review_schedule_mastered_at`；保留 2026-12-27 v38 历史快照说明 |

### 2026-12-31

| 漂移 | 处理 |
|---|---|
| v5.6.5 发布后本页仍写生产 `v5.6.3` | 更新生产为 `v5.6.5@2a21a49a4`、Deploy `52780840564`、release_id `52780840564-1`；补充镜像 digest、上传耗时、无迁移与无 GitHub Release 边界；健康检查与协议 1 的既有部署说明保留 |
| 复习策略新增模型/迁移后表与迁移计数仍为 94 / 157 | 同步为 95 个 ORM 表名、160 个 Alembic 文件，当前唯一 head 为 `v41_review_schedule_mastered_at`；历史生产迁移版本仍保留为发布快照 |
| 复习回退文档未写 v41 降级会删除 `review_schedules.mastered_at` 及其备份要求 | `REVIEW_INTERVAL_POLICY_MIGRATION.md` 新增 4.1：孤儿排期掌握时间戳不可恢复、`wrong_questions.mastered_at` 冗余不可靠、降级前整库备份并归档非空事件；同步复习算法、冒烟清单与本页复习条目 |

### 2026-12-30

| 漂移 | 处理 |
|---|---|
| 本页未覆盖按知识点练习增量 | 补充 Web `/practice/knowledge` 页面与知识地图 `trainable_question_count` / `subtree_trainable_question_count` 字段说明；契约详见 [USER_WEB_AUTH](../frontend/USER_WEB_AUTH.md)、[题库与练习 API](../backend/api/02-questions-practice.md)、[知识地图 API](../backend/api/05-knowledge-import-rag.md) 与 [知识图谱兼容基线](../architecture/KNOWLEDGE_GRAPH_COMPATIBILITY.md)；本轮未重跑全量测试或生产验收 |

### 2026-12-29

| 漂移 | 处理 |
|---|---|
| v5.6.3 发布后本页仍写生产 `v5.6.2` 与“未部署” | 更新生产为 `v5.6.3@cce2f3863`、Deploy `52506927563`；健康检查与协议 1 已部署，服务器 `release.py` 已更新为 `2e5feebf…` 并通过发布实际验证 |
| 本页将生产版本与当前源码边界混同，并一度把 `a064a942c` 写成 `822dd236b` 上的未提交改动 | 拆分生产 `v5.6.2@b6c2e3aa` 与本地/远端 `main@a064a942c`；明确 health/K3s 改动已提交但未部署，服务器发布工具仍是 `v5.6.2` 基线 |
| 路由对象数与 OpenAPI operation 混用，且旧值为 Public 212/214、Admin 269、合计 494/496 | 2026-12-29 重新静态导入并调用 `app.openapi()`：明确路由对象与 path/method operation 两种口径，更新为本地 497 路由对象 / 441 paths / 496 operations，`cloud_api` 为 495 / 439 / 494 |
| 后端、Admin 与小程序测试静态计数过期 | 更新为后端 971 个 `test_*.py`、11,098 个 AST `test_` 函数定义（3,090 async）；Admin 253 个 `.test.ts`；小程序 395 个顶层测试脚本、412 个测试目录 JS、7 个渲染 fixture，并注明统计方式与未运行边界 |
| Admin 路由/导航计数未说明层级，页面归属表述不清 | 明确 50 个 `page.tsx`（42 个在 `(admin)`）、44 个权限键、24 项 `adminRoutes`；`adminNavigation` 顶层 6 项，展开后 24 个路由项 |
| “当前工作树含未提交安全整改”是旧边界，未覆盖 readiness/role health/K3s 改动 | 改为 `a064a942c` 已提交、未部署状态，补充 4s/3s/250ms、60s/5s 缓存、OCR 不探测远端、worker/scheduler 心跳及旧协议拒绝语义 |
| 生产工具升级被笼统写成已含全部新保护 | 明确服务器工具对应 `v5.6.2` 基线，不含 `a064a942c` 的协议 1 预检；服务器升级与生产部署仍需独立执行 |

### 2026-12-28

| 漂移 | 处理 |
|---|---|
| 本页正文仍是 2026-12-12 快照，且迁移、路由、表名、页面和测试计数过期 | 统一刷新为 2026-12-28 静态口径，并区分当前工作树与已发布 commit |
| `PRODUCTION_ARCH` 仍把已失效的三层 CI Gate 和 OCR deprecated 当作现行事实 | 前置当前 K3s/CI 摘要，原文明确标为 2026-06-24 历史记录 |
| OCR 审计目录的 `CURRENT_STATE.md` 被误当作当前 OCR 状态 | 改为 2026-07-19 冻结历史快照，并指向现行 OCR 文档 |
| 路线图仍称全栈重构账本为唯一活动队列 | 更新为 `ENV-BLOCKED` 历史账本；是否继续或正式关闭待维护者确认 |
| 主题 MOC、Schema、术语表的页面/路由/表名/迁移/测试计数不一致 | 同步 Admin 50/42 页、44 个权限键、24 条路由、94 个表名、28 个小程序页面与当前测试静态计数 |

### 2026-12-12（历史校正记录）

| 漂移 | 处理 |
|---|---|
| 根 `AGENTS.md` 写 React 19.2.4、npm 依赖 `lottie-miniprogram` | 改为 19.3.1；小程序 npm 仅 `acorn`，Lottie 为 vendored |
| `PROJECT_RULES` 同时写“普通用户无密码”和“可选账号密码” | 标注旧轮次已被 2026-11-29 方案替代，更新当前口径 |
| `ROADMAP` 把账号密码登录列为“不做” | 改为已实现的可选 Web 登录；保留管理员自注册/自动合并等禁止项 |
| `STORAGE_DESIGN` 写“系统不保存密码” | 改为普通用户可选 `user_passwords`；Admin 独立密码域 |
| `DB_SCHEMA` 设计原则写“无密码” | 在拆分后的 `docs/backend/db/00-registry.md` 更正 |
| `ADMIN_UI_RULES` 写 access token 只存内存 | 改为当前 `sessionStorage` 实现，并标记安全治理风险 |
| `COMPONENT_RULES` 页面背景/导航色过期 | 改为 `#F8FAFF → #EEF5FF` / `#F4F4EE`（导航窗口色） |
| `ui-refactor/design-system.md` 引用不存在的工作树路径 | 改为当前仓库路径 |
| `ADMIN_API_SPEC` / `DB_SCHEMA_ADMIN` 仍写“未部署/本地” | 改为已上线但以环境开关和当期验收为准 |
| `DEPLOY_PLAN` 顶部元数据日期早于首条记录，且旧记录引用 v33 | 添加当前 head `v34` 说明；保留历史记录的日期语义 |
| `BUGS_HISTORY` 开头把已部署修复写成“未发布” | 保留记录，但加当期部署状态更正 |

## 11. 待确认 / 未验证

- `backend/` 下按工作树文件遍历共 971 个 `test_*.py`（`backend/tests/` 969 个，另 2 个在 `backend/scripts/`）；AST 遍历得到 11,098 个 `test_` 函数定义，其中 3,090 个为 async（不展开 parametrize）；本轮未重新运行 pytest。
- `backend/pytest.ini` 的默认 `testpaths` 只覆盖子集；`tests/test_api`、`tests/core`、`tests/practice` 等需要按清单/显式路径运行。
- `pytest.ini` 与 `pyproject.toml` 存在两套不同的 marker 定义；当前生效的是 `pytest.ini`，不要擅自合并。
- 管理端 50 个页面、42 个 `(admin)` 页面、44 个权限键、24 项 `adminRoutes`、253 个 `.test.ts` 文件均为 2026-12-29 源码计数；本轮未执行 `npm run check`。已发布 commit 的 CI/Reliability 结果只能证明该 commit。
- 小程序 28 个注册页面、395 个顶层测试脚本、412 个测试目录 JS 和 7 个渲染 fixture 均为 2026-12-29 静态计数；未用微信开发者工具编译，也未做模拟器/真机验收。
- 生产数据库、生产功能开关、SMTP/GitHub/微信平台、对象存储、OCR/AI 外部服务、真实邮件送达和备份恢复均未在本轮重新连接或实测。
- `a064a942c` 的 readiness、role health、OCR readiness 与 K3s 协议 1 改动已随 `v5.6.3` 部署；服务器 `release.py` 已安装协议预检并经 `v5.6.3` 发布实际验证。普通 Deploy 只替换镜像，是否已将 worker/scheduler exec 探针写入在线 Deployment 清单需以实际清单核验，本页不据渲染器源码断言。
- `.gitignore` 当前放行 `docs/**/*.md`、`_meta/catalog.json`、`_meta/search-index.json` 和 `scripts/docs` 的维护文件；既有已跟踪的图片、日志、JSON 等证据不会因此自动取消跟踪。核验时 `docs/` 有 520 个已跟踪文件（365 个 Markdown 及 155 个既有证据/工具文件）。实际状态仍以 `git status` 和 `git ls-files docs` 为准。
- 此前的 CodeQL / Secret Scanning 整改、Admin 权限边界修复已随 `v5.6.1` 发布并包含在 `v5.6.2` 生产基线中；`a064a942c` 是 2026-12-29 的 readiness/role health/K3s 发布协议提交，不应与旧安全整改或生产版本混同。
- 按知识点练习（后端 `50a3b6d80`、前端初版 `fa60a3b7a`）已包含在 `v5.6.5` 生产镜像中，交互优化 `89ca768c0`（搜索/排序/帮助/交卷统计刷新）已随 `v5.6.6` 进入生产；现有验证覆盖隔离 SQLite 真实后端联调、浏览器 E2E、定向回归与前端全量检查，部署验收未包含该功能的生产逐功能流程，真实异步投影 worker 更新、PostgreSQL 大数据量性能与微信小程序真机验收仍未完成。目录题量与练习实际题池在多父边场景和整科目入口下可能不一致，详见 [知识图谱兼容基线](../architecture/KNOWLEDGE_GRAPH_COMPATIBILITY.md)。
- `v5.6.7` 部署验收覆盖镜像 digest、8/8 Deployment 与 Pod（`postgres`/`redis` 为原 Pod 未替换）、集群内 readiness、公网五项入口、Sentry 初始化日志、staging 标记、定时器与停写备份；同日配置层维护窗口另核对 8 个 Deployment 均 1/1、`app`/`nginx` 重启 0、`/api/internal/` 在 apex 与 `api.` 返回 429、Admin 主机返回 404、普通 `/api/` 未受影响且客户端真实 IP 未被节点地址覆盖；`v5.6.6` 的复习调度 v38→v41 迁移核对了存量策略与掌握时间戳数据。以上均未做逐功能生产验收、小程序真机验收或恢复演练；offsite 备份仍按配置 inactive。

## 12. 继续阅读

- [架构 MOC](../topics/architecture.md)
- [后端与数据 MOC](../topics/backend-data.md)
- [认证 MOC](../topics/auth.md)
- [导入与 AI MOC](../topics/import-ai.md)
- [通知中心契约](../backend/notifications.md)
- [部署与运维入口](../operations/README.md)
- [主题总入口](../README.md)
