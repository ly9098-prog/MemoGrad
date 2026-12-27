# Database Schema

> MemoGrad / 22408AI 数据库结构参考索引。完整表结构已按领域拆分；本页只保留状态、表注册表摘要、分册入口和维护规则。

## 状态

- **文档状态**：已完成领域拆分与正文迁移核对；2026-12-28 完成当前表名、迁移 head 与通知域校正。
- **Alembic head**：`v38_notification_channels`（2026-12-28 按仓库迁移链核实）；按日期记录的历史部署材料仍可能引用 `v34_question_embeddings_hnsw`、`v25_user_password_auth`、`v26_user_client_boundary`、`v27_user_ai_policy` 等较早 head。
- **生产 schema**：本次拆分未直接查询生产数据库。生产相关描述保留原记录日期与核实范围，不应把历史快照当作当前生产状态。
- **内容基线**：原 `DB_SCHEMA.md`（1,712 行）拆分；除设计原则中的普通用户密码模型按当前实现修正、历史生产条目增加日期范围标识，以及分册相对链接适配外，业务表正文与表格均按原文迁移。

## 表注册表摘要

| 项目 | 说明 |
|------|------|
| ORM 注册入口 | `app.models` |
| 完整注册表快照 | 2026-11-19 核实：**79 张 ORM 表**；完整清单保留在 [00-registry.md](db/00-registry.md) |
| 物理表 | 上述 ORM 表加 `alembic_version` 与 `question_embeddings`，该快照合计 **81 张物理表** |
| 源码计数（2026-12-28） | `backend/app/models/` 静态扫描为 **94 个不同 `__tablename__`**（54 个模型模块，其中 51 个声明表）；这是源码计数，与生产快照口径/时点不同，不表示生产已建齐全部源码表 |
| 生产快照 | 2026-11-19/20 历史审查为 81 张物理表；2026-12-27 K3s 切换停写基线为 96 张 public 表、48,212 行，均不是本轮直连生产结果 |
| `question_embeddings` | PostgreSQL/pgvector 专用表，无 SQLAlchemy ORM 映射，由 SQL/Alembic revision 维护 |
| 领域拆分 | 核心表按身份、内容/AI、导入、学习记录和运维/考试拆分；跨领域状态表语义见 `00-registry.md` |

## 分册入口

| 分册 | 内容 |
|------|------|
| [00-registry.md](db/00-registry.md) | 总览、完整物理表注册表、`question_embeddings` 边界、状态表语义、设计原则和相关链接 |
| [01-identity-admin.md](db/01-identity-admin.md) | `users`、登录身份、身份墓碑、协议接受、刷新令牌、Admin 角色/权限/审计 |
| [02-content-ai.md](db/02-content-ai.md) | 科目、Admin AI 设置与普通用户 AI 策略、模型配置、题目、版本和知识点 |
| [03-imports.md](db/03-imports.md) | `question_imports`、PDF/图片导入 Pipeline、批量导入任务、明细与追踪事件 |
| [04-learning-ai-logs.md](db/04-learning-ai-logs.md) | 错题、复习调度、练习记录/会话、答题行为、AI 对话与生成日志、标签 |
| [05-operations-exams.md](db/05-operations-exams.md) | 番茄钟、水印规则、普通用户-管理员绑定、多空题型约定和 408 考试域 |
| [通知中心](notifications.md) | `notifications`、定向收件人、已读回执、邮件投递状态，以及 `station` / `email` / `both` 通道契约 |

## 维护规则

- 表结构变更写入对应分册；新增或删除领域分册时同步更新本索引。
- 新增表必须同步维护 `00-registry.md` 的完整物理表注册表和本页摘要；不要只改分册正文。
- 核实日期是快照边界：更新 Alembic head、生产状态或表注册表时，必须注明核实日期、依据和是否直接查询过数据库。
- 本索引保持精简，不重复各分册的字段、约束和索引明细。
