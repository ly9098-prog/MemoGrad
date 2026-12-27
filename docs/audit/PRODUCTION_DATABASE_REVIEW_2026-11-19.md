# 生产数据库全表结构与冗余审查（2026-11-19）

> 状态：本文为2026-11-19只读审查快照，保留当时发现与建议；随后获用户授权的修复已于2026-11-20完成，当前状态见后续进展。
> 范围：真实生产 PostgreSQL 的全部 81 张物理表、1,091 个字段、385 个索引和 323 个约束，以及当前 ORM、关键运行时消费者。
> 生产基线：PostgreSQL 15.18，pgvector 0.8.6，Alembic `v22_merge_import_owner`；初始目录快照为北京时间 2026-11-19 20:44:36，后续聚合核验在同日进行。
>
> 后续进展：[审查修复交付](PRODUCTION_DATABASE_REPAIR_2026-11-19.md)已于2026-11-20完成生产v23、37题修复、97条向量重建及过期清理。当前全3,403题实质问题、当前跨科目、导入悬挂、在架已审核题的过期向量与导出残留均为0；当前387索引/139外键。旧摘要、历史快照及F9待评估候选保留；下文原始数字不改写成修复后快照。

## 1. 结论与处置顺序

**存在实际的数据一致性缺口、可治理的索引重叠和兼容字段重复；没有发现可立即整表删除的充分证据。优先修复一致性，再治理索引，最后决定功能退役与字段删除。**

| 优先级 | 编号 | 已观察事实 | 建议 |
|---|---|---|---|
| 高 | F1 | 7 道在架、已审核题目的答案与 `current_version_id` 指向版本不同；按线上判题函数双向比较，6 道不等价，1 道等价 | 核实标准答案，修复当前投影与新版本的生成链路；保留历史版本 |
| 高 | F2 | 16 道“计算机组成原理”题关联“数据结构”知识点；历史版本关联另有 17 条跨科目关系 | 逐题确认题目归属与知识点映射，修复当前关系并生成新版本；不批量改写历史快照 |
| 高 | F3 | 3,284 条向量中 83 条内容哈希过期；38 条科目、4 条题型与当前题目不符；生产向量已启用且模式为 `all` | 修复失效检测和召回过滤，再按当前模型重建受影响向量 |
| 中 | F4 | `question_imports.question_id` 的 31 个非空引用中有 5 个目标不存在，状态均为 `published` | 明确发布历史与当前题目引用的删除语义，清理逻辑悬挂并评估外键 |
| 中 | F5 | `answer_behaviors.practice_record_id` 没有唯一约束；当前 1,146 份行为与练习一一对应，无实际重复 | 评估非空键唯一性及幂等写入；当前投影已有锁，不能把缺索引直接等同于已发生重复 |
| 中 | F6 | 每日推荐聚合的 `variant_key` 全为空，默认联合唯一约束不能禁止相同空分组；全科目和局部科目的咨询锁键不同 | 统一重叠范围的锁，配合稳定的聚合键和原子写入；可评估 `NULLS NOT DISTINCT` |
| 中 | F7 | `questions.subject_id` 为 `NOT NULL`，外键却为 `ON DELETE SET NULL` | 与“有题目不能删除科目”的业务规则统一为 `RESTRICT` / `NO ACTION` |
| 低 | F8 | 1 条已过期导出任务保留已不存在的快照引用和文件键 | 对齐过期元数据清理；保留快照表和现有重导出降级能力 |
| 低 | F9 | 没有结构完全相同的重复索引；有 49 个左前缀重叠候选，合计约 1.62 MiB | 以查询计划和完整业务周期评估，分批删除被证明无收益的索引 |

上述“高”表示数据一致性处置顺序，不表示已复现生产错判、跨科目误推荐或当前主链路不可用。已确认的是存量差异和相关代码路径；本次未向业务接口提交答案、修改配置或触发外部 AI 调用。

## 2. 方法、证据与边界

1. 用生产系统目录采集全量表、字段、主键、外键、检查约束、唯一约束、索引定义及体积；不以本地 SQLite 代替生产结构。
2. 对 81 张表执行精确 `count(*)`，对全部 1,091 个字段执行非空数量聚合；JSON 的 SQL `NULL`、JSON `null`、空数组另行区分。
3. 检查全部 138 个已声明外键，均未发现孤儿；另外检查缺少外键的业务引用、题目与版本配对、科目归属、计数、区间和可空唯一键。
4. 从当前 SQLAlchemy 注册表提取 79 张 ORM 表；生产额外的两表是 `alembic_version` 和 SQL 管理的 `question_embeddings`。表名、字段名、可空性无差异；这不等于全量 Alembic autogenerate 零漂移验收。
5. 通过 codebase-memory 检索模型及实际消费者，读取完整的 542 条“应用代码 → 模型”关系结果；关键证据路径覆盖检查没有已记录的解析问题。图谱是辅助定位，不是无引用证明。
6. 对 16 个关键本地源码与生产容器文件做 SHA-256 比较：15 个相同；`admin_question_service.py` 不同。因此不把本地该文件的具体实现当作生产根因证据。版本服务、向量服务、判题调用所在链路、行为、推荐聚合、导出清理等已比较文件中的匹配项以机器证据为准。
7. 在生产应用进程中只调用已部署的纯文本构造、哈希和判题函数，对查询结果做内存比较，仅返回聚合数；不调用 embedding API，不修改向量或题目。
8. 数据采集均使用 `REPEATABLE READ READ ONLY`，设置单语句与锁超时。不同采集批次是不同只读快照，生产业务可以继续变化，不能把它们当作同一时刻的全库备份。

证据文件：

- [完整结构与逐字段聚合 JSON](evidence/production-database-2026-11-19.json)：可程序复查全部表、字段、约束、索引与计数，不含业务行、题目内容或凭据。
- [逐字段结构清单](PRODUCTION_DATABASE_FIELDS_2026-11-19.md)：全部 1,091 个字段的类型、可空性、角色和非空数。
- 本聊天原始证据目录：`<local-home>/.codex/visualizations/2026/11/19/01a1f3d2-117e-7262-9075-159fdec1dba0/database-review/`。包含 SQL、原始目录聚合、语义比较、源码指纹、独立审查和意见核对记录。

`DEPLOY_PLAN.md` 仅用于定位当前生产服务器与容器；其中部署、重启、备份、迁移示例不是本次审查的执行授权。没有执行数据库 DDL/DML、迁移、删除、部署或 Git 提交。

## 3. 需要优先处理的实际差异

### F1：当前题目与不可变版本的答案不一致

`questions` 是当前可变投影，`question_versions` 是发题、判题与历史回放使用的不可变版本，二者的重复字段有明确用途，应保留。

生产 3,403 道题全部存在当前版本指针，指针均指向该题最新版本，未发现指向其他题目的情况，当前知识点关联与当前版本知识点快照也完全一致。但以下标量字段仍有差异：

| 字段 | 原始 SQL 差异数 | 语义复核 |
|---|---:|---|
| `answer` | 7 | 线上 `is_answer_correct` 双向比较：6 不等价，1 等价；7 题均在架且已审核 |
| `image_url` | 543 | 归一化 SQL/JSON 空值与空列表后，只剩 2 处实际列表差异 |
| `raw_content` | 4 | 去除空值与首尾空白后仍为 4 |
| `is_active` | 9 | 需要核对下架/审核操作的版本更新策略，不直接判定历史版本应被修改 |
| 科目、题型、题干、选项、解析、难度、来源、年份 | 0 | 本次比较未见差异 |

影响：读当前题目的入口与读版本的入口可能给出不同答案或图片。纯函数确认了 6 处判题意义不同，未复现具体用户被错判的历史事件，也未判断哪一份答案正确。

证据：`question_revision_service.py:34` 定义参与状态哈希的字段，`:125` 持久化最终状态并设置当前指针，`:335` 从版本读取完整判题/展示视图；`answer_normalizer.py:169` 定义本次比较规则。语义核验直接使用线上部署版本。

建议：按 `sync_uuid` 定位待复核题目，人工确认答案和图片后通过正式题目修改/版本服务追加新版本；保留已经被练习、考试、错题与复习引用的历史版本。增加“当前投影 ↔ 当前版本”巡检；不能把所有版本合并或覆盖成当前值。对当前版本指针和下游 `(question_id, question_version_id)` 配对，可评估复合外键或集中服务校验，先评估新增复合唯一键及写入顺序。

### F2：知识点与题目科目不一致

生产 `question_knowledge_points` 有 16 条关联跨科目，涉及 16 道题：题目 `computer_organization`，知识点 `data_structure`。历史 `question_version_knowledge_points` 有 17 条跨科目关联。`user_knowledge_states.subject_id` 与知识点归属、`knowledge_edges.subject_id` 与两端知识点归属，本次均没有差异。

证据：`knowledge_points.subject_id` 是项目规定的科目权威来源；`knowledge_point_service.py:320` / `:366` 管理当前映射，`:378` 按关联读取知识点；现有外键只能保证 ID 存在，不能保证同科目。

建议：逐题核验是题目科目错误还是知识点映射错误，修复当前关系时生成新版本。科目迁移和知识点替换必须在同一事务内校验最终状态。历史版本仅记录已发生事实，不能为了让关联计数归零而改写；需要产品明确历史展示政策。没有必要为了避免冗余而删除高频过滤使用的 `subject_id`，应明确其“受控投影”职责。

### F3：向量派生字段与内容哈希已过期

生产有 3,284 条向量；以线上 `build_question_embedding_text` 和 `compute_content_hash` 对当前题目与知识点重新计算，有 **83 条哈希不同，3,201 条相同**。

- 科目错误 38 条：36 条当前为操作系统但向量标为计算机网络，另外 2 条为数据结构与组成原理的相互错配。
- 题型错误 4 条：3 条当前多空单选仍标为单选，1 条当前多空多选仍标为多空单选。
- 两类元数据差异合计 42 条，均关联在架且已审核题目；向量维度与声明维度没有差异。
- 生产 `vector_enabled=true`、`vector_mode=all`；线上解析的当前 embedding 模型覆盖全部 3,284 条记录，库中仅存这一模型的向量，不是仅存在于停用功能或旧模型的数据。

证据：`vector_retrieval_service.py:378` / `:516` 管理单题与批量向量写入；`:901` 起的召回 SQL 使用 `qe.subject_id` 过滤，并在结果中返回向量记录的题型；`:1128` 起虽然读取了 `_c_hash`，但该分支未用它排除过期候选。`embedding_service.py:48` 将科目、题型、难度、知识点、题干、选项和解析组成 embedding 文本，答案不参与。

建议：保留向量表及 `(question_id, model_id)` 身份，建立题目最终版本/内容哈希到向量的可验证失效链路；召回至少核对当前科目和内容身份，避免仅凭旧向量元数据。先修复题目/知识点，再用当前模型重建所需向量；只改 `subject_id` 不足以修复已经编码进向量的旧科目和文本。不得以删除模型配置或重排模型 ID 代替失效处理。

### F4：导入暂存区存在逻辑悬挂引用

`question_imports.question_id` 没有数据库外键，类型为 `bigint`，目标 `questions.id` 为 `integer`。31 个非空引用中 5 个目标不存在，5 条记录均为 `published`、`source_type=text`。`duplicate_of_question_id`、`duplicate_of_import_id`、`reviewed_by` 也没有外键，本次未发现这三类悬挂。

建议：明确发布历史是否允许保留“原题已删除”的来源事实。通常保留导入记录，使用可空 FK 和明确的目标已删除展示，或持久化稳定 UUID/删除前快照；先清理存量与审核状态，再迁移约束。类型应统一到实际目标标识类型或在整体 ID 演进中一起变更。`batch_id` / `review_batch_id` 是一批多题的逻辑标识，不能直接外键到某一条 `question_imports`。

`question_versions.question_id` 没有外键是另一个独立设计问题：它服务历史留存，不能照搬导入区的删除策略，更不能增加 `ON DELETE CASCADE` 导致历史判题证据丢失。本次没有发现无当前题目目标的历史版本。

## 4. 约束与表间关系优化

### F5：行为记录的非空练习键缺少数据库级唯一性

当前 `answer_behaviors` 与 `practice_records` 均 1,146 行；无缺失配对、重复 `practice_record_id`、用户/题目/版本或最终答案差异。行为表另外记录切换、首次正确性、查看答案、放弃等信息，不应合并为练习表。

`behavior_service.py:7` 支持没有 `practice_record_id` 的独立行为；`:27` 起采用先查再插/更新。主要异步投影生产者另有练习记录锁和终态控制，因此本次没有证据证明正常投影已经重复执行。

建议：若确立“一份非空练习记录只对应一份汇总行为”的契约，可增加非空部分唯一索引或普通可空唯一约束，并同步幂等写入与冲突重试；普通 PostgreSQL `UNIQUE` 默认允许多行 `NULL`，不会阻止独立行为。不要对该列使用 `NULLS NOT DISTINCT`。账号清理顺序、无练习记录行为和重试更新语义须一起回归。

### F6：每日聚合的可空分组键和锁范围

`recommendation_metrics_daily` 的联合唯一键是 `(date, subject_id, scene, strategy, variant_key)`，37 行 `variant_key` 全为 SQL `NULL`，当前没有重复组。PostgreSQL 默认将唯一约束中的 `NULL` 视为互不相同，所以该约束不能证明每天每个“无实验分组”只有一行。

`recommendation_metrics_service.py:22` 按 `date:subject_id` 计算咨询锁，全科目使用 `date:*`；`:46` 起全科目和局部聚合会覆盖同一批业务分组，但得到不同锁。现有按查找结果插入/更新的写法不能依赖这些锁保证重叠范围互斥。反例是两个事务都读到空分组尚不存在，再分别插入，默认唯一键允许二者提交。

建议：先统一同日重叠范围锁（或对展开后的实际科目以固定顺序加锁），并定义稳定的聚合冲突目标，再评估 PostgreSQL 15 的 `NULLS NOT DISTINCT` 与原子 upsert。仅加约束会把竞态变成唯一冲突；仅 upsert 而不解决空键身份也不能保证唯一。当前没有生产重复，未在生产制造并发写入来复现。

同理，`formula_categories(parent_id, code)` 的根节点空父级需要先明确根编码是否在 `exam_scope` 内唯一，再选择对应约束；本次未查到重复。`exam_answers.practice_record_id`、错因事件来源、历史批次请求键的多行 `NULL` 则有合法含义，禁止统一改成 `NULLS NOT DISTINCT`。

### F7：不可空科目配 SET NULL

唯一发现的该类矛盾是 `questions.subject_id`。删除被引用科目时，数据库会因 `NOT NULL` 拒绝操作；不会静默把题目科目清空。`admin_subject_service.py:259` 已阻止删除有子科目或有题目引用的科目，因而不是当前正在发生的数据丢失。

建议在常规前向迁移中改为 `RESTRICT` 或 `NO ACTION`，与现行领域规则一致，保持停用路径。不要为了迁就 `SET NULL` 把权威业务科目改成允许为空。

### F8：已过期导出的旧引用

唯一一条导出任务状态已为 `expired`，`expires_at` 已过，仍有非空 `snapshot_id` 和 `file_key`；目标快照不存在。该记录不应被表述为“正在进行的导出丢失数据”。

`export/cleanup.py:84` 起的现行清理只选择 completed/failed，完成过期时会清空快照与文件元数据；`export/api_regeneration.py:94` 在快照缺失时允许从配置重建。因此当前脏元数据不证明主链路不可用。建议修正历史过期记录的元数据并验证共享快照生命周期后，再决定 `snapshot_id → export_snapshots.id` 的可空外键及删除策略；不直接删除 `export_snapshots` 表或存储文件。

### 其他字段/关系加固候选

| 对象 | 已观察事实 | 限定建议 |
|---|---|---|
| `questions.sync_uuid` | 3,403 行均非空且唯一，但物理列可空 | 评估 `NOT NULL` 固化同步身份，保持现有值；不要按跨环境 numeric ID 回填 |
| `question_versions.subject_id/question_type` | 95 条历史版本缺少完整版本化时期新增字段；当前版本完整 | 历史兼容有真实数据，不能直接全列 `NOT NULL`；对新版本写入完整性加守卫 |
| `questions.difficulty`、学习计数、知识图谱置信度 | 本次未见越界/负数/计数不平；部分列缺少 DB CHECK | 在核对算法口径后增加必要范围与计数约束，不臆定所有权重都是概率 |
| 题目/版本配对 | 已核对练习、行为、错题、调度、复习、考试题及作答，未见错配 | 独立 FK 不等于复合身份一致；需要时增加复合 FK 或统一服务校验 |
| `knowledge_points.normalized_name` | 已取消“同科目同名必须唯一”，名称可重复是当前设计 | 不恢复旧唯一约束；同名节点需用稳定知识点 ID 与层级区分 |
| `ai_chats` / `ai_generation_logs` 的 `user_id` | 没有 FK，存在 App、Admin、系统调用的身份边界问题需要区分 | 先审查主体域，再决定显式主体类型/引用；不能机械补 `users.id` 外键 |
| 各种 JSON 快照、`batch_id`、`task_id`、资源多态引用 | 部分字段本来就不指向一个单独业务行 | 不按 `_id` 后缀批量加 FK；区分业务外键、历史快照与外部协议标识 |
| `timestamp without time zone` | 项目按 naive UTC 存储、Asia/Shanghai 展示 | 保留统一时区约定；不为形式统一而全库改类型，尤其避免重复偏移历史时间 |

## 5. 冗余字段与可删除性

| 字段/表组 | 冗余判断 | 当前决定与退役前提 |
|---|---|---|
| `questions` + `question_versions` | 当前投影与历史不可变快照，合理重复 | 两表保留，修复 F1；不能用历史表取代当前查询，也不能删除历史版本 |
| 当前/版本知识点关联 | 当前事实与历史发题快照，合理重复 | 两表保留；当前版本关联已一致，跨科目问题按 F2 治理 |
| `practice_records` + `answer_behaviors` | 最终作答事实与交互汇总，存在重叠但职责不同 | 保留；优化配对约束和存储负担，不丢失首次正确性/查看答案信息 |
| `wrong_questions` + `review_schedules` | 错题归档与 SM-2 调度，不是重复表 | 保留；当前同版本 active 行的 `mastered` 无差异；不把 SM-2 参数搬回错题表 |
| `review_schedules` + `user_question_state` | SM-2 错题复习与 Leitner 选题状态，不同算法 | 保留；不能因为都有 `next_review_at` 就合并 |
| `user_knowledge_states` + `user_knowledge_adaptive_state` | 掌握度投影与间隔倍率，不同维度 | 保留；计数与 confidence 的语义不能互相替代 |
| `practice_sessions` + `review_sessions` + `pomodoro_sessions` | 不同学习时长来源、幂等键和生命周期 | 保留；统一统计口径，不统一删除事实来源 |
| `recommendation_logs` + `recommendation_metrics_daily` | 原始事实与可重建日聚合 | 保留；daily 可重算，不等于可以无消费者迁移直接删表 |
| `formula_cards.graph_spec/draft_graph_spec` 与 `formula_graph_specs` | 单图兼容路径与多图规格，是明确收敛候选 | 397 卡中语义非空单图正式规格 36、草稿 7；多图规格 10 条。先迁移规格/资产与 Admin 编辑、预览、再生接口，再退役旧两列 |
| `formula_graph_previews` + `formula_graph_assets` | 临时预览与已确认资产，不同保存周期 | 保留两表，优化预览 TTL/清理；空预览表不是冗余证据 |
| `formula_card_versions.snapshot` | 编辑历史快照 | 保留；不能以当前卡片值覆盖 815 条历史 |
| `question_embeddings.content_text` | 可由题目构造的派生文本，属于可评估的存储精简项 | 索引/增量/排错协议和所有 SQL 消费者退出后才可删；单纯删它不能解决 83 条过期向量 |
| `question_embeddings.embedding_dim` | 与当前 `vector(1024)` 类型维度重复，但参与现行校验/状态接口 | 可评估改为 `vector_dims(embedding)` 查询或受控派生值；收益小，不急于删列 |
| 多处 `subject_id` | 高速过滤、历史归属或受控投影；不是一律冗余 | 保留高频查询与快照所需列，约束权威来源并巡检，优先修复漂移 |
| `accuracy/ctr/completion_rate`、状态计数 | 可重建的聚合投影 | 保留高频展示的投影，统一重建算法和计数不变量；无测量收益不改成每次跨表聚合 |
| `subjects.path/level` | 层级查询的物化路径/层级 | 保留并在层级操作中校验；不是单靠 `parent_id` 就必须删除其他两列 |
| `pomodoro_sessions.paused_at/chapter_id` | 快照中全空，但暂停恢复/请求匹配/响应仍有消费者 | 当前保留；真实暂停明细在区间表，退役旧字段需要 API 与幂等兼容方案 |
| `question_imports` 的 OCR/答案质量/来源字段 | 45 条当前存量很多列全空，功能仍在使用 | 保留人工审核、来源与质量门禁；不能把空字段当作废弃字段 |
| `deleted_at`、`error_message`、审核操作人等全空列 | 成功/未软删除状态下为空正常 | 保留；JSON `null` 和 SQL NULL 的数量只描述快照，不证明无引用 |

**整表移除决定：本轮没有“可立即 DROP”的表。** `tags` 是最接近功能退役的候选，但知识点标签兼容 API 与跨环境同步包仍使用它；必须先明确取消该产品能力，再移除消费者与协议。`admin_ai_settings` / `admin_ai_usage_monthly`、OCR 控制面、公式导入、导出快照、顺序刷题防并发、推荐实验与大纲跨版映射等空表均有相应职责，默认保留。

## 6. 全表台账

以下行数是逐表精确计数，不是 `pg_class.reltuples` 估计。FK 是本表向外引用的物理外键数；关联 ID 没有 FK 的情况另见 F4/F8 与字段清单。每张表的结论均为当前消费者和数据下的决定，不能用零行自动推导退役。

| 表 | 行数 | 字段 / 索引 / FK | 职责 | 决定与重点 |
|---|---:|---:|---|---|
| `admin_ai_configs` | 25 | 4 / 1 / 0 | AI 配置键值 | 保留；与模型凭据/配额领域不同；updated_by 引用策略待明确 |
| `admin_ai_model_configs` | 9 | 14 / 2 / 0 | 稳定模型身份与加密凭据 | 保留；model_id 被向量引用，软删除，禁止重排 ID |
| `admin_ai_settings` | 0 | 5 / 1 / 1 | 全局 AI 导入开关与配额 | 保留空表；服务惰性创建，评估单行配置约束 |
| `admin_ai_usage_monthly` | 0 | 5 / 1 / 0 | 月度 AI 用量与额度快照 | 保留空表；配额接口有消费者；核对增量统计覆盖再考虑收敛 |
| `admin_users` | 1 | 11 / 4 / 1 | 后台管理员身份 | 保留；独立于微信用户；空 email 不是 App 密码登录设计 |
| `ai_chats` | 510 | 10 / 2 / 0 | 学习/分析对话与调用统计 | 保留；明确主体域与保留周期，不删除历史模型名快照 |
| `ai_feedback_logs` | 1 | 7 / 2 / 0 | AI 结果反馈 | 保留；当前用户与题目逻辑引用未见悬挂；评估 FK/留存 |
| `ai_generation_logs` | 40 | 16 / 4 / 0 | 导题/结构化调用证据 | 保留；prompt/原始结果与解析结果是不同证据阶段；评估冷存储 |
| `alembic_version` | 1 | 1 / 1 / 0 | 物理迁移版本 | 必须保留；当前 v22，不能按普通业务空表清理 |
| `answer_behaviors` | 1,146 | 16 / 5 / 5 | 交互行为汇总 | 保留；F5 非空练习键与幂等契约，补齐查询索引收益评估 |
| `app_user_admin_bindings` | 1 | 5 / 3 / 3 | 微信用户与管理员显式绑定 | 保留；双向唯一身份关系，不把两种身份表合并 |
| `audit_logs` | 663 | 13 / 6 / 1 | 管理操作审计 | 保留；operator_name 是历史快照；当前规模不证明需要分区 |
| `batch_job_trace_events` | 12 | 12 / 2 / 1 | 批量导入步骤追踪 | 保留；执行诊断事实，按 job/序号维护；终态留存分级 |
| `exam_answers` | 80 | 15 / 8 / 5 | 每次考试的逐题作答 | 保留；进行中空评分/练习引用合法；版本绑定不可删除 |
| `exam_attempts` | 2 | 15 / 7 / 2 | 考试会话与结果快照 | 保留；两条尝试无 result_snapshot 不证明字段废弃；区分终态 |
| `exam_paper_questions` | 760 | 8 / 7 / 4 | 试卷组题与固定题目版本 | 保留；位置、题目及版本是出卷快照关系 |
| `exam_papers` | 19 | 16 / 6 / 2 | 试卷元数据与发布状态 | 保留；版本和软删除维持历史考试语义 |
| `export_snapshots` | 0 | 5 / 2 / 1 | 不可变导出内容 | 保留空表；F8 处理旧引用；不能让重导出只依赖可变题库 |
| `export_tasks` | 1 | 37 / 8 / 2 | 导出执行、重试与文件元数据 | 保留；F8 规范过期引用，时间字段先核对重试语义 |
| `formula_card_tags` | 759 | 4 / 4 / 2 | 公式卡标签关联 | 保留；多对多唯一关系；单列索引可评估联合键覆盖 |
| `formula_card_versions` | 815 | 8 / 3 / 2 | 公式卡历史版本 | 保留；815 个编辑快照；不与当前卡片表合并 |
| `formula_cards` | 397 | 39 / 8 / 4 | 公式/记忆卡当前内容 | 保留；单图旧规格两列为分阶段收敛候选，非立即删除 |
| `formula_categories` | 133 | 11 / 4 / 1 | 公式分类树 | 保留；先明确根编码作用域，再加固可空联合唯一性 |
| `formula_graph_assets` | 53 | 23 / 3 / 2 | 公式已生成/确认图资产 | 保留；源规格与资产元数据不能互相替代 |
| `formula_graph_previews` | 0 | 15 / 3 / 1 | 临时公式图预览 | 保留空表；与正式资产生命周期不同，评估 TTL |
| `formula_graph_specs` | 10 | 18 / 4 / 3 | 公式多图规格 | 保留；10 个规格与稳定 slug；不能作为旧单图列的重复表删除 |
| `formula_import_items` | 0 | 20 / 2 / 3 | 公式导入逐条审核/执行 | 保留空表；导入 job 的子事实，明确审核/结果卡关联 |
| `formula_import_jobs` | 0 | 19 / 2 / 2 | 公式批量导入任务 | 保留空表；job/item 分工明确，重试 lineage 不等于重复任务 |
| `formula_tags` | 6 | 5 / 2 / 0 | 公式标签字典 | 保留；与知识点轻标签及科目分类职责不同 |
| `import_batch_job_items` | 3 | 24 / 6 / 1 | 图片批量导入单项状态 | 保留；旧项新幂等字段为空合法；重解析字段仍有消费者 |
| `import_batch_jobs` | 3 | 24 / 6 / 1 | 图片批量任务及请求幂等 | 保留；3 个旧请求的 NULL request_id 合法，canonical 唯一索引已存在 |
| `import_pipeline_chunks` | 0 | 13 / 4 / 1 | PDF/图片流水线分片检查点 | 保留空表；支持重试/恢复，不能只保留父任务状态 |
| `import_pipelines` | 0 | 19 / 5 / 0 | 持久导入流水线父任务 | 保留空表；不是 OCR 控制面或批量图片 job 的简单重复 |
| `knowledge_edges` | 839 | 11 / 7 / 3 | 知识点有向关系 | 保留；839 边科目与两端均一致；评估权重/置信度约束 |
| `knowledge_points` | 499 | 10 / 5 / 1 | 科目权威知识点字典 | 保留；允许同科目同名节点，不能恢复旧名称唯一约束 |
| `ocr_jobs` | 0 | 30 / 8 / 0 | 外部 OCR claim/lease/回调控制面 | 保留空表；与业务导入任务协议不同，不绕过回调幂等 |
| `permissions` | 44 | 7 / 4 / 0 | RBAC 权限定义 | 保留；resource/action 与 name 属于权限展示和校验投影 |
| `pomodoro_pause_intervals` | 542 | 5 / 3 / 1 | 番茄钟暂停区间事实 | 保留；542 个区间无负时长；不只保留累计秒数 |
| `pomodoro_sessions` | 517 | 21 / 8 / 2 | 番茄钟会话事实 | 保留；chapter_id/paused_at 全空仍有 API/恢复消费者 |
| `pomodoro_subject_allocations` | 176 | 6 / 4 / 2 | 一会话的多科目权重及名称快照 | 保留；176 行所属会话权重合计均为 10000；快照不能删 |
| `practice_records` | 1,146 | 13 / 10 / 4 | 每次练习最终作答事实 | 保留；版本/subject 是当次发题与判题身份；与行为表区别明确 |
| `practice_sessions` | 146 | 19 / 7 / 2 | 刷题会话时长与幂等响应 | 保留；响应/范围 JSON 是请求快照；scope KP 当前无悬挂 |
| `question_embeddings` | 3,284 | 12 / 6 / 3 | 按模型保存向量派生投影 | 保留；F3 修复过期数据；content_text/embedding_dim 可有限精简 |
| `question_imports` | 45 | 45 / 14 / 1 | 人工审核暂存区与来源证据 | 保留；F4 发布目标悬挂；不能删除以绕过人工确认 |
| `question_knowledge_points` | 3,403 | 9 / 6 / 2 | 当前题目知识点唯一事实源 | 保留；F2 同科目不变量；无需恢复 questions JSON 知识点列 |
| `question_version_knowledge_points` | 3,757 | 9 / 6 / 3 | 版本知识点不可变快照 | 保留；F2 当前修复不回写历史；位置/权重是快照的一部分 |
| `question_versions` | 3,903 | 22 / 5 / 1 | 不可变题目/判题版本 | 保留；F1 当前投影漂移；95 条历史缺字段有兼容含义 |
| `questions` | 3,403 | 23 / 9 / 2 | 当前正式题目投影 | 保留；F1/F2/F7；sync_uuid 全非空可评估固化约束 |
| `recommendation_experiment_assignments` | 0 | 8 / 6 / 2 | 用户实验稳定分桶 | 保留空表；实验无分配不能据此删表 |
| `recommendation_experiments` | 1 | 17 / 3 / 0 | 推荐实验配置与生命周期 | 保留；时间/结束字段为空不表示冗余；策略引用先核验域 |
| `recommendation_logs` | 318 | 23 / 15 / 3 | 推荐曝光/作答事实 | 保留；点击与实验字段空仍有协议职责；评估保留周期 |
| `recommendation_metrics_daily` | 37 | 21 / 7 / 1 | 推荐每日聚合投影 | 保留；F6 空 variant 唯一性与咨询锁范围，支持重算 |
| `recommendation_strategy_configs` | 6 | 16 / 3 / 0 | 推荐策略参数 | 保留；策略身份与实验身份分开，JSON 参数需兼容版本 |
| `refresh_tokens` | 70 | 6 / 3 / 1 | 刷新令牌哈希与撤销状态 | 保留；过期/撤销清理与账号生命周期统一，不存原始令牌 |
| `review_records` | 772 | 18 / 8 / 4 | 每次复习及幂等结果 | 保留；schedule occurrence 与 request 唯一；历史结果不能实时重算替代 |
| `review_schedules` | 318 | 15 / 8 / 4 | SM-2 错题复习调度 | 保留；当次 occurrence 与版本维护，mastered 当前无投影差异 |
| `review_sessions` | 99 | 12 / 5 / 2 | 今日复习分组时长 | 保留；不与刷题/番茄钟事实合表；请求可按科目分组 |
| `role_permissions` | 79 | 4 / 2 / 3 | 角色权限授权关系 | 保留；granted_by 空符合种子授权，反向权限索引有用途 |
| `roles` | 3 | 7 / 2 / 0 | 管理员角色 | 保留；按 name 判断系统角色，不依赖固定 numeric ID |
| `sequential_reservations` | 0 | 8 / 4 / 3 | 顺序刷题并发预留 | 保留空表；短时数据/幂等状态，生命周期不等于无功能 |
| `study_plan_days` | 68 | 10 / 3 / 1 | 每日学习计划快照与完成量 | 保留；plan/date 唯一，不能只保留当前计划配置 |
| `study_plans` | 1 | 10 / 3 / 1 | 用户长期学习计划 | 保留；一用户一计划与每日快照分工明确 |
| `subjects` | 10 | 10 / 4 / 1 | 科目层级和停用范围 | 保留；path/level 为受控层级投影；F7 删除策略统一 |
| `syllabus_knowledge_point_mappings` | 0 | 7 / 3 / 3 | 跨大纲版本节点映射 | 保留空表；当前只有一版大纲，无跨版数据正常 |
| `syllabus_knowledge_points` | 499 | 10 / 5 / 3 | 大纲版本成员与层级 | 保留；不能与知识点字典合并而丢失版本成员身份 |
| `syllabus_versions` | 1 | 12 / 6 / 3 | 大纲版本发布身份 | 保留；当前 1 版不意味未来版本引用可删除 |
| `tags` | 0 | 7 / 3 / 1 | 兼容轻标签与同步包字典 | 退役候选但当前保留；先取消 API/同步协议消费者，空表不足以 DROP |
| `task_outbox` | 40 | 14 / 5 / 0 | DB 到 Redis 的事务消息 | 保留；40 条均有 owner；终态/lease 字段与可靠性职责明确 |
| `user_adaptive_profile` | 1 | 11 / 2 / 1 | 用户级间隔/难度自适应 | 保留；用户全局参数，不替代知识点级状态 |
| `user_formula_favorites` | 6 | 4 / 4 / 2 | 用户卡片收藏 | 保留；user/card 唯一，与卡片本体解耦 |
| `user_knowledge_adaptive_state` | 73 | 10 / 4 / 2 | 知识点级间隔倍率 | 保留；不是掌握度表的重复；user/KP 唯一 |
| `user_knowledge_states` | 222 | 20 / 8 / 3 | 知识点掌握度与置信度投影 | 保留；计数/科目检查通过；评估两组掌握度索引覆盖 |
| `user_pomodoro_settings` | 1 | 4 / 1 / 1 | 用户学习日起点等番茄钟设置 | 保留；1:1 配置与会话事实分离 |
| `user_question_difficulty_state` | 874 | 16 / 4 / 2 | 个人题目难度观测 | 保留；不把个人难度与题目公共 difficulty 合并 |
| `user_question_state` | 878 | 15 / 6 / 2 | Leitner 题目复习选题状态 | 保留；与 SM-2 调度分开，现有计数与盒级未见异常 |
| `user_recommend_preference` | 0 | 12 / 2 / 1 | 用户推荐权重偏好 | 保留空表；默认值路径与自适应服务有消费者 |
| `users` | 5 | 11 / 3 / 1 | 微信唯一身份与账号生命周期 | 保留；软删除/封禁空字段有职责；无 session_key 列 |
| `watermark_rules` | 0 | 7 / 1 / 0 | OCR/PDF 水印规则配置 | 保留空表；规则能力与质量门禁不是识别日志 |
| `worker_credentials` | 0 | 7 / 2 / 0 | 外部 Worker 凭据摘要与轮换 | 保留空表；哈希身份控制面，不与管理员凭据合并 |
| `wrong_question_error_diagnoses` | 323 | 25 / 11 / 6 | 错答发生级诊断与 AI 建议 | 保留；practice/exam 可空来源有合法多 NULL 语义，不能统一改唯一语义 |
| `wrong_questions` | 317 | 15 / 9 / 3 | 错题当前归档/分析状态 | 保留；317 行与 SM-2 参数分离；mastered 当前同版一致 |

## 7. 索引与物理存储

F9 的 49 个候选只满足“列顺序左前缀被另一个 B-tree 覆盖”的结构条件，**不等于 49 个都冗余**。较窄索引可能仍有体积、缓存、排序、扫描成本或外键维护收益；快照中的 `idx_scan=0` 也不代表完整业务周期无用。本次没有生产慢查询分析或删除索引对照测试。

优先评估 `user_knowledge_states` 的两组掌握度复合索引、`practice_records(user_id, answered_at)` 与三列覆盖索引、各类外键单列索引与对应联合唯一键的重复覆盖。`question_versions.question_id` 单列索引快照有 8,188 次扫描，不能因为存在 `(question_id,version)` 唯一键就直接删除。

| 表 | 待评估索引 | 左前缀覆盖索引 | 快照扫描数 |
|---|---|---|---:|
| `answer_behaviors` | `ix_answer_behaviors_user_id` | `idx_answer_behavior_user_date` | 0 |
| `exam_answers` | `ix_exam_answers_attempt_id` | `uq_exam_answers_attempt_item` | 0 |
| `exam_attempts` | `ix_exam_attempts_user_id` | `ix_exam_attempts_user_paper_started`, `ix_exam_attempts_user_status_started`, `uq_exam_attempts_user_request` | 0 |
| `exam_paper_questions` | `ix_exam_paper_questions_paper_id` | `uq_exam_paper_questions_position`, `uq_exam_paper_questions_question` | 0 |
| `export_tasks` | `ix_export_tasks_status` | `ix_export_tasks_status_created` | 0 |
| `export_tasks` | `ix_export_tasks_user_id` | `ix_export_tasks_user_status` | 0 |
| `formula_card_tags` | `ix_formula_card_tags_formula_card_id` | `uq_formula_card_tags_card_tag` | 0 |
| `formula_card_versions` | `ix_formula_card_versions_formula_card_id` | `uq_formula_card_versions_card_version` | 0 |
| `formula_cards` | `ix_formula_cards_exam_scope` | `ix_formula_cards_exam_study_type_status` | 0 |
| `formula_categories` | `ix_formula_categories_parent_id` | `uq_formula_categories_parent_code` | 0 |
| `formula_graph_assets` | `ix_formula_graph_assets_formula_card_id` | `uq_formula_graph_assets_card_source` | 0 |
| `formula_graph_specs` | `ix_formula_graph_specs_formula_card_id` | `uq_formula_graph_specs_card_slug` | 0 |
| `import_batch_job_items` | `ix_import_batch_job_items_job_id` | `uq_batch_job_items_job_seq` | 0 |
| `import_pipeline_chunks` | `ix_import_pipeline_chunks_pipeline_id` | `uq_pipeline_chunks_pipeline_index` | 0 |
| `import_pipelines` | `ix_import_pipelines_created_by` | `ix_import_pipelines_created_by_status` | 0 |
| `knowledge_edges` | `ix_knowledge_edges_source_kp` | `uq_ke_source_target_relation` | 0 |
| `knowledge_edges` | `ix_knowledge_edges_subject_id` | `ix_ke_subject_id_relation` | 0 |
| `knowledge_points` | `ix_knowledge_points_subject_id` | `ix_kp_subject_normalized_name` | 8 |
| `ocr_jobs` | `ix_ocr_jobs_status` | `ix_ocr_jobs_claim` | 0 |
| `pomodoro_sessions` | `ix_pomodoro_sessions_user_id` | `ix_pomodoro_sessions_user_status_end`, `ix_pomodoro_sessions_user_status_start` | 0 |
| `practice_records` | `idx_practice_records_user_date` | `idx_practice_records_user_answered_question` | 10 |
| `practice_records` | `ix_practice_records_user_id` | `idx_pr_user_question`, `idx_practice_records_user_answered_question`, `idx_practice_records_user_date`, `idx_practice_records_user_subject_id`, `ix_practice_records_user_created` | 0 |
| `practice_sessions` | `ix_practice_sessions_user_id` | `ix_practice_sessions_user_finished`, `ix_practice_sessions_user_scope_finished`, `ix_practice_sessions_user_started`, `ux_practice_sessions_user_request` | 0 |
| `question_embeddings` | `ix_question_embeddings_question_id` | `uq_question_embeddings_question_id_model_id` | 0 |
| `question_imports` | `ix_question_imports_batch_id` | `ix_question_imports_batch_status_created_id`, `ix_question_imports_source_order` | 0 |
| `question_imports` | `ix_question_imports_status` | `ix_question_imports_status_created_id` | 0 |
| `question_knowledge_points` | `ix_qkp_knowledge_point_id` | `idx_qkp_knowledge_point_question` | 48 |
| `question_knowledge_points` | `ix_qkp_question_id` | `uq_qkp_question_kp`, `uq_qkp_question_position` | 0 |
| `question_version_knowledge_points` | `ix_question_version_knowledge_points_question_version_id` | `uq_qvkp_version_kp`, `uq_qvkp_version_position` | 4 |
| `question_versions` | `ix_question_versions_question_id` | `uq_question_versions_question_version` | 8188 |
| `questions` | `ix_questions_subject_id` | `ix_questions_coverage_scope` | 0 |
| `recommendation_experiment_assignments` | `ix_rea_experiment_id` | `uq_rea_experiment_user` | 0 |
| `recommendation_logs` | `ix_recommendation_logs_user_id` | `ix_rl_user_request`, `ix_rl_user_scene_created` | 0 |
| `recommendation_logs` | `ix_rl_shown_at` | `ix_rl_shown_at_subject_scene_strategy` | 0 |
| `recommendation_metrics_daily` | `ix_rmd_date` | `uq_rmd_date_subject_id_scene_strategy_variant` | 0 |
| `review_records` | `ix_review_records_user_id` | `ix_review_records_user_reviewed`, `ix_review_records_user_version`, `uq_review_records_user_request` | 0 |
| `review_schedules` | `ix_review_schedules_user_id` | `ix_review_schedules_user_subject_id`, `ix_review_schedules_user_version`, `uq_review_schedules_user_question` | 0 |
| `review_sessions` | `ix_review_sessions_user_id` | `ix_review_sessions_user_finished`, `ix_review_sessions_user_started`, `uq_review_sessions_user_request` | 0 |
| `study_plan_days` | `ix_study_plan_days_plan_id` | `uq_study_plan_days_plan_date` | 0 |
| `syllabus_knowledge_points` | `ix_syllabus_knowledge_points_syllabus_version_id` | `uq_syllabus_version_kp` | 0 |
| `user_formula_favorites` | `ix_user_formula_favorites_user_id` | `uq_user_formula_favorites_user_card` | 0 |
| `user_knowledge_adaptive_state` | `ix_ukas_user_id` | `uq_ukas_user_kp` | 0 |
| `user_knowledge_states` | `idx_uks_user_mastery` | `idx_uks_user_mastery_conf` | 0 |
| `user_knowledge_states` | `ix_uks_user_id` | `idx_uks_user_mastery`, `idx_uks_user_mastery_conf`, `ix_uks_user_subject_id`, `uq_uks_user_kp` | 0 |
| `user_question_difficulty_state` | `ix_uqds_user_id` | `uq_uqds_user_question` | 0 |
| `user_question_state` | `idx_user_question_state_user_id` | `idx_uqs_user_box`, `ix_user_question_state_user_next_review`, `uq_user_question_state_user_question` | 0 |
| `wrong_question_error_diagnoses` | `ix_wrong_question_error_diagnoses_user_id` | `ix_wrong_error_diagnoses_ai_primary`, `ix_wrong_error_diagnoses_user_occurred`, `ix_wrong_error_diagnoses_user_primary` | 0 |
| `wrong_question_error_diagnoses` | `ix_wrong_question_error_diagnoses_wrong_question_id` | `ix_wrong_error_diagnoses_wq_occurred` | 0 |
| `wrong_questions` | `ix_wrong_questions_user_id` | `ix_wq_user_active_created`, `ix_wq_user_mastered`, `ix_wq_user_review_count`, `ix_wrong_questions_user_active_mastered_review`, `uq_wrong_questions_user_question` | 0 |

另有 28 个外键没有以其列为开头的完整非条件 B-tree 索引。并非每个小型操作人/审核人字段都需要索引；相对值得结合执行计划评估的是 `answer_behaviors.practice_record_id` 和题目删除反查字段。所有缺失项与已有索引均列在 JSON 证据中，禁止机械补满 28 个索引。

生产业务表与索引合计约 71.63 MiB，整个数据库约 83.50 MiB。最大的单表为 `question_embeddings`（约 25.30 MiB）；当前题目与题目版本分别约 13.00 / 13.09 MiB。这些体积没有证明需要分库、分区或改用其他数据库。日志与 outbox 应明确保留周期、终态清理和审计要求；分区应等增长速度和查询计划证明必要后再做，不把历史文档的分区示例当成已部署事实。

## 8. 分批实施建议与验收条件（均待单独实施）

1. **先处理一致性。** 锁定 F1/F2/F3 的稳定身份和复核清单，先校正当前题目/知识点，再新增版本与重建向量。对旧练习/考试绑定版本、图片和判题结果做回归。保留人工确认与 AI 辅助门禁。
2. **再处理引用和生命周期。** 明确 F4 的发布目标删除语义、F8 的历史过期元数据；修正 F7。核验旧行后才添加 FK/CHECK/NOT NULL。账号注销、硬删/软删和共享快照删除必须验证。
3. **加固并发与聚合身份。** F5 的非空唯一性须与幂等写入、投影锁、独立行为一起验证；F6 要覆盖全局/局部/父子科目并发、空 variant 和重算。SQLite 与 PostgreSQL 分别验证，不用 SQLite 的特性替代 PG15 结论。
4. **最后精简索引和兼容字段。** 收集完整业务周期、现有慢查询与代表性执行计划，小批移除证明无益的索引；单图规格与 `tags` 只有在消费者迁移/退役后才删除。文档要求删除字段先废弃并保留一个兼容阶段。

生产实施另行授权；迁移使用新 Alembic revision，不改历史 migration。先完成隔离 PostgreSQL 数据副本验证、备份/恢复演练与上线检查，再执行 DDL。跨环境修复用 `sync_uuid`，不得把本地 numeric ID 用于生产匹配。

## 9. 复核结果与明确未验证项

- 已完成：81 表和 1,091 字段完整性核对；全部 138 个物理 FK 检查；52 项首轮业务/可空唯一检查；后续细化查询；线上纯函数语义比较与当前向量模型归属确认；关键源码指纹；字段/表/索引台账与机器校验。内存 SQL 反例用于核对可空唯一和 SET NULL 行为，并对照 PostgreSQL15 官方文档，不替代生产迁移验证。
- 已完成另一模型独立挑错。采纳其“空表不能退役”“行为唯一性要配合幂等写入和清理顺序”“每日聚合重叠锁范围”“单图兼容消费者”建议。其审查文本中的“普通 UNIQUE 会阻止多行 NULL”和“不同合法 variant 并存本身就是重复”不成立，未采纳；数量以生产聚合与本报告为准。
- 未执行：修复代码、修改生产数据、应用迁移、删表/列/索引、生产并发写入、触发外部模型、全量 pytest、真实用户业务写入回归。
- 字段的全量结构、可空性与非空数已覆盖；逐表核对用途并重点溯源问题消费者。本次未穷举每个 JSON 键、外部旧客户端和所有历史脚本的每一条读写链路，因此不会据“未搜到”给出安全删除证明。
- 当前 ORM/迁移规则和附带的旧设计文字可能不同。`DB_SCHEMA.md` 的旧 78 表和“生产尚未迁移”描述已按本次核验补充说明；历史执行记录不倒写成当前事实。

## 10. 外部依据

正式建议已直接读取 PostgreSQL 15 官方文档核对。Firecrawl CLI 在本环境不可用，本次使用 HTTPS 读取官方原文并保存本地文本；未凭其他模型意见替代官方语义。

- [PostgreSQL 15：约束](https://www.postgresql.org/docs/15/ddl-constraints.html)：唯一键默认允许多个 NULL、`NULLS NOT DISTINCT`、外键删除策略、CHECK 与非空约束。
- [PostgreSQL 15：多列索引](https://www.postgresql.org/docs/15/indexes-multicolumn.html)：B-tree 左侧列匹配规则；结构覆盖不直接证明窄索引无收益。
- [PostgreSQL 15：CREATE INDEX](https://www.postgresql.org/docs/15/sql-createindex.html)：唯一索引空值语义与并发建索引的执行限制。这里只作为未来实施依据，本次没有建索引。

相关入口：[App schema](../backend/DB_SCHEMA.md)、[Admin schema](../admin/DB_SCHEMA_ADMIN.md)、[部署事实来源](../project/DEPLOY_PLAN.md)、[长期规则](../project/PROJECT_RULES.md)。
