# 当前实现快照（2026-12-12）

> 用途：给新成员、维护者和 Agent 一个“现在到底有什么”的起点，减少从历史文档和旧索引中拼凑事实。
> 核验方式：静态扫描 `backend/`、`admin-frontend/`、`miniprogram/`、`deploy/`；读取 `package.json`、`requirements.txt`、`pyproject.toml`、ORM 模型、路由和配置；离线执行 `alembic heads`。
> **未执行**：后端 pytest、管理端 typecheck/lint/test/build、小程序开发者工具/真机、生产数据库查询、生产发布操作。
> 因此本文中的“已实现”指源码可见；“已验证”仅指本轮静态核验。真实环境状态需另行验收。

> 2026-12-28 增补核验：Alembic 链现有 157 个迁移文件，head 为 `v38_notification_channels`；生产已于 2026-12-27 迁至单节点 K3s，相关部署描述已按当前入口更正，其余实现统计仍为 2026-12-12 静态快照，迁移与运行边界见[迁移运行手册](../operations/k3s-single-node-migration.md)。

## 1. 产品与服务面

MemoGrad / 22408AI 是考研刷题与题库治理系统，当前包含：

- `backend/`：Python 3.11+、FastAPI、SQLAlchemy 2.0 Async、Alembic；App API、Admin API、异步任务、OCR/AI/导入、导出、复习与统计。
- `admin-frontend/`：Next.js 16.4.6、React 19.3.1、TypeScript 5、Tailwind CSS 4；同时承载用户 Web 与管理后台。
- `miniprogram/`：原生微信小程序；主包 2 页 + 12 个分包、26 个注册页面。
- `deploy/`：单节点 K3s 工具、受限发布网关、Nginx、旧 Compose 回退资料及备份/健康检查脚本。
- 运行角色：HTTP `web`、异步 `worker`、定时 `scheduler`、独立 OCR daemon；当前 K3s 还运行 Admin/Web、Nginx、PostgreSQL 和 Redis，数据库/文件备份由宿主机 systemd timer 执行。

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
| TanStack Query / Table | 5.108.4 / 9.3.1（lock） | `admin-frontend/package-lock.json` |
| 小程序依赖 | 仅 devDependency `acorn@8.19.0`；Lottie 为 vendored 文件 | `miniprogram/package.json`、`subpackages/animation/lottie-vendor/` |

> 根 `AGENTS.md` 原先把 React 写成 19.2.4、把小程序 npm 依赖写成 `lottie-miniprogram`；本轮已按锁文件和包声明修正。精确版本以锁文件为准。

## 3. API 与数据面

### 路由

- Public API 前缀：`/api/v1`。
- Admin API 前缀：`/api/admin/v1`。
- 内部 OCR worker：`/api/internal/ocr-worker`。
- 静态装饰器计数：Public 205、Admin 259、内部 OCR 9、应用健康检查 4；合计 477（包含 RAG 条件路由时 479）。
- 这些是源码装饰器计数，不等于运行时 OpenAPI operation 数量，也不代表每个部署都启用了对应能力。

证据：`backend/app/api/v1/router.py`、`backend/app/api/admin/router.py`、`backend/app/api/internal/ocr_worker.py`、`backend/app/main.py`。

### 数据库

- ORM：53 个模型模块（排除 `__init__.py`），50 个含表，90 个不同 `__tablename__`。
- Alembic：153 个迁移文件；离线 `alembic heads` 为 `v34_question_embeddings_hnsw (head)`。
- 历史审计记录 2026-11-20 生产为 81 张物理表（79 ORM + `alembic_version` + `question_embeddings`），该数字是日期快照，本轮未查询生产库。
- 主要数据域：身份/Admin/RBAC、题库/版本/知识点、导入/pipeline/batch、错题/复习/练习/行为、AI 日志/模型配置、番茄钟/水印/绑定/考试、推荐/学习计划/导出/向量。

证据：`backend/app/models/`、`backend/alembic/versions/`、`docs/backend/DB_SCHEMA.md` 及各分册。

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

## 6. OCR、AI 与导入

- 导入链路：`question_imports` + `import_pipelines`/chunks + batch jobs + 人工审核；不存在纯 AI 自动入库。
- OCR 纠错固定为 `PaddleOCR-VL → OpenAI-compatible LLM（Qwen/GLM 等由数据库配置选择）→ rule fallback`；每个候选经过安全/质量门禁。
- AI 凭据不通过环境变量提供；`admin_ai_model_configs` 存加密 key，启用/软删除由 Admin API 管理；生产要求 `AI_CONFIG_ENCRYPT_KEY`。
- 导入入口覆盖文本、Excel、PDF、批量图片、OCR；异步任务由 worker/scheduler/OCR daemon 承担。
- 受部署配置控制的 AI/OCR/向量能力不可用时，核心刷题不依赖它们。

证据：`backend/app/features/ocr_fix/router.py`、`pipeline_orchestrator.py`、`backend/app/services/model_config_resolver.py`、`production_config_validator.py`、`backend/app/models/admin_ai_config.py`。

## 7. Admin 与客户端

### Admin

- 45 个 `page.tsx`；其中 39 个位于 `(admin)` 分组，覆盖身份/权限、题库/导入、公式/知识治理、推荐/学习分析、系统任务。
- API client：统一 JSON/blob、60 秒超时、trace/request ID、`credentials: include`、401 refresh 重试；Admin/用户两个 base。
- RBAC：42 个权限键，`*` 通配；23 个可导航路由；客户端路由守卫在 `admin-shell.tsx`，根目录未发现 `middleware.ts`。
- 225 个 Vitest 测试文件（静态计数），配置只包含 `src/**/*.test.ts`。
- 设计 token 源：`src/app/globals.css`；基础组件 `src/components/ui/`；布局 `src/components/layout/`。

### 小程序 / 用户 Web

- 小程序：2 主包页面（`pages/home`、`pages/login`）+ 12 分包、24 分包页面，共 26 个注册页面；主包/分包边界是发布约束。
- 分包：study 5、exam 4、agreement 3、formulas 2、knowledge 2、export 2；account/dashboard/pomodoro/animation/productivity/plan 各 1。
- 测试：371 个顶层 `tests/test-*.js` 脚本，另有 388 个 JS 文件（含 helpers/support）、7 个渲染 fixture；没有统一 `npm test`。
- 配置：`LOCAL_DEBUG=false`；体验/正式 API 都指向 `https://api.xzshub.top/api/v1`；`enableMathImage=false`；错题导出和导出 WebSocket 默认开启；用户 Web 与 Admin 共用 `admin-frontend/`。
- 设计 token 源：`miniprogram/styles/tokens.wxss`、`styles/components.wxss`、`app.wxss`；`app.json` 当前窗口背景 `#F4F4EE`。

证据：`miniprogram/app.json`、`miniprogram/config.js`、`miniprogram/styles/`、`admin-frontend/src/app/`、`admin-frontend/src/lib/`。

## 8. 部署与运行默认值

- 生产入口：单节点 K3s（单 server / SQLite）；GitHub Actions 经受限网关发布固定 digest 镜像，由服务器侧 `release.py` 导入并更新，见[迁移运行手册](../operations/k3s-single-node-migration.md)和 [GitHub Actions 发布](../operations/k3s-github-actions.md)。旧 `deploy/scripts/deploy.sh` 受 `deploy/k3s/.generated/ACTIVE` 标记拦截，仅保留作回退资料。
- 生产配置必须满足 `APP_ENV=production` 且 `DEPLOYMENT_PROFILE=cloud_api`。
- 角色：`web`（HTTP）、`worker`（pipeline/reaper/AI prewarm）、`scheduler`（清理/导出/outbox/推荐指标/健康监控）、`ocr_worker.daemon`（远程 OCR 轮询与 PaddleOCR 子进程）。
- 本地默认 `APP_ENV` 是 `production`，`DATABASE_URL` 默认 SQLite；这只适用于本地兼容，不代表生产配置。
- 常用能力默认：`OCR_ENABLED=False`、`VECTOR_ENABLED=False`、`VECTOR_MODE=off`、`WECHAT_WEB_ENABLED=False`、`AUTH_EMAIL_ENABLED=False`、`USER_MINI_BINDING_ENABLED=False`、`ADMIN_MINI_BINDING_ENABLED=False`。
- 导出/自适应：`EXPORT_DOCX_ENABLED=True`、`EXPORT_WEBSOCKET_ENABLED=True`；自适应学习相关标志默认开启。
- 质量/安全：`UNIFIED_SAFETY_MODE=shadow`、`DOMAIN_QUALITY_GATE_MODE=off`、`QUALITY_GATE_ENFORCE_ENABLED=False`、`STRUCTURE_FREEZE_MODE=legacy`；生产是否覆盖需查环境，不能从代码默认值推断。

证据：`backend/app/core/config.py`、`deployment_profile.py`、`production_config_validator.py`、`.github/workflows/deploy.yml`、`deploy/k3s/render.py`、`deploy/k3s/release.py`。

## 9. 本轮已修正的文档漂移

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

## 10. 待确认 / 未验证

- 后端 959 个 `test_*.py`、10,995 条 `def test_`（其中 3,024 条 `async def`）只是静态正则计数；本轮未运行 pytest。
- `backend/pytest.ini` 的默认 `testpaths` 只覆盖子集；`tests/test_api`、`tests/core`、`tests/practice` 等需要按清单/显式路径运行。
- `pytest.ini` 与 `pyproject.toml` 存在两套不同的 marker 定义；当前生效的是 `pytest.ini`，不要擅自合并。
- 管理端 45 个页面、225 个测试文件是源码计数；未执行 `npm run check`。
- 小程序 26 个注册页面、371 个测试脚本是静态计数；未用微信开发者工具编译，也未做模拟器/真机验收。
- 生产数据库、生产功能开关、SMTP/GitHub/微信平台、对象存储、OCR/AI 外部服务和备份恢复均未在本轮重验。
- `docs/` 以前整体被忽略；2026-12-12 起 Git 规则跟踪全部 Markdown、`_meta/*.json` 和 `scripts/docs/kb.py`，非 Markdown 证据资产继续忽略。实际跟踪状态以 `git status` 为准。

## 11. 继续阅读

- [架构 MOC](../topics/architecture.md)
- [后端与数据 MOC](../topics/backend-data.md)
- [认证 MOC](../topics/auth.md)
- [导入与 AI MOC](../topics/import-ai.md)
- [主题总入口](../README.md)
