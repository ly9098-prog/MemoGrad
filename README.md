<h1 align="center">MemoGrad</h1>

<p align="center"><strong>为计算机考研 408，把刷过的题真正学会。</strong></p>

<p align="center">
  真题练习、错题复盘、间隔复习与公式速记，串成一条完整的学习路径。<br />
  微信小程序随时练，Web 学习端看全局，管理后台维护题库；支持自部署，AI 按需启用。
</p>

<p align="center">
  <a href="https://xzshub.top">在线体验</a> ·
  <a href="#preview">界面预览</a> ·
  <a href="#quick-start">本地启动</a> ·
  <a href="docs/README.md">项目文档</a> ·
  <a href="#community">QQ 交流群：1134716283</a>
</p>

<p align="center">
  <a href="https://github.com/ly9098-prog/MemoGrad/actions/workflows/ci.yml"><img src="https://github.com/ly9098-prog/MemoGrad/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/ly9098-prog/MemoGrad/actions/workflows/reliability.yml"><img src="https://github.com/ly9098-prog/MemoGrad/actions/workflows/reliability.yml/badge.svg?branch=main" alt="Reliability Gate" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-informational" alt="PolyForm Noncommercial License" /></a>
</p>

<p align="center"><strong>简体中文</strong> · <a href="README.en-US.md">English</a></p>

<a id="preview"></a>
## 先看看，再开始

### 跟着奶蛙，逛一遍 MemoGrad

从电脑里的学习书房，到专项练习、错题复盘，再到随身的小程序。点击画面，体验完整的 [官网互动导览](https://xzshub.top/welcome)。

<p align="center">
  <a href="https://xzshub.top/welcome">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="assets/welcome-poster.webp" />
      <source type="image/webp" srcset="assets/welcome-tour.webp" />
      <img src="assets/welcome-tour.gif" alt="MemoGrad 官网四幕动画：电脑书房、奶蛙陪练、错题复盘跑道与小程序预览" width="100%" />
    </picture>
  </a>
</p>

<p align="center"><sub>真实页面录制 · 四幕连续演示 · 点击进入互动体验</sub></p>

不止有导览，奶蛙还藏了两个小动作：[点开看看大笑与翻滚彩蛋](#frog-easter-eggs)。

### 微信小程序

从每日目标、专项练习与错题复盘，到真题套卷、知识速记和专注计时，一张图看完主要学习流程。

<p align="center">
  <a href="assets/miniprogram-overview.webp"><img src="assets/miniprogram-overview.webp" alt="MemoGrad 微信小程序总览：25 张手机预览，展示学习首页、计划、学习报告、专项练习、错题复习、408 真题、知识图谱、速记卡浏览与背诵、番茄钟和消息" width="100%" /></a>
</p>

<p align="center"><sub>25 张预览 · 覆盖 24 / 28 个注册页面（85.7%） · 速记卡浏览与背诵分别展示 · 点击查看 3600 像素宽无损原图</sub></p>

预览按五个学习流程分组，每张均使用统一手机外壳；学习报告折线图使用七天模拟练习数据。[覆盖清单与生成方法](scripts/readme-miniapp/README.md) · [截图及源码校验清单](assets/miniprogram-overview/manifest.json)。

### Web 学习端

在大屏上回看学习趋势、练习地形、学科表现和薄弱知识点，让下一次练习更有方向。

<p align="center">
  <a href="assets/user-web-dashboard.webp"><img src="assets/user-web-dashboard.webp" alt="MemoGrad 用户学习工作台：消息通知、每日学习目标、学习趋势、三维练习地形、学科表现和薄弱知识点" width="100%" /></a>
</p>

<p align="center"><sub>用户学习工作台 · 消息通知 · 学习趋势 · 练习地形；点击查看 2880 像素宽原图</sub></p>

> 小程序预览更新于 2026-12-29：使用当前源码的原生 WXML 编译产物、WXSS 与合成数据，通过浏览器适配渲染，以 2 倍分辨率采集页面后合成为 3600 像素宽总览；不是真机截图，示例数字不代表线上用户或运营数据。Web 学习端与官网预览更新于 2026-12-28：Web 从本地页面以 2 倍分辨率采集；官网动画为 `/welcome` 四幕实录，提供动态 WebP、GIF 回退及减少动态效果偏好的静态海报。静态预览采用无损 WebP。

<p align="center">
  <img src="assets/qr_code.jpg" alt="MemoGrad 微信小程序码" width="144" />
</p>

<p align="center">微信扫码体验小程序，或打开 <a href="https://xzshub.top">Web 学习端</a>。交流与反馈请加入 QQ 群：<strong>1134716283</strong>。</p>

<a id="contents"></a>
## 导航

[为什么是 MemoGrad](#features) · [架构与技术栈](#architecture) · [本地启动](#quick-start) · [题库与数据](#question-bank) · [生产部署](#deployment) · [测试与 CI](#testing-and-ci) · [文档](#docs-and-license) · [交流与贡献](#community)

<a id="features"></a>
## 不只是刷题，更是一条学习闭环

**练习 → 发现薄弱点 → 错题复盘 → 间隔复习 → 再次检验。**

| 学习场景 | MemoGrad 提供什么 |
| --- | --- |
| 不知道从哪里开始 | 首页每日目标、学习计划与专项入口；支持随机、顺序、智能练习 |
| 刷完就忘 | 错题本、掌握状态、到期复习与 SM-2 间隔调度；小程序支持直接复盘和盲测闪卡 |
| 想按真题节奏练习 | 小程序提供 408 选择题套卷、按年练习、计时作答与考试记录 |
| 零碎时间也想积累 | 小程序每日公式背诵、公式库、知识图谱与番茄钟 |
| 想看见自己的进步 | Web 学习工作台、学习趋势、练习地形、学科表现与薄弱知识点 |
| 需要一点提示 | AI 教师、错题诊断与学习建议；AI 不可用时，核心答题与复习仍可使用 |

**先体验，再决定是否登录。** 小程序游客可浏览公开内容，并试做 5 / 10 / 20 / 30 题；游客草稿与结果在本机保留 24 小时。

**学习者与维护者，各有自己的工作台。**

- **微信小程序**：微信登录，覆盖练习、错题、今日复习、套卷、公式、计时和学习报告，部分导出能力受配置控制。
- **Web 学习端**：提供账号密码、邮箱验证码、GitHub 等登录方式，具体可用方式由部署配置决定；支持练习、错题、公式、题库和知识图谱浏览，以及登录身份管理。
- **管理后台**：题库与版本治理、导入审核、公式与知识点管理、用户与 RBAC、AI/OCR 配置、审计和系统任务。管理员与学习者身份域隔离。

> 三端并非功能完全相同：套卷、独立今日复习页、番茄钟和 AI 诊断仍以小程序为主。AI、OCR、向量检索及部分导出能力按部署配置启用，不承诺所有环境默认可用。

<a id="architecture"></a>
## 架构与技术栈

<p align="center">
  <a href="assets/architecture-overview.png"><img src="assets/architecture-overview.png" alt="MemoGrad 项目架构：Web 学习端与管理后台、Next.js、FastAPI Public/Admin API 与异步任务、PostgreSQL/pgvector、Redis、K3s/Nginx 和 GitHub Actions" width="100%" /></a>
</p>

| 层级 | 技术 |
| --- | --- |
| 后端 | Python 3.11+、FastAPI 0.165、SQLAlchemy 2.0 Async、Alembic |
| Web / Admin | Next.js 16.4.6、React 19.3.1、TypeScript、Tailwind CSS 4、TanStack Query/Table、Zustand |
| 微信小程序 | 原生小程序框架，按学习、考试、公式等功能分包 |
| 数据与任务 | 开发可用 SQLite；生产 PostgreSQL 15 + pgvector、Redis 7 |
| 生产运行 | 单节点 K3s、containerd、Nginx、GitHub Actions |

`admin-frontend/` 同时承载用户 Web 与管理后台，生产拆为独立的 `web` / `admin` 服务；不另设 `web-frontend/`。后端分为 HTTP、Worker、Scheduler 三种运行角色，不需要为本地体验安装 K3s。

<a id="repository-layout"></a>
<details>
<summary><strong>展开项目结构</strong></summary>

```text
backend/                  FastAPI、业务服务、AI/OCR、Alembic 与测试
admin-frontend/           Next.js 用户 Web 与管理后台
miniprogram/              微信小程序及功能分包
deploy/                   K3s 运维、Nginx、备份与旧 Compose 回退资料
sql/                      PostgreSQL 题库、公式与向量数据快照
docs/                     项目知识库与维护规范
scripts/                  文档、导入、审计与辅助工具
assets/                   README 预览图与项目资源
.github/workflows/        CI、可靠性门禁、镜像发布与部署
```

</details>

<a id="quick-start"></a>
## 本地启动

需要 **Python 3.11+**、**Node.js 20.9+（推荐 22 LTS）**；小程序需要微信开发者工具。SQLite 可用于基础开发，完整异步任务和向量检索还需要 Redis、PostgreSQL/pgvector 等依赖。

```bash
git clone https://github.com/ly9098-prog/MemoGrad.git
cd MemoGrad
```

### 1. 启动后端

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
cp .env.example .env
APP_ENV=development PROCESS_ROLE=web uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

后端默认开发数据库见 `backend/.env.example`。启动后访问 [API 文档](http://localhost:8000/docs)，健康检查地址为 `http://localhost:8000/health`。Windows 激活虚拟环境使用 `.venv\Scripts\Activate.ps1`，并在终端设置对应环境变量。

> 这是基础开发环境，不会自动导入完整题库，也不启动 Worker/Scheduler。本地 OCR 依赖按需安装，不是体验刷题的前置条件。Linux/WSL 也可使用根目录 `./run.sh`，但该脚本会额外尝试安装本地 OCR 依赖。

### 2. 启动 Web 学习端与管理后台

在新终端中，从仓库根目录执行：

```bash
cd admin-frontend
npm ci
cp .env.example .env.local
```

确认 `admin-frontend/.env.local` 包含以下本地地址：

```dotenv
ADMIN_API_ORIGIN=http://localhost:8000
NEXT_PUBLIC_ADMIN_API_BASE_URL=/api/admin/v1
NEXT_PUBLIC_USER_API_BASE_URL=/api/v1
NEXT_PUBLIC_USER_WEB_BASE_URL=http://localhost:3000
NEXT_PUBLIC_ADMIN_WEB_BASE_URL=http://localhost:3002
```

分别在两个终端的 `admin-frontend/` 目录启动：

```bash
# 用户 Web：http://localhost:3000/account/login
npx next dev --port 3000
```

```bash
# 管理后台：http://localhost:3002/login
npm run dev
```

后端 `.env` 中的 `USER_WEB_BASE_URL`、`ADMIN_WEB_BASE_URL` 也应与这两个 Origin 完全一致。邮箱、GitHub OAuth、微信网站登录需要各自配置，不能仅凭页面入口判断服务已启用。详见[认证与身份](docs/topics/auth.md)。

### 3. 运行微信小程序

```bash
cd miniprogram
npm install
```

用微信开发者工具打开 `miniprogram/`，填写自己的 AppID。使用本地后端时，将 `config.js` 的 `LOCAL_DEBUG` 设为 `true`，并在后端配置自己的 `WECHAT_APP_ID`、`WECHAT_APP_SECRET`。发布前恢复生产配置、替换 API 域名并配置合法请求域名。

本地模式仅在开发者工具生效；真机不能访问电脑的 `localhost`，需另行配置手机可访问的测试域名。不要让自己的客户端误连项目线上环境。

<a id="configuration"></a>
### 配置去哪里找？

| 配置 | 入口 |
| --- | --- |
| 后端变量、数据库、登录与能力开关 | [`backend/.env.example`](backend/.env.example) |
| 前端代理与构建参数 | [`admin-frontend/.env.example`](admin-frontend/.env.example) |
| 多身份、登录与账号关联 | [认证文档导航](docs/topics/auth.md) |
| 生产变量、备份与排障 | [部署与数据安全](docs/topics/deployment-data.md) |

AI 模型的 API Key、Base URL 与模型名由管理后台维护，保存在数据库 `admin_ai_model_configs`，凭据使用 `AI_CONFIG_ENCRYPT_KEY` 加密；不要把模型密钥写入前端代码或公开环境文件。

<a id="question-bank"></a>
## 题库与数据

项目提供覆盖 **2009–2026 年 408 统考选择题与配套练习**的 PostgreSQL 数据快照。数据文件不是完整站点备份，也不会在默认 SQLite 开发库中自动加载。

| 文件 | 用途 |
| --- | --- |
| [`sql/schema.sql`](sql/schema.sql) | 表结构、约束、索引与 pgvector 结构 |
| [`sql/questions_formulas_data.sql`](sql/questions_formulas_data.sql) | 题库、题目版本、知识点映射与公式相关数据 |
| [`sql/question_embeddings_data.sql`](sql/question_embeddings_data.sql) | 题目向量数据 |

恢复前请先读 [`sql/README.md`](sql/README.md)：目标需要 PostgreSQL 15 + pgvector；科目、知识点、考纲、模型配置等基础数据需另行准备，题图与公式图也需要独立恢复。`schema.sql` 只应用于空库，请先在隔离环境演练，不要直接作用于已有生产库。

### 内容如何进入正式题库？

- OCR/AI、文本与批量图片导题仅对管理员开放，候选结果先进入 `question_imports`，经人工审核后入库。
- OCR 纠错链路为 **PaddleOCR-VL → LLM 纠错 → 规则兜底**；AI 辅助提取与修复，不替代审核。
- 当前管理员 CSV 直接导入是暂存审核链路的例外；要求所有导入都人工审核的部署，应先禁用该入口或补齐审核门禁。
- 普通用户没有自助导题权限。跨环境同步必须按 `sync_uuid` 匹配，不能按 numeric id 直接修改生产数据。

<a id="api-and-database"></a>
接口前缀为 Public `/api/v1`、Admin `/api/admin/v1`；Public 不代表全部匿名。数据库结构演进统一使用 Alembic，详见 [API 与数据库文档](docs/topics/backend-data.md)。

<a id="deployment"></a>
## 生产部署

**当前生产采用单节点 K3s**，业务数据仍存于 PostgreSQL，K3s 自身使用的 SQLite 不替代业务数据库。API、Worker、Scheduler、用户 Web、Admin、Nginx、PostgreSQL/pgvector 与 Redis 分别运行，宿主机 systemd timer 执行备份。

| 任务 | 文档 |
| --- | --- |
| 了解当前运行方式与工具 | [`deploy/k3s/README.md`](deploy/k3s/README.md) |
| 数据迁移、备份与回退 | [单节点 K3s 运行手册](docs/operations/k3s-single-node-migration.md) |
| 按 release tag 发布业务镜像 | [GitHub Actions 发布说明](docs/operations/k3s-github-actions.md) |

`Deploy` 在 `main` 上手动选择 release tag，先测试并构建固定版本镜像，再经受限 SSH 网关发布。**普通镜像更新不自动执行数据库迁移**；Schema、配置变更和恢复需独立维护流程。单节点 Recreate 发布允许维护停机，不承诺高可用或零停机。

根目录 `docker-compose.yml` 仅用于局部开发依赖；原生产 Compose 与旧脚本保留作回退资料，不再作为当前生产发布入口。

> 生产必须使用 `APP_ENV=production` 与 `DEPLOYMENT_PROFILE=cloud_api`，由运维提供真实配置。不要提交 `.env`、密钥、证书、数据库、备份或真实用户数据；不要把整个仓库同步覆盖生产目录。

<a id="testing-and-ci"></a>
## 测试与 CI

| Workflow | 触发条件 | 职责 |
| --- | --- | --- |
| [CI](https://github.com/ly9098-prog/MemoGrad/actions/workflows/ci.yml) | push / PR 到 `main` | 语法、lint、安全与架构检查、固定回归、构建/迁移及 K3s 工具验证 |
| [Reliability Gate](https://github.com/ly9098-prog/MemoGrad/actions/workflows/reliability.yml) | 到 `main` 的 push / PR，且命中相关路径 | PostgreSQL/pgvector、Redis、Alembic、集成与合约、前端构建、小程序回归 |
| [Publish Container Images](https://github.com/ly9098-prog/MemoGrad/actions/workflows/publish-images.yml) | release 发布、手动或由 Deploy 复用 | 发布后端与 Web/Admin 镜像 |
| [Deploy](https://github.com/ly9098-prog/MemoGrad/actions/workflows/deploy.yml) | `main` 上手动选择 release tag | 测试、构建与单节点 K3s 发布 |

<details>
<summary><strong>展开本地质量检查命令</strong></summary>

后端（在 `backend/`，使用已安装测试依赖的虚拟环境）：

```bash
pip install -e ".[test]"
python -m compileall -q app
ruff check app/ --ignore I001,F401,N818
APP_ENV=test python -m pytest tests/ -q
```

Web / Admin（在 `admin-frontend/`）：

```bash
npm run check
```

小程序（在 `miniprogram/`，没有统一 `npm test`）：

```bash
node tests/test-config-resolution.js
node tests/test-render-invariant.js
node tests/render_regression/run.js
```

后端全量用例中的部分测试需要 PostgreSQL、Redis、OCR 或 GPU，先按 [`backend/pytest.ini`](backend/pytest.ini) 与测试标记准备环境。小程序页面改动仍需微信开发者工具与真机验收，浏览器预览不能替代。

</details>

<a id="docs-and-license"></a>
## 文档入口

文档正文统一维护在 [`docs/`](docs/README.md)，从主题入口查阅，避免把历史报告当作当前实现。

| 想了解什么 | 先读 |
| --- | --- |
| 从哪里开始、怎么查资料 | [知识库首页](docs/README.md) · [总索引](docs/INDEX.md) |
| 项目规则与能力边界 | [项目规则](docs/project/PROJECT_RULES.md) · [实现快照](docs/project/CURRENT_STATE.md)（注意条目核验日期） |
| API、模型、Schema 与同步 | [后端与数据](docs/topics/backend-data.md) |
| 小程序、Web 与 UI | [客户端与 UI](docs/topics/clients.md) |
| 管理后台、审核与权限 | [Admin](docs/topics/admin.md) |
| OCR、导入与 AI | [导入与 AI](docs/topics/import-ai.md) |
| 部署、备份与排障 | [部署与数据安全](docs/topics/deployment-data.md) · [运行稳定性治理](docs/backend/RUNTIME_RELIABILITY.md) |
| 提交规范与安全报告 | [提交规则](docs/COMMIT_RULES.md) · [安全政策](SECURITY.md) |

<a id="roadmap-and-contributing"></a>
<a id="community"></a>
## 交流与贡献

**QQ 交流群：1134716283**。欢迎交流 408 备考、使用体验、自部署与开发问题，在 QQ 中搜索群号即可申请加入。

- **发现 Bug**：通过 [GitHub Issues](https://github.com/ly9098-prog/MemoGrad/issues) 提供复现步骤、环境、预期与实际表现；配置、截图和日志请先脱敏。
- **修正题目或文档**：说明对应题目、页面或文档位置，以及可核对的依据。
- **参与开发**：欢迎聚焦单一目标的 PR，附改动说明与测试结果；导入审核、权限、迁移和生产部署等高风险改动先开 Issue 对齐。
- **报告安全问题**：按 [`SECURITY.md`](SECURITY.md) 使用私密渠道，不要在公开 Issue 或群聊中披露漏洞利用细节与凭据。

当前持续改进方向是稳定性、题库与知识点关联治理、三端体验一致性，以及可验证的升级与恢复流程；不是未发布功能的交付承诺。

如果 MemoGrad 对你有帮助，欢迎 Star，也欢迎带着真实的使用反馈一起把它做好。

<a id="frog-easter-eggs"></a>
## 学习之外，逗逗奶蛙

刷题间隙，也可以让奶蛙陪你放松一下。下面是 `/welcome` 页面中两个真实交互彩蛋的无声实录。

<details>
<summary><strong>点开看看：连点大笑与跑步翻滚</strong></summary>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/frog-easter-eggs-poster.webp" />
    <source type="image/webp" srcset="assets/frog-easter-eggs.webp" />
    <img src="assets/frog-easter-eggs.gif" alt="奶蛙彩蛋实录：书桌上捧腹大笑，跑道上跌倒翻滚后继续跑步" width="100%" />
  </picture>
</p>

- **逗它大笑**：在第二幕「专项练习」中，快速连点两下奶蛙。
- **跑步翻滚**：在第三幕「错题复盘」中，快速连点两下奶蛙，看它翻个跟头再出发。

[去官网亲手试试 →](https://xzshub.top/welcome)

<p align="center"><sub>真实页面交互 · 无声演示 · 高清动态 WebP / GIF 回退 · 减少动态效果时显示静态海报</sub></p>

</details>

## 许可证与内容说明

项目采用 [PolyForm Noncommercial 1.0.0](LICENSE)，供许可证允许的个人学习、研究、实验与非商业用途使用，**不授予商业部署、付费服务或商业再分发权利**。再分发时须附带许可证文本或 URL，并保留要求的 `Required Notice`；具体以许可证原文为准。

题库中的历年题目、图片与解析可能涉及第三方权利，不因代码许可证而自动获得额外授权。内置内容仅供个人学习与非商业研究，禁止商业分发；如有权利问题，请联系维护者核实处理。

<p align="center"><sub>MemoGrad · 让练习有反馈，让复习有方向。</sub></p>
