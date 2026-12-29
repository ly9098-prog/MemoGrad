# OCR、AI 与导入

> 主题导航，更新于 2026-12-29。OCR/AI 是辅助能力；不可用时核心刷题必须继续工作。

## 先读

1. [OCR 流程](../architecture/OCR_FLOW.md)
2. [OCR 管线架构](../architecture/OCR_PIPELINE_ARCHITECTURE.md)
3. [AI 管线](../ai/AI_PIPELINE.md)
4. [标准化流程](../ai/STANDARDIZATION_FLOW.md)

## 固定链路

```text
上传/导入 → 解析/OCR → 质量门禁 → 人工审核 → 正式题库
OCR 纠错：PaddleOCR-VL → OpenAI-compatible LLM → rule fallback
```

- 所有导入必须经过 `question_imports` + 人工确认；不存在纯 AI 自动入库。
- LLM 模型由数据库 `admin_ai_model_configs` 配置，凭据加密；不通过环境变量注入模型 key。
- OCR/向量/AI 外部服务有部署开关；不可用时降级或结构化不可用，不影响答题与复习。
- 质量门禁/安全模式有独立 flag；生产值不能从代码默认值推断。

## 任务入口

| 任务 | 文档 |
|---|---|
| 理解 OCR 导入全流程 | [OCR_FLOW](../architecture/OCR_FLOW.md) |
| 本地/生产使用 | [OCR_USAGE](../architecture/OCR_USAGE.md)、[DUAL_ENV_OCR](../architecture/DUAL_ENV_OCR.md) |
| 运维、故障、发布 | [OPERATIONS](../ocr/OPERATIONS.md)、[TROUBLESHOOTING](../ocr/TROUBLESHOOTING.md)、[DEPLOY_CHECKLIST](../ocr/DEPLOY_CHECKLIST.md) |
| OCR 修复案例 | [OCR_FIX_CASES](../ocr/OCR_FIX_CASES.md) |
| AI 标准化/Prompt | [AI_PIPELINE](../ai/AI_PIPELINE.md)、[STANDARDIZATION_FLOW](../ai/STANDARDIZATION_FLOW.md) |
| 图片导入规划/风险 | [planning/](../planning/)；计划不是当前承诺 |
| 导入审计 | [audit/AUDIT_INDEX](../audit/AUDIT_INDEX.md) 与 `audit/question_imports_*` |

## 当前事实

- OCR 路由链在 `backend/app/features/ocr_fix/router.py`；Qwen/GLM 是模型配置选项，不是硬编码厂商。
- 导入 pipeline、批量图片、文本导入和审核分属 Public/Admin API；失败恢复与重传有既有边界。
- `OCR_ENABLED`、`VECTOR_ENABLED`、`VECTOR_MODE` 默认关闭；`UNIFIED_SAFETY_MODE=shadow`、`DOMAIN_QUALITY_GATE_MODE=off`、`QUALITY_GATE_ENFORCE_ENABLED=False` 是默认值，不是生产承诺。
- 2026-12-29 `main@a064a942c` 的 readiness 只校验 OCR 静态配置与云端隔离，不请求远端 PaddleOCR；该改动已提交并推送，但尚未部署，详细预算与失败边界见 [健康检查边界](../operations/k3s-github-actions.md#健康检查边界)。

## 读历史时注意

- `audit/ocr_pipeline/CURRENT_STATE.md` 及其 Issue Matrix / Release Evidence 是 2026-07-19 的冻结快照，不是当前实现状态；当前流程以本页先读入口和 `CURRENT_STATE.md` 为准。
- `OCR_USAGE` 曾有“冻结/bugfix only”的旧状态；后续仍有导入能力修复。以日期靠后的实现记录和当前代码为准。
- 多份 `question_imports_*` 审计是不同时间、不同口径的快照，不自动互为替代；先看范围、方法、记录数和日期。
- 2000 行 OCR 案例已按案例索引/分册整理，原始 payload 仍作为证据保留。
