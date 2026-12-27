# 数据库依赖第二批升级（2026-11-19）

## 范围与基线

承接首批升级，按原评估实施 #23 aiosqlite 0.20.0 → 0.22.1 与 #39 Alembic 1.18.4 → 1.20.1。隔离工作区基线为 main `b43fcc0c`；本轮没有修改数据库模型、历史迁移或业务代码。主目录由其他任务保留的未提交迁移（包括v21 outbox owner）没有复制进隔离工作区，因而本轮v20迁移链验收不代表那些并行迁移已验证。仅本地提交和合入；不推送、远端合并PR、发布镜像、部署或操作生产。

## 依赖与锁文件

以现有89个生产锁条目为约束，用 `uv pip compile requirements.txt --constraint <现有锁除本轮两包的版本> --python-version 3.11 --python-platform linux --generate-hashes --index-url https://mirrors.aliyun.com/pypi/simple/` 成功解析。实际锁文件只替换两包的版本/哈希，另外87个条目的内容与哈希逐字不变；新哈希与PyPI官方发行文件完全一致。

已在独立Python3.11.15和3.12.3环境按生产锁执行 require-hashes / no-deps 安装，确认全部锁版本实际安装且依赖兼容。没有覆盖主目录正在使用的虚拟环境，也未安装可选OCR栈。

官方aiosqlite说明0.22起Connection不再继承Thread，必须用context manager、close或stop完成后台线程清理。本项目使用SQLAlchemy异步会话/连接上下文与dispose；本轮新增可复用的真实SQLite测试，验证commit/rollback、重复close、取消执行后关闭排空、savepoint/FK与连接池dispose后重建，未改业务生命周期。

## 测试门禁改进

- `tests/core/test_sqlite_lifecycle.py` 新增3项，注册CI固定清单。
- 生产锁门禁增加直接精确版本一致性检查，防止requirements更新而生产lock仍旧版本。
- CI迁移检查点测试不再写死v19，改为断言当前迁移图只有一个head且最后检查点正是它；该旧失败已在升级前依赖上复现。测试亦加入CI固定清单。

## 实际验收

- Python3.11 lifecycle/锁/CI helper组10 passed（组内重叠不累加）；ResourceWarning设为error。最终SQLite专项在PostgreSQL配置环境下也可独立通过8项。
- Python3.12 lifecycle/锁/helper/批次迁移/schema组12 passed。
- 官方PostgreSQL15.15源码按官方SHA256验证后在/tmp编译；pgvector0.8.1独立编译至同一临时前缀。不安装系统服务，不读取或复用真实数据库凭据。
- 临时PostgreSQL15及SQLite分别运行仓库现有migration history matrix：11个检查点，均upgrade→downgrade1→upgrade成功，再升级至head。两者最终head均为`v20_batch_upload_idempotency`。PostgreSQL public schema81表（含SQL管理的question_embeddings），SQLite80表。
- PostgreSQL新库8项回归：7 passed、1 failed。通过项包括head、全部ORM表、fencing列、关键索引、alembic check无schema drift、关键表兼容性；失败项为import_batch_jobs重复索引。独立审查使用两个临时库与旧/新依赖分别复现，结果同为7通过/1失败；两份pg_dump schema归一后完全一致，SHA256均为`5bf5940ed533f792c58051863be6099c9f70cdb256a8910a731f57a6ad91ed40`。重复项是request_id上的`ix_import_batch_jobs_request_id`与`uq_import_batch_jobs_request_id`，均为唯一B-tree，属于既有迁移缺陷；没有放宽、跳过断言或改写历史迁移。
- compileall、全app约定Ruff、修改测试严格Ruff、diff检查通过。
- 独立review最终确认本批六路径没有新引入缺陷；登记1项Important既有重复索引问题。独立8项回归通过，详细证据见second-batch/independent-review-uhg0tczu/independent-review.md。完整后端CI清单主体（513文件/8635项）在Python3.11.15下结束：**8633 passed / 2 failed / 46 warnings**，用时1352.27秒。两个失败均为export/wrong_book路由AST哈希断言；代码与b43fcc0c逐字一致，旧依赖下同样2失败/12通过。CI实际使用的Python3.12.3下这两个文件14项全部通过，属于既有Python3.11测试兼容性问题，不是依赖运行回归；没有修改这两个架构守卫或伪称全量全绿。新门禁最后版本另外在Python3.11/3.12及PG配置下定点通过；不将重叠用例相加。

本地main已由b43fcc0c快进至5a0a6abd，两个提交为：

- `83660257 test(database): 覆盖SQLite生命周期并校准迁移与锁文件门禁`
- `5a0a6abd build(deps): 升级aiosqlite与Alembic并同步生产哈希锁`

本轮仅提交6路径，作者沿用lmh，无AI attribution。合入前138个并行dirty路径的SHA256/删除状态及暂存区全部保持一致；运行中的主目录.venv未修改，候选安装与执行验证均位于/tmp隔离环境。没有push、远端合并PR或部署。

后续优先单独治理上述基线测试兼容性与重复索引，不能把数据库依赖升级误当作修复这些缺陷。Docker Action升级仍需push=false真实构建验证；本机无Docker，因此本批不顺带合入。

## 官方依据

- https://pypi.org/pypi/aiosqlite/0.22.1/json
- https://raw.githubusercontent.com/omnilib/aiosqlite/v0.22.1/CHANGELOG.md
- https://pypi.org/pypi/alembic/1.20.1/json
- https://raw.githubusercontent.com/sqlalchemy/alembic/rel_1_20_1/docs/build/changelog.rst
- https://ftp.postgresql.org/pub/source/v15.15/postgresql-15.15.tar.bz2
- https://github.com/pgvector/pgvector/tree/v0.8.1

证据目录：`<local-home>/.codex/visualizations/2026/11/19/01a1f2de-adf7-7600-8915-acf63e6abafb/second-batch/`。临时本机数据库、SQLAlchemy测试和schema比较不代表生产数据回归或镜像运行验收。本机仍无Docker，未构建/发布生产镜像。

临时PostgreSQL测试服务已正常停止，测试库文件保留于/tmp，schema与构建/运行日志已复制至证据目录。本轮没有停止任何既有开发或生产服务。两个提交及main集成均完成。复用验证worktree已detached且干净，临时维护分支已删除；当前聊天主checkout保护仍适用，目录保留且不占main。
