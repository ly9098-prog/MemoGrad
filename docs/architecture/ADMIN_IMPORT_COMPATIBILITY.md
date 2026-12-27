# Admin 导入审核与任务兼容基线

2026-10-30，§326，ADM-02，L2。有限范围为七个现有页面及31个静态消费契约；另12个已注册但无当前浏览器静态消费形状的接口保留。一次独立只读审查无P0–P3遗留，结构评估 RETAIN；本轮业务运行时保持。独立复验新增前端19项、两后端文件24项通过。完整调用位置和后端handler见[Admin消费者映射](ADMIN_CONSUMER_MAP.md)，本轮命令/输入基线及例外见[结果清单](refactor-results/admin-import-retention-2026-10-30.json)。

## 有限职责与停止条件

| 页面 | 既有权威职责及处置 |
| --- | --- |
| `/imports/batch-image`（批量图片） | 一个批次一次multipart上传；同一owner管理SSE去重、首轮状态同步、2500ms轮询、重置/卸载清理；纯统计/去重已有独立函数，保留 |
| `/imports/tasks`（任务上传） | CSV专用诊断与普通pipeline上传分流；任务状态/质量导航保留，页面只装配参数与展示 |
| `/imports/text-import`（文本导入） | 解析、暂存编辑、有效题目导入；LaTeX和结构校验使用已有纯工具，不提前发布正式题库 |
| `/imports/history`（历史批次） | 列表/详情读模型与显式发布/删除mutation保留 |
| `/imports/maintenance`（维护） | 告警投影及dry-run/确认后清理交互保留；本轮仅请求替身，未清理真实工件 |
| `/imports/questions`（题目列表） | review-queue与完整详情查询范围、只读展示保留 |
| `/imports/review`（导入审核） | query/filter/drawer/session/action/answer/complete/image hooks、reducer和展示组件已有职责，1018行页面组合不单独触发拆分 |

现有117个前端模块中72个是非测试源文件。后端继续由API持有RBAC、错误/响应及commit/rollback/幂等协议，admin_import_service持有审核、风险/视觉阻断、KP/来源和条目状态；发布、答案补录、上传准入、管线与批量图片执行复用各自既有owner。OCR执行/恢复和共享worker/队列的剩余结构范围仍归OCR-02/03、SHR-01/02，本条不提前关闭这些条目。

## 请求、状态与契约证据

- 新增19项契约调用六个真实页面函数，以隔离的state/ref/query/mutation/request/SSE端口和假时钟执行原闭包。批量图片覆盖单次上传、并发界限、终态清理、SSE去重/出错同步、watchdog、重置/卸载及一次总结失效；其余覆盖CSV/PDF、有效文本导入、历史发布/删除、维护dry-run和URL筛选。导入审核已有hook/reducer/组件契约随全套Vitest运行。
- 端口替身不挂载DOM，不模拟React调度；只有指定资源清理与总结effect被显式执行，不能据此声称所有effect、浏览器或原生fetch均已验证。初次加载因AuthStore隔离不完整失败（0用例），补齐mock后19项通过，业务未改。
- 管理端最终144文件1788项通过，其中本域46文件412项；typecheck通过、lint0错误/138警告，无运行时/构建配置变化未跑build。
- 后端首轮14文件168通过/1失败/9xfail；失败是共享SSE计数器已被前组累加，初始值测试误依赖进程顺序。仅把初始值断言改为独立执行模块定义；原live dict、共享引用和累计值保持。原顺序复跑169通过/9xfail/1既有warning；再补低风险计数刻画后，两份改动测试最终24通过。不能把这些结果写成一次170项完整组合运行。
- 1116运行时路径保持。§323固定CI473文件8155项按2244未变输入、两份不在固定命令内的测试窄复验复用；§321OpenAPI334快照同理复用，并非本轮新跑完整CI/冷schema。相同哈希字典只引用已提交的§325结果、selector及摘要，例外逐项写明。

## 已确认的既有缺陷 ADM-08

`approve_low_risk_questions` 在后项发布抛异常时，会扣减此前成功项的affected_count。真实服务入口刻画：第一项匹配已有正式题并置published/question_id31，第二项RuntimeError后回到pending；最终却返回affected_count0、skipped_count1。风险判定和publisher使用替身，未证明真实PG事务；此处确认的是原函数的计数逻辑。

2026-10-31 已修复计数：删除异常分支中的 `affected -= 1`，已成功项不再被后项异常扣减。`test_admin_import_service.py` 将上述刻画改为期望 `affected_count=1/skipped_count=1`，并新增 4 组顺序用例（全成功、异常在前后、成功后接 failed 返回与异常、异常后接 duplicate），旧代码上共 3 例失败（改期望的刻画用例加 2 组顺序用例；全成功与「异常在前」两组本就通过，只作为边界）。失败/异常项仍回到 pending、清空审核人与时间，状态码和响应结构不变。

事务边界未改：单项异常在函数内被吞掉，函数正常返回，`admin_imports.py` 端点仅在 `ValueError` 时回滚，其余无条件提交。因此 `publish_single_question` 中途异常留在会话里的部分写入（已 add/flush 的 Question 等）会随本次提交一并落库；修复前即如此，不是回归。本次未引入 savepoint，也未用真实 PG 验证，归 ENV-02..05。

## 最终环境验收补充

批量图片本地条件刻画：请求端口即使收到abort仍成功交付旧响应时，重置并启动job-2后，按相同seq会写入job-1的状态和题数。真实API客户端传递AbortSignal给fetch，但页面在await后不复核批次；当前证据不能证明原生fetch/body取消会产生这种交付时序，故不将此当作已确认线上缺陷。ENV-02必须记录真实重置/新任务与响应、取消、SSE/轮询的时序，再决定是否需要单独修复。

真实Admin会话/RBAC、PG锁与并发、Redis/SSE/worker、外部AI/OCR、存储和清理均未验收；旧batch-answer两个CLI脚本也未执行，不将服务替身视为端到端验收。全部结构工作处置后再按ENV表验收，生产最后且另行授权。

## 2026-11-18 补充：上传会话与文本逐题重试

本节记录当前三页的增量实现；上文关于页面卸载清理的描述保留为 2026-10-30 历史基线。现行 OCR 会话入口是 `components/layout/ocr-import-session-provider.tsx`，挂载于登录后的 `AdminShell`。`lib/imports/ocr-import-session.ts` 装配 pipeline 与 batch 的协议；`import-run.ts` 持有上传、取消、重置与运行状态；`watch-import-status.ts` 负责 SSE、状态同步、轮询补偿及清理。页面订阅状态并呈现输入和结果，不各自持有第二份上传或 SSE owner。

- `/imports/tasks` 保留 CSV 专用诊断与普通 pipeline 上传分流；`/imports/batch-image` 保留一个批次一次 multipart 上传。上传、排队和识别时进行站内导航再返回，仍使用原文件、参数及任务快照，不自动重复提交。
- 取消上传中止客户端传输并回到可编辑草稿，保留所选文件；后续迟到的 acknowledgement 通过当前请求身份与取消信号守卫丢弃。它不是服务端 OCR 终止接口；请求已受理后的服务端状态仍以服务端任务为准。
- 页面切换不会 dispose 会话；provider 卸载才清理会话持有的传输、订阅和轮询。文件、对象 URL 与运行状态属于当前内存会话，未实现刷新／重开浏览器后的持久恢复。
- `/imports/text-import` 仍只解析并写入人工审核暂存区。解析请求固定原文及修订号，原文改变和卸载会取消旧请求，旧响应不能替换新输入。暂存请求固定本次有效题列表，进行中阻止重复请求及改写输入。
- 后端 `import-text` 响应的 `items[].block_index` 是请求数组中的下标；前端通过本次请求的 `questions[index].block_index` 映射回原始解析编号。原始编号不因无效题过滤、删除或分次提交而重排；成功／重复的原始块记录在 `acceptedBlocks`，后续仅提交有效且未处理的题。失败原因保留在对应题目旁，重试不会重新暂存成功项；重复项标记“重复已跳过”，不计为新创建暂存项。

本轮浏览器使用合成 API 响应，验证上传取消、迟到响应拒绝、上传与处理时切页、批量单次上传及终态补偿，以及文本解析竞争和逐题重试。它不证明真实网络取消后服务端未创建任务，也不替代真实会话、Redis／worker、外部 OCR 或数据库事务验收。测试数量、源码审查与证据路径见 [迁移记录 §31](../ui-refactor/migration-report.md#31-三页导入审查修复与连续工作区2026-11-18)。

## 2026-11-18 补充：失败重传、内容查看与历史读模型

`import-run.ts` 新增可选 retry 入口，受理前保留原快照和文件。pipeline 重传使用 `/pipelines/{id}/resume`；batch 按稳定的 `image_import_id` 定位原文件，每次仅调用一个失败条目的 `/batch-image/items/{id}/retry`，不重新上传成功项。请求迟到守卫、即时防重入及订阅 owner 继续复用。恢复请求取消只停止本次传输，保留旧失败快照供再次操作。

后端由 `import_recovery_service.py` 负责原文件校验、恢复输入及管线重新入队，`batch_image_recovery_service.py` 负责失败单图；API 只装配参数、权限和公开错误码。原上下文由 `import_recovery_context.py` 保存，不含模型凭据；上下文过期且无有效旧队列 payload 时，明确拒绝恢复并引导新建，不能推断科目或识别参数。恢复沿用 durable queue、既有 worker 及 fencing，不另设后台 executor。状态冲突拒绝，入队失败恢复可重试状态。

历史 API 原本已有列表、详情、发布与删除；本轮补齐精确 `batch_id` 筛选、详情分页元数据，以及 `admin_import_history_service.py` 的管线／批量任务联合读模型。任务历史包含失败与零题记录，使用真实批次关联，不从任务编号推导批次。前端历史分题目批次与处理任务，URL 保存筛选、分页及已查看批次，300ms 防抖搜索；来源返回采用白名单。

任务与批量页新增分页题目 Dialog（题干、普通／多空选项、答案、解析）和本地图片缩放预览；对象 URL 由各自组件清理，关闭恢复原按钮焦点。生成完成不自动切换质量报告，批量缩略图 key 不随上传受理改变。状态刷新保留内容；手动从历史恢复时先清理其他空闲会话，避免将旧任务快照关联到新目标。

浏览器模拟验证、服务测试与实际合成 OCR 探测分别记录于 [迁移记录 §32](../ui-refactor/migration-report.md#32-导入恢复内容查看与历史重构2026-11-18)，不将它们合称真实数据库／队列／外部模型端到端验收。站内内存会话与 F5 后从历史选择原文件恢复是两种使用路径，后者不承诺自动保存本地 File。

---

## 2026-11-18 补充：并发幂等、OCR 文本下载与 worker 重入

批量上传由数据库 request_id 唯一索引仲裁并发，保存不含凭据的提交指纹；同键异参返回 409，重复响应回放原任务真实状态和数量。尚无 owner 的 queued 新任务使用原 task_id 幂等补投，覆盖生产者落库后中断／丢失入队回执；已运行与终态不重跑。具体参数和历史兼容边界见 [Admin API §3.8](../admin/ADMIN_API_SPEC.md#38-导入管理-imports)。

回执不确定时不再覆盖 queued owner 或恢复旧 owner；两类手动恢复也保留本次已领取身份。批处理由已取得 DB fence 的 worker 传入 task_id／owner／generation，重入时只把中断 processing 恢复 pending，保留 succeeded 及其审核批次；后续只执行 pending。批量状态、item、未完成收尾与合并提交复用现有 fencing ContextVar 检查，旧 owner 被拒绝。未把共享队列永久故障自动对账或完整生产多 worker 验收标记为完成。

新增两个只读 OCR 文本下载接口，直接读取既有批量 DB 缓存，显式标记缺失条目并限制体积。管理端页面结构、会话 owner、客户端取消含义及人工审核／发布边界均继续沿用已有实现。迁移、reviewer 发现与验证证据见 [功能补齐记录](../ocr/FEATURE_COMPLETION_2026-11-18.md)。

## 相关链接

- [[docs/architecture/SYSTEM_ARCHITECTURE.md|SYSTEM_ARCHITECTURE]] — 系统架构
- [[docs/architecture/PRODUCTION_ARCH.md|PRODUCTION_ARCH]] — 生产架构
- [[docs/architecture/API_ROUTER_STRUCTURE.md|API_ROUTER_STRUCTURE]] — 路由结构
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/architecture/OCR_FLOW.md|OCR_FLOW]] — OCR 导入流程
