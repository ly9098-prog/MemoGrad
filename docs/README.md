# MemoGrad 项目知识库

> 本目录是项目知识的唯一正文来源。代码、运行时配置和当前数据库状态是最终事实；文档负责解释边界、决策和验证证据。
> 维护入口：[INDEX](INDEX.md) · [维护规范](MAINTENANCE.md) · [当前实现快照](project/CURRENT_STATE.md) · [术语表](GLOSSARY.md)
> 最近重构：2026-12-28

## 30 秒找到答案

| 你现在要做什么 | 先读 |
|---|---|
| 确认“现在到底实现了什么” | [当前实现快照](project/CURRENT_STATE.md) |
| 改 App API、查端点、看响应契约 | [后端契约](topics/backend-data.md) → [API 总览](backend/API_SPEC.md) |
| 改表、迁移、排查数据问题 | [数据库导航](topics/backend-data.md) → [Schema 总览](backend/DB_SCHEMA.md) |
| 改登录、身份、绑定、权限 | [认证与身份](topics/auth.md) |
| 改刷题、错题、复习、统计 | [学习闭环](topics/learning.md) |
| 改 OCR、PDF/图片导入、AI 纠错 | [导入与 AI](topics/import-ai.md) |
| 改管理后台、审核、RBAC、审计 | [Admin](topics/admin.md) |
| 改小程序或 Web UI | [客户端与 UI](topics/clients.md) |
| 改部署、环境变量、备份、排障 | [部署与运维](topics/deployment-data.md) |
| 查历史 bug、审计、阶段归档 | [质量与历史](topics/quality-history.md) |
| 查公式、导出、知识图谱 | [公式与导出](topics/formula-export.md) |
| 需要完整机器目录 | [生成目录](_meta/catalog.md) / [健康报告](_meta/health.md) |
| Agent / LLM 最小阅读集 | [Agent 文档入口](_meta/agent-index.md) |

## 检索方式

```bash
# 标题、标题层级、标签、摘要和正文一起检索；结果带路径、摘录和权威级别
python3 scripts/docs/kb.py search "Alembic head"
python3 scripts/docs/kb.py search "sessionStorage" --area frontend

# 按目录 / 生命周期 / 主题列文档
python3 scripts/docs/kb.py list --area auth
python3 scripts/docs/kb.py list --lifecycle historical --limit 30

# 重建机器目录和健康报告；检查本地链接
python3 scripts/docs/kb.py build
python3 scripts/docs/kb.py check --strict
```

常见查询配方：

| 想找 | 命令 |
|---|---|
| 某个端点 | `python3 scripts/docs/kb.py search "POST /practice/submit"` |
| 某张表/字段 | `python3 scripts/docs/kb.py search "user_auth_identities"` |
| 某个部署版本 | `python3 scripts/docs/kb.py search "v38" --lifecycle reference` |
| 某个报错/旧修复 | `python3 scripts/docs/kb.py search "Illegal invocation"` |
| 只查历史审计 | `python3 scripts/docs/kb.py search "question_imports" --lifecycle audit` |

在 Obsidian 中可直接使用 `Ctrl/Cmd + O` 按文件名跳转，或用仓库级搜索；新增文档应至少被一个主题 MOC 或 `INDEX.md` 收录，避免成为“孤儿文档”。

## 阅读规则

文档按**用途**分层，而不是按“谁最后改过”混在一起：

- **当前事实**：`project/CURRENT_STATE.md`、根 `AGENTS.md`、`project/PROJECT_RULES.md`。只在代码/运行时已确认时更新。
- **稳定参考**：API、Schema、架构、UI 规则。可能含日期快照，但用于当前实现时必须回到代码和运行时核对。
- **操作指南**：部署、备份、OCR 运维、测试与排障。按步骤执行前先确认环境。
- **历史证据**：CHANGELOG、BUGS_HISTORY、审计、部署记录、阶段归档。保留原始日期和结论，不用旧结论覆盖新事实。
- **计划/方案**：`planning/`、`*_PLAN.md`、路线图中的提案。计划不是承诺，也不是施工单。
- **兼容入口**：根目录中标注“一级目录兼容入口”的短文件。只用于旧链接，不维护正文。

发生冲突时按以下顺序处理：

1. 已部署代码、运行时 OpenAPI、实际数据库和配置；
2. `AGENTS.md`、`project/PROJECT_RULES.md` 与当前授权；
3. `project/CURRENT_STATE.md` 和主题 MOC 指向的权威文档；
4. 历史记录、计划、审计和外部参考。

## 目录地图

| 目录 | 内容 | 入口 |
|---|---|---|
| `project/` | 规则、当前状态、路线图、变更日志、部署与 Bug 历史 | [项目治理](topics/governance.md) |
| `architecture/` | 系统架构、域边界、兼容性与重构记录、ADR | [架构](topics/architecture.md) |
| `backend/` | App API、数据库、存储、同步、导出 | [后端与数据](topics/backend-data.md) |
| `admin/` | Admin 架构、API、Schema、RBAC、审核流、审计 | [Admin](topics/admin.md) |
| `auth/` | 普通用户/管理员身份、四域入口、绑定与安全修复 | [认证](topics/auth.md) |
| `ai/`、`ocr/` | AI 管线、Prompt、OCR 策略、案例、运维和排障 | [导入与 AI](topics/import-ai.md) |
| `frontend/` | 小程序与 Web UI 规则、设计系统、渲染不变性、证据 | [客户端](topics/clients.md) |
| `ui-refactor/` | Admin UI 迁移、设计系统实施和验收证据 | [Admin](topics/admin.md) |
| `audit/`、`debug/` | 只读审计、数据库检查、调试体系与复盘 | [质量与历史](topics/quality-history.md) |
| `operations/` | K3s 运行手册、部署发布记录与环境证据 | [部署](topics/deployment-data.md) |
| `engineering/` | 外部开发规范参考与历史工程过程记录 | [治理](topics/governance.md) |
| `topics/` | 面向任务的 MOC；不复制正文 | 从上方“30 秒”表进入 |
| `_meta/` | 自动生成的目录、健康报告和旧索引归档 | 不手工编辑生成文件 |

## 文档维护最小闭环

1. 先确认实现或用户已确认的变更范围；不要为未实现功能补“未来文档”。
2. 按 [变更类型 → 文档](#变更类型--必查文档) 找到唯一正文，避免在兼容入口重复维护。
3. 新文档使用 [MAINTENANCE](MAINTENANCE.md) 中的类型、状态和元数据约定。
4. 修改后运行 `python3 scripts/docs/kb.py build` 和 `check --strict`；若断链属于外部研究资料，需在健康报告中保留说明。
5. 超过 800 行或 100KB 的参考文档应拆分，或在主题 MOC 中标记为“查阅型 reference”，不得继续堆叠新章节。

## 变更类型 → 必查文档

| 变更 | 必查 / 必改 |
|---|---|
| App API | [backend/API_SPEC.md](backend/API_SPEC.md) + 对应 `backend/api/` 分册 |
| Admin API | [admin/ADMIN_API_SPEC.md](admin/ADMIN_API_SPEC.md) |
| 表 / 字段 / 迁移 | [backend/DB_SCHEMA.md](backend/DB_SCHEMA.md) + 对应 `backend/db/` 分册；Admin 表同步 `admin/DB_SCHEMA_ADMIN.md` |
| 认证 / 身份 / 绑定 | [auth/multi-identity-auth.md](auth/multi-identity-auth.md) 与当期 auth 记录 |
| OCR / 导入 | [architecture/OCR_FLOW.md](architecture/OCR_FLOW.md)、[ai/STANDARDIZATION_FLOW.md](ai/STANDARDIZATION_FLOW.md)、[ai/OCR_STRATEGY.md](ai/OCR_STRATEGY.md) |
| AI Prompt / 模型行为 | [ai/AI_PIPELINE.md](ai/AI_PIPELINE.md)、`backend/app/ai/prompts*.py` 版本与回归测试 |
| 小程序 / Web UI | [frontend/UI_RULES.md](frontend/UI_RULES.md)、[frontend/COMPONENT_RULES.md](frontend/COMPONENT_RULES.md)、[frontend/DESIGN_SYSTEM.md](frontend/DESIGN_SYSTEM.md)、[frontend/ADMIN_UI_RULES.md](frontend/ADMIN_UI_RULES.md) |
| RBAC / 审核 / 审计 | `admin/RBAC_RULES.md`、`admin/REVIEW_FLOW.md`、`admin/AUDIT_LOG.md` |
| 部署 / 发布 | [operations/README.md](operations/README.md) + [K3s 运行手册](operations/k3s-single-node-migration.md) + [project/DEPLOY_PLAN.md](project/DEPLOY_PLAN.md)（架构/回退） + [project/DEPLOY_CHANGELOG.md](project/DEPLOY_CHANGELOG.md) |
| Bug 修复 | [project/BUGS_HISTORY.md](project/BUGS_HISTORY.md) 或对应调试记录；先查再修，修后补证据 |
| 长期规则变化 | 根 `AGENTS.md`、[project/PROJECT_RULES.md](project/PROJECT_RULES.md)、本页导航 |

## 生成的机器入口

以下文件由 `scripts/docs/kb.py` 生成，不手工编辑：

- `_meta/catalog.json`：`docs/` 正文 Markdown（不含 `_meta/` 生成文件）的标题、路径、类型、摘要、标题层级、主题。
- `_meta/search-index.json`：检索元数据（不是正文副本）。
- `_meta/catalog.md`：按目录排列的可读全量目录。
- `_meta/health.md`：断链、超长文、重复标题和分布统计。
- `_meta/agent-index.md`：Agent 的最小阅读集、主题 MOC 和 canonical 文档清单。

旧版 25KB 索引已归档到 `_meta/history/INDEX_2026-11-04.md`，只用于追溯；当前入口以本页和 `INDEX.md` 为准。
