<p align="center">
  <a href="https://github.com/ly9098-prog/MemoGrad/actions/workflows/ci.yml"><img src="https://github.com/ly9098-prog/MemoGrad/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/ly9098-prog/MemoGrad/actions/workflows/reliability.yml"><img src="https://github.com/ly9098-prog/MemoGrad/actions/workflows/reliability.yml/badge.svg?branch=main" alt="Reliability Gate" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-informational" alt="License" /></a>
  <a href="https://github.com/ly9098-prog/MemoGrad"><img src="https://img.shields.io/badge/GitHub-MemoGrad-181717?logo=github&logoColor=white" alt="GitHub" /></a>
</p>

<h1 align="center">MemoGrad</h1>

<p align="center"><strong>An intelligent practice and study platform for the CS 408 exam</strong></p>

<p align="center">
  CS 408 question bank with 2009–2026 past-exam coverage · WeChat Mini Program + Web + Admin + FastAPI
</p>

<p align="center">
  A complete loop from practice to mistakes, spaced review, and mastery insight. AI/OCR accelerates authoring, while OCR/AI, text, and image imports still require human review. Self-host with Docker Compose.
</p>

<p align="center">
  <a href="./README.md">简体中文</a>
  <span>·</span>
  <a href="./README.en-US.md">English</a>
</p>

<a id="contents"></a>
## Contents

- [Why MemoGrad](#why-memograd)
- [Preview](#preview)
- [Product Surfaces](#product-surfaces)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Repository Layout](#repository-layout)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [API Overview](#api-overview)
- [Data and Migrations](#data-and-migrations)
- [Testing and CI](#testing-and-ci)
- [Deployment](#deployment)
- [Security](#security)
- [FAQ](#faq)
- [Docs and License](#docs-and-license)

## Why MemoGrad

- **408-first content.** The 2026-12-02 production snapshot contains 4,800 question records, including 720 past-exam multiple-choice questions from 2009–2026 across data structures, computer organization, operating systems, and computer networks.
- **Four surfaces, one study account.** The WeChat Mini Program handles study on the go and the 408 exam flow, the Web app covers the dashboard, practice, mistakes, and knowledge browsing, the Admin console governs content, and FastAPI provides the shared API.
- **A real learning loop.** Practice, mistakes, spaced review, mastery state, weak knowledge points, study reports, and the next practice session are connected rather than presented as separate features.
- **Governed content, self-hosted deployment.** Question versions, human review, OCR/AI ingestion, formula cards, knowledge graphs, RBAC, audit, and async jobs are already part of the system. PostgreSQL + pgvector, Redis, Nginx, and Docker Compose make it deployable on your own infrastructure.

<a id="preview"></a>
## Preview

<p align="center">
  <img src="assets/miniprogram-preview.webp" alt="MemoGrad Mini Program preview: learning home, 408 practice question, choice-paper library, and practice report" width="100%" />
</p>

<p align="center">
  <sub>WeChat Mini Program · Learning home, 408 practice, choice-paper library, and practice report (sample data)</sub>
</p>

<p align="center">
  <img src="assets/admin-dashboard.webp" alt="MemoGrad admin dashboard with operations trends, review queues, annual question heatmap, AI usage overview, and system health" width="100%" />
</p>

<p align="center">
  <sub>Admin workspace · Question operations, review queues, annual activity, AI usage, and system health (sample data)</sub>
</p>

<p align="center">
  <img src="assets/qr_code.jpg" alt="MemoGrad Mini Program QR code" width="140" />
</p>

<p align="center">
  <sub>Scan to open the Mini Program</sub>
</p>

<a id="product-surfaces"></a>
## Product Surfaces

> “Live” refers to the deployed product surface. The current HEAD may include newer Mini Program or frontend changes that have not yet been released.

### WeChat Mini Program

- WeChat one-click login; guests can browse public formulas and subjects and try 5/10/20/30 questions, with local drafts and results kept for 24 hours.
- Practice, wrong-answer book, today’s review, mastery state, study plans, study reports, and learning paths.
- 408 multiple-choice papers, formula library and reader, function graphs, knowledge graph, Pomodoro, and PDF/Word export, with Word availability gated by deployment.
- AI teacher, mistake diagnosis, and learning suggestions; core practice does not depend on AI availability.

### Web Learning

Web and Admin share the `admin-frontend/` codebase but run as separate services with separate identity domains in production. The Web app supports password, email OTP, GitHub OAuth, and WeChat Web login when enabled; Admin supports administrator password and verified-email OTP only.

- `/dashboard`: learning workbench, trends, subject performance, weak knowledge points, review risk, recent practice, and mistakes.
- `/practice`: random, sequential, and smart practice, knowledge-point focus, and wrong-question redo.
- `/mistakes`: mistake statistics, filters, detail view, batch mastery, redo, and deployment-gated PDF/Word export.
- `/formulas`, `/questions`, `/knowledge-graph`: read-only access to published formula cards, the question bank, and the knowledge graph.
- `/account/*`: account overview, sign-in identities, email/GitHub management, and WeChat Mini Program account linking.

The 408 paper flow, the dedicated today’s-review page, Pomodoro, and AI diagnosis remain Mini Program-first; the Web mistake book includes a due-question queue.

### Admin Console

- Question operations: versions, publication, options and images, 408 papers, tags, and knowledge links.
- Content ingestion: incremental authoring is available only to administrators in the Admin console; ordinary users have no self-service import entry. OCR/AI, text, and batch-image jobs enter the import staging area for human review. CSV is a permission-protected direct-import exception and currently bypasses that staging review.
- Knowledge governance: formula cards, categories, versions, function graphs, syllabus, knowledge graph, and quality reports.
- Platform management: users and RBAC, recommendation experiments, AI/OCR/vector settings, audit logs, task queues, and system health.

### Backend

- Public and Admin API layers with isolated JWT domains.
- FastAPI + SQLAlchemy 2.0 Async ORM + Alembic; SQLite for development and PostgreSQL for production.
- Redis cache and durable task queue; `web`, `worker`, and `scheduler` can be deployed separately.
- OCR ingestion, a unified AI gateway, pgvector retrieval, export jobs, audit, and health checks.

<a id="architecture"></a>
## Architecture

<p align="center">
  <img src="assets/architecture.en.svg?v=20261113" alt="MemoGrad system architecture" width="100%" />
</p>

Browsers access Web/Admin, and the Mini Program uses the same FastAPI backend. Nginx handles TLS and host routing; PostgreSQL/pgvector stores business data and vectors; Redis carries cache and asynchronous queues.

The backend role is controlled by `PROCESS_ROLE`:

| Role | Responsibility |
| --- | --- |
| `web` | HTTP API, authentication, business APIs, OCR gateway |
| `worker` | Async tasks, pipeline dispatcher, AI prewarm, reaper |
| `scheduler` | Scheduled jobs, cleanup, reminders, export processing |
| `all` | Single-process integration mode, development only |

For local development, run Web and Admin on ports `3000` and `3002` respectively. In production, Compose runs separate `web` and `admin` services behind Nginx host routing. There is no separate `web-frontend/` directory.

<a id="tech-stack"></a>
## Tech Stack

| Layer | Stack and version |
| --- | --- |
| Runtime | Python 3.11+; Node.js 20.19+ or 22.13+, with 22 LTS recommended; the production image uses Node 22; CI covers Node 20.x |
| Backend | FastAPI 0.165, SQLAlchemy 2.0 Async, Alembic, Pydantic Settings |
| Web / Admin | Next.js 16.4.6, React 19.3.1, TypeScript 5, Tailwind CSS 4, TanStack Query/Table, Zustand |
| Mini Program | Native WeChat Mini Program framework |
| Data | SQLite in development; PostgreSQL 15 + pgvector in production |
| Cache and queue | Redis 7 |
| Delivery | Docker Compose, Nginx 1.25, GitHub Actions |

<a id="repository-layout"></a>
## Repository Layout

```text
.
├── backend/                  # FastAPI, public/admin APIs, OCR/AI, migrations, tests
├── admin-frontend/           # Next.js: Web learning app + Admin console
├── miniprogram/              # Mini Program main package and study/exam/formula/export subpackages
├── deploy/                   # Compose, Nginx, systemd, deployment and backup scripts
├── sql/
│   ├── schema.sql            # Tables, constraints, indexes, and pgvector/HNSW schema
│   ├── questions_formulas_data.sql  # Question/formula data without embeddings
│   ├── question_embeddings_data.sql # Question embeddings and sequence data
│   └── README.md             # Export, restore order, and data-boundary notes
├── docs/                     # Architecture, auth, frontend, deployment, and audit docs
├── scripts/                  # Root-level import, audit, OCR, and data tools
└── tests/                    # Repository-level and OCR regression tests
```

`sql/` is a 2026-12-02 production snapshot exported from PostgreSQL 15.18 with pgvector 0.8.6. It provides initialization data covering 2009–2026 CS 408 past-exam multiple-choice questions plus companion practice questions, including 4,800 question records, question/formula data, and 4,797 question embeddings. It is a plain-text PostgreSQL `pg_dump`; it cannot be imported into the default SQLite database. It is not a self-contained full-database restore package: base rows such as `subjects`, knowledge points/syllabus, and `admin_ai_model_configs` are not in the data files and must come from a trusted backup or an existing environment.

`admin-frontend/` serves both the Web learning experience and the Admin console. V1 does not split a separate `web-frontend/`; the two sites are isolated by host, cookies, and deployment services.

<a id="quick-start"></a>
## Quick Start

### Requirements

| Component | Version | Purpose |
| --- | --- | --- |
| Python | 3.11+ | Backend, migrations, and tests |
| Node.js | 20.19+ or 22.13+; 22 LTS recommended; CI uses 20.x | Web, Admin, and frontend tooling |
| PostgreSQL | 15 + pgvector | Production data and vector search |
| Redis | 7 | Cache, task queue, and background jobs |
| WeChat Developer Tools | Latest | Mini Program build, preview, and device testing |
| Docker | Optional | Full deployment and integration environment |

### Backend

```bash
cp backend/.env.example backend/.env
./run.sh
```

`run.sh` defaults to SQLite and starts `http://localhost:8000`. To run worker/scheduler in the same local process, enable it explicitly:

```bash
LOCAL_ASYNC_RUNTIME_ENABLED=true ./run.sh
```

Manual start:

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Install `pip install -r requirements-ocr.txt` only when local OCR is needed. Health check:

```bash
curl http://localhost:8000/health
```

<a id="initialize-postgres-from-sql"></a>
<details>
<summary><strong>Initialize the PostgreSQL question bank from sql/</strong></summary>

The default SQLite database only creates an empty schema and does not contain the `sql/` question bank. To load the 2009–2026 CS 408 past-exam multiple-choice questions and companion practice questions, create a PostgreSQL 15 + pgvector database and ensure the executing role can create the `vector` extension. Do not import these dumps into SQLite or overwrite an existing production database.

```bash
# Create the target database first; replace these connection values
export PGHOST=your-db-host
export PGPORT=5432
export PGUSER=your-db-user
export PGDATABASE=postgraduate
read -rsp 'PostgreSQL password: ' PGPASSWORD; export PGPASSWORD

psql -X -v ON_ERROR_STOP=1 -f sql/schema.sql
# Prepare referenced base rows such as subjects, knowledge points/syllabus, and admin_ai_model_configs first
psql -X -v ON_ERROR_STOP=1 -f sql/questions_formulas_data.sql
psql -X -v ON_ERROR_STOP=1 -f sql/question_embeddings_data.sql

unset PGPASSWORD
```

`schema.sql` is a production schema snapshot, while `alembic upgrade head` is the day-to-day application migration path; do not apply both to the same existing database. The data files use `ON CONFLICT DO NOTHING`, but questions and embeddings still require referenced base rows in the target database. `formula_categories` and `formula_import_jobs` have a circular foreign key; if necessary, temporarily disable triggers only in an isolated restore database, then restore constraints and validate foreign keys and row counts. See [`sql/README.md`](sql/README.md) for details.

</details>

### Admin Console

```bash
./run-admin-linux.sh
```

Or start manually:

```bash
cd admin-frontend
npm ci
cp .env.example .env.local
npm run dev
```

The default URL is `http://localhost:3002`. With manual startup, `.env.example` uses the same-origin `/api/admin/v1`, and the Next.js development server proxies it to `ADMIN_API_ORIGIN` (default `http://localhost:8000`).

Before using either startup path, add the two-site host detection variables to `admin-frontend/.env.local`:

```env
NEXT_PUBLIC_USER_WEB_BASE_URL=http://localhost:3000
NEXT_PUBLIC_ADMIN_WEB_BASE_URL=http://localhost:3002
```

### Web Learning

The Web app reuses the same project. Start another development process:

```bash
cd admin-frontend
npx next dev --port 3000
```

Open `http://localhost:3000` for `/dashboard`, `/practice`, `/mistakes`, `/formulas`, `/questions`, `/knowledge-graph`, and `/account/*`. Local backend defaults are `USER_WEB_BASE_URL=http://localhost:3000` and `ADMIN_WEB_BASE_URL=http://localhost:3002`. Without the two `NEXT_PUBLIC_*` variables above, an unauthenticated visit to `/dashboard` goes to `/login` instead of `/account/login`.

### WeChat Mini Program

```bash
cd miniprogram
npm install
```

Open `miniprogram/` in WeChat Developer Tools. Keep `LOCAL_DEBUG = true` in `config.js` for local development and set it to `false` before release. Replace `appid` in the project configuration and set `WECHAT_APP_ID` / `WECHAT_APP_SECRET` on the backend.

<details>
<summary><strong>Local frontend origins and GitHub OAuth</strong></summary>

`USER_WEB_BASE_URL` and `ADMIN_WEB_BASE_URL` must exactly match the browser origin; otherwise login and identity-binding endpoints return 403.

- Web app: `http://localhost:3000`
- Admin console: `http://localhost:3002`
- GitHub callback: same-origin `/api/v1/auth/github/callback` on the Web app

Production serves both sites from the same codebase with separate hosts and host-only cookies. After changing a port or domain, update the backend variables, frontend build variables, GitHub OAuth callback, and the Mini Program domain allowlist together.

</details>

<details>
<summary><strong>Linking Web and WeChat Mini Program accounts</strong></summary>

Users sign in to the Mini Program with WeChat. On the Web “Login & Security” page they generate a six-digit one-time linking code valid for five minutes (legacy ten-digit codes are also accepted), then enter and confirm it in their own Mini Program.

The Mini Program account becomes the primary account. Web sign-in methods and safe learning records are merged into it. Conflicting or unknown data aborts the whole operation; there is no silent merge by email and no overwrite of existing records. Old sessions are revoked after success.

The flow requires both `USER_MINI_BINDING_ENABLED` and `USER_MINI_BINDING_CLIENT_READY`, plus valid WeChat App credentials. It is disabled by default and does not depend on WeChat website OAuth.

</details>

<details>
<summary><strong>Local development accounts</strong></summary>

Local development initializes an administrator:

| Field | Value |
| --- | --- |
| Username | `admin` |
| Password | `admin` |

It also provides a learner account for Web integration:

| Field | Value |
| --- | --- |
| Username | `user` |
| Password | `user` |

Run `python scripts/seed_local_test_user.py` under `backend/` to create or verify the learner account. Both accounts are development-only. Production must replace the administrator password and follow the minimum 12-character rule with uppercase, lowercase, and digits.

</details>

<a id="configuration"></a>
## Configuration

Use `backend/.env.example` and `deploy/.env.example` for backend/deployment settings. `admin-frontend/.env.example` covers the basic development proxy; the most frequently changed settings are below.

### Core

| Variable | Purpose |
| --- | --- |
| `APP_ENV` | `development` / `production`; code default is `production` |
| `APP_SECRET` | Application/JWT base secret; replace it in production |
| `PROCESS_ROLE` | `web` / `worker` / `scheduler` / `all`; `all` is development-only |
| `LOCAL_ASYNC_RUNTIME_ENABLED` | Explicitly enables worker/scheduler in the local `all` role |
| `DATABASE_URL` | Async database URL; SQLite in development, PostgreSQL in production |
| `REDIS_URL` | Redis URL; required for the full async task system |
| `DEPLOYMENT_PROFILE` | `local_import` / `cloud_api`; production must use `cloud_api` |
| `ALLOWED_HOSTS` | Allowed Host values |
| `CORS_ORIGINS` | Browser origins for Web and Admin |
| `USER_WEB_BASE_URL` | Exact Web origin |
| `ADMIN_WEB_BASE_URL` | Exact Admin origin |
| `NEXT_PUBLIC_USER_WEB_BASE_URL` | Web origin injected at frontend build time |
| `NEXT_PUBLIC_ADMIN_WEB_BASE_URL` | Admin origin injected at frontend build time |
| `PUBLIC_BASE_URL` | Public service URL used for assets and static URLs |

### Sign-in and Identity

| Variable | Purpose |
| --- | --- |
| `AUTH_EMAIL_ENABLED` | Enables email OTP sign-in |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USERNAME` / `SMTP_PASSWORD` | SMTP delivery settings |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth application credentials |
| `GITHUB_OAUTH_CALLBACK_URL` | Same-origin GitHub callback on the Web app |
| `USER_MINI_BINDING_ENABLED` | Master switch for Web-initiated Mini Program account linking |
| `USER_MINI_BINDING_CLIENT_READY` | Guard that confirms the Mini Program client supports linking |
| `WECHAT_APP_ID` / `WECHAT_APP_SECRET` | Credentials for Mini Program login and account linking |
| `WECHAT_WEB_ENABLED` | Enables WeChat Web login; independent of Mini Program linking |

### AI, OCR, and Vectors

| Variable | Purpose |
| --- | --- |
| `AI_TIMEOUT` | AI timeout; code default is 150 seconds and production Compose may override it |
| `AI_DAILY_TOKEN_LIMIT` | Daily token budget; code default 50000 |
| `AI_MAX_CONCURRENCY` | Global AI concurrency; code default 3 |
| `AI_USER_RPM_LIMIT` | Per-user RPM; code default 12 |
| `AI_CONFIG_ENCRYPT_KEY` | Fernet key for encrypted model credentials; required in production |
| `OCR_ENABLED` | OCR master switch; disabled by default |
| `OCR_EXECUTION_BACKEND` | `paddlex_http` / `local_process` / `disabled`; production allows only `paddlex_http` or `disabled` |
| `OCR_REMOTE_URL` / `OCR_REMOTE_TOKEN` | Remote OCR endpoint and token; HTTPS is required in production |
| `OCR_USE_GPU` | May be enabled locally; must be `false` for `cloud_api`/production |
| `VECTOR_ENABLED` / `VECTOR_MODE` | Environment fallback for vector search; Admin settings take precedence |

AI model credentials live in `admin_ai_model_configs`, are managed in the Admin console, and are encrypted with `AI_CONFIG_ENCRYPT_KEY`; do not put API keys in environment variables.

<a id="api-overview"></a>
## API Overview

| API | Prefix | Scope |
| --- | --- | --- |
| Public API | `/api/v1` | User authentication, practice, mistakes, review, stats, knowledge, formulas, exams, exports |
| Admin API | `/api/admin/v1` | Questions, import review, formulas, exams, users, RBAC, AI/OCR/vectors, audit, tasks, system health |
| Health | `/health`, `/health/live`, `/health/ready` | Root liveness/readiness probes; `/api/v1/health` is the versioned health check |

“Public API” does not mean every endpoint is anonymous: authentication, practice, exports, and imports have separate permission boundaries. RAG routes are mounted only in non-restricted deployment profiles and are unavailable under `cloud_api`.

The runtime OpenAPI schema is the source of truth for contracts. Development exposes `/docs` and `/openapi.json`; production disables public docs and internal probe details by default.

<a id="data-and-migrations"></a>
## Data and Migrations

Local development defaults to SQLite:

```env
APP_ENV=development
DATABASE_URL=sqlite+aiosqlite:///./postgraduate.db
```

Production uses PostgreSQL:

```env
APP_ENV=production
DEPLOYMENT_PROFILE=cloud_api
DATABASE_URL=postgresql+asyncpg://USER:<db-password>@HOST:5432/postgraduate
REDIS_URL=redis://HOST:6379/0
```

Apply schema changes through Alembic:

```bash
cd backend
alembic upgrade head
alembic current
alembic heads
```

Core domains include users and refresh tokens, questions and versions, practice and wrong answers, review scheduling, 408 papers, formula cards, knowledge points/syllabus, AI configuration and usage, export jobs, and the async outbox. `question_embeddings` stores 1024-dimensional pgvector embeddings with an HNSW index.

`sql/` initialization is PostgreSQL 15 + pgvector only and cannot be imported into SQLite. Complete restore sequence:

1. Run `schema.sql` in an empty PostgreSQL 15 + pgvector database; the executing role must be able to create the `vector` extension.
2. Prepare referenced base rows such as `subjects`, knowledge points/syllabus, and `admin_ai_model_configs` from a trusted backup or an existing environment.
3. Import `questions_formulas_data.sql`, then `question_embeddings_data.sql`.
4. Validate foreign keys, question counts, and embedding counts before starting the API; use Alembic to verify the application migration revision when needed.

`schema.sql` restores the production schema snapshot and does not replace day-to-day `alembic upgrade head`; do not apply the schema dump repeatedly to an existing database. Local SQLite startup only creates empty tables and does not populate the question bank from these PostgreSQL dumps. See [Quick Start](#initialize-postgres-from-sql) and [`sql/README.md`](sql/README.md) for commands and limitations.

Cross-environment synchronization must match on `sync_uuid`; local and production numeric IDs have diverged, so never update production rows by numeric ID.

Production schema and question snapshots are documented in [`sql/README.md`](sql/README.md).

<a id="testing-and-ci"></a>
## Testing and CI

| Workflow | Trigger | Coverage |
| --- | --- | --- |
| **CI** | push / PR to `main` | Python syntax, Ruff, MyPy/security scans, static architecture, regression, Docker build, migration cycle |
| **Reliability Gate** | all PRs; push to `main`/`master` | PostgreSQL + pgvector, Redis, Alembic, integration tests, OpenAPI, Admin build, Mini Program regressions |
| **Publish Container Images** | release published or manual | Publishes backend and Admin images |
| **Deploy** | manual | Runs tests, then updates the server over SSH |

MyPy, Bandit, and pip-audit are advisory in the current CI. The Ruff correctness gate and the fixed regression list remain blocking.

### Backend

```bash
cd backend
python -m compileall -q app
ruff check app/ --ignore I001,F401,N818
python -m pytest tests/ -q
```

Useful focused regressions:

```bash
cd backend
.venv/bin/python -m pytest tests/quality_gate -q
.venv/bin/python -m pytest tests/ocr_pipeline/test_ocr_request.py -q
```

Some tests in the full pytest suite require PostgreSQL, Redis, external OCR, or a GPU. A local failure does not automatically mean a code defect; use [`pytest.ini`](backend/pytest.ini) and the test markers.

### Web / Admin

```bash
cd admin-frontend
npm run check
```

`check` runs typecheck, lint, test, and build in sequence.

### WeChat Mini Program

The Mini Program has no unified npm test alias. Run the standalone Node tests relevant to the change:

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

After changing a page or rendering path, also compile in WeChat Developer Tools and verify in the simulator and on a real device.

<a id="deployment"></a>
## Deployment

The production entry point is [`deploy/docker-compose.prod.yml`](deploy/docker-compose.prod.yml):

| Service | Purpose |
| --- | --- |
| `app` | FastAPI web process |
| `worker` | Redis task consumer, pipeline dispatcher, AI prewarm |
| `scheduler` | Scheduled jobs, exports, cleanup |
| `admin` | Admin Next.js service |
| `web` | Web Next.js service |
| `nginx` | TLS, host routing, reverse proxy |
| `postgres` | PostgreSQL 15 + pgvector |
| `redis` | Redis 7 cache and queue |
| `backup` | PostgreSQL-only backup, run through the manual profile; Redis is handled by `deploy.sh backup` / `backup-redis` |

Production must set at least `APP_ENV=production`, `DEPLOYMENT_PROFILE=cloud_api`, `PRODUCTION_DOMAIN`, `PRODUCTION_CERT_NAME`, `HEALTH_HOST`, `AI_CONFIG_ENCRYPT_KEY`, `PUBLIC_BASE_URL`, the Web/Admin origins, and WeChat credentials. When OCR is enabled, use an HTTPS remote service and keep `OCR_USE_GPU=false`.

High-level deployment flow:

```bash
rsync -az --exclude-from=.deployignore ./ server:/opt/22408-ai/
cd /opt/22408-ai
set -a; source backend/.env; set +a
bash deploy/scripts/deploy.sh update
bash deploy/scripts/deploy.sh status
```

`deploy.sh update` updates backend services; it does not run migrations and is not a full frontend release. Use `update-all` to replace app, admin, web, and scheduler, or `update-web` / `update-admin` for one frontend.

For a new migration, build the new image and run the migration explicitly:

```bash
bash deploy/scripts/deploy.sh build
docker compose -f deploy/docker-compose.prod.yml --env-file backend/.env \
  run --rm app alembic upgrade head
```

Before deployment, confirm backups are usable, TLS certificates are valid, `worker` and `scheduler` are running, and `/health/live` plus `/health/ready` pass. Never commit production `.env`, certificates, or keys.

<a id="security"></a>
## Security

- Ordinary users and administrators use separate JWT domains; Admin operations are constrained by RBAC and audit.
- OCR/AI results enter the import staging area first and require human review before entering the question bank.
- AI model credentials are encrypted in the database and are not written to logs, images, or public configuration.
- Cross-environment synchronization uses `sync_uuid`; never update production rows by numeric ID.
- Never commit real `.env` files, tokens, passwords, private keys, certificates, databases, backups, or user data.

<a id="faq"></a>
## FAQ

<details>
<summary><strong>The backend reports a production configuration error</strong></summary>

The code default for `APP_ENV` is `production`. For local development, set it explicitly:

```env
APP_ENV=development
```

</details>

<details>
<summary><strong>The Mini Program cannot reach the local API</strong></summary>

WeChat Developer Tools can access `http://localhost:8000/api/v1`. A physical device cannot use `localhost`; use a LAN address, HTTPS test domain, or production domain, and add it to the Mini Program domain allowlist.

</details>

<details>
<summary><strong>The Admin console returns 401 or 403</strong></summary>

Check the administrator session, access-token expiry, refresh result, current role permissions, and whether `NEXT_PUBLIC_ADMIN_API_BASE_URL` and the configured Origin match the actual browser address.

</details>

<details>
<summary><strong>Guest requests return 401, 403, or 429</strong></summary>

Invalid credentials return 401 rather than silently downgrading to guest. Guest practice is rate-limited by client IP and returns 429 when exceeded. Guest credentials can call `/api/v1/guest/practice/*` only and cannot submit a formal exam.

</details>

<details>
<summary><strong>OCR is not working</strong></summary>

Check `OCR_ENABLED`, `OCR_EXECUTION_BACKEND`, `OCR_REMOTE_URL`, the token, network access, HTTPS policy, and the deployment profile. GPU OCR is not allowed under `cloud_api`; local GPU OCR is usually served by a Windows PaddleX HTTP service.

</details>

<a id="docs-and-license"></a>
## Docs and License

Publicly available supporting documents:

| Document | Purpose |
| --- | --- |
| [`docs/project/PROJECT_RULES.md`](docs/project/PROJECT_RULES.md) | Long-term project rules and scope boundaries |
| [`docs/auth/MULTI_IDENTITY_AUTH.md`](docs/auth/MULTI_IDENTITY_AUTH.md) | Identity methods, Web sessions, and account linking |
| [`docs/auth/USER_MINI_BINDING_2026-11-29.md`](docs/auth/USER_MINI_BINDING_2026-11-29.md) | Web and Mini Program account unification |
| [`sql/README.md`](sql/README.md) | Production database export and restore notes |
| [`SECURITY.md`](SECURITY.md) | Security reporting process |

More detailed design, operations, and audit documents are kept under `docs/` in a full development checkout; only Git-tracked documents appear behind GitHub links.

**Bundled question bank usage**

The bundled question bank is provided for personal study and noncommercial research only. Commercial redistribution is prohibited. Third-party exam questions, images, and explanations may carry separate rights; contact the author for verification and removal if you believe your rights are infringed.

This project is released under [PolyForm Noncommercial 1.0.0](LICENSE). The license applies to the original software code in the repository; question-bank usage is described above.

Personal study, research, experimentation, testing, and permitted noncommercial uses are allowed. Commercial deployment, commercial product integration, paid services, and commercial redistribution are not licensed. When redistributing, include the license text or URL and preserve any `Required Notice`.

Copyright © 2026 [ly9098-prog](https://github.com/ly9098-prog).

<div align="center">
  <sub>MemoGrad · A practice, review, and question-governance platform for the CS 408 exam</sub>
</div>
