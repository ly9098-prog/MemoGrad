# 知识点、题库导入与代码 RAG

[← 返回 API 规范索引](../API_SPEC.md)

## 知识点

### GET `/knowledge-points`

知识点列表（按科目分组）。

| 参数 | 类型 | 说明 |
|------|------|------|
| subject_id | int? | 筛选科目 |

### GET `/knowledge-points/tree`

知识点树形结构。

| 参数 | 类型 | 说明 |
|------|------|------|
| subject_id | int? | 筛选科目 |

### POST `/knowledge-points`

创建知识点。

```json
{
  "name": "导数",
  "subject_id": 2,
  "parent_id": null
}
```

### DELETE `/knowledge-points/{id}`

删除知识点。

---

## 题库导入

### GET `/import/template`

下载 Excel 导入模板（返回 .xlsx 文件）。

### POST `/import/pipeline/upload`

统一导入入口（Excel / PDF / TXT / 图片），异步返回 `pipeline_id`，通过 `GET /import/pipelines/{pipeline_id}` 查询进度。

| 参数 | 类型 | 说明 |
|------|------|------|
| file | multipart | .xlsx / .xls / .pdf / .txt / 图片 |
| subject_id | int? | 科目 ID（与 `subject` 二选一） |
| subject | string? | 科目 code（如 `math2`，已废弃为别名，优先用 `subject_id`） |
| import_mode | string | `auto` / `book` / `exam`，默认 `auto` |
| enable_ai_repair | bool | 默认 true |
| confidence_threshold | float | 默认 0.6 |
| page_start / page_end | int? | PDF 页范围（可选） |

```json
// Response
{
  "pipeline_id": "pipeline_20260522_120000_abc123",
  "status": "queued",
  "source_type": "pdf",
  "page_range": {"start": 1, "end": 40}
}
```

### GET `/import/pipelines/{pipeline_id}`

查询导入管线状态。状态读取顺序：先查 legacy `get_pipeline_status`，再查 Redis `import:image:pipeline:{pipeline_id}`，最后回退到同进程内存 `_image_pipeline_store`；只有 legacy 与 image 状态都缺失时返回 404。

图片导入状态写入时先更新内存，再 best-effort 写入 Redis，TTL 为 86400 秒。配置 `REDIS_URL` 后可跨 worker 短期共享状态，并在 TTL 内支持重启恢复；未配置或 Redis 不可用时仅保证同进程内存回退，不保证跨 worker / 重启恢复。

`PipelineStatusResponse` 会附带 OCR 运行时、文本与切题诊断字段：`ocr_enabled`、`paddleocr_available`、原始/清洗后文本长度、行数、预览、长度/行数差值、OCR stats、`normalized_block_count`、`text_block_count`、`raw_question_count`、`raw_questions_preview`、`fallback_created`、`failure_reason`。

图片导入会在入队前校验 `OCR_ENABLED` 与 PaddleOCR 可用性。失败分类当前包括：`ocr_empty_text`（OCR 未识别到文本）、`text_present_but_split_failed`（有文本但切题失败）、`missing_options`（选择题选项缺失）、`pipeline_failed`（管线失败）；切题 fallback 原因包括 `text_present_but_no_question_boundary`、`no_text_blocks`。

| 字段 | 说明 |
|------|------|
| status | 图片导入终态为 `completed` / `failed`；非终态包括 `queued` / `ocr_running` / `parsing` |

前端轮询应仅在 `completed` 或 `failed` 时停止。

### POST `/import/pipelines/{pipeline_id}/resume`

既有 PDF 恢复入口，要求 App 域 `import:write` 权限，且请求者必须是该流水线 `created_by`。无创建者的 legacy 任务返回 403，使用 Admin 恢复路径处理；不能混用 Admin JWT。

接收 multipart `file`，仅接受非空 PDF；验证文件页数和已有 SHA-256，保留可选 `subject`、`enable_ai_repair=true`、`confidence_threshold=0.6`。仅允许 `paused`／`failed`；没有待恢复 chunk 时返回原状态和空 `resumed_chunks`，否则返回 `{pipeline_id,status:"running",resumed_chunks}`。

2026-11-18 内部修复：入队前按观察到的 task／owner／generation 原子预留新的 `resume` fence；队列拒绝或异常时只补偿仍属于本次预留的记录，已开始的新 worker 不被补偿回滚。旧 worker 无权重新初始化或写回新任务。公开 HTTP 契约未新增字段，不削弱创建者、文件校验与人工审核边界。

### GET `/import/batches`

导入批次列表。

### GET `/import/batches/{batch_id}`

批次详情（该批次所有待审核题目）。

导入题目 item 会返回 Level 1 重复检测字段：

| 字段 | 类型 | 说明 |
|------|------|------|
| question_hash | string? | 标准化题干/选项/答案生成的 32 位 MD5 hash |
| duplicate_status | string | `normal` / `possible_duplicate` |
| duplicate_of_question_id | int? | 命中的正式题目 ID |
| duplicate_of_import_id | int? | 命中的暂存导入题 ID |

### 导入审核（管理端，不在此处）

> 2026-08-10 同步：导入题目的人工审核（通过/拒绝/批量审核/发布）是**管理端接口**（`/api/admin/v1/imports/...`，权限 `import:write`），不在小程序端 `/api/v1` 暴露。历史文档化的 `PUT /import/questions/{id}` 与 `POST /import/batches/{batch_id}/approve` 已迁出，权威说明见 `docs/admin/ADMIN_API_SPEC.md` §3.8。
>
> 小程序端保留：`GET /import/template`、`POST /import/pipeline/upload`、`GET /import/pipelines/{pipeline_id}`、`POST /import/pipelines/{pipeline_id}/resume`、`GET /import/batches`、`GET /import/batches/{batch_id}`。

---

## 代码 RAG

### GET `/rag/search`

检索最相关的前端+后端模块。

| 参数 | 类型 | 说明 |
|------|------|------|
| query | string | 检索关键词 |
| top_k | int | 返回条数，默认 3 |

### GET `/rag/context`

构建结构化上下文（前后端分离）。

| 参数 | 类型 | 说明 |
|------|------|------|
| query | string | 检索关键词 |

---
