# 番茄钟、408 考试、公式与游客体验

[← 返回 API 规范索引](../API_SPEC.md)

## 番茄钟

### POST `/pomodoro/start`

开始番茄会话。已有进行中的会话时返回 409。

```json
// Request
{
  "subject_id": 2,
  "allocation_mode": "single",
  "chapter_id": null,
  "preset": "standard",        // standard / long / custom / debug / free
  "work_duration": 25,
  "break_duration": 5,
  "notification_enabled": false
}
```

`allocation_mode` 可省略，默认 `single`。选择 408 父级进行综合计时时传
`equal_408_core_v1`；服务端校验四个有效核心叶子，并在同一事务写入四条
`2500` 基点分配。会话响应、活动会话和历史中的 `subject_allocations` 保存科目
快照。科目分布按实际专注秒数逐统计日拆分后再按权重分配；全局会话次数仍只计
一个番茄。科目汇总的 `participation_sessions` 表示参与专注次数，综合番茄会在
四科各参与一次，因此不能相加推导全局番茄数。旧会话仍按原 `subject_id` 单科
100% 统计。

### POST `/pomodoro/{session_id}/complete`

完成会话。`actual_duration` 由服务端权威计算（请求体可为空）。

### POST `/pomodoro/{session_id}/interrupt`

中断会话（status → interrupted）。

### POST `/pomodoro/{session_id}/pause`

暂停会话（幂等；记录 pause interval）。

### POST `/pomodoro/{session_id}/resume`

恢复会话（幂等；重算暂停总时长与倒计时终点）。

### GET `/pomodoro/active`

当前进行中的会话（running / paused），无则返回 null。

### GET `/pomodoro/settings` · PUT `/pomodoro/settings`

获取/更新番茄钟设置。

```json
// PUT Request
{ "day_start_minute": 0 }
```

### GET `/pomodoro/stats`

今日/本周番茄统计卡片（timer 页）。仅统计已结束的 `completed` / `interrupted`
会话；仍处于 `running` / `paused` 的会话通过 `/pomodoro/active` 查询，不计入统计。

```json
{
  "today_sessions": 2,
  "today_duration_sec": 1800,
  "week_sessions": 10,
  "week_duration_sec": 9000,
  "today_date": "2026-08-09",
  "week_start_date": "2026-08-04",
  "day_start_minute": 0,
  "day_start_time": "00:00"
}
```

### GET `/pomodoro/daily-summary`

指定学习日的每日小结（含科目分组）。统计只包含已结束的 `completed` /
`interrupted` 会话，运行中的计时不会提前计入。

| 参数 | 类型 | 说明 |
|------|------|------|
| date | string? | YYYY-MM-DD，默认当前学习日 |

```json
{
  "date": "2026-08-09",
  "timezone": "Asia/Shanghai",
  "day_start_minute": 0,
  "day_start_time": "00:00",
  "sessions": 5,
  "duration_sec": 3600,
  "subjects": [
    {"subject_id": 2, "subject_code": "math2", "subject_name": "数学二", "sessions": 3, "participation_sessions": 3, "duration_sec": 2400}
  ]
}
```

### GET `/pomodoro/statistics-overview`

统计页首屏聚合：`stats` + `trends` + `daily_summary` 一次返回（单次窗口加载 + 单次归因）。统计时长混入刷题会话（PracticeSession.duration_sec，排除番茄已计时区间避免 double count）。统计只包含已结束的 `completed` / `interrupted` 会话；`running` / `paused` 会话结束后才进入聚合。

| 参数 | 类型 | 说明 |
|------|------|------|
| date | string? | YYYY-MM-DD，默认当前学习日 |

```json
{
  "stats": { "today_sessions": 2, "today_duration_sec": 1800, ... },
  "trends": [
    {"date": "2026-08-03", "sessions": 1, "duration_sec": 1500}
  ],
  "daily_summary": { "date": "2026-08-09", "sessions": 5, "duration_sec": 3600, "subjects": [...] }
}
```

### GET `/pomodoro/history`

统计页统一学习记录（分页），番茄会话与刷题会话混排：PomodoroSession + PracticeSession 按 start_time UNION DESC 全局翻页。每条记录带跨来源唯一 `record_key`（`pomodoro:<id>` / `practice:<id>`）。

| 参数 | 类型 | 说明 |
|------|------|------|
| page | int | 默认 1 |
| page_size | int | 默认 20，最大 100 |
| date | string? | YYYY-MM-DD 按学习日过滤 |

```json
{
  "items": [
    {
      "record_key": "pomodoro:12",
      "record_type": "pomodoro",      // pomodoro / practice
      "id": 12,
      "user_id": 1,
      "subject_id": 2,
      "subject_code": "math2",
      "subject_name": "数学二",
      "start_time": "2026-08-09T10:00:00",
      "end_time": "2026-08-09T10:25:00",
      "actual_duration": 1500,
      "status": "completed",
      "preset": "standard"
    },
    {
      "record_key": "practice:7",
      "record_type": "practice",
      "id": 7,
      "user_id": 1,
      "subject_id": 2,
      "subject_code": "math2",
      "subject_name": "数学二",
      "start_time": "2026-08-09T09:30:00",
      "end_time": "2026-08-09T09:45:00",
      "actual_duration": 900,
      "status": "completed",
      "preset": null
    }
  ],
  "total": 30,
  "page": 1,
  "page_size": 20
}
```

> 2026-08-10 更新原因：同步 practice/pomodoro 接口（subject_id 化、session 可选、stats by_subject 结构、history 混排、statistics-overview、knowledge-states/weak-knowledge-points/subjects 新接口）

---

## 408 考试

用户 JWT。前缀 `/api/v1/exams`。只服务已发布且 `is_active` 的选择题卷。试卷类型 `past_exam_choice` / `mock_choice`。作答状态 `in_progress` / `submitted` / `expired` / `abandoned`。

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/exams/papers` | 已发布试卷摘要：题量、总分、最近一次非 abandoned 尝试、最好成绩 |
| GET | `/exams/papers/{paper_id}` | 试卷详情，含科目分布 |
| POST | `/exams/papers/{paper_id}/attempts` | 开始或幂等恢复。body：`request_id`（去空白后 8–128 字符）。同一用户同一试卷同时只能有一份 `in_progress` |
| GET | `/exams/attempts/{attempt_id}` | 作答视图：题目（不含答案）、已保存答案、剩余时间 |
| PATCH | `/exams/attempts/{attempt_id}/answers/{item_id}` | 保存一题。`selected_answer` / `marked_for_review` / `used_time` 至少一项；用时上限 6 小时 |
| POST | `/exams/attempts/{attempt_id}/abandon` | 放弃进行中的尝试，返回 `{id, status:"abandoned"}` |
| POST | `/exams/attempts/{attempt_id}/submit` | 交卷。`answers` 可空；非空时在同一事务写入尚未单独保存的答案再判分 |
| GET | `/exams/attempts/{attempt_id}/result` | 成绩、科目分解、逐题对错与解析 |
| GET | `/exams/history/overview` | 汇总 + 分页历史。`limit` 1–50 默认 20，`offset` ≥ 0 |
| GET | `/exams/history` | 历史列表。`limit` 1–100 默认 50 |

规则：

- 找不到试卷或尝试：404。状态不允许（已交卷再改答案、重复放弃等）：409。参数不合法：422。
- 超过试卷 `duration_sec` 后，读/写入口会把进行中的尝试收成 `expired`。没有时长的试卷不会按这个规则过期。
- `abandoned` 不作为「最近尝试」，也不出现在历史列表。小程序本地草稿离开作答页 60 分钟失效；这是客户端缓存，不是服务端定时任务。待提交快照在本地保留 7 天。
- 作答题目绑定 `question_version_id`。V1 试卷题只接受 `single_choice`。
- 软删除的试卷不会出现在已发布列表（删除时改为非 active，且状态变为 `archived`）。

---

## 公式与速记卡

用户端前缀 `/api/v1/formulas`。公式数据仍按数据库中的真实 subject 分类存储；查询层额外支持逻辑学科 `math`。

### 数学逻辑学科契约

| 展示名 | 查询 `subject_code` | 实际查询范围 |
|--------|---------------------|--------------|
| 数学 | `math` | `elementary_math` + `math2_high_math` |

- `math` 只用于查询聚合，不会创建或迁移公式分类数据。
- `elementary_math`、`math2_high_math` 的原有精确查询行为保持不变。
- 聚合范围在同一 SQL 查询中参与其他过滤、全局排序、分页和 `total` 统计；不是分别分页后在应用层拼接。

| 方法 | 路径 | `subject_code=math` 行为 |
|------|------|--------------------------|
| GET | `/formulas` | 在初等数学与高等数学联合结果集中执行搜索、标签/分类、卡片类型、收藏、排序和分页 |
| GET | `/formulas/favorites/list` | 返回当前用户在联合范围内的收藏公式 |
| GET | `/formulas/random/next` | 从联合范围内随机选择下一条，保留 `exclude_ids` 等过滤 |
| GET | `/formulas/catalog` | 返回单一逻辑 subject 节点 `{code: "math", name: "数学"}`，其章节同时覆盖两个真实 subject |

`GET /formulas/catalog` 新增可选查询参数 `subject_code`。不传该参数时保持原有完整目录响应；传 `math` 时只返回聚合后的“数学”根节点。该逻辑根节点使用保留的合成 `id=0`，子章节继续返回真实数据库 category id。按公式 ID 获取详情不依赖 `subject_code`，无需改变。

> 2026-09-29 更新原因：新增公式逻辑学科 `math`，统一聚合初等数学与高等数学查询范围。

---

## 游客体验

用户端前缀 `/api/v1/guest/practice`，用于审核整改要求的“先浏览体验，再自主登录”。完整字段、判分规则和验证状态见 [[docs/api/GUEST_EXPERIENCE_API.md|GUEST_EXPERIENCE_API]]。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/guest/practice/subjects` | 只返回存在可体验题目的科目树，节点带 `trial_question_count` |
| GET | `/guest/practice/questions?subject_id=` | 随机取最多 5 道已审核、启用且版本有效的真实题目，返回题干/选项和 24 小时签名批次 |
| POST | `/guest/practice/evaluate` | 只判批次内题目；客观题复用现有规则，主观题返回参考答案自查 |

约束：

- 批次凭据独立签名（用途 `memograd:guest-practice-batch:v1`），绑定题目与不可变版本，24 小时固定有效，不能用于正式提交。
- 不创建游客账号，不写入练习记录、错题、复习、掌握度、成长或正式预留，不调用 AI。
- 不返回答案与解析（判分前）、导入原文、来源文件或管理字段。
- 三个端点按客户端 IP 限流 120 次/分钟；超限 429，缓存不可用 503。

---

## 408 智能学习中心的掌握度

`GET /api/v1/study-hub/overview` 的 `subject_mastery` 表示已练、有效知识点的评估，不表示整科知识覆盖率。分数与置信度只聚合达到可靠证据门槛的知识点，避免大量单次观测把整科结论长期拖在“样本积累中”：

| 字段 | 类型／含义 |
| --- | --- |
| `status` | `no_data / insufficient / weak / developing / good / mastered`；兼容模型允许缺省为 `null`，当前服务会提供明确状态 |
| `observed_point_count` | 整数，参与聚合的有效已练知识点数量 |
| `reliable_point_count` | 整数，已练知识点中达到单点可靠门槛（有效置信度 `>= 0.3`）的数量 |
| `mastery_score` | 可空浮点数；仅对可靠知识点求平均，且至少需要 3 个可靠知识点；否则为 `null` |
| `confidence` | 可靠知识点的平均有效置信度；没有可靠知识点时为 `0.0` |
| `data_available` | 是否存在知识点观测，不等同于有可展示分数 |
| `attempt_count` | 知识点观测次数；同一道题可更新多个知识点，不能作为练习题数 |

分档复用现有 V3 模型：分数 `<40` 为 weak，`40–<70` 为 developing，`70–<85` 为 good，`>=85` 为 mastered；先按原值分类，再格式化分数／置信度。单点有效置信度仍为 `min(attempt_count / 10, 1)`；低于 `0.3` 的浅样本不进入科目分数，但仍计入 `observed_point_count`；可靠知识点少于 3 个时状态为 `insufficient`。科目以有效 `knowledge_points.subject_id` 为权威归属。历史零置信度记录在读取时按现行观测次数公式兼容，不回写数据库。

首页题数继续使用 `/stats/dashboard`，不以正确率替代掌握度。实现、测试及尚未验收边界见 [小程序优化记录](../../frontend/MINT_UI_REFINEMENT_2026-11-19.md)。

---

## 健康检查

### 根健康端点

| 方法 | 路径 | 当前行为 |
|------|------|----------|
| GET | `/health` | 仅返回 `{"status":"ok"}`，用于兼容旧探针，不披露环境 |
| GET | `/health/live` | 仅确认进程可响应，不访问数据库或 Redis |
| GET | `/health/ready` | 检查关键依赖；`main@a064a942c` 采用 4 秒总 deadline、3 秒关键检查、Alembic/staging 进程内 TTL 缓存和 250ms space/queue probe，OCR 远端探测不参与准入；关键依赖失败返回 503，非关键 queue/staging-space 问题只标 `degraded` 并返回 200。该实现已随 `v5.6.3` 部署生产 |
| GET | `/health/metrics` | Prometheus 风格指标，受 `OBSERVABILITY_TOKEN` 保护，不是公开端点 |

```json
// GET /health
{
  "status": "ok"
}
```

业务 API 前缀下另有 `GET /api/v1/health`（检查 DB/Redis，失败返回 503 与 `degraded`）和 `GET /api/v1/version`。生产环境中根 `/health/ready` 隐藏内部详细检查；实现与 Redis 边界见 [REDIS_USAGE](../../architecture/REDIS_USAGE.md)。

---

## 相关链接

- `docs/INDEX.md` — 文档总索引与架构分区入口（原外部 Wiki 的 `overview` 页已退役，不再维护平行正文）
- `docs/architecture/SYSTEM_ARCHITECTURE.md` — 技术栈快照（FastAPI + SQLAlchemy async + Pydantic + Python 3.11），本页的 `response_model`/schema 结论依赖它
- `Idempotency-Key`、`retryable` 等术语以本仓库 `docs/` 正文为准；原外部 Wiki 的概念索引页已退役，不再单独维护
