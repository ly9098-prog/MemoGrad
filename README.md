<h1 align="center">MemoGrad</h1>

<p align="center"><strong>专为计算机考研 408 打造的开源智能刷题与自部署学习平台</strong></p>

<p align="center">
  内置 2009–2026 年 408 统考真题与配套练习，打通「刷题 → 错题 → 间隔复习 → 公式速记 → AI 解析」。<br />
  微信小程序 · Web 学习端 · 管理后台 · FastAPI · Docker Compose
</p>

<p align="center">
  <a href="#quick-start">快速开始</a> ·
  <a href="#preview">界面预览</a> ·
  <a href="#question-bank">题库说明</a> ·
  <a href="./README.en-US.md">English</a> /
  <a href="./README.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/ly9098-prog/MemoGrad/actions/workflows/ci.yml"><img src="https://github.com/ly9098-prog/MemoGrad/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/ly9098-prog/MemoGrad/actions/workflows/reliability.yml"><img src="https://github.com/ly9098-prog/MemoGrad/actions/workflows/reliability.yml/badge.svg?branch=main" alt="Reliability Gate" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-informational" alt="License" /></a>
  <a href="https://github.com/ly9098-prog/MemoGrad"><img src="https://img.shields.io/badge/GitHub-MemoGrad-181717?logo=github&logoColor=white" alt="GitHub" /></a>
</p>

<a id="contents"></a>
## 目录

- [界面预览与体验](#preview)
- [功能概览](#features)
- [架构与技术栈](#architecture)
- [项目结构](#repository-layout)
- [快速开始](#quick-start)
- [题库与数据](#question-bank)
- [配置](#configuration)
- [API 与数据库](#api-and-database)
- [测试与 CI](#testing-and-ci)
- [部署与安全](#deployment)
- [路线图与贡献](#roadmap-and-contributing)
- [文档与许可证](#docs-and-license)

<a id="preview"></a>
## 界面预览与体验

<p align="center">
  <img src="assets/miniprogram-preview.webp" alt="MemoGrad 小程序界面预览：学习首页、408 刷题答题页、选择题套卷和练习结果" width="100%" />
</p>

<p align="center">
  <sub>微信小程序 · 学习首页、408 刷题、选择题套卷和练习结果</sub>
</p>

<p align="center">
  <img src="assets/admin-dashboard.webp" alt="MemoGrad 管理工作台：运营趋势、审核队列、年度活动、AI 用量和系统健康" width="100%" />
</p>

<p align="center">
  <sub>管理后台 · 运营趋势、审核队列、年度活动、AI 用量和系统健康</sub>
</p>

<p align="center">
  <img src="assets/qr_code.jpg" alt="MemoGrad 小程序码" width="132" />
</p>

<p align="center">
  <sub>微信扫码体验小程序</sub>
</p>

<a id="features"></a>
## 功能概览

> 功能以实现于 `main` 分支的代码为准。AI、OCR、向量检索和部分导出能力可通过部署配置关闭，不影响核心刷题链路。

### 学习者端

#### 微信小程序

- 微信一键登录；游客可浏览公开公式和科目，并试做 5/10/20/30 题，草稿和结果在本机保留 24 小时。
- 首页「每日背诵」每天展示一条公开公式，按北京时间换题，点击「开始背诵」进入对应公式的背诵模式。
- 刷题、错题本、今日复习、掌握状态、学习计划、学习报告和学习路径。
- 408 选择题套卷、公式库与阅读器、函数图、知识图谱、番茄钟，以及受能力开关控制的 PDF/Word 导出。
- AI 教师、错题诊断和学习建议；AI 不可用时，答题与复习仍可正常使用。

#### Web 学习端

Web 与 Admin 共用 `admin-frontend/` 代码，但生产环境使用独立的 `web` / `admin` 服务和身份域。

- 登录方式：账号密码、邮箱验证码、GitHub OAuth，以及按部署开关启用的微信网站登录。
- `/dashboard`：学习工作台、趋势、学科表现、薄弱知识点、复习风险、最近练习和错题。
- `/practice`：随机、顺序、智能练习，知识点专项和错题重练。
- `/mistakes`：错题统计、筛选、详情、批量掌握、重练，以及受部署开关控制的导出。
- `/formulas`、`/questions`、`/knowledge-graph`：发布后的公式卡、题库和知识图谱只读浏览。
- `/account`、`/account/settings`：账号概览、登录身份、邮箱/GitHub 管理，以及微信小程序账号关联。

408 套卷、独立的今日复习页、番茄钟和 AI 诊断仍以小程序为主；Web 错题本提供到期错题队列。

### 管理端

- 登录边界：管理员使用管理员账号密码和可选已验证邮箱验证码，与学习者账号体系隔离。
- 题库运营：题目版本、上下架、选项与图片、408 试卷、标签和知识点关联。
- 内容导入：OCR/AI、文本和批量图片等增量导题仅对管理员开放；审核与 CSV 例外见[题库与数据](#question-bank)。
- 知识治理：公式卡、分类、版本、函数图、考纲、知识图谱和题库覆盖率。
- 平台管理：普通用户、管理员与 RBAC、推荐实验、AI/OCR/向量配置、审计日志、任务队列和系统健康。

### 后端与部署

- Public API 与 Admin API 分层，普通用户与管理员使用隔离的 JWT 域。
- FastAPI + SQLAlchemy 2.0 Async ORM + Alembic；开发可用 SQLite，生产使用 PostgreSQL。
- Redis 承载缓存与持久任务队列；`web`、`worker`、`scheduler` 可分离部署。
- 支持 OCR 导题、AI 统一网关、pgvector 检索、导出任务、审计和健康检查。

<a id="architecture"></a>
## 架构与技术栈

<p align="center">
  <img src="assets/architecture.zh.svg?v=20261113" alt="MemoGrad 系统架构图" width="100%" />
</p>

浏览器访问 Web 学习端或管理后台，小程序访问同一套 FastAPI API。Nginx 负责 TLS 与域名路由，PostgreSQL/pgvector 保存业务数据和向量，Redis 承载缓存与异步队列。

后端通过 `PROCESS_ROLE` 划分运行角色：

| 角色 | 职责 |
| --- | --- |
| `web` | HTTP API、鉴权、业务接口和 OCR gateway |
| `worker` | 异步任务、pipeline dispatcher、AI 预热和 reaper |
| `scheduler` | 定时任务、清理、提醒和导出处理 |
| `all` | 单进程整合模式，仅限本地开发 |

本地开发常用 `3000` 端口运行用户 Web、`3002` 端口运行 Admin。生产环境由单节点 K3s 启动独立的 `web` 和 `admin` Deployment，再由 Nginx 按域名转发。

### 技术栈

| 层级 | 技术与版本 |
| --- | --- |
| 后端运行时 | Python 3.11+；生产镜像使用 Python 3.11 |
| 后端框架 | FastAPI 0.165、SQLAlchemy 2.0 Async、Alembic 1.20、Pydantic Settings 2 |
| Web / Admin | Next.js 16.4.6、React 19.3.1、TypeScript 5、Tailwind CSS 4、TanStack Query/Table、Zustand |
| 前端运行时 | Node.js 20.9+（Next.js 16 最低要求），推荐 22 LTS；生产镜像使用 Node 22，CI 使用 Node 20 |
| 小程序 | 原生微信小程序框架、[iconfont 图标库](https://www.iconfont.cn/)（[使用规范](docs/project/PROJECT_RULES.md#小程序图标)） |
| 数据库 | 开发 SQLite；生产 PostgreSQL 15 + pgvector |
| 缓存与队列 | Redis 7 |
| 部署 | Docker Compose、Nginx 1.25、GitHub Actions |

<a id="repository-layout"></a>
## 项目结构

```text
.
├── backend/                  # FastAPI、Public/Admin API、服务、OCR/AI、迁移与测试
├── admin-frontend/           # Next.js：Web 学习端 + 管理后台
├── miniprogram/              # 原生微信小程序主包与学习/考试/公式/导出等分包
├── deploy/                   # 生产 Compose、Nginx、systemd、备份与部署脚本
├── sql/                      # PostgreSQL 题库/公式/向量初始化数据
├── docs/                     # 已跟踪的项目规则、认证和设计文档
├── scripts/                  # 根级导入、审计、OCR 与数据工具
├── static/                   # 题图等静态资源
├── tests/                    # 仓库级与 OCR 回归测试
├── assets/                   # README 预览图与架构图
├── .github/workflows/        # CI、Reliability Gate、镜像发布与部署
├── docker-compose.yml        # 本地 db/redis/app 开发栈
├── run.sh                    # 本地后端启动脚本
└── run-admin-linux.sh        # 本地 Admin 启动脚本
```

`admin-frontend/` 同时承载用户 Web 和管理后台，生产环境拆为 `web` 与 `admin` 两个服务；仓库不另设 `web-frontend/`。

<a id="quick-start"></a>
## 快速开始

### 环境要求

| 组件 | 版本 | 用途 |
| --- | --- | --- |
| Python | 3.11+ | 后端、迁移与测试 |
| Node.js | 20.9+，推荐 22 LTS | Web、Admin 与前端工具 |
| PostgreSQL | 15 + pgvector | 完整题库、生产数据库与向量检索 |
| Redis | 7 | 缓存、任务队列与后台任务 |
| 微信开发者工具 | 最新版 | 小程序编译、预览与真机验证 |
| Docker | 可选 | 局部开发依赖或生产编排 |

> 根目录 `docker-compose.yml` 只包含 PostgreSQL、Redis 和 FastAPI，不包含 Web/Admin，也不会自动导入完整题库，因此不是完整的一键启动入口。完整生产编排见 [`deploy/docker-compose.prod.yml`](deploy/docker-compose.prod.yml)。

需要预置完整题库时，按[题库与数据](#question-bank)准备 PostgreSQL 数据。

### 1. 启动后端

```bash
cp backend/.env.example backend/.env
./run.sh
```

默认监听 `http://localhost:8000`，开发文档位于 `http://localhost:8000/docs`。健康检查：

```bash
curl http://localhost:8000/health
```

### 2. 启动 Web 学习端与管理后台

首次安装依赖并准备本地环境：

```bash
cd admin-frontend
npm ci
cp .env.example .env.local
```

在 `admin-frontend/.env.local` 中补充两个前端 Origin。它们必须与浏览器实际访问地址完全一致：

```env
ADMIN_API_ORIGIN=http://localhost:8000
NEXT_PUBLIC_ADMIN_API_BASE_URL=/api/admin/v1
NEXT_PUBLIC_USER_API_BASE_URL=/api/v1
NEXT_PUBLIC_USER_WEB_BASE_URL=http://localhost:3000
NEXT_PUBLIC_ADMIN_WEB_BASE_URL=http://localhost:3002
```

分别启动用户 Web 和 Admin：

```bash
# 终端 A：用户 Web，http://localhost:3000
cd admin-frontend
npx next dev --port 3000

# 终端 B：管理后台，http://localhost:3002
cd admin-frontend
npm run dev
```

也可以用 `./run-admin-linux.sh` 只启动 Admin。管理后台入口是 `/login`，用户 Web 学习端入口是 `/account/login`。

### 3. 启动微信小程序

```bash
cd miniprogram
npm install
```

用微信开发者工具打开 `miniprogram/`，填写自己的小程序 `appid`。本地联调时将 `config.js` 的 `LOCAL_DEBUG` 设为 `true`，并在后端配置 `WECHAT_APP_ID`、`WECHAT_APP_SECRET`；发布前改回生产配置并配置合法请求域名。

<details>
<summary><strong>手动启动后端、分离角色与可选依赖</strong></summary>

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

需要本地 OCR 时再安装 `pip install -r requirements-ocr.txt`。`.env.example` 与 `run.sh` 默认使用 `PROCESS_ROLE=all`，但 worker/scheduler 只有在显式开启 `LOCAL_ASYNC_RUNTIME_ENABLED` 时才会启动；若只需要 web 进程，可设置 `PROCESS_ROLE=web`。

```bash
LOCAL_ASYNC_RUNTIME_ENABLED=true ./run.sh
```

生产或独立进程可分别使用：

```bash
cd backend
python -m app.worker_main
python -m app.scheduler_main
```

如果只需要后端的局部 Docker 开发栈，可执行：

```bash
cp .env.example .env
docker compose up --build
```

该命令仍只启动 `db`、`redis` 和 `app`，不会启动 Web/Admin，也不会加载 `sql/` 题库。

</details>

<details>
<summary><strong>Origin、GitHub OAuth 与微信网站登录</strong></summary>

`USER_WEB_BASE_URL` 与 `ADMIN_WEB_BASE_URL` 必须和浏览器实际 Origin 完全一致；修改端口或域名后，同步更新后端变量、前端构建变量和第三方回调。

- 用户 Web：`http://localhost:3000`
- 管理后台：`http://localhost:3002`
- GitHub 回调：`http://localhost:3000/api/v1/auth/github/callback`
- 微信网站登录回调（仅在启用时）：`http://localhost:3000/api/v1/auth/wechat/callback`

GitHub 回调需与 `GITHUB_OAUTH_CALLBACK_URL` 一致。微信网站登录由 `WECHAT_WEB_ENABLED` 控制，使用独立的网站应用 AppID，不等同于小程序登录，也不等同于小程序账号关联。

</details>

<details>
<summary><strong>Web 与微信小程序账号关联</strong></summary>

用户在 Web「登录与安全」中完成现有身份验证并取得 5 分钟有效的六位关联码，再由本人在小程序输入并确认。关联以小程序原账号为主，Web 登录方式和可迁移学习数据并入该账号；冲突或未知数据会中止整次操作，不按邮箱静默合并，成功后旧会话撤销。

该流程由 `USER_MINI_BINDING_ENABLED` 和 `USER_MINI_BINDING_CLIENT_READY` 同时控制，并需要有效的微信 App 凭据。它与微信网站登录相互独立，不依赖 `WECHAT_WEB_ENABLED`。

</details>

<details>
<summary><strong>本地开发账号</strong></summary>

本地开发会初始化管理员：

| 字段 | 值 |
| --- | --- |
| 用户名 | `admin` |
| 密码 | `admin` |

学习端联调账号：

| 字段 | 值 |
| --- | --- |
| 用户名 | `user` |
| 密码 | `user` |

在 `backend/` 下运行 `python scripts/seed_local_test_user.py` 可创建或校验学习账号。脚本拒绝在非 `development` 或非 SQLite 数据库上执行。两个账号都仅限本地开发；生产必须替换管理员密码，并遵守至少 12 位、同时包含大小写字母和数字的密码规则。

</details>

<details>
<summary><strong>常见问题</strong></summary>

**后端启动时报生产配置错误**：`APP_ENV` 的代码默认值是 `production`。本地开发应显式设置 `APP_ENV=development`，并确认 `backend/.env` 存在。

**小程序无法访问本地 API**：微信开发者工具可以访问 `http://localhost:8000/api/v1`。真机不能使用 `localhost`，需要手机可访问的局域网地址、HTTPS 测试域名或正式域名，并配置微信小程序合法域名。

**管理后台返回 401 或 403**：依次检查管理员登录状态、access token 是否过期、refresh 是否成功、当前角色权限，以及 `NEXT_PUBLIC_ADMIN_API_BASE_URL` 和 Origin 是否与实际访问地址一致。

**游客请求返回 401、403 或 429**：携带无效凭据会直接返回 401，不会自动降级为游客。游客试做按客户端 IP 限流，超限返回 429；游客凭据只能调用 `/api/v1/guest/practice/*`，不能用于正式交卷。

**OCR 不工作**：检查 `OCR_ENABLED`、`OCR_EXECUTION_BACKEND`、`OCR_REMOTE_URL`、Token、网络连通性、HTTPS 策略和部署画像。`cloud_api` 下不允许 GPU OCR；本地 GPU 服务通常由 Windows PaddleX HTTP 提供。

</details>

<a id="question-bank"></a>
## 题库与数据

`sql/` 提供面向自部署的 PostgreSQL 初始化数据，覆盖 2009–2026 年 408 统考选择题和配套练习题。它适合在受控环境中准备或补齐题库，不是默认 SQLite 开发库的一部分。

| 文件 | 内容 |
| --- | --- |
| [`sql/schema.sql`](sql/schema.sql) | 表、约束、索引与 pgvector 结构，不包含业务数据 |
| [`sql/questions_formulas_data.sql`](sql/questions_formulas_data.sql) | 题库、题目版本、知识点映射和公式相关数据，不包含题目向量 |
| [`sql/question_embeddings_data.sql`](sql/question_embeddings_data.sql) | 题目向量数据及其序列值 |

### 导入前置条件

- 目标库必须是 PostgreSQL 15 + pgvector，**不能导入 SQLite**。
- `sql/` 不是可独立恢复的全库备份：`subjects`、知识点/考纲、`admin_ai_model_configs` 等基础数据不在数据文件中，需从可信备份、现有环境或受控初始化流程准备。
- 题图和公式图是独立媒体资源，位于 `static/question-assets/`、`static/formulas/` 或生产对象存储/命名卷中；SQL 文件只恢复数据库记录，不复制二进制文件。
- 先在与生产隔离的数据库演练，校验外键、题量、向量数量和页面渲染后，再用于生产。

在隔离的 PostgreSQL 15 + pgvector 实例中，按以下顺序准备（不要对现有生产库直接执行）：

```bash
export PGHOST=your-db-host
export PGPORT=5432
export PGUSER=your-db-user
export PGDATABASE=postgraduate

# 1. 创建兼容结构
psql -X -v ON_ERROR_STOP=1 -f sql/schema.sql

# 2. 准备 subjects、知识点/考纲、admin_ai_model_configs 等基础数据

# 3. 导入题库、公式和题目向量
psql -X -v ON_ERROR_STOP=1 -f sql/questions_formulas_data.sql
psql -X -v ON_ERROR_STOP=1 -f sql/question_embeddings_data.sql
```

`schema.sql` 只应作用于空库；不要把它重复应用到已有数据库，也不要在未备份的生产库上直接执行。更详细的表范围、环形外键和恢复限制见 [`sql/README.md`](sql/README.md)。

### 导题权限边界

- OCR/AI、文本和批量图片导题仅对管理员开放，结果先进入 `question_imports` 暂存区，必须经过人工审核后才能进入正式题库。
- CSV 目前是管理员权限下的直接导入例外，不经过上述暂存审核；如部署要求“全部导题必须人工审核”，应在启用 CSV 前补充审核门禁或在运营流程中禁用该入口。
- 普通用户没有自助导题入口，也不能直接调用管理端导入 API。

**使用范围与免责声明**

内置题库仅供个人学习与非商业研究使用，禁止商业分发。题库中的历年题目、图片和解析可能涉及第三方权利；如认为相关内容侵犯你的权益，请联系作者核实并移除。

<a id="configuration"></a>
## 配置

后端与部署变量以 [`backend/.env.example`](backend/.env.example)、[`deploy/.env.example`](deploy/.env.example) 为准；前端代理和构建变量见 [`admin-frontend/.env.example`](admin-frontend/.env.example)。

| 变量 | 说明 |
| --- | --- |
| `APP_ENV` | `development` / `production`；代码默认值为 `production` |
| `APP_SECRET` | 应用与 JWT 基础密钥；生产必须替换为强随机值 |
| `PROCESS_ROLE` | `web` / `worker` / `scheduler` / `all`；`all` 仅限开发 |
| `DATABASE_URL` | 异步数据库连接；开发可用 SQLite，生产使用 PostgreSQL |
| `REDIS_URL` | Redis 地址；缓存和完整异步任务能力依赖它 |
| `USER_WEB_BASE_URL` | 用户 Web 的精确 Origin |
| `ADMIN_WEB_BASE_URL` | 管理后台的精确 Origin |
| `AI_CONFIG_ENCRYPT_KEY` | 加密模型凭据的 Fernet key；生产必须配置 |

生产还需要设置 `DEPLOYMENT_PROFILE=cloud_api`、`CORS_ORIGINS` 和 `PUBLIC_BASE_URL`。更多部署、身份和 AI/OCR 参数已折叠在下方。

<details>
<summary><strong>身份、AI/OCR、向量与前端构建参数</strong></summary>

**部署与前端**

| 变量 | 说明 |
| --- | --- |
| `DEPLOYMENT_PROFILE` | `local_import` / `cloud_api`；生产必须为 `cloud_api` |
| `LOCAL_ASYNC_RUNTIME_ENABLED` | 本地整合进程需要运行 worker/scheduler 时显式开启 |
| `ALLOWED_HOSTS` | Host 头白名单 |
| `CORS_ORIGINS` | 用户 Web 与 Admin 的浏览器 Origin 白名单 |
| `PUBLIC_BASE_URL` | 对外服务地址，影响图片和静态资源 URL |
| `NEXT_PUBLIC_USER_WEB_BASE_URL` | 前端构建期的用户 Web Origin |
| `NEXT_PUBLIC_ADMIN_WEB_BASE_URL` | 前端构建期的 Admin Origin |

**登录与身份**

| 变量 | 说明 |
| --- | --- |
| `AUTH_EMAIL_ENABLED` | 邮箱验证码登录开关 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USERNAME` / `SMTP_PASSWORD` | SMTP 邮件发送配置 |
| `SMTP_FROM_EMAIL` / `SMTP_FROM_NAME` | 发件邮箱和显示名称 |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth 应用凭据 |
| `GITHUB_OAUTH_CALLBACK_URL` | 用户 Web 同源的 GitHub 回调地址 |
| `USER_MINI_BINDING_ENABLED` | 用户 Web 发起小程序账号关联的总开关 |
| `USER_MINI_BINDING_CLIENT_READY` | 小程序客户端已支持关联确认的保护开关 |
| `WECHAT_APP_ID` / `WECHAT_APP_SECRET` | 小程序登录与账号关联所需微信凭据 |
| `WECHAT_WEB_ENABLED` | 是否启用微信网站登录；与小程序账号关联相互独立 |

**AI、OCR 与向量**

| 变量 | 说明 |
| --- | --- |
| `AI_TIMEOUT` | AI 调用超时；代码默认 150 秒，生产 Compose 可覆盖 |
| `AI_DAILY_TOKEN_LIMIT` | 日 Token 预算，代码默认 50000 |
| `AI_MAX_CONCURRENCY` | 统一 AI 并发上限，代码默认 3 |
| `AI_USER_RPM_LIMIT` | 用户级 RPM，代码默认 12 |
| `OCR_ENABLED` | OCR 总开关，默认关闭 |
| `OCR_EXECUTION_BACKEND` | `paddlex_http` / `local_process` / `disabled`；生产只允许 `paddlex_http` 或 `disabled` |
| `OCR_REMOTE_URL` / `OCR_REMOTE_TOKEN` | 远程 OCR 地址与 Token；生产启用时要求 HTTPS |
| `OCR_USE_GPU` | 本地可按环境开启；`cloud_api` / 生产必须为 `false` |
| `VECTOR_ENABLED` / `VECTOR_MODE` | 向量检索环境默认值；实际配置优先使用管理后台加密配置 |

AI 模型凭据保存在 `admin_ai_model_configs`，由管理后台维护并使用 `AI_CONFIG_ENCRYPT_KEY` 加密，不通过环境变量写入 API Key。

</details>

<a id="api-and-database"></a>
## API 与数据库

### API

| API | 前缀 | 说明 |
| --- | --- | --- |
| Public API | `/api/v1` | 用户认证、练习、错题、复习、统计、知识、公式、考试和导出 |
| Admin API | `/api/admin/v1` | 题库、导入审核、公式、考试、用户、RBAC、AI/OCR/向量、审计、任务和系统健康 |
| 健康检查 | `/health`、`/health/live`、`/health/ready` | 根级存活/就绪探针；`/api/v1/health` 提供版本化健康检查 |

Public API 并不等于全部匿名：认证、练习、导出和导入各有独立权限边界。RAG 路由只在非受限部署画像中挂载，`cloud_api` 下不可用。

运行中的 OpenAPI 是接口协议的最终来源。开发环境可访问 `/docs` 与 `/openapi.json`；生产默认关闭公开文档和内网探针细节。

### 数据库与迁移

本地默认使用 SQLite：

```env
APP_ENV=development
DATABASE_URL=sqlite+aiosqlite:///./postgraduate.db
```

生产使用 PostgreSQL 和 Redis：

```env
APP_ENV=production
DEPLOYMENT_PROFILE=cloud_api
DATABASE_URL=postgresql+asyncpg://USER:<db-password>@HOST:5432/postgraduate
REDIS_URL=redis://HOST:6379/0
```

生产 Schema 变更统一通过 Alembic；本地开发启动仍会执行建表和兼容修复。常用命令：

```bash
cd backend
alembic upgrade head
alembic current
alembic heads
```

核心数据域包括用户与刷新令牌、题库与版本、练习与错题、复习调度、408 试卷、公式卡、知识点/考纲、AI 配置与用量、导出任务和异步 outbox。`question_embeddings` 使用 pgvector 保存 1024 维向量。

<a id="testing-and-ci"></a>
## 测试与 CI

| Workflow | 触发 | 覆盖 |
| --- | --- | --- |
| **CI** | push / PR 到 `main` | Python 语法、Ruff、MyPy/安全扫描、静态架构、回归、Docker 构建和迁移循环 |
| **Reliability Gate** | 所有 PR；push 到 `main` / `master` | PostgreSQL + pgvector、Redis、Alembic、集成测试、OpenAPI、Admin 构建和小程序回归 |
| **Publish Container Images** | release 发布或手动 | 发布后端与管理端镜像 |
| **Deploy** | 手动 | 先测试，再通过 SSH 执行服务器端更新 |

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

<details>
<summary><strong>维护者质量门禁与数据同步</strong></summary>

- Ruff 正确性门禁和固定测试清单为阻断项；MyPy、Bandit 和 pip-audit 当前为提示性检查。
- 跨环境数据同步必须按 `sync_uuid` 匹配；本地与生产的 numeric id 已发散，禁止按 id 直接修改生产记录。

</details>

<a id="deployment"></a>
## 部署与安全

### 服务与配置

2026-12-27 生产已迁移到单节点 K3s（单 server / SQLite，内置 containerd）。运维入口见 [`deploy/k3s/`](deploy/k3s/README.md)，迁移与验收记录见[运行手册](docs/deployments/K3S_SINGLE_NODE_MIGRATION.md)。原 Compose 容器和数据卷保留作回退资料，旧部署脚本已通过 ACTIVE 标记拦截。服务包括：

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
| `memograd-backup` | systemd 每日备份 PostgreSQL、Redis、文件、证书与 K3s 状态及恢复密钥 |

生产配置至少需要设置 `APP_ENV=production`、`DEPLOYMENT_PROFILE=cloud_api`、`PRODUCTION_DOMAIN`、`PRODUCTION_CERT_NAME`、`HEALTH_HOST`、`AI_CONFIG_ENCRYPT_KEY`、`PUBLIC_BASE_URL`、用户/管理端 Origin 和微信凭据；启用 OCR 时必须使用 HTTPS 远程服务并保持 `OCR_USE_GPU=false`。

### 部署流程

Actions → Deploy 支持在 main 上按 release tag 发布 K3s 镜像；首次 Secrets/Variables 配置和失败处理见 [GitHub Actions 发布说明](docs/deployments/K3S_GITHUB_ACTIONS.md)。本地工作流改动需推送后才会在 GitHub 生效。

在生产服务器执行：

```bash
sudo bash deploy/k3s/ops.sh status
sudo bash deploy/k3s/ops.sh health https://api.xzshub.top
sudo systemctl start memograd-backup.service
sudo systemctl list-timers memograd-backup.timer certbot-renew.timer
```

后续发布由 CI 构建固定 digest 镜像，并生成受保护的私密发布包。`Deploy` 工作流只把 `request.json`、`backend.oci.tar`、`frontend.oci.tar`、`release.py` 四个文件上传到 `/opt/22408-ai/deploy/k3s/.generated/actions-<run_id>-<attempt>/`，再由主机侧 `release.py` 暂停维护定时器、停止入口与写入者、备份、导入镜像、按 Recreate 发布并检查就绪。它不会同步仓库根目录，也不会复制源码树。

只有经过审核的配置或 Schema 变更才重新生成 release 并显式执行迁移 Job；普通业务镜像更新不执行数据库迁移，也不要把初始零副本清单直接全量应用到正在运行的实例。旧 Compose 容器、镜像和数据卷仅作为回退资料保留，旧 `deploy/scripts/deploy.sh` 会被 `deploy/k3s/.generated/ACTIVE` 标记拒绝。回退前须先停止新写入并按[迁移运行手册](docs/deployments/K3S_SINGLE_NODE_MIGRATION.md)核对数据一致性。

**生产目录同步边界。** `/opt/22408-ai` 只保留最小运行时布局：

```text
/opt/22408-ai/
├── backend/.env                 # 服务器侧维护
├── cert/                        # 服务器侧 TLS 证书
├── certbot/                     # ACME webroot
├── deploy/                      # K3s 工具、发布包、回退 Compose 与 Nginx 模板
├── scripts/postgres_backup.py   # 回退备份镜像依赖
├── logs/                        # 旧备份服务日志目录
└── .docker/                     # 旧备份服务配置目录
```

禁止执行 `rsync -az ./ server:/opt/22408-ai/`，也不要对 `/opt/22408-ai` 使用带 `--delete` 的整目录同步；不要上传 `backend/`、`admin-frontend/`、`miniprogram/`、`sql/`、`static/`、`assets/`、`docs/`、`tests/`、`tasks/`、`tools/`、`utils/`、本地缓存、`.codebase-memory`、`.admin-runtime-*` 或旧备份。`.deployignore` 是人工同步运维文件时的 rsync 白名单过滤器，仅允许 `deploy/` 与 `scripts/postgres_backup.py`；服务器侧 `.env`、证书、`deploy/k3s/.generated/` 与 `/var/backups/memograd-k3s` 不得被同步覆盖。

### 安全边界

- 普通用户和管理员使用独立 JWT 域；管理操作受 RBAC 与审计约束。
- AI 模型凭据在数据库中加密保存，不写入日志、镜像或公开配置。
- 不要提交真实 `.env`、Token、密码、私钥、证书、数据库、备份或用户数据；生产日常操作不要使用 `docker compose down` 或清理命名卷。
- 安全问题请按 [`SECURITY.md`](SECURITY.md) 的私密渠道报告，不要在公开 Issue 中披露可用细节。

<a id="roadmap-and-contributing"></a>
## 路线图与贡献

### Roadmap

MemoGrad 正从完整的学习闭环，继续演进为更稳定、更易自部署和更容易参与维护的开源项目：

- [x] 2009–2026 年 408 统考选择题与配套练习题库
- [x] 微信小程序、Web 学习端和管理后台三端协同
- [x] 错题、间隔复习、公式速记、知识图谱与学习报告
- [x] OCR/AI 导题、人工审核、RBAC、审计与异步任务
- [x] PostgreSQL + pgvector、Redis、Nginx 与 Docker Compose 自部署
- [ ] 完成全栈兼容重构与真实环境验收
- [ ] 完善题目、知识点、考纲与公式之间的关联治理
- [ ] 提升三端交互一致性、可访问性与移动端体验
- [ ] 补齐备份恢复、升级迁移和社区使用文档

勾选项代表当前方向，不构成版本承诺；具体范围以已合并代码和 Issue/PR 讨论为准。

### 参与贡献

欢迎提交 Bug 报告、文档修正和聚焦的代码 PR：

- 提交 Issue 时请提供复现步骤、运行环境、预期行为和实际行为；日志、截图和配置必须先脱敏。
- PR 尽量保持单一目标，说明改动范围，并运行与改动相关的测试或检查。
- AI/OCR、导入审核、权限、数据库迁移和生产部署属于高风险边界，改动前请先开 Issue 对齐方案。
- 不要提交真实用户数据、生产凭据、密钥、证书或数据库备份。
- 安全问题请使用 [`SECURITY.md`](SECURITY.md) 的私密渠道，不要公开细节。

如果 MemoGrad 对你的 408 备考或自部署实践有帮助，欢迎给项目一个 Star；也欢迎通过 Issue 反馈文档、题库治理和三端体验问题。

<a id="docs-and-license"></a>
## 文档与许可证

### 文档

| 文档 | 内容 |
| --- | --- |
| [`docs/project/PROJECT_RULES.md`](docs/project/PROJECT_RULES.md) | 长期项目规则与范围边界 |
| [`docs/auth/MULTI_IDENTITY_AUTH.md`](docs/auth/MULTI_IDENTITY_AUTH.md) | 多身份、Web 会话与账号关联 |
| [`docs/auth/USER_MINI_BINDING_2026-11-29.md`](docs/auth/USER_MINI_BINDING_2026-11-29.md) | 用户 Web 与小程序账号统一 |
| [`sql/README.md`](sql/README.md) | PostgreSQL 数据文件、恢复顺序与限制 |
| [`SECURITY.md`](SECURITY.md) | 安全报告流程 |

### 许可证

本项目以 [PolyForm Noncommercial 1.0.0](LICENSE) 发布。个人学习、研究、实验、测试和许可证允许的非商业用途可用；商业部署、商业产品集成、付费服务和商业再分发不在授权范围内。再分发时须附带许可证文本或 URL，并保留许可证要求的 `Required Notice`。

内置题库仅供个人学习与非商业研究使用，禁止商业分发。题库中的历年题目、图片和解析可能另有权利；如认为相关内容侵犯你的权益，请联系作者核实并移除。

版权所有 © 2026 [ly9098-prog](https://github.com/ly9098-prog)。

<div align="center">
  <sub>MemoGrad · 为 408 学习场景构建的刷题、复习与题库治理平台</sub>
</div>
