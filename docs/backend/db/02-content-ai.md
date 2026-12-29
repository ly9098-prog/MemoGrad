# 科目、AI 配置与题库内容

[返回数据库总览](../DB_SCHEMA.md)

### subjects

```python
class Subject(Base):
    __tablename__ = "subjects"

    id: int           # PK
    parent_id: int?   # FK → subjects.id（自引用）
    code: str         # 科目代码（唯一、索引）
    name: str
    level: int        # 层级，默认 1
    path: str         # 路径（索引）
    sort_order: int
    is_active: bool   # 默认 True
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| parent_id | Integer | FK(subjects.id), NULLABLE, INDEX |
| code | String(32) | UNIQUE, NOT NULL, INDEX |
| name | String(64) | NOT NULL |
| level | SmallInteger | NOT NULL, default=1 |
| path | String(128) | NOT NULL, INDEX |
| sort_order | Integer | NOT NULL, default=0 |
| is_active | Boolean | NOT NULL, default=True |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

---

## Admin AI 配置

### admin_ai_settings

```python
class AdminAISettings(Base):
    __tablename__ = "admin_ai_settings"

    id: int                # PK
    ai_parse_enabled: bool # 默认 True
    monthly_call_limit: int
    updated_by: int?       # FK → admin_users.id
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| ai_parse_enabled | Boolean | NOT NULL, default=True |
| monthly_call_limit | Integer | NOT NULL |
| updated_by | Integer | FK(admin_users.id), NULLABLE |
| updated_at | DateTime | server_default=now(), onupdate |

### admin_ai_usage_monthly

```python
class AdminAIUsageMonthly(Base):
    __tablename__ = "admin_ai_usage_monthly"

    year_month: str    # PK, 格式 "YYYY-MM"
    call_count: int
    limit_snapshot: int?
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| year_month | String(7) | PK |
| call_count | Integer | NOT NULL, default=0 |
| limit_snapshot | Integer | NULLABLE |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

`call_count` 由共享后台模型调用边界原子递增；`limit_snapshot` 仅表示该月行创建时的额度快照，当前生效额度仍取 `admin_ai_settings.monthly_call_limit`。

### user_ai_policy_defaults

单行表，`id=1`；保存普通用户 AI 的全局默认冷却、单题/账号 24 小时次数、日/月 Token 和 RPM。每个字段必须为受限正整数或 `-1`，其中 `-1` 表示不限。迁移初始化保留原重新生成默认值，Token/RPM 从受控环境配置初始化；长期运行以数据库为唯一策略来源。

### user_ai_policy_overrides

`user_id` 为主键和 `users.id` 外键，每名用户至多一份覆盖。字段允许 `NULL` 表示继承，`-1` 表示个人不限，正整数表示有限值；`0` 无效。`version` 用于 Admin 写入的乐观并发控制，`updated_by` 关联管理员并在管理员删除时置空。

### admin_ai_model_configs

```python
class AdminAiModelConfig(Base):
    __tablename__ = "admin_ai_model_configs"

    id: int              # PK
    name: str            # 标识名（唯一）
    display_name: str
    provider: str        # openai-compatible 供应商别名：qwen / glm / deepseek / openai 等
    api_base_url: str?
    api_key_encrypted: str?  # Fernet 加密
    is_enabled: bool     # 默认 True
    is_default: bool     # 默认 False
    sort_order: int
    feature: str?        # 旧字段（单 feature，向后兼容）
    features: list?      # JSON 数组，多 feature 支持
    deleted_at: datetime? # 软删除（迁移 d5f6a7b8c9d0，删除后模型 ID 保持稳定）
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| name | String(64) | UNIQUE, NOT NULL |
| display_name | String(64) | NOT NULL |
| provider | String(32) | NOT NULL |
| api_base_url | String(256) | NULLABLE |
| api_key_encrypted | String(512) | NULLABLE |
| is_enabled | Boolean | NOT NULL, default=True |
| is_default | Boolean | NOT NULL, default=False |
| sort_order | Integer | NOT NULL, default=0 |
| feature | String(32) | NULLABLE |
| features | JSON | NULLABLE |
| deleted_at | DateTime | NULLABLE（软删除标记） |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

### admin_ai_configs

```python
class AdminAiConfig(Base):
    __tablename__ = "admin_ai_configs"

    config_key: str   # PK
    config_value: str
    updated_by: int?
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| config_key | String(64) | PK |
| config_value | Text | NOT NULL, default="" |
| updated_by | Integer | NULLABLE |
| updated_at | DateTime | server_default=now(), onupdate |

---

## questions

```python
class Question(Base):
    __tablename__ = "questions"

    id: int                    # PK
    subject_id: int            # FK → subjects.id（NOT NULL、索引、ON DELETE RESTRICT）
    question_type: str         # choice / fill / subjective / multi_blank_choice / multi_blank_multiple_choice / true_false
    content: dict              # JSON: {"text":"..."}；存在公式/视觉区域时额外含 segments 与 render_mode="segments"；旧数据可含 images/latex
    options: dict?             # JSON: {"A":"...", "B":"..."}（也支持 {key: {"text":..., "segments":[...]}} 富格式）
    answer: str                # 标准答案（Text 类型，支持长答案）
    question_hash: str?        # Level 1 完全重复检测 hash（MD5，32 位）
    analysis: str?             # 解析
    difficulty: int            # 1-5，默认 3
    source: str?               # 来源
    source_type: str?          # excel / pdf / manual
    source_file: str?          # 源文件名
    import_batch_id: str?      # 导入批次 ID
    raw_content: str?          # 导入原始文本
    image_url: list?           # JSON: ["url1"]
    year: int?                 # 真题年份
    review_status: str         # 默认 "approved"
    is_active: bool            # 逻辑删除，默认 True
    sync_uuid: str?            # 增量同步 UUID（唯一、索引）
    sync_version: int          # 增量同步版本号
    created_at: datetime
    updated_at: datetime

    # 知识点关联（关联表 question_knowledge_points 为唯一事实源，questions.knowledge_points JSON 列已移除）：
    #   knowledge_point_links → QuestionKnowledgePoint 关联行，保留 role/weight/source/position 元数据
    #   kp_links             → viewonly secondary 关系，按 (position, id) 排序
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| subject_id | Integer | FK(subjects.id, ondelete=RESTRICT), NOT NULL, INDEX |
| question_type | String(32) | NOT NULL, default="choice" |
| content | JSON | NOT NULL；当前结构化形态含 `segments`（`text` / `math_image(url, alt, display)` / `newline` 等）并保留重建后的 `text`，兼容旧 `text/images/latex` 行 |
| options | JSON | NULLABLE |
| answer | Text | NOT NULL |
| question_hash | String(32) | NULLABLE, INDEX；subject_id + question_hash 用于发布/审核通过阶段完全重复拦截 |
| analysis | Text | NULLABLE |
| difficulty | SmallInteger | default=3 |
| source | String(64) | NULLABLE |
| source_type | String(16) | NULLABLE |
| source_file | String(256) | NULLABLE |
| import_batch_id | String(64) | NULLABLE |
| raw_content | Text | NULLABLE |
| image_url | JSON | NULLABLE |
| year | SmallInteger | NULLABLE |
| review_status | String(16) | default="approved" |
| is_active | Boolean | default=True |
| sync_uuid | String(36) | NULLABLE, UNIQUE, INDEX；增量同步用 |
| sync_version | Integer | NOT NULL, default=0 |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

### question_versions

```python
class QuestionVersion(Base):
    __tablename__ = "question_versions"

    id: int                # PK (BigInteger, SQLite 回退 Integer)
    question_id: int       # FK → questions.id（索引）
    version: int
    content: dict          # JSON，与当次题目 `content` 同形的不可变版本快照
    options: dict?         # JSON
    answer: str
    analysis: str?
    difficulty: int
    knowledge_points: list? # JSON 快照（历史版本保留）
    edited_by: int         # FK → admin_users.id（索引）
    edit_reason: str?
    created_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | BigInteger(SQLite: Integer) | PK, autoincrement |
| question_id | Integer | NOT NULL, INDEX |
| version | Integer | NOT NULL |
| content | JSON | NOT NULL；按版本保存纯文本或 `segments` 结构化内容快照 |
| options | JSON | NULLABLE |
| answer | Text | NOT NULL |
| analysis | Text | NULLABLE |
| difficulty | SmallInteger | NOT NULL |
| knowledge_points | JSON | NULLABLE |
| edited_by | Integer | FK(admin_users.id), NOT NULL, INDEX |
| edit_reason | Text | NULLABLE |
| created_at | DateTime | server_default=now() |

**唯一约束**: `(question_id, version)` — `uq_question_versions_question_version`

---

## question_knowledge_points

题目-知识点映射关联表（**知识点关联的唯一事实源**）。`questions.knowledge_points` JSON 列已移除（e791c979），所有题目知识点关系均存于此表。

```python
class QuestionKnowledgePoint(Base):
    __tablename__ = "question_knowledge_points"

    id: int                # PK
    question_id: int       # FK → questions.id（ON DELETE CASCADE，索引）
    knowledge_point_id: int# FK → knowledge_points.id（索引）
    role: str              # main 等，默认 "main"
    weight: float          # 权重，默认 1.0
    source: str            # imported / sync 等，默认 "imported"
    position: int          # 原 JSON 数组内下标（0 基），保留展示顺序，默认 0
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| question_id | Integer | FK(questions.id, ondelete=CASCADE), NOT NULL, INDEX |
| knowledge_point_id | Integer | FK(knowledge_points.id), NOT NULL, INDEX |
| role | String(16) | NOT NULL, default="main" |
| weight | Float | NOT NULL, default=1.0 |
| source | String(16) | NOT NULL, default="imported" |
| position | Integer | NOT NULL, default=0 |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

**唯一约束**: `(question_id, knowledge_point_id)` — `uq_qkp_question_kp`

---

## knowledge_points

知识点主表 —— 科目级别的规范化知识点定义。

```python
class KnowledgePoint(Base):
    __tablename__ = "knowledge_points"

    id: int                # PK
    subject_id: int        # FK → subjects.id（NOT NULL、索引）
    name: str              # 展示名（索引）
    normalized_name: str   # 规范化名（英文小写、全角→半角、去空格）（索引）
    aliases: list?         # JSON: 别名数组
    description: str?      # 描述
    difficulty_level: int  # 难度，默认 3
    is_active: bool        # 默认 True
    created_at: datetime
    updated_at: datetime
```

| 字段 | 类型 | 约束 |
|------|------|------|
| id | Integer | PK, autoincrement |
| subject_id | Integer | FK(subjects.id), NOT NULL, INDEX |
| name | String(128) | NOT NULL, INDEX |
| normalized_name | String(128) | NOT NULL, INDEX |
| aliases | JSON | NULLABLE |
| description | Text | NULLABLE |
| difficulty_level | SmallInteger | NOT NULL, default=3 |
| is_active | Boolean | NOT NULL, default=True |
| created_at | DateTime | server_default=now() |
| updated_at | DateTime | server_default=now(), onupdate |

**索引（非唯一）**: `(subject_id, normalized_name)` — `ix_kp_subject_normalized_name`。迁移 `r408kpunique20260912` 已去掉这份唯一约束。同科目同名节点合法，节点用 `id` 区分。

---
