# 生产数据库审查修复交付（2026-11-19）

> 状态：用户明确确认后，已于北京时间 **2026-11-20 00:17** 完成生产部署、v23迁移与37题修复，**00:21** 完成97条向量重建，后续全量一致性、清理和HTTP验收通过。生产结果见第7节及[机器结果](evidence/production-database-repair-result-2026-11-20.json)。
> 源码分支：`codex/database-consistency-repair`；任务补丁基线：`c5e7b668b175fdb0527720997868ecc2d4bc311b`。本次未提交、未推送。实际发布以已在线的`469223ce37ef085709c36d538eea64f56201220b`为基础，只叠加本批18个运行源码/迁移文件，保留该版本的预算owner解耦等后续修复。
> 来源：[全表审查](PRODUCTION_DATABASE_REVIEW_2026-11-19.md)。原审查是当时的只读快照；本记录区分实现、演练和生产状态。

## 1. 修复台账

| 编号 | 已实现 | 生产执行状态 |
|---|---|---|
| F1 版本漂移 | 版本复用比较实际标量及版本 KP 链接；不依赖过期摘要。只读全表巡检；UUID/版本号/前后指纹修复清单；追加版本并保留旧版本；重复执行幂等 | 37题已应用：31新版本、6复用；重复应用37条均no-op；全3,403题实质问题0 |
| F2 跨科目 KP | 在版本服务检查最终题目科目与全部 KP，合法科目迁移可先改科目再替换关联；当前关系修复生成新版本 | 16题科目、3题KP映射已修复；当前跨科目关联0；历史17条保留 |
| F3 过期向量 | 已有源向量、候选、返回缓存均校验实际内容 hash 与当前科目/题型；6 条 SQL 分支使用当前题目科目；单题和批量共用原子 upsert；新建向量并发无唯一冲突；来源在模型调用期间改变时降级 | 清单97条全部重建、0失败；在架已审核题的过期向量0；现模型总量仍3,284，116条既有覆盖缺口保留 |
| F4 导入悬挂 | `question_id` 与目标统一为 Integer；可空 FK `ON DELETE SET NULL`；迁移清空不存在目标的引用，保留导入、published 状态和来源/解析数据 | v23已断开5条不存在目标的引用，悬挂0；全部其他导入字段摘要保持 |
| F5 行为幂等 | `practice_record_id` 普通可空唯一索引；原子 upsert，冲突时核对用户/题目/版本身份；独立 NULL 行合法 | 代码和唯一索引已上线，重复0 |
| F6 每日指标 | 原五列唯一键保留，另加 `variant_key IS NULL` 四列部分唯一索引；按是否空 variant 选择冲突目标；同日全局/父/子科目统一事务锁 | 代码和部分唯一索引已上线，空variant重复0 |
| F7 科目删除 | `questions.subject_id NOT NULL` 保持，FK 改为 RESTRICT | v23已应用，外键已验证 |
| F8 过期导出 | expired 旧元数据加入同一清理流程；CLI dry-run 与实际执行共享筛选条件；共享快照、进行中任务和存储失败重试有回归 | 1条残留已清理、失败0；实际文件和快照原已不存在，未删除仍存在的用户文件 |
| F9 冗余候选 | 保留 49 个左前缀索引候选、空表、单图兼容字段；未取得足以删除的执行计划/消费者退役证据 | 无 DROP 操作 |

没有引入依赖、修改答案判定规则、改变 AI/人工审核门禁、改写已发题历史版本或重排模型 ID。

## 2. 逐题复核和精确修复清单

[题目清单 JSON](evidence/production-question-repair-manifest-2026-11-19.json)包含 37 个 `sync_uuid`、旧/目标指纹、预期版本号和复核理由，不包含跨环境 numeric ID。工具仅按 UUID 查找目标；指纹与版本号用于拒绝审查后变化的数据。

这些操作有交集：

- 7 个答案的选项字母没有变化。6 处 `1/2` 与 `①/②` 混用，1 处旧答案尾部夹带选项文本；按题目实际 `blank_option_groups.id` 规范空位标签，避免为消除差异猜测新答案。
- 16 道题干全部属于数据结构排序章节，当前科目错误地为组成原理。改为数据结构，保留历史版本的科目与既有作答绑定。
- 3 个 KP 映射根据题干、选项和现有考纲字典校正：`7361624f-e220-5a3a-8aa6-857e2adbb3e1` 的逐趟交换结果是冒泡排序；`5583e59e-7bee-5a9f-9a05-03d88ce10279` 考查希尔排序；`f195ee02-a09d-58ea-a9b0-17774fddb5a8` 考查最佳归并树中的虚段。工具通过科目代码、节点名称和完整考纲描述解析现有节点，不按本地 numeric ID 创建生产关系。
- 9 处上下架、4 处来源文本、2 处图片字段：以已经实存的当前编辑投影形成版本，不反向修改旧快照。两处图片分别为删除与题干不符的旧安全表格，以及同一资源绝对/相对 URL 表达差异。

在隔离 PostgreSQL 副本上的最终演练：37 题全部计划/应用成功，**新增 31 个版本，6 题复用实际内容已匹配的最新版本**；原有 37 条版本及 37 条版本 KP 行逐字保持；重复应用 37 条均 `already_applied`；当前跨科目链接归零，所有当前版本与投影实际字段一致。副本仅包含本次定向题目及所需字典，没有真实用户作答。

## 3. 追加发现：旧版本摘要与实际内容不符

新巡检对生产 3,403 个当前版本重算摘要，2,645 个存储 `state_hash` 与实存版本字段/KP 重算结果不同。实质字段或当前关系差异仍为上述 37 题，不能把 2,645 个摘要差异解释为 2,645 道答案错误。摘要形成的具体历史原因尚未确认。

2026-11-20修复后重查：实质问题0，当前旧摘要失配计数为**2,615**。减少部分来自当前指针切到新版本；旧历史行和摘要未被改写。该计数作为历史派生元数据兼容项保留。

处理策略：旧摘要作为历史派生元数据保留；版本服务比较实际内容和链接决定能否复用；新创建版本继续写当前算法的摘要。巡检单独返回 `stored_checksum_mismatches`，不为旧摘要失配创建无内容变化的重复版本。已有历史版本及练习/考试绑定保持原值。

第一次演练曾因要求旧摘要也匹配而新增 36 个版本；全量巡检发现此兼容问题后改为上述策略，重新演练的 31 个新版本是最终结果。

## 4. 迁移与执行顺序

新迁移：`backend/alembic/versions/v23_database_consistency.py`，父版本 `v22_merge_import_owner`，单一 head。

迁移先检查行为与空 variant 分组有无重复，有歧义即停止，不自行合并业务行。PG 迁移设置 5 秒锁超时、120 秒语句超时。SQLite 在表重建前明确要求 FK enforcement 关闭且已有外层事务，重建后执行 `foreign_key_check`；不在开启 FK 的连接上冒险重建被引用表。孤儿导入引用置空不可由 downgrade 重建，恢复必须使用备份；downgrade 仅恢复结构。

生产最后一次只读预检：`v22_merge_import_owner`，5 条导入悬挂，行为重复 0、NULL variant 重复 0、expired 旧元数据 1，没有超过 30 秒的其他事务；数据库约 83.5 MiB。该快照会变化，执行前须再次预检。

下列命令是本次已使用的工具入口；生产执行记录与实际挂载路径见第7节。只读计划和写入选项继续分开，不把本记录作为未来再次执行生产变更的授权：

```bash
alembic upgrade head
alembic check

python -m app.cli.repair_question_integrity --manifest /reviewed/question-manifest.json
python -m app.cli.repair_question_integrity --manifest /reviewed/question-manifest.json --apply

python -m app.cli.repair_vector_integrity --manifest /reviewed/vector-manifest.json
python -m app.cli.repair_vector_integrity --manifest /reviewed/vector-manifest.json --apply

python -m app.cli.export_admin cleanup --dry-run
python -m app.cli.export_admin cleanup --execute --confirm
python -m app.cli.audit_question_integrity
```

发布前确定的执行顺序（本次实际执行结果见第7节）：

1. 固定本批源文件和清单散列，核实与生产已部署版本差异。当前 main 基线领先 origin/main 24 个提交，不将其他本地提交默认为本次生产发布范围。
2. 暂停题库编辑与调度写入窗口，创建完整数据库 `pg_dump -Fc` 备份，并备份过期导出涉及的文件；验证备份可读/恢复。隔离副本已经完成一次 dump/restore，题目和版本逐行 JSON 摘要一致；这不替代实际生产备份。
3. 先 build 包含新迁移和源码的镜像，再用新镜像执行 v23；禁止在仍缺新迁移的旧 app 容器中运行 `deploy.sh migrate`。
4. 在新源码中 dry-run 37 题清单，全部身份/版本/指纹通过后事务应用；任何条目变化先停止整批，重新审查。
5. 切换 app/worker/scheduler 到同批源码后，应用向量清单。向量工具在模型身份/维度/端点指纹一致且题目目标内容匹配时才调用外部模型；单项失败由 savepoint 隔离，输出失败 UUID、返回非零退出码，可对同一清单重试。
6. dry-run 并执行过期导出清理，核实共享快照和存储结果。对题目/版本/KP、5 个导入目标、唯一约束和97个向量重新聚合验收。

[向量清单 JSON](evidence/production-vector-repair-manifest-2026-11-19.json)只包含模型指纹及97个题目 UUID/目标内容 hash，不含 API Key、端点或模型名。实际先预检全部97条，再以20/20/20/20/17条五批提交；每批仍执行模型/内容指纹和savepoint校验。116 道当前在架已审核题没有现模型向量，属于既有覆盖缺口，本次没有扩大生成范围。

## 5. 验证与明确限制

已通过的验证：

- 受影响既有回归：422 passed、9 个既有 xfailed；涉及 Admin 题目、KP、同步、导入、练习投影、账号清理、行为、推荐、向量、导出。
- 新约束/并发/清单/生命周期与真实 pgvector 测试：45 passed；SQLite 与 PostgreSQL 分别运行。覆盖全局/父/子科目并发、合法多 NULL 行、错误身份冲突、共享/缺失快照及失败重试、全部6条召回 SQL、源内容并发变化及首次向量并发写入。
- PostgreSQL15.15 + pgvector0.8.1 隔离环境：完整空库 Alembic 链、schema contract 和基础结构8项；v23 升级→降级→升级、孤儿清理、歧义重复拒绝。生产为 PG15.18 + pgvector0.8.6，未声称完全同版本镜像验收。
- SQLite 空库完整升级、v23隔离表升降级及引用完整性通过。SQLite 全库 `alembic check` 仍有15项历史类型/索引/FK差异，已与原 HEAD/v22 同一检查对照，差异清单未增加；不声称 SQLite autogenerate 零漂移。
- 严格 Ruff、compileall、业务新模块300行/函数50行预算、CI清单路径与 `git diff --check` 验证。

扩展门禁的既有失败：原 HEAD 已有 `ai_learning_service ↔ vector_retrieval_service` 两条静态循环边，本批无新增循环/反向API依赖；练习 reconciliation 的测试替身在查询 owner 时抛 `KeyError('task_id_1')`，原 HEAD 单测完全同样失败，取消测试因此等待不到事件。本批未改这些模块或放宽门禁。422项回归另有既有弃用/线程关闭 warnings，不能称全仓测试全绿。

另一模型独立审查的意见按可执行反例逐项复核，没有把其“普通 UNIQUE 会阻止多NULL”“SQLite孤儿未清理”“清单逐条commit”“取消预留不释放预算”等错误推断作为缺陷。查询、候选身份与缓存策略以真实 pgvector 测试验收；复核记录在聊天证据目录。

上述扩展失败属于最初c5基线的验证记录，不表示2026-11-20线上仍有同一故障；此次以已部署469223ce为基线保留后续修复。合并后的160个定向用例已全部覆盖通过：一次主批次158通过，另2个用例因旧预算owner测试替身名称失败，修正夹具后最终17项复验通过（含10项真实pgvector）。没有把重叠用例累计为额外160项之外的新用例。严格Ruff与compileall通过。生产镜像Python3.11.18的1,012个预期源码路径散列一致；同版PG15.18/pgvector0.8.6备份恢复、v23升级和schema检查通过。

本次生产执行已获用户明确确认并完成，详见第7节。Git未由本任务提交/推送。`docs/`被当前仓库忽略，文档与清单为本地交付；本次已单独携带清单并核验散列，原始备份不写入仓库。

## 6. 证据与外部语义依据

本聊天证据目录：`<local-home>/.codex/visualizations/2026/11/19/01a1f3d2-117e-7262-9075-159fdec1dba0/database-review/`。

- `repair-production-dryrun.json`：37题只读计划及83→97条向量范围。
- `repair-audit-final-readonly.json`：生产全3,403题巡检、37实质问题、2,645摘要差异。
- `repair-rehearsal-result.json`：37题隔离演练与历史摘要。
- `repair-backup-restore-result.json`：隔离备份恢复的行摘要比对。
- `repair-operational-preflight.jsonl`：迁移前数据条件只读聚合。
- `repair-architecture-baseline.json`、`repair-sqlite-schema-baseline.json`：既有失败与原HEAD的对照。
- `repair-validation.json`：最终命令、结果与限制；原始日志同目录保留。

检索按项目要求尝试社交/社区，均收到403；随后读取SQLAlchemy GitHub实现及官方文档，正式语义以官方资料和本地真实数据库结果共同验证：

- [PostgreSQL15：唯一、可空键与外键](https://www.postgresql.org/docs/15/ddl-constraints.html)
- [PostgreSQL15：部分索引](https://www.postgresql.org/docs/15/indexes-partial.html)
- [SQLAlchemy2：upsert与RETURNING/刷新对象](https://docs.sqlalchemy.org/en/20/orm/queryguide/dml.html#using-returning-with-upsert-statements)

本次生产执行的授权来自用户对具体备份、发布、v23迁移、37题修复、97条向量重建和过期清理范围回复“确认”；没有用部署文档扩大授权。后续生产变更继续遵守[项目长期规则](../project/PROJECT_RULES.md)中的独立授权、备份和验收要求。

## 7. 2026-11-20生产执行与验收

- **发布范围**：已在线469223ce + 本批18个后端运行源码/迁移文件，10更新、8新增、0删除；以旧镜像为基础构建，不改变运行时依赖。预算owner的既有解耦保留，合并差异及160项定向回归证据保存。未发布并行小程序提交或管理端代码。
- **时间**：00:15:53开始切换前检查，00:16:38三个写入角色停止；00:16:47迁移/schema通过，00:16:54题目修复及历史摘要检查通过，00:17:03 readiness恢复且Nginx平滑reload通过；00:21:12向量全批完成；00:32:23两域名82项HTTP验收通过。
- **生产结构**：Alembic `v23_database_consistency`；81物理表、1,091字段、387索引、139外键，全部外键已验证。普通可空唯一、NULL variant部分唯一、导入Integer/SET NULL、科目RESTRICT均由系统目录核实；`alembic check`无新增升级操作。
- **数据结果**：37题应用、31新版本、6复用；全表3,403题实质问题0，旧摘要失配2,615；当前跨科目KP为0，历史17条保留；5导入悬挂归零，行为和NULL variant重复均0；1过期导出元数据清理成功，相关文件/快照原已不存在。
- **向量结果**：97条全部重建、0失败，整份清单再预检均`already_applied`。全2,694道在架已审核题按实际内容/科目/题型复查，过期向量0；现模型向量总量仍3,284，116道缺少向量的题未新增生成。
- **历史保护**：原有3,903条`question_versions`、3,757条版本KP整行摘要不变；8个练习/考试/复习/错题表的既有版本绑定摘要不变。全部导入行除明确修复的`question_id`外，其他字段整行摘要一致。没有重算或覆盖真实用户作答。
- **服务与保护**：app/worker/scheduler共用`deploy-app:database-v23-20261120`，镜像ID `sha256:624d8c352b5cde25a37abe19f0767b06bb3fc50d8f8ea9271061936c2cbf3c9e`，均0重启；readiness `ok`、`degraded=false`。82项HTTP检查含58静态资源、公开科目、健康及匿名鉴权边界。Admin/PostgreSQL/Redis/Nginx容器身份与镜像不变，8个环境/部署/证书等保护文件摘要不变；未使用真实账号制造测试业务数据。
- **备份**：`<backup-dir>/database-consistency-20261120-v23`。准备与停写后两份`pg_dump -Fc`各23,344,850字节，均验证归档目录。准备备份已在无网络临时容器完整恢复，使用生产相同PG15.18/pgvector0.8.6验证v23及schema，10个历史/绑定摘要与迁移前一致；本任务临时恢复容器已停止并自动移除，正式备份及旧镜像保留。停写备份SHA256=`ac234139a7c5ea6d99982c9562abd49a00fdce3637bce187c55be96439f434e3`。
- **回退**：`python3 <backup-dir>/database-consistency-20261120-v23/release/rollback.py`按实际head选择旧运行镜像；v23兼容镜像`deploy-app:rollback-v23-20261120`仅在旧代码上补入迁移元数据。新/兼容镜像三个角色的生产同步/异步配置预检均通过，`--check`保护检查通过；未实际执行生产回切或数据库恢复。该入口不自动降级/恢复数据库，已清空的孤儿引用不能靠downgrade还原，完整恢复仍依赖备份。
- **证据**：聊天目录`production-results/`含17份汇总JSON；`production-runtime-source-final.json`、`production-http-acceptance.json`和`production-integrated-source.patch`保存源码及HTTP证明，整合补丁已通过反向apply-check。正式精简结果为[生产修复结果JSON](evidence/production-database-repair-result-2026-11-20.json)。F9索引/空表/兼容列继续保留，没有取得可删除的充分证据。

## 8. 2026-11-20源码提交与main交付

- 用户授权“提交并推送”“合并到main”后，已提交 `96bfad857e18f73b94b92577cdd2e7d88c350222`（`fix(database): 修复版本向量一致性与关系约束`），27个源码/迁移/测试/CI路径。
- 从已上线main基线469223ce整理整合补丁，保留预算owner边界；main快进合并并成功推送，远端refs/heads/main已核实为同一提交。
- 提交前严格Ruff、compileall、diff检查通过；最终17项定向测试全部通过（含真实PostgreSQL/pgvector）。27路径与已验收整合staging逐字一致。
- 原工作区两笔并行小程序提交与本任务未提交副本保留。本报告、生产清单及prompts受Git忽略，仍在本地与既有备份中，不属于本次推送。此次仅交付Git，未重复部署或执行生产迁移。
