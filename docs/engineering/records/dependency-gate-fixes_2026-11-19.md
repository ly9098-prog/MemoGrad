# 依赖升级遗留门禁修复（2026-11-19）

范围：基于第二批已合入本地 main 的 5a0a6abd，治理已复现的 AST 跨版本差异和导入批次 request_id 重复索引。未推送、未部署、未操作生产数据库。

## 已实现

1. AST：共用测试助手在副本上把 Python 3.11 函数、异步函数和类补齐 Python 3.12 的空 type_params 字段；保留非空类型参数，保留现有全部哈希常量。路由守卫新增参数、装饰器、返回类型与函数体漂移反例，确认序列化往返后的合法基线仍通过。
2. 索引：新增前向 v21_import_request_index（前置 v20_batch_upload_idempotency），先确保 canonical uq 唯一索引存在，再删除旧 ix；降级补齐二者，使后续 v20 降级后仍有旧唯一索引保护。校验已知名称对应的实际形态，异常同名对象在DDL前失败，不删除/改写数据。历史迁移未修改。
3. 元数据：移除 schema_contract 历史登记中的旧 ix。否则 Alembic check 会要求把已删除的重复索引加回来。新增模型注册守卫确保仅有 canonical request_id 索引。
4. CI：登记新增 AST 与迁移单元测试；SQLite 测试放在 test_features，避免 integration 目录默认跳过。PG用例通过专用 IMPORT_REQUEST_INDEX_TEST_DATABASE_URL 显式启用，reliability workflow 使用既有CI测试服务运行，不硬编码本机连接。
5. 并行迁移：main在本轮推进到2a3025a4，outbox迁移已提交。保留原始两父节点，新增空 v22_merge_import_owner；两种数据库、两个已安装父节点分别验证升级、撤销merge及再升级，不修改outbox迁移历史。
6. PG隔离：解析目标表OID/schema并固定CREATE/DROP作用域；DDL前拒绝replica identity、clustered等特殊角色索引。12个PG回归验证同名schema影子索引、角色元数据及数据保持。

## 验证

- Python3.11.15、Python3.12.3：受影响架构/路由/迁移/锁文件门禁，各 207 passed、0 skipped（显式启用隔离PG用例，基于最新 main 2a3025a4）。
- PostgreSQL15.15 + pgvector0.8.1，完全隔离的 127.0.0.1:55439 测试实例：fresh Alembic 8/8，通过重复索引检查及 alembic check。
- SQLite、PostgreSQL：11个动态检查点，各执行 upgrade → 单步回退 → upgrade，最终到 v22_merge_import_owner，均通过；普通节点使用 -1，合并节点显式选第一父节点，避免 Ambiguous walk。
- PostgreSQL：v20 → v21 → v20 → v21 → v19 → v21；测试行保持，重复非空 request_id 始终拒绝，多个 NULL 可写入；v20/v21往返保持 submission_fingerprint，降至v19按历史迁移定义删除该列。
- PostgreSQL：40个索引状态/异常定义用例通过，探针临时schema均事务回滚。
- Ruff、compileall、git diff --check：通过。
- 未重新执行此前22分钟8635项全清单；上一轮的两项失败本轮在双版本均通过。未运行Docker镜像构建，本机没有Docker。

## 资料依据

- https://docs.python.org/3.12/library/ast.html#ast.FunctionDef
- https://github.com/python/cpython/blob/3.12/Parser/Python.asdl
- https://www.postgresql.org/docs/15/sql-dropindex.html
- https://alembic.sqlalchemy.org/en/latest/ops.html#alembic.operations.Operations.drop_index

Firecrawl CLI不可用，直接HTTPS读取官方资料。普通索引DDL会取锁；生产执行需另行授权和窗口评估。当前仅完成隔离验证。

## 证据与整合状态

证据目录：<local-home>/.codex/visualizations/2026/11/19/01a1f2de-adf7-7600-8915-acf63e6abafb/gate-fixes

- 独立Agent审查发现的schema作用域、特殊索引角色和模型列守卫问题均已修复，并有真实PG/默认模型回归证据。审查未冒充跨模型审查。
- 本地提交：5bfeaaaf（AST契约）；486083c2（重复索引、单迁移头与CI矩阵）。作者沿用仓库lmh，无AI attribution。
- main已从2a3025a4快进到486083c2；合入前后25个已有dirty路径的状态、存在性、SHA256全部一致，暂存区仍空。没有整体stash或纳入其他改动。
- 保留main与codex/miniapp-ui-upgrade；本轮维护分支在detach后清理。当前primary验证worktree保留，不占用main。
- 未推送，未执行生产迁移/部署。本轮PG实例完成后按原data目录停止，数据保留。
- 已知范围：薄入口非空type_params覆盖缺口是原守卫既有问题，此轮没有扩大到重构整个路由守卫体系。


## 已授权本地迁移（2026-11-19）

- 用户明确授权“提交，执行本地迁移”。两个本批提交已在 main，无需重复提交或纳入其他dirty工作。
- 目标：backend/postgraduate.db，本地development SQLite。
- SQLite backup API在线一致备份：<backup-dir>/postgraduate-before-v22.db；包含WAL已提交内容，备份integrity_check=ok，权限0600。
- 使用项目backend/.venv执行alembic upgrade head：v21_task_outbox_owner → v22_merge_import_owner（补齐v21_import_request_index并合并）。exit=0。
- 迁移后版本v22_merge_import_owner；旧ix已移除，canonical uq为request_id单列唯一索引；2条import_batch_jobs完整行SHA256前后相同；task_outbox仍302行；数据库integrity_check=ok、foreign_key_check无违规。
- 执行日志及前后状态：<backup-dir>/migration-record.json；未推送、未操作生产。
