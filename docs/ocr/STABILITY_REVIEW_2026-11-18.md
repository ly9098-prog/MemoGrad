# OCR 后端稳定性审查与实施记录

日期：2026-11-18。范围：管理端 `/imports/tasks`、`/imports/batch-image` 所消费的后端上传、队列、OCR、解析、恢复、状态与人工审核链路。开始时 HEAD：`abb81dbe`。不执行生产变更、提交或推送。

> 本文记录第一批稳定性修复。用户追加授权后的实现及最新 `code-reviewer` 结论见 [常规能力补齐记录](FEATURE_COMPLETION_2026-11-18.md)。该批进一步修正“accepted=False 等于确定拒绝”的旧假设，增加串行准入、持续未知回执保护、worker 重入与完整 merge fence，并补齐并发幂等和文本下载。下文关于“未新增 schema／request_id 唯一约束”的表述仅描述第一批历史范围。

## 审查范围与事实依据

- 两页由 `src/lib/imports/ocr-import-session.ts` 消费 `/imports/upload`、`/imports/pipelines/{id}`、恢复接口与 `/imports/batch-image/*`。
- 普通上传进入 `import_upload_service` → 各格式 admission/staging → durable queue → fenced worker → OCR/解析/质量门禁 → `question_imports`。
- 批量图片进入 `batch_image_upload` → `create_batch_job` → durable queue → `worker_v2_aux_handlers` → `run_batch_job` → `_run_single_image` → 现有 pipeline。
- 审查保留 OCR 与 AI 解耦、配置化执行后端、固定纠错顺序、质量门禁与人工确认。现有超时、熔断、跨进程并发租约、CPU 降级和恢复实现按当前代码核验，不依据历史说明判断可用性。
- codebase-memory 索引已就绪，对已引用源码检查覆盖与 freshness；源码范围未记录解析缺口。索引检查不是全链路正确性的证明。

## 开源实现调研

2026-11-18 GitHub MCP 查询的星数快照；星数用于筛选维护活跃项目，不作为准确率证明。

| 项目 | Stars | 代码许可 | 本轮用途 |
| --- | ---: | --- | --- |
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) | 92,851 | Apache-2.0 | 核验现有 PaddleX 服务协议、部署边界，保持配置化后端 |
| [MinerU](https://github.com/opendatalab/MinerU) | 83,935 | GitHub 标记 Other，完整条款需单独核对 | 调研任务提交/轮询与资源隔离，不引入代码或模型 |
| [Docling](https://github.com/docling-project/docling) | 70,750 | MIT | 核验 pipeline 的有界队列、超时和失败传播机制 |
| [OCRmyPDF](https://github.com/ocrmypdf/OCRmyPDF) | 35,342 | MPL-2.0 | 核验执行器生命周期、取消和失败清理 |
| [Surya](https://github.com/datalab-to/surya) | 21,605 | GitHub 代码标记 Apache-2.0；模型需另核 | 作为替代方案比较，不增加推理依赖或迁移模型 |

检索与抓取使用 Firecrawl；未认证 GitHub REST 受限，已改用 GitHub MCP 验证元数据。证据保存于 `.firecrawl/*20261118*`。只吸收经过本仓库测试验证的设计原则，不复制第三方实现。本轮新增依赖为零。

## 执行计划（修改业务代码前记录）

1. 用合成文件、隔离 SQLite 与可控队列/OCR 替身复现缺陷，保留先失败再修复证据。
2. 统一单图与批量图片的执行后端依赖校验，防止远程模式误依赖本地 PaddleOCR；为单图任务 ID 增加随机成分，防止同秒同图覆盖任务身份。
3. 收敛批量上传资源所有权：临时文件在成功、重复、异常与取消路径都释放；持久化暂存失败明确返回错误；规范化 OCR mode 后再传给 worker。
4. 处理批量队列拒绝：同一事务把 job 与未执行条目置为可恢复终态，避免 UI 无限等待；保留共享、内容寻址的 staging，由既有租约/TTL 清理，禁止直接删除可能被其他任务引用的对象。
5. 补齐批处理执行边界：编排失败时取消并等待子任务结束，再清理临时文件；每张图片失败隔离；失败 pipeline 不再产生成功 trace。
6. 执行受影响 pytest、现有 OCR 非 GPU 回归、架构门禁、Ruff、compileall 与 diff 检查；新增测试接入现有 CI 清单。
7. 更新本记录、OCR 运维/流程文档与任务状态，列出模拟验证和真实环境验证的边界。

## 发现与完成状态

| 编号 | 现有行为 | 影响 | 计划 |
| --- | --- | --- | --- |
| OCR-S1 | 单图检查本地 PaddleOCR，批量入口已按 runtime backend 检查 | 远程服务可用但单图上传被错误拒绝 | DONE：复用已有 dependency validator |
| OCR-S2 | 单图 ID 仅时间到秒 + 内容 hash | 同秒同图多个任务碰撞，影响 owner/fence | DONE：增加 12 位随机后缀，保留内容 hash |
| OCR-S3 | 批量上传仅在读取阶段的部分异常路径释放临时文件；普通 Admin 上传成功后 detach | 成功、重复、DB/队列失败与取消遗留文件 | DONE：请求持有临时文件，finally 回收；worker 使用持久 staging |
| OCR-S4 | staging 失败后以空 ID 入队，worker 跳过该图片 | 留下 pending 条目，失败来源丢失 | DONE：暂存失败返回 503，不创建新 job |
| OCR-S5 | 队列拒绝只抛 503，job/items 仍 queued/pending | 状态不能收敛，单项恢复不可用 | DONE：未被 worker 领取时，同事务将 job/pending items 置 failed 并追加 trace |
| OCR-S6 | 已校验 resolved mode，但 options 保存原始 mode | 大小写/空白使校验模式与执行模式不同 | DONE：仅传规范化值 |
| OCR-S7 | gather 子任务异常后缺少 cancel/drain | 清理与仍在运行的任务竞争，可能终态后继续写入 | DONE：取消并等待全部子任务，再处理终态/清理；图片读取移至线程 |
| OCR-S8 | 单图 pipeline 返回 failed 后仍写 pipeline success trace | SSE 与实际结果不一致 | DONE：按实际 status 与审核批次派生事件 |
| OCR-S9 | 上传读取的 CancelledError/ValueError、线程迟到创建未统一回收 | 文件描述符和半截文件遗留 | DONE：shield 创建/写入，取消后 drain，回收后重新抛取消；覆盖再次取消 |
| OCR-S10 | 单次 os.write 未检查短写 | 已接收文件可能缺字节，hash 与输入不一致 | DONE：循环写完整块，零进展抛 OSError |
| OCR-S11 | 旧/不完整 sources 留下 pending；条目映射为空时 0==0 可进入成功分支 | 部分条目无法重试或空批次误报完成 | DONE：校验来源映射，子任务结束后将未执行条目置为可重试 failed |

`fail_batch_admission` 是本轮唯一新增业务模块，49 行，核心函数 36 行；事务补偿由 service 持有。未增加模型、迁移或运行依赖。既有文件只修改上述缺陷对应边界，不为行数拆分。

## 开源证据与适配决定

- [PaddleOCR 官方通用 OCR 协议](https://www.paddleocr.ai/main/en/version3.x/pipeline_usage/OCR.html)：确认图片请求 `fileType=1`、`ocrResults[].prunedResult`、检测/识别阈值字段。仓库现有 HTTP client 已实现请求/响应大小预算、超时、重试、熔断和租约，本轮保留并回归验证；没有理由因星数替换现有引擎。
- [Docling standard_pdf_pipeline.py](https://github.com/docling-project/docling/blob/main/docling/pipeline/standard_pdf_pipeline.py)：其有界队列、每次执行隔离和显式 shutdown 支持本轮资源所有权与失败收尾方向；现有项目已有限流，不新增另一套队列。
- [OCRmyPDF concurrency.py](https://github.com/ocrmypdf/OCRmyPDF/blob/main/src/ocrmypdf/builtin_plugins/concurrency.py)：检查执行器生命周期和异常时取消 pending futures 的实现。本项目是异步 durable worker，采用取消并等待本批子任务结束，保证终态前停止写入。
- [MinerU README](https://github.com/opendatalab/MinerU)：调研显式提交、轮询、终态与错误码。其当前代码/模型许可与依赖需单独评估，本轮不迁移模型，不复制代码；不把开源项目宣传的准确率当成本项目基准。
- 本地复现后，按项目顺序检索了[社交媒体线索](https://www.reddit.com/r/pythontips/comments/1p02tw8/async_cleanup_in_fastapi_routes_finally_block/)、[社区 gather 讨论](https://stackoverflow.com/questions/59073556/how-to-cancel-all-remaining-tasks-in-gather-if-one-fails)、[GitHub CPython 实现](https://github.com/python/cpython/blob/main/Lib/asyncio/tasks.py)，最后用 [Python 3.12 官方文档](https://docs.python.org/3.12/library/asyncio-task.html#asyncio.gather) 确认：普通子任务异常不会自动取消兄弟任务，父任务取消则继续传播。

## 独立审查与保留边界

按 AGENTS.md 的存疑方案交叉审查要求，使用另一模型 `group/glm-ds` 只读审查取消、队列拒绝与不完整来源。对意见逐项验证：采纳已用失败测试复现的“不完整来源留 pending”和“空映射误报成功”；补充父取消传播与已领取 owner 不被补偿覆盖的测试。关于 `gather(return_exceptions=True)` 必然吞掉父取消、`None` owner 必然跳过补偿的意见与 Python 语义及实际测试不符，未采纳。

队列明确返回 `accepted=False` 时沿用其他上传入口的失败补偿语义，且不得覆盖已被 worker 领取的 job。若 enqueue 直接抛异常，acknowledgement 是否已经送达不能由 producer 推断，本轮只回收请求临时文件，保留原 job/fence 状态；该边界有测试锁定，不宣称“exactly once”。跨 Redis 回执丢失的最终对账及并发 `request_id` 的数据库唯一性仍属共享队列/幂等治理边界，本轮未修改共享队列协议或新增唯一约束。

批处理取消由 durable dispatcher/fence owner 决定取消/重试状态；子任务取消不擅自写 completed/failed。失败收尾保留成功条目及审核批次，只关闭不再有执行者的 pending/processing 条目。内容寻址的 staging 可能被其他任务引用，继续由既有引用/租约/TTL 清理。

## 验证与剩余事项

- 初始定向基线：61 passed。
- 失败复现：上传/任务身份 11 failed；批处理收尾/trace 2 failed；底层上传取消/短写 4 failed（7 个既有测试通过）；完整性边界 2 failed（3 个已修复路径通过）。均先复现后修改，没有通过 skip/xfail 隐藏。
- 扩大 OCR/runtime/恢复/worker 回归：233 passed，4 warnings；含远程 client、CPU fallback、factory、gateway、图片生命周期、恢复、worker v2、批量图片与合并/SSE。
- 纠错/质量门禁/gateway：97 passed，31 skipped。跳过的是 `ocr_regression/runner.py` 的真实图片案例，原因是隔离测试库没有 PaddleOCR-VL 配置；不能计为识别验收通过。
- 最终批处理/合并定向复验：41 passed；最终 Admin 上传/API/页范围：35 passed，1 个 Starlette TestClient 既有弃用提示。
- 最终上传/批处理/架构组合：117 passed。上述分组有重叠，不相加为独立用例总数。
- 严格修改文件 Ruff、全 app Ruff（沿用既有 ignore）、compileall、diff 检查已通过；新增 3 个测试文件与共享流式故障测试已接入 CI 固定清单，并用 YAML 解析检查四个 selector 均存在一次。未执行远端 CI。
- 真实本地 HTTP OCR 探测：使用合成选择题 PNG，经当前配置的 Windows PaddleX 服务返回 5 行文字和 5 个文字框，1.686 秒；结果见 [http-smoke.json](evidence/stability-2026-11-18/http-smoke.json)。此探测只验证 HTTP OCR 调用与结果映射，没有 AI 调用、题目入库或用户原始样本。
- 41 个 Admin 路由的 Python 参数签名与装饰器同 HEAD 的 AST 比较一致（源码契约检查，不冒充运行时 OpenAPI 全量对比）。测试摘要、源文件 SHA-256 与验收边界见 [verification.json](evidence/stability-2026-11-18/verification.json)，开源元数据与抓取指纹见 [research-sources.json](evidence/stability-2026-11-18/research-sources.json)。

测试均使用合成文件/隔离 SQLite、可控 OCR/队列替身，实际 HTTP 探测为独立本地读操作。生产 PostgreSQL/Redis 多 worker、回执丢失、长时间负载、原始失败图片与实际浏览器到 AI/审核的端到端验收未执行。没有据此宣称识别准确率或吞吐量提升。

现有固定纠错顺序、0.75/0.5 排版路由阈值、质量门禁、人工确认和发布边界继续保留；没有修改运行时 Prompt、生产配置、数据库 schema 或小程序。
