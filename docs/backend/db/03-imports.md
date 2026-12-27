# 题目导入

[返回数据库总览](../DB_SCHEMA.md)

## question_imports

```python
class QuestionImport(Base):
    __tablename__ = "question_imports"

    id: int              # PK
    batch_id: str        # 批次 ID（索引）
    source_type: str     # excel / pdf / image / ai 等来源
    source_file: str?    # 源文件名
    subject_id: int?     # FK → subjects.id（索引）
    question_type: str?
    raw_data: dict       # JSON: 原始行数据
    parsed_content: dict?    # JSON: 结构化内容
    parsed_options: dict?    # JSON: 结构化选项
    parsed_answer: str?      # 解析后答案
    parsed_analysis: str?    # 解析后解析
    question_hash: str?      # Level 1 去重 hash（MD5，32 位）
    duplicate_status: str    # normal / possible_duplicate
    duplicate_of_question_id: int?  # 命中的正式题目 ID
    duplicate_of_import_id: int?    # 命中的同批/暂存导入题 ID
    status: str          # pending / approved / rejected（索引）
    review_note: str?    # 审批备注
    question_id: int?    # Integer，审批后关联 questions.id；ON DELETE SET NULL
    reject_reason: str?
    reviewed_by: int?
    reviewed_at: datetime?
    # AI 辅助导题字段（仍需人工审核后才能入库）
    ai_generated: bool
    ai_source: str?
    ai_confidence: float?
    ai_metadata: dict?
    ai_raw_response: str?
    ai_reviewed_at: datetime?
    ai_answer_flag: bool
    # 数学公式图片化
    math_regions: dict?
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| batch_id | String(64) | NOT NULL, INDEX |
| source_type | String(16) | NOT NULL；excel / pdf / image / ai 等来源 |
| source_file | String(256) | NULLABLE |
| subject_id | Integer | FK(subjects.id), NULLABLE, INDEX |
| question_type | String(32) | NULLABLE |
| raw_data | JSON | NOT NULL |
| parsed_content | JSON | NULLABLE |
| parsed_options | JSON | NULLABLE |
| parsed_answer | Text | NULLABLE |
| parsed_analysis | Text | NULLABLE |
| question_hash | String(32) | NULLABLE, INDEX |
| duplicate_status | String(32) | NOT NULL, default="normal", INDEX；`normal` / `possible_duplicate` |
| duplicate_of_question_id | BigInteger | NULLABLE；命中的正式题目 ID |
| duplicate_of_import_id | BigInteger | NULLABLE；命中的暂存导入题 ID |
| status | String(16) | NOT NULL, default="pending", INDEX |
| review_note | Text | NULLABLE |
| question_id | Integer | FK(questions.id, ondelete=SET NULL), NULLABLE；历史发布来源保留 |
| reject_reason | Text | NULLABLE |
| reviewed_by | Integer | NULLABLE |
| reviewed_at | DateTime | NULLABLE |
| ai_generated | Boolean | NOT NULL, default=False；AI 辅助生成/补全标记，仍需人工审核 |
| ai_source | String(32) | NULLABLE |
| ai_confidence | Float | NULLABLE |
| ai_metadata | JSON | NULLABLE |
| ai_raw_response | Text | NULLABLE |
| ai_reviewed_at | DateTime | NULLABLE |
| ai_answer_flag | Boolean | NOT NULL, default=False |
| math_regions | JSON | NULLABLE；数学公式图片化区域信息 |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

---

## import_pipelines / import_pipeline_chunks

PDF/图片导入 Pipeline checkpoint 表（P2-1）。进程重启/内存清理后仍可查询历史 pipeline，
中途失败时按 chunk 粒度断点恢复。

### import_pipelines

```python
class ImportPipeline(Base):
    __tablename__ = "import_pipelines"

    pipeline_id: str        # PK
    source_type: str        # pdf / image
    source_file: str?
    total_pages: int?
    chunk_size: int         # 默认 40
    status: str             # running / paused / completed / failed（索引）
    created_by: str?        # 创建者 openid（索引），用于 resume 校验
    source_sha256: str?     # 源文件哈希，用于 resume 校验
    watermark_snapshot: list|dict?  # JSON: 导入时水印规则快照
    error_message: str?
    started_at: datetime
    updated_at: datetime
    finished_at: datetime?
```

| 字段 | 类型 | 约束 |
|------|------|------|
| pipeline_id | String(64) | PK |
| source_type | String(16) | NOT NULL |
| source_file | String(256) | NULLABLE |
| total_pages | Integer | NULLABLE |
| chunk_size | Integer | NOT NULL, default=40 |
| status | String(16) | NOT NULL, default="running", INDEX |
| created_by | String(64) | NULLABLE, INDEX |
| source_sha256 | String(64) | NULLABLE |
| watermark_snapshot | JSON | NULLABLE |
| error_message | Text | NULLABLE |
| started_at | DateTime | NOT NULL, server_default=now() |
| updated_at | DateTime | NOT NULL, server_default=now(), onupdate |
| finished_at | DateTime | NULLABLE |

### import_pipeline_chunks

```python
class ImportPipelineChunk(Base):
    __tablename__ = "import_pipeline_chunks"

    id: int               # PK
    pipeline_id: str      # FK → import_pipelines.pipeline_id（索引）
    chunk_index: int
    page_start: int
    page_end: int
    status: str           # pending / processing / completed / failed（索引）
    batch_id: str?        # 子导入批次 ID
    question_count: int
    error_message: str?
    started_at: datetime?
    finished_at: datetime?
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| pipeline_id | String(64) | FK(import_pipelines.pipeline_id), NOT NULL, INDEX |
| chunk_index | Integer | NOT NULL |
| page_start | Integer | NOT NULL |
| page_end | Integer | NOT NULL |
| status | String(16) | NOT NULL, default="pending", INDEX |
| batch_id | String(64) | NULLABLE |
| question_count | Integer | NOT NULL, default=0 |
| error_message | Text | NULLABLE |
| started_at | DateTime | NULLABLE |
| finished_at | DateTime | NULLABLE |
| created_at | DateTime | NOT NULL, server_default=now() |
| updated_at | DateTime | NOT NULL, server_default=now(), onupdate |

**唯一约束**: `(pipeline_id, chunk_index)` — `uq_pipeline_chunks_pipeline_index`

---

## import_batch_jobs / import_batch_job_items / batch_job_trace_events

多图片批量导入任务模型。每张图片独立走完整流水线，共享同一 `ImportBatchJob` 任务状态。

### import_batch_jobs

```python
class ImportBatchJob(Base):
    __tablename__ = "import_batch_jobs"
    __table_args__ = (
        Index("ix_import_batch_jobs_request_id", "request_id", unique=True),
    )

    job_id: str           # PK
    request_id: str?      # 请求幂等 ID（唯一索引，并发重复保护）
    source_type: str      # image（预留 pdf）
    subject: str?
    total: int            # 图片总数
    concurrency: int      # 并发数，默认 2
    status: str           # queued / running / completed / failed（索引）
    created_by: str?      # 创建者 openid（索引）
    error_message: str?
    started_at: datetime
    updated_at: datetime
    finished_at: datetime?
    next_event_seq: int   # 原子事件序号计数器，默认 1
```

| 字段 | 类型 | 约束 |
|------|------|------|
| job_id | String(64) | PK |
| request_id | String(64) | NULLABLE, UNIQUE INDEX（ix_import_batch_jobs_request_id） |
| source_type | String(16) | NOT NULL, default="image" |
| subject | String(32) | NULLABLE |
| total | Integer | NOT NULL, default=0 |
| concurrency | Integer | NOT NULL, default=2 |
| status | String(16) | NOT NULL, default="queued", INDEX |
| created_by | String(64) | NULLABLE, INDEX |
| error_message | Text | NULLABLE |
| started_at | DateTime | NOT NULL, server_default=now() |
| updated_at | DateTime | NOT NULL, server_default=now(), onupdate |
| finished_at | DateTime | NULLABLE |
| next_event_seq | Integer | NOT NULL, default=1 |

### import_batch_job_items

```python
class ImportBatchJobItem(Base):
    __tablename__ = "import_batch_job_items"

    id: int               # PK
    job_id: str           # FK → import_batch_jobs.job_id（索引）
    seq: int              # 序号
    source_file: str?
    batch_import_id: str? # 幂等/追踪标识
    image_import_id: str?
    request_id: str?
    status: str           # pending / processing / succeeded / failed（索引）
    ocr_raw_text: str?    # OCR 原始文本缓存
    ocr_cleaned_text: str?# OCR 清洗后文本
    review_batch_id: str? # 对应 review batch ID
    pipeline_id: str?
    question_count: int
    error_message: str?
    started_at: datetime?
    finished_at: datetime?
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| job_id | String(64) | FK(import_batch_jobs.job_id), NOT NULL, INDEX |
| seq | Integer | NOT NULL |
| source_file | String(256) | NULLABLE |
| batch_import_id | String(64) | NULLABLE |
| image_import_id | String(64) | NULLABLE |
| request_id | String(64) | NULLABLE |
| status | String(16) | NOT NULL, default="pending", INDEX |
| ocr_raw_text | Text | NULLABLE |
| ocr_cleaned_text | Text | NULLABLE |
| review_batch_id | String(64) | NULLABLE |
| pipeline_id | String(64) | NULLABLE |
| question_count | Integer | NOT NULL, default=0 |
| error_message | Text | NULLABLE |
| started_at | DateTime | NULLABLE |
| finished_at | DateTime | NULLABLE |
| created_at | DateTime | NOT NULL, server_default=now() |
| updated_at | DateTime | NOT NULL, server_default=now(), onupdate |

**唯一约束**: `(job_id, seq)` — `uq_batch_job_items_job_seq`；`(batch_import_id, image_import_id)` — `uq_batch_import_id_image`

### batch_job_trace_events

Append-only trace event log。增量读取使用 `id`（auto-increment PK），
`seq` 是向后兼容字段（job 级事件仍依赖 `next_event_seq` 递增）。

```python
class BatchJobTraceEvent(Base):
    __tablename__ = "batch_job_trace_events"

    id: int               # PK（增量读取依据）
    job_id: str           # FK → import_batch_jobs.job_id（索引）
    item_seq: int?        # None = job 级事件
    request_id: str?
    image_import_id: str?
    batch_import_id: str?
    seq: int              # 向后兼容字段（job 级事件使用）
    step: str             # upload / ocr / pipeline / merge / done / error
    status: str           # running / success / failed
    message: str
    duration_ms: int?
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement（增量读取依据） |
| job_id | String(64) | FK(import_batch_jobs.job_id), NOT NULL, INDEX |
| item_seq | Integer | NULLABLE |
| request_id | String(64) | NULLABLE |
| image_import_id | String(64) | NULLABLE |
| batch_import_id | String(64) | NULLABLE |
| seq | Integer | NOT NULL（向后兼容字段；job 级事件使用） |
| step | String(32) | NOT NULL |
| status | String(16) | NOT NULL |
| message | String(512) | NOT NULL, default="" |
| duration_ms | Integer | NULLABLE |
| created_at | DateTime | NOT NULL, server_default=now() |

**唯一约束**: `(job_id, seq)` — `uq_trace_events_job_seq`

---
