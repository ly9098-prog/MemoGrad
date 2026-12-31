# 存储设计

> 2240AI 存储架构设计说明。存储抽象按 `backend/app/services/storage_backend.py` 核对（2026-09-02）；2026-12-28 已将生产运行与持久化描述更新为单节点 K3s，旧 Compose 命名卷仅作回退资料。
> 2026-12-31 身份存储更正：普通用户身份由 `user_auth_identities` 承载，可选账号密码凭据在 `user_password_credentials`；`users.openid` 仅为迁移兼容。Admin 密码仍使用独立身份域。下文“用户唯一标识仅微信、系统不保存密码”是旧口径，已按当前实现更新。

---

## 数据库

PostgreSQL 15+（生产，`pgvector/pgvector:pg15`）/ SQLite（开发兼容）

### 设计原则

- **用户唯一标识**：`users.id` 拥有学习数据；登录身份由 `user_auth_identities` 承载（微信、验证邮箱、GitHub、可选账号密码），`users.openid` 仅作迁移兼容
- **普通用户可选账号密码**：凭据存于 `user_password_credentials`；Admin 仍使用独立用户名/密码域
- `content` 为 JSON，题干图片以 segments 的 image segment 表达；选项图片保存在 options 的 image segment，`questions.image_url` 仅作冗余展示字段
- 不拆选择题/填空题子表，用 `question_type` 区分
- SM-2 参数统一存储在 `review_schedules`，`WrongQuestion` 不冗余保存复习参数
- `practice_records` 保存单题答题记录，`practice_sessions` 保存一次完整刷题会话；两者职责分离

### 表清单

| 表名 | 用途 | 行数预估 |
|------|------|---------|
| users | 用户信息 | 少 |
| user_auth_identities / user_password_credentials | 普通用户登录身份与可选密码凭据 | 少 |
| questions | 正式题库 | 中 |
| question_imports | 导入暂存区 | 中 |
| practice_records | 练习记录 | 中 |
| wrong_questions | 错题与 AI 分析 | 中 |
| answer_behaviors | 答题行为日志 | 多 |
| ai_chats | AI 对话 + token 审计 | 中 |
| tags | 知识点标签(树形) | 少 |
| ai_generation_logs | AI 操作审计 | 少 |
| review_schedules / review_records | 复习调度与历史 | 中 |
| knowledge_points / question_knowledge_points | 知识点与题目关联 | 少/中 |
| task_outbox / import_* / ocr_jobs | 异步任务与导入流水线 | 中 |
| export_tasks | PDF/文档导出任务与文件索引 | 中 |

详细字段见 `DB_SCHEMA.md`。

---

## 缓存

Redis 用于任务队列、缓存、限流、幂等、JWT 黑名单/用户 nbf、权限缓存和部分可选运行时能力；不可用时按功能降级或返回结构化不可用错误。当前生产在 K3s 中独立运行 Redis 7，启用 ACL 并关闭默认用户；细节见 [REDIS_USAGE](../architecture/REDIS_USAGE.md)。

### 预留场景

- 任务队列与任务状态（含 outbox、重试、死信和 trace）
- Admin 权限、登录限流、幂等与统计缓存
- OCR/AI 任务状态与批次最新任务指针

---

## 文件存储

`STORAGE_BACKEND` 当前支持 `local`（默认）与 `cos`。业务通过 storage backend 抽象访问文件，不直接拼接物理路径。

- 用户上传原始文件：处理期间使用容器内 `/tmp/`，任务完成后清理
- 题目图片：`get_question_assets_storage()`，key 为 `static/question-assets/{question_id}/{uuid}.{ext}`；当前 K3s 将该数据卷的静态 local PV/PVC 挂载到 `/app/static/question-assets`，旧 Compose 回退使用命名卷 `question_assets_data`
- 用户头像：`get_user_avatar_storage()`，命名空间为 `static/avatars/{user_id}/{uuid}.jpg`；旧 `static/formulas/avatars` 仅用于兼容清理
- 导出文件：`get_export_storage()` 管理 `export_tasks.file_key` 对应文件；当前 K3s 可使用 `exports_data` 对应的静态 local PV/PVC 或 COS
- 题目图片删除前由 `AssetReferenceService` 检查引用；包括当前题目、导入记录，以及被试卷/练习/错题/复习记录引用的历史版本。未被持久记录引用的旧草稿版本不阻止删除。
- 引用扫描失败时保留文件；单次查询使用保存点隔离数据库异常，以免后续请求查询因事务中止而失败。PostgreSQL 版本快照的 `content`、`image_url`、`options` 为 JSON，筛选时统一转为 TEXT；不对 JSON 列去重，也不与空字符串合并。

当前 K3s 使用绑定单节点、Retain 策略的静态 local PV/PVC 保存 PostgreSQL、Redis 与六个媒体卷；这些卷共享主机文件系统，不是容量隔离或主机故障容灾。当前数据库、控制面和文件备份由宿主机 systemd 写入 `/var/backups/memograd-k3s` 并做 age 加密；`backup_data` 仅保留作旧 Compose 回退卷。

后端生产 Dockerfile 在切换为 `app` 用户前，显式创建 `/app/static/avatars`、`/app/static/question-assets`、`/app/static/formulas`，将这三个目录设置为 `app:app` 所有、权限 `755`。这些目录不依赖被 Git 忽略的本地 `static/` 文件存在；首次挂载空卷时可继承镜像内的目录属主。该设置不会修改已有数据卷或迁移卷的历史属主，也不替代运行前权限检查。

---

## 归档

- 部署脚本在 `deploy/` 目录
- 历史开发阶段文档在 `docs/achieve/`

---

## 相关链接

- [[docs/backend/API_SPEC.md|API_SPEC]] — App API 合约
- [[docs/backend/DB_SCHEMA.md|DB_SCHEMA]] — App 数据模型
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/frontend/UI_RULES.md|UI_RULES]] — 小程序 UI 规则
- [[docs/frontend/COMPONENT_RULES.md|COMPONENT_RULES]] — 组件规范
