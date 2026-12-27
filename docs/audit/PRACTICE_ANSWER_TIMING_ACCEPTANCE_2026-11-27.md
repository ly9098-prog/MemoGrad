# 普通练习逐题作答采集：生产服务器隔离验收与迁移测试修复

日期：2026-11-27（Asia/Shanghai）。用户明确允许生产环境验收并要求修复既有迁移测试。
状态：本地实现、服务器隔离验收及后续授权后端生产部署完成；小程序未发布。下述“未部署”是隔离验收阶段的历史状态，当前发布见末节。

## 迁移失败根因与修复

`test_v14_to_head_preserves_existing_schema_data`在v23全库外键检查失败。
对该测试临时库执行只读PRAGMA，实际有5个悬空引用：user_knowledge_adaptive_state引用缺失users与knowledge_points，formula_graph_specs引用缺失formula_cards，user_question_difficulty_state引用缺失questions与users。
修复仅调整fixture：先建合法用户、科目、知识点、题目、公式分类和公式卡；开启foreign_keys生成测试数据；迁移前后均断言foreign_key_check为空，并验证原业务字段和关联ID原样保留。
未修改v23生产迁移、未清理业务数据、未关闭外键校验来放行孤儿。
SQLite官方说明确认该PRAGMA每个违规引用返回一行：[PRAGMA foreign_key_check](https://www.sqlite.org/pragma.html#pragma_foreign_key_check)。外部线索按项目顺序尝试：社交来源不可用，技术社区/GitHub窄查询无相关结果，最后核对官方说明；修复依据仍为本项目临时库的可复现结果。

## 实测结果

| 验证 | 结果 |
| --- | --- |
| 完整本地后端相关回归 | 1350通过，1因未配置本地PostgreSQL跳过，0失败 |
| 本地迁移专项 | 13通过、4跳过；PostgreSQL场景随后在服务器完成 |
| PostgreSQL15.18完整空库升级 | 升级至v27、v28通过 |
| PostgreSQL15.18本次迁移往返 | v27→v28→v27→v28通过 |
| PostgreSQL迁移数据保留及约束 | 旧行NULL、入向关联保留、非法FK拒绝、删除session SET NULL通过 |
| PostgreSQL真实提交集成 | 5项通过，含并发、timing持久化及篡改409、重放、outbox回滚 |
| 服务器同镜像其他回归 | API/schema/会话统计/SQLite与PostgreSQL迁移等142项通过 |
| 代码与配置检查 | 两个新增变更测试文件严格Ruff、compileall、git diff --check、两份CI YAML解析通过 |

服务器运行Python3.11.18，PostgreSQL15.18，与当前生产镜像/数据库引擎一致。
新增集成测试复用真实签名与数据库事务；并发测试的既有隔离方式保持，未启动投影Worker或训练任务。
服务器142项中部分用例内部创建SQLite临时库，不能把142项全部表述为PostgreSQL测试。
初次验收脚本遇到临时环境参数、pgvector扩展权限、源码包遗漏与只读工作目录问题，修正独立测试环境后通过；没有以业务代码修改规避。Starlette弃用、asyncpg取消协程及既有postgres marker警告仍有记录，不声称零警告。

## 生产隔离与验收后状态

- 从现有app镜像启动独立容器，只读挂载本次源码；测试运行目录使用容器临时空间。
- 独立随机数据库及非超级用户账号；所需vector扩展仅安装到临时库。使用合成数据，不导出/拷贝真实用户数据，不挂载线上数据卷，不连接生产Redis。
- 测试容器限制512MiB、0.75CPU、128PIDs。未重建生产镜像，未替换/重启线上服务。
- 临时测试库、账号、容器、凭据文件及本次上传源码目录已清理。验收后只读查询确认临时库与角色数量均0。
- 线上业务库仍为v27_user_ai_policy，practice_records尚无本次两列；新功能未上线。
- app/PostgreSQL/Redis健康、worker/scheduler运行，未发现本次验收造成服务替换；公网GET /health/live为200，未登录GET /api/v1/practice/records为401。

这里的“生产环境验收”指使用生产服务器、相同镜像及数据库引擎做隔离测试，并只读核验现网。
不等同于真实用户通过已发布小程序产生新字段的线上端到端验收。后者仍需后端部署/业务库迁移、小程序发布与微信开发者工具/真机验证，未在本轮执行。

## CI与可追溯证据

`ci.yml`登记修复后的迁移smoke；`reliability.yml`增加PostgreSQL提交集成步骤。保留原有门禁，不放宽约束。
本轮共享工作区所在分支已由其他任务切至codex/user-web-pages，未擅自切回，未提交或推送；并行管理端页面等改动保留。
本报告及docs正文受仓库Git忽略规则影响，不随源码分支自动推送。

下列本机临时日志保留执行输出；临时日志不是持久归档，需单独备份。

| 路径 | SHA-256 |
| --- | --- |
| `/tmp/practice-answer-acceptance-local-full.log` | `828708c66f59fd61c04054cb4a6ef467db031bfbb6c1a2ff8183c5d7cbf6bf43` |
| `/tmp/practice-migration-fixed-suite.log` | `9344ec1a36b016d2d1754b1fff1a088ee9aa21004dbb3466e27dbf09281b38b9` |
| `/tmp/practice-acceptance-production-final.log` | `43d658d0e157a4aa82284ae8d19a5a25a4271a0269922e67cc5d06e9954f6999` |
| `/tmp/practice-acceptance-api-final.log` | `5cffb4214919ca34c3826f0b810067ba507fc6a14af9751db2f19351bfda0b57` |
| `/tmp/practice-acceptance-production-postcheck.json` | `61fa2350a7d5c8b27d9dc9c890d39584f16e2fed17e3a0b45e56f05369681317` |


## 后续授权生产发布

## 2026-11-27 — 普通练习逐题时间与顺序采集（ce45f9db）

- **授权与范围**：按“提交并更新部署”执行。后端7个运行文件定向发布；并行Web页面改动不在本次发布内。Git功能提交ce45f9db，未推送。原有迁移smoke的悬空fixture修复已纳入提交。
- **备份与发布**：生产1108个后端基线文件哈希与ac769c84一致；保留旧源码与app/worker/scheduler镜像，缓存构建新镜像。业务库备份23,663,931字节，SHA256 `91862e9e9f99250119a7fc0524af13eb1cfe6f6d8137f67623bf9452b01cbf34`，临时库完整恢复并验证1327条practice_records、177个practice_sessions及FK后删除。新镜像one-off执行Alembic v27→v28，然后替换三角色并reload nginx。
- **结果**：`v28_practice_answer_timing`，practice_records新增可空JSON answer_timing及可空practice_session_id外键（SET NULL），历史不回填；原1327条记录两列仍NULL。app healthy，worker/scheduler running，restart=0/OOM=false；三镜像7文件哈希一致；启动以来三角色日志ERROR/CRITICAL/FATAL/traceback行数0。readiness=ok/degraded=false，两域health=200、未鉴权records=401、两站dashboard=200。
- **镜像**：app `sha256:54f8a73ee6ecafe01bcfedf9641f0ce8469ae3a227da2ef12684d0558595f39a`；worker `sha256:c77848a34047e63a25efa6b20e15f7c35f1bc078380dab76827b2acacc01087d`；scheduler `sha256:e82783af0ed0c76bfceeee37ea865068e64b0158a23e84d25881f75f1ae3d3d0`。
- **边界**：admin/web/nginx/PostgreSQL/Redis容器ID及.env/Compose/部署脚本/nginx模板哈希未变；未写真实用户答题、未训练、未发布小程序。首次内部readiness缺Host返回400，补正确Host后通过。新采集须小程序发布后开始，不将后端上线等同于真机端到端通过。
- **证据与回退**：`<backup-dir>/practice-timing-ce45f9db-20261127/`，含备份、恢复验证、发布manifest、迁移/构建日志、verification/postcheck、rollback.txt；旧镜像标签`deploy-{app,worker,scheduler}:before-practice-timing-ce45f9db-20261127`。回退使用旧镜像并保留可空v28列，不自动恢复业务备份覆盖现网。`.deploy-revision=ce45f9db`，组件文件另标admin/web仍ac769c8。
