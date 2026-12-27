# OCR & 题目导入流程

> 当前支持 **Excel**、**PDF（文本型+扫描型）** 和 **图片 OCR 导入**。扫描版 PDF 自动触发 PaddleOCR 识别或 PaddleOCR-VL 外部 API 回退。所有导入结果必须经过人工审核，不接受纯 AI 自动入库。
>
> 2026-06-21 的 P8 功能冻结为历史基线；2026-11-18 按用户明确授权补齐并发幂等与 OCR 文本下载，范围见下文及功能补齐记录。管线支持 checkpoint + artifact resume、质量报告、性能 Profile 和失败自动归因。

---

## 2026-11-18 管理端恢复补充

### 常规能力补齐与复审

批量 request_id 增加数据库并发唯一约束和提交指纹冲突检测，重复响应使用真实状态；未被领取的 queued 任务按同一键重传时使用原 task_id 幂等补投。批量任务与条目新增原始／清洗 OCR 文本下载，复用 DB 缓存，部分失败显式标记，无需重新 OCR 或 AI。迁移与接口边界见 [功能补齐记录](../ocr/FEATURE_COMPLETION_2026-11-18.md)。

本次 `code-reviewer` 进一步复现了两项问题并修正：Redis 已入队但丢失回执时，保留 queued owner；取消后的批处理由新 DB fence 重入，跳过成功图片，只恢复中断条目，并拒绝旧 owner 的状态写入。以下“队列明确拒绝”仅限已确认拒绝，不能将 redis_unavailable 当作未执行的证明。

### 后端稳定性补充

两页 `/imports/tasks`、`/imports/batch-image` 的上传临时文件现由请求持有，完成持久 staging/入队后或异常/取消时统一释放。批量任一持久暂存失败返回 503，不再带空 staging ID 创建新任务。队列明确拒绝时，未被 worker 领取的 job 与 pending items 在同事务置 failed；成功条目与共享 staging 不受该补偿删除。单图依赖检查复用标准 OCR mode 的 runtime backend 校验，远程 HTTP 模式无需安装本地 PaddleOCR；同秒同图的任务 ID 增加随机后缀。

批处理编排异常时先取消并等待子任务结束，再写终态和清理工作文件；pipeline 返回失败时 trace 也报告失败。不完整旧 payload 的未执行条目关闭为可重试 failed，空来源映射拒绝执行。共享流式上传处理取消/读取异常、迟到的文件创建和短写，保证已返回文件的字节完整性。完整审查、开源依据、测试与未验证边界见 [稳定性审查](../ocr/STABILITY_REVIEW_2026-11-18.md)。

### 恢复接口与探测

Admin 的失败手动恢复使用 `POST /api/admin/v1/imports/pipelines/{id}/resume`，批量失败图片使用 `POST /api/admin/v1/imports/batch-image/items/{item_id}/retry`；均重传原文件，继续走原 durable queue／worker／质量门禁及人工确认流程。完整参数、错误码、上下文过期与并发边界见 [Admin API §3.8](../admin/ADMIN_API_SPEC.md#38-导入管理-imports) 和 [导入兼容基线](ADMIN_IMPORT_COMPATIBILITY.md#2026-11-18-补充失败重传内容查看与历史读模型)。本轮没有改变运行时 Prompt、纠错路由、生产 OCR 档案或数据库 schema。

附件中 `ocr.remote_timeout: All retries exhausted:` 缺少异常信息的问题已补充异常类型、尝试次数与连接／读取超时预算；前端按类别显示中文恢复提示。2026-11-18 本地合成 PNG 经现有 HTTP client 调用 Windows PaddleX，返回 5 行有效文本，约 0.31 秒；该探测不证明原图片不会再次超时，也未执行真实题目入库或 AI 全链。

### 本地远程优先与 CPU 降级

`OCR_EXECUTION_BACKEND=paddlex_http` 在非生产的 `local_import` 档案中，统一 worker 工厂返回远程优先客户端。正常请求使用 httpx 调用 Windows PaddleX；遇到 `httpx.ConnectError` 或 `httpx.ConnectTimeout`，直接转到延迟创建的本地 PaddleOCR 进程池，并强制 `use_gpu=False`。连接失败触发的熔断期间仍可使用 CPU，熔断恢复后重新尝试远程。HTTP 读取／写入／连接池超时、鉴权错误、限流、服务错误、队列限制以及取消请求均不会因该策略额外启动 CPU 推理。

CPU 阶段只使用该请求剩余的总时间预算，保留原图、页号、文字框和坐标变换；结果 payload、图片 OCR 诊断与预提取 blocks 记录实际后端及降级原因。关闭客户端后不再创建本地进程池，取消继续使用原有进程池的终止机制。

生产、`cloud_api` 和未明确指定的档案保留纯 HTTP 执行；云端 Gateway 也拒绝注入带 CPU 降级能力的客户端。该策略覆盖现有单图、批量图片、扫描页的通用 worker 调用；`recognize_page()` 的 DocumentIR 适配器路由、PaddleOCR-VL 纠错路由及人工审核门禁保持原有策略。

2026-11-18 在隔离测试脚本中模拟远程连接拒绝，使用本机缓存模型执行真实 WSL CPU OCR：最终合成 PNG 返回成功、5 行有效文本和 5 个文字框，约 5.18 秒。未停止 Windows OCR 服务，未重跑用户原始失败图片，未执行真实题目入库或 AI 全链。验证证据保存在本机 `/tmp/ocr-cpu-fallback-smoke-final-20261118.json`。相关回归 231 项通过，最终代码定向复验 57 项通过；关闭取消与迟到成功两项并发问题经独立复审闭环。该验证不等于完整后端测试套件通过。

## 当前实现

### 导入架构

```
Excel/PDF 上传 → 解析模块 → 文本标准化层 → Level 1 重复检测 → question_imports 暂存区 → 人工审核 → 发布前重复拦截 → questions 题库
```

所有导入**必须经过人工确认**，不接受纯 AI 自动入库。

> 2026-05-30 更新原因：同步题库 Level 1 完全重复检测；导入阶段标记疑似重复，审核发布阶段最终拦截。

### 图片导入状态链路

- `GET /api/v1/import/pipelines/{pipeline_id}` 先读 legacy `get_pipeline_status`
- 再读 Redis key `import:image:pipeline:{pipeline_id}`
- 最后回退到同进程 `_image_pipeline_store`
- 只有 legacy 与 image 状态都不存在时返回 404
- 图片上传会在入队前校验 `OCR_ENABLED` 与 PaddleOCR 依赖可用性，避免后台任务启动后才失败。
- `PipelineStatusResponse` 会带回 OCR 运行时、文本与切题诊断信息：`ocr_enabled`、`paddleocr_available`、原始/清洗后文本长度、行数、预览、长度/行数差值、OCR stats，以及切题阶段的 `normalized_block_count`、`text_block_count`、`raw_question_count`、`raw_questions_preview`、`fallback_created`、`failure_reason`。
- 图片导入失败会按可排查原因分类：`ocr_empty_text`、`text_present_but_split_failed`、`missing_options`、`pipeline_failed`；切题 fallback 会进一步标记 `text_present_but_no_question_boundary` 或 `no_text_blocks`。

> 2026-06-01 更新原因：同步图片 OCR 导入诊断与失败分类已实现状态，便于前端/排查端区分 OCR 空文本、切题失败与选项缺失。

图片导入状态写入顺序为“先内存、后 Redis best-effort”，Redis TTL 为 86400 秒。

### 图片 OCR 预处理

- 图片 / 扫描页 OCR 统一先走 `_prepare_ocr_image()`：宽度小于 1000 像素时按比例放大到 1000，再转灰度并做 autocontrast，随后先执行 `ImageOps.exif_transpose()` 再交给 PaddleOCR。
- `ocr_pages_with_boxes()` 复用同一预处理链路，避免带框 OCR 走未处理原图。
- `clean_ocr_text()` 会在“参考答案 / 正确答案 / 答案:”前补换行，避免 D 选项与答案标记粘连。
- 裸上标修正规则只允许空格 / Tab 作为连接，不跨换行，避免题号与公式切分被误伤。

### 状态语义

- 终态：`completed`、`failed`
- 非终态：`queued`、`ocr_running`、`parsing`

前端轮询仅在 `completed` / `failed` 后停止。

### 文本标准化层（新增）

`ImportTextNormalizer`（`backend/app/features/text_normalizer.py`）位于解析模块与暂存区之间：

- 清洗换行（OCR 断行合并）
- 清洗乱码（不可见字符、常见 OCR 乱码）
- 统一空格（全角→半角、连续空格合并）
- OCR 字符纠正（数字/字母常见混淆）
- 保留原始 `raw_text`，输出 `normalized_text`
- 纯规则实现，不调用 AI

### 数据流（当前）

```
POST /api/v1/import/upload
  → import_service.import_excel() / import_pdf()
    → 解析生成 batch_id
    → 文本标准化 / Question 标准化
    → 生成 question_hash 并标记 duplicate_status
    → 写入 QuestionImport 表（status=pending）
    → 返回 {batch_id, count}

PUT /api/v1/import/questions/{id}          ← 单题审批/拒绝，发布前按 subject + question_hash 拦截完全重复
POST /api/v1/import/batches/{id}/approve  ← 批量审批，缺字段跳过，发布前按 subject + question_hash 拦截完全重复
```

### 数据流（当前 — 完整导入管线，16 阶段）

```
文件上传 → OCR 识别 → 16 阶段管线（pipeline_orchestrator.py）
  │
  ├─ [1] extract         — PaddleOCR 文本提取
  ├─ [2] normalize       — text_normalizer 规则清洗
  ├─ [3] ocr_correction  — OCRFixRouter 纠错路由（PaddleOCR-VL → LLM 纠错（Qwen/GLM）→ Rule fallback）
  ├─ [4] analyze_structure — DocumentStructureAnalyzer
  ├─ [5] classify_pages  — PageClassifier
  ├─ [6] split           — QuestionSplitter
  ├─ [7] match           — AnswerMatcher
  ├─ [8] normalize_schema — QuestionNormalizer + BatchValidation + BatchDedup
  ├─ [9] repair          — AIRepairService（可选，低置信度题触发）
  ├─ [10] ai_validation  — AI 验证
  ├─ [11] similarity_match — SimilarityMatcher（题库相似匹配建议）
  ├─ [12] math_detect    — MathImportProfile 公式区域检测 + 截图裁剪
  ├─ [13] table_detect   — TableRegionDetector 表格 Markdown 转换
  ├─ [14] review         — 提交审核队列（question_imports）
  │
  └─ 各阶段支持 checkpoint + artifact resume（pipeline_artifacts.py）
     每阶段完成后输出 quality_report + performance_profile（P6）
```

### Excel 解析 (`_parse_excel` + `_raw_to_parsed`)

- 用 `openpyxl`（read_only 模式）读取
- 自动识别第一行为表头，支持中英文列名映射
- 支持的列：`subject` / `question_type` / `stem` / `options` / `answer` / `explanation` / `difficulty` / `tags`
- 选项解析：自动识别 `A:内容`、`A.内容`、`A内容` 三种格式（`\n` 分隔）
- 科目映射：`数学二→math2`、`408→exam408`、`英语→english`
- 题型映射：`选择题→choice`、`填空题→fill`、`主观题→subjective`

### PDF 解析 (`_parse_pdf`)

- 用 `pypdf.PdfReader` 逐页提取文本
- 按题号正则 `(\d+[.、)])` 切分题目
- 逐题解析：
  - 选项行识别：`A. xxx` / `A: xxx` → 存入 `options` 字典
  - 答案行识别：`【答案】` / `参考答案：` / `正确答案：` 等 4 种格式
  - 解析行识别：`【解析】` / `解答：`
- 题干清理：去掉前导题号标记和 `(单选题)` 等题型标签
- 科目猜测：关键词打分（exam408 / math2 / english 三组），要求至少命中 2 个关键词
- 示例数据输出模板：`GET /api/v1/import/template`

### QuestionImport 暂存区

关键字段：`batch_id` / `source_type` / `source_file` / `raw_data`(JSON) / `parsed_content`(JSON) / `parsed_options`(JSON) / `parsed_answer` / `parsed_analysis` / `question_hash` / `duplicate_status` / `duplicate_of_question_id` / `duplicate_of_import_id` / `status`(pending/approved/rejected) / `question_id`(审批后关联)

### 批量审批 (`batch_approve`)

- 检查 subject / question_type / parsed_content / parsed_answer 必填
- 缺少必填字段的跳过，记录跳过的题目 ID 和原因
- 发布写入 `questions` 前按 `subject + question_hash` 做 Level 1 完全重复拦截，命中正式题库重复题时跳过发布
- 如果全部跳过则抛错

### API 总结

| 接口 | 功能 |
|---|---|
| `GET /api/v1/import/template` | 下载 Excel 模板 |
| `POST /api/v1/import/upload` | 上传 Excel/PDF（自动识别） |
| `GET /api/v1/import/batches` | 批次列表（含统计） |
| `GET /api/v1/import/batches/{id}` | 批次详情 |
| `PUT /api/v1/import/questions/{id}` | 单题审核（通过或拒绝） |
| `POST /api/v1/import/batches/{id}/approve` | 批量通过 |

---

## 存在问题

1. **图片 OCR 导入已进入主链路，但仍保留人工审核** — 当前已支持图片/截图 OCR 文本提取并进入 question_imports；扫描版 PDF 使用 PaddleOCR 或 PaddleOCR-VL 回退处理
2. **PDF 科目猜测不稳定** — 简单关键词打分，混合科目文档（如数学卷子带英文题）可能猜错
3. **PDF 切题准确率不高** — 依赖题号正则，遇到"1."和"1、"混用、分页断行等情况容易漏切或错切
4. **同步解析** — 大文件（几百道题）在 HTTP 请求中同步解析，用户体验差（无进度反馈）
5. **Excel 列名容错有限** — 目前写死的列名映射表，用户用了中文缩写（如"题号""题型""答案"的不同变体）可能匹配不上
6. **无图片嵌入** — `Question.content.images` 字段存在但导入模块不会填充，所有导入题无图
7. **文件级重复检测未实现** — Level 1 题目内容 hash 已用于导入标记和发布拦截，但同一文件重复上传仍会新建 batch_id，没有基于文件内容 SHA256 的上传级去重
8. **导入管线同步阻塞** — 16 阶段管线在单线程中同步执行，大文件导入 HTTP 连接超时风险（已在 P4 引入分块 runner 缓解）

---

## 下一阶段扩展方案（2026-06-21 更新：大部分已完成）

### ✅ Phase 1 — 体验提升（已完成）

- ✅ **Excel 列名智能匹配**：不再用死映射表，改为遍历 Excel 列名，用模糊匹配（包含关系 / 拼音首字母 / 常见别称）找到最可能的字段
- ✅ **大文件异步提示**：上传接口先返回 `{batch_id, status: "parsing"}`，后台用 `BackgroundTasks` 解析，前端轮询 `GET /batches/{id}` 获取进度

### ✅ Phase 2 — 文件级去重（已完成）

- ✅ 新增 `import_service.check_duplicate(content_hash)`：
  - 上传前计算文件内容的 SHA256
  - 查 `Question.source_file` + `raw_content` 判断是否已导入
  - 已导入文件在前端提示"该文件已导入过（batch_id: xxx）"

### ✅ Phase 3 — OCR 接入（已完成，远超初始范围）

> 当前已完成的能力远超出 Phase 3 初始规划：

- 使用 PaddleOCR 进行通用文字识别：WSL 后端优先通过 `paddlex_http` 调用 Windows GPU 服务；WSL 内本地推理仅支持 CPU
- PaddleOCR-VL 外部高精 OCR API 作为纠错路由链首
- LLM 纯文本纠错（Qwen/GLM）作为回退
- AI Safety Gate（`ai_safety.py`）记录编辑前后 diff，保护代码符号/中文比例/选项数
- 公式截图裁剪（`math_detect`）：高数题自动检测公式区域并截图保留
- 表格 Markdown 转换（`table_detect`）：408 调度表/Cache 表保留行列结构
- OCR 结果缓存（`ocr_cache_service.py`）：SHA256 哈希 + config_hash，避免重复 OCR
- 16 阶段完整管线，含 checkpoint + artifact resume
- 质量报告（`quality_report`）/ 性能 Profile / 失败自动归因（`ocr_failure_analyzer.py`）
- PaddleOCR-VL → LLM（Qwen/GLM）→ Rule 三层纠错路由（旧版 Qwen-VL 已移除）
- Pipeline artifact 真断点恢复，幂等入库

### 明确不做的（2026-06-21 更新）

- ❌ 手写识别 / 复杂 OCR pipeline
- ❌ 全自动 OCR 入库（始终需要人工审核）
- ❌ 拍照搜题
- ❌ ~~公式识别（LaTeX 仍需手动校正）~~ ✅ **已实现**：公式截图裁剪以图片形式保留，无需 LaTeX 校正
- ❌ ~~本地 OCR 模型部署~~ ✅ **已部署**：Windows GPU 服务由 WSL 后端通过 HTTP 调用；WSL 内 CUDA 不可用
- ❌ LLM 输出缓存（每次 AI 调用独立，缓存会导致陈旧结果无法更新）
- ❌ 纯 AI 自动入库（所有导入必须经过 question_imports + 人工确认）
- ❌ OCR 结果直接入库（必须经过清洗、切题、标准化、审核）

---

## 相关链接

- [[docs/architecture/SYSTEM_ARCHITECTURE.md|SYSTEM_ARCHITECTURE]] — 系统架构
- [[docs/architecture/PRODUCTION_ARCH.md|PRODUCTION_ARCH]] — 生产架构
- [[docs/architecture/API_ROUTER_STRUCTURE.md|API_ROUTER_STRUCTURE]] — 路由结构
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/architecture/OCR_USAGE.md|OCR_USAGE]] — OCR 使用说明
