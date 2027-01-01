<h1 align="center">MemoGrad</h1>

<p align="center"><strong>An open-source, self-hostable practice and study platform built for the CS 408 exam</strong></p>

<p align="center">
  Built-in 2009–2027 exam questions and companion practice, connected through a full loop of practice, mistakes, spaced review, formula recall, and AI explanations.<br />
  WeChat Mini Program · Web Learner · Admin Console · FastAPI · PostgreSQL · Redis · K3s
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> ·
  <a href="#preview">Preview</a> ·
  <a href="#question-bank">Question Bank</a> ·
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
## Contents

- [Preview & Try It](#preview)
- [Features](#features)
- [Architecture & Tech Stack](#architecture)
- [Repository Layout](#repository-layout)
- [Quick Start](#quick-start)
- [Question Bank & Data](#question-bank)
- [Configuration](#configuration)
- [API & Database](#api-and-database)
- [Testing & CI](#testing-and-ci)
- [Deployment & Security](#deployment)
- [Roadmap & Contributing](#roadmap-and-contributing)
- [Docs & License](#docs-and-license)

<a id="preview"></a>
## Preview & Try It

### Take a tour with MemoGrad

Explore the study room, focused exercises, mistake review, and Mini Program in this 19-second demo video, or open the [interactive welcome page](https://xzshub.top/welcome).

<p align="center">
  <video src="assets/welcome-tour.mp4" poster="assets/welcome-tour-poster.webp" autoplay muted loop playsinline controls preload="metadata" width="100%" aria-label="MemoGrad four-scene demo video: study room, topic exercises, mistake review, and Mini Program"></video>
</p>

<p align="center"><sub>If the player does not appear, <a href="assets/welcome-tour.mp4">open the demo video (MP4, ~19 s)</a>.</sub></p>

There is more to discover: [meet the frog's laughter and tumble Easter eggs](#frog-easter-eggs).

### WeChat Mini Program

From daily goals through focused exercises, mistake review, exam papers, formula recall, and focus timers—see the main study flow in one image.

<p align="center">
  <a href="assets/miniprogram-overview.webp"><img src="assets/miniprogram-highlights.webp" alt="MemoGrad WeChat Mini Program highlights: learning home, study report, focused exercises, mistake review, 408 exam papers, knowledge detail, formula library, and Pomodoro statistics" width="100%" /></a>
</p>

<p align="center">
  <img src="assets/qr_code.jpg" alt="MemoGrad Mini Program QR code" width="144" />
</p>

<p align="center">Scan to try the WeChat Mini Program, or open the <a href="https://xzshub.top">Web learner</a>.</p>

### Web Learner

Review study trends, activity landscape, subject performance, and weak knowledge points on the big screen to plan what to study next.

<p align="center">
  <a href="assets/user-web-dashboard.webp"><img src="assets/user-web-dashboard.webp" alt="MemoGrad learner dashboard: notifications, study trends, 3D activity landscape, subject performance, and weak knowledge points" width="100%" /></a>
</p>

<a id="features"></a>
## Features

> Features are documented against the implementation on `main`. AI, OCR, vector retrieval, and some export capabilities can be disabled per deployment without affecting the core practice flow.

### Learner Surfaces

#### WeChat Mini Program

- One-tap WeChat login. Guests can browse public formulas and subjects and try 5/10/20/30 questions, with drafts and results kept locally for 24 hours.
- Daily Recall shows one published formula on the home page each day (Beijing time). Tap to practice that formula in recall mode.
- Practice, mistake book, today's review, mastery state, study plans, study reports, and learning paths.
- Spaced review is versioned per schedule: new mistake schedules default to `retention_v2` (1/2/4-day early steps, then adaptive low-frequency maintenance up to 90 days), replacing the old SM-2 default; existing schedules keep SM-2 (`sm2_v1`) compatibility.
- 408 multiple-choice papers, formula library and reader, function graphs, knowledge graph, Pomodoro timer, and capability-gated PDF/Word export.
- AI teacher, mistake diagnosis, and study suggestions. The practice and review flows continue to work when AI is unavailable.

#### Web Learner

Web and Admin share the `admin-frontend/` codebase, but production runs separate `web` and `admin` services with separate identity domains.

- Sign-in: account and password, email verification code, GitHub OAuth, and WeChat Web login when enabled by deployment.
- `/dashboard`: learning workbench, trends, subject performance, weak knowledge points, review risk, recent practice, and mistakes.
- `/practice`: random, sequential, and smart practice, knowledge-point focus, and wrong-question redo.
- `/practice/knowledge`: knowledge-point practice built from the knowledge map, with search, sorting, and post-submit summary refresh.
- `/mistakes`: mistake statistics, filters, detail view, batch mastery, redo, and deployment-gated export.
- `/mistakes/review`: today's review workspace shared with the Mini Program (`/review/today/*`), with a soft daily budget, exam-phase spreading, batch grading, mastery toggle, and variants via regular practice.
- `/formulas`, `/questions`, and `/knowledge-graph`: read-only access to published formula cards, the question bank, and the knowledge graph.
- `/account` and `/account/settings`: account overview, sign-in identities, email/GitHub management, and WeChat Mini Program account linking.

The 408 paper flow, Pomodoro, and AI diagnosis remain Mini Program-first; today's review is available on both the Web (`/mistakes/review`) and the Mini Program.

### Administrators

- Sign-in boundary: administrators use administrator credentials and optional verified-email OTP, separate from the learner account system.
- Question operations: question versions, publication, options and images, 408 papers, tags, and knowledge-point links.
- Content ingestion: incremental OCR/AI, text, and batch-image imports are admin-only; review and the CSV exception are documented under [Question Bank & Data](#question-bank).
- Knowledge governance: formula cards, categories, versions, function graphs, syllabus, knowledge graph, and question-bank coverage.
- Platform management: app users, administrators and RBAC, recommendation experiments, AI/OCR/vector settings, audit logs, task queues, and system health.

### Backend & Deployment

- Public and Admin API layers with isolated JWT domains.
- FastAPI + SQLAlchemy 2.0 Async ORM + Alembic; SQLite is available for development and PostgreSQL for production.
- Redis provides caching and durable task queues; `web`, `worker`, and `scheduler` can run as separate services.
- OCR ingestion, a unified AI gateway, pgvector retrieval, export jobs, audit, and health checks.

<a id="architecture"></a>
## Architecture & Tech Stack

<p align="center">
  <a href="assets/architecture-overview.png"><img src="assets/architecture-overview.png" alt="MemoGrad architecture: Web learner and Admin, Next.js, FastAPI APIs and asynchronous tasks, PostgreSQL/pgvector, Redis, K3s/Nginx, and GitHub Actions" width="100%" /></a>
</p>

Browsers access the Web learner or Admin console, and the Mini Program uses the same FastAPI API. Nginx handles TLS and host routing, PostgreSQL/pgvector stores business data and vectors, and Redis carries caching and asynchronous queues.

The backend uses `PROCESS_ROLE` to separate runtime roles:

| Role | Responsibility |
| --- | --- |
| `web` | HTTP API, authentication, business endpoints, and OCR gateway |
| `worker` | Asynchronous jobs, pipeline dispatcher, AI prewarming, and reaper |
| `scheduler` | Scheduled jobs, cleanup, reminders, and export processing |
| `all` | Single-process mode for local development only |

Local development usually runs the Web learner on port `3000` and Admin on port `3002`. Production runs separate `web` and `admin` Deployments on single-node K3s, and Nginx forwards requests by hostname.

### Tech Stack

| Layer | Technology and version |
| --- | --- |
| Backend runtime | Python 3.11+; the production image uses Python 3.11 |
| Backend stack | FastAPI 0.165, SQLAlchemy 2.0 Async, Alembic 1.20, Pydantic Settings 2 |
| Web / Admin | Next.js 16.4.6, React 19.3.1, TypeScript 5, Tailwind CSS 4, TanStack Query/Table, Zustand |
| Frontend runtime | Node.js 20.9+ (the Next.js 16 minimum), with 22 LTS recommended; the production image uses Node 22 and CI uses Node 20 |
| Mini Program | Native WeChat Mini Program framework, [iconfont](https://www.iconfont.cn/) ([icon guidelines](docs/project/PROJECT_RULES.md#小程序图标)) |
| Database | SQLite for development; PostgreSQL 15 + pgvector for production |
| Cache and queue | Redis 7 |
| Deployment | Single-node K3s, containerd, Nginx, GitHub Actions (legacy Compose kept for reference) |

<a id="repository-layout"></a>
## Repository Layout

```text
.
├── backend/                  # FastAPI, Public/Admin APIs, services, OCR/AI, migrations, and tests
├── admin-frontend/           # Next.js: Web learner + Admin console
├── miniprogram/              # Native Mini Program main package and study/exam/formula/export subpackages
├── deploy/                   # K3s tooling, Nginx, backups, release gateway, and legacy Compose rollback docs
├── sql/                      # PostgreSQL question, formula, and vector initialization data
├── docs/                     # Tracked project rules, authentication, and design documents
├── scripts/                  # Root-level import, audit, OCR, and data tools
├── static/                   # Question images and other static assets
├── tests/                    # Repository-level and OCR regression tests
├── assets/                   # README previews and architecture diagrams
├── .github/workflows/        # CI, Reliability Gate, image publishing, and deployment
├── docker-compose.yml        # Local db/redis/app development stack
├── run.sh                    # Local backend launcher
└── run-admin-linux.sh        # Local Admin launcher
```

`admin-frontend/` hosts both the learner Web and the Admin console. Production splits them into `web` and `admin` services; there is no separate `web-frontend/` repository.

<a id="quick-start"></a>
## Quick Start

### Requirements

| Component | Version | Purpose |
| --- | --- | --- |
| Python | 3.11+ | Backend, migrations, and tests |
| Node.js | 20.9+, with 22 LTS recommended | Web, Admin, and frontend tooling |
| PostgreSQL | 15 + pgvector | Full question bank, production database, and vector retrieval |
| Redis | 7 | Cache, task queue, and background jobs |
| WeChat DevTools | Latest | Mini Program compilation, preview, and device validation |
| Docker | Optional | Local dependencies or legacy Compose rollback (production runs on K3s) |

> The root `docker-compose.yml` only defines PostgreSQL, Redis, and FastAPI. It does not include the Web/Admin services and does not load the full question bank, so it is not a complete one-command startup path. Current production runs on single-node K3s under [`deploy/k3s/`](deploy/k3s/README.md); `deploy/docker-compose.prod.yml` is kept for legacy Compose reference only.

To load a complete question bank, follow [Question Bank & Data](#question-bank) and prepare the PostgreSQL data.

### 1. Start the Backend

```bash
cp backend/.env.example backend/.env
./run.sh
```

The API listens on `http://localhost:8000`, with development docs at `http://localhost:8000/docs`. Check health with:

```bash
curl http://localhost:8000/health
```

### 2. Start the Web Learner and Admin Console

Install dependencies and prepare the local environment:

```bash
cd admin-frontend
npm ci
cp .env.example .env.local
```

Add the two frontend origins to `admin-frontend/.env.local`. They must exactly match the URLs opened in the browser:

```env
ADMIN_API_ORIGIN=http://localhost:8000
NEXT_PUBLIC_ADMIN_API_BASE_URL=/api/admin/v1
NEXT_PUBLIC_USER_API_BASE_URL=/api/v1
NEXT_PUBLIC_USER_WEB_BASE_URL=http://localhost:3000
NEXT_PUBLIC_ADMIN_WEB_BASE_URL=http://localhost:3002
```

Start the two frontends in separate terminals:

```bash
# Terminal A: Web learner at http://localhost:3000
cd admin-frontend
npx next dev --port 3000

# Terminal B: Admin console at http://localhost:3002
cd admin-frontend
npm run dev
```

You can also run `./run-admin-linux.sh` to start only the Admin console. The Admin console entry is `/login`; the Web learner entry is `/account/login`.

### 3. Start the WeChat Mini Program

```bash
cd miniprogram
npm install
```

Open `miniprogram/` in WeChat DevTools and provide your own Mini Program `appid`. For local API debugging, set `LOCAL_DEBUG` to `true` in `config.js` and configure `WECHAT_APP_ID` and `WECHAT_APP_SECRET` on the backend. Restore the production configuration and approved request domains before release.

<details>
<summary><strong>Manual backend startup, separate roles, and optional dependencies</strong></summary>

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Install `pip install -r requirements-ocr.txt` only when local OCR is required. `.env.example` and `run.sh` default to `PROCESS_ROLE=all`, but worker/scheduler only start when `LOCAL_ASYNC_RUNTIME_ENABLED` is explicitly enabled. Set `PROCESS_ROLE=web` when only the web process is needed.

```bash
LOCAL_ASYNC_RUNTIME_ENABLED=true ./run.sh
```

For separate production-style processes:

```bash
cd backend
python -m app.worker_main
python -m app.scheduler_main
```

If you only need the partial backend Docker stack:

```bash
cp .env.example .env
docker compose up --build
```

This still starts only `db`, `redis`, and `app`; it does not start Web/Admin or import the `sql/` question bank.

</details>

<details>
<summary><strong>Origins, GitHub OAuth, and WeChat Web login</strong></summary>

`USER_WEB_BASE_URL` and `ADMIN_WEB_BASE_URL` must exactly match the browser origins. When ports or domains change, update the backend variables, frontend build variables, and third-party callbacks together.

- Web learner: `http://localhost:3000`
- Admin console: `http://localhost:3002`
- GitHub callback: `http://localhost:3000/api/v1/auth/github/callback`
- WeChat Web callback (when enabled): `http://localhost:3000/api/v1/auth/wechat/callback`

The GitHub callback must match `GITHUB_OAUTH_CALLBACK_URL`. WeChat Web login is controlled by `WECHAT_WEB_ENABLED`, uses a separate website AppID, and is neither Mini Program login nor Mini Program account linking.

</details>

<details>
<summary><strong>Web and WeChat Mini Program account linking</strong></summary>

The user completes an existing-identity check in the Web "Sign-in & Security" area and receives a six-digit linking code valid for five minutes. The same person then enters and confirms the code in the Mini Program. The Mini Program account remains primary, while compatible Web sign-in methods and learning data are merged into it. Conflicts or unknown data abort the whole operation; accounts are never silently merged by email, and old sessions are revoked after success.

The flow requires both `USER_MINI_BINDING_ENABLED` and `USER_MINI_BINDING_CLIENT_READY`, plus valid WeChat App credentials. It is independent of WeChat Web login and does not rely on `WECHAT_WEB_ENABLED`.

</details>

<details>
<summary><strong>Local development accounts</strong></summary>

Local development initializes an administrator:

| Field | Value |
| --- | --- |
| Username | `admin` |
| Password | `admin` |

It also provides a learner test account:

| Field | Value |
| --- | --- |
| Username | `user` |
| Password | `user` |

Run `python scripts/seed_local_test_user.py` from `backend/` to create or verify the learner account. The script refuses to run outside `development` or against a non-SQLite database. Both accounts are local-only. Production must replace the administrator password and follow the minimum 12-character rule with upper- and lower-case letters and a digit.

</details>

<details>
<summary><strong>Frequently asked questions</strong></summary>

**The backend reports a production configuration error:** the code default for `APP_ENV` is `production`. Set `APP_ENV=development` explicitly for local development and make sure `backend/.env` exists.

**The Mini Program cannot reach the local API:** WeChat DevTools can reach `http://localhost:8000/api/v1`. A physical device cannot use `localhost`; use a LAN address reachable by the phone, an HTTPS test domain, or the production domain, and configure the approved WeChat request domain.

**The Admin console returns 401 or 403:** check the administrator session, access-token expiry, refresh success, current role permissions, `NEXT_PUBLIC_ADMIN_API_BASE_URL`, and whether the configured origins match the actual browser origin.

**Guest requests return 401, 403, or 429:** invalid credentials return 401 directly and are not downgraded to a guest session. Guest practice is rate-limited by client IP and returns 429 when the limit is exceeded. Guest credentials can only call `/api/v1/guest/practice/*` and cannot submit a formal practice session.

**OCR is not working:** check `OCR_ENABLED`, `OCR_EXECUTION_BACKEND`, `OCR_REMOTE_URL`, the token, network access, HTTPS policy, and deployment profile. GPU OCR is not allowed under `cloud_api`; local GPU OCR is usually served by a Windows PaddleX HTTP service.

</details>

<a id="question-bank"></a>
## Question Bank & Data

`sql/` provides PostgreSQL initialization data for self-hosting, covering 2009–2027 CS 408 past-exam multiple-choice questions and companion practice sets. It is intended for preparing or completing a controlled question bank and is not part of the default SQLite development database.

| File | Contents |
| --- | --- |
| [`sql/schema.sql`](sql/schema.sql) | Tables, constraints, indexes, and pgvector structures; no business rows |
| [`sql/questions_formulas_data.sql`](sql/questions_formulas_data.sql) | Questions, versions, knowledge-point links, and formula data; no question embeddings |
| [`sql/question_embeddings_data.sql`](sql/question_embeddings_data.sql) | Question embeddings and related sequence values |

### Import Prerequisites

- The target database must be PostgreSQL 15 + pgvector. **It cannot be imported into SQLite.**
- `sql/` is not a standalone full-database backup. Base data such as `subjects`, knowledge points/syllabus, and `admin_ai_model_configs` is not included; prepare it from a trusted backup, an existing environment, or a controlled initialization process.
- Question images and formula graphs are separate media assets under `static/question-assets/`, `static/formulas/`, or production object storage/named volumes. The SQL files restore database rows, not binary files.
- Rehearse in a database isolated from production, then validate foreign keys, question counts, embedding counts, and page rendering before using the result in production.

On an isolated PostgreSQL 15 + pgvector instance, use this order (never run it against the existing production database):

```bash
export PGHOST=your-db-host
export PGPORT=5432
export PGUSER=your-db-user
export PGDATABASE=postgraduate

# 1. Create the compatible schema
psql -X -v ON_ERROR_STOP=1 -f sql/schema.sql

# 2. Prepare subjects, knowledge points/syllabus, admin_ai_model_configs, and other base data

# 3. Import questions, formulas, and question embeddings
psql -X -v ON_ERROR_STOP=1 -f sql/questions_formulas_data.sql
psql -X -v ON_ERROR_STOP=1 -f sql/question_embeddings_data.sql
```

`schema.sql` should only be applied to an empty database. Do not apply it repeatedly to an existing database or run it against production without a verified backup. See [`sql/README.md`](sql/README.md) for the exact table scope, circular foreign keys, and restore limitations.

### Import Permissions

- OCR/AI, text, and batch-image imports are admin-only. Results enter the `question_imports` staging area and require human review before they enter the published question bank.
- CSV is currently an admin-only direct-import exception and bypasses the staging review. If a deployment requires human review for every import, add a review gate or disable the CSV entry in operations before enabling it.
- Ordinary users have no self-service import entry and cannot call the Admin import APIs directly.

**Usage scope and disclaimer**

The bundled question bank is provided for personal study and noncommercial research only. Commercial redistribution is prohibited. Past-exam questions, images, and explanations may carry third-party rights; contact the author for verification and removal if you believe your rights are infringed.

<a id="configuration"></a>
## Configuration

Backend and deployment variables are defined in [`backend/.env.example`](backend/.env.example) and [`deploy/.env.example`](deploy/.env.example). Frontend proxy and build variables are defined in [`admin-frontend/.env.example`](admin-frontend/.env.example).

| Variable | Description |
| --- | --- |
| `APP_ENV` | `development` / `production`; the code default is `production` |
| `APP_SECRET` | Application and JWT base secret; replace it with a strong random value in production |
| `PROCESS_ROLE` | `web` / `worker` / `scheduler` / `all`; `all` is development-only |
| `DATABASE_URL` | Async database URL; SQLite for development, PostgreSQL for production |
| `REDIS_URL` | Redis URL; caching and full asynchronous task support depend on it |
| `USER_WEB_BASE_URL` | Exact origin of the Web learner |
| `ADMIN_WEB_BASE_URL` | Exact origin of the Admin console |
| `AI_CONFIG_ENCRYPT_KEY` | Fernet key used to encrypt model credentials; required in production |

Production also requires `DEPLOYMENT_PROFILE=cloud_api`, `CORS_ORIGINS`, and `PUBLIC_BASE_URL`. Deployment, identity, and AI/OCR options are folded below.

<details>
<summary><strong>Deployment, identity, AI/OCR, vector, and frontend build settings</strong></summary>

**Deployment and frontend**

| Variable | Description |
| --- | --- |
| `DEPLOYMENT_PROFILE` | `local_import` / `cloud_api`; production must use `cloud_api` |
| `LOCAL_ASYNC_RUNTIME_ENABLED` | Explicitly enables worker/scheduler work in a local combined process |
| `ALLOWED_HOSTS` | Host header allowlist |
| `CORS_ORIGINS` | Browser origin allowlist for the Web learner and Admin console |
| `PUBLIC_BASE_URL` | Public service URL used for image and static-resource URLs |
| `NEXT_PUBLIC_USER_WEB_BASE_URL` | Build-time Web learner origin |
| `NEXT_PUBLIC_ADMIN_WEB_BASE_URL` | Build-time Admin origin |

**Authentication and identity**

| Variable | Description |
| --- | --- |
| `AUTH_EMAIL_ENABLED` | Enables email verification-code sign-in |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USERNAME` / `SMTP_PASSWORD` | SMTP mail transport |
| `SMTP_FROM_EMAIL` / `SMTP_FROM_NAME` | Sender address and display name |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth application credentials |
| `GITHUB_OAUTH_CALLBACK_URL` | GitHub callback on the Web learner origin |
| `USER_MINI_BINDING_ENABLED` | Master switch for Web-initiated Mini Program account linking |
| `USER_MINI_BINDING_CLIENT_READY` | Safety switch indicating the Mini Program client supports confirmation |
| `WECHAT_APP_ID` / `WECHAT_APP_SECRET` | WeChat credentials for Mini Program login and account linking |
| `WECHAT_WEB_ENABLED` | Enables WeChat Web login; independent of Mini Program account linking |

**AI, OCR, and vectors**

| Variable | Description |
| --- | --- |
| `AI_TIMEOUT` | AI request timeout; code default is 150 seconds and the production environment can override it |
| `AI_DAILY_TOKEN_LIMIT` | Daily token budget; code default is 50000 |
| `AI_MAX_CONCURRENCY` | Shared AI concurrency cap; code default is 3 |
| `AI_USER_RPM_LIMIT` | Per-user RPM limit; code default is 12 |
| `OCR_ENABLED` | OCR master switch; disabled by default |
| `OCR_EXECUTION_BACKEND` | `paddlex_http` / `local_process` / `disabled`; production permits the HTTP mode or `disabled` |
| `OCR_REMOTE_URL` / `OCR_REMOTE_TOKEN` | Remote OCR URL and token; HTTPS is required when enabled in production |
| `OCR_USE_GPU` | May be enabled in a suitable local environment; must be `false` for `cloud_api` / production |
| `VECTOR_ENABLED` / `VECTOR_MODE` | Environment defaults for vector retrieval; encrypted Admin settings take precedence |

AI model credentials are stored in `admin_ai_model_configs`, managed through the Admin API, and encrypted with `AI_CONFIG_ENCRYPT_KEY`. They are not read from environment variables.

</details>

<a id="api-and-database"></a>
## API & Database

### API

| API | Prefix | Scope |
| --- | --- | --- |
| Public API | `/api/v1` | User authentication, practice, mistakes, review, statistics, knowledge, formulas, exams, and exports |
| Admin API | `/api/admin/v1` | Questions, import review, formulas, exams, users, RBAC, AI/OCR/vector settings, audit, tasks, and system health |
| Health checks | `/health`, `/health/live`, `/health/ready` | Root liveness/readiness probes; `/api/v1/health` provides a versioned health check |

The Public API is not entirely anonymous: authentication, practice, export, and import flows each have their own permission boundaries. RAG routes are mounted only in non-restricted deployment profiles and are unavailable under `cloud_api`.

The running OpenAPI document is the source of truth for the API contract. Development exposes `/docs` and `/openapi.json`; production disables public docs and internal probe details by default.

### Database & Migrations

Local development uses SQLite:

```env
APP_ENV=development
DATABASE_URL=sqlite+aiosqlite:///./postgraduate.db
```

Production uses PostgreSQL and Redis:

```env
APP_ENV=production
DEPLOYMENT_PROFILE=cloud_api
DATABASE_URL=postgresql+asyncpg://USER:<db-password>@HOST:5432/postgraduate
REDIS_URL=redis://HOST:6379/0
```

Production schema changes go through Alembic; local development startup still creates tables and applies compatibility repairs. Common commands:

```bash
cd backend
alembic upgrade head
alembic current
alembic heads
```

Core data domains include users and refresh tokens, questions and versions, practice and mistakes, review scheduling, 408 exam papers, formula cards, knowledge points/syllabus, AI configuration and usage, export tasks, and the asynchronous outbox. `question_embeddings` stores 1024-dimensional vectors in pgvector.

<a id="testing-and-ci"></a>
## Testing & CI

| Workflow | Trigger | Coverage |
| --- | --- | --- |
| **CI** | Push / PR to `main` | Python syntax, lint, security and architecture checks, fixed regressions, build/migration checks, and K3s tooling validation |
| **Reliability Gate** | Push / PR to `main` when matching paths change | PostgreSQL/pgvector, Redis, Alembic, integration and contract tests, frontend build, and Mini Program regressions |
| **Publish Container Images** | Release published, manual, or reused by Deploy | Builds and publishes backend and Web/Admin images |
| **Deploy** | Manual dispatch on `main` with a release tag | Runs tests, builds, and deploys to single-node K3s |

### Backend

```bash
cd backend
python -m compileall -q app
ruff check app/ --ignore I001,F401,N818
python -m pytest tests/ -q
```

Common focused regressions:

```bash
cd backend
.venv/bin/python -m pytest tests/quality_gate -q
.venv/bin/python -m pytest tests/ocr_pipeline/test_ocr_request.py -q
```

Some cases in the full pytest suite require PostgreSQL, Redis, external OCR, or a GPU. A local failure is not automatically a code defect; use [`pytest.ini`](backend/pytest.ini) and the test markers to select the required environment.

### Web / Admin

```bash
cd admin-frontend
npm run check
```

`check` runs typecheck, lint, test, and build in sequence.

### WeChat Mini Program

The Mini Program has no unified npm test alias. Run the relevant standalone Node tests:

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

After changing pages or rendering logic, also compile in WeChat DevTools and validate in the simulator and on a real device.

<details>
<summary><strong>Maintainer quality gates and data synchronization</strong></summary>

- The Ruff correctness gate and the fixed test manifest are blocking; MyPy, Bandit, and pip-audit are advisory in the current CI.
- Cross-environment synchronization must match records by `sync_uuid`. Numeric IDs have diverged between local and production databases, so never update production rows by numeric ID.

</details>

<a id="deployment"></a>
## Deployment & Security

### Services and configuration

Production migrated on 2026-12-27 to single-node K3s (one server / SQLite with embedded containerd). See [`deploy/k3s/`](deploy/k3s/README.md) and the [migration runbook](docs/operations/k3s-single-node-migration.md). The legacy Compose deploy entrypoint is blocked by the `deploy/k3s/.generated/ACTIVE` marker, and the old Docker/containerd runtime data was removed from the host on 2027-01-02; rollback now uses retained K3s image releases (see [DEPLOY_CHANGELOG](docs/project/DEPLOY_CHANGELOG.md)). Production services are:

| Service | Responsibility |
| --- | --- |
| `app` | FastAPI web process |
| `worker` | Redis task consumer, reaper, pipeline dispatcher, and AI prewarming |
| `scheduler` | Scheduled jobs, cleanup, outbox dispatch, notification/email delivery, recommendation metrics, health monitoring, and exports |
| `admin` | Admin console Next.js service |
| `web` | Web learner Next.js service |
| `nginx` | TLS, host routing, and reverse proxy |
| `postgres` | PostgreSQL 15 + pgvector |
| `redis` | Redis 7 cache and queue |
| `memograd-backup` | systemd daily backup of PostgreSQL, Redis, files, certificates, K3s state, and restore keys |

Production must at least configure `APP_ENV=production`, `DEPLOYMENT_PROFILE=cloud_api`, `PRODUCTION_DOMAIN`, `PRODUCTION_CERT_NAME`, `HEALTH_HOST`, `AI_CONFIG_ENCRYPT_KEY`, `PUBLIC_BASE_URL`, the learner/Admin origins, and WeChat credentials. When OCR is enabled, use a remote HTTPS service and keep `OCR_USE_GPU=false`.

### Deployment flow

On the production host:

```bash
sudo bash deploy/k3s/ops.sh status
sudo bash deploy/k3s/ops.sh health https://api.xzshub.top
sudo systemctl list-timers memograd-backup.timer certbot-renew.timer
```

Releases are built in CI as immutable digest images. The `Deploy` workflow uploads only `request.json`, `backend.oci.tar`, `frontend.oci.tar`, and `release.py` to `<deploy-root>/deploy/k3s/.generated/actions-<run_id>-<attempt>/`. On the host, `release.py` pauses maintenance timers, stops the edge and writers, creates a backup, imports the images, rolls out the candidate with Recreate, verifies readiness, and restores the edge. It never rsyncs the repository root or copies source trees.

Only reviewed configuration or Schema changes require a new rendered release and an explicit migration Job. Normal image releases do not run database migrations. Do not apply the initial zero-replica bundle to a live namespace without review. The legacy Compose deploy script is blocked by `deploy/k3s/.generated/ACTIVE`; the old Docker/containerd runtime data was removed from the host on 2027-01-02, so the old Compose runtime is no longer available for rollback and rollback relies on retained K3s image releases (see [DEPLOY_CHANGELOG](docs/project/DEPLOY_CHANGELOG.md)). Before any rollback, stop new writers and verify data consistency according to the [migration runbook](docs/operations/k3s-single-node-migration.md).

**Production directory sync boundary.** Keep `<deploy-root>` limited to the runtime layout:

```text
<deploy-root>/
├── backend/.env                 # server-managed
├── cert/                        # server-managed TLS files
├── certbot/                     # ACME webroot
├── deploy/                      # K3s tooling, release state, rollback Compose and Nginx template
├── scripts/postgres_backup.py   # legacy rollback backup image dependency
├── logs/                        # legacy backup service log directory
└── .docker/                     # legacy backup service config directory
```

Never run `rsync -az ./ <production-host>:<deploy-root>/` or a root sync with `--delete`. Do not copy `backend/`, `admin-frontend/`, `miniprogram/`, `sql/`, `static/`, `assets/`, `docs/`, `tests/`, `tasks/`, `tools/`, `utils/`, local caches, `.codebase-memory`, `.admin-runtime-*`, or old backups to the host. `.deployignore` is an rsync allowlist for reviewed manual tooling syncs; only `deploy/` and `scripts/postgres_backup.py` may pass. Server-managed `.env` files, certificates, `deploy/k3s/.generated/`, and `<backup-dir>` must not be overwritten by a sync.

### Security boundaries

- Ordinary users and administrators use separate JWT domains. Admin operations are protected by RBAC and audit.
- AI model credentials are encrypted in the database and are not written to logs, images, or public configuration.
- Do not commit real `.env` files, tokens, passwords, private keys, certificates, databases, backups, or user data. Do not use `docker compose down` or remove named volumes in routine production operations.
- Report security issues privately through the process in [`SECURITY.md`](SECURITY.md). Do not disclose actionable details in a public issue.

<a id="roadmap-and-contributing"></a>
## Roadmap & Contributing

### Roadmap

MemoGrad is evolving from a complete study loop into a more stable, easier-to-self-host, and easier-to-maintain open-source project:

- [x] 2009–2027 CS 408 past-exam multiple-choice questions and companion practice sets
- [x] WeChat Mini Program, Web learner, and Admin console in one product
- [x] Mistakes, versioned spaced review (new schedules default to `retention_v2`; legacy schedules keep SM-2 compatibility), formula recall, knowledge graph, and study reports
- [x] OCR/AI imports, human review, RBAC, audit, and asynchronous jobs
- [x] PostgreSQL + pgvector, Redis, Nginx, and single-node K3s self-hosting
- [ ] Complete the full-stack compatibility refactor and real-environment acceptance
- [ ] Strengthen links among questions, knowledge points, syllabus, and formulas
- [ ] Improve cross-surface consistency, accessibility, and mobile experience
- [ ] Expand backup/recovery, upgrade-migration, and community documentation

Checked items indicate current direction, not release commitments. The concrete scope is determined by merged code and Issue/PR discussions.

### Contributing

Bug reports, documentation fixes, and focused code PRs are welcome:

- Include reproduction steps, environment, expected behavior, and actual behavior in issues. Redact logs, screenshots, and configuration first.
- Keep each PR focused, describe the scope, and run the tests or checks related to the change.
- Open an issue before changing AI/OCR, import review, permissions, database migrations, or production deployment, because those boundaries are high risk.
- Never submit real user data, production credentials, keys, certificates, or database backups.
- Report security issues privately through [`SECURITY.md`](SECURITY.md), not in a public issue.

If MemoGrad helps your CS 408 study or self-hosting work, consider giving the project a star. Issues about documentation, question-bank governance, and cross-surface experience are also welcome.

<a id="frog-easter-eggs"></a>
## A Little Break with the Frog

Take a short break between exercises. This silent recording shows two real interactive Easter eggs on the `/welcome` page.

<details>
<summary><strong>Take a peek: a belly laugh and a running tumble</strong></summary>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/frog-easter-eggs-poster.webp" />
    <source type="image/webp" srcset="assets/frog-easter-eggs.webp" />
    <img src="assets/frog-easter-eggs.gif" alt="Frog Easter eggs: a belly laugh on the desk, then a tumble and recovery on the running track" width="100%" />
  </picture>
</p>

- **Make it laugh:** quickly click the frog twice in scene 2, “专项练习” (topic exercises).
- **Watch it tumble:** quickly click the frog twice in scene 3, “错题复盘” (mistake review), and watch it get back on its feet.

[Try it yourself on the welcome page →](https://xzshub.top/welcome)

</details>

<a id="docs-and-license"></a>
## Docs & License

### Docs

| Document | Purpose |
| --- | --- |
| [`docs/project/PROJECT_RULES.md`](docs/project/PROJECT_RULES.md) | Long-term project rules and scope boundaries |
| [`docs/auth/multi-identity-auth.md`](docs/auth/multi-identity-auth.md) | Multiple identities, Web sessions, and account linking |
| [`docs/auth/user-mini-binding_2026-11-29.md`](docs/auth/user-mini-binding_2026-11-29.md) | Web and Mini Program account unification |
| [`sql/README.md`](sql/README.md) | PostgreSQL data files, restore order, and limitations |
| [`SECURITY.md`](SECURITY.md) | Security reporting process |

### License

This project is released under [PolyForm Noncommercial 1.0.0](LICENSE). Personal study, research, experimentation, testing, and other permitted noncommercial uses are allowed. Commercial deployment, commercial product integration, paid services, and commercial redistribution are not licensed. When redistributing, include the license text or URL and preserve any `Required Notice`.

The bundled question bank is provided for personal study and noncommercial research only. Commercial redistribution is prohibited. Past-exam questions, images, and explanations may carry separate rights; contact the author for verification and removal if you believe your rights are infringed.

Copyright © 2027 [ly9098-prog](https://github.com/ly9098-prog).

<div align="center">
  <sub>MemoGrad · A practice, review, and question-governance platform for the CS 408 exam</sub>
</div>
