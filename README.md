<p align="center">
  <a href="https://github.com/ly9098-prog/MemoGrad/actions/workflows/ci.yml"><img src="https://github.com/ly9098-prog/MemoGrad/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/ly9098-prog/MemoGrad/actions/workflows/reliability.yml"><img src="https://github.com/ly9098-prog/MemoGrad/actions/workflows/reliability.yml/badge.svg?branch=main" alt="Reliability Gate" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-informational" alt="License" /></a>
  <a href="https://github.com/ly9098-prog/MemoGrad"><img src="https://img.shields.io/badge/GitHub-MemoGrad-181717?logo=github&logoColor=white" alt="GitHub" /></a>
</p>

<h1 align="center">MemoGrad</h1>

<p align="center"><strong>408 智能刷题与学习平台</strong></p>

<p align="center">
  408 题库 · 含 2009–2026 统考选择题 · 微信小程序 + Web 学习端 + 管理后台 + FastAPI
</p>

<p align="center">
  从刷题、错题到间隔复习形成闭环；AI/OCR 负责提效，OCR/AI、文本和图片导入先进入人工审核。支持 Docker Compose 自部署。
</p>

<p align="center">
  <a href="./README.md">简体中文</a>
  <span>·</span>
  <a href="./README.en-US.md">English</a>
</p>

<a id="目录"></a>
## 目录

- [为什么是 MemoGrad](#为什么是-memograd)
- [界面预览](#界面预览)
- [产品与状态](#产品与状态)
- [系统架构](#系统架构)
- [技术栈](#技术栈)
- [项目结构](#项目结构)
- [快速开始](#快速开始)
- [配置](#配置)
- [API 概览](#api-概览)
- [数据库与迁移](#数据库与迁移)
- [测试与 CI](#测试与-ci)
- [部署](#部署)
- [安全](#安全)
- [常见问题](#常见问题)
- [文档与许可证](#文档与许可证)

## 为什么是 MemoGrad

- **408 内容优先。** 2026-12-02 生产快照包含 4,800 条题目记录，其中 2009–2026 统考选择题 720 道，覆盖数据结构、计算机组成原理、操作系统和计算机网络。
- **四个产品面，一个学习账号。** 微信小程序负责随身刷题与考试，Web 学习端负责工作台、刷题、错题和知识浏览，管理后台负责内容治理，FastAPI 提供统一 API。
- **学习闭环完整。** 练习、错题、间隔复习、掌握状态、薄弱知识点、学习报告和下一轮练习相互衔接，而不是分散的功能列表。
- **内容可治理，部署可自持。** 题目版本、人工审核、OCR/AI 导入、公式卡、知识图谱、RBAC、审计和异步任务均已进入现有系统；PostgreSQL + pgvector、Redis、Nginx 和 Docker Compose 可独立部署。

<a id="界面预览"></a>
## 界面预览

<p align="center">
  <img src="assets/miniprogram-preview.webp" alt="MemoGrad 小程序界面预览：学习首页、408 刷题答题页、选择题套卷和练习结果" width="100%" />
</p>

<p align="center">
  <sub>微信小程序 · 学习首页、408 刷题、选择题套卷、练习结果（示例数据）</sub>
</p>

<p align="center">
  <img src="assets/admin-dashboard.webp" alt="MemoGrad 管理工作台，包含运营趋势、待办队列、年度题库热力图、AI 解析总览与系统运行状态" width="100%" />
</p>

<p align="center">
  <sub>管理工作台 · 题库运营、审核队列、年度活动、AI 用量与系统健康（示例数据）</sub>
</p>

<p align="center">
  <img src="assets/qr_code.jpg" alt="MemoGrad 小程序码" width="140" />
</p>

<p align="center">
  <sub>微信扫码体验小程序</sub>
</p>

<a id="产品与状态"></a>
## 产品与状态

> “已上线”指已部署的产品面；当前仓库 HEAD 可能包含尚未发布的小程序客户端或前端改动。

### 微信小程序

- 微信一键登录；游客可先浏览公式与公共科目，并试做 5/10/20/30 题，本机草稿与结果保留 24 小时。
- 刷题、错题本、今日复习、掌握状态、学习计划、学习报告与学习路径。
- 408 选择题套卷、公式库与公式阅读器、函数图、知识图谱、番茄钟和 PDF/Word 导出（Word 受能力开关控制）。
- AI 教师、错题诊断与学习建议；AI 不可用时核心刷题链路不依赖它。

### Web 学习端

Web 与 Admin 共用 `admin-frontend/` 代码，但在生产中使用独立服务和独立身份域。用户 Web 支持账号密码、邮箱验证码、GitHub OAuth 以及启用后的微信 Web 登录；Admin 只提供管理员账号密码和已验证邮箱验证码。

- `/dashboard`：学习工作台、趋势、学科表现、薄弱知识点、复习风险、最近练习与错题。
- `/practice`：随机、顺序、智能练习，知识点专项，以及错题重练。
- `/mistakes`：错题统计、筛选、详情、批量掌握、重练，以及受部署开关控制的 PDF/Word 导出。
- `/formulas`、`/questions`、`/knowledge-graph`：已发布公式卡、题库与知识图谱的只读浏览。
- `/account/*`：账号概览、登录身份、邮箱/GitHub 管理和微信小程序账号关联。

408 套卷、独立的今日复习页、番茄钟和 AI 诊断仍以小程序为主；Web 错题本提供到期错题队列。

### 管理后台

- 题库运营：题目版本、上下架、选项与图片、408 试卷、题目标签与知识关联。
- 内容导入：后续增量导题仅在管理后台对管理员开放，普通用户没有自助入口。OCR/AI、文本和批量图片先进入导入暂存区并人工审核；CSV 为受管理员权限保护的直接导入例外，当前不经过该暂存审核。
- 知识治理：公式卡、分类、版本、函数图、考纲、知识图谱和质量报告。
- 平台管理：用户与 RBAC、推荐实验、AI/OCR/向量配置、审计日志、任务队列和系统健康。

### 后端

- Public API 与 Admin API 分层，普通用户与管理员使用隔离的 JWT 域。
- FastAPI + SQLAlchemy 2.0 Async ORM + Alembic；开发可用 SQLite，生产使用 PostgreSQL。
- Redis 缓存与持久任务队列；`web`、`worker`、`scheduler` 可分离部署。
- OCR 导题、AI 统一网关、pgvector 语义检索、导出任务、审计和健康检查。

<a id="系统架构"></a>
## 系统架构

<p align="center">
  <img src="assets/architecture.zh.svg?v=20261113" alt="MemoGrad 系统架构图" width="100%" />
</p>

浏览器访问 Web/Admin，小程序访问同一套 FastAPI 后端；Nginx 负责 TLS 与域名路由，PostgreSQL/pgvector 保存业务数据与向量，Redis 承载缓存和异步队列。

后端运行角色由 `PROCESS_ROLE` 控制：

| 角色 | 职责 |
| --- | --- |
| `web` | HTTP API、鉴权、业务接口、OCR gateway |
| `worker` | 异步任务、pipeline dispatcher、AI 预热、reaper |
| `scheduler` | 定时任务、清理、提醒、导出处理 |
| `all` | 单进程整合模式，仅限本地开发 |

本地开发建议分别用 `3000` / `3002` 端口启动用户 Web 与 Admin；生产由 Compose 分别启动 `web`、`admin` 两个服务，并由 Nginx 按域名转发。仓库没有单独的 `web-frontend/` 目录。

<a id="技术栈"></a>
## 技术栈

| 层级 | 技术与版本 |
| --- | --- |
| 运行时 | Python 3.11+；Node.js 20.19+ 或 22.13+，推荐 22 LTS；生产镜像使用 Node 22；CI 覆盖 Node 20.x |
| 后端 | FastAPI 0.165、SQLAlchemy 2.0 Async、Alembic、Pydantic Settings |
| Web / Admin | Next.js 16.4.6、React 19.3.1、TypeScript 5、Tailwind CSS 4、TanStack Query/Table、Zustand |
| 小程序 | 原生微信小程序框架 |
| 数据库 | 开发 SQLite；生产 PostgreSQL 15 + pgvector |
| 缓存与队列 | Redis 7 |
| 部署 | Docker Compose、Nginx 1.25、GitHub Actions |

<a id="项目结构"></a>
## 项目结构

```text
.
├── backend/                  # FastAPI、admin/public API、服务、OCR/AI、迁移与测试
├── admin-frontend/           # Next.js：Web 学习端 + 管理后台
├── miniprogram/              # 微信小程序主包与学习/考试/公式/导出等分包
├── deploy/                   # Compose、Nginx、systemd、部署与备份脚本
├── sql/
│   ├── schema.sql            # 表、约束、索引与 pgvector/HNSW 结构
│   ├── questions_formulas_data.sql  # 题库/公式数据，不含题目向量
│   ├── question_embeddings_data.sql # 题目向量与序列数据
│   └── README.md             # 导出、恢复顺序与数据边界说明
├── docs/                     # 架构、认证、前端、部署与审计文档
├── scripts/                  # 根级导入、审计、OCR 与数据工具
└── tests/                    # 仓库级与 OCR 回归测试
```

`sql/` 是 2026-12-02 的生产快照，基于 PostgreSQL 15.18 + pgvector 0.8.6 导出，提供覆盖 2009–2026 统考选择题及配套练习题的初始化数据，包含 4,800 条题目记录、题库/公式数据和 4,797 条题目向量。它属于 PostgreSQL 明文 `pg_dump`，不能导入默认 SQLite；也不是可独立恢复的全库数据包，`subjects`、知识点/考纲和 `admin_ai_model_configs` 等基础数据不在数据文件中，需从可信备份或现有环境准备。

`admin-frontend/` 同时承载用户 Web 与管理后台。V1 不拆分独立的 `web-frontend/`；两站通过不同 Host、Cookie 和部署服务隔离。

<a id="快速开始"></a>
## 快速开始

### 环境要求

| 组件 | 版本 | 用途 |
| --- | --- | --- |
| Python | 3.11+ | 后端、迁移与测试 |
| Node.js | 20.19+ 或 22.13+；推荐 22 LTS；CI 使用 20.x | Web、Admin 与前端工具 |
| PostgreSQL | 15 + pgvector | 生产数据库与向量检索 |
| Redis | 7 | 缓存、任务队列与后台任务 |
| 微信开发者工具 | 最新 | 小程序编译、预览与真机验证 |
| Docker | 可选 | 完整部署与集成环境 |

### 后端

```bash
cp backend/.env.example backend/.env
./run.sh
```

`run.sh` 默认使用 SQLite 并启动 `http://localhost:8000`。本地需要同时运行 worker/scheduler 时，显式启用：

```bash
LOCAL_ASYNC_RUNTIME_ENABLED=true ./run.sh
```

手动启动：

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

需要本地 OCR 时再安装 `pip install -r requirements-ocr.txt`。健康检查：

```bash
curl http://localhost:8000/health
```

<a id="initialize-postgres-from-sql"></a>
<details>
<summary><strong>从 sql/ 初始化 PostgreSQL 题库</strong></summary>

默认 SQLite 只创建空 schema，不包含 `sql/` 中的题库。要载入 2009–2026 408 统考选择题与配套练习题，需要新建 PostgreSQL 15 + pgvector 数据库，并确保执行角色可创建 `vector` 扩展。不要把这些 dump 导入 SQLite，也不要覆盖已有生产库。

```bash
# 目标库需预先创建；以下连接参数按实际环境替换
export PGHOST=your-db-host
export PGPORT=5432
export PGUSER=your-db-user
export PGDATABASE=postgraduate
read -rsp 'PostgreSQL password: ' PGPASSWORD; export PGPASSWORD

psql -X -v ON_ERROR_STOP=1 -f sql/schema.sql
# 先准备 subjects、知识点/考纲、admin_ai_model_configs 等被引用基础数据
psql -X -v ON_ERROR_STOP=1 -f sql/questions_formulas_data.sql
psql -X -v ON_ERROR_STOP=1 -f sql/question_embeddings_data.sql

unset PGPASSWORD
```

`schema.sql` 是生产结构快照，`alembic upgrade head` 是日常应用迁移路径；不要把两者混用于同一个已有库。数据文件使用 `ON CONFLICT DO NOTHING`，但题目和向量仍依赖目标库中的基础行。`formula_categories` 与 `formula_import_jobs` 存在环形外键，必要时仅在被隔离的恢复库中临时禁用触发器，完成后恢复约束并做外键与数量校验。完整说明见 [`sql/README.md`](sql/README.md)。

</details>

### 管理后台

```bash
./run-admin-linux.sh
```

或手动启动：

```bash
cd admin-frontend
npm ci
cp .env.example .env.local
npm run dev
```

默认地址为 `http://localhost:3002`。手动启动时 `.env.example` 使用同源 `/api/admin/v1`，由 Next.js 开发服务器代理到 `ADMIN_API_ORIGIN`（默认 `http://localhost:8000`）。

使用任一启动方式前，在 `admin-frontend/.env.local` 中补充双站 Host 识别变量：

```env
NEXT_PUBLIC_USER_WEB_BASE_URL=http://localhost:3000
NEXT_PUBLIC_ADMIN_WEB_BASE_URL=http://localhost:3002
```

### 用户 Web

用户 Web 复用同一工程，另起一个开发进程即可：

```bash
cd admin-frontend
npx next dev --port 3000
```

用户端访问 `http://localhost:3000`，包含 `/dashboard`、`/practice`、`/mistakes`、`/formulas`、`/questions`、`/knowledge-graph` 和 `/account/*`。后端本地默认使用 `USER_WEB_BASE_URL=http://localhost:3000`、`ADMIN_WEB_BASE_URL=http://localhost:3002`；未设置上面的两个 `NEXT_PUBLIC_*` 变量时，未登录访问 `/dashboard` 会进入 `/login` 而不是 `/account/login`。

### 微信小程序

```bash
cd miniprogram
npm install
```

用微信开发者工具打开 `miniprogram/`。本地调试时保持 `config.js` 的 `LOCAL_DEBUG = true`；发布前改为 `false`。在小程序项目配置中替换自己的 `appid`，并在后端设置 `WECHAT_APP_ID`、`WECHAT_APP_SECRET`。

<details>
<summary><strong>本地双前端 Origin 与 GitHub OAuth</strong></summary>

`USER_WEB_BASE_URL` 与 `ADMIN_WEB_BASE_URL` 必须与浏览器实际访问的 Origin 完全一致；不一致时登录与身份绑定接口返回 403。

- 用户 Web：`http://localhost:3000`
- 管理后台：`http://localhost:3002`
- GitHub 回调：用户 Web 同源的 `/api/v1/auth/github/callback`

生产两站共用源码但使用独立 Host 和 host-only Cookie。修改端口或域名后，要同步更新后端变量、前端构建变量、GitHub OAuth 回调和小程序合法域名。

</details>

<details>
<summary><strong>Web 与微信小程序账号关联</strong></summary>

用户在小程序使用微信一键登录；Web 在“登录与安全”中生成 6 位一次性关联码（5 分钟有效，兼容旧 10 位码），再由本人在小程序输入并确认。

关联以小程序原账号为主，Web 登录方式和可迁移学习数据并入该账号；冲突数据或未知数据会阻止整次操作，不按邮箱静默合并，也不覆盖现有记录。成功后旧会话撤销。

该流程由 `USER_MINI_BINDING_ENABLED` 和 `USER_MINI_BINDING_CLIENT_READY` 同时控制，并需要有效的微信 App 凭据；默认关闭，不依赖微信网站 OAuth。

</details>

<details>
<summary><strong>本地开发账号</strong></summary>

本地开发会初始化管理员：

| 字段 | 值 |
| --- | --- |
| 用户名 | `admin` |
| 密码 | `admin` |

另有学习端联调账号：

| 字段 | 值 |
| --- | --- |
| 用户名 | `user` |
| 密码 | `user` |

在 `backend/` 下运行 `python scripts/seed_local_test_user.py` 创建或校验学习账号。两个账号都仅限本地开发；生产必须替换管理员密码，并遵守至少 12 位、同时包含大小写字母和数字的密码规则。

</details>

<a id="配置"></a>
## 配置

后端与部署变量以 `backend/.env.example`、`deploy/.env.example` 为准；前端基础代理见 `admin-frontend/.env.example`。以下是最常修改的配置。

### 核心

| 变量 | 说明 |
| --- | --- |
| `APP_ENV` | `development` / `production`；代码默认值为 `production` |
| `APP_SECRET` | 应用/JWT 基础密钥；生产必须替换为强随机值 |
| `PROCESS_ROLE` | `web` / `worker` / `scheduler` / `all`；`all` 仅限开发 |
| `LOCAL_ASYNC_RUNTIME_ENABLED` | 本地 `all` 角色真正运行 worker/scheduler 时需要显式开启 |
| `DATABASE_URL` | 异步数据库连接；开发可用 SQLite，生产使用 PostgreSQL |
| `REDIS_URL` | Redis 地址；完整异步任务能力依赖它 |
| `DEPLOYMENT_PROFILE` | `local_import` / `cloud_api`；生产必须为 `cloud_api` |
| `ALLOWED_HOSTS` | 允许的 Host 列表 |
| `CORS_ORIGINS` | 用户 Web 与 Admin 的浏览器 Origin 白名单 |
| `USER_WEB_BASE_URL` | 用户 Web 的精确 Origin |
| `ADMIN_WEB_BASE_URL` | 管理后台的精确 Origin |
| `NEXT_PUBLIC_USER_WEB_BASE_URL` | 前端构建期的用户 Web Origin |
| `NEXT_PUBLIC_ADMIN_WEB_BASE_URL` | 前端构建期的 Admin Origin |
| `PUBLIC_BASE_URL` | 对外服务地址，影响图片与静态资源 URL |

### 登录与身份

| 变量 | 说明 |
| --- | --- |
| `AUTH_EMAIL_ENABLED` | 邮箱验证码登录开关 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USERNAME` / `SMTP_PASSWORD` | SMTP 邮件发送配置 |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth 应用凭据 |
| `GITHUB_OAUTH_CALLBACK_URL` | 用户 Web 同源的 GitHub 回调地址 |
| `USER_MINI_BINDING_ENABLED` | 用户 Web 发起小程序账号关联的总开关 |
| `USER_MINI_BINDING_CLIENT_READY` | 小程序客户端已支持关联确认的保护开关 |
| `WECHAT_APP_ID` / `WECHAT_APP_SECRET` | 小程序登录与账号关联所需微信凭据 |
| `WECHAT_WEB_ENABLED` | 是否启用微信 Web 登录；与小程序账号关联相互独立 |

### AI、OCR 与向量

| 变量 | 说明 |
| --- | --- |
| `AI_TIMEOUT` | AI 调用超时；代码默认 150 秒，生产 Compose 可覆盖 |
| `AI_DAILY_TOKEN_LIMIT` | 日 Token 预算，代码默认 50000 |
| `AI_MAX_CONCURRENCY` | 统一 AI 并发上限，代码默认 3 |
| `AI_USER_RPM_LIMIT` | 用户级 RPM，代码默认 12 |
| `AI_CONFIG_ENCRYPT_KEY` | 加密模型凭据的 Fernet key；生产必须配置 |
| `OCR_ENABLED` | OCR 总开关，默认关闭 |
| `OCR_EXECUTION_BACKEND` | `paddlex_http` / `local_process` / `disabled`；生产仅允许 `paddlex_http` 或 `disabled` |
| `OCR_REMOTE_URL` / `OCR_REMOTE_TOKEN` | 远程 OCR 地址与 Token；生产启用时要求 HTTPS |
| `OCR_USE_GPU` | 本地可按环境开启；`cloud_api`/生产必须为 `false` |
| `VECTOR_ENABLED` / `VECTOR_MODE` | 向量检索环境默认值；实际配置优先使用管理后台加密配置 |

AI 模型凭据保存在 `admin_ai_model_configs`，由管理后台维护并使用 `AI_CONFIG_ENCRYPT_KEY` 加密，不通过环境变量写入 API Key。

<a id="api-概览"></a>
## API 概览

| API | 前缀 | 说明 |
| --- | --- | --- |
| Public API | `/api/v1` | 用户认证、练习、错题、复习、统计、知识、公式、考试、导出等 |
| Admin API | `/api/admin/v1` | 题库、导入审核、公式、考试、用户、RBAC、AI/OCR/向量、审计、任务与系统健康 |
| 健康检查 | `/health`、`/health/live`、`/health/ready` | 根级存活/就绪探针；`/api/v1/health` 提供版本化健康检查 |

Public API 并不等于全部匿名：认证、练习、导出和导入各有独立权限边界。RAG 路由只在非受限部署画像中挂载，`cloud_api` 下不可用。

运行中的 OpenAPI 是接口协议的最终来源。开发环境可访问 `/docs` 与 `/openapi.json`；生产默认关闭公开文档与内网探针细节。

<a id="数据库与迁移"></a>
## 数据库与迁移

本地默认使用 SQLite：

```env
APP_ENV=development
DATABASE_URL=sqlite+aiosqlite:///./postgraduate.db
```

生产使用 PostgreSQL：

```env
APP_ENV=production
DEPLOYMENT_PROFILE=cloud_api
DATABASE_URL=postgresql+asyncpg://USER:<db-password>@HOST:5432/postgraduate
REDIS_URL=redis://HOST:6379/0
```

Schema 变更统一通过 Alembic：

```bash
cd backend
alembic upgrade head
alembic current
alembic heads
```

核心数据域包括用户与刷新令牌、题库与版本、练习与错题、复习调度、408 试卷、公式卡、知识点/考纲、AI 配置与用量、导出任务和异步 outbox。`question_embeddings` 使用 pgvector 保存 1024 维向量及 HNSW 索引。

`sql/` 初始化只适用于 PostgreSQL 15 + pgvector，不能导入 SQLite。完整题库恢复顺序：

1. 在空 PostgreSQL 15 + pgvector 数据库中执行 `schema.sql`，执行角色需可创建 `vector` 扩展。
2. 从可信备份或现有环境准备 `subjects`、知识点/考纲和 `admin_ai_model_configs` 等被引用基础数据。
3. 依次导入 `questions_formulas_data.sql` 和 `question_embeddings_data.sql`。
4. 校验外键、题量和向量数量后再启动 API；必要时用 Alembic 核对应用迁移版本。

`schema.sql` 用于恢复生产结构快照，不替代日常 `alembic upgrade head`；不要将结构 dump 重复应用到已存在的库。SQLite 本地启动只会自动建空表，不会从这些 PostgreSQL dump 获得题库。初始化命令与限制见[快速开始](#initialize-postgres-from-sql)和 [`sql/README.md`](sql/README.md)。

跨环境同步必须按 `sync_uuid` 匹配；本地与生产 numeric id 已发散，禁止按 id 直接修改生产记录。

生产结构与题库快照见 [`sql/README.md`](sql/README.md)。

<a id="测试与-ci"></a>
## 测试与 CI

| Workflow | 触发 | 覆盖 |
| --- | --- | --- |
| **CI** | push / PR 到 `main` | Python 语法、Ruff、MyPy/安全扫描、静态架构、回归、Docker 构建与迁移循环 |
| **Reliability Gate** | 所有 PR；push 到 `main`/`master` | PostgreSQL + pgvector、Redis、Alembic、集成测试、OpenAPI、Admin 构建、小程序回归 |
| **Publish Container Images** | release 发布或手动 | 发布后端与管理端镜像 |
| **Deploy** | 手动 | 先测试，再通过 SSH 执行服务器端更新 |

MyPy、Bandit 和 pip-audit 在当前 CI 中为提示性检查；Ruff 正确性门禁和固定测试清单仍为阻断项。

### 后端

```bash
cd backend
python -m compileall -q app
ruff check app/ --ignore I001,F401,N818
python -m pytest tests/ -q
```

常用局部回归：

```bash
cd backend
.venv/bin/python -m pytest tests/quality_gate -q
.venv/bin/python -m pytest tests/ocr_pipeline/test_ocr_request.py -q
```

全量 pytest 的部分用例需要 PostgreSQL、Redis、外部 OCR 或 GPU；本地失败不等于代码缺陷，应结合 [`pytest.ini`](backend/pytest.ini) 和测试标记运行。

### Web / Admin

```bash
cd admin-frontend
npm run check
```

`check` 依次执行 typecheck、lint、test 和 build。

### 微信小程序

小程序没有统一 npm test 别名，按改动运行独立 Node 测试：

```bash
cd miniprogram
node tests/test-code-mode.js
node tests/test-config-resolution.js
node tests/test-export-capability-error.js
node tests/test-latex-symbols.js
node tests/test-multi-blank-answer.js
node tests/test-render-invariant.js
node tests/render_regression/run.js
```

修改页面或渲染逻辑后，仍需使用微信开发者工具完成编译、模拟器和真机验证。

<a id="部署"></a>
## 部署

生产入口是 [`deploy/docker-compose.prod.yml`](deploy/docker-compose.prod.yml)，包含：

| 服务 | 说明 |
| --- | --- |
| `app` | FastAPI Web 进程 |
| `worker` | Redis 任务消费者、pipeline dispatcher 与 AI 预热 |
| `scheduler` | 定时任务、导出与清理 |
| `admin` | 管理后台 Next.js 服务 |
| `web` | 用户 Web Next.js 服务 |
| `nginx` | TLS、域名路由与反向代理 |
| `postgres` | PostgreSQL 15 + pgvector |
| `redis` | Redis 7 缓存与队列 |
| `backup` | PostgreSQL 备份，手动 profile 运行；Redis 由 `deploy.sh backup` / `backup-redis` 另行备份 |

生产配置至少需要设置 `APP_ENV=production`、`DEPLOYMENT_PROFILE=cloud_api`、`PRODUCTION_DOMAIN`、`PRODUCTION_CERT_NAME`、`HEALTH_HOST`、`AI_CONFIG_ENCRYPT_KEY`、`PUBLIC_BASE_URL`、用户/管理端 Origin 和微信凭据；启用 OCR 时必须使用 HTTPS 远程服务并保持 `OCR_USE_GPU=false`。

高层次的部署流程：

```bash
rsync -az --exclude-from=.deployignore ./ server:/opt/22408-ai/
cd /opt/22408-ai
set -a; source backend/.env; set +a
bash deploy/scripts/deploy.sh update
bash deploy/scripts/deploy.sh status
```

`deploy.sh update` 更新后端服务，不执行数据库迁移，也不等于全量前端发布；使用 `update-all` 可同时替换 app、admin、web 与 scheduler，使用 `update-web` / `update-admin` 单独发布前端。

新增迁移时，先构建新镜像，再在目标环境显式执行：

```bash
bash deploy/scripts/deploy.sh build
docker compose -f deploy/docker-compose.prod.yml --env-file backend/.env \
  run --rm app alembic upgrade head
```

部署前应确认备份可用、HTTPS 证书有效、`worker` 与 `scheduler` 已启动，并检查 `/health/live` 与 `/health/ready`。不要把生产 `.env`、证书或密钥写进仓库。

<a id="安全"></a>
## 安全

- 普通用户和管理员使用独立 JWT 域；管理操作受 RBAC 与审计约束。
- OCR/AI 结果只进入导入暂存区，必须经过人工审核才能进入正式题库。
- AI 模型凭据在数据库中加密保存，不写入日志、镜像或公开配置。
- 跨环境数据同步使用 `sync_uuid`，禁止按 numeric id 直接修改生产库。
- 不要提交真实 `.env`、Token、密码、私钥、证书、数据库、备份或用户数据。

<a id="常见问题"></a>
## 常见问题

<details>
<summary><strong>后端启动时报生产配置错误</strong></summary>

`APP_ENV` 的代码默认值是 `production`。本地开发应显式设置：

```env
APP_ENV=development
```

</details>

<details>
<summary><strong>小程序无法访问本地 API</strong></summary>

微信开发者工具可以访问 `http://localhost:8000/api/v1`。真机不能使用 `localhost`，需要手机可访问的局域网地址、HTTPS 测试域名或正式域名，并配置微信小程序合法域名。

</details>

<details>
<summary><strong>管理后台返回 401 或 403</strong></summary>

依次检查管理员登录状态、access token 是否过期、refresh 是否成功、当前角色权限，以及 `NEXT_PUBLIC_ADMIN_API_BASE_URL` 和 Origin 配置是否与实际访问地址一致。

</details>

<details>
<summary><strong>游客请求返回 401、403 或 429</strong></summary>

携带无效凭据会直接返回 401，不会自动降级为游客。游客试做按客户端 IP 限流，超限返回 429；游客凭据只能调用 `/api/v1/guest/practice/*`，不能用于正式交卷。

</details>

<details>
<summary><strong>OCR 不工作</strong></summary>

检查 `OCR_ENABLED`、`OCR_EXECUTION_BACKEND`、`OCR_REMOTE_URL`、Token、网络连通性、HTTPS 策略和部署画像。`cloud_api` 下不允许 GPU OCR；本地 GPU 服务通常由 Windows PaddleX HTTP 提供。

</details>

<a id="文档与许可证"></a>
## 文档与许可证

可公开访问的补充文档：

| 文档 | 内容 |
| --- | --- |
| [`docs/project/PROJECT_RULES.md`](docs/project/PROJECT_RULES.md) | 长期项目规则与范围边界 |
| [`docs/auth/MULTI_IDENTITY_AUTH.md`](docs/auth/MULTI_IDENTITY_AUTH.md) | 多身份、Web 会话与账号关联 |
| [`docs/auth/USER_MINI_BINDING_2026-11-29.md`](docs/auth/USER_MINI_BINDING_2026-11-29.md) | 用户 Web 与小程序账号统一 |
| [`sql/README.md`](sql/README.md) | 生产数据库导出与恢复说明 |
| [`SECURITY.md`](SECURITY.md) | 安全报告流程 |

更细的设计、运维和审计文档保存在完整开发检出中的 `docs/`；只有已被 Git 跟踪的文档会出现在 GitHub 链接中。

**内置题库使用范围**

内置题库仅供个人学习与非商业研究使用，禁止商业分发。题库中的第三方真题、图片与解析可能另有权利；如认为相关内容侵犯你的权益，请联系作者核实并移除。

本项目以 [PolyForm Noncommercial 1.0.0](LICENSE) 发布。许可证适用于仓库中的原创软件代码；题库使用范围见上节。

个人学习、研究、实验、测试和许可证允许的非商业用途可用；商业部署、商业产品集成、付费服务、商业再分发不在授权范围内。再分发时须附带许可证文本或 URL，并保留许可证要求的 `Required Notice`。

版权所有 © 2026 [ly9098-prog](https://github.com/ly9098-prog)。

<div align="center">
  <sub>MemoGrad · 为 408 学习场景构建的刷题、复习与题库治理平台</sub>
</div>
