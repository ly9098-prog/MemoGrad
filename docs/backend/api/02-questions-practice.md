# 题库与练习

[← 返回 API 规范索引](../API_SPEC.md)

## 题库

### GET `/questions`

题目列表（分页）。

| 参数 | 类型 | 说明 |
|------|------|------|
| subject_id | int? | 筛选科目 |
| question_type | string? | 筛选题型 |
| page | int | 默认 1 |
| page_size | int | 默认 20，最大 100 |

### POST `/questions`

创建题目。

```json
{
  "subject_id": 2,
  "question_type": "choice",
  "content": {"text": "题干..."},
  "options": {"A": "选项A", "B": "选项B", "C": "选项C", "D": "选项D"},
  "answer": "A",
  "analysis": "解析内容",
  "knowledge_points": ["导数", "求导公式"],
  "difficulty": 3,
  "source": "来源",
  "year": 2024
}
```

### GET `/questions/random`

| 参数 | 类型 | 说明 |
|------|------|------|
| subject_id | int? | 科目筛选 |
| question_type | string? | 题型筛选 |
| exclude_ids | string? | 排除的题目 ID，逗号分隔 |

### GET `/questions/{id}/detail`

题目详情（含答案和解析）。仅已答过该题的用户可访问，未答过返回 403。

```json
{
  "id": 1,
  "subject_id": 2,
  "subject_code": "math2",
  "subject_name": "数学二",
  "question_type": "choice",
  "content": {"text": "题干"},
  "options": {"A": "...", "B": "...", "C": "...", "D": "..."},
  "answer": "A",
  "analysis": "解析内容",
  "knowledge_points": ["导数"]
}
```

---

## 练习

### GET `/practice/questions`

获取刷题列表（不含答案）。知识点由 `question_knowledge_points` 关联表按 `position` 排序加载。

| 参数 | 类型 | 默认 | 说明 |
|------|------|------|------|
| subject_id | int | **必填** | 科目 ID（支持父级科目聚合） |
| include_children | bool | true | 是否包含子科目（父级科目 + sequential 报 400） |
| count | int | 20 | 题目数量，1-50 |
| mode | string | random | random / sequential / smart / similar |
| knowledge_point | string? | - | 知识点筛选（normalized_name 精确匹配，逗号分隔 = AND），传 `knowledge_point`；与 `knowledge_point_id` 互斥 |
| knowledge_point_id | int? | - | 知识点 ID 精确筛选（canonical `KnowledgePoint.id`，≥1）；必须为活跃知识点、属于请求科目范围且在活跃考纲内，否则返回 404；与 `knowledge_point` 同时传返回 400，也不可与 `question_ids` 混用 |
| include_descendants | bool | false | 仅与 `knowledge_point_id` 联用；true 时范围为该节点加经活跃 `parent` 边可达的活跃考纲后代（BFS 闭包，按考纲 `sort_order` 排序）；仅支持 `random` 模式；单独传 `include_descendants=true` 返回 400 |
| exclude_answered | bool | false | 是否排除已做题 |
| no_repeat_days | int? | - | 最近 N 天不重复，1-365 |
| use_leitner | bool | true | 是否启用 Leitner 到期过滤；关闭后仍保留 `exclude_answered` / `no_repeat_days` 约束 |
| source_question_id | int? | - | similar 模式的相似源题 ID |
| smart_strategy | string | weakness_vector | smart 模式策略 |

`use_leitner` 对 `smart` / `similar` 模式同样生效：候选召回完成后，由发题签发层按 `next_review_at` 做到期过滤，并在数量不足时用随机到期候选补齐。

按知识点练习（`knowledge_point_id`）的规则：

- 知识点必须属于请求的科目范围（含 `include_children` 解析后的科目集合）、为活跃知识点且在活跃考纲内；不存在、停用、跨科目或不在活跃考纲时返回 404，不静默回退到整科目题池。
- `knowledge_point_id` 与按名称匹配的 `knowledge_point` 互斥（同时传返回 400）；`include_descendants=true` 需要 `knowledge_point_id` 且当前仅支持 `random` 模式（否则返回 400）；与定向 `question_ids` 混用返回 400。
- `include_descendants=false` 只取该知识点；`true` 取该节点及经全部活跃 `parent` 边可达的活跃考纲后代。多父边或被展示树拒绝的环会让实际范围大于知识地图展示树的 `subtree_trainable_question_count`，差异记录见 [知识图谱兼容基线](../../architecture/KNOWLEDGE_GRAPH_COMPATIBILITY.md)。
- 命中知识点范围时，响应返回 `knowledge_scope`：`root_knowledge_point_id`、`root_name`、`include_descendants`、`knowledge_point_count`（解析后的节点数）。题量统计是题库存量，不保证本次发题数。
- Web 用户端 `/practice/knowledge` 页面使用 `subject_id`、`mode=random`、`count`（5/10/20/30/40/50）、`knowledge_point_id`、`include_descendants`（父节点 `1`、叶子 `0`）、`include_children=1`、`use_leitner=true`；提交仍走 `POST /practice/batch-submit`。

```json
// Response
{
  "questions": [
    {
      "id": 1,
      "subject_id": 2,
      "subject_code": "math2",
      "subject_name": "数学二",
      "question_type": "choice",
      "content": {"text": "题干"},
      "options": {"A": "...", "B": "...", "C": "...", "D": "..."},
      "knowledge_points": ["导数"],
      "difficulty": 3,
      "image_url": null,
      "trace_id": "trace-xxx",
      "recommend_reason": null,
      "recommend_score": null,
      "strategy": null,
      "similarity": null
    }
  ],
  "total": 10,
  "mode": "random",
  "trace_id": "trace-xxx",
  "request_id": null
}
```

### GET `/practice/subjects`

公共学习科目目录（动态，不硬编码），采用可选身份，不含个人数据。不按游客题池裁剪，供番茄钟等科目选择器浏览；高数、线性代数等沿用现有学习科目范围规则。返回数组，不包裹 `items`。游客刷题仍使用 `/guest/practice/subjects`，仅展示实际具有合格题目的科目；正式出题、提交与番茄钟计时接口仍要求身份。

2026-11-13 本地修复：408、高数、线代、英语、政治统一遵守 Admin `/subjects` 的 `is_active`；停用科目及禁用祖先下的科目不进入目录，也不能用旧 ID 新开刷题或专注。额外科目不再因历史迁移被特殊放行。后端目录保留 24h 共享缓存及 Admin 成功提交后的失效机制，缓存键升级为 `practice:subject_tree:student:v2` 以隔离旧规则缓存。番茄钟每次加载科目时请求当前目录，不再以本地 24h 缓存跳过请求；历史统计归属保持原有规则。尚未部署，线上及真机待验收。

祖先链检查启停状态、存在性与循环引用；合法的自定义分类编码不作为隐藏启用叶子的理由，例如启用的 `languages → english` 仍返回英语。自定义分类自身是否进入公共目录沿用现有学习范围规则。

### GET `/practice/knowledge-states`

查询当前用户所有知识点掌握状态（跨科目汇总）。

| 参数 | 类型 | 默认 | 说明 |
|------|------|------|------|
| status | string? | - | 过滤：weak / normal / good / mastered / observing / possible_weak / possible_mastered |
| limit | int | 50 | 返回条数，1-200 |

```json
// Response
{
  "items": [
    {
      "knowledge_point_id": 1,
      "knowledge_point": "导数",
      "mastery_score": 60.0,
      "confidence": 0.8,
      "label": "good",
      "answer_count": 10,
      "correct_count": 8,
      "wrong_count": 2,
      "recent_wrong_count": 1,
      "last_practiced_at": "2026-05-24T12:00:00"
    }
  ],
  "total": 1
}
```

### GET `/practice/weak-knowledge-points`

查询用户明确薄弱的知识点（mastery_score < 40 且 confidence >= 0.3），供 V4 智能推荐使用。

| 参数 | 类型 | 默认 | 说明 |
|------|------|------|------|
| limit | int | 20 | 返回条数，1-100 |

### POST `/practice/submit`

单题提交答案。

```json
// Request
{
  "question_id": 1,
  "user_answer": "A",
  "used_time": 30,
  "request_id": "optional-idempotency-key"   // 可选
}

// Response
{
  "question_id": 1,
  "is_correct": true,
  "correct_answer": "A",
  "analysis": "解析内容",
  "knowledge_points": ["导数"],
  "is_wrong_added": false
}
```

### POST `/practice/batch-submit`

批量提交答案。必须携带服务器签发的 `batch_token`、显式 `skipped_question_ids` 和完整 `session`；`session.request_id` 绑定该批次，用于 `(user_id, request_id)` 幂等去重。旧客户端兼容仅指可省略下述 `answer_timing`，不代表可省略现有签名批次协议。

2026-11-27 本地实现：普通练习 `answers[]` 新增可选 `answer_timing`；不增加请求次数。复习、考试与游客接口不变。格式校验失败返回422；服务内部直接调用的非法数据返回ValueError（路由映射400）。已提交request_id对应的采集数据改变，返回既有409冲突。

```json
{
  "version": 1,
  "first_answered_at": "2026-11-27T00:00:00.000Z",
  "last_answered_at": "2026-11-27T00:00:03.000Z",
  "first_answer_seq": 1,
  "last_answer_seq": 4,
  "clock_status": "client_reported"
}
```

首次为首次非空交互，最后为最近一次实际答案变化（含清空）；序号是整组题共享的正整数，最大JS安全整数，不代表题目下发顺序。仅已完成提交题携带。时间必须有时区，服务端规范化UTC且保留微秒精度。`clock_status` 只能为 `client_reported` 或 `clock_anomaly`；后者允许设备时间倒退，序号仍须不倒退。客户端时间不参与身份、token校验、判题、耗时或复习安排。无采集保持v3提交指纹，有采集为v4；详见[提交兼容基线](../../architecture/PRACTICE_SUBMISSION_COMPATIBILITY.md)。

```json
// Request
{
  "batch_token": "<服务器签发的批次凭据>",
  "skipped_question_ids": [],
  "answers": [
    {"question_id": 1, "user_answer": "A", "used_time": 30},
    {"question_id": 2, "user_answer": "C", "used_time": 45}
  ],
  "session": {
    "request_id": "uuid-v4",
    "subject_id": 2,
    "mode": "random",
    "started_at": "2026-08-09T10:00:00Z",
    "finished_at": "2026-08-09T10:15:00Z",
    "duration_sec": 900,
    "question_count": 2,
    "answered_count": 2,
    "status": "completed"
  }
}

// Response
{
  "results": [
    {"question_id": 1, "is_correct": true, "correct_answer": "A", "analysis": "...", "knowledge_points": [], "is_wrong_added": false},
    {"question_id": 2, "is_correct": false, "correct_answer": "C", "analysis": "...", "knowledge_points": [], "is_wrong_added": false}
  ],
  "total_correct": 1,
  "total_wrong": 1,
  "trace_id": "trace-xxx"
}
```

### GET `/practice/session/knowledge-summary`

按 `session.request_id` 查询本次练习的异步投影状态与知识点变化；只能读取当前用户的已完成会话，不存在或属于其他用户时返回 404。响应中的 `status` 是现有投影完成契约：

- `processing`：本次会话至少有一条 `practice_records` 仍为 `projection_state=pending`，`projection_pending_count` 给出剩余条数；此时不得把 `points` 或章节掌握变化当作最终值。
- `ready`：本次会话记录均已投影完成，返回章节与知识点变化；客户端此时应使 `knowledge-map` 查询缓存失效或重新读取。
- `unavailable`：会话不是按知识点/章节范围发起，或旧会话缺少可投影范围，没有知识点变化结果。

该接口不返回队列内部的 outbox/task 状态，也不承诺固定完成时间；它只反映当前用户的业务投影回执。现有 Web 结果页在 `processing` 时每 2 秒轮询、最多 3 次（约 6 秒），超过后显示“知识点仍在汇总中”。若客户端需要在返回知识点页后立即看到更新，应在轮询到 `ready` 后再导航或失效 `knowledge-map` 缓存；仅在后端提交成功时提前失效会在投影完成前把 0 计数重新写入缓存并保持到 `staleTime` 过期。

### GET `/practice/stats`

刷题统计。

| 参数 | 类型 | 默认 | 说明 |
|------|------|------|------|
| days | int | 7 | 统计天数，1-365 |

```json
{
  "total_answered": 150,
  "total_correct": 120,
  "accuracy": 0.8,
  "by_subject": [
    {"subject_id": 2, "subject_code": "math2", "subject_name": "数学二", "answered": 100, "correct": 85, "accuracy": 0.85}
  ],
  "daily_stats": [
    {"date": "2026-05-24", "answered": 20, "correct": 16}
  ],
  "current_streak": 3
}
```

### GET `/practice/records`

练习记录列表（分页，每道题一条记录）。

| 参数 | 类型 | 说明 |
|------|------|------|
| subject_id | int? | 筛选科目 |
| page | int | 默认 1 |
| page_size | int | 默认 20，最大 100 |

```json
// Response
{
  "items": [
    {
      "id": 1,
      "question_id": 5,
      "subject_id": 2,
      "subject_code": "math2",
      "subject_name": "数学二",
      "question_type": "choice",
      "user_answer": "A",
      "is_correct": true,
      "used_time": 25,
      "answered_at": "2026-05-24T12:00:00"
    }
  ],
  "total": 150,
  "page": 1,
  "page_size": 20
}
```

---
