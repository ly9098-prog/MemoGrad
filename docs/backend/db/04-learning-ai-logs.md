# 学习记录、复习与 AI 日志

[返回数据库总览](../DB_SCHEMA.md)

## wrong_questions

```python
class WrongQuestion(Base):
    __tablename__ = "wrong_questions"

    id: int                 # PK
    user_id: int            # FK → users.id（索引）
    question_id: int        # FK → questions.id
    wrong_answer: str?      # 用户错误答案
    error_type: str         # concept / calculation / careless / other
    ai_analysis: dict?      # JSON: AI 分析结果缓存
    review_count: int       # 总复习次数
    last_review_at: datetime?
    mastered: bool          # 是否已掌握
    mastered_at: datetime?  # 掌握时间
    is_active: bool         # 逻辑删除，默认 True
    removed_at: datetime?   # 移除时间
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | FK(users.id), NOT NULL, INDEX |
| question_id | Integer | FK(questions.id), NOT NULL |
| wrong_answer | Text | NULLABLE |
| error_type | String(32) | default="other" |
| ai_analysis | JSON | NULLABLE |
| review_count | SmallInteger | default=0 |
| last_review_at | DateTime | NULLABLE |
| mastered | Boolean | default=False |
| mastered_at | DateTime | NULLABLE |
| is_active | Boolean | default=True |
| removed_at | DateTime | NULLABLE |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

### 变更记录

> P2-2 已移除 SM-2 兼容字段（efactor / interval / repetitions / next_review_date / quality）。
> 复习调度参数仅由 ReviewSchedule 持有，不再冗余存储于 WrongQuestion。

---

## review_schedules / review_records

独立的复习调度表。**复习调度的唯一主数据源**。WrongQuestion 不再持有 SM-2 字段（P2-2 已移除）。

### 调度日期与提交入口（2026-12-29 核对）

- 产品“今天”与复习日期使用 Asia/Shanghai 日历日的 `shanghai_today()`；`next_review_at` 存入 `shanghai_date_utc_range(next_date)[0]`，即上海日界线对应的 naive UTC 瞬时。所有 DB `DateTime` 仍保存 naive UTC。
- 当前批量自动批改入口是 `POST /api/v1/review/grade-batch`（每次 1–40 题，每题独立 `request_id`）；服务按作答正误映射 `rating=4/1`，再驱动 SM-2 并写入 `review_records`。
- 旧 `/review/schedule-submit`、`/review/batch-submit`、`/review/grade-submit` 及 `/review/due`、`/review/submit`、`/review/stats` 均已移除，不能作为现行接口。

### review_schedules

```python
class ReviewSchedule(Base):
    __tablename__ = "review_schedules"

    id: int                # PK
    user_id: int           # FK → users.id（索引）
    question_id: int       # FK → questions.id
    subject_id: int?       # FK → subjects.id (ondelete=SET NULL)
    interval: int          # 当前间隔（天），默认 0
    ease_factor: float     # 难度因子，默认 2.5
    repetitions: int       # 连续正确次数，默认 0
    next_review_at: datetime?
    last_reviewed_at: datetime?
    mastered: bool         # 默认 False
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | FK(users.id), NOT NULL, INDEX |
| question_id | Integer | FK(questions.id), NOT NULL |
| subject_id | Integer | FK(subjects.id, ondelete=SET NULL), NULLABLE |
| interval | Integer | default=0 |
| ease_factor | Float | default=2.5 |
| repetitions | Integer | default=0 |
| next_review_at | DateTime | NULLABLE |
| last_reviewed_at | DateTime | NULLABLE |
| mastered | Boolean | default=False |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

### 索引

- `ix_review_schedules_user_subject_id` — `(user_id, subject_id)`
- `user_id` 单独索引

### review_records

```python
class ReviewRecord(Base):
    __tablename__ = "review_records"

    id: int                 # PK
    user_id: int            # FK → users.id（索引）
    question_id: int        # FK → questions.id
    schedule_id: int?       # FK → review_schedules.id
    rating: int             # 用户评分 0-5（0=完全不会，5=完美回忆）
    interval_before: int?   # 复习前间隔
    interval_after: int?    # 复习后间隔
    ease_factor_before: float?
    ease_factor_after: float?
    reviewed_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | FK(users.id), NOT NULL, INDEX |
| question_id | Integer | FK(questions.id), NOT NULL |
| schedule_id | Integer | FK(review_schedules.id), NULLABLE |
| rating | Integer | NOT NULL |
| interval_before | Integer | NULLABLE |
| interval_after | Integer | NULLABLE |
| ease_factor_before | Float | NULLABLE |
| ease_factor_after | Float | NULLABLE |
| reviewed_at | DateTime | server_default=now() |

---

## practice_records

```python
class PracticeRecord(Base):
    __tablename__ = "practice_records"

    id: int                 # PK
    user_id: int            # FK → users.id（索引）
    question_id: int        # FK → questions.id（索引）
    subject_id: int         # FK → subjects.id
    question_type: str      # choice / fill / subjective / multi_blank_choice / multi_blank_multiple_choice
    user_answer: str        # 用户提交的答案（Text）
    is_correct: bool        # 是否正确
    used_time: int?         # 耗时（秒），可为空
    answered_at: datetime   # 服务器整组交卷时间
    practice_session_id: int? # FK → practice_sessions.id，ON DELETE SET NULL
    answer_timing: dict?     # JSON，客户端首次/最后答案变化时间与会话内序号
    created_at: datetime

    # Legacy session 列（为阻止 Alembic autogenerate DROP COLUMN 而保留在 ORM）：
    # mode / question_ids / answers / correct_count / wrong_count / duration_sec / started_at / finished_at
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | FK(users.id), NOT NULL, INDEX |
| question_id | Integer | FK(questions.id), NOT NULL, INDEX |
| subject_id | Integer | FK(subjects.id), NOT NULL |
| question_type | String(32) | NOT NULL, default="choice" |
| user_answer | Text | NOT NULL |
| is_correct | Boolean | NOT NULL |
| used_time | Integer | NULLABLE |
| practice_session_id | Integer | NULLABLE, FK(practice_sessions.id), ON DELETE SET NULL |
| answer_timing | JSON | NULLABLE；version=1；UTC字符串、正整数序号、时钟状态 |
| answered_at | DateTime | 服务器交卷时间，server_default=now() |
| created_at | DateTime | server_default=now() |

### 索引

- `idx_practice_records_user_subject_id` — `(user_id, subject_id)`
- `idx_practice_records_user_answered_question` — `(user_id, answered_at, question_id)`（覆盖"最近 N 天做题"统计窗口）
- `question_id` 单独索引

### 设计说明

每条记录对应一道题的**一次作答**。用户对同一道题多次作答会产生多条记录（如错题重做），
通过 `question_id + user_id` 可查询用户对该题的全部作答历史。

---

## practice_sessions

一次完整刷题会话 —— 用户从开始一组练习到成功交卷的一条记录（commit 7b79ca2a）。与 `PracticeRecord`（每道题一条）语义分离：

- `PracticeRecord.used_time` → 单题行为分析（平均答题时间 / mastery 等）
- `PracticeSession.duration_sec` → 学习统计（番茄钟统计页的 duration 指标）

一次刷题会话只对应一条记录；由 `(user_id, request_id)` 幂等去重，网络重试不会重复插入 session 导致学习时长翻倍。当前 batch-submit 强制携带 session 和签名 batch_token；仅 answer_timing 为可选。新增答题记录由服务端关联真实 session.id。v28 增量迁移不回填历史行，两列保持NULL；不复制到AnswerBehavior。

```python
class PracticeSession(Base):
    __tablename__ = "practice_sessions"

    id: int                # PK
    user_id: int           # FK → users.id（索引）
    subject_id: int        # FK → subjects.id（NOT NULL、索引）
    request_id: str?       # 幂等 key（string 上限内原样；超长由 service 稳定 hash）
    mode: str              # random 等，默认 "random"
    started_at: datetime
    finished_at: datetime
    duration_sec: int
    question_count: int    # 默认 0
    answered_count: int    # 默认 0
    correct_count: int     # 默认 0
    wrong_count: int       # 默认 0
    status: str            # 恒为 "completed"（只在成功交卷时创建）
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | FK(users.id), NOT NULL, INDEX |
| subject_id | Integer | FK(subjects.id), NOT NULL, INDEX |
| request_id | String(256) | NULLABLE |
| mode | String(16) | NOT NULL, default="random" |
| started_at | DateTime | NOT NULL |
| finished_at | DateTime | NOT NULL |
| duration_sec | Integer | NOT NULL |
| question_count | Integer | NOT NULL, default=0 |
| answered_count | Integer | NOT NULL, default=0 |
| correct_count | Integer | NOT NULL, default=0 |
| wrong_count | Integer | NOT NULL, default=0 |
| status | String(16) | NOT NULL, default="completed" |
| created_at | DateTime | server_default=now() |

### 索引 / 约束

- `ix_practice_sessions_user_started` — `(user_id, started_at)`
- `ix_practice_sessions_user_finished` — `(user_id, finished_at)`
- `ux_practice_sessions_user_request` — `(user_id, request_id)` **部分唯一索引**（request_id IS NOT NULL；兼容不携带 session 的旧客户端）
- `ck_practice_sessions_duration_sec` — `duration_sec >= 0`
- `ck_practice_sessions_finished_at` — `finished_at >= started_at`

---

## answer_behaviors

```python
class AnswerBehavior(Base):
    __tablename__ = "answer_behaviors"

    id: int                    # PK
    user_id: int               # FK → users.id（索引）
    question_id: int           # FK → questions.id
    practice_record_id: int?   # FK → practice_records.id，普通可空UNIQUE，允许多个NULL

    # 答题行为
    time_spent_sec: int        # 耗时（秒），默认 0
    is_first_correct: bool?    # 首次是否答对
    is_final_correct: bool?    # 最终是否答对
    view_answer_count: int     # 查看答案次数
    switch_count: int          # 切换选项次数
    is_abandoned: bool         # 是否放弃

    # 答案
    user_answer: str?          # 用户答案
    correct_answer: str?       # 正确答案

    # 元信息
    subject_id: int?           # FK → subjects.id (ondelete=SET NULL)
    session_type: str          # random / review / exam
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | FK(users.id), NOT NULL, INDEX |
| question_id | Integer | FK(questions.id), NOT NULL |
| practice_record_id | Integer | FK(practice_records.id), NULLABLE, UNIQUE（普通NULL语义）；原子upsert幂等 |
| time_spent_sec | Integer | default=0 |
| is_first_correct | Boolean | NULLABLE |
| is_final_correct | Boolean | NULLABLE |
| view_answer_count | SmallInteger | default=0 |
| switch_count | SmallInteger | default=0 |
| is_abandoned | Boolean | default=False |
| user_answer | Text | NULLABLE |
| correct_answer | Text | NULLABLE |
| subject_id | Integer | FK(subjects.id, ondelete=SET NULL), NULLABLE, INDEX |
| session_type | String(32) | default="random" |
| created_at | DateTime | server_default=now() |

---

## ai_chats

```python
class AiChat(Base):
    __tablename__ = "ai_chats"

    id: int                   # PK
    user_id: int              # 用户 ID（索引）
    session_type: str         # error_analysis / study_advice / summary
    user_message: str         # 请求消息（Text）
    ai_response: str          # AI 响应（Text）
    context_snapshot: dict?   # JSON: 调用时上下文快照
    tokens_used: int          # token 消耗数
    model: str                # 模型名，默认 "openai-compatible"
    duration_ms: int          # 耗时（毫秒）
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | NOT NULL, INDEX |
| session_type | String(32) | NOT NULL |
| user_message | Text | NOT NULL |
| ai_response | Text | NOT NULL |
| context_snapshot | JSON | NULLABLE |
| tokens_used | Integer | default=0 |
| model | String(64) | default="openai-compatible" |
| duration_ms | Integer | default=0 |
| created_at | DateTime | server_default=now() |

---

## ai_generation_logs

```python
class AiGenerationLog(Base):
    __tablename__ = "ai_generation_logs"

    id: int             # PK
    user_id: int        # 用户 ID（索引）
    action: str         # 操作类型（索引）
    target_type: str?   # 目标类型
    target_id: int?     # 目标 ID
    batch_id: str?      # 批次 ID（索引）
    prompt_text: str?   # 请求 Prompt
    raw_response: str?  # AI 原始响应
    parsed_result: dict? # JSON: 解析后结果
    confidence: float?  # AI 置信度
    model: str          # 模型名
    tokens_used: int
    duration_ms: int
    success: int        # 0/1
    error_message: str?
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | NOT NULL, INDEX |
| action | String(32) | NOT NULL, INDEX |
| target_type | String(32) | NULLABLE |
| target_id | Integer | NULLABLE |
| batch_id | String(64) | NULLABLE, INDEX |
| prompt_text | Text | NULLABLE |
| raw_response | Text | NULLABLE |
| parsed_result | JSON | NULLABLE |
| confidence | Float | NULLABLE |
| model | String(64) | default="openai-compatible" |
| tokens_used | Integer | default=0 |
| duration_ms | Integer | default=0 |
| success | Integer | default=1 |
| error_message | Text | NULLABLE |
| created_at | DateTime | server_default=now() |

---

## tags（轻量标签，知识点体系已迁移至 knowledge_points）

> 保留的轻量标签表（含 sync_uuid 增量同步）。知识点主数据源为 `knowledge_points`，题目映射走 `question_knowledge_points`。

```python
class Tag(Base):
    __tablename__ = "tags"

    id: int              # PK
    name: str            # 标签名
    subject_id: int      # FK → subjects.id（索引）
    parent_id: int?      # 父标签 ID（预留层级扩展，MVP 暂不使用）
    sort_order: int      # 排序，默认 0
    sync_uuid: str?      # 增量同步 UUID（唯一、索引）
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| name | String(64) | NOT NULL |
| subject_id | Integer | FK(subjects.id), NOT NULL, INDEX |
| parent_id | Integer | NULLABLE, default=None |
| sort_order | Integer | default=0 |
| sync_uuid | String(36) | NULLABLE, UNIQUE, INDEX |
| created_at | DateTime | server_default=now() |

---
