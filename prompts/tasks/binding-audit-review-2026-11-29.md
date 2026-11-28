# 绑定报错修复与相关代码审查

日期：2026-11-29（Asia/Shanghai）。沿用任务分支 `codex/admin-mini-binding`。

## 范围与证据

- 输入：用户提供的 `error_log.txt`，确认 `/api/v1/auth/admin-binding/decision` 在写入 `audit_logs` 时触发 PostgreSQL `varchar(256)` 超长错误。
- 审查范围：关联确认、关联状态、审计模型、公共成功/失败审计入口及公式模块的重复审计实现；不将局部审查描述为全仓审计。
- 图谱项目 `postgraduate-ai`，generation `2026-11-23T07:55:22Z`，Verify 级；新增绑定文件缺失，已回退读取本分支源码和引用。死代码须额外检查源码及配置引用，不能只依赖图谱入度。
- 官方文档已在线核对：SQLAlchemy autoflush 会在查询前触发，commit 仍强制 flush；PostgreSQL varchar(n) 按字符限制长度，关闭 autoflush 不能解决超长字段。
  - https://docs.sqlalchemy.org/en/20/orm/session_basics.html#flushing
  - https://www.postgresql.org/docs/current/datatype-character.html
- Firecrawl CLI 在本机不可用，改为直接读取官方文档（均 HTTP 200）。

## 执行计划（修改前记录）

1. 在审计模型集中约束不受信任的 User-Agent 长度，保留现有 256 字符 schema；不截断操作、资源 ID 等审计标识，不吞掉关键审计失败。
2. 失败审计复用公共写入入口，保留独立事务，将脱敏等准备操作也纳入异常保护；公式审计改为复用公共入口，保留调用适配边界。
3. 清理已确认无用的日志导入兼容空实现和重复构造代码，保留仍有路由、前端或兼容性测试引用的功能。
4. 检查绑定链路相邻问题，仅对可以复现的问题实施修改。
5. 增加长 User-Agent、正常/失败审计、脱敏异常及绑定事务回归测试；执行相关绑定、审计、公式与管理账号回归及 Ruff/diff 检查。尽可能以真实 PostgreSQL 验证长度边界，明确区分 SQLite 与 PostgreSQL 验证。
6. 记录审查结论、修复内容、测试与交付状态。生产如需增量修复，先核对现有文件与发布清单、备份并保留其他已上线功能和构建缓存，不代操作用户账号关联。


## 生产交付完成（2026-11-29 02:17，Asia/Shanghai）

- 实现提交 `ab4ecf31`，仅增量替换四个后端文件。镜像在现有生产镜像上叠加这四文件，不重新安装依赖或覆盖其余运行代码；app/worker/scheduler 已替换，八个业务容器正常运行，restart=0，app/PostgreSQL/Redis healthy。前端、Nginx、数据库和 Redis 容器未替换；Nginx 配置检查与 reload 通过。
- 上线前候选镜像及上线后实际 app 均在 PostgreSQL 私有临时表通过验证：保留原 schema，原生 SQL 对 257 字符仍报 22001；修复后 ORM 七种边界输入均提交并回读一致，Unicode 按字符保留，公式共享审计及独立失败审计通过。临时表使用自己的 identity，不引用正式表序列，不写正式业务表。
- 生产有效凭据读取 Web 绑定状态、小程序 current、滑块图片均 200/no-store；无效票据400、旧密码发起体422、无效结果凭据404；live/ready、公网API health及两站资料/登录/安全页均200。凭据只保留于验证进程，未创建正式绑定请求或关联关系，不声称已做真实微信授权验收。
- 1645个生产源码／受保护配置摘要一致；三个后端容器各978个源码文件中仅计划四文件变化。线上额外 category 筛选完整保留。全局 `.deploy-revision=4b525475`、schema `v31_audit_learning_analytics` 保持；未执行迁移。已有 `.binding-release-manifest.json` 保留历史并追加本次精确摘要及提交，避免后续覆盖已上线内容。
- 首次运行配置摘要校验发现 app 挂载列表顺序变化。枚举同一列表的排列，证明原摘要与这些完全相同的挂载值逐项一致；仅对该字段按顺序无关语义规范化后通过。环境变量、命令、健康检查、内存、端口、用户与工作目录均保持。未绕过未知差异。
- 启动后及全部接口验证后的日志检查均通过，没有本轮新增的关键异常模式；现存 Nginx http2 指令弃用告警仍在。本次不清理构建缓存、不删除卷，未代发布小程序，无需 Windows 同步。
- 源码、旧镜像、校验清单与有版本／文件／镜像／绑定清单守卫的回退脚本保留于 `/data/backups/binding-audit-review-20261129/`。回退脚本语法检查通过，未执行。无 schema 或正式业务数据变更，本轮不额外创建数据库备份，既有备份保持。
- 本地结构化证据：`docs/auth/evidence/binding-audit-review-2026-11-29/production-verification.json`、`production-source-manifest.json`、`postgres-before.log`、`postgres-after.log` 及261项回归记录。未推送分支。
