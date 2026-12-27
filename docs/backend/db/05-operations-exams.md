# 番茄钟、运维绑定与考试

[返回数据库总览](../DB_SCHEMA.md)

## pomodoro_sessions / pomodoro_subject_allocations / pomodoro_pause_intervals / user_pomodoro_settings

### pomodoro_sessions

```python
class PomodoroSession(Base):
    __tablename__ = "pomodoro_sessions"

    id: int                 # PK
    user_id: int            # FK → users.id（索引）
    subject_id: int?        # FK → subjects.id（索引）
    chapter_id: str?
    preset: str             # standard / custom / long / debug / free
    work_duration: int      # 工作时长（分钟），默认 25
    break_duration: int     # 休息时长（分钟），默认 5
    start_time: datetime
    end_time: datetime?
    expected_end_time: datetime? # 索引
    actual_duration: int?   # 实际工作时长（秒），服务端权威计算
    status: str             # running / paused / completed / interrupted
    notification_enabled: bool  # 是否启用订阅通知
    notification_sent: bool
    notification_sent_at: datetime?
    notification_error: str?
    openid_snapshot: str?   # 通知发送时用的 openid
    paused_at: datetime?    # 暂停时间
    total_paused_sec: int   # 暂停总秒数（派生缓存，真相源为 pause_intervals）
    created_at: datetime
```

`pomodoro_sessions.subject_id` 保留用户选择的归属入口。每个新会话在
`pomodoro_subject_allocations` 保存统计归属：单科会话写一条 10000 基点记录；
408 四科均分会话保留父级 `subject_id`，并写四条各 2500 基点的叶子快照。
历史旧记录没有明细时，统计按原 `subject_id` 单科解释，不回填历史。

### pomodoro_subject_allocations

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| session_id | Integer | FK(pomodoro_sessions.id, ondelete=CASCADE), NOT NULL |
| subject_id | Integer | FK(subjects.id, ondelete=SET NULL), NULLABLE |
| weight_basis_points | Integer | NOT NULL, > 0 |
| subject_code_snapshot | String(32) | NOT NULL, 非空 |
| subject_name_snapshot | String(64) | NOT NULL, 非空 |

- `ux_pomodoro_subject_allocations_session_subject` — `(session_id, subject_id)` 唯一
- `ux_pomodoro_subject_allocations_session_code` — `(session_id, subject_code_snapshot)` 唯一，科目删除后仍保护快照唯一性
- `ix_pomodoro_subject_allocations_subject` — `(subject_id)`

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | FK(users.id), NOT NULL, INDEX |
| subject_id | Integer | FK(subjects.id), NULLABLE, INDEX |
| chapter_id | String(64) | NULLABLE |
| preset | String(16) | NOT NULL, default="standard" |
| work_duration | Integer | NOT NULL, default=25 |
| break_duration | Integer | NOT NULL, default=5 |
| start_time | DateTime | NOT NULL |
| end_time | DateTime | NULLABLE |
| expected_end_time | DateTime | NULLABLE, INDEX |
| actual_duration | Integer | NULLABLE |
| status | String(16) | NOT NULL, default="running" |
| notification_enabled | Boolean | NOT NULL, default=False |
| notification_sent | Boolean | NOT NULL, default=False |
| notification_sent_at | DateTime | NULLABLE |
| notification_error | Text | NULLABLE |
| openid_snapshot | String(64) | NULLABLE |
| paused_at | DateTime | NULLABLE |
| total_paused_sec | Integer | NOT NULL, default=0 |
| created_at | DateTime | server_default=now() |

### 索引

- `ix_pomodoro_sessions_user_status_start` — `(user_id, status, start_time)`
- `ix_pomodoro_sessions_user_status_end` — `(user_id, status, end_time)`

### pomodoro_pause_intervals

暂停区间（暂停时长唯一真相源）。

```python
class PomodoroPauseInterval(Base):
    __tablename__ = "pomodoro_pause_intervals"

    id: int               # PK
    session_id: int       # FK → pomodoro_sessions.id (ondelete=CASCADE)
    started_at: datetime
    ended_at: datetime?   # None = 进行中暂停
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| session_id | Integer | FK(pomodoro_sessions.id, ondelete=CASCADE), NOT NULL |
| started_at | DateTime | NOT NULL |
| ended_at | DateTime | NULLABLE |
| created_at | DateTime | server_default=now() |

### 索引 / 约束

- `ix_pomodoro_pause_intervals_session_started` — `(session_id, started_at)`
- `ux_pomodoro_pause_intervals_one_open` — `(session_id)` 部分唯一（ended_at IS NULL；同一会话至多一个进行中暂停）
- `ck_pomodoro_pause_intervals_ended_at` — `ended_at IS NULL OR ended_at > started_at`

### user_pomodoro_settings

```python
class UserPomodoroSettings(Base):
    __tablename__ = "user_pomodoro_settings"

    user_id: int          # PK, FK → users.id (ondelete=CASCADE)
    day_start_minute: int # 学习日起点分钟（0-1439），默认 0
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| user_id | Integer | PK, FK(users.id, ondelete=CASCADE) |
| day_start_minute | Integer | NOT NULL, default=0 |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

---

## watermark_rules

```python
class WatermarkRule(Base):
    __tablename__ = "watermark_rules"

    id: int           # PK
    pattern: str      # 水印正则模式
    rule_type: str    # regex / string
    description: str?
    is_active: bool   # 默认 True
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| pattern | Text | NOT NULL |
| rule_type | String(16) | NOT NULL, default="regex" |
| description | String(128) | NULLABLE |
| is_active | Boolean | NOT NULL, default=True |
| created_at | DateTime | NOT NULL, server_default=now() |
| updated_at | DateTime | NOT NULL, server_default=now(), onupdate |

---

## app_user_admin_bindings

```python
class AppUserAdminBinding(Base):
    __tablename__ = "app_user_admin_bindings"

    id: int           # PK
    user_id: int      # FK → users.id（唯一、索引）
    admin_user_id: int# FK → admin_users.id（唯一、索引）
    created_by: int?  # FK → admin_users.id
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| user_id | Integer | FK(users.id, ondelete=CASCADE), UNIQUE, NOT NULL, INDEX |
| admin_user_id | Integer | FK(admin_users.id, ondelete=CASCADE), UNIQUE, NOT NULL, INDEX |
| created_by | Integer | FK(admin_users.id, ondelete=SET NULL), NULLABLE |
| created_at | DateTime | server_default=now() |

**唯一约束**: `user_id` (`uq_app_user_admin_bindings_user_id`)、`admin_user_id` (`uq_app_user_admin_bindings_admin_user_id`)

### 多空（单选）选择题（`multi_blank_choice`）与多空（多选）选择题（`multi_blank_multiple_choice`）

当 `question_type = "multi_blank_choice"`（每空恰好一个选项）或 `question_type = "multi_blank_multiple_choice"`（每空可选多个选项）时：

- `options` / `parsed_options` = `null`
- `answer` 存储 canonical 格式：`"①:B;②:D"`（`slot:value` 对，英文分号分隔）；
  多空（多选）的空内多值用英文逗号连接：`"①:A,C;②:B"`
- `content` / `parsed_content` 包含 `blank_option_groups`：

```json
{
  "text": "入度是（ ）；出度是（ ）。",
  "blank_option_groups": [
    {"id": "①", "options": [{"key": "A", "text": "a"}, {"key": "B", "text": "b"}]},
    {"id": "②", "options": [{"key": "A", "text": "a"}, {"key": "B", "text": "b"}]}
  ]
}
```

- 即使原题只展示一次公共选项，每个 `blank_option_groups` 条目都包含完整选项副本
- 后端判题：所有槽位必须覆盖，多余槽位拒绝，槽位顺序无关；
  `multi_blank_choice` 每空单值精确匹配，`multi_blank_multiple_choice` 每空按选项集合比较（顺序无关）
- 提交格式：`user_answer: "①:B;②:D"`，多空（多选）为 `user_answer: "①:A,C;②:B"`
- 导入管线自动从 2+ 空 + 共享选项 + 多槽答案检测
- 历史口径：`multi_blank_choice` 原名“多空选择题”；拆分后存量数据保持 `multi_blank_choice`
  （每空单选语义），迁移 `v13_multi_blank_multiple_choice` 会把答案中含多字母槽位的
  存量记录重分类为 `multi_blank_multiple_choice`，并刷新三张表的 `question_type` CHECK 约束

---

## exam_papers / exam_paper_questions / exam_attempts / exam_answers

408 选择题考试。模型：`backend/app/models/exam.py`。

### exam_papers

| 字段 | 约束 |
|------|------|
| id | PK |
| public_id | String(32)，唯一，默认 `uuid4().hex` |
| title | String(128)，NOT NULL |
| paper_type | `past_exam_choice` / `mock_choice` |
| year | SmallInteger，可空 |
| source | String(128)，可空 |
| duration_sec | 可空；非空则必须 > 0。用户端用它判断 `expired` |
| version | Integer ≥ 1，默认 1 |
| status | `draft` / `published` / `archived` |
| is_active | Boolean，默认 true。软删除时置 false |
| published_at | 可空 |
| deleted_at | 可空，有索引。非空表示已软删除 |
| created_by / updated_by | FK → admin_users.id，可空 |
| created_at / updated_at | DateTime |

### exam_paper_questions

| 字段 | 约束 |
|------|------|
| paper_id | FK → exam_papers.id，ON DELETE CASCADE |
| question_id | FK → questions.id，ON DELETE RESTRICT |
| question_version_id | FK → question_versions.id，ON DELETE RESTRICT |
| position | > 0。与 paper_id 联合唯一 |
| score | Numeric(8,2) > 0 |
| section_subject_id | FK → subjects.id |

同一试卷内 `question_id` 唯一。

### exam_attempts

| 字段 | 约束 |
|------|------|
| paper_id / paper_version | 开考时绑定的试卷版本，version ≥ 1 |
| user_id | FK → users.id，ON DELETE CASCADE |
| status | `in_progress` / `submitted` / `expired` / `abandoned` |
| request_id | String(128)。与 user_id 联合唯一，用于开始作答幂等 |
| started_at / submitted_at | submitted_at 可空 |
| duration_sec / answered_count / correct_count | ≥ 0 |
| score | Numeric(8,2) ≥ 0 |
| result_snapshot | JSON，可空。终态成绩快照 |

同一用户同一试卷在 `status='in_progress'` 时唯一（部分唯一索引 `uq_exam_attempts_user_paper_in_progress`）。

### exam_answers

| 字段 | 约束 |
|------|------|
| attempt_id + exam_paper_question_id | 联合唯一 |
| question_id / question_version_id | 与试卷题目绑定的版本 |
| selected_answer | String(32)，可空 |
| answer_revision | Integer，默认 0 |
| is_correct / score | 交卷前可空；score 非空则 ≥ 0 |
| used_time | ≥ 0 |
| marked_for_review | Boolean，默认 false |
| practice_record_id | FK → practice_records.id，唯一，可空 |

---
