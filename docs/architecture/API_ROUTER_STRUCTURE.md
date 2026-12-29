# API Router 架构说明

> 当前 API Router 三层结构。最后核对：2026-12-29（源码聚合关系与本地运行时 OpenAPI）。
>
> 计数口径：`APP_ENV=test DEPLOYMENT_PROFILE=local_import` 下 `app.openapi()` 共 **496 个 operation**；其中 Public `/api/v1` 213、Admin `/api/admin/v1` 270、内部 OCR worker 9、根健康检查 4。生产受限画像不挂载 2 条 RAG 路由，因此为 494。路由对象数量不等于 operation 数量，新增/删除路由后仍应以运行时 OpenAPI 为准。

---

## 目标架构

```
app/main.py
  └── include_router(api_router)
        └── app/api/router.py
              ├── include_router(public_api_router)
              │     └── app/api/v1/router.py
              │           ├── auth / auth_email / auth_oauth / auth_wechat_web
              │           ├── mini_admin_binding / user_mini_binding / notifications
              │           ├── auth_password
              │           ├── questions / practice / wrong_questions / ai
              │           ├── rag（仅非受限部署画像挂载）
              │           ├── imports / behavior / review / stats
              │           ├── knowledge_points / knowledge_mastery / knowledge_map
              │           ├── knowledge_path / ai_import / cache / health
              │           ├── pomodoro / sync / study_report / study_hub
              │           ├── study_plan / adaptive_learning / exports
              │           └── exams / formulas / guest
              │
              ├── include_router(admin_api_router)
              │     └── app/api/admin/router.py
              │           ├── auth / auth_email / wechat_binding
              │           ├── ai_settings / app_users / audit_logs
              │           ├── user_security_events / dashboard / coverage / exams
              │           ├── health / imports / questions / rbac
              │           ├── subjects / syllabus / users / watermark_rules
              │           ├── ai_config / system_health / tasks / knowledge
              │           ├── learning_analytics / recommendation / redis
              │           └── formulas / metadata / notifications / vector_config
              │
              └── include_router(ocr_worker_router)
                    └── app/api/internal/ocr_worker.py

app/main.py 另直接注册根探针 /health、/health/live、/health/ready、/health/metrics。
```

---

## 三层边界原则

### 1. API Router 层 (app/api/)

**职责：** 鉴权、参数解析、调用 service、返回 response。

**不应做的：**
- 执行业务编排逻辑
- 直接操作数据库（除简单查询外）
- 互相 import 业务函数

**允许的 import 目标：**
- `app.services.*`
- `app.features.*`
- `app.schemas.*`
- `app.models.*`
- `app.core.*`

### 2. Service 层 (app/services/)

**职责：** 业务流程编排、公共逻辑抽离。

**不应做的：**
- 依赖 FastAPI HTTP 对象（Request, UploadFile, Depends, Response）
- 返回 HTTP Response 对象

**参数规范：**
- 接收普通 Python 类型（str, bytes, int, dict, DTO）
- 文件内容由 Router 读取后传入 bytes

### 3. Features 层 (app/features/)

**职责：** 领域逻辑、AI 管线、OCR 处理。

---

## 关键变更

### Service 抽离

`app/services/import_pipeline_service.py` 新增，包含以下函数：

| 函数 | 原先位置 | 说明 |
|------|----------|------|
| `start_import_pipeline()` | app.api.v1.imports | 统一导入核心逻辑 |
| `get_pipeline_status()` | app.api.v1.imports | 查询 pipeline 状态 |
| `_run_image_pipeline_with_db()` | app.api.v1.imports | 图片后台任务 |
| `_run_pipeline_with_db()` | app.api.v1.imports | 文件后台任务 |
| 辅助函数 | app.api.v1.imports | 常量、校验、诊断 |
| `_get_image_pipeline_status()` | app.api.v1.imports | 图片 pipeline 状态查询 |

### 交叉引用消除

- `admin_imports.py` 不再 `from app.api.v1.imports import *`
- 所有共享逻辑通过 `app.services.import_pipeline_service` 调用

### 旧接口与 Admin 前缀收敛

- 旧 `/api/v1/import/upload`、`/api/v1/import/image/upload`、App 侧审核接口及 AI Import 丰富/补全旧路径已从路由表彻底移除，**不保留 410 过渡路由**；调用会得到 404。
- 当前 App 导入入口仅保留 `GET /api/v1/import/template`、`GET /api/v1/import/batches`、`GET /api/v1/import/batches/{batch_id}`、`POST /api/v1/import/pipeline/upload`、`GET /api/v1/import/pipelines/{pipeline_id}`、`POST /api/v1/import/pipelines/{pipeline_id}/resume`、`GET /api/v1/import/math-preview/{import_id}`；人工审核、批量图片与失败重传集中在 Admin `/api/admin/v1/imports/*`。
- Admin API 统一挂载在 `/api/admin/v1`；旧 `/api/v1/admin/watermark-rules` 路径已删除，不存在 410 兼容层。

---

## 路由配额

| 分类 | 数量 |
|------|------|
| OpenAPI operation 合计 | 496 |
| Public `/api/v1` operation | 213 |
| Admin `/api/admin/v1` operation | 270 |
| 内部 OCR worker operation | 9 |
| 根健康检查 operation | 4 |
| 受限生产画像 operation（不含 2 条 RAG） | 494 |
| Legacy 410 路由 | 0 |

---

## 相关链接

- [[docs/architecture/SYSTEM_ARCHITECTURE.md|SYSTEM_ARCHITECTURE]] — 系统架构
- [[docs/architecture/PRODUCTION_ARCH.md|PRODUCTION_ARCH]] — 生产架构
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
