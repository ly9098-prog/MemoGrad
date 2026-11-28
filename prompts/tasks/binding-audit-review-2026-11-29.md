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
