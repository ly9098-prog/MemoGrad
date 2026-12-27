# OCR 常规能力补齐与代码审查

日期：2026-11-18，2026-11-19 完成收尾。用户追加授权：参考高星项目补齐应有功能，调用 `code-reviewer`，修复问题。范围仍为 `/imports/tasks`、`/imports/batch-image` 的后端 OCR。本轮本地实现、指定审查及可执行修复已完成；代码未提交，不执行生产操作。

## 功能核对与实施计划（代码修改前）

已有的断点恢复、失败图片重传、OCR 缓存、质量报告、SSE/轮询补偿、人工审核继续复用。通用任务域已有队列取消 API，本轮不建立另一套任务控制协议。

| 对照能力 | 已核实的现状 | 本轮决定 |
| --- | --- | --- |
| Docling/MinerU 异步任务：明确的任务标识与终态 | 批量上传先查 `request_id` 再写入，无数据库唯一约束；重复响应固定 queued/0 | 增加数据库并发约束、文件/参数指纹冲突检测，重复提交返回真实任务状态与数量 |
| OCRmyPDF sidecar：独立保存/输出 OCR 文本 | 批量图片已在 DB 保存原文与清洗文本，无下载入口 | 提供整个批量任务及单张图片 UTF-8 文本下载；显示缺失文本条目，保留部分失败结果，不再次 OCR/AI |
| Docling/OCRmyPDF 生命周期与取消 | 上轮已修正取消收尾；队列回执丢失语义仍待审查 | `code-reviewer` 独立检查，按真实反例修复，不把不确定回执当作确定拒绝 |

开源星数、许可和上一轮源码证据见 [稳定性审查](STABILITY_REVIEW_2026-11-18.md)。本轮补充联网检索证据：`.firecrawl/ocr-feature-gap-research-20261118.json`、`.firecrawl/ocr-sidecar-research-20261118.json`。OCRmyPDF 的 [sidecar 官方说明](https://ocrmypdf.readthedocs.io/en/latest/cookbook.html#produce-pdf-and-text-file-containing-ocr-text) 明确该文件不一定包含被跳过页；本项目的批量导出同样必须显式标记未缓存条目，不能把部分结果呈现为完整识别。

实施顺序：

1. 增加合成数据的并发幂等/冲突/实际响应测试，先复现现有缺陷。
2. 增加 nullable 指纹字段与 `request_id` 唯一索引迁移；历史重复值先报错停止，不删除或改写历史任务。
3. 增加只读 OCR 文本导出服务与 Admin API，沿用 `import:read`；设置导出体积边界，不暴露暂存路径或凭据。
4. 修复 reviewer 的可验证问题，补充相应故障测试，复审最终实现。
5. 运行受影响 API/服务/队列/OCR/架构测试、Ruff、compileall、迁移定向验证与 diff 检查；同步 CI 和正式文档。

## 已实现的能力

- `batch_image_idempotency.py` 维护标识校验、文件／参数指纹和冲突错误。数据库唯一索引仲裁并发建任务；冲突后先 rollback 再读取胜出的 job，普通单图键与 request_id 使用一致的创建者和输入校验。历史 NULL 指纹不能证明完整输入相同，明确 409，不能把新图片当作旧结果返回。
- 重复响应回放原任务真实状态、图片数和并发。尚未确认交接且无 owner 的 queued 新任务可使用原 task_id 幂等补投；已确认受理、已运行或终态不重复提交。已使用的图片身份冲突为 409，无效／重复／超长标识为 422。
- `batch_image_admission.py` 使用 DB 写锁串行化同一 job 的 enqueue 与补偿，包含 PostgreSQL 行锁与 SQLite 写锁路径。未知回执、异常或取消持久记录 `enqueue_unknown`，确认接收后持久记录 `enqueued`；两类提交期间连续取消都会等待写入完成再传播。曾存在未知回执时，不因后续一次明确拒绝关闭可能已经入队的任务；已确认任务不再因重传的新暂存拒绝失效。没有引入第二套队列或 outbox。
- `batch_image_execution_recovery.py` 在当前 task_id／owner／generation 验证后恢复中断项，只重跑 pending，保留成功图片与审核批次。批量 item／job／失败收尾／merge 的成功、失败、异常与跳过写入都检查已有 worker fencing ContextVar；SQLite 在读取与校验前取得实际写锁，覆盖校验到 commit 之间的接管竞争。
- `batch_ocr_text_export.py` 与薄 API router 提供整批及单张的原始／清洗 OCR 文本下载。读取已缓存文本，解析失败仍可用；部分缺失有占位，按图片序号输出，10 MiB 限额与 `import:read` 权限。范围为批量任务及条目，未新增普通 PDF／独立 pipeline 的导出或前端按钮。
- `v20_batch_upload_idempotency` 增加 nullable 指纹及唯一索引，使用 add column／create index，不重建 SQLite 父表。历史重复值在 schema／数据修改前停止；本地测试包含 upgrade、唯一性、NULL 与 downgrade。没有在业务库或生产库执行迁移。

## 指定代码审查与修复

用户指定的 `code-reviewer` 全程只读审查，未修改工作区；首轮 2 项，第二轮 4 项，第三轮 2 项。意见均按仓库反例或独立 Redis 故障注入验证后修复。

| 问题 | 优先级 | 修复与对应反例 |
| --- | --- | --- |
| 实际已入队，但回执丢失被写成 failed | P1 | 区分未知回执；Lua 已执行后丢响应，再按同键补投，ready 中仍只有一个 task_id |
| 取消后再次分派因 running→running 被拒绝 | P2 | 当前 fence 授权重入，只恢复未完成项，成功审核批次保留 |
| 并发同键补投的一次拒绝关闭另一次正在入队的任务 | P1 | 同一 DB 写锁覆盖 enqueue／补偿；并发 producer 不能同时执行 RPC；未知历史不会被后续拒绝关闭 |
| 旧 owner 的 merge 失败／异常收尾覆盖新结果 | P2 | 所有 merge 写分支锁行并校验 fence；旧流水线返回 failed／抛异常均不能改新 owner 的 completed 结果 |
| 旧式 batch/image 单图键绕过指纹与创建者校验 | P2 | 与 request_id 共用 `duplicate_submission`，跨创建者／异参返回 409 |
| 历史 NULL 指纹错误接受不同图片 | P2 | 返回明确的历史输入无法确认 409，不默默返回旧结果 |
| 已确认入队后，同键重传的暂存拒绝关闭原任务 | P1 | 持久 `enqueued` 并跳过再次投递；真实 Lua 接收后注入 staging touch 异常，原任务仍保留 |
| SQLite 下 merge 校验与 commit 之间可被新 owner 插入 | P2 | 校验前取得 SQLite 实际写锁；暂停旧 commit 时，新 owner 必须等释放后写入，最终新结果胜出 |

## 验证与交付状态

第一版核心／架构 199 passed；OCR 执行／合并／SSE／OpenAPI 扩大组 207 passed；Admin API／纠错／质量门禁组 110 passed、31 skipped。第二轮审查修复后的上传／执行／幂等／合并／SSE 75 passed；其后的功能／迁移／架构组 115 passed。最后两项受理状态／SQLite 写锁修复后，上传／执行／幂等／批量优化／合并／SSE／架构组 106 passed。分组存在重复，不相加为独立用例总数。

指定 `code-reviewer` 最终只读复核确认前述两项反例闭环，本次复核没有新 findings；独立专项 78 passed，包含实际 Lua、隔离 SQLite、确认／未知回执下连续取消、暂存触碰失败与 owner 接管竞争。此前还通过临时 Redis 与丢回复代理复现了队列已接收但响应丢失的情况。复核没有执行真实 PostgreSQL 并发，不能扩大解释为生产验收。

最终静态检查：29 个改动 Python 文件严格 Ruff、全 app Ruff（项目既有 I001/F401/N818 忽略）、compileall 和 `git diff --check` 均通过；6 个新业务模块不超过 300 行且函数不超过 50 行。新增 4 个测试文件在 CI 固定清单中各出现一次，Alembic 单一 head 为 `v20_batch_upload_idempotency`。证据及当前源码 SHA-256 见 [verification.json](evidence/feature-completion-2026-11-18/verification.json)，最后专项日志与静态结果保存在同目录。

31 个跳过项为 `tests/ocr_regression/runner.py` 的真实图片案例，隔离库缺少 PaddleOCR-VL 配置；不计为真实识别验收。新增 4 个测试文件已进入 CI 固定清单。没有改变运行时 Prompt、0.75／0.5 路由、纠错顺序、质量门禁或人工确认，也没有增加运行依赖。

持续 Redis 故障的自动对账、PostgreSQL 实际迁移／多 worker、真实 OCR→AI→人工审核端到端与长期负载未验证；本轮不会用模拟测试声称准确率或吞吐量提升。并行前端与既有依赖／脚本改动保留，代码不提交、推送或部署。
