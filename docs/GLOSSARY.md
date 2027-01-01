# 术语表

> 统一项目文档中的高频术语。定义是导航用的短解释；完整契约见链接正文。

## 产品与人员

| 术语 | 含义 |
|---|---|
| MemoGrad / 22408AI | 本项目：考研刷题、错题、复习、公式与题库治理系统 |
| 学习者 / 普通用户 | 使用小程序或用户 Web 的学习账号；学习数据所有者是 `users.id` |
| Admin / 管理员 | 使用独立用户名/密码、Admin JWT、RBAC 与审计的后台身份域 |
| Admin 后台 | `admin-frontend/` 中 `(admin)` 路由下的管理工作区 |
| 用户 Web | 与 Admin 共用 `admin-frontend/` 源码、按部署拆分的普通用户 Web 入口 |

## 身份与安全

| 术语 | 含义 |
|---|---|
| `users.id` | 学习数据的唯一所有者标识 |
| `user_auth_identities` | 普通用户登录身份表，唯一键 `provider + namespace + subject` |
| provider | 身份提供方：微信、本站邮箱、GitHub、账号密码等 |
| `users.openid` | 微信 openid 的迁移兼容字段，不再是唯一身份来源 |
| `user_password_credentials` | 普通用户可选账号密码凭据表 |
| Admin JWT | 管理员访问令牌，与普通用户 JWT 隔离 |
| refresh token | HttpOnly Cookie 中的刷新令牌；轮换和失效由服务端控制 |
| step-up | 修改敏感身份/安全设置前的一次性验证 |
| 账号统一 | 用户主动、双方验证后迁移安全且不冲突的数据；禁止自动合并/覆盖 |
| 小程序确认 | 管理员关联小程序学习账号时，由小程序端明确同意的流程；不签发 Admin JWT |

## API 与数据

| 术语 | 含义 |
|---|---|
| Public API | 普通用户/小程序/用户 Web 的 API，前缀 `/api/v1` |
| Admin API | 管理后台 API，前缀 `/api/admin/v1` |
| 内部 OCR worker API | OCR daemon 使用的内部接口，前缀 `/api/internal/ocr-worker` |
| `question_imports` | 导入暂存/审核记录；所有 AI/OCR 导入的人工确认边界 |
| `import_pipelines` / chunks | 持久化导入管线与分块状态 |
| `sync_uuid` | 跨环境同步记录的稳定标识；禁止用 numeric id 直接改生产 |
| Alembic head | 当前迁移链的最新 revision；2026-12-28 核验为 `v38_notification_channels` |
| 物理表 | 数据库中实际存在的表；与 ORM `__tablename__` 计数不能直接等同 |
| `knowledge_points` | 科目归属的权威知识点来源 |
| `question_versions` | 题目版本历史；审核/发布围绕版本记录 |

## 学习闭环

| 术语 | 含义 |
|---|---|
| 刷题 / practice | 随机、顺序、智能、知识点专项或错题重练的作答流程 |
| `practice_sessions` | 一次完整练习会话 |
| `practice_records` | 单题作答记录 |
| 错题本 | `wrong_questions` 及诊断/掌握/重练能力 |
| SM-2 (`sm2_v1`) | 存量排期使用的间隔复习调度算法；质量 0–5、EF 下限 1.3、早期 1/6 天间隔；新错题默认改用 `retention_v2` |
| `retention_v2` | 新错题排期的默认间隔策略：连续答对 1/2/4 天后转入适应性低频维护（最长 90 天），见 [复习算法](architecture/REVIEW_ALGORITHM.md) |
| Leitner | 练习选题使用的分箱机制；不要与 SM-2 复习调度混写 |
| `ReviewSchedule` | 复习调度参数权威表 |
| 错题 AI 洞察 v2 | `/api/v1/stats/ai-diagnosis` 的当前版本，60 天证据窗口、LLM + 规则降级 |
| 408 考试 | 有 canonical 科目树和选择题考试域的产品范围 |
| 番茄钟 | 学习计时、暂停、统计；只计入已结束会话 |

## 导入与 AI

| 术语 | 含义 |
|---|---|
| OCR | 从图片/PDF 提取文本；项目不承诺手写识别 |
| PaddleOCR-VL | OCR 识别层；不是 LLM 纠错层 |
| OCR 纠错链 | `PaddleOCR-VL → OpenAI-compatible LLM → rule fallback` |
| 质量门禁 | 对 OCR/AI 候选的结构、内容和安全校验；不能绕过 |
| 人工确认 | 导入进入正式题库前的必经过渡；无纯 AI 自动入库 |
| `admin_ai_model_configs` | 加密保存 AI 模型 key/base/model 的配置表；软删除 |
| `AI_CONFIG_ENCRYPT_KEY` | 生产解密 AI 配置的密钥；不得写入文档/日志 |
| RAG | 检索增强；当前有 `/api/v1/rag` 条件路由与向量/代码检索能力 |
| 通知通道 | `station` 仅站内、`email` 仅邮件、`both` 站内与邮件同时发送；邮件受独立开关和 SMTP 配置约束 |

## 客户端与 UI

| 术语 | 含义 |
|---|---|
| 主包 / 分包 | 微信小程序包边界；主包保持登录/首页，功能在分包 |
| 渲染不变性 | 题干/选项在普通文本、LaTeX、图片、CODE 等路径下保持内容与布局稳定 |
| Design Token | `tokens.wxss` / `globals.css` 中的颜色、间距、字体、圆角变量 |
| `/welcome` | 用户 Web 的四幕 Three.js / Theatre.js 产品官网入口，包含触屏巡游和奶蛙彩蛋 |
| MOC | Map of Content，主题导航页；只链接，不复制正文 |
| canonical 文档 | 某事实的唯一正文；不是“永远正确”，需按日期和代码复核 |
| 单节点 K3s | 当前生产运行形态；内置 SQLite 只作 Kubernetes datastore，业务数据库仍是 PostgreSQL |

## 文档治理

| 术语 | 含义 |
|---|---|
| `CURRENT_STATE` | 2026-12-28 核验的当前实现快照，用来替代从旧索引/历史文档拼凑现状 |
| `reference` | 稳定参考，允许较早，但改代码前须复核 |
| `historical` | 日期快照，不追改历史事实 |
| `proposed` | 计划/方案，尚未实现 |
| `frozen` | 审计/验收材料，只读保留 |
| `stub` | 兼容入口，只指向正文 |
| `_meta/catalog.*` | 自动生成的全量目录与检索元数据 |
| 研究资料断链 | 第三方 HIG 等研究副本的缺失图片/页面，不计入项目导航门禁 |
