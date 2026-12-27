# 生产数据库逐字段结构清单（2026-11-19）

> 来自生产只读系统目录与逐字段非空数量聚合，共 81 表 / 1,091 字段。
> 这是完整结构核查清单；字段职责、冗余、关系和退役决定见[主审查报告](PRODUCTION_DATABASE_REVIEW_2026-11-19.md)。非空数不包含对 JSON 空值/空列表的业务解释，空字段不能直接删除。

主键/外键/唯一角色按物理约束与索引记录，不意味着表间业务配对已被充分约束。默认值和完整索引定义见[机器证据](evidence/production-database-2026-11-19.json)。

## admin_ai_configs

职责：AI 配置键值。决定：保留；与模型凭据/配额领域不同；updated_by 引用策略待明确。

ORM 来源：`backend/app/models/admin_ai_config.py:37`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `config_key` | `character varying(64)` | 否 | 25 / 25 | PK |
| `config_value` | `text` | 否 | 25 / 25 | — |
| `updated_by` | `integer` | 是 | 0 / 25 | — |
| `updated_at` | `timestamp without time zone` | 否 | 25 / 25 | — |

## admin_ai_model_configs

职责：稳定模型身份与加密凭据。决定：保留；model_id 被向量引用，软删除，禁止重排 ID。

ORM 来源：`backend/app/models/admin_ai_config.py:12`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 9 / 9 | PK |
| `name` | `character varying(64)` | 否 | 9 / 9 | UK |
| `display_name` | `character varying(64)` | 否 | 9 / 9 | — |
| `provider` | `character varying(32)` | 否 | 9 / 9 | — |
| `api_base_url` | `character varying(256)` | 是 | 9 / 9 | — |
| `api_key_encrypted` | `character varying(512)` | 是 | 9 / 9 | — |
| `is_enabled` | `boolean` | 否 | 9 / 9 | — |
| `is_default` | `boolean` | 否 | 9 / 9 | — |
| `sort_order` | `integer` | 否 | 9 / 9 | — |
| `created_at` | `timestamp without time zone` | 否 | 9 / 9 | — |
| `updated_at` | `timestamp without time zone` | 否 | 9 / 9 | — |
| `feature` | `character varying(32)` | 是 | 6 / 9 | — |
| `features` | `json` | 是 | 8 / 9 | — |
| `deleted_at` | `timestamp without time zone` | 是 | 0 / 9 | — |

## admin_ai_settings

职责：全局 AI 导入开关与配额。决定：保留空表；服务惰性创建，评估单行配置约束。

ORM 来源：`backend/app/models/admin.py:214`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 0 / 0 | PK |
| `ai_parse_enabled` | `boolean` | 否 | 0 / 0 | — |
| `monthly_call_limit` | `integer` | 否 | 0 / 0 | — |
| `updated_by` | `integer` | 是 | 0 / 0 | FK → admin_users(id) |
| `updated_at` | `timestamp without time zone` | 否 | 0 / 0 | — |

## admin_ai_usage_monthly

职责：月度 AI 用量与额度快照。决定：保留空表；配额接口有消费者；核对增量统计覆盖再考虑收敛。

ORM 来源：`backend/app/models/admin.py:230`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `year_month` | `character varying(7)` | 否 | 0 / 0 | PK |
| `call_count` | `integer` | 否 | 0 / 0 | — |
| `limit_snapshot` | `integer` | 是 | 0 / 0 | — |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `updated_at` | `timestamp without time zone` | 否 | 0 / 0 | — |

## admin_users

职责：后台管理员身份。决定：保留；独立于微信用户；空 email 不是 App 密码登录设计。

ORM 来源：`backend/app/models/admin.py:86`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 1 / 1 | PK |
| `username` | `character varying(64)` | 否 | 1 / 1 | UK |
| `password_hash` | `character varying(256)` | 否 | 1 / 1 | — |
| `display_name` | `character varying(64)` | 是 | 1 / 1 | — |
| `email` | `character varying(128)` | 是 | 0 / 1 | UK |
| `is_active` | `boolean` | 否 | 1 / 1 | — |
| `role_id` | `integer` | 否 | 1 / 1 | FK → roles(id) |
| `last_login_at` | `timestamp without time zone` | 是 | 1 / 1 | — |
| `last_login_ip` | `character varying(45)` | 是 | 1 / 1 | — |
| `created_at` | `timestamp without time zone` | 否 | 1 / 1 | — |
| `updated_at` | `timestamp without time zone` | 否 | 1 / 1 | — |

## ai_chats

职责：学习/分析对话与调用统计。决定：保留；明确主体域与保留周期，不删除历史模型名快照。

ORM 来源：`backend/app/models/ai_chat.py:9`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 510 / 510 | PK |
| `user_id` | `integer` | 否 | 510 / 510 | — |
| `session_type` | `character varying(32)` | 否 | 510 / 510 | — |
| `user_message` | `text` | 否 | 510 / 510 | — |
| `ai_response` | `text` | 否 | 510 / 510 | — |
| `context_snapshot` | `json` | 是 | 476 / 510 | — |
| `tokens_used` | `integer` | 否 | 510 / 510 | — |
| `model` | `character varying(64)` | 否 | 510 / 510 | — |
| `duration_ms` | `integer` | 否 | 510 / 510 | — |
| `created_at` | `timestamp without time zone` | 否 | 510 / 510 | — |

## ai_feedback_logs

职责：AI 结果反馈。决定：保留；当前用户与题目逻辑引用未见悬挂；评估 FK/留存。

ORM 来源：`backend/app/models/ai_feedback_log.py:9`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 1 / 1 | PK |
| `user_id` | `integer` | 否 | 1 / 1 | — |
| `source` | `character varying(32)` | 否 | 1 / 1 | — |
| `feedback_type` | `character varying(32)` | 否 | 1 / 1 | — |
| `question_id` | `integer` | 是 | 1 / 1 | — |
| `detail` | `text` | 是 | 1 / 1 | — |
| `created_at` | `timestamp without time zone` | 否 | 1 / 1 | — |

## ai_generation_logs

职责：导题/结构化调用证据。决定：保留；prompt/原始结果与解析结果是不同证据阶段；评估冷存储。

ORM 来源：`backend/app/models/ai_generation_log.py:9`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 40 / 40 | PK |
| `user_id` | `integer` | 否 | 40 / 40 | — |
| `action` | `character varying(32)` | 否 | 40 / 40 | — |
| `target_type` | `character varying(32)` | 是 | 40 / 40 | — |
| `target_id` | `integer` | 是 | 40 / 40 | — |
| `batch_id` | `character varying(64)` | 是 | 40 / 40 | — |
| `prompt_text` | `text` | 是 | 40 / 40 | — |
| `raw_response` | `text` | 是 | 40 / 40 | — |
| `parsed_result` | `json` | 是 | 40 / 40 | — |
| `confidence` | `double precision` | 是 | 34 / 40 | — |
| `model` | `character varying(64)` | 否 | 40 / 40 | — |
| `tokens_used` | `integer` | 否 | 40 / 40 | — |
| `duration_ms` | `integer` | 否 | 40 / 40 | — |
| `success` | `integer` | 否 | 40 / 40 | — |
| `error_message` | `text` | 是 | 0 / 40 | — |
| `created_at` | `timestamp without time zone` | 否 | 40 / 40 | — |

## alembic_version

职责：物理迁移版本。决定：必须保留；当前 v22，不能按普通业务空表清理。

来源：Alembic / SQL 管理，非 ORM 映射。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `version_num` | `character varying(64)` | 否 | 1 / 1 | PK |

## answer_behaviors

职责：交互行为汇总。决定：保留；F5 非空练习键与幂等契约，补齐查询索引收益评估。

ORM 来源：`backend/app/models/answer_behavior.py:19`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 1,146 / 1,146 | PK |
| `user_id` | `integer` | 否 | 1,146 / 1,146 | FK → users(id) |
| `question_id` | `integer` | 否 | 1,146 / 1,146 | FK → questions(id) |
| `practice_record_id` | `integer` | 是 | 1,146 / 1,146 | FK → practice_records(id) |
| `time_spent_sec` | `integer` | 否 | 1,146 / 1,146 | — |
| `is_first_correct` | `boolean` | 是 | 1,146 / 1,146 | — |
| `is_final_correct` | `boolean` | 是 | 1,146 / 1,146 | — |
| `view_answer_count` | `smallint` | 否 | 1,146 / 1,146 | — |
| `switch_count` | `smallint` | 否 | 1,146 / 1,146 | — |
| `is_abandoned` | `boolean` | 否 | 1,146 / 1,146 | — |
| `user_answer` | `text` | 是 | 1,146 / 1,146 | — |
| `correct_answer` | `text` | 是 | 1,146 / 1,146 | — |
| `session_type` | `character varying(32)` | 否 | 1,146 / 1,146 | — |
| `created_at` | `timestamp without time zone` | 否 | 1,146 / 1,146 | — |
| `subject_id` | `integer` | 是 | 1,146 / 1,146 | FK → subjects(id) |
| `question_version_id` | `bigint` | 否 | 1,146 / 1,146 | FK → question_versions(id) |

## app_user_admin_bindings

职责：微信用户与管理员显式绑定。决定：保留；双向唯一身份关系，不把两种身份表合并。

ORM 来源：`backend/app/models/app_user_admin_binding.py:9`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 1 / 1 | PK |
| `user_id` | `integer` | 否 | 1 / 1 | FK → users(id); UK |
| `admin_user_id` | `integer` | 否 | 1 / 1 | FK → admin_users(id); UK |
| `created_by` | `integer` | 是 | 1 / 1 | FK → admin_users(id) |
| `created_at` | `timestamp without time zone` | 否 | 1 / 1 | — |

## audit_logs

职责：管理操作审计。决定：保留；operator_name 是历史快照；当前规模不证明需要分区。

ORM 来源：`backend/app/models/admin.py:117`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `bigint` | 否 | 663 / 663 | PK |
| `operator_id` | `integer` | 是 | 662 / 663 | FK → admin_users(id) |
| `operator_name` | `character varying(64)` | 是 | 662 / 663 | — |
| `action` | `character varying(128)` | 否 | 663 / 663 | — |
| `resource_type` | `character varying(64)` | 是 | 663 / 663 | — |
| `resource_id` | `character varying(64)` | 是 | 655 / 663 | — |
| `severity` | `character varying(16)` | 否 | 663 / 663 | — |
| `detail` | `json` | 是 | 663 / 663 | — |
| `ip` | `character varying(45)` | 是 | 607 / 663 | — |
| `user_agent` | `character varying(256)` | 是 | 606 / 663 | — |
| `status` | `character varying(16)` | 否 | 663 / 663 | — |
| `error_message` | `text` | 是 | 0 / 663 | — |
| `created_at` | `timestamp without time zone` | 否 | 663 / 663 | — |

## batch_job_trace_events

职责：批量导入步骤追踪。决定：保留；执行诊断事实，按 job/序号维护；终态留存分级。

ORM 来源：`backend/app/models/import_batch_job.py:143`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 12 / 12 | PK |
| `job_id` | `character varying(64)` | 否 | 12 / 12 | FK → import_batch_jobs(job_id) |
| `item_seq` | `integer` | 是 | 6 / 12 | — |
| `request_id` | `character varying(64)` | 是 | 8 / 12 | — |
| `image_import_id` | `character varying(64)` | 是 | 8 / 12 | — |
| `batch_import_id` | `character varying(64)` | 是 | 8 / 12 | — |
| `seq` | `integer` | 否 | 12 / 12 | — |
| `step` | `character varying(32)` | 否 | 12 / 12 | — |
| `status` | `character varying(16)` | 否 | 12 / 12 | — |
| `message` | `character varying(512)` | 否 | 12 / 12 | — |
| `duration_ms` | `integer` | 是 | 2 / 12 | — |
| `created_at` | `timestamp without time zone` | 否 | 12 / 12 | — |

## exam_answers

职责：每次考试的逐题作答。决定：保留；进行中空评分/练习引用合法；版本绑定不可删除。

ORM 来源：`backend/app/models/exam.py:238`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `bigint` | 否 | 80 / 80 | PK |
| `attempt_id` | `bigint` | 否 | 80 / 80 | FK → exam_attempts(id); UK（组合） |
| `exam_paper_question_id` | `bigint` | 否 | 80 / 80 | FK → exam_paper_questions(id); UK（组合） |
| `question_id` | `integer` | 否 | 80 / 80 | FK → questions(id) |
| `question_version_id` | `bigint` | 否 | 80 / 80 | FK → question_versions(id) |
| `selected_answer` | `character varying(32)` | 是 | 1 / 80 | — |
| `is_correct` | `boolean` | 是 | 0 / 80 | — |
| `score` | `numeric(8,2)` | 是 | 0 / 80 | CHECK |
| `used_time` | `integer` | 否 | 80 / 80 | CHECK |
| `marked_for_review` | `boolean` | 否 | 80 / 80 | — |
| `answered_at` | `timestamp without time zone` | 是 | 1 / 80 | — |
| `practice_record_id` | `integer` | 是 | 0 / 80 | FK → practice_records(id); UK |
| `created_at` | `timestamp without time zone` | 否 | 80 / 80 | — |
| `updated_at` | `timestamp without time zone` | 否 | 80 / 80 | — |
| `answer_revision` | `integer` | 否 | 80 / 80 | — |

## exam_attempts

职责：考试会话与结果快照。决定：保留；两条尝试无 result_snapshot 不证明字段废弃；区分终态。

ORM 来源：`backend/app/models/exam.py:150`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `bigint` | 否 | 2 / 2 | PK |
| `paper_id` | `integer` | 否 | 2 / 2 | FK → exam_papers(id); 唯一索引（含组合/条件） |
| `paper_version` | `integer` | 否 | 2 / 2 | CHECK |
| `user_id` | `integer` | 否 | 2 / 2 | FK → users(id); UK（组合） |
| `status` | `character varying(16)` | 否 | 2 / 2 | CHECK |
| `request_id` | `character varying(128)` | 否 | 2 / 2 | UK（组合） |
| `started_at` | `timestamp without time zone` | 否 | 2 / 2 | — |
| `submitted_at` | `timestamp without time zone` | 是 | 2 / 2 | — |
| `duration_sec` | `integer` | 否 | 2 / 2 | CHECK |
| `answered_count` | `integer` | 否 | 2 / 2 | CHECK |
| `correct_count` | `integer` | 否 | 2 / 2 | CHECK |
| `score` | `numeric(8,2)` | 否 | 2 / 2 | CHECK |
| `result_snapshot` | `json` | 是 | 0 / 2 | — |
| `created_at` | `timestamp without time zone` | 否 | 2 / 2 | — |
| `updated_at` | `timestamp without time zone` | 否 | 2 / 2 | — |

## exam_paper_questions

职责：试卷组题与固定题目版本。决定：保留；位置、题目及版本是出卷快照关系。

ORM 来源：`backend/app/models/exam.py:102`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `bigint` | 否 | 760 / 760 | PK |
| `paper_id` | `integer` | 否 | 760 / 760 | FK → exam_papers(id); UK（组合） |
| `question_id` | `integer` | 否 | 760 / 760 | FK → questions(id); UK（组合） |
| `question_version_id` | `bigint` | 否 | 760 / 760 | FK → question_versions(id) |
| `position` | `integer` | 否 | 760 / 760 | CHECK; UK（组合） |
| `score` | `numeric(8,2)` | 否 | 760 / 760 | CHECK |
| `section_subject_id` | `integer` | 否 | 760 / 760 | FK → subjects(id) |
| `created_at` | `timestamp without time zone` | 否 | 760 / 760 | — |

## exam_papers

职责：试卷元数据与发布状态。决定：保留；版本和软删除维持历史考试语义。

ORM 来源：`backend/app/models/exam.py:26`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 19 / 19 | PK |
| `title` | `character varying(128)` | 否 | 19 / 19 | — |
| `paper_type` | `character varying(32)` | 否 | 19 / 19 | CHECK |
| `year` | `smallint` | 是 | 19 / 19 | — |
| `source` | `character varying(128)` | 是 | 0 / 19 | — |
| `duration_sec` | `integer` | 是 | 19 / 19 | CHECK |
| `version` | `integer` | 否 | 19 / 19 | CHECK |
| `status` | `character varying(16)` | 否 | 19 / 19 | CHECK |
| `is_active` | `boolean` | 否 | 19 / 19 | — |
| `published_at` | `timestamp without time zone` | 是 | 19 / 19 | — |
| `created_by` | `integer` | 是 | 19 / 19 | FK → admin_users(id) |
| `updated_by` | `integer` | 是 | 19 / 19 | FK → admin_users(id) |
| `created_at` | `timestamp without time zone` | 否 | 19 / 19 | — |
| `updated_at` | `timestamp without time zone` | 否 | 19 / 19 | — |
| `public_id` | `character varying(32)` | 否 | 19 / 19 | 唯一索引（含组合/条件） |
| `deleted_at` | `timestamp without time zone` | 是 | 1 / 19 | — |

## export_snapshots

职责：不可变导出内容。决定：保留空表；F8 处理旧引用；不能让重导出只依赖可变题库。

ORM 来源：`backend/app/models/export_task.py:109`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `character varying(36)` | 否 | 0 / 0 | PK |
| `user_id` | `integer` | 否 | 0 / 0 | FK → users(id) |
| `data` | `json` | 否 | 0 / 0 | — |
| `data_size_bytes` | `integer` | 否 | 0 / 0 | — |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |

## export_tasks

职责：导出执行、重试与文件元数据。决定：保留；F8 规范过期引用，时间字段先核对重试语义。

ORM 来源：`backend/app/models/export_task.py:12`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 1 / 1 | PK |
| `user_id` | `integer` | 否 | 1 / 1 | FK → users(id) |
| `status` | `character varying(20)` | 否 | 1 / 1 | — |
| `file_format` | `character varying(10)` | 否 | 1 / 1 | — |
| `range_type` | `character varying(20)` | 否 | 1 / 1 | — |
| `filters` | `json` | 是 | 1 / 1 | — |
| `selected_ids` | `json` | 是 | 1 / 1 | — |
| `title` | `character varying(255)` | 否 | 1 / 1 | — |
| `show_date` | `boolean` | 否 | 1 / 1 | — |
| `export_date` | `character varying(32)` | 否 | 1 / 1 | — |
| `sort_by` | `character varying(32)` | 否 | 1 / 1 | — |
| `group_by` | `character varying(32)` | 否 | 1 / 1 | — |
| `answer_position` | `character varying(16)` | 否 | 1 / 1 | — |
| `analysis_position` | `character varying(16)` | 否 | 1 / 1 | — |
| `space_style` | `character varying(16)` | 否 | 1 / 1 | — |
| `total_count` | `integer` | 否 | 1 / 1 | — |
| `success_count` | `integer` | 是 | 1 / 1 | — |
| `skip_count` | `integer` | 是 | 1 / 1 | — |
| `skip_reasons` | `json` | 是 | 0 / 1 | — |
| `error_message` | `character varying(500)` | 是 | 0 / 1 | — |
| `file_name` | `character varying(255)` | 否 | 1 / 1 | — |
| `file_key` | `character varying(512)` | 是 | 1 / 1 | — |
| `file_size` | `integer` | 是 | 1 / 1 | — |
| `snapshot_id` | `character varying(36)` | 是 | 1 / 1 | — |
| `source_task_id` | `integer` | 是 | 0 / 1 | FK → export_tasks(id) |
| `idempotency_key` | `character varying(64)` | 是 | 0 / 1 | — |
| `retry_count` | `smallint` | 否 | 1 / 1 | — |
| `processing_started_at` | `timestamp without time zone` | 是 | 0 / 1 | — |
| `heartbeat_at` | `timestamp without time zone` | 是 | 0 / 1 | — |
| `generator_version` | `character varying(16)` | 是 | 1 / 1 | — |
| `created_at` | `timestamp without time zone` | 否 | 1 / 1 | — |
| `started_at` | `timestamp without time zone` | 是 | 0 / 1 | — |
| `completed_at` | `timestamp without time zone` | 是 | 1 / 1 | — |
| `expires_at` | `timestamp without time zone` | 是 | 1 / 1 | — |
| `updated_at` | `timestamp without time zone` | 否 | 1 / 1 | — |
| `version` | `integer` | 否 | 1 / 1 | — |
| `error_code` | `character varying(32)` | 是 | 0 / 1 | — |

## formula_card_tags

职责：公式卡标签关联。决定：保留；多对多唯一关系；单列索引可评估联合键覆盖。

ORM 来源：`backend/app/models/formula.py:141`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 759 / 759 | PK |
| `formula_card_id` | `integer` | 否 | 759 / 759 | FK → formula_cards(id); UK（组合） |
| `tag_id` | `integer` | 否 | 759 / 759 | FK → formula_tags(id); UK（组合） |
| `created_at` | `timestamp without time zone` | 否 | 759 / 759 | — |

## formula_card_versions

职责：公式卡历史版本。决定：保留；815 个编辑快照；不与当前卡片表合并。

ORM 来源：`backend/app/models/formula.py:285`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 815 / 815 | PK |
| `formula_card_id` | `integer` | 否 | 815 / 815 | FK → formula_cards(id); UK（组合） |
| `version` | `integer` | 否 | 815 / 815 | UK（组合） |
| `snapshot` | `json` | 否 | 815 / 815 | — |
| `action` | `character varying(32)` | 否 | 815 / 815 | — |
| `edited_by` | `integer` | 是 | 441 / 815 | FK → admin_users(id) |
| `edit_reason` | `text` | 是 | 6 / 815 | — |
| `created_at` | `timestamp without time zone` | 否 | 815 / 815 | — |

## formula_cards

职责：公式/记忆卡当前内容。决定：保留；单图旧规格两列为分阶段收敛候选，非立即删除。

ORM 来源：`backend/app/models/formula.py:60`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 397 / 397 | PK |
| `exam_scope` | `character varying(32)` | 否 | 397 / 397 | CHECK |
| `category_id` | `integer` | 否 | 397 / 397 | FK → formula_categories(id) |
| `title` | `character varying(256)` | 否 | 397 / 397 | — |
| `aliases` | `json` | 是 | 397 / 397 | — |
| `search_text` | `character varying(512)` | 是 | 341 / 397 | — |
| `card_type` | `character varying(32)` | 否 | 397 / 397 | — |
| `summary` | `text` | 是 | 397 / 397 | — |
| `formula_blocks` | `json` | 否 | 397 / 397 | — |
| `conditions` | `text` | 是 | 264 / 397 | — |
| `symbol_notes` | `text` | 是 | 162 / 397 | — |
| `secondary_conclusions` | `text` | 是 | 276 / 397 | — |
| `error_tips` | `text` | 是 | 302 / 397 | — |
| `examples` | `json` | 是 | 397 / 397 | — |
| `function_properties` | `json` | 是 | 313 / 397 | — |
| `sort_order` | `integer` | 否 | 397 / 397 | — |
| `status` | `character varying(32)` | 否 | 397 / 397 | — |
| `reviewed_by` | `integer` | 是 | 143 / 397 | FK → admin_users(id) |
| `reviewed_at` | `timestamp without time zone` | 是 | 143 / 397 | — |
| `rejection_reason` | `text` | 是 | 0 / 397 | — |
| `published_at` | `timestamp without time zone` | 是 | 397 / 397 | — |
| `created_by` | `integer` | 是 | 0 / 397 | FK → admin_users(id) |
| `updated_by` | `integer` | 是 | 225 / 397 | FK → admin_users(id) |
| `source_type` | `character varying(32)` | 是 | 397 / 397 | — |
| `source_title` | `character varying(256)` | 是 | 395 / 397 | — |
| `source_ref` | `character varying(256)` | 是 | 340 / 397 | — |
| `content_hash` | `character varying(64)` | 是 | 397 / 397 | — |
| `version` | `integer` | 否 | 397 / 397 | — |
| `deleted_at` | `timestamp without time zone` | 是 | 0 / 397 | — |
| `created_at` | `timestamp without time zone` | 否 | 397 / 397 | — |
| `updated_at` | `timestamp without time zone` | 否 | 397 / 397 | — |
| `graph_spec` | `json` | 是 | 37 / 397 | — |
| `draft_graph_spec` | `json` | 是 | 32 / 397 | — |
| `graph_status` | `character varying(32)` | 否 | 397 / 397 | — |
| `graph_last_error` | `text` | 是 | 0 / 397 | — |
| `graph_generated_at` | `timestamp without time zone` | 是 | 25 / 397 | — |
| `graph_confirmed_at` | `timestamp without time zone` | 是 | 25 / 397 | — |
| `study_card_type` | `character varying(32)` | 否 | 397 / 397 | — |
| `template_type` | `character varying(24)` | 否 | 397 / 397 | — |

## formula_categories

职责：公式分类树。决定：保留；先明确根编码作用域，再加固可空联合唯一性。

ORM 来源：`backend/app/models/formula.py:20`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 133 / 133 | PK |
| `parent_id` | `integer` | 是 | 129 / 133 | FK → formula_categories(id); UK（组合） |
| `exam_scope` | `character varying(32)` | 否 | 133 / 133 | CHECK |
| `node_type` | `character varying(16)` | 否 | 133 / 133 | — |
| `code` | `character varying(64)` | 否 | 133 / 133 | UK（组合） |
| `name` | `character varying(128)` | 否 | 133 / 133 | — |
| `description` | `text` | 是 | 5 / 133 | — |
| `sort_order` | `integer` | 否 | 133 / 133 | — |
| `is_active` | `boolean` | 否 | 133 / 133 | — |
| `created_at` | `timestamp without time zone` | 否 | 133 / 133 | — |
| `updated_at` | `timestamp without time zone` | 否 | 133 / 133 | — |

## formula_graph_assets

职责：公式已生成/确认图资产。决定：保留；源规格与资产元数据不能互相替代。

ORM 来源：`backend/app/models/formula.py:161`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 53 / 53 | PK |
| `formula_card_id` | `integer` | 否 | 53 / 53 | FK → formula_cards(id); UK（组合） |
| `source_type` | `character varying(32)` | 否 | 53 / 53 | UK（组合） |
| `template_type` | `character varying(64)` | 是 | 10 / 53 | — |
| `template_parameters` | `json` | 是 | 10 / 53 | — |
| `viewport` | `json` | 是 | 10 / 53 | — |
| `image_url` | `character varying(512)` | 是 | 53 / 53 | — |
| `thumbnail_url` | `character varying(512)` | 是 | 53 / 53 | — |
| `original_svg_url` | `character varying(512)` | 是 | 0 / 53 | — |
| `mime_type` | `character varying(64)` | 是 | 53 / 53 | — |
| `width` | `integer` | 是 | 53 / 53 | — |
| `height` | `integer` | 是 | 53 / 53 | — |
| `checksum` | `character varying(64)` | 是 | 53 / 53 | — |
| `created_at` | `timestamp without time zone` | 否 | 53 / 53 | — |
| `updated_at` | `timestamp without time zone` | 否 | 53 / 53 | — |
| `file_size` | `integer` | 是 | 43 / 53 | — |
| `renderer_version` | `integer` | 是 | 25 / 53 | — |
| `alt_text` | `character varying(512)` | 是 | 35 / 53 | — |
| `description` | `text` | 是 | 35 / 53 | — |
| `reviewed_by` | `integer` | 是 | 0 / 53 | FK → admin_users(id) |
| `reviewed_at` | `timestamp without time zone` | 是 | 0 / 53 | — |
| `review_note` | `character varying(256)` | 是 | 0 / 53 | — |
| `published_version` | `integer` | 是 | 25 / 53 | — |

## formula_graph_previews

职责：临时公式图预览。决定：保留空表；与正式资产生命周期不同，评估 TTL。

ORM 来源：`backend/app/models/formula.py:206`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 0 / 0 | PK |
| `formula_card_id` | `integer` | 否 | 0 / 0 | FK → formula_cards(id) |
| `preview_token` | `character varying(64)` | 否 | 0 / 0 | UK |
| `checksum` | `character varying(64)` | 否 | 0 / 0 | — |
| `preview_url` | `character varying(512)` | 是 | 0 / 0 | — |
| `thumbnail_url` | `character varying(512)` | 是 | 0 / 0 | — |
| `width` | `integer` | 是 | 0 / 0 | — |
| `height` | `integer` | 是 | 0 / 0 | — |
| `mime_type` | `character varying(64)` | 是 | 0 / 0 | — |
| `file_size` | `integer` | 是 | 0 / 0 | — |
| `renderer_version` | `integer` | 是 | 0 / 0 | — |
| `quality_errors` | `json` | 是 | 0 / 0 | — |
| `quality_warnings` | `json` | 是 | 0 / 0 | — |
| `expires_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |

## formula_graph_specs

职责：公式多图规格。决定：保留；10 个规格与稳定 slug；不能作为旧单图列的重复表删除。

ORM 来源：`backend/app/models/formula.py:235`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 10 / 10 | PK |
| `formula_card_id` | `integer` | 否 | 10 / 10 | FK → formula_cards(id); UK（组合） |
| `slug` | `character varying(64)` | 否 | 10 / 10 | UK（组合） |
| `source_ref` | `character varying(256)` | 否 | 10 / 10 | — |
| `title` | `character varying(256)` | 否 | 10 / 10 | — |
| `description` | `text` | 是 | 10 / 10 | — |
| `alt_text` | `character varying(512)` | 是 | 10 / 10 | — |
| `spec_json` | `json` | 否 | 10 / 10 | — |
| `spec_hash` | `character varying(64)` | 否 | 10 / 10 | — |
| `schema_version` | `integer` | 否 | 10 / 10 | — |
| `renderer_version` | `integer` | 否 | 10 / 10 | — |
| `status` | `character varying(32)` | 否 | 10 / 10 | — |
| `sort_order` | `integer` | 否 | 10 / 10 | — |
| `confirmed_asset_id` | `integer` | 是 | 0 / 10 | FK → formula_graph_assets(id) |
| `reviewed_by` | `integer` | 是 | 0 / 10 | FK → admin_users(id) |
| `reviewed_at` | `timestamp without time zone` | 是 | 0 / 10 | — |
| `created_at` | `timestamp without time zone` | 否 | 10 / 10 | — |
| `updated_at` | `timestamp without time zone` | 否 | 10 / 10 | — |

## formula_import_items

职责：公式导入逐条审核/执行。决定：保留空表；导入 job 的子事实，明确审核/结果卡关联。

ORM 来源：`backend/app/models/formula.py:375`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 0 / 0 | PK |
| `job_id` | `integer` | 否 | 0 / 0 | FK → formula_import_jobs(id) |
| `source_locator` | `character varying(256)` | 是 | 0 / 0 | — |
| `raw_text` | `text` | 是 | 0 / 0 | — |
| `raw_image_url` | `character varying(512)` | 是 | 0 / 0 | — |
| `generated_content` | `json` | 是 | 0 / 0 | — |
| `card_type` | `character varying(32)` | 是 | 0 / 0 | — |
| `confidence` | `double precision` | 是 | 0 / 0 | — |
| `risk_flags` | `json` | 是 | 0 / 0 | — |
| `latex_valid` | `boolean` | 是 | 0 / 0 | — |
| `latex_errors` | `json` | 是 | 0 / 0 | — |
| `scope_check` | `json` | 是 | 0 / 0 | — |
| `duplicate_check` | `json` | 是 | 0 / 0 | — |
| `review_status` | `character varying(32)` | 否 | 0 / 0 | — |
| `reviewed_by` | `integer` | 是 | 0 / 0 | FK → admin_users(id) |
| `reviewed_at` | `timestamp without time zone` | 是 | 0 / 0 | — |
| `rejection_reason` | `text` | 是 | 0 / 0 | — |
| `result_card_id` | `integer` | 是 | 0 / 0 | FK → formula_cards(id) |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `updated_at` | `timestamp without time zone` | 否 | 0 / 0 | — |

## formula_import_jobs

职责：公式批量导入任务。决定：保留空表；job/item 分工明确，重试 lineage 不等于重复任务。

ORM 来源：`backend/app/models/formula.py:337`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 0 / 0 | PK |
| `source_type` | `character varying(32)` | 否 | 0 / 0 | — |
| `status` | `character varying(32)` | 否 | 0 / 0 | — |
| `progress` | `double precision` | 否 | 0 / 0 | — |
| `stage` | `character varying(64)` | 是 | 0 / 0 | — |
| `error_message` | `text` | 是 | 0 / 0 | — |
| `source_filename` | `character varying(256)` | 是 | 0 / 0 | — |
| `total_items` | `integer` | 否 | 0 / 0 | — |
| `processed_items` | `integer` | 否 | 0 / 0 | — |
| `failed_items` | `integer` | 否 | 0 / 0 | — |
| `retry_of` | `integer` | 是 | 0 / 0 | FK → formula_import_jobs(id) |
| `metadata_json` | `json` | 是 | 0 / 0 | — |
| `created_by` | `integer` | 是 | 0 / 0 | FK → admin_users(id) |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `updated_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `execution_generation` | `integer` | 否 | 0 / 0 | — |
| `current_task_id` | `character varying(64)` | 是 | 0 / 0 | — |
| `current_owner_token` | `character varying(64)` | 是 | 0 / 0 | — |
| `execution_status` | `character varying(16)` | 是 | 0 / 0 | — |

## formula_tags

职责：公式标签字典。决定：保留；与知识点轻标签及科目分类职责不同。

ORM 来源：`backend/app/models/formula.py:48`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 6 / 6 | PK |
| `code` | `character varying(32)` | 否 | 6 / 6 | 唯一索引（含组合/条件） |
| `name` | `character varying(32)` | 否 | 6 / 6 | — |
| `sort_order` | `integer` | 否 | 6 / 6 | — |
| `created_at` | `timestamp without time zone` | 否 | 6 / 6 | — |

## import_batch_job_items

职责：图片批量导入单项状态。决定：保留；旧项新幂等字段为空合法；重解析字段仍有消费者。

ORM 来源：`backend/app/models/import_batch_job.py:91`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 3 / 3 | PK |
| `job_id` | `character varying(64)` | 否 | 3 / 3 | FK → import_batch_jobs(job_id); UK（组合） |
| `seq` | `integer` | 否 | 3 / 3 | UK（组合） |
| `source_file` | `character varying(256)` | 是 | 3 / 3 | — |
| `status` | `character varying(16)` | 否 | 3 / 3 | — |
| `ocr_raw_text` | `text` | 是 | 1 / 3 | — |
| `ocr_cleaned_text` | `text` | 是 | 1 / 3 | — |
| `review_batch_id` | `character varying(64)` | 是 | 1 / 3 | — |
| `pipeline_id` | `character varying(64)` | 是 | 1 / 3 | — |
| `question_count` | `integer` | 否 | 3 / 3 | — |
| `error_message` | `text` | 是 | 2 / 3 | — |
| `started_at` | `timestamp without time zone` | 是 | 3 / 3 | — |
| `finished_at` | `timestamp without time zone` | 是 | 3 / 3 | — |
| `created_at` | `timestamp without time zone` | 否 | 3 / 3 | — |
| `updated_at` | `timestamp without time zone` | 否 | 3 / 3 | — |
| `batch_import_id` | `character varying(64)` | 是 | 2 / 3 | UK（组合） |
| `image_import_id` | `character varying(64)` | 是 | 2 / 3 | UK（组合） |
| `request_id` | `character varying(64)` | 是 | 2 / 3 | — |
| `source_sha256` | `character varying(64)` | 是 | 0 / 3 | — |
| `previous_review_batch_id` | `character varying(64)` | 是 | 0 / 3 | — |
| `reparse_attempt` | `integer` | 否 | 3 / 3 | — |
| `reparse_started_at` | `timestamp without time zone` | 是 | 0 / 3 | — |
| `reparse_finished_at` | `timestamp without time zone` | 是 | 0 / 3 | — |
| `reparse_config_hash` | `character varying(64)` | 是 | 0 / 3 | — |

## import_batch_jobs

职责：图片批量任务及请求幂等。决定：保留；3 个旧请求的 NULL request_id 合法，canonical 唯一索引已存在。

ORM 来源：`backend/app/models/import_batch_job.py:34`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `job_id` | `character varying(64)` | 否 | 3 / 3 | PK |
| `source_type` | `character varying(16)` | 否 | 3 / 3 | — |
| `total` | `integer` | 否 | 3 / 3 | — |
| `concurrency` | `integer` | 否 | 3 / 3 | — |
| `status` | `character varying(16)` | 否 | 3 / 3 | — |
| `created_by` | `character varying(64)` | 是 | 3 / 3 | — |
| `error_message` | `text` | 是 | 1 / 3 | — |
| `started_at` | `timestamp without time zone` | 否 | 3 / 3 | — |
| `updated_at` | `timestamp without time zone` | 否 | 3 / 3 | — |
| `finished_at` | `timestamp without time zone` | 是 | 3 / 3 | — |
| `next_event_seq` | `integer` | 否 | 3 / 3 | — |
| `merge_status` | `character varying(16)` | 是 | 0 / 3 | — |
| `merged_batch_id` | `character varying(64)` | 是 | 0 / 3 | — |
| `merge_error` | `text` | 是 | 0 / 3 | — |
| `merge_started_at` | `timestamp without time zone` | 是 | 0 / 3 | — |
| `merge_finished_at` | `timestamp without time zone` | 是 | 0 / 3 | — |
| `queued_at` | `timestamp without time zone` | 是 | 0 / 3 | — |
| `request_id` | `character varying(64)` | 是 | 0 / 3 | 唯一索引（含组合/条件） |
| `subject_id` | `integer` | 是 | 0 / 3 | FK → subjects(id) |
| `execution_generation` | `integer` | 否 | 3 / 3 | — |
| `current_task_id` | `character varying(64)` | 是 | 0 / 3 | — |
| `current_owner_token` | `character varying(64)` | 是 | 0 / 3 | — |
| `execution_status` | `character varying(16)` | 是 | 0 / 3 | — |
| `submission_fingerprint` | `character varying(64)` | 是 | 0 / 3 | — |

## import_pipeline_chunks

职责：PDF/图片流水线分片检查点。决定：保留空表；支持重试/恢复，不能只保留父任务状态。

ORM 来源：`backend/app/models/import_pipeline.py:75`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 0 / 0 | PK |
| `pipeline_id` | `character varying(64)` | 否 | 0 / 0 | FK → import_pipelines(pipeline_id); UK（组合） |
| `chunk_index` | `integer` | 否 | 0 / 0 | UK（组合） |
| `page_start` | `integer` | 否 | 0 / 0 | — |
| `page_end` | `integer` | 否 | 0 / 0 | — |
| `status` | `character varying(16)` | 否 | 0 / 0 | — |
| `batch_id` | `character varying(64)` | 是 | 0 / 0 | — |
| `question_count` | `integer` | 否 | 0 / 0 | — |
| `error_message` | `text` | 是 | 0 / 0 | — |
| `started_at` | `timestamp without time zone` | 是 | 0 / 0 | — |
| `finished_at` | `timestamp without time zone` | 是 | 0 / 0 | — |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `updated_at` | `timestamp without time zone` | 否 | 0 / 0 | — |

## import_pipelines

职责：持久导入流水线父任务。决定：保留空表；不是 OCR 控制面或批量图片 job 的简单重复。

ORM 来源：`backend/app/models/import_pipeline.py:29`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `pipeline_id` | `character varying(64)` | 否 | 0 / 0 | PK |
| `source_type` | `character varying(16)` | 否 | 0 / 0 | — |
| `source_file` | `character varying(256)` | 是 | 0 / 0 | — |
| `total_pages` | `integer` | 是 | 0 / 0 | — |
| `chunk_size` | `integer` | 否 | 0 / 0 | — |
| `status` | `character varying(16)` | 否 | 0 / 0 | — |
| `error_message` | `text` | 是 | 0 / 0 | — |
| `started_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `updated_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `finished_at` | `timestamp without time zone` | 是 | 0 / 0 | — |
| `created_by` | `character varying(64)` | 是 | 0 / 0 | — |
| `source_sha256` | `character varying(64)` | 是 | 0 / 0 | — |
| `watermark_snapshot` | `json` | 是 | 0 / 0 | — |
| `quality_report` | `json` | 是 | 0 / 0 | — |
| `alerts` | `json` | 是 | 0 / 0 | — |
| `execution_generation` | `integer` | 否 | 0 / 0 | — |
| `current_task_id` | `character varying(64)` | 是 | 0 / 0 | — |
| `current_owner_token` | `character varying(64)` | 是 | 0 / 0 | — |
| `execution_status` | `character varying(16)` | 是 | 0 / 0 | — |

## knowledge_edges

职责：知识点有向关系。决定：保留；839 边科目与两端均一致；评估权重/置信度约束。

ORM 来源：`backend/app/models/knowledge_edge.py:20`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 839 / 839 | PK |
| `source_knowledge_point_id` | `integer` | 否 | 839 / 839 | FK → knowledge_points(id); UK（组合） |
| `target_knowledge_point_id` | `integer` | 否 | 839 / 839 | FK → knowledge_points(id); UK（组合） |
| `relation_type` | `character varying(16)` | 否 | 839 / 839 | UK（组合） |
| `weight` | `double precision` | 否 | 839 / 839 | — |
| `confidence` | `double precision` | 否 | 839 / 839 | — |
| `source` | `character varying(16)` | 否 | 839 / 839 | — |
| `is_active` | `boolean` | 否 | 839 / 839 | — |
| `created_at` | `timestamp without time zone` | 否 | 839 / 839 | — |
| `updated_at` | `timestamp without time zone` | 否 | 839 / 839 | — |
| `subject_id` | `integer` | 否 | 839 / 839 | FK → subjects(id) |

## knowledge_points

职责：科目权威知识点字典。决定：保留；允许同科目同名节点，不能恢复旧名称唯一约束。

ORM 来源：`backend/app/models/knowledge_point.py:20`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 499 / 499 | PK |
| `name` | `character varying(128)` | 否 | 499 / 499 | — |
| `normalized_name` | `character varying(128)` | 否 | 499 / 499 | — |
| `aliases` | `json` | 是 | 499 / 499 | — |
| `description` | `text` | 是 | 499 / 499 | — |
| `difficulty_level` | `smallint` | 否 | 499 / 499 | — |
| `is_active` | `boolean` | 否 | 499 / 499 | — |
| `created_at` | `timestamp without time zone` | 否 | 499 / 499 | — |
| `updated_at` | `timestamp without time zone` | 否 | 499 / 499 | — |
| `subject_id` | `integer` | 否 | 499 / 499 | FK → subjects(id) |

## ocr_jobs

职责：外部 OCR claim/lease/回调控制面。决定：保留空表；与业务导入任务协议不同，不绕过回调幂等。

ORM 来源：`backend/app/models/ocr_job.py:31`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `character varying(64)` | 否 | 0 / 0 | PK |
| `request_id` | `character varying(64)` | 否 | 0 / 0 | UK |
| `document_id` | `character varying(64)` | 否 | 0 / 0 | — |
| `document_sha256` | `character varying(64)` | 否 | 0 / 0 | — |
| `status` | `character varying(16)` | 否 | 0 / 0 | — |
| `priority` | `integer` | 否 | 0 / 0 | — |
| `input_artifact_key` | `character varying(256)` | 否 | 0 / 0 | — |
| `input_mime_type` | `character varying(64)` | 否 | 0 / 0 | — |
| `input_size_bytes` | `integer` | 否 | 0 / 0 | — |
| `input_page_count` | `integer` | 是 | 0 / 0 | — |
| `output_artifact_key` | `character varying(256)` | 是 | 0 / 0 | — |
| `output_sha256` | `character varying(64)` | 是 | 0 / 0 | — |
| `lease_owner` | `character varying(64)` | 是 | 0 / 0 | — |
| `lease_token_hash` | `character varying(64)` | 是 | 0 / 0 | — |
| `lease_expires_at` | `timestamp without time zone` | 是 | 0 / 0 | — |
| `heartbeat_at` | `timestamp without time zone` | 是 | 0 / 0 | — |
| `attempt_count` | `integer` | 否 | 0 / 0 | — |
| `max_attempts` | `integer` | 否 | 0 / 0 | — |
| `next_retry_at` | `timestamp without time zone` | 是 | 0 / 0 | — |
| `last_error_code` | `character varying(32)` | 是 | 0 / 0 | — |
| `last_error_message` | `text` | 是 | 0 / 0 | — |
| `pipeline_fingerprint` | `character varying(64)` | 否 | 0 / 0 | — |
| `required_document_ir_schema` | `character varying(16)` | 否 | 0 / 0 | — |
| `worker_fingerprint` | `character varying(64)` | 是 | 0 / 0 | — |
| `model_fingerprint` | `character varying(64)` | 是 | 0 / 0 | — |
| `complete_idempotency_key` | `character varying(64)` | 是 | 0 / 0 | UK |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `updated_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `started_at` | `timestamp without time zone` | 是 | 0 / 0 | — |
| `completed_at` | `timestamp without time zone` | 是 | 0 / 0 | — |

## permissions

职责：RBAC 权限定义。决定：保留；resource/action 与 name 属于权限展示和校验投影。

ORM 来源：`backend/app/models/admin.py:45`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 44 / 44 | PK |
| `name` | `character varying(128)` | 否 | 44 / 44 | UK |
| `resource` | `character varying(64)` | 否 | 44 / 44 | — |
| `action` | `character varying(64)` | 否 | 44 / 44 | — |
| `category` | `character varying(32)` | 否 | 44 / 44 | — |
| `description` | `character varying(256)` | 是 | 44 / 44 | — |
| `created_at` | `timestamp without time zone` | 否 | 44 / 44 | — |

## pomodoro_pause_intervals

职责：番茄钟暂停区间事实。决定：保留；542 个区间无负时长；不只保留累计秒数。

ORM 来源：`backend/app/models/pomodoro.py:142`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 542 / 542 | PK |
| `session_id` | `integer` | 否 | 542 / 542 | FK → pomodoro_sessions(id); 唯一索引（含组合/条件） |
| `started_at` | `timestamp without time zone` | 否 | 542 / 542 | CHECK |
| `ended_at` | `timestamp without time zone` | 是 | 542 / 542 | CHECK |
| `created_at` | `timestamp without time zone` | 否 | 542 / 542 | — |

## pomodoro_sessions

职责：番茄钟会话事实。决定：保留；chapter_id/paused_at 全空仍有 API/恢复消费者。

ORM 来源：`backend/app/models/pomodoro.py:20`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 517 / 517 | PK |
| `user_id` | `integer` | 否 | 517 / 517 | FK → users(id); 唯一索引（含组合/条件） |
| `chapter_id` | `character varying(64)` | 是 | 0 / 517 | — |
| `preset` | `character varying(16)` | 否 | 517 / 517 | — |
| `work_duration` | `integer` | 否 | 517 / 517 | — |
| `break_duration` | `integer` | 否 | 517 / 517 | — |
| `start_time` | `timestamp without time zone` | 否 | 517 / 517 | CHECK |
| `end_time` | `timestamp without time zone` | 是 | 516 / 517 | CHECK |
| `actual_duration` | `integer` | 是 | 516 / 517 | CHECK |
| `status` | `character varying(16)` | 否 | 517 / 517 | CHECK |
| `created_at` | `timestamp without time zone` | 否 | 517 / 517 | — |
| `expected_end_time` | `timestamp without time zone` | 是 | 37 / 517 | — |
| `notification_enabled` | `boolean` | 否 | 517 / 517 | — |
| `notification_sent` | `boolean` | 否 | 517 / 517 | — |
| `notification_sent_at` | `timestamp without time zone` | 是 | 457 / 517 | — |
| `notification_error` | `text` | 是 | 457 / 517 | — |
| `openid_snapshot` | `character varying(64)` | 是 | 457 / 517 | — |
| `paused_at` | `timestamp without time zone` | 是 | 0 / 517 | — |
| `subject_id` | `integer` | 是 | 517 / 517 | FK → subjects(id) |
| `total_paused_sec` | `integer` | 否 | 517 / 517 | — |
| `client_start_id` | `character varying(64)` | 是 | 291 / 517 | 唯一索引（含组合/条件） |

## pomodoro_subject_allocations

职责：一会话的多科目权重及名称快照。决定：保留；176 行所属会话权重合计均为 10000；快照不能删。

ORM 来源：`backend/app/models/pomodoro.py:106`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 176 / 176 | PK |
| `session_id` | `integer` | 否 | 176 / 176 | FK → pomodoro_sessions(id); 唯一索引（含组合/条件） |
| `subject_id` | `integer` | 是 | 176 / 176 | FK → subjects(id); 唯一索引（含组合/条件） |
| `weight_basis_points` | `integer` | 否 | 176 / 176 | CHECK |
| `subject_code_snapshot` | `character varying(32)` | 否 | 176 / 176 | CHECK; 唯一索引（含组合/条件） |
| `subject_name_snapshot` | `character varying(64)` | 否 | 176 / 176 | CHECK |

## practice_records

职责：每次练习最终作答事实。决定：保留；版本/subject 是当次发题与判题身份；与行为表区别明确。

ORM 来源：`backend/app/models/practice_record.py:21`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 1,146 / 1,146 | PK |
| `user_id` | `integer` | 否 | 1,146 / 1,146 | FK → users(id) |
| `question_id` | `integer` | 否 | 1,146 / 1,146 | FK → questions(id) |
| `question_type` | `character varying(32)` | 否 | 1,146 / 1,146 | CHECK |
| `user_answer` | `text` | 否 | 1,146 / 1,146 | — |
| `is_correct` | `boolean` | 否 | 1,146 / 1,146 | — |
| `used_time` | `integer` | 是 | 1,146 / 1,146 | — |
| `answered_at` | `timestamp without time zone` | 否 | 1,146 / 1,146 | — |
| `created_at` | `timestamp without time zone` | 否 | 1,146 / 1,146 | — |
| `mode` | `character varying(16)` | 是 | 1,065 / 1,146 | — |
| `subject_id` | `integer` | 否 | 1,146 / 1,146 | FK → subjects(id) |
| `question_version_id` | `bigint` | 否 | 1,146 / 1,146 | FK → question_versions(id) |
| `projection_state` | `character varying(20)` | 否 | 1,146 / 1,146 | CHECK |

## practice_sessions

职责：刷题会话时长与幂等响应。决定：保留；响应/范围 JSON 是请求快照；scope KP 当前无悬挂。

ORM 来源：`backend/app/models/practice_session.py:18`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 146 / 146 | PK |
| `user_id` | `integer` | 否 | 146 / 146 | FK → users(id); 唯一索引（含组合/条件） |
| `subject_id` | `integer` | 否 | 146 / 146 | FK → subjects(id) |
| `request_id` | `character varying(128)` | 否 | 146 / 146 | 唯一索引（含组合/条件） |
| `mode` | `character varying(16)` | 否 | 146 / 146 | — |
| `started_at` | `timestamp without time zone` | 否 | 146 / 146 | CHECK |
| `finished_at` | `timestamp without time zone` | 否 | 146 / 146 | CHECK |
| `duration_sec` | `integer` | 否 | 146 / 146 | CHECK |
| `question_count` | `integer` | 否 | 146 / 146 | — |
| `answered_count` | `integer` | 否 | 146 / 146 | — |
| `correct_count` | `integer` | 否 | 146 / 146 | — |
| `wrong_count` | `integer` | 否 | 146 / 146 | — |
| `status` | `character varying(16)` | 否 | 146 / 146 | — |
| `created_at` | `timestamp without time zone` | 否 | 146 / 146 | — |
| `submission_payload_hash` | `character varying(64)` | 是 | 127 / 146 | — |
| `submission_response` | `json` | 是 | 127 / 146 | — |
| `scope_type` | `character varying(32)` | 是 | 89 / 146 | — |
| `scope_root_knowledge_point_id` | `integer` | 是 | 89 / 146 | — |
| `scope_snapshot` | `json` | 是 | 116 / 146 | — |

## question_embeddings

职责：按模型保存向量派生投影。决定：保留；F3 修复过期数据；content_text/embedding_dim 可有限精简。

来源：Alembic / SQL 管理，非 ORM 映射。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `bigint` | 否 | 3,284 / 3,284 | PK |
| `question_id` | `integer` | 否 | 3,284 / 3,284 | FK → questions(id); UK（组合） |
| `question_type` | `character varying(32)` | 否 | 3,284 / 3,284 | — |
| `embedding_dim` | `integer` | 否 | 3,284 / 3,284 | — |
| `content_hash` | `character varying(64)` | 否 | 3,284 / 3,284 | — |
| `content_text` | `text` | 否 | 3,284 / 3,284 | — |
| `embedding` | `vector(1024)` | 否 | 3,284 / 3,284 | — |
| `created_at` | `timestamp without time zone` | 否 | 3,284 / 3,284 | — |
| `updated_at` | `timestamp without time zone` | 否 | 3,284 / 3,284 | — |
| `embedded_at` | `timestamp without time zone` | 否 | 3,284 / 3,284 | — |
| `subject_id` | `integer` | 否 | 3,284 / 3,284 | FK → subjects(id) |
| `model_id` | `integer` | 否 | 3,284 / 3,284 | FK → admin_ai_model_configs(id); UK（组合） |

## question_imports

职责：人工审核暂存区与来源证据。决定：保留；F4 发布目标悬挂；不能删除以绕过人工确认。

ORM 来源：`backend/app/models/question_import.py:21`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 45 / 45 | PK |
| `batch_id` | `character varying(64)` | 否 | 45 / 45 | — |
| `source_type` | `character varying(16)` | 否 | 45 / 45 | — |
| `source_file` | `character varying(256)` | 是 | 45 / 45 | — |
| `question_type` | `character varying(32)` | 是 | 45 / 45 | CHECK |
| `raw_data` | `json` | 否 | 45 / 45 | — |
| `parsed_content` | `json` | 是 | 45 / 45 | — |
| `parsed_options` | `json` | 是 | 45 / 45 | — |
| `parsed_answer` | `text` | 是 | 44 / 45 | — |
| `parsed_analysis` | `text` | 是 | 32 / 45 | — |
| `status` | `character varying(16)` | 否 | 45 / 45 | — |
| `review_note` | `text` | 是 | 0 / 45 | — |
| `question_id` | `bigint` | 是 | 31 / 45 | — |
| `ai_generated` | `boolean` | 否 | 45 / 45 | — |
| `ai_source` | `character varying(32)` | 是 | 32 / 45 | — |
| `ai_confidence` | `double precision` | 是 | 27 / 45 | — |
| `ai_metadata` | `json` | 是 | 33 / 45 | — |
| `ai_raw_response` | `text` | 是 | 32 / 45 | — |
| `ai_reviewed_at` | `timestamp without time zone` | 是 | 0 / 45 | — |
| `ai_answer_flag` | `boolean` | 否 | 45 / 45 | — |
| `created_at` | `timestamp without time zone` | 否 | 45 / 45 | — |
| `updated_at` | `timestamp without time zone` | 否 | 45 / 45 | — |
| `math_regions` | `json` | 是 | 0 / 45 | — |
| `question_hash` | `character varying(32)` | 是 | 45 / 45 | — |
| `duplicate_status` | `character varying(32)` | 否 | 45 / 45 | — |
| `duplicate_of_question_id` | `bigint` | 是 | 0 / 45 | — |
| `duplicate_of_import_id` | `bigint` | 是 | 0 / 45 | — |
| `reject_reason` | `text` | 是 | 14 / 45 | — |
| `reviewed_by` | `integer` | 是 | 45 / 45 | — |
| `reviewed_at` | `timestamp without time zone` | 是 | 45 / 45 | — |
| `superseded_by_batch_id` | `character varying(64)` | 是 | 0 / 45 | — |
| `superseded_at` | `timestamp without time zone` | 是 | 0 / 45 | — |
| `subject_id` | `integer` | 是 | 44 / 45 | FK → subjects(id) |
| `source_question_no` | `character varying(32)` | 是 | 0 / 45 | — |
| `source_question_label` | `character varying(32)` | 是 | 0 / 45 | — |
| `source_image_seq` | `integer` | 是 | 0 / 45 | — |
| `source_image_name` | `character varying(256)` | 是 | 0 / 45 | — |
| `source_page_start` | `integer` | 是 | 0 / 45 | — |
| `source_page_end` | `integer` | 是 | 0 / 45 | — |
| `source_order_index` | `integer` | 是 | 0 / 45 | — |
| `raw_text_preview` | `text` | 是 | 0 / 45 | — |
| `answer_status` | `character varying(24)` | 是 | 0 / 45 | — |
| `answer_source` | `character varying(16)` | 是 | 0 / 45 | — |
| `answer_confidence` | `double precision` | 是 | 0 / 45 | — |
| `review_priority` | `integer` | 是 | 0 / 45 | — |

## question_knowledge_points

职责：当前题目知识点唯一事实源。决定：保留；F2 同科目不变量；无需恢复 questions JSON 知识点列。

ORM 来源：`backend/app/models/question_knowledge_point.py:17`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 3,403 / 3,403 | PK |
| `question_id` | `integer` | 否 | 3,403 / 3,403 | FK → questions(id); UK（组合） |
| `knowledge_point_id` | `integer` | 否 | 3,403 / 3,403 | FK → knowledge_points(id); UK（组合） |
| `role` | `character varying(16)` | 否 | 3,403 / 3,403 | — |
| `weight` | `double precision` | 否 | 3,403 / 3,403 | — |
| `source` | `character varying(16)` | 否 | 3,403 / 3,403 | — |
| `created_at` | `timestamp without time zone` | 否 | 3,403 / 3,403 | — |
| `updated_at` | `timestamp without time zone` | 否 | 3,403 / 3,403 | — |
| `position` | `integer` | 否 | 3,403 / 3,403 | UK（组合） |

## question_version_knowledge_points

职责：版本知识点不可变快照。决定：保留；F2 当前修复不回写历史；位置/权重是快照的一部分。

ORM 来源：`backend/app/models/admin.py:298`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `bigint` | 否 | 3,757 / 3,757 | PK |
| `question_version_id` | `bigint` | 否 | 3,757 / 3,757 | FK → question_versions(id); UK（组合） |
| `knowledge_point_id` | `integer` | 否 | 3,757 / 3,757 | FK → knowledge_points(id); UK（组合） |
| `position` | `integer` | 否 | 3,757 / 3,757 | UK（组合） |
| `created_at` | `timestamp without time zone` | 否 | 3,757 / 3,757 | — |
| `role` | `character varying(16)` | 否 | 3,757 / 3,757 | — |
| `weight` | `double precision` | 否 | 3,757 / 3,757 | — |
| `source` | `character varying(16)` | 否 | 3,757 / 3,757 | — |
| `syllabus_knowledge_point_id` | `bigint` | 是 | 3,757 / 3,757 | FK → syllabus_knowledge_points(id) |

## question_versions

职责：不可变题目/判题版本。决定：保留；F1 当前投影漂移；95 条历史缺字段有兼容含义。

ORM 来源：`backend/app/models/admin.py:242`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `bigint` | 否 | 3,903 / 3,903 | PK |
| `question_id` | `integer` | 否 | 3,903 / 3,903 | UK（组合） |
| `version` | `integer` | 否 | 3,903 / 3,903 | UK（组合） |
| `content` | `json` | 否 | 3,903 / 3,903 | — |
| `options` | `json` | 是 | 3,903 / 3,903 | — |
| `answer` | `text` | 否 | 3,903 / 3,903 | — |
| `analysis` | `text` | 是 | 3,139 / 3,903 | — |
| `difficulty` | `smallint` | 否 | 3,903 / 3,903 | — |
| `edited_by` | `integer` | 是 | 292 / 3,903 | FK → admin_users(id) |
| `edit_reason` | `text` | 是 | 3,679 / 3,903 | — |
| `created_at` | `timestamp without time zone` | 否 | 3,903 / 3,903 | — |
| `subject_id` | `integer` | 是 | 3,808 / 3,903 | — |
| `question_type` | `character varying(32)` | 是 | 3,808 / 3,903 | — |
| `image_url` | `json` | 是 | 3,290 / 3,903 | — |
| `is_active` | `boolean` | 是 | 3,842 / 3,903 | — |
| `change_source` | `character varying(32)` | 否 | 3,903 / 3,903 | — |
| `state_hash` | `character varying(64)` | 是 | 3,808 / 3,903 | — |
| `source` | `character varying(64)` | 是 | 3,808 / 3,903 | — |
| `source_type` | `character varying(16)` | 是 | 3,216 / 3,903 | — |
| `source_file` | `character varying(256)` | 是 | 3,808 / 3,903 | — |
| `raw_content` | `text` | 是 | 3,048 / 3,903 | — |
| `year` | `smallint` | 是 | 1,275 / 3,903 | — |

## questions

职责：当前正式题目投影。决定：保留；F1/F2/F7；sync_uuid 全非空可评估固化约束。

ORM 来源：`backend/app/models/question.py:23`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 3,403 / 3,403 | PK |
| `question_type` | `character varying(32)` | 否 | 3,403 / 3,403 | CHECK |
| `content` | `json` | 否 | 3,403 / 3,403 | — |
| `options` | `json` | 是 | 3,403 / 3,403 | — |
| `answer` | `text` | 否 | 3,403 / 3,403 | — |
| `analysis` | `text` | 是 | 2,684 / 3,403 | — |
| `difficulty` | `smallint` | 否 | 3,403 / 3,403 | — |
| `source` | `character varying(64)` | 是 | 3,403 / 3,403 | — |
| `source_type` | `character varying(16)` | 是 | 2,896 / 3,403 | — |
| `source_file` | `character varying(256)` | 是 | 3,403 / 3,403 | — |
| `import_batch_id` | `character varying(64)` | 是 | 3,403 / 3,403 | — |
| `raw_content` | `text` | 是 | 2,676 / 3,403 | — |
| `image_url` | `json` | 是 | 3,380 / 3,403 | — |
| `year` | `smallint` | 是 | 1,238 / 3,403 | — |
| `review_status` | `character varying(16)` | 否 | 3,403 / 3,403 | — |
| `is_active` | `boolean` | 否 | 3,403 / 3,403 | — |
| `created_at` | `timestamp without time zone` | 否 | 3,403 / 3,403 | — |
| `updated_at` | `timestamp without time zone` | 否 | 3,403 / 3,403 | — |
| `question_hash` | `character varying(32)` | 是 | 3,403 / 3,403 | — |
| `sync_uuid` | `character varying(36)` | 是 | 3,403 / 3,403 | 唯一索引（含组合/条件） |
| `sync_version` | `integer` | 否 | 3,403 / 3,403 | — |
| `subject_id` | `integer` | 否 | 3,403 / 3,403 | FK → subjects(id) |
| `current_version_id` | `bigint` | 是 | 3,403 / 3,403 | FK → question_versions(id) |

## recommendation_experiment_assignments

职责：用户实验稳定分桶。决定：保留空表；实验无分配不能据此删表。

ORM 来源：`backend/app/models/recommendation_experiment_assignment.py:10`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 0 / 0 | PK |
| `experiment_id` | `integer` | 否 | 0 / 0 | FK → recommendation_experiments(id); UK（组合） |
| `user_id` | `integer` | 否 | 0 / 0 | FK → users(id); UK（组合） |
| `variant_key` | `character varying(16)` | 否 | 0 / 0 | — |
| `strategy` | `character varying(32)` | 否 | 0 / 0 | — |
| `assigned_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `updated_at` | `timestamp without time zone` | 否 | 0 / 0 | — |

## recommendation_experiments

职责：推荐实验配置与生命周期。决定：保留；时间/结束字段为空不表示冗余；策略引用先核验域。

ORM 来源：`backend/app/models/recommendation_experiment.py:10`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 1 / 1 | PK |
| `name` | `character varying(128)` | 否 | 1 / 1 | UK |
| `scene` | `character varying(32)` | 否 | 1 / 1 | — |
| `description` | `character varying(512)` | 是 | 0 / 1 | — |
| `status` | `character varying(16)` | 否 | 1 / 1 | — |
| `start_at` | `timestamp without time zone` | 是 | 0 / 1 | — |
| `end_at` | `timestamp without time zone` | 是 | 0 / 1 | — |
| `traffic_ratio` | `double precision` | 否 | 1 / 1 | — |
| `variants` | `json` | 是 | 1 / 1 | — |
| `created_at` | `timestamp without time zone` | 否 | 1 / 1 | — |
| `updated_at` | `timestamp without time zone` | 否 | 1 / 1 | — |
| `max_traffic_percent` | `double precision` | 否 | 1 / 1 | — |
| `fallback_strategy_name` | `character varying(64)` | 是 | 0 / 1 | — |
| `auto_pause_on_error_rate` | `double precision` | 是 | 0 / 1 | — |
| `min_sample_size` | `integer` | 否 | 1 / 1 | — |
| `started_at` | `timestamp without time zone` | 是 | 0 / 1 | — |
| `ended_at` | `timestamp without time zone` | 是 | 0 / 1 | — |

## recommendation_logs

职责：推荐曝光/作答事实。决定：保留；点击与实验字段空仍有协议职责；评估保留周期。

ORM 来源：`backend/app/models/recommendation_log.py:9`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 318 / 318 | PK |
| `user_id` | `integer` | 否 | 318 / 318 | FK → users(id) |
| `question_id` | `integer` | 否 | 318 / 318 | FK → questions(id) |
| `scene` | `character varying(32)` | 否 | 318 / 318 | — |
| `strategy` | `character varying(32)` | 否 | 318 / 318 | — |
| `source_question_id` | `integer` | 是 | 0 / 318 | — |
| `recommend_score` | `double precision` | 是 | 318 / 318 | — |
| `similarity` | `double precision` | 是 | 0 / 318 | — |
| `reason` | `character varying(256)` | 是 | 318 / 318 | — |
| `request_id` | `character varying(64)` | 是 | 318 / 318 | — |
| `experiment_id` | `integer` | 是 | 0 / 318 | — |
| `variant_key` | `character varying(16)` | 是 | 0 / 318 | — |
| `strategy_config_id` | `integer` | 是 | 318 / 318 | — |
| `mastery_before` | `double precision` | 是 | 198 / 318 | — |
| `mastery_after` | `double precision` | 是 | 198 / 318 | — |
| `mastery_delta` | `double precision` | 是 | 198 / 318 | — |
| `shown_at` | `timestamp without time zone` | 否 | 318 / 318 | — |
| `clicked_at` | `timestamp without time zone` | 是 | 0 / 318 | — |
| `answered_at` | `timestamp without time zone` | 是 | 198 / 318 | — |
| `is_correct` | `boolean` | 是 | 198 / 318 | — |
| `created_at` | `timestamp without time zone` | 否 | 318 / 318 | — |
| `updated_at` | `timestamp without time zone` | 否 | 318 / 318 | — |
| `subject_id` | `integer` | 否 | 318 / 318 | FK → subjects(id) |

## recommendation_metrics_daily

职责：推荐每日聚合投影。决定：保留；F6 空 variant 唯一性与咨询锁范围，支持重算。

ORM 来源：`backend/app/models/recommendation_metrics_daily.py:18`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 37 / 37 | PK |
| `date` | `date` | 否 | 37 / 37 | UK（组合） |
| `scene` | `character varying(32)` | 否 | 37 / 37 | UK（组合） |
| `strategy` | `character varying(32)` | 否 | 37 / 37 | UK（组合） |
| `variant_key` | `character varying(16)` | 是 | 0 / 37 | UK（组合） |
| `exposure_count` | `integer` | 否 | 37 / 37 | — |
| `click_count` | `integer` | 否 | 37 / 37 | — |
| `answer_count` | `integer` | 否 | 37 / 37 | — |
| `correct_count` | `integer` | 否 | 37 / 37 | — |
| `wrong_count` | `integer` | 否 | 37 / 37 | — |
| `avg_recommend_score` | `double precision` | 否 | 37 / 37 | — |
| `avg_similarity` | `double precision` | 否 | 37 / 37 | — |
| `avg_mastery_before` | `double precision` | 是 | 24 / 37 | — |
| `avg_mastery_after` | `double precision` | 是 | 24 / 37 | — |
| `avg_mastery_delta` | `double precision` | 是 | 24 / 37 | — |
| `completion_rate` | `double precision` | 否 | 37 / 37 | — |
| `accuracy` | `double precision` | 否 | 37 / 37 | — |
| `ctr` | `double precision` | 否 | 37 / 37 | — |
| `created_at` | `timestamp without time zone` | 否 | 37 / 37 | — |
| `updated_at` | `timestamp without time zone` | 否 | 37 / 37 | — |
| `subject_id` | `integer` | 否 | 37 / 37 | FK → subjects(id); UK（组合） |

## recommendation_strategy_configs

职责：推荐策略参数。决定：保留；策略身份与实验身份分开，JSON 参数需兼容版本。

ORM 来源：`backend/app/models/recommendation_strategy_config.py:10`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 6 / 6 | PK |
| `name` | `character varying(64)` | 否 | 6 / 6 | UK |
| `display_name` | `character varying(128)` | 否 | 6 / 6 | — |
| `description` | `character varying(512)` | 是 | 1 / 6 | — |
| `scene` | `character varying(32)` | 否 | 6 / 6 | — |
| `is_active` | `boolean` | 否 | 6 / 6 | — |
| `is_default` | `boolean` | 否 | 6 / 6 | — |
| `weight_vector_similarity` | `double precision` | 否 | 6 / 6 | — |
| `weight_knowledge_overlap` | `double precision` | 否 | 6 / 6 | — |
| `weight_difficulty_match` | `double precision` | 否 | 6 / 6 | — |
| `weight_mastery_gap` | `double precision` | 否 | 6 / 6 | — |
| `weight_path_priority` | `double precision` | 否 | 6 / 6 | — |
| `exploration_ratio` | `double precision` | 否 | 6 / 6 | — |
| `config_json` | `json` | 是 | 6 / 6 | — |
| `created_at` | `timestamp without time zone` | 否 | 6 / 6 | — |
| `updated_at` | `timestamp without time zone` | 否 | 6 / 6 | — |

## refresh_tokens

职责：刷新令牌哈希与撤销状态。决定：保留；过期/撤销清理与账号生命周期统一，不存原始令牌。

ORM 来源：`backend/app/models/refresh_token.py:9`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 70 / 70 | PK |
| `user_id` | `integer` | 否 | 70 / 70 | FK → users(id) |
| `token_hash` | `character varying(64)` | 否 | 70 / 70 | 唯一索引（含组合/条件） |
| `expires_at` | `timestamp without time zone` | 否 | 70 / 70 | — |
| `revoked_at` | `timestamp without time zone` | 是 | 1 / 70 | — |
| `created_at` | `timestamp without time zone` | 否 | 70 / 70 | — |

## review_records

职责：每次复习及幂等结果。决定：保留；schedule occurrence 与 request 唯一；历史结果不能实时重算替代。

ORM 来源：`backend/app/models/review_scheduler.py:76`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 772 / 772 | PK |
| `user_id` | `integer` | 否 | 772 / 772 | FK → users(id); UK（组合） |
| `question_id` | `integer` | 否 | 772 / 772 | FK → questions(id) |
| `schedule_id` | `integer` | 是 | 772 / 772 | FK → review_schedules(id); UK（组合） |
| `rating` | `integer` | 否 | 772 / 772 | CHECK |
| `interval_before` | `integer` | 是 | 772 / 772 | — |
| `interval_after` | `integer` | 是 | 772 / 772 | — |
| `ease_factor_before` | `double precision` | 是 | 772 / 772 | — |
| `ease_factor_after` | `double precision` | 是 | 772 / 772 | — |
| `reviewed_at` | `timestamp without time zone` | 否 | 772 / 772 | — |
| `question_version_id` | `bigint` | 否 | 772 / 772 | FK → question_versions(id) |
| `request_id` | `character varying(128)` | 否 | 772 / 772 | UK（组合） |
| `occurrence_seq` | `integer` | 否 | 772 / 772 | CHECK; UK（组合） |
| `user_answer` | `text` | 是 | 685 / 772 | — |
| `is_correct` | `boolean` | 是 | 772 / 772 | — |
| `next_review_at` | `timestamp without time zone` | 是 | 685 / 772 | — |
| `mastery_percent` | `integer` | 是 | 685 / 772 | CHECK |
| `mastered` | `boolean` | 是 | 685 / 772 | — |

## review_schedules

职责：SM-2 错题复习调度。决定：保留；当次 occurrence 与版本维护，mastered 当前无投影差异。

ORM 来源：`backend/app/models/review_scheduler.py:22`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 318 / 318 | PK |
| `user_id` | `integer` | 否 | 318 / 318 | FK → users(id); UK（组合） |
| `question_id` | `integer` | 否 | 318 / 318 | FK → questions(id); UK（组合） |
| `interval` | `integer` | 否 | 318 / 318 | CHECK |
| `ease_factor` | `double precision` | 否 | 318 / 318 | — |
| `repetitions` | `integer` | 否 | 318 / 318 | CHECK |
| `next_review_at` | `timestamp without time zone` | 是 | 318 / 318 | — |
| `last_reviewed_at` | `timestamp without time zone` | 是 | 259 / 318 | — |
| `created_at` | `timestamp without time zone` | 否 | 318 / 318 | — |
| `updated_at` | `timestamp without time zone` | 否 | 318 / 318 | — |
| `mastered` | `boolean` | 否 | 318 / 318 | — |
| `subject_id` | `integer` | 是 | 318 / 318 | FK → subjects(id) |
| `question_version_id` | `bigint` | 否 | 318 / 318 | FK → question_versions(id) |
| `is_active` | `boolean` | 否 | 318 / 318 | — |
| `occurrence_seq` | `integer` | 否 | 318 / 318 | CHECK |

## review_sessions

职责：今日复习分组时长。决定：保留；不与刷题/番茄钟事实合表；请求可按科目分组。

ORM 来源：`backend/app/models/review_scheduler.py:131`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 99 / 99 | PK |
| `user_id` | `integer` | 否 | 99 / 99 | FK → users(id); UK（组合） |
| `subject_id` | `integer` | 是 | 99 / 99 | FK → subjects(id) |
| `request_id` | `character varying(160)` | 否 | 99 / 99 | UK（组合） |
| `started_at` | `timestamp without time zone` | 否 | 99 / 99 | CHECK |
| `finished_at` | `timestamp without time zone` | 否 | 99 / 99 | CHECK |
| `duration_sec` | `integer` | 否 | 99 / 99 | CHECK |
| `question_count` | `integer` | 否 | 99 / 99 | — |
| `correct_count` | `integer` | 否 | 99 / 99 | — |
| `wrong_count` | `integer` | 否 | 99 / 99 | — |
| `status` | `character varying(16)` | 否 | 99 / 99 | — |
| `created_at` | `timestamp without time zone` | 否 | 99 / 99 | — |

## role_permissions

职责：角色权限授权关系。决定：保留；granted_by 空符合种子授权，反向权限索引有用途。

ORM 来源：`backend/app/models/admin.py:65`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `role_id` | `integer` | 否 | 79 / 79 | PK; FK → roles(id) |
| `permission_id` | `integer` | 否 | 79 / 79 | FK → permissions(id); PK |
| `granted_at` | `timestamp without time zone` | 否 | 79 / 79 | — |
| `granted_by` | `integer` | 是 | 0 / 79 | FK → admin_users(id) |

## roles

职责：管理员角色。决定：保留；按 name 判断系统角色，不依赖固定 numeric ID。

ORM 来源：`backend/app/models/admin.py:22`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 3 / 3 | PK |
| `name` | `character varying(64)` | 否 | 3 / 3 | UK |
| `display_name` | `character varying(64)` | 否 | 3 / 3 | — |
| `description` | `text` | 是 | 3 / 3 | — |
| `is_system` | `boolean` | 否 | 3 / 3 | — |
| `created_at` | `timestamp without time zone` | 否 | 3 / 3 | — |
| `updated_at` | `timestamp without time zone` | 否 | 3 / 3 | — |

## sequential_reservations

职责：顺序刷题并发预留。决定：保留空表；短时数据/幂等状态，生命周期不等于无功能。

ORM 来源：`backend/app/models/sequential_reservation.py:19`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 0 / 0 | PK |
| `user_id` | `integer` | 否 | 0 / 0 | FK → users(id); UK（组合） |
| `subject_id` | `integer` | 否 | 0 / 0 | FK → subjects(id); UK（组合） |
| `question_id` | `integer` | 否 | 0 / 0 | FK → questions(id); UK（组合） |
| `scope_key` | `character varying(64)` | 否 | 0 / 0 | UK（组合） |
| `start_request_id` | `character varying(128)` | 否 | 0 / 0 | — |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `expires_at` | `timestamp without time zone` | 否 | 0 / 0 | — |

## study_plan_days

职责：每日学习计划快照与完成量。决定：保留；plan/date 唯一，不能只保留当前计划配置。

ORM 来源：`backend/app/models/study_plan.py:76`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 68 / 68 | PK |
| `plan_id` | `integer` | 否 | 68 / 68 | FK → study_plans(id); UK（组合） |
| `plan_revision` | `integer` | 否 | 68 / 68 | CHECK |
| `plan_date` | `date` | 否 | 68 / 68 | UK（组合） |
| `target_minutes` | `integer` | 否 | 68 / 68 | CHECK |
| `is_rest_day` | `boolean` | 否 | 68 / 68 | — |
| `allocation_json` | `json` | 否 | 68 / 68 | — |
| `basis_json` | `json` | 否 | 68 / 68 | — |
| `created_at` | `timestamp without time zone` | 否 | 68 / 68 | — |
| `updated_at` | `timestamp without time zone` | 否 | 68 / 68 | — |

## study_plans

职责：用户长期学习计划。决定：保留；一用户一计划与每日快照分工明确。

ORM 来源：`backend/app/models/study_plan.py:21`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 1 / 1 | PK |
| `user_id` | `integer` | 否 | 1 / 1 | FK → users(id); UK |
| `target_date` | `date` | 否 | 1 / 1 | — |
| `daily_minutes` | `integer` | 否 | 1 / 1 | CHECK |
| `weekly_days` | `integer` | 否 | 1 / 1 | CHECK |
| `priority_mode` | `character varying(16)` | 否 | 1 / 1 | CHECK |
| `revision` | `integer` | 否 | 1 / 1 | CHECK |
| `is_active` | `boolean` | 否 | 1 / 1 | — |
| `created_at` | `timestamp without time zone` | 否 | 1 / 1 | — |
| `updated_at` | `timestamp without time zone` | 否 | 1 / 1 | — |

## subjects

职责：科目层级和停用范围。决定：保留；path/level 为受控层级投影；F7 删除策略统一。

ORM 来源：`backend/app/models/admin.py:147`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 10 / 10 | PK |
| `parent_id` | `integer` | 是 | 6 / 10 | FK → subjects(id) |
| `code` | `character varying(32)` | 否 | 10 / 10 | CHECK; UK |
| `name` | `character varying(64)` | 否 | 10 / 10 | — |
| `level` | `smallint` | 否 | 10 / 10 | — |
| `path` | `character varying(128)` | 否 | 10 / 10 | — |
| `sort_order` | `integer` | 否 | 10 / 10 | — |
| `is_active` | `boolean` | 否 | 10 / 10 | — |
| `created_at` | `timestamp without time zone` | 否 | 10 / 10 | — |
| `updated_at` | `timestamp without time zone` | 否 | 10 / 10 | — |

## syllabus_knowledge_point_mappings

职责：跨大纲版本节点映射。决定：保留空表；当前只有一版大纲，无跨版数据正常。

ORM 来源：`backend/app/models/syllabus.py:138`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `bigint` | 否 | 0 / 0 | PK |
| `from_syllabus_knowledge_point_id` | `bigint` | 是 | 0 / 0 | CHECK; FK → syllabus_knowledge_points(id) |
| `to_syllabus_knowledge_point_id` | `bigint` | 是 | 0 / 0 | CHECK; FK → syllabus_knowledge_points(id) |
| `relation_type` | `character varying(16)` | 否 | 0 / 0 | CHECK |
| `note` | `character varying(256)` | 是 | 0 / 0 | — |
| `created_by` | `integer` | 是 | 0 / 0 | FK → admin_users(id) |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |

## syllabus_knowledge_points

职责：大纲版本成员与层级。决定：保留；不能与知识点字典合并而丢失版本成员身份。

ORM 来源：`backend/app/models/syllabus.py:85`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `bigint` | 否 | 499 / 499 | PK |
| `syllabus_version_id` | `integer` | 否 | 499 / 499 | FK → syllabus_versions(id); UK（组合） |
| `knowledge_point_id` | `integer` | 否 | 499 / 499 | FK → knowledge_points(id); UK（组合） |
| `subject_id` | `integer` | 否 | 499 / 499 | FK → subjects(id) |
| `name_snapshot` | `character varying(128)` | 否 | 499 / 499 | — |
| `normalized_name_snapshot` | `character varying(128)` | 否 | 499 / 499 | — |
| `description_snapshot` | `text` | 是 | 499 / 499 | — |
| `difficulty_level_snapshot` | `smallint` | 否 | 499 / 499 | CHECK |
| `sort_order` | `integer` | 否 | 499 / 499 | — |
| `created_at` | `timestamp without time zone` | 否 | 499 / 499 | — |

## syllabus_versions

职责：大纲版本发布身份。决定：保留；当前 1 版不意味未来版本引用可删除。

ORM 来源：`backend/app/models/syllabus.py:22`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 1 / 1 | PK |
| `code` | `character varying(64)` | 否 | 1 / 1 | UK |
| `name` | `character varying(128)` | 否 | 1 / 1 | — |
| `root_subject_id` | `integer` | 否 | 1 / 1 | FK → subjects(id) |
| `effective_year` | `smallint` | 否 | 1 / 1 | CHECK |
| `status` | `character varying(16)` | 否 | 1 / 1 | CHECK; 唯一索引（含组合/条件） |
| `description` | `text` | 是 | 1 / 1 | — |
| `activated_at` | `timestamp without time zone` | 是 | 1 / 1 | — |
| `created_by` | `integer` | 是 | 0 / 1 | FK → admin_users(id) |
| `updated_by` | `integer` | 是 | 0 / 1 | FK → admin_users(id) |
| `created_at` | `timestamp without time zone` | 否 | 1 / 1 | — |
| `updated_at` | `timestamp without time zone` | 否 | 1 / 1 | — |

## tags

职责：兼容轻标签与同步包字典。决定：退役候选但当前保留；先取消 API/同步协议消费者，空表不足以 DROP。

ORM 来源：`backend/app/models/tag.py:10`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 0 / 0 | PK |
| `name` | `character varying(64)` | 否 | 0 / 0 | — |
| `parent_id` | `integer` | 是 | 0 / 0 | — |
| `sort_order` | `integer` | 否 | 0 / 0 | — |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `sync_uuid` | `character varying(36)` | 是 | 0 / 0 | 唯一索引（含组合/条件） |
| `subject_id` | `integer` | 否 | 0 / 0 | FK → subjects(id) |

## task_outbox

职责：DB 到 Redis 的事务消息。决定：保留；40 条均有 owner；终态/lease 字段与可靠性职责明确。

ORM 来源：`backend/app/models/task_outbox.py:64`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `bigint` | 否 | 40 / 40 | PK |
| `task_id` | `character varying(64)` | 否 | 40 / 40 | UK |
| `task_type` | `character varying(32)` | 否 | 40 / 40 | — |
| `payload` | `jsonb` | 否 | 40 / 40 | — |
| `schema_version` | `integer` | 否 | 40 / 40 | — |
| `status` | `character varying(16)` | 否 | 40 / 40 | — |
| `lease_token` | `character varying(64)` | 是 | 0 / 40 | — |
| `lease_expires_at` | `timestamp without time zone` | 是 | 0 / 40 | — |
| `published_at` | `timestamp without time zone` | 是 | 40 / 40 | — |
| `retry_count` | `integer` | 否 | 40 / 40 | — |
| `error_message` | `text` | 是 | 0 / 40 | — |
| `created_at` | `timestamp without time zone` | 否 | 40 / 40 | — |
| `updated_at` | `timestamp without time zone` | 否 | 40 / 40 | — |
| `owner_user_id` | `integer` | 是 | 40 / 40 | — |

## user_adaptive_profile

职责：用户级间隔/难度自适应。决定：保留；用户全局参数，不替代知识点级状态。

ORM 来源：`backend/app/models/user_adaptive_profile.py:11`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 1 / 1 | PK |
| `user_id` | `integer` | 否 | 1 / 1 | FK → users(id); 唯一索引（含组合/条件） |
| `interval_factor` | `double precision` | 否 | 1 / 1 | — |
| `min_interval_factor` | `double precision` | 否 | 1 / 1 | — |
| `max_interval_factor` | `double precision` | 否 | 1 / 1 | — |
| `target_recall_rate` | `double precision` | 否 | 1 / 1 | — |
| `recent_due_count` | `integer` | 否 | 1 / 1 | — |
| `recent_due_correct_count` | `integer` | 否 | 1 / 1 | — |
| `last_adjusted_at` | `timestamp without time zone` | 是 | 1 / 1 | — |
| `created_at` | `timestamp without time zone` | 否 | 1 / 1 | — |
| `updated_at` | `timestamp without time zone` | 否 | 1 / 1 | — |

## user_formula_favorites

职责：用户卡片收藏。决定：保留；user/card 唯一，与卡片本体解耦。

ORM 来源：`backend/app/models/formula.py:313`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 6 / 6 | PK |
| `user_id` | `integer` | 否 | 6 / 6 | UK（组合）; FK → users(id) |
| `formula_card_id` | `integer` | 否 | 6 / 6 | UK（组合）; FK → formula_cards(id) |
| `created_at` | `timestamp without time zone` | 否 | 6 / 6 | — |

## user_knowledge_adaptive_state

职责：知识点级间隔倍率。决定：保留；不是掌握度表的重复；user/KP 唯一。

ORM 来源：`backend/app/models/user_knowledge_adaptive_state.py:11`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 73 / 73 | PK |
| `user_id` | `integer` | 否 | 73 / 73 | UK（组合）; FK → users(id) |
| `knowledge_point_id` | `integer` | 否 | 73 / 73 | UK（组合）; FK → knowledge_points(id) |
| `interval_factor` | `double precision` | 否 | 73 / 73 | — |
| `due_review_count` | `integer` | 否 | 73 / 73 | — |
| `due_review_correct_count` | `integer` | 否 | 73 / 73 | — |
| `overdue_wrong_count` | `integer` | 否 | 73 / 73 | — |
| `last_adjusted_at` | `timestamp without time zone` | 是 | 73 / 73 | — |
| `created_at` | `timestamp without time zone` | 否 | 73 / 73 | — |
| `updated_at` | `timestamp without time zone` | 否 | 73 / 73 | — |

## user_knowledge_states

职责：知识点掌握度与置信度投影。决定：保留；计数/科目检查通过；评估两组掌握度索引覆盖。

ORM 来源：`backend/app/models/user_knowledge_state.py:19`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 222 / 222 | PK |
| `user_id` | `integer` | 否 | 222 / 222 | UK（组合）; FK → users(id) |
| `knowledge_point_id` | `integer` | 否 | 222 / 222 | UK（组合）; FK → knowledge_points(id) |
| `attempt_count` | `integer` | 否 | 222 / 222 | — |
| `correct_count` | `integer` | 否 | 222 / 222 | — |
| `wrong_count` | `integer` | 否 | 222 / 222 | — |
| `accuracy` | `double precision` | 否 | 222 / 222 | — |
| `mastery_score` | `double precision` | 否 | 222 / 222 | — |
| `weakness_level` | `character varying(16)` | 否 | 222 / 222 | — |
| `last_practiced_at` | `timestamp without time zone` | 是 | 222 / 222 | — |
| `last_wrong_at` | `timestamp without time zone` | 是 | 99 / 222 | — |
| `created_at` | `timestamp without time zone` | 否 | 222 / 222 | — |
| `updated_at` | `timestamp without time zone` | 否 | 222 / 222 | — |
| `confidence` | `double precision` | 否 | 222 / 222 | — |
| `recent_answer_count` | `integer` | 否 | 222 / 222 | — |
| `recent_correct_count` | `integer` | 否 | 222 / 222 | — |
| `recent_wrong_count` | `integer` | 否 | 222 / 222 | — |
| `last_is_correct` | `boolean` | 是 | 222 / 222 | — |
| `last_answer_time_seconds` | `integer` | 是 | 222 / 222 | — |
| `subject_id` | `integer` | 否 | 222 / 222 | FK → subjects(id) |

## user_pomodoro_settings

职责：用户学习日起点等番茄钟设置。决定：保留；1:1 配置与会话事实分离。

ORM 来源：`backend/app/models/pomodoro.py:173`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `user_id` | `integer` | 否 | 1 / 1 | FK → users(id); PK |
| `day_start_minute` | `integer` | 否 | 1 / 1 | — |
| `created_at` | `timestamp without time zone` | 否 | 1 / 1 | — |
| `updated_at` | `timestamp without time zone` | 否 | 1 / 1 | — |

## user_question_difficulty_state

职责：个人题目难度观测。决定：保留；不把个人难度与题目公共 difficulty 合并。

ORM 来源：`backend/app/models/user_question_difficulty_state.py:19`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 874 / 874 | PK |
| `user_id` | `integer` | 否 | 874 / 874 | UK（组合）; FK → users(id) |
| `question_id` | `integer` | 否 | 874 / 874 | UK（组合）; FK → questions(id) |
| `personal_difficulty_score` | `double precision` | 否 | 874 / 874 | — |
| `difficulty_label` | `character varying(20)` | 否 | 874 / 874 | — |
| `answer_count` | `integer` | 否 | 874 / 874 | — |
| `correct_count` | `integer` | 否 | 874 / 874 | — |
| `wrong_count` | `integer` | 否 | 874 / 874 | — |
| `avg_answer_time_seconds` | `double precision` | 是 | 874 / 874 | — |
| `fast_correct_count` | `integer` | 否 | 874 / 874 | — |
| `slow_correct_count` | `integer` | 否 | 874 / 874 | — |
| `slow_wrong_count` | `integer` | 否 | 874 / 874 | — |
| `overdue_wrong_count` | `integer` | 否 | 874 / 874 | — |
| `last_updated_at` | `timestamp without time zone` | 是 | 874 / 874 | — |
| `created_at` | `timestamp without time zone` | 否 | 874 / 874 | — |
| `updated_at` | `timestamp without time zone` | 否 | 874 / 874 | — |

## user_question_state

职责：Leitner 题目复习选题状态。决定：保留；与 SM-2 调度分开，现有计数与盒级未见异常。

ORM 来源：`backend/app/models/user_question_state.py:17`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 878 / 878 | PK |
| `user_id` | `integer` | 否 | 878 / 878 | UK（组合）; FK → users(id) |
| `question_id` | `integer` | 否 | 878 / 878 | UK（组合）; FK → questions(id) |
| `box_level` | `integer` | 否 | 878 / 878 | — |
| `last_answered_at` | `timestamp without time zone` | 是 | 878 / 878 | — |
| `next_review_at` | `timestamp without time zone` | 是 | 878 / 878 | — |
| `correct_streak` | `integer` | 否 | 878 / 878 | — |
| `wrong_streak` | `integer` | 否 | 878 / 878 | — |
| `answer_count` | `integer` | 否 | 878 / 878 | — |
| `correct_count` | `integer` | 否 | 878 / 878 | — |
| `wrong_count` | `integer` | 否 | 878 / 878 | — |
| `last_is_correct` | `boolean` | 是 | 878 / 878 | — |
| `last_answer_time_seconds` | `integer` | 是 | 678 / 878 | — |
| `created_at` | `timestamp without time zone` | 否 | 878 / 878 | — |
| `updated_at` | `timestamp without time zone` | 否 | 878 / 878 | — |

## user_recommend_preference

职责：用户推荐权重偏好。决定：保留空表；默认值路径与自适应服务有消费者。

ORM 来源：`backend/app/models/user_recommend_preference.py:11`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 0 / 0 | PK |
| `user_id` | `integer` | 否 | 0 / 0 | FK → users(id); 唯一索引（含组合/条件） |
| `due_weight` | `double precision` | 否 | 0 / 0 | — |
| `weakness_weight` | `double precision` | 否 | 0 / 0 | — |
| `wrong_weight` | `double precision` | 否 | 0 / 0 | — |
| `new_question_weight` | `double precision` | 否 | 0 / 0 | — |
| `diversity_weight` | `double precision` | 否 | 0 / 0 | — |
| `difficulty_weight` | `double precision` | 否 | 0 / 0 | — |
| `path_weight` | `double precision` | 否 | 0 / 0 | — |
| `last_adjusted_at` | `timestamp without time zone` | 是 | 0 / 0 | — |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `updated_at` | `timestamp without time zone` | 否 | 0 / 0 | — |

## users

职责：微信唯一身份与账号生命周期。决定：保留；软删除/封禁空字段有职责；无 session_key 列。

ORM 来源：`backend/app/models/user.py:9`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 5 / 5 | PK |
| `openid` | `character varying(64)` | 否 | 5 / 5 | 唯一索引（含组合/条件） |
| `nickname` | `character varying(64)` | 是 | 1 / 5 | — |
| `avatar_url` | `character varying(256)` | 是 | 1 / 5 | — |
| `created_at` | `timestamp without time zone` | 否 | 5 / 5 | — |
| `updated_at` | `timestamp without time zone` | 否 | 5 / 5 | — |
| `is_banned` | `boolean` | 否 | 5 / 5 | — |
| `banned_reason` | `character varying(256)` | 是 | 0 / 5 | — |
| `banned_at` | `timestamp without time zone` | 是 | 0 / 5 | — |
| `banned_by` | `integer` | 是 | 0 / 5 | FK → admin_users(id) |
| `deleted_at` | `timestamp without time zone` | 是 | 0 / 5 | — |

## watermark_rules

职责：OCR/PDF 水印规则配置。决定：保留空表；规则能力与质量门禁不是识别日志。

ORM 来源：`backend/app/models/watermark_rule.py:11`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 0 / 0 | PK |
| `pattern` | `text` | 否 | 0 / 0 | — |
| `rule_type` | `character varying(16)` | 否 | 0 / 0 | — |
| `description` | `character varying(128)` | 是 | 0 / 0 | — |
| `is_active` | `boolean` | 否 | 0 / 0 | — |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `updated_at` | `timestamp without time zone` | 否 | 0 / 0 | — |

## worker_credentials

职责：外部 Worker 凭据摘要与轮换。决定：保留空表；哈希身份控制面，不与管理员凭据合并。

ORM 来源：`backend/app/models/worker_credential.py:19`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `character varying(64)` | 否 | 0 / 0 | PK |
| `worker_id` | `character varying(64)` | 否 | 0 / 0 | — |
| `key_hash` | `character varying(64)` | 否 | 0 / 0 | — |
| `is_active` | `boolean` | 否 | 0 / 0 | — |
| `created_at` | `timestamp without time zone` | 否 | 0 / 0 | — |
| `rotated_at` | `timestamp without time zone` | 是 | 0 / 0 | — |
| `expires_at` | `timestamp without time zone` | 是 | 0 / 0 | — |

## wrong_question_error_diagnoses

职责：错答发生级诊断与 AI 建议。决定：保留；practice/exam 可空来源有合法多 NULL 语义，不能统一改唯一语义。

ORM 来源：`backend/app/models/error_diagnosis.py:23`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `bigint` | 否 | 323 / 323 | PK |
| `user_id` | `integer` | 否 | 323 / 323 | FK → users(id) |
| `wrong_question_id` | `integer` | 否 | 323 / 323 | FK → wrong_questions(id) |
| `question_id` | `integer` | 否 | 323 / 323 | FK → questions(id) |
| `question_version_id` | `bigint` | 否 | 323 / 323 | FK → question_versions(id) |
| `practice_record_id` | `integer` | 是 | 239 / 323 | UK; FK → practice_records(id) |
| `exam_answer_id` | `bigint` | 是 | 0 / 323 | UK; FK → exam_answers(id) |
| `source_context` | `character varying(16)` | 否 | 323 / 323 | CHECK |
| `user_answer` | `text` | 是 | 323 / 323 | — |
| `occurred_at` | `timestamp without time zone` | 否 | 323 / 323 | — |
| `taxonomy_version` | `character varying(32)` | 否 | 323 / 323 | — |
| `classification_version` | `integer` | 否 | 323 / 323 | CHECK |
| `ai_primary_type` | `character varying(32)` | 是 | 0 / 323 | — |
| `ai_secondary_types` | `json` | 是 | 239 / 323 | — |
| `ai_confidence` | `double precision` | 是 | 0 / 323 | CHECK |
| `ai_reason` | `text` | 是 | 0 / 323 | — |
| `ai_status` | `character varying(16)` | 否 | 323 / 323 | CHECK |
| `ai_model` | `character varying(128)` | 是 | 0 / 323 | — |
| `ai_suggested_at` | `timestamp without time zone` | 是 | 0 / 323 | — |
| `user_primary_type` | `character varying(32)` | 是 | 200 / 323 | — |
| `user_secondary_types` | `json` | 是 | 246 / 323 | — |
| `user_confirmed_at` | `timestamp without time zone` | 是 | 200 / 323 | — |
| `created_at` | `timestamp without time zone` | 否 | 323 / 323 | — |
| `updated_at` | `timestamp without time zone` | 否 | 323 / 323 | — |
| `is_current` | `boolean` | 否 | 323 / 323 | — |

## wrong_questions

职责：错题当前归档/分析状态。决定：保留；317 行与 SM-2 参数分离；mastered 当前同版一致。

ORM 来源：`backend/app/models/wrong_question.py:22`。

| 字段 | 物理类型 | 可空 | 非空数 / 表行数 | 约束角色 |
|---|---|---|---:|---|
| `id` | `integer` | 否 | 317 / 317 | PK |
| `user_id` | `integer` | 否 | 317 / 317 | UK（组合）; FK → users(id) |
| `question_id` | `integer` | 否 | 317 / 317 | UK（组合）; FK → questions(id) |
| `wrong_answer` | `text` | 是 | 317 / 317 | — |
| `error_type` | `character varying(32)` | 否 | 317 / 317 | — |
| `ai_analysis` | `json` | 是 | 300 / 317 | — |
| `review_count` | `smallint` | 否 | 317 / 317 | — |
| `last_review_at` | `timestamp without time zone` | 是 | 304 / 317 | — |
| `mastered` | `boolean` | 否 | 317 / 317 | — |
| `created_at` | `timestamp without time zone` | 否 | 317 / 317 | — |
| `updated_at` | `timestamp without time zone` | 否 | 317 / 317 | — |
| `mastered_at` | `timestamp without time zone` | 是 | 255 / 317 | — |
| `is_active` | `boolean` | 否 | 317 / 317 | — |
| `removed_at` | `timestamp without time zone` | 是 | 69 / 317 | — |
| `question_version_id` | `bigint` | 否 | 317 / 317 | FK → question_versions(id) |
