---
title: 当前实现快照（2026-12-29）
type: current
status: active
owner: backend
updated: 2026-12-29
tags: [current, architecture, api, database, admin, miniprogram, deploy]
canonical: true
---

# 当前实现快照（2026-12-29）

> 用途：给新成员、维护者和 Agent 一个“现在到底有什么”的起点，减少从历史文档和旧索引中拼凑事实。
> 核验对象：当前生产源码基线 `main@b6c2e3aaf`；release tag `v5.6.2` 指向 `b6c2e3aaf36c689143f159e3777beb8f5d3e7734`。此前的 CodeQL / Secret Scanning 整改已由 `c02319dec` 提交并随 `v5.6.1` 部署；`v5.6.2` 更新了 GitHub Actions 发布链路、K3s 工具测试与文档，不改变业务运行代码或 Schema。
> 核验方式：静态扫描 `backend/`、`admin-frontend/`、`miniprogram/`、`deploy/`；读取依赖锁文件、ORM 模型、路由、配置与工作流；离线执行 `alembic heads`；通过 GitHub API 与公网探针核对版本门禁和生产发布结果。
> **本轮边界**：本轮执行了 GitHub Actions 生产发布与公网验收；未直接查询生产数据库，未执行真实账号登录态全流程或小程序真机验收。因此“已实现”指源码可见；“已验证”只指版本化 CI、发布运行或本轮公网检查确认的事实。
> 远端版本边界：`b6c2e3aaf` 的 CI `52355424644`、Reliability Gate `52355424648`、CodeQL `52355423614` 均成功；Deploy `52355473130` 已发布 `v5.6.2`。`v5.6.1` 与 Deploy `52205116984` 作为上一版回退基线保留；工作流成功不等于所有安全告警已由 GitHub 重扫关闭。
> 生产工具补充核验：2026-12-29 已经独立安装 `b6c2e3aaf` 的新版 `release.py` 与 `deploy_gateway.py`，完成源码摘要、只读预检、网关状态及真实 systemd notify 冒烟检查。八个 Deployment 的 UID/generation/spec、定时器和业务发布标记保持不变；详见[发布工具升级记录](DEPLOY_CHANGELOG.md#2026-12-29--生产-k3s-发布工具独立升级b6c2e3aaf)。新工具的完整生产发布与 registry 拉取仍待后续验收。

## 1. 产品与服务面

MemoGrad / 22408AI 是考研刷题与题库治理系统，当前包含：

- `backend/`：Python 3.11+、FastAPI、SQLAlchemy 2.0 Async、Alembic；App API、Admin API、异步任务、OCR/AI/导入、导出、复习与统计。
- `admin-frontend/`：Next.js 16.4.6、React 19.3.1、TypeScript 5、Tailwind CSS 4；同时承载用户 Web、`/welcome` 产品官网与管理后台。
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
| Next.js | 16.4.6 | `admin-frontend/package.json` |
| React / React DOM | 19.3.1 | `admin-frontend/package.json` + lock |
| TypeScript | `^5`（lock 5.9.3） | `admin-frontend/package.json` |
| Tailwind CSS | `^4`（lock 4.3.5） | `admin-frontend/package.json` |
| TanStack Query / Zustand | 5.108.4 / 5.1.0（lock）；未安装 `@tanstack/react-table` | `admin-frontend/package-lock.json` |
| Three.js / Theatre.js | 0.188.0 / 0.7.2（lock，用于 `/welcome`） | `admin-frontend/package-lock.json` |
| Vitest / ESLint | 4.1.12 / 9.39.5（lock） | `admin-frontend/package-lock.json` |
| 小程序依赖 | 仅 devDependency `acorn@8.19.0`；Lottie 为 vendored 文件 | `miniprogram/package.json`、`subpackages/animation/lottie-vendor/` |

> 精确版本以 `requirements.lock`、`package-lock.json` 和包声明为准。

## 3. API 与数据面

### 路由

- Public API 前缀：`/api/v1`。
- Admin API 前缀：`/api/admin/v1`。
- 内部 OCR worker：`/api/internal/ocr-worker`。
- 已挂载路由对象计数：Public 212（另有 2 条仅在非受限环境挂载的 RAG 条件路由，因此本地为 214）、Admin 269、内部 OCR worker 9、应用健康检查 4；不含 RAG 合计 494，含 RAG 合计 496。
- 这些是当前路由对象计数，不等于运行时 OpenAPI operation 数量，也不代表每个部署都启用了对应能力。

证据：`backend/app/api/v1/router.py`、`backend/app/api/admin/router.py`、`backend/app/api/internal/ocr_worker.py`、`backend/app/main.py`。

### 数据库

- ORM：54 个模型模块（排除 `__init__.py`），51 个含表，94 个不同 `__tablename__`。
- Alembic：157 个迁移文件；离线 `alembic heads` 为 `v38_notification_channels (head)`。
- 历史核验口径：2026-11-20 生产审查记录为 81 张物理表；2026-12-27 单节点 K3s 切换停写基线为 96 张 public 表、48,212 行，迁移版本已是 `v38_notification_channels`。这两个数字均为日期快照，本轮未直接连接生产库。
- 主要数据域：身份/Admin/RBAC、题库/版本/知识点、导入/pipeline/batch、错题/复习/练习/行为、AI 日志/模型配置、番茄钟/水印/绑定/考试、通知与邮件投递、推荐/学习计划/导出/向量。

证据：`backend/app/models/`、`backend/alembic/versions/`、`docs/backend/DB_SCHEMA.md`、`docs/backend/notifications.md` 及[K3s 迁移运行手册](../operations/k3s-single-node-migration.md)。

## 4. 身份与认证

- 普通用户学习数据所有者为 `users.id`；登录身份由 `user_auth_identities` 承载，唯一键为 `provider + namespace + subject`。
- 已实现身份：微信、本站验证邮箱、GitHub、可选账号密码（provider `password`，凭据在 `user_passwords`）。
- `users.openid` 是迁移兼容字段，不再是唯一身份来源。
- Web 会话使用 access token + HttpOnly refresh cookie；用户与 Admin 使用隔离的 JWT/身份域。
- Admin 使用独立用户名/密码，可选已验证邮箱 OTP、JWT、Cookie、RBAC 与审计。
- 管理员与小程序学习账号的关联、普通用户小程序确认、Web 微信 OAuth/UnionID 均有代码路径，但受开关/部署状态控制。
- **当前管理端实现**：`admin-frontend/src/lib/api/client.ts` 将 access token 持久化到 `sessionStorage`（键 `admin_access_token`）。旧 UI 规则写成“只存内存”与实现不一致；本轮已修正文档并保留安全风险说明，未改代码。

证据：`backend/app/models/user.py`、`user_auth.py`、`user_password.py`、`backend/app/api/v1/auth_password.py`、`auth_email.py`、`auth_oauth.py`、`admin-frontend/src/lib/api/client.ts`。

## 5. 学习闭环

- 刷题：随机/顺序/智能练习、知识点专项、错题重练；练习提交有单题和批量；逐题时间采集已实现。
- 错题：列表、统计、任务流、详情、诊断/错因、批量掌握、重练；软删除。
- 复习：SM-2 调度，质量 0–5、EF 下限 1.3、早期 1/6 天间隔；练习选题的 Leitner 与 SM-2 是不同机制。
- 统计看板：总览、学科、趋势、行为、遗忘、AI 诊断、Dashboard、成长；错题 AI 洞察当前为 `WRONG_BOOK_INSIGHT_VERSION = "v2"`，走 `/api/v1/stats/ai-diagnosis`，有 60 天证据边界、LLM 尝试和规则降级。
- 408：试卷/题目/作答/历史/软删除；学习中心、知识地图、知识路径、自适应学习有对应模型/路由。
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
- 导入入口覆盖文本、Excel、PDF、批量图片、OCR；异步任务由 worker/scheduler/OCR daemon 承担。
- 受部署配置控制的 AI/OCR/向量能力不可用时，核心刷题不依赖它们。

证据：`backend/app/features/ocr_fix/router.py`、`pipeline_orchestrator.py`、`backend/app/services/model_config_resolver.py`、`production_config_validator.py`、`backend/app/models/admin_ai_config.py`。

## 8. Admin 与客户端

### Admin

- 50 个 `page.tsx`；其中 42 个位于 `(admin)` 分组，覆盖身份/权限、题库/导入、公式/知识治理、推荐/学习分析、系统任务与通知管理。
- API client：统一 JSON/blob、60 秒超时、trace/request ID、`credentials: include`、401 refresh 重试；Admin/用户两个 base。
- RBAC：前端定义 44 个 `PermissionKey`，`*` 通配；`adminRoutes` 与 `adminNavigation` 均为 24 项；通知权限为 `notification:read` / `notification:send`。客户端路由守卫在 `admin-shell.tsx`，根目录未发现 `middleware.ts`。
- 249 个 Vitest 测试文件（静态计数），配置只包含 `src/**/*.test.ts`。
- 设计 token 源：`src/app/globals.css`；基础组件 `src/components/ui/`；布局 `src/components/layout/`。

### 小程序 / 用户 Web

- 小程序：2 主包页面（`pages/home`、`pages/login`）+ 12 分包、26 分包页面，共 28 个注册页面；主包/分包边界是发布约束。
- 分包：study 5、exam 4、account 3、agreement 3、formulas 2、knowledge 2、export 2；dashboard/pomodoro/animation/productivity/plan 各 1。`account` 分包提供通知列表与详情。
- 测试：386 个顶层 `tests/test-*.js` 脚本，另含 helpers/support 的 JS 文件合计 402 个、7 个渲染 fixture；没有统一 `npm test`。
- 配置：`LOCAL_DEBUG=false`；体验/正式 API 都指向 `https://api.xzshub.top/api/v1`；`enableMathImage=false`；错题导出和导出 WebSocket 默认开启；用户 Web 与 Admin 共用 `admin-frontend/`，用户 Web 的根路径已改为 `/welcome`。
- 设计 token 源：`miniprogram/styles/tokens.wxss`、`styles/components.wxss`、`app.wxss`；`app.json` 当前窗口背景 `#F4F4EE`。

证据：`miniprogram/app.json`、`miniprogram/config.js`、`miniprogram/styles/`、`admin-frontend/src/app/`、`admin-frontend/src/lib/`。

## 9. 部署与运行默认值

- 生产入口：单节点 K3s v1.37.4+k3s1（单 server；内置 SQLite 仅作集群 datastore，应用数据为 PostgreSQL 15/pgvector 与 Redis 7）；GitHub Actions 经受限网关发布固定 digest 镜像，由服务器侧 `release.py` 导入并更新，见[迁移运行手册](../operations/k3s-single-node-migration.md)和 [GitHub Actions 发布](../operations/k3s-github-actions.md)。旧 `deploy/scripts/deploy.sh` 受 `deploy/k3s/.generated/ACTIVE` 标记拦截，仅保留作回退资料。
- 当前生产目标：tag `v5.6.2`、revision `b6c2e3aaf`；Deploy run `52355473130` 已完成，后验健康检查与核心路由检查通过，详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
- GitHub workflow 共 4 个：`ci.yml`（主质量门禁）、`reliability.yml`、`deploy.yml`（tag + 固定 commit 发布）与 `publish-images.yml`（镜像构建/发布）。部署不自动执行 Schema 迁移。
- 生产配置必须满足 `APP_ENV=production` 且 `DEPLOYMENT_PROFILE=cloud_api`。
- 后端角色：`app`（HTTP）、`worker`（pipeline/reaper/AI prewarm）、`scheduler`（清理/导出/outbox/通知派发/邮件投递/推荐指标/健康监控）；可选 `ocr_worker.daemon` 独立轮询远程 OCR 并在子进程运行 PaddleOCR。
- 本地默认 `APP_ENV` 是 `production`，`DATABASE_URL` 默认 SQLite；这只适用于本地兼容，不代表生产配置。
- 常用能力默认：`OCR_ENABLED=False`、`VECTOR_ENABLED=False`、`VECTOR_MODE=off`、`WECHAT_WEB_ENABLED=False`、`AUTH_EMAIL_ENABLED=False`、`NOTIFICATION_EMAIL_ENABLED=False`、`USER_MINI_BINDING_ENABLED=False`、`ADMIN_MINI_BINDING_ENABLED=False`。
- 导出/自适应：`EXPORT_DOCX_ENABLED=True`、`EXPORT_WEBSOCKET_ENABLED=True`；自适应学习相关标志默认开启。
- 质量/安全：`UNIFIED_SAFETY_MODE=shadow`、`DOMAIN_QUALITY_GATE_MODE=off`、`QUALITY_GATE_ENFORCE_ENABLED=False`、`STRUCTURE_FREEZE_MODE=legacy`；生产是否覆盖需查环境，不能从代码默认值推断。

证据：`backend/app/core/config.py`、`deployment_profile.py`、`production_config_validator.py`、`.github/workflows/deploy.yml`、`deploy/k3s/render.py`、`deploy/k3s/release.py`。

## 10. 文档校正记录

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
| `DB_SCHEMA` 设计原则写“无密码” | 在拆分后的 `backend/db/00-registry.md` 更正 |
| `ADMIN_UI_RULES` 写 access token 只存内存 | 改为当前 `sessionStorage` 实现，并标记安全治理风险 |
| `COMPONENT_RULES` 页面背景/导航色过期 | 改为 `#F8FAFF → #EEF5FF` / `#F4F4EE`（导航窗口色） |
| `ui-refactor/design-system.md` 引用不存在的工作树路径 | 改为当前仓库路径 |
| `ADMIN_API_SPEC` / `DB_SCHEMA_ADMIN` 仍写“未部署/本地” | 改为已上线但以环境开关和当期验收为准 |
| `DEPLOY_PLAN` 顶部元数据日期早于首条记录，且旧记录引用 v33 | 添加当前 head `v34` 说明；保留历史记录的日期语义 |
| `BUGS_HISTORY` 开头把已部署修复写成“未发布” | 保留记录，但加当期部署状态更正 |

## 11. 待确认 / 未验证

- `backend/` 下共 970 个 `test_*.py`（`backend/tests/` 968 个，另 2 个在 `backend/scripts/`），静态匹配 11,076 个 `test_` 函数，其中 3,073 个为 async；本轮未重新运行 pytest。
- `backend/pytest.ini` 的默认 `testpaths` 只覆盖子集；`tests/test_api`、`tests/core`、`tests/practice` 等需要按清单/显式路径运行。
- `pytest.ini` 与 `pyproject.toml` 存在两套不同的 marker 定义；当前生效的是 `pytest.ini`，不要擅自合并。
- 管理端 50 个页面、249 个测试文件是源码计数；本轮未执行 `npm run check`。已发布 commit 的 CI/Reliability 结果只能证明该 commit。
- 小程序 28 个注册页面、386 个顶层测试脚本是静态计数；未用微信开发者工具编译，也未做模拟器/真机验收。
- 生产数据库、生产功能开关、SMTP/GitHub/微信平台、对象存储、OCR/AI 外部服务、真实邮件送达和备份恢复均未在本轮重新连接或实测。
- `.gitignore` 当前放行 `docs/**/*.md`、`_meta/catalog.json`、`_meta/search-index.json` 和 `scripts/docs` 的维护文件；既有已跟踪的图片、日志、JSON 等证据不会因此自动取消跟踪。核验时 `docs/` 有 520 个已跟踪文件（365 个 Markdown 及 155 个既有证据/工具文件）。实际状态仍以 `git status` 和 `git ls-files docs` 为准。
- 当前工作树含未提交的安全整改；在提交、推送和重扫前，不能把本地修复计入远端 CodeQL/Secret Scanning 结果。

## 12. 继续阅读

- [架构 MOC](../topics/architecture.md)
- [后端与数据 MOC](../topics/backend-data.md)
- [认证 MOC](../topics/auth.md)
- [导入与 AI MOC](../topics/import-ai.md)
- [通知中心契约](../backend/notifications.md)
- [部署与运维入口](../operations/README.md)
- [主题总入口](../README.md)
