# 文档总索引

> 面向人和 Agent 的策展入口。完整清单在 [生成目录](_meta/catalog.md)；查询命令见 [README](README.md#检索方式)。
> 当前实现以代码、运行时配置和 [CURRENT_STATE](project/CURRENT_STATE.md) 为准。历史、计划、审计不得覆盖当前事实。
> 维护规范：[MAINTENANCE](MAINTENANCE.md)。本页只保留高层路由，不逐篇罗列全部文件。

## 1. 先读什么

| 场景 | 第一站 | 第二站 |
|---|---|---|
| 新成员 / 新 Agent 接手 | [CURRENT_STATE](project/CURRENT_STATE.md) | [架构 MOC](topics/architecture.md) |
| 确认规则和边界 | [PROJECT_RULES](project/PROJECT_RULES.md) | [AGENTS.md](../AGENTS.md) |
| 查 API / 数据库 | [后端与数据 MOC](topics/backend-data.md) | [API 总览](backend/API_SPEC.md) / [Schema 总览](backend/DB_SCHEMA.md) |
| 查身份 / 登录 / 绑定 | [认证 MOC](topics/auth.md) | [多身份认证](auth/multi-identity-auth.md) |
| 查 OCR / AI / 导入 | [导入与 AI MOC](topics/import-ai.md) | [OCR 流程](architecture/OCR_FLOW.md) |
| 查刷题 / 错题 / 复习 | [学习闭环 MOC](topics/learning.md) | [复习系统](architecture/REVIEW_SYSTEM_DESIGN.md) |
| 查 Admin / RBAC / 审核 | [Admin MOC](topics/admin.md) | [Admin API](admin/ADMIN_API_SPEC.md) |
| 查 UI / 渲染 / 设计系统 | [客户端 MOC](topics/clients.md) | [UI 规则](frontend/UI_RULES.md) |
| 查部署 / 备份 / 排障 | [部署与运维 MOC](topics/deployment-data.md) | [运行手册](operations/README.md) |
| 查 Bug / 审计 / 历史结论 | [质量与历史 MOC](topics/quality-history.md) | [BUGS_HISTORY](project/BUGS_HISTORY.md) |
| 查公式 / 导出 / 知识图谱 | [公式与导出 MOC](topics/formula-export.md) | [数学图片架构](architecture/MATH_IMAGE_ARCHITECTURE.md) |
| 查路线图和阶段归档 | [路线图与归档 MOC](topics/roadmap-archive.md) | [ROADMAP](project/ROADMAP.md) |

## 2. 权威层级

1. **运行事实**：已部署代码、运行时 OpenAPI、数据库、环境配置、实际证据。
2. **治理约束**：根 `AGENTS.md`、[PROJECT_RULES](project/PROJECT_RULES.md)、当前用户授权和安全边界。
3. **当前快照**：[CURRENT_STATE](project/CURRENT_STATE.md) 与各主题 MOC 指向的 canonical 文档。
4. **稳定参考**：API、Schema、架构、UI 规则、运维手册；日期较早不等于错误，但用于改代码前必须复核。
5. **历史 / 计划 / 审计 / 研究资料**：按日期和当时范围阅读，不自动成为当前承诺。

兼容入口（根目录中标注“一级目录兼容入口”的文件）只服务旧链接；正文在 `project/`、`backend/`、`frontend/` 等目录维护。

## 3. 按任务查找

### 后端和协议

| 需求 | 文档 |
|---|---|
| App API 总览 | [backend/API_SPEC.md](backend/API_SPEC.md) |
| 认证、用户、刷题、错题、复习、AI、统计、导入、番茄钟、考试 | `backend/api/00-*` 至 `06-*`，入口见 API 总览 |
| Admin API | [admin/ADMIN_API_SPEC.md](admin/ADMIN_API_SPEC.md) |
| 路由结构与域边界 | [architecture/API_ROUTER_STRUCTURE.md](architecture/API_ROUTER_STRUCTURE.md) |
| 数据库总览和物理表 | [backend/DB_SCHEMA.md](backend/DB_SCHEMA.md) |
| 身份、内容、导入、学习、运维、考试分册 | `backend/db/00-*` 至 `05-*`，入口见 Schema 总览 |
| Admin Schema / RBAC / 审计 | [admin/DB_SCHEMA_ADMIN.md](admin/DB_SCHEMA_ADMIN.md)、[RBAC_RULES](admin/RBAC_RULES.md)、[AUDIT_LOG](admin/AUDIT_LOG.md) |
| 存储、同步、备份 | [STORAGE_DESIGN](backend/STORAGE_DESIGN.md)、[SYNC_LOCAL_TO_CLOUD](backend/SYNC_LOCAL_TO_CLOUD.md)、[postgres_backup](postgres_backup.md) |

### 学习、导入和客户端

| 需求 | 文档 |
|---|---|
| 系统总体架构 | [architecture/SYSTEM_ARCHITECTURE.md](architecture/SYSTEM_ARCHITECTURE.md) |
| 生产架构和角色 | [K3s 运行手册](operations/README.md)、[PRODUCTION_ARCH 当前摘要与历史边界](architecture/PRODUCTION_ARCH.md)、[ROLE_DEPLOYMENT](project/ROLE_DEPLOYMENT.md) |
| OCR 流程 / 使用 / 双环境 | [OCR_FLOW](architecture/OCR_FLOW.md)、[OCR_USAGE](architecture/OCR_USAGE.md)、[DUAL_ENV_OCR](architecture/DUAL_ENV_OCR.md) |
| AI 管线 / 标准化 / OCR 策略 | [AI_PIPELINE](ai/AI_PIPELINE.md)、[STANDARDIZATION_FLOW](ai/STANDARDIZATION_FLOW.md)、[OCR_STRATEGY](ai/OCR_STRATEGY.md) |
| OCR 案例 / 运维 / 排障 | [OCR_FIX_CASES](ocr/OCR_FIX_CASES.md)、[OPERATIONS](ocr/OPERATIONS.md)、[TROUBLESHOOTING](ocr/TROUBLESHOOTING.md) |
| 复习 / SM-2 / 记忆系统 | [REVIEW_SYSTEM_DESIGN](architecture/REVIEW_SYSTEM_DESIGN.md)、[REVIEW_ALGORITHM](architecture/REVIEW_ALGORITHM.md)、[MEMORY_SYSTEM](architecture/MEMORY_SYSTEM.md) |
| 小程序 UI / 组件 / 设计系统 | [UI_RULES](frontend/UI_RULES.md)、[COMPONENT_RULES](frontend/COMPONENT_RULES.md)、[DESIGN_SYSTEM](frontend/DESIGN_SYSTEM.md) |
| 渲染不变性 / 路由转场 / 冷启动 | [render-invariant](frontend/render-invariant.md)、[ROUTE_TRANSITIONS](frontend/ROUTE_TRANSITIONS.md)、[LAUNCH_RESUME](frontend/LAUNCH_RESUME.md) |
| Admin UI / 迁移 / 设计系统实施 | [ADMIN_UI_RULES](frontend/ADMIN_UI_RULES.md)、[design-system](ui-refactor/design-system.md)、[migration-report](ui-refactor/migration-report.md) |
| 公式 / 函数图 / 导出 | [当前 OCR 流程](architecture/OCR_FLOW.md)、[历史 MATH_IMAGE_ARCHITECTURE](architecture/MATH_IMAGE_ARCHITECTURE.md)、[FORMULA_READER_UI](frontend/FORMULA_READER_UI.md)、[EXPORT_PDF](EXPORT_PDF.md) |

### 运维和历史

| 需求 | 文档 |
|---|---|
| 当前生产运行、发布与回退 | [operations/README.md](operations/README.md)、[K3s 迁移运行手册](operations/k3s-single-node-migration.md)、[GitHub Actions 发布](operations/k3s-github-actions.md) |
| 部署架构、环境变量与旧 Compose 回退 | [project/DEPLOY_PLAN.md](project/DEPLOY_PLAN.md) |
| 生产发布记录 | [project/DEPLOY_CHANGELOG.md](project/DEPLOY_CHANGELOG.md) |
| 部署问题史 | [project/DEPLOY_BUGS_HISTORY.md](project/DEPLOY_BUGS_HISTORY.md) |
| 当前部署 / 发布证据 | [operations/README.md](operations/README.md)、`operations/releases/`、`auth/evidence/`、`ui-refactor/evidence/` |
| 2026-06-24 旧 CI Gate / Pipeline 历史 | [PRODUCTION_ARCH 历史段](architecture/PRODUCTION_ARCH.md) |
| 工程规范 / 过程记录 | [engineering/README.md](engineering/README.md)、`engineering/records/` |
| Bug 索引和案例 | [project/BUGS.md](project/BUGS.md)、[project/BUGS_HISTORY.md](project/BUGS_HISTORY.md)、[ocr/OCR_FIX_CASES.md](ocr/OCR_FIX_CASES.md) |
| 调试体系 | [debug/DEBUG_SYSTEM.md](debug/DEBUG_SYSTEM.md) |
| 审计入口 | [audit/AUDIT_INDEX.md](audit/AUDIT_INDEX.md) |
| 阶段归档 | [achieve/README.md](achieve/README.md) |
| 规划与设计稿 | [planning/](planning/)；不代表已实现 |
| 架构决策记录 | `architecture/adr/`（12 条，含知识库 ADR-0012）与 `adr/` |

## 4. 变更 → 必查文档

| 变更类型 | 必查 / 必改 |
|---|---|
| 新增或修改 App API | `backend/API_SPEC.md` + 对应 `backend/api/` 分册；必要时 `architecture/API_ROUTER_STRUCTURE.md` |
| 新增或修改 Admin API | `admin/ADMIN_API_SPEC.md`；RBAC/审核边界同步 `admin/RBAC_RULES.md`、`admin/REVIEW_FLOW.md` |
| 数据库模型 / 字段 / 迁移 | `backend/DB_SCHEMA.md` + 对应 `backend/db/` 分册；Admin 表同步 `admin/DB_SCHEMA_ADMIN.md` |
| OCR / PDF / 图片导入 | `architecture/OCR_FLOW.md`、`ai/OCR_STRATEGY.md`、`ai/STANDARDIZATION_FLOW.md`、`ocr/OPERATIONS.md` |
| AI Prompt / 模型行为 | `ai/AI_PIPELINE.md`、运行时 `backend/app/ai/prompts*.py`、回归测试与版本号 |
| 小程序页面 / 组件 / 渲染 | `frontend/UI_RULES.md`、`frontend/COMPONENT_RULES.md`、`frontend/DESIGN_SYSTEM.md`、`frontend/render-invariant.md` |
| Admin UI / 交互 | `frontend/ADMIN_UI_RULES.md`、`ui-refactor/design-system.md`；历史轮次写 `migration-report.md` |
| 认证 / 身份 / 账号绑定 | `auth/multi-identity-auth.md` 与当期 auth 记录；同步 `project/PROJECT_RULES.md` |
| RBAC / 审核 / 审计 | `admin/RBAC_RULES.md`、`admin/REVIEW_FLOW.md`、`admin/AUDIT_LOG.md` |
| 部署 / 运维 | `operations/README.md`、`operations/k3s-single-node-migration.md`、`project/DEPLOY_PLAN.md`、`project/DEPLOY_CHANGELOG.md`、`project/DEPLOY_BUGS_HISTORY.md` |
| Bug 修复 | 先查 `project/BUGS_HISTORY.md` 与同类记录；修复后补原因、修复、验证和发布状态 |
| 长期规则变化 | 根 `AGENTS.md`、`project/PROJECT_RULES.md`、本索引与相关 MOC |

## 5. 维护与校验

```bash
python3 scripts/docs/kb.py build          # 更新 _meta/catalog.* 和 health.md
python3 scripts/docs/kb.py search "关键词"
python3 scripts/docs/kb.py check --strict # 非研究类本地断链为 0 才通过
```

维护时遵循：

1. 一个事实只在一个正文维护；其他位置只放链接或日期快照。
2. 新文档必须有唯一标题、类型、状态和至少一个入口（本页或主题 MOC）。
3. 单文超过 800 行或 100KB 时拆分，并把原文件改成索引；历史原文保留，不删除证据。
4. 旧结论不静默改写；需要纠正时标注日期、原因和替代文档。
5. 生成文件不手工编辑；命令、状态和规则见 [MAINTENANCE](MAINTENANCE.md)。

## 6. 归档

- 旧版 25KB 索引：[_meta/history/INDEX_2026-11-04.md](_meta/history/INDEX_2026-11-04.md)
- 全量机器目录：[_meta/catalog.md](_meta/catalog.md)
- 健康报告：[_meta/health.md](_meta/health.md)
- Agent 最小阅读集：[_meta/agent-index.md](_meta/agent-index.md)

> 本索引于 2026-12-12 重构。旧索引中的逐篇清单已由生成目录接管，避免再出现“索引比正文还长”的维护负担。
