# OCR 导入运维手册

> 2026-12-29 核对：当前导入管线为 27 个规范阶段，阶段顺序以 `backend/app/features/pipeline_definition.py` 为准；下文 2026-11-18 行为记录继续保留。

## 2026-11-18 上传与失败状态

- 回执未确认的 503 包含任务标识。先查服务端状态；批量原始上传可使用相同 `request_id` 与原文件／参数重试，服务端对尚无 owner 的 queued 新任务按原 task_id 幂等补投。入队和拒绝补偿受同一 DB 写锁串行化；批量 `execution_status=enqueue_unknown` 表示历史存在不确定回执，即使随后一次 queue_full 也不能将其关闭。持续不确定的普通管线／恢复请求仍需队列对账，本轮没有新增自动 outbox；仅确定拒绝且不存在更早不确定交接时才写 failed／恢复旧 owner。
- 批处理的 durable 重投由新 DB fence 恢复中断项，成功图片及其审核批次保留。旧 generation 的状态写入被拒绝；客户端取消上传仍不等于取消服务端 OCR。
- 批量 `execution_status=enqueued` 表示已确认队列受理，此时同键重传只返回现有状态，不再触发暂存 touch／enqueue，也不因新的暂存异常关闭原任务。SQLite 写入在校验 owner 前取得实际写锁，PostgreSQL 使用行锁。
- 可通过 `GET /api/admin/v1/imports/batch-image/{job_id}/ocr-text?variant=raw` 下载原始 OCR，`variant=cleaned` 下载清洗文本；单张使用 `/batch-image/items/{item_id}/ocr-text`。需要 `import:read`，10 MiB 上限，缺失缓存显式标记；该下载不重新运行模型，也不代表识别或人工审核通过。
- 新代码需要 `v20_batch_upload_idempotency` schema；迁移增加 nullable 指纹和 request_id 唯一索引。若存在历史重复键会先停止，保留任务和条目；需在备份与单独授权后评估历史记录再迁移。本任务未在开发业务库或生产库执行迁移。

- 图片持久暂存失败返回 503，不创建缺少源文件的新批量任务；重新上传即可。已有共享 staging 对象交给原有 TTL/租约清理，不手动按 hash 删除。
- 批量队列拒绝后，尚未被 worker 领取的任务及条目显示 failed，可重新上传失败条目；已被领取的任务不由上传端覆盖。
- 批处理运行异常会先停止本批子任务，再写失败状态；遗漏源文件的条目不再无限 pending。SSE 的 pipeline 失败事件与质量门禁返回值一致。
- 使用 `paddlex_http` 时，单图与批量入口都按远程执行配置校验，不因本地 PaddleOCR 缺失拒绝请求；真实后端与 CPU 降级仍由 runtime config 决定。
- 一次合成 PNG 本地 HTTP 探测成功不能证明原失败图片或 AI 全链恢复。回执不确定、长时间负载、多 worker 与生产验证的边界见 [本轮审查记录](STABILITY_REVIEW_2026-11-18.md)。

## 导入流程概述

```
源文件 → extract → wangdao_preprocess → normalize_text → ocr_correction
  → layout_reconstruction → layout_router → visual_region_detect
  → analyze_structure → classify_pages → structure_freeze → split
  → question_bbox → match → normalize_schema → code_language_noise_clean
  → code_structure_reconstruct → classify_questions → batch_validation
  → batch_dedup → repair → ai_validation → similarity_match
  → visual_region_assign → math_detect → table_detect → visual_region_crop
  → review

总计 27 个规范阶段；条件阶段按 runtime options 与默认值启用。显式可恢复 artifact 由
`PipelineDefinition.resumable_artifacts()` 定义；阶段性能记录汇总为
performance_profile，管线终态生成 quality_report，failure_analyzer 随 pipeline 返回。
ocr_correction（第 4 阶段）使用 OCRFixRouter：PaddleOCR-VL → LLM 纠错
（Qwen/GLM，OpenAI-compatible 网关）→ Rule；repair（第 20 阶段）高置信度题（>0.95）跳过 AI 修复。
```

详见 `docs/architecture/OCR_FLOW.md`。

---

## 质量报告字段说明

| 字段 | 含义 | 判断标准 |
|------|------|----------|
| `total_questions` | 总识别题数 | 无 |
| `low_risk` | 低风险题数 | 无 risk_flag |
| `medium_risk` | 需检查题数 | 有 risk_flag 但不含高危 flag |
| `high_risk` | 高风险题数 | 含高危 risk_flag（如 answer_ai_generated） |
| `requires_manual_review` | 需人工审核 = medium + high | > 50% total 时触发告警 |
| `ai_answer_count` | AI 辅助生成答案数 | > 10 时触发告警 |
| `math_image_count` | 数学公式截图数 | 对比 expected_math_image_count |
| `table_markdown_count` | 表格 Markdown 数 | 对比 expected_table_count |
| `ocr_cache_hit_rate` | OCR 缓存命中率 | < 20% 时触发 info 告警 |
| `slowest_stage` | 最慢阶段名称 | 辅助性能调优 |
| `estimated_manual_check_rate` | 预估人工审核率 | > 50% 时触发告警 |

---

## Dashboard 指标

| 指标 | 来源 | 用途 |
|------|------|------|
| 导入成功率 | `/imports/pipelines` 最近 N 条 | 整体健康度 |
| 平均耗时 | performance_summary.total_duration_ms | 性能基准 |
| 总导入题数 | quality_report.total_questions | 产能跟踪 |
| 高风险题比例 | quality_report.high_risk / total | 质量门禁 |
| 最常见 failure types | 各 failure 类型计数 | 持续改进方向 |
| OCR 缓存命中率 | quality_report.ocr_cache_hit_rate | 缓存效率 |

---

## 告警规则

| code | level | 触发条件 | 建议操作 |
|------|-------|----------|----------|
| `import_failed` | error | pipeline status = failed | 查看错误日志 |
| `high_risk_ratio_too_high` | warning | high_risk / total > 40% | 打开高风险筛选逐题确认 |
| `manual_review_rate_too_high` | warning | (medium+high) / total > 50% | 检查源文件质量 |
| `ai_answer_count_too_high` | warning | ai_answer_count > 10 | 重点核对 AI 答案 |
| `ocr_cache_hit_rate_too_low` | info | hit / (hit+miss) < 20% | 首次导入正常；若重复导入仍低则检查缓存目录 |
| `pipeline_duration_too_long` | warning | duration > 5 min | 检查页数/AI 调用 |
| `ocr_failed_page_ratio_too_high` | warning | OCR 失败页 / 总页 > 30% | 检查 PDF 质量 |

---

## 清理流程

### 前置条件
- 需要 `import:write` 权限。推荐流程为先 dry-run、核对结果后再执行真实清理；服务端不保存“已确认”状态，调用方必须避免直接提交 `dry_run=false`。
- dry-run **不删除任何文件**

### 执行清理
```bash
# 1. Dry-Run（仅扫描）
POST /api/admin/v1/imports/maintenance/cleanup
{"target": "all", "dry_run": true}

# 2. 检查结果后执行真实清理
POST /api/admin/v1/imports/maintenance/cleanup
{"target": "all", "dry_run": false}
```

### 清理对象

| 目标 | 内容 | TTL | 保护规则 |
|------|------|-----|----------|
| artifacts | pipeline stage artifacts | completed: 24h, failed: 7d | running 跳过 |
| ocr_cache | PaddleOCR 缓存 | 14 天 | 无 |
| db_rows | 导入历史记录 | — | 当前版本不实现 |

### 管理端操作
浏览器访问 **导入管理 → 运维** 标签页：
1. 点击「运行 Dry-Run」
2. 查看结果表格
3. 点击「确认清理」→ 再次确认 → 执行

---

## 失败样本导出

### 单题导出
```bash
POST /api/admin/v1/imports/questions/{import_id}/export-case
```
返回 JSON 包含：
- `case_id`: `failure_{日期}_{import_id}`
- `source_file`: 文件名（不含路径）
- `raw_data`: 截断至 2000 字符
- `risk_flags`, `failure_types`
- `expected_template`: 全部为空，需人工填写

### 批量导出
```bash
POST /api/admin/v1/imports/batches/{batch_id}/export-failure-cases?failure_type=answer_missing
```

> **重要**: expected_template 所有字段必须人工填写，禁止使用 AI 生成答案。

### 导出后处理
导出的 JSON 可放入 `tests/ocr_acceptance/cases/` 下对应样本目录作为新的验收用例；人工补充 expected 后即可被 acceptance runner 识别。真实样本按该目录的 `.gitignore` 规则保留在本地，不提交仓库。

---

## 验收测试

```bash
# 标准模式（需放置真实样本）
python tests/ocr_acceptance/run_acceptance.py --case-dir tests/ocr_acceptance/cases

# 严格模式（发布前）
python tests/ocr_acceptance/run_acceptance.py --case-dir tests/ocr_acceptance/cases --strict

# 输出报告
python tests/ocr_acceptance/run_acceptance.py --case-dir tests/ocr_acceptance/cases --report report.json
```

---

## 发布前检查

```bash
# 离线检查（默认，无需后端）
python scripts/ocr_preflight_check.py

# 详细模式
python scripts/ocr_preflight_check.py --verbose

# 含在线检查
python scripts/ocr_preflight_check.py --api-base-url http://localhost:8000/api/admin/v1

# JSON 格式输出
python scripts/ocr_preflight_check.py --json
```

---

## 恢复失败的导入

1. 检查失败原因（管理端 → 导入任务 → 错误日志）
2. 确认源文件未更改（sha256 校验）
3. 使用 resume 接口恢复：
```bash
POST /api/admin/v1/imports/pipelines/{pipeline_id}/resume
```
4. artifact 存在时自动跳过已完成 stage

---

## 目录安全

| 目录 | 能否手动删除 | 说明 |
|------|-------------|------|
| `.backend_cache/ocr/` | 可（自动重建） | OCR 图片缓存，删除后重新 OCR |
| `.backend_cache/pipeline_artifacts/` | 建议用 API | 正在运行中的 pipeline artifact 被删会导致 resume 失败 |
| `ocr_test/` | 不可 | 回归测试样本，删除后回归无法执行 |

---

## 相关链接

- [[docs/architecture/OCR_FLOW.md|OCR_FLOW]] — OCR 导入流程
- [[docs/architecture/OCR_USAGE.md|OCR_USAGE]] — OCR 使用说明
- [[docs/ocr/TROUBLESHOOTING.md|TROUBLESHOOTING]] — OCR 排障
