# 知识点、题库导入与代码 RAG

[← 返回 API 规范索引](../API_SPEC.md)

## 知识点

### 学生端 408 知识地图（canonical）

以下接口面向已登录普通学习者，不提供 Admin 写权限，也不使用旧 `tags` 树。鉴权沿用学习者用户 JWT：缺少 Bearer 凭证、无效或过期 Token 返回 401，非法路径 ID 返回 422；非核心/停用科目、停用或不在活跃考纲的知识点返回 404。响应中的个人状态与答题统计均按当前用户 `users.id` 隔离；`attempt_count`、`correct_count`、`wrong_count` 是当前节点自身 `UserKnowledgeState` 的累积观测次数，`subtree_attempt_count`、`subtree_correct_count`、`subtree_wrong_count` 是当前节点及其展示树后代节点各自观测次数之和。两组字段都按知识点累计，同题或跨知识点可能重复，不是去重题量；另提供 `accuracy`（0–1 比例）、`recent_wrong_count` 和 `last_practiced_at`。知识点可练题量只统计活跃考纲内、活跃知识点、活跃且审核通过的同科目可作答题目的当前不可变版本。

#### GET `/knowledge-map/overview`

返回 408 四个核心科目的知识地图汇总。无有效 408 范围或活跃考纲时返回 `scope_ready=false` 与空 `subjects`，不回退旧目录或按名称推断。`scope_ready` 只表示 canonical 科目与活跃考纲就绪，不保证考纲成员或可练题非空；已就绪的空考纲仍返回四科零计数。

顶层响应字段为 `scope`、`syllabus_version`、`scope_ready`、`subjects`；接口不分页。

`subjects[]` 字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| subject_id / subject_code / subject_name | int / string / string | 核心科目身份 |
| status | string | `no_data / insufficient / weak / developing / good / mastered` |
| mastery_score / confidence | float? / float | 可靠知识点聚合的掌握分与置信度 |
| total_knowledge_points | int | 活跃考纲内知识点总数 |
| trainable_knowledge_points | int | 至少有一道可练题的知识点数 |
| trainable_question_count | int | **新增**：活跃考纲内按题目去重后的可练题总数，不是知识点数量 |
| observed_knowledge_points / reliable_knowledge_points | int | 有答题记录的 / 达到置信度门槛的知识点数 |
| weak_knowledge_points | int | 可靠薄弱知识点数 |
| attempt_count / correct_count | int | 已答 / 答对观测次数；科目汇总不返回 `wrong_count` |
| accuracy | float? | 正确率，0–1 比例 |
| coverage_ratio | float | 可练知识点中达到可靠观测门槛的比例，0–1；历史可靠状态对应的知识点当前无可练题时，不计入覆盖率分子 |

```json
{
  "scope": "exam408",
  "syllabus_version": {
    "id": 1,
    "code": "408-2026",
    "name": "2026 计算机考研 408",
    "effective_year": 2026
  },
  "scope_ready": true,
  "subjects": [
    {
      "subject_id": 10,
      "subject_code": "data_structure",
      "subject_name": "数据结构",
      "status": "developing",
      "mastery_score": 62.5,
      "confidence": 0.72,
      "total_knowledge_points": 120,
      "trainable_knowledge_points": 110,
      "trainable_question_count": 420,
      "observed_knowledge_points": 35,
      "reliable_knowledge_points": 28,
      "weak_knowledge_points": 4,
      "attempt_count": 180,
      "correct_count": 122,
      "accuracy": 0.6778,
      "coverage_ratio": 0.2545
    }
  ]
}
```

#### GET `/knowledge-map/subjects/{subject_id}`

返回单个 408 核心科目的有序扁平知识点节点，前端按 `parent_id`、`depth`、`ancestor_ids` 还原目录。响应顶层包含 `scope`、`syllabus_version`、`subject`、`root_count`、`max_depth`、`parented_knowledge_points`、`parent_coverage_ratio` 与 `nodes`；其中 `subject` 复用科目汇总模型，因此也包含 `trainable_question_count`。仅接受活跃 `exam408` 根下的四个核心科目；科目不存在、停用、不在当前产品范围或缺少活跃考纲时返回 404；范围已就绪但本科目无活跃知识点时返回 200、空 `nodes` 与零计数。接口不提供目录分页。

每个 `nodes[]` 保留现有节点身份、父子层级、个人状态与子树统计字段；新增 `subtree_trainable_question_count`：

| 字段 | 类型 | 说明 |
|---|---|---|
| knowledge_point_id / name / aliases / description / difficulty_level | mixed | 节点身份与展示信息 |
| parent_id / depth / child_count / direct_child_count / has_children / is_leaf / descendant_count / ancestor_ids | mixed | 有序扁平节点对应的层级关系 |
| trainable_question_count | int | 仅直接关联当前节点的去重可练题量 |
| subtree_trainable_question_count | int | **新增**：当前节点及展示树后代节点关联题目按 `question_id` 去重后的总数；展示树仅纳入活跃考纲内的活跃知识点与活跃父子边，并按来源优先级选取单父节点且拒绝环；叶子节点与直接题量一致 |
| subtree_total_knowledge_points / subtree_trainable_knowledge_points | int | 子树知识点数 / 其中有可练题的知识点数 |
| subtree_observed_knowledge_points / subtree_reliable_knowledge_points / subtree_weak_knowledge_points | int | 子树观测与可靠性统计；都是知识点数，不是题数 |
| subtree_attempt_count / subtree_correct_count / subtree_wrong_count | int | 当前节点及展示树后代节点各自 `UserKnowledgeState` 观测次数之和；与直接字段同为按知识点累计，跨知识点可能重复，不是去重题量 |
| subtree_status / subtree_mastery_score / subtree_confidence / subtree_coverage_ratio | mixed | 子树掌握状态与覆盖率 |
| status / mastery_score / confidence | mixed | 当前节点个人掌握状态；无数据或证据不足时 `mastery_score` 可为 `null` |
| attempt_count / correct_count / wrong_count / accuracy / recent_wrong_count / last_practiced_at | mixed | 已答、答对、答错、正确率（0–1）及最近练习信息 |

```json
{
  "knowledge_point_id": 1,
  "name": "线性表",
  "parent_id": null,
  "depth": 0,
  "direct_child_count": 1,
  "descendant_count": 1,
  "ancestor_ids": [],
  "trainable_question_count": 0,
  "subtree_trainable_question_count": 1,
  "subtree_trainable_knowledge_points": 1,
  "subtree_status": "no_data",
  "status": "no_data",
  "mastery_score": null,
  "confidence": 0.0,
  "attempt_count": 0,
  "correct_count": 0,
  "wrong_count": 0,
  "subtree_attempt_count": 0,
  "subtree_correct_count": 0,
  "subtree_wrong_count": 0,
  "accuracy": null,
  "recent_wrong_count": 0
}
```

#### GET `/knowledge-map/points/{knowledge_point_id}`

返回当前活跃考纲知识点的详情、层级引用、关系、最近答题与 `practice_route_params`。知识点不在活跃考纲或不属于 408 范围时返回 404。响应新增同口径的 `subtree_attempt_count`、`subtree_correct_count`、`subtree_wrong_count`，既有字段语义不变。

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
