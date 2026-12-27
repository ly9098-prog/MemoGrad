# 小程序现有安全审查问题修复记录（2026-11-19）

状态：本批源码修复和相关隔离回归已完成；用户追加授权后，本地 SQLite 已迁移到 v21，134个安全修复路径已提交至 main：`2a3025a4d1b6bb1b675ed4bafde794287138fc80`。23个无关并行路径已逐字核对并保留；未推送、未部署或操作生产。剩余候选和环境验证见后文。

用户已要求停止继续扩面审计。本记录只跟踪既有清单的修复，不构成完整安全审计或生产验收。原审计 `run-2` 已标记为 `incomplete / user_stopped_audit_for_remediation`；原候选的 `needs_validation` 不因本记录自动升级为已确认漏洞。

## 已实施的源码修复

| 边界 | 当前行为 | 主要实现 |
| --- | --- | --- |
| 同秒退出与刷新竞态 | 退出标记原子递增；刷新使用已校验的会话代际签发，不能采纳随后退出产生的新代际 | `core/security.py`、`core/cache.py`、`api/v1/auth.py` |
| 小程序发布地址 | 仅开发者工具的 develop 环境允许显式使用本地地址；trial/release 固定使用 HTTPS | `miniprogram/config.js` |
| 本地账号隔离 | 会话清除包含实际游客快照、公式阅读序列、番茄钟映射与预览文件；预览缓存绑定账号/会话，异步完成后再次核对身份 | `miniprogram/utils/{auth,api-auth,storage-core,preview-temp-files}.js`、导出记录页 |
| 题目审批与版本 | 学生浏览、错题读写响应、复习发题和判分、学习报告及 AI 输入遵守 active/approved；失败评分不返回答案，历史作答不能授权读取新草稿答案 | `question_service.py`、`question_revision_service.py`、`wrong_book_queries.py`、`review_scheduler.py`、`ai_learning_service.py` |
| 进行中考试答案 | 历史练习、错题、复习和已完成的另一考试尝试不能绕过该用户进行中考试的答案门禁 | `ai_teacher_408_service.py`、`api/v1/questions.py`、复习/错题投影 |
| App 操作权限 | AI 草稿生成要求 `import:write`；共享知识标签写入要求对应知识权限；普通题目写权限不能直接发布已审核题目 | `api/v1/{ai_import,knowledge_points,questions}.py` |
| AI 用户配额 | 付费入口先按输入估算与输出上限预留日/月额度；统计诊断、Dashboard、错因诊断、草稿生成和请求内 embedding 纳入计量。Redis Lua 原子准入，缓存不可用时拒绝付费调用 | `ai_learning_service.py`、`core/cache.py`、各调用服务 |
| 配额结算竞态 | 额度账本保留已结算用量，只退回未使用部分；较旧的 SQL 用量快照不能重新使用已经消耗的额度；结算保留周期 TTL | `core/cache.py`、`settle_token_reservation()` |
| embedding 失败计费 | 数据库写入失败或向量响应无效时保留预留，因为提供商可能已经计费；仅明确未调用的分支释放 | `vector_retrieval_service.py` |
| AI 反馈与预热输入 | 反馈 detail 至多 2000 字符，每用户每分钟至多 20 次；预热至多 50 个正整数 ID，重复 ID 只处理一次 | `schemas/ai.py`、`api/v1/ai.py` |
| 查询输入上限 | 公式搜索 q 至多 200 字符，tags 至多 1024 字符/20 项；题目和公式的 exclude_ids 至多 4096 字符/200 项；练习 knowledge_point 至多 2048 字符/20 项。超限返回 422，CSV 校验在资源 SQL 前执行 | `api/v1/query_limits.py`、相关路由及公式服务 ports |
| 错题任务流开销 | SQL 汇总完整错题本、统计各组数量，各组只选取 preview_size 个 ID，再批量加载有限预览；保留分组优先级、非互斥摘要及日期/科目过滤 | `wrong_question_service.py` |
| 账号注销后的写回 | 个人资料、学习计划、学习写入、AI 建议和导出发布等路径在关键提交点重查/锁定账号；清理任务使用同一用户行锁 | 相关 services、`account_erasure_service.py` |
| 注销派生数据与任务 | 清理创建者名下的导入/OCR 记录、关联审核记录、staging 对象、恢复缓存和有归属的 outbox/队列 payload；worker 拒绝失效账号，丢失 durable payload 后停止旧执行 | `account_erasure_service.py`、`staging_storage.py`、`outbox_service.py`、worker |
| worker AI 用户身份 | durable 任务恢复 App 用户 ID 到日志/运行上下文，使现有每用户 AI 调用限制可以识别请求者；Admin 身份不转换为 App 身份 | `task_owner.py`、`worker_claimed_execution.py` |
| 导出容量 | 锁定稳定的用户行后再检查活动任务数并创建/再导出，避免零任务时锁不到对象 | `export/api_creation.py`、`export/api_regeneration.py` |
| 头像并发与回退清理 | 上传完成后锁定并重读用户行，再发布新 URL、清理实际旧对象；失败补偿删除新对象。明确的本地回退 URL 可独立清理，远端结果未知的稳定 key 保留失败状态 | `user_service.py`、`storage_backend.py` |
| 隐私与保留期限 | Sentry 关闭默认 PII 并清洗事件/面包屑；本地缓存主动清理过期项；长期不活跃匿名化排除封禁账号 | `core/sentry.py`、`utils/sentry_utils.py`、`core/cache.py`、账号清理服务 |
| 测试异常隔离 | `APP_ENV` 为 development/dev/local/test/testing 时不初始化 Sentry，即使本地 `.env` 残留 DSN；staging/production 采样不变 | `core/sentry.py`、`test_sentry_redaction.py` |
| 远端图片慢响应 | 正文读取循环使用同一绝对截止时间，每次读取前检查剩余时间，阻止持续小块响应无限延长下载 | `safe_remote_fetch.py` |
| 图片/PDF 分配前准入 | 图片先检查宽高与像素预算，再 decode/verify；PDF 在 native pixmap 分配前估算像素和解码内存，异常尺寸失败关闭 | `import_pipeline_service.py`、`pdf_renderer_service.py` |
| 导出 WebSocket 背压 | 单次 send/close 各有 1 秒超时；同用户至多 5 个 socket 并发发送，超时连接移除并关闭；pong 回复最短间隔 5 秒 | `export/push_service.py` |

上表记录源码控制已加入，不表示真实 PostgreSQL 并发、Redis 故障切换、COS、微信运行时或生产资产策略已验收。AI 输入 token 仍使用估算；不同提供商对图片、隐藏推理和 tokenizer 的计费需结合实际配置验证，不能把本地预留测试解释为任意提供商的绝对费用上界。WebSocket 超时验证覆盖可取消的异步传输；不代表整个订阅器在任意用户数量下具有同一总延迟上限。

## 数据库迁移前提

`TaskOutbox.owner_user_id` 为新增可空归属字段，并有索引。迁移文件为 `backend/alembic/versions/v21_task_outbox_owner.py`，包含从既有 payload 回填可识别 App 归属的逻辑。回填同时兼容 SQLite 的 JSON 文本与 PostgreSQL 返回的 JSON mapping；支持 owner_user_id、user_id、created_by 及 answer_projection 的 practice record 回查，排除 Admin 身份、bool/非整数和超出整数范围的值。

2026-11-19 用户明确授权本地迁移后，已对 `backend/postgraduate.db` 执行 **v19 → v20 → v21**。迁移前无重复 request_id；先使用 SQLite backup API 生成一致性备份并检查通过，再在无外部网络、只读源码/依赖的隔离进程中，仅绑定授权本地数据库执行 Alembic。迁移后 quick_check=ok，v20/v21 新字段与索引均已确认；302 条 outbox 中 79 条回填用户归属，223 条保持空归属，原 outbox/import 业务字段和相关表记录数保持一致，WAL 模式已恢复。

备份：`<backup-dir>/postgraduate-before-v19.db`（90,755,072 bytes）；同目录 `migration-result.json` 保留验收结果，运行日志 `/var/tmp/pa-sec-local-migration.log`。生产尚未迁移；发布含该模型的代码前仍须单独授权生产迁移。

## 验证记录

最终后端回归分成以下六组；程序已核对 49 个文件在组间没有重复，共 **725 passed**。早期失败/中间日志不计入该结果。

| 组别 | 结果 | 日志 |
| --- | --- | --- |
| 认证、注销、App 写权限、答案与导出请求 | 111 passed | `/var/tmp/pa-sec-auth-erasure-final.log` |
| AI 配额结算、统计计量与降级、相关架构门禁 | 160 passed | `/var/tmp/pa-sec-ai-stats-final.log` |
| worker 任务身份与学习计划 | 103 passed | `/var/tmp/pa-sec-worker-plan-final.log` |
| 查询上限、公式协议适配、图片/PDF 准入 | 104 passed | `/var/tmp/pa-sec-query-render-final.log` |
| 错题任务流、请求/投影、日期与批量操作 | 146 passed | `/var/tmp/pa-sec-wrongbook-final.log` |
| 存储与 staging 清理、worker 失效账号、缓存期限、脱敏、下载截止时间、WebSocket | 101 passed | `/var/tmp/pa-sec-lifecycle-final.log` |

- 小程序配置、认证、存储、跨会话预览、番茄钟映射定向组：**58 passed**，日志 `/var/tmp/pa-sec-mini-final.log`。
- 新配额回归先复现旧实现的两项失败；修复后验证旧 SQL 快照被拒绝、结算退款不过量、SQL 与账本不重复计费、TTL 保持及私有 Unix socket 上真实 Redis Lua 的行为，未连接已有 Redis。
- 错题任务流新增真实 SQLite 回归：600 条有效错题完整统计，只投影 10 条预览；另排除停用题目、未审核题目、其他用户和已移出错题本的记录。
- `compileall app alembic/versions`、项目约定 Ruff 和 `git diff --check` 通过。114 个本轮涉及的已修改/新增 Python 模块与测试没有非 F401 诊断；保留的 F401 均与 HEAD 既有诊断一致，兼容 facade 的 live ports 导入未删除。
- 12 个新增后端回归文件已加入 `.github/workflows/ci.yml` 固定清单；小程序会话清理和预览边界脚本已加入 reliability workflow。
- 本地迁移追加验证：迁移/注销/worker 归属组 **23 passed**，含新迁移 4 项回归、v20 迁移 2 项及相关注销/任务测试；该组与前述 725 项有重叠，不相加。覆盖 JSON 文本回填、原生 mapping、Admin/bool/非法 ID 排除、历史字段保留和合成库降级回环。日志 `/var/tmp/pa-sec-migration-regression.log`。
- 另行尝试的完整 `tests/export/test_export_phase3.py` 有 **15 项 OMML 测试失败**；隔离最小检查确认本地缺少可选依赖 `latex2mathml`（`backend/pyproject.toml` 的 docx extra）。未安装依赖或改动无关转换实现，不宣称完整导出验收通过；WebSocket 本轮 5 项回归通过。

最终组的警告为现有 Starlette TestClient/httpx 弃用提示。未执行 PostgreSQL/COS/微信真机或付费模型验收。

运行控制：外部网络隔离、空环境允许列表、只读源码/依赖挂载、在私有 tmpfs 的一次性源码副本执行；内存 6 GiB、进程上限 512、CPU 180 秒、墙钟 210 秒、单文件 64 MiB、可写空间 1 GiB。仅使用合成用户/测试凭据。脚本保留在 `/var/tmp/pa-security-verify.py`，日志位于 `/var/tmp/pa-sec-*.log`。测试期间未调用付费模型、真实微信接口或真实对象存储。

## 保留的候选与环境验证缺口

以下内容没有列为已完成修复，不赋予漏洞严重等级：

- 公开头像、题图和公式图 URL 在下架、删除、预览过期后的实际可达性：需确认对象存储/CDN/静态路由生命周期；本次头像补偿删除不能替代访问撤销策略。
- PDF native 渲染及导出文档生成线程在外层协程取消后的终止：远端读取 deadline 只约束下载部分，不能证明全部同步渲染工作已退出。
- 导入 reservation 的跨进程移交/释放、恢复任务准入、容量拒绝前记录持久化和成功上传临时文件清理：原候选保留，尚未完成对应状态机修复与跨进程验收。
- PaddleOCR-VL 的真实计量及 AI 队列的每用户活动任务公平性：worker 身份恢复、反馈限流和预热数组上限并未建立这两项完整控制。
- PostgreSQL `FOR UPDATE` 的真实并发顺序、PostgreSQL 迁移回填、Redis 多 worker/故障恢复、COS 删除重试和微信模拟器/真机验证尚未执行；本地 SQLite 回填已按上文验收。

后续操作应直接依据这份有限清单，不再启动新的覆盖扩面审计。生产变更继续单独授权。

## 核实参考

- [Redis：脚本执行的原子性](https://redis.io/docs/latest/develop/programmability/eval-intro/)：已核实 Lua 的条件检查和多 key 更新在单次脚本执行内保持原子；这不等于 SQL 与 Redis 组成跨系统事务。
