# API Specification

> **Status:** Active · **Last verified:** 2026-12-28
>
> **Source of truth:** 代码与运行时 OpenAPI 是最终依据；本页与分区文档用于导航和契约说明，若与实际实现不一致，以代码和运行时 OpenAPI 为准。
>
> **Scope:** 本索引覆盖用户端 `/api/v1` 的认证与用户、题库、练习、错题、复习、答题行为、AI、统计看板、知识点、题库导入、代码 RAG、通知、番茄钟、408 考试、公式与速记卡、游客体验、408 智能学习中心的掌握度与健康检查。普通用户认证身份包括微信、已验证邮箱、GitHub 与可选账号密码（provider `password`）；管理端 `/api/admin/v1` 不在本目录展开，见 `docs/admin/ADMIN_API_SPEC.md`。通知的完整字段与发送/撤回/邮件投递语义见 [通知中心](notifications.md)。历史更新原因及“未部署/未验证”说明随正文保留在各分区，不在此处改写。

## 分区文件

| 文件 | 内容 |
|------|------|
| [00-conventions.md](api/00-conventions.md) | 标题、更新记录、认证方式、通用响应格式、错误码与通用安全说明。 |
| [01-auth-users.md](api/01-auth-users.md) | 微信/邮箱/GitHub/账号密码登录、身份管理、普通用户只读浏览边界与 `/users/me`。 |
| [02-questions-practice.md](api/02-questions-practice.md) | 题库查询与创建、随机题、题目详情、练习发题/提交/统计/记录。 |
| [03-wrong-review.md](api/03-wrong-review.md) | 错题列表、任务流、统计、诊断与批量操作，以及今日复习/批改/历史/掌握状态。 |
| [04-behavior-ai-stats.md](api/04-behavior-ai-stats.md) | 答题行为、错题 AI 分析、408 AI 老师、学习建议/讲解/推荐/报告/错因，统计看板（含 `GET /stats/ai-diagnosis`）。 |
| [05-knowledge-import-rag.md](api/05-knowledge-import-rag.md) | 知识点查询/创建/删除、题库导入管线与批次、代码 RAG 检索与上下文。 |
| [06-pomodoro-exam-formula-guest.md](api/06-pomodoro-exam-formula-guest.md) | 番茄钟、408 考试、公式与速记卡、游客体验、[408 智能学习中心的掌握度](api/06-pomodoro-exam-formula-guest.md#408-智能学习中心的掌握度)、健康检查与相关链接。 |
| [notifications.md](notifications.md) | 站内通知、已读/未读、邮件与双通道发送及 Admin 通知管理契约。 |

## 端点领域索引

| 领域 | 主要端点/内容 | 文件 |
|------|---------------|------|
| 通用约定 | Header 认证、通用分页响应、错误对象与通用安全边界 | [00-conventions.md](api/00-conventions.md) |
| 认证与用户 | `/auth/*`、`/users/me`、`/users/me/identities/*` | [01-auth-users.md](api/01-auth-users.md) |
| 题库 | `/questions*` | [02-questions-practice.md](api/02-questions-practice.md) |
| 练习 | `/practice/*` | [02-questions-practice.md](api/02-questions-practice.md) |
| 错题本 | `/wrong-questions/*` | [03-wrong-review.md](api/03-wrong-review.md) |
| 复习 | `/review/*` | [03-wrong-review.md](api/03-wrong-review.md) |
| 答题行为 | `/behavior/*` | [04-behavior-ai-stats.md](api/04-behavior-ai-stats.md) |
| AI | `/ai/*` | [04-behavior-ai-stats.md](api/04-behavior-ai-stats.md) |
| 统计看板 | `/stats/*`（含 `GET /stats/ai-diagnosis`） | [04-behavior-ai-stats.md](api/04-behavior-ai-stats.md) |
| 知识点 | `/knowledge-points*` | [05-knowledge-import-rag.md](api/05-knowledge-import-rag.md) |
| 知识地图 | `/knowledge-map/*` | [05-knowledge-import-rag.md](api/05-knowledge-import-rag.md) |
| 题库导入 | `/import/*` | [05-knowledge-import-rag.md](api/05-knowledge-import-rag.md) |
| 代码 RAG | `/rag/*` | [05-knowledge-import-rag.md](api/05-knowledge-import-rag.md) |
| 通知 | `/notifications/*` | [notifications.md](notifications.md) |
| 番茄钟 | `/pomodoro/*` | [06-pomodoro-exam-formula-guest.md](api/06-pomodoro-exam-formula-guest.md) |
| 408 考试 | `/exams/*` | [06-pomodoro-exam-formula-guest.md](api/06-pomodoro-exam-formula-guest.md) |
| 公式与速记卡 | `/formulas/*` | [06-pomodoro-exam-formula-guest.md](api/06-pomodoro-exam-formula-guest.md) |
| 游客体验 | `/guest/practice/*` | [06-pomodoro-exam-formula-guest.md](api/06-pomodoro-exam-formula-guest.md) |
| 408 智能学习中心 | `/study-hub/overview` 的 `subject_mastery` | [06-pomodoro-exam-formula-guest.md](api/06-pomodoro-exam-formula-guest.md#408-智能学习中心的掌握度) |
| 健康检查 | `/health` | [06-pomodoro-exam-formula-guest.md](api/06-pomodoro-exam-formula-guest.md) |
| 相关链接 | `docs/INDEX.md`、系统架构与术语说明 | [06-pomodoro-exam-formula-guest.md](api/06-pomodoro-exam-formula-guest.md) |

## 维护规则

- 新增或修改端点时，先核对代码与运行时 OpenAPI，再更新所属分区；共享认证、分页响应或错误码变化同时更新 `00-conventions.md`。
- 本索引只维护状态、范围、导航和领域映射，不复制分区正文；分区保留详细契约、历史日期及未部署/未验证说明。
- 移动或重命名分区、章节时，同步更新本索引、各分区 `../API_SPEC.md` backlink 与引用锚点。
- 管理端 API 正文统一维护在 `docs/admin/ADMIN_API_SPEC.md`，不要在本目录新增平行正文。
