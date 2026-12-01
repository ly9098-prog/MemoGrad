# 生产数据库导出

本目录包含 2026-12-02 从生产 PostgreSQL 15.18（pgvector 0.8.6）导出的数据库 SQL：

| 文件 | 内容 |
| --- | --- |
| [`schema.sql`](schema.sql) | 全部业务表的结构、约束、索引和注释，不包含业务数据；包含 `vector(1024)` 与 HNSW 索引 |
| [`questions_formulas_data.sql`](questions_formulas_data.sql) | 题库与公式相关数据，共 16 张表；不包含 `question_embeddings` |
| [`question_embeddings_data.sql`](question_embeddings_data.sql) | 题目向量表数据及其序列值，当前包含 4,797 条记录 |

题库/公式数据覆盖 `questions`、`question_versions`、`question_imports`、题目知识点映射，以及 `formula_*` 相关表和 `user_formula_favorites`。空表也会出现在数据文件元信息中。本次快照包含 4,800 道题、6,754 条题目版本和 4,797 条题目向量记录。

恢复顺序：

1. `schema.sql`
2. `questions_formulas_data.sql`
3. `question_embeddings_data.sql`

两个数据文件均使用 `ON CONFLICT DO NOTHING` 并包含对应序列的 `setval`。`schema.sql` 会创建 pgvector 扩展和 `ix_question_embeddings_embedding_hnsw` 索引，恢复目标必须已安装 PostgreSQL 15 与 pgvector，并保持兼容的扩展和 schema。`formula_categories` 与 `formula_import_jobs` 存在环形外键，恢复前可能需要临时禁用触发器。

`question_embeddings` 依赖 `questions`、`subjects` 和 `admin_ai_model_configs`，因此必须在题库主数据之后导入，且目标库需已有对应的科目和模型配置。本目录不是可独立恢复的全库数据包，`subjects`、`admin_ai_model_configs`、知识点及考纲等基础数据未包含在数据文件中。

导出命令要点：结构使用 `pg_dump --schema-only --no-owner --no-privileges`；数据使用 `pg_dump --data-only --inserts --on-conflict-do-nothing --no-owner --no-privileges` 并显式指定相关 `--table`。主数据与向量数据由同一份 17 表数据快照拆分，避免两次导出之间的数据不一致。导出过程为只读查询，不修改生产数据。

除上述 README 和 SQL 文件外，不要向本目录提交数据库、备份、日志或任何运行时产物。
