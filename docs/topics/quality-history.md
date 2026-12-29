# 质量、审计、Bug 与历史

> 主题导航，更新于 2026-12-29。历史结论是证据，不是当前承诺；先看日期、范围和方法。

## 先读

1. [项目变更日志](../project/CHANGELOG.md)
2. [Bug 历史](../project/BUGS_HISTORY.md)
3. [审计索引](../audit/AUDIT_INDEX.md)
4. [调试体系](../debug/DEBUG_SYSTEM.md)

## 入口

| 需求 | 文档 |
|---|---|
| 项目级变更 | [project/CHANGELOG](../project/CHANGELOG.md) |
| 调试基础设施变更 | [CHANGELOG](../CHANGELOG.md)（区别于项目级） |
| Bug 索引 | [project/BUGS](../project/BUGS.md) |
| Bug 历史 | [project/BUGS_HISTORY](../project/BUGS_HISTORY.md) |
| 部署问题 | [DEPLOY_BUGS_HISTORY](../project/DEPLOY_BUGS_HISTORY.md) |
| OCR 案例 | [OCR_FIX_CASES](../ocr/OCR_FIX_CASES.md) |
| 审计总览 | [audit/AUDIT_INDEX](../audit/AUDIT_INDEX.md) |
| 生产数据库审计 | [PRODUCTION_DATABASE_REVIEW_2026-11-19](../audit/PRODUCTION_DATABASE_REVIEW_2026-11-19.md) |
| 生产数据库修复 | [PRODUCTION_DATABASE_REPAIR_2026-11-19](../audit/PRODUCTION_DATABASE_REPAIR_2026-11-19.md) |
| 生产字段清单 | [PRODUCTION_DATABASE_FIELDS_2026-11-19](../audit/PRODUCTION_DATABASE_FIELDS_2026-11-19.md) |
| AI 学习行为建模前置审计（含附录） | [AI_DATA_AUDIT](../AI_DATA_AUDIT.md) |
| 题目/PDF 一致性审计 | [question_imports_pdf_audit](../audit/question_imports_pdf_audit.md) |
| 调试历史 | [debug/DEBUG_HISTORY](../debug/DEBUG_HISTORY.md) |
| 阶段归档 | [achieve/README](../achieve/README.md) |

## 修复 Bug 的顺序

1. 本地采集错误、复现和最小输入；
2. 先查 `BUGS_HISTORY`、同类 OCR/渲染/部署记录，确认是否复发；
3. 外部线索按“社交媒体 → 技术社区 → GitHub → 官方文档”检索；
4. 两次修复/假设失败必须换角度，不沿原思路反复试错；
5. 修复后写根因、影响面、验证、发布状态和回退；不要只写“已修复”。

## 数据口径

- 题目导入审计有多个日期/口径版本（568/574 条、27/62/88/89 个不一致等），不能只看文件名判断最新；
- `question_imports_pdf_audit` 已拆为索引 + 案例分册，原始 89 个案例保留；
- 生产数据库审计是 2026-11-19 的只读快照；后续已推进到 `v38_notification_channels`，当前源码表与迁移以 [DB_SCHEMA](../backend/DB_SCHEMA.md) 和 Alembic 为准；
- “未部署/未发布”是历史状态标签，不等于今天仍未上线；查发布记录确认。

## 测试与 CI

- 后端静态计数（2026-12-29 HEAD `a064a942c`，排除 `.venv` 等运行目录）：971 个 `test_*.py`、11,098 个 AST `test_` 函数定义（其中 3,090 个 async）；默认 pytest 只跑子集，完整验证按 CI 固定清单。
- 管理端：253 个 Vitest 文件；`npm run check` = typecheck + lint + test + build。
- 小程序：395 个顶层独立 Node 测试脚本（测试目录合计 412 个 JS）；没有统一 `npm test`。
- GitHub workflow 当前 4 个：`ci.yml`、`reliability.yml`、`deploy.yml`、`publish-images.yml`；历史文档中的 `run_pipeline_ci.py` 三层 gate 已不再存在。
- 架构测试清单在 `.github/workflows/ci.yml`；移动/新增测试文件必须同步清单。
