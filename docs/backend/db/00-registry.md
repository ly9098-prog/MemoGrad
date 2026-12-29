# 数据库注册表与设计原则

[返回数据库总览](../DB_SCHEMA.md)

> 22408AI 数据库表结构文档。主要业务表使用 SQLAlchemy 2.0 ORM 声明式映射；`question_embeddings` 由 SQL/pgvector 专用迁移管理。
>
> 2026-11-20生产核实：PostgreSQL15.18 / pgvector0.8.6，当时 Alembic 为 **`v23_database_consistency`**；79张ORM表加`alembic_version`、`question_embeddings`共81张物理表，1,091字段、387索引、139外键，全部外键有效，`alembic check`通过。完整原始字段快照见[全表审查报告](../../audit/PRODUCTION_DATABASE_REVIEW_2026-11-19.md)，本次迁移及修复结果见[生产修复交付](../../audit/PRODUCTION_DATABASE_REPAIR_2026-11-19.md)。
>
> 2026-12-28 当前源码基线：`backend/app/models/` 有 54 个模型模块、51 个含 `__tablename__`、94 个不同表名；Alembic 共 157 个迁移文件，head 为 **`v38_notification_channels`**。相较 2026-11-19 的 79 表快照，后续新增了身份、账号边界、AI 策略、通知等结构与数据变更；“完整物理表注册表（2026-11-19）”仍按当时日期保留，不重写为现状。当前生产物理表待独立查询，2026-12-27 切换记录曾核对 96 张 public 表。
>
> 2026-12-29 注册表补齐：按当前 ORM 静态核对，上述 94 张唯一表中此前正文未登记的 6 张身份/账号关联表已补入下方“当前 ORM 身份与账号关联六表”；文档现覆盖全部 94 个 ORM 表名。该结论来自模型声明，不等同于对当前生产库的现场查询。
>
> 2026-11-21 日期快照（非当前 schema 声明）：多身份认证与账号密码登录已发布，生产数据库为 **`v25_user_password_auth`**；普通用户 Web 与 Admin 共用统一前端工程。
>
> 2026-11-22生产状态：普通用户端类型与活跃来源治理已发布，生产数据库为 **`v26_user_client_boundary`**；新增 `registration_source`、`last_active_client`、`last_active_at`。空 SQLite 已验证 `v25 → v26 → v25`，生产使用包含 v26 的新镜像执行迁移，`alembic current/heads` 与 `alembic check` 均通过。
>
> 2026-11-22本地状态：`backend/postgraduate.db` 已由 `v22_merge_import_owner` 迁移至 `v26_user_client_boundary`。迁移前后 SQLite 完整性与外键检查通过，核心业务表行数不变；本地 `alembic check` 仍报告该开发库既有的旧索引和类型漂移，不包含 v26 字段/约束缺失。
>
> 2026-11-23本地状态：新增 `v27_user_ai_policy`，创建普通用户 AI 全局默认与用户覆盖表；已在全新临时 SQLite 数据库执行 `upgrade head` 并核验到 `v27_user_ai_policy`。生产尚未迁移。
>
> 历史阶段记录：2026-11-19 新增 `task_outbox.owner_user_id` 时，本地 SQLite 曾迁至 `v21_task_outbox_owner`，302 条 outbox 中79条回填归属；该修复记录当时标注“生产尚未迁移”，不是上述只读核实后的当前状态。详见[安全修复记录](../../security/MINIPROGRAM_SECURITY_FIXES_2026-11-19.md)。
>
> 已上线v23：`answer_behaviors.practice_record_id`增加普通可空唯一索引；daily的NULL variant分组增加四列部分唯一索引；导入`question_id`为Integer + `ON DELETE SET NULL`，保留发布历史；题目科目FK为RESTRICT。版本复用验证实际字段/KP，旧摘要失配单独巡检；向量按当前内容/科目/题型核验。37题与97已有向量已修复，全量实质一致性问题、当前跨科目、导入悬挂、过期导出残留均0；2,615个旧版本摘要兼容项、17条历史跨科目关联及116条缺向量保留，详见[机器结果](../../audit/evidence/production-database-repair-result-2026-11-20.json)。
>
> 通知域由 `v35_station_notifications` 新增 3 张表与 2 个权限，`v36_notification_email` 新增 `notification_email_deliveries` 及邮件字段，`v37_notification_management` 增加定时/撤回/富文本状态，`v38_notification_channels` 收敛为 `station` / `email` / `both`。字段与行为契约以[通知中心](../notifications.md)为准。

---

## 总览

| 表名 | 用途 | 核心字段 |
|------|------|----------|
| users | 用户信息与生命周期 | id, openid（可空兼容）, lifecycle_status, registration_source, last_active_client |
| user_auth_identities | 普通用户登录身份权威表 | user_id, provider, namespace, subject |
| user_identity_tombstones | 已注销身份防重复注册 | provider, namespace, subject_digest |
| user_consent_acceptances | 用户协议与隐私版本接受记录 | user_id, document_type, document_version |
| user_wechat_union_bindings | 微信 UnionID 到普通用户的可信跨端归属 | user_id, namespace, unionid（两项组合唯一） |
| user_detached_wechat_identities | 已解绑微信身份摘要，防静默重新注册 | user_id, provider, namespace, subject_digest |
| user_security_events | 普通用户认证与账号安全事件 | actor/target, action, severity, status, detail |
| user_password_credentials | 普通用户可选账号密码凭据 | identity_id（唯一）, password_hash, password_changed_at |
| admin_mini_binding_requests | Admin Web 与小程序学习账号双端确认请求 | id, code_digest, admin_user_id, state, expires_at |
| user_mini_binding_requests | Web 与小程序普通用户账号统一请求 | id, code_digest, web_user_id, user_id, state, expires_at |
| refresh_tokens | JWT 刷新令牌 | token_hash, expires_at |
| admin_users | 后台管理员 | username (唯一), 角色 RBAC |
| roles | 管理员角色 | name, display_name |
| permissions | 权限定义 | resource, action |
| role_permissions | 角色-权限多对多 | role_id, permission_id |
| audit_logs | 管理员操作审计 | operator_id, action, severity |
| subjects | 科目层级树 | code (唯一), path, level |
| admin_ai_settings | AI 解析总开关 & 月度限额 | monthly_call_limit |
| admin_ai_usage_monthly | AI 调用月度用量统计 | year_month (PK), call_count |
| user_ai_policy_defaults | 普通用户 AI 全局默认额度 | id (PK=1), 六维额度, version |
| user_ai_policy_overrides | 普通用户逐项额度覆盖 | user_id (PK), nullable 六维额度, version |
| admin_ai_model_configs | AI 模型配置（多 provider） | name, provider, features(JSON) |
| admin_ai_configs | AI key-value 配置 | config_key (PK), config_value |
| questions | 正式题目库 | subject_id, content(JSON), options(JSON), question_hash, sync_uuid |
| question_knowledge_points | 题目-知识点关联（唯一事实源） | question_id, knowledge_point_id, role, weight, position |
| knowledge_points | 知识点主表（科目级规范化） | name, normalized_name, aliases, subject_id |
| question_versions | 题目编辑历史版本 | question_id + version 唯一约束 |
| question_imports | 导入暂存区 | batch_id, status(pending/approved/rejected), question_hash, duplicate_status, AI 辅助导题字段 |
| wrong_questions | 错题记录（不含 SM-2 字段，P2-2 已移除） | review_count, mastered |
| review_schedules | 复习调度（SM-2 独立表） | ease_factor, interval, next_review_at |
| review_records | 复习历史记录 | rating, interval_before/after |
| practice_records | 练习记录（每题一条） | subject_id, user_answer, is_correct, used_time |
| practice_sessions | 刷题会话（一组一次，幂等） | user_id + request_id 唯一, started_at/finished_at, duration_sec |
| answer_behaviors | 答题行为明细 | time_spent, switch_count, is_correct |
| ai_chats | AI 对话记录 | session_type, tokens_used, duration_ms |
| ai_generation_logs | AI 生成日志（OCR/标准化等） | action, model, tokens_used, parsed_result(JSON) |
| tags | 轻量标签（知识点体系已迁移至 knowledge_points） | name, subject_id, parent_id, sync_uuid |
| import_pipelines | PDF/图片导入 Pipeline | status, chunk_size, watermark_snapshot |
| import_pipeline_chunks | Pipeline 分片执行结果 | chunk_index, page_start/end, status |
| import_batch_jobs | 批量图片导入任务 | job_id, request_id(唯一索引), status |
| import_batch_job_items | 批量导入单图执行结果 | seq, ocr_raw_text, review_batch_id |
| batch_job_trace_events | 批量导入追踪事件日志 | seq (per-job monotonic), step, status |
| pomodoro_sessions | 番茄钟会话 | subject_id, preset, work_duration, status, total_paused_sec |
| pomodoro_pause_intervals | 番茄钟暂停区间 | session_id, started_at, ended_at |
| user_pomodoro_settings | 用户番茄钟设置 | user_id (PK), day_start_minute |
| watermark_rules | PDF 水印过滤规则 | pattern, rule_type, is_active |
| app_user_admin_bindings | 普通用户-管理员绑定 | user_id (唯一), admin_user_id (唯一) |
| notifications | 站内/邮件通知主体 | title, body, content_json, audience, status, channel, scheduled_at, revoked_at |
| notification_recipients | 定向通知收件人映射 | notification_id + user_id（PK） |
| notification_read_receipts | 用户通知已读回执 | notification_id + user_id（PK）, read_at |
| notification_email_deliveries | 通知邮件投递队列与状态 | notification_id + user_id（唯一）, email, status, attempts, next_attempt_at |

> 2026-09 新增（408 学习体系与稳定性迁移，均已部署生产）：
>
> | 表名 | 用途 | 核心字段 |
> |------|------|----------|
> | exam_papers / exam_paper_questions | 408 选择题试卷域（真题/模拟） | public_id, paper_type, year, status, version, deleted_at, question_version_id 绑定 |
> | exam_attempts / exam_answers | 考试作答。进行中可改答案；交卷/超时/放弃后进入终态 | status, request_id, result_snapshot, answer_revision, paper_version |
> | wrong_question_error_diagnoses | 错因诊断（AI + 规则） | source_context, ai_status, ai_confidence, classification_version |
> | study_plans / study_plan_days | 学习计划 | daily_minutes, weekly_days, priority_mode, target |
> | syllabus_versions / syllabus_knowledge_points / syllabus_knowledge_point_mappings | 408 大纲版本化 | year, status, KP 映射 |
> | formula_cards（扩展） | 408 记忆卡片 | exam_scope, template_type, study_type |
> | sequential_reservations | 顺序刷题 reservation（幂等防并发） | user_id + question 唯一, request_id |
> | task_outbox | 异步任务 outbox（答案投影等） | payload(JSONB), status |
>
> 另：`admin_ai_model_configs` 新增 `deleted_at` 软删除（迁移 d5f6a7b8c9d0）；`question_embeddings` 改为 `model_id` FK 指向模型配置（迁移 b3d4e5f6a7b8 + c4e5f6a7b8c9，`embedding_model` 字符串列已删除）；`knowledge_points` 的 (subject_id, normalized_name) 唯一约束已放宽（迁移 r408kpunique20260912，允许同科目同名节点）。

---


## 完整物理表注册表（2026-11-19 核实）

SQLAlchemy 的规范注册入口是 `app.models`，当前共 **79 张 ORM 表**。下表补齐此前正文未展开的表；其余核心表继续见后续各节。生产 PostgreSQL 还包含 Alembic 自身的 `alembic_version`，以及下文说明的 SQL/pgvector 专用 `question_embeddings`，合计 **81 张物理表**。逐表/逐字段的完整生产快照见[审查报告](../../audit/PRODUCTION_DATABASE_REVIEW_2026-11-19.md)。

| 表名 | 领域职责 | 关键约束或事实源 |
|------|----------|------------------|
| ai_feedback_logs | 小程序 AI 结果反馈 | 每次反馈一条；`user_id` 索引 |
| worker_credentials | OCR Worker API Key 摘要与轮换 | `id` PK；只保存 SHA-256，按 `worker_id` 查询 |
| export_tasks / export_snapshots | 异步导出任务与不可变快照 | 任务状态、用户维度索引；快照绑定任务 |
| ocr_jobs | 外部 OCR worker 控制面 | `request_id`、完成幂等键唯一；lease/重试索引 |
| formula_categories / formula_tags | 公式分类与标签 | 分类树、标签规范名 |
| formula_card_tags / formula_card_versions | 公式卡标签关联与版本快照 | card+tag、card+version 唯一 |
| formula_graph_assets / formula_graph_previews / formula_graph_specs | 公式图资产、临时预览与多图规格 | spec `id` PK；card+slug 唯一；reviewer FK |
| formula_import_jobs / formula_import_items | 公式批量导入 | job/item 归属和执行状态 |
| user_formula_favorites | 用户公式收藏 | user+card 唯一 |
| knowledge_edges | 知识图谱有向边 | source+target+relation 唯一 |
| question_version_knowledge_points | 题目版本知识点快照 | 版本发布后的不可变关联；不替代当前题关联 |
| recommendation_experiments / recommendation_experiment_assignments | 推荐 A/B 实验与稳定分桶 | 实验名唯一；用户实验分配唯一 |
| recommendation_strategy_configs | 推荐策略参数 | name 唯一 |
| recommendation_logs / recommendation_metrics_daily | 推荐事实日志与每日聚合 | 原始日志为事实源；daily保留五列唯一键，另以`variant_key IS NULL`四列部分唯一索引约束空分组 |
| user_adaptive_profile | 用户级间隔倍率 | user 唯一 |
| user_knowledge_adaptive_state | 知识点级间隔倍率 | user+knowledge_point 唯一 |
| user_question_difficulty_state | 用户题目难度观测 | user+question 唯一 |
| user_recommend_preference | 用户推荐权重 | user 唯一 |
| user_knowledge_states | 知识点掌握度投影 | user+knowledge_point 唯一 |
| user_question_state | Leitner/题目复习调度投影 | user+question 唯一 |
| sequential_reservations | 顺序刷题并发 reservation | user+question 唯一；request_id 幂等 |
| study_plans / study_plan_days | 长期学习计划与每日快照 | user 唯一计划；plan+date 唯一 |
| syllabus_versions / syllabus_knowledge_points / syllabus_knowledge_point_mappings | 408 大纲版本、成员和跨版映射 | 版本 code、成员及映射唯一约束 |
| task_outbox | DB→Redis 事务 outbox | `task_id` 唯一；状态/类型索引 |
| wrong_question_error_diagnoses | 错答发生级错因诊断 | practice_record、exam_answer 各自唯一 |
| review_sessions | 今日复习分组时长事实 | user+request 唯一，按科目拆分 |
| pomodoro_subject_allocations | 番茄钟多科目分配与名称快照 | session+subject/code 唯一，权重以 basis points 保存 |

### PostgreSQL 专用 `question_embeddings`

`question_embeddings` 使用 pgvector 的 `vector` 物理类型，由专用 Alembic revisions 与 `vector_retrieval_service` 的 SQL 维护，不建立 SQLAlchemy ORM 映射。Alembic autogenerate 只排除这张表及其子对象，避免误删；其他表仍必须通过 `alembic check` 零漂移。核心约束为 `question_id`、`subject_id`、`model_id` 外键，当前模型配置引用使用 `model_id → admin_ai_model_configs.id`。

### 状态表语义边界

- `user_question_state` 是 Leitner/复习调度投影；`user_question_difficulty_state` 是个人难度观测。两表的计数口径服务于各自算法，不得跨表覆盖或把任一表当作另一表的替代品。
- `user_knowledge_states` 保存掌握度；`user_knowledge_adaptive_state` 保存遗忘间隔倍率。
- `question_knowledge_points` 是当前题目关联事实源；`question_version_knowledge_points` 是历史版本快照。
- `practice_sessions` 记录刷题会话，`review_sessions` 记录今日复习分组时长；两者都进入学习时长统计，但保持独立来源和幂等键。

### 当前 ORM 身份与账号关联六表（2026-12-29 补齐）

以下六表的字段、外键、唯一约束和索引均以对应 SQLAlchemy 模型为源，完整字段表见 [身份、认证与后台权限](01-identity-admin.md)：

| 表名 | 用途 | 关键约束或事实源 |
|------|------|------------------|
| user_wechat_union_bindings | 小程序 `wechat` 与网站 `wechat_web` 共享 Open Platform UnionID 时确认同一普通用户归属；不是登录方式 | `(namespace, unionid)` 唯一；`(user_id, namespace)` 唯一；`user_id → users.id ON DELETE CASCADE` |
| user_detached_wechat_identities | 记录已解绑微信身份的不可逆摘要，阻止旧身份静默注册 | `(provider, namespace, subject_digest, user_id)` 唯一；不保存明文 OpenID/UnionID |
| user_security_events | 普通用户认证、身份绑定/解绑、管理员操作等安全事实 | actor/target 可为空并 `SET NULL`；状态、来源、严重级别有 CHECK；按时间/动作/目标/操作者建索引 |
| user_password_credentials | `password` 身份的独立密码凭据，不写 `users` | `identity_id` 唯一外键 `user_auth_identities.id ON DELETE CASCADE`；保存密码哈希与修改时间 |
| admin_mini_binding_requests | Admin Web 与管理端所选小程序学习账号的双端确认状态机 | 32 位高熵 `id` PK；`code_digest` 唯一；`(admin_user_id, state)` 索引；管理员删级联，用户/身份删置空 |
| user_mini_binding_requests | Web 与小程序普通用户显式账号统一请求及迁移核对快照 | 32 位高熵 `id` PK；`code_digest` 唯一；`(web_user_id, state)` 索引；Web 源用户删级联，目标用户删置空 |

## 设计原则

- **用户身份模型**：`users.id` 是学习数据归属；`user_auth_identities` 是登录身份权威来源；可选 `password` provider 的凭据保存在 `user_password_credentials`；`users.openid` 仅用于迁移兼容。网站微信登录另用 `wechat_web` 身份和 `user_wechat_union_bindings`，小程序账号统一与管理员关联分别使用两张请求表，不能与普通身份绑定混为一谈。
- **Admin 密码独立**：Admin 使用独立认证域，`admin_users` 保存 `password_hash`；普通用户密码不写入 `users` 表。
- `content` 为 JSON：纯文本/旧数据可含 `text`、`images`、`latex`；当前混合题构建器在存在公式/视觉区域时写入 `render_mode: "segments"` 与 `segments` 数组（`text`、带 `url/alt/display` 的 `math_image`、`newline` 等），同时保留重建后的 `text`。`options` 同样可保存 `{key: {"text": ..., "segments": [...]}}` 富格式，不能把 `content` 仅描述成三个旧字段。
- 题目知识点关系以 `question_knowledge_points` 关联表为唯一事实源（`questions.knowledge_points` JSON 列已移除）。`normalized_name` 只做非唯一索引，同科目允许同名节点（迁移 `r408kpunique20260912`）
- 不拆选择题/填空题子表，用 `question_type` 区分
- `source_type` + `source_file` + `import_batch_id` 三位一体追溯来源
- Level 1 题库去重使用 `question_hash`：导入阶段只标记 `question_imports.duplicate_status`，发布/审核通过阶段按 `subject + question_hash` 完全匹配拦截，不自动删除历史题目
- AI 辅助导题/补全只写入 `question_imports` 的 AI 元数据字段，仍必须经过人工审核，不直接进入 `questions`
- `raw_content` 保留导入原始文本
- SM-2 复习调度以 `review_schedules` 为唯一数据源；`WrongQuestion` 不再持有 efactor/interval/repetitions/next_review_date/quality 等旧字段，仅保留错题分析相关状态
- SM-2 rating 合法范围是 0-5，其中 0 是合法评分（完全不会，重置 repetitions=0），不应抛出异常
- 自动批改未提供用户自评 rating 时默认映射：is_correct=True → rating=4，is_correct=False → rating=1
- 产品日期统一使用 `shanghai_today()`（Asia/Shanghai 日历日），DB 时间戳保持 naive UTC；跨日范围用 `shanghai_date_utc_range()`/`shanghai_today_boundaries()` 转换，禁止用服务器本地时区或 `utcnow().date()` 推导“今天”
- 复习 API 当前包括 `/review/today`、`/review/today/overview`、`/review/today/next-batch`、`/review/today/result`、`/review/history`、`/review/schedule-stats`、批量自动批改 `/review/grade-batch` 与 `/review/{schedule_id}/master|unmaster`；旧 `/review/due`、`/review/submit`、`/review/stats`、`/review/schedule-submit`、`/review/batch-submit`、`/review/grade-submit` 均已移除
- 每次答题一条记录（`practice_records`），每题一条，支持多次作答
- `session_type` 区分 AI 对话场景
- **RBAC 权限系统**：`admin_users` → `roles` ↔ `permissions`（多对多），所有管理操作记入 `audit_logs`
- **批量导入**：`import_batch_jobs` 管理多图片任务，`import_pipeline` 管理 PDF 分片任务，各自独立
- **番茄钟**：`pomodoro_sessions` 单表记录完整生命周期，`pomodoro_pause_intervals` 为暂停时长唯一真相源；通知相关字段只作历史留痕，当前没有发送方或调度器，详见 [番茄钟完成通知](../../architecture/POMODORO_NOTIFICATION.md)。学习时长统计合并 `practice_sessions.duration_sec` 与 `review_sessions.duration_sec`
- **增量同步**：`questions.sync_uuid/sync_version`、`tags.sync_uuid` 支持本地-云端增量同步

> 当前更新：2026-12-29 — 补齐当前 ORM 缺失的六张身份/账号关联表，修正 `content.segments`、Asia/Shanghai 产品日期与复习提交入口；依据模型静态核对，不代表生产库现场盘点。
>
> 历史更新：2026-09-27 — 补齐完整 ORM 表注册表、review_sessions、pgvector 专用表边界与状态表事实源；完成 Schema 一致性修复。
>
> 历史更新：2026-09-23 — 补齐 408 考试四表（public_id、deleted_at、attempt 状态）；知识点 (subject_id, normalized_name) 改为非唯一索引。2026-09-19 的多空题型拆分仍然有效。
>
> 历史更新：2026-08-10 — 知识点重构为关联表唯一事实源（移除 questions.knowledge_points JSON）；新增 knowledge_points/question_knowledge_points/practice_sessions/pomodoro_pause_intervals/user_pomodoro_settings 表；module 重构全部改为 subject_id

---

## 相关链接

- [[docs/backend/API_SPEC.md|API_SPEC]] — App API 合约
- [[docs/backend/STORAGE_DESIGN.md|STORAGE_DESIGN]] — 存储设计
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/admin/DB_SCHEMA_ADMIN.md|DB_SCHEMA_ADMIN]] — 管理端数据模型
