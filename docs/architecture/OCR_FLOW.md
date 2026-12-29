# OCR & 题目导入流程

> 当前支持 **Excel**、**TXT**、**PDF（文本型；扫描型限非 `cloud_api` 画像）** 和 **图片 OCR 导入**。非 `cloud_api` 的扫描版 PDF 会尝试 OCR runtime；生产 `cloud_api` 只处理 PDF 文本层，文本层为空时导入失败。所有导入结果必须经过人工审核，不接受纯 AI 自动入库。
>
> 2026-06-21 的 P8 功能冻结为历史基线；2026-11-18 按用户明确授权补齐并发幂等与 OCR 文本下载，范围见下文及功能补齐记录。管线支持 checkpoint + artifact resume、质量报告、性能 Profile 和失败自动归因。
>
> 2026-12-29 核对：当前导入管线定义为 **27 个规范阶段**（`backend/app/features/pipeline_definition.py`）；App 只保留上传、模板/批次、状态查询/恢复与数学预览入口，人工审核、批量图片和失败重传集中在 Admin API。下文旧接口路径仅保留为历史说明。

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

生产、`cloud_api` 和未明确指定的档案保留纯 HTTP 执行；云端 Gateway 也拒绝注入带 CPU 降级能力的客户端。该策略覆盖现有单图、批量图片及非 `cloud_api` 扫描页的通用 worker 调用；`cloud_api` 的扫描 PDF 前置 OCR 另由 `load_scanned_pdf()` 直接拒绝，`recognize_page()` 的 DocumentIR 适配器路由、PaddleOCR-VL 纠错路由及人工审核门禁保持原有策略。

2026-11-18 在隔离测试脚本中模拟远程连接拒绝，使用本机缓存模型执行真实 WSL CPU OCR：最终合成 PNG 返回成功、5 行有效文本和 5 个文字框，约 5.18 秒。未停止 Windows OCR 服务，未重跑用户原始失败图片，未执行真实题目入库或 AI 全链。验证证据保存在本机 `/tmp/ocr-cpu-fallback-smoke-final-20261118.json`。相关回归 231 项通过，最终代码定向复验 57 项通过；关闭取消与迟到成功两项并发问题经独立复审闭环。该验证不等于完整后端测试套件通过。

## 当前实现

### 导入架构

```
Excel/PDF 上传 → 解析模块 → 文本标准化层 → Level 1 重复检测 → question_imports 暂存区 → 人工审核 → 发布前重复拦截 → questions 题库
```

所有导入**必须经过人工确认**，不接受纯 AI 自动入库。

> 2026-05-30 更新原因：同步题库 Level 1 完全重复检测；导入阶段标记疑似重复，审核发布阶段最终拦截。

### 图片导入状态链路

- `GET /api/v1/import/pipelines/{pipeline_id}` 先按当前用户校验 `ImportPipeline` 归属；不存在和非本人 pipeline 统一返回 404，避免枚举他人 pipeline ID
- 归属校验通过后读取 orchestrator/DB pipeline 状态；若没有，再回退读取 Redis `import:image:pipeline:{pipeline_id}` 与进程内 `_image_pipeline_store`
- 只有持久状态与 image 状态都不存在时才返回 404
- 图片上传会在入队前按标准 OCR mode 校验 `OCR_ENABLED` 与对应 runtime backend：`paddlex_http` 远程模式不要求本地 PaddleOCR 已安装，实际后端与 CPU 降级由 runtime config 决定。
- `PipelineStatusResponse` 会带回 OCR 运行时、文本与切题诊断信息：`ocr_enabled`、`paddleocr_available`、原始/清洗后文本长度、行数、预览、长度/行数差值、OCR stats，以及切题阶段的 `normalized_block_count`、`text_block_count`、`raw_question_count`、`raw_questions_preview`、`fallback_created`、`failure_reason`。
- 图片导入失败会按可排查原因分类：`ocr_empty_text`、`text_present_but_split_failed`、`missing_options`、`pipeline_failed`；切题 fallback 会进一步标记 `text_present_but_no_question_boundary` 或 `no_text_blocks`。

> 2026-06-01 更新原因：同步图片 OCR 导入诊断与失败分类已实现状态，便于前端/排查端区分 OCR 空文本、切题失败与选项缺失。

图片导入状态写入顺序为“先内存、后 Redis best-effort”，Redis TTL 为 86400 秒。

### 图片 OCR 预处理

- 当前 OCR 执行经 `OCRGateway` 路由到本地 `OcrEngine`/进程池或 `paddlex_http` 客户端；`services/ocr_service.py` 的同步函数仅保留兼容包装并委托 Gateway，`cloud_api` 拒绝旧本地回退路径。
- 本地 `OcrEngine._prepare_image()` 依次执行 EXIF 方向校正与 RGB 载入、内容边距裁剪、倾斜校正、最小宽度缩放与最大边长 3000 限制，再按图像质量启停 `autocontrast`、中值降噪和锐化。最小宽度读取 `OCR_MIN_IMAGE_WIDTH`，未配置时回退部署 profile 值。
- 练习区域检测的轻量 OCR 只做 `autocontrast` + 缩放并使用 `cls=False`，不执行裁边与纠偏；带框 OCR 与普通文本 OCR 共用远端或本地 runtime 配置。
- `normalize_ocr_text()`（`clean_ocr_text()` 的当前委托实现）会在“参考答案 / 正确答案 / 答案:”前补换行，避免选项与答案标记粘连；裸上标修正只允许空格 / Tab 作为连接，不跨换行。

### 状态语义

- 终态：`completed`、`failed`
- 非终态：`queued`、`ocr_running`、`parsing`

前端轮询仅在 `completed` / `failed` 后停止。

### 文本标准化层

`ImportTextNormalizer`（`backend/app/features/text_normalizer.py`）位于解析模块与暂存区之间：

- 清洗换行（OCR 断行合并）
- 清洗乱码（不可见字符、常见 OCR 乱码）
- 统一空格（全角→半角、连续空格合并）
- OCR 字符纠正（数字/字母常见混淆）
- 保留原始 `raw_text`，输出 `normalized_text`
- 纯规则实现，不调用 AI

### 数据流（当前）

```
App：POST /api/v1/import/pipeline/upload
  → 创建 durable pipeline / batch 任务 → worker 执行 OCR + 27 阶段管线
  → 结果写入 question_imports（绝不直接入库）
  → GET /api/v1/import/pipelines/{pipeline_id} 查询状态
  → POST /api/v1/import/pipelines/{pipeline_id}/resume 恢复可恢复失败任务

Admin：POST /api/admin/v1/imports/upload | /batch-image/upload
  → 上传原文件、任务排序/恢复/重试、OCR 文本查看与人工审核
  → 发布前按 subject + question_hash 执行 Level 1 完全重复拦截

旧 POST /api/v1/import/upload、image/upload 及 App 审核路由已彻底移除，不提供 410 过渡层。
```

### 数据流（当前 — 完整导入管线，27 阶段）

```
文件上传 → OCR 识别 → 27 阶段管线（pipeline_orchestrator.py）
  │
  ├─ [1] extract         — 文件/PDF 文本提取；非 cloud_api 的扫描页走 OCR runtime
  ├─ [2] wangdao_preprocess — 王道格式预处理（条件启用）
  ├─ [3] normalize_text  — text_normalizer 规则清洗
  ├─ [4] ocr_correction  — OCRFixRouter（PaddleOCR-VL → LLM → Rule）
  ├─ [5] layout_reconstruction — 版面与阅读顺序重建
  ├─ [6] layout_router   — 标准/增强/VL 路由
  ├─ [7] visual_region_detect — 表格、图形、公式等视觉区域检测
  ├─ [8] analyze_structure — DocumentStructureAnalyzer
  ├─ [9] classify_pages  — PageClassifier
  ├─ [10] structure_freeze — 冻结选项与结构边界
  ├─ [11] split          — QuestionSplitter
  ├─ [12] question_bbox  — 题目坐标绑定
  ├─ [13] match          — AnswerMatcher
  ├─ [14] normalize_schema — QuestionNormalizer / Schema 标准化
  ├─ [15] code_language_noise_clean — 代码语言噪声清理
  ├─ [16] code_structure_reconstruct — 代码结构完整性修复
  ├─ [17] classify_questions — 题型分类
  ├─ [18] batch_validation — 结构一致性校验
  ├─ [19] batch_dedup    — 批内去重
  ├─ [20] repair         — AIRepairService（可选，低置信度题触发）
  ├─ [21] ai_validation  — AI 验证
  ├─ [22] similarity_match — 题库相似匹配建议
  ├─ [23] visual_region_assign — 视觉区域分配给题目
  ├─ [24] math_detect    — 公式区域检测与记录
  ├─ [25] table_detect   — 表格检测与 Markdown 转换
  ├─ [26] visual_region_crop — 视觉区域裁剪
  ├─ [27] review         — 提交审核队列（question_imports）
  │
  └─ 显式 resumable artifact 由 PipelineDefinition.resumable_artifacts() 定义
     阶段性能记录汇总为 performance_profile；管线终态生成 quality_report（P6）
```

### Excel 解析 (`_parse_excel` + `_raw_to_parsed`)

- 用 `openpyxl`（read_only 模式）读取
- 自动识别第一行为表头，支持中英文列名映射
- 支持的列：`subject` / `question_type` / `stem` / `options` / `answer` / `explanation` / `difficulty` / `tags`
- 选项解析：自动识别 `A:内容`、`A.内容`、`A内容` 三种格式（`\n` 分隔）
- 兼容映射：中文/简称科目归一到 `math2` / `exam408` / `english` 及子科目；题型最终归一到 `single_choice` / `fill_blank` / `subjective` 等 canonical 值

### PDF 提取与扫描 OCR（`extract`）

- 主流水线 `extract` 阶段由 PyMuPDF (`fitz`) 提取 PDF 文本层并保留页码块（OCR 路径再补充文字框坐标）；当全文件可提取文本不足 100 字符且 `OCR_ENABLED=true` 时尝试扫描 PDF OCR。该阈值属于当前 `pipeline_extract_pdf.py` 契约，不等同于逐页分类。
- 在非 `cloud_api` 画像中，扫描页按 profile `max_workers` 分批渲染/OCR，避免同时保留全部页面图像；长 PDF 外层分块页数由 `IMPORT_PIPELINE_CHUNK_SIZE` 控制，并被 `PDF_RENDER_PAGE_WINDOW` 进一步封顶。图像经 runtime 路由到本地或 PaddleX HTTP OCR；若 OCR 未返回 blocks 但文本层仍非空，管线可继续并由下游 `ocr_correction` 按条件尝试 PaddleOCR-VL。
- 在生产 `cloud_api` 画像中，`pipeline_scanned_inputs.load_scanned_pdf()` 会明确抛出 `RuntimeError`，`attempt_pdf_ocr()` 捕获后保留原文本层 blocks。只要 blocks 非空，管线仍继续；稀疏文本不会自动触发整页视觉重建。若文本层为空，`extract_pdf_content()` 最终抛出 `ValueError`，PDF 导入失败；图片/批量图片的 `OCRGateway.recognize_pages()` 路径与这个 PDF 分支相互独立，不会自动补接。
- 非 `cloud_api` OCR 路径的结果或 `cloud_api` 的 PDF 文本层 blocks 进入 `raw_blocks`；有 blocks 时，练习题区域检测复用已有文本，随后由 27 阶段管线完成版面、切题、答案匹配、标准化和审核暂存。旧兼容解析辅助仍保留题号切分、选项/答案/解析识别和科目猜测能力，不作为 durable pipeline 的替代入口。
- 批量图片和单文件上传的当前入口分别是 Admin `/api/admin/v1/imports/batch-image/upload` 与 App `/api/v1/import/pipeline/upload`；示例数据输出模板仍由 `GET /api/v1/import/template` 提供。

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
| `POST /api/v1/import/pipeline/upload` | App 上传文件并创建 durable pipeline |
| `GET /api/v1/import/batches` | 批次列表（含统计） |
| `GET /api/v1/import/batches/{id}` | 批次详情 |
| `GET /api/v1/import/pipelines/{pipeline_id}` | 管线状态与诊断 |
| `POST /api/v1/import/pipelines/{pipeline_id}/resume` | 恢复可恢复任务 |
| `GET /api/v1/import/math-preview/{import_id}` | 数学区域预览 |
| `/api/admin/v1/imports/*` | 上传、批量图片、审核、发布、重试、恢复与 OCR 文本下载 |

---

## 当前边界与历史问题记录

当前边界：

- 图片、文本型文件以及非 `cloud_api` 画像中的扫描 PDF 可进入 durable pipeline；`cloud_api` 扫描 PDF 仅保留文本层并在空层时失败。OCR/AI 不可用时核心刷题不受影响，但相关导题能力受部署配置与质量门禁约束。
- OCR/AI 输出始终进入 `question_imports`，必须经 Admin 人工审核后才能发布；Level 1 完全重复检测在审核/发布前最终拦截。
- 复杂版面、低清扫描件、混合题型或跨页切分仍依赖质量报告与人工复核，不能视为全自动入库。

以下旧问题清单仅保留作 2026-06-21 评估记录，不再作为当前缺陷账本：同步解析、缺少图片嵌入和“所有导入题无图”等描述已被 durable pipeline、视觉区域裁剪/分配和公式图片链路替代。

<details>
<summary>2026-06-21 历史问题清单（原文保留）</summary>

1. **图片 OCR 导入已进入主链路，但仍保留人工审核** — 当前已支持图片/截图 OCR 文本提取并进入 question_imports；扫描版 PDF 使用 PaddleOCR 或 PaddleOCR-VL 回退处理
2. **PDF 科目猜测不稳定** — 简单关键词打分，混合科目文档（如数学卷子带英文题）可能猜错
3. **PDF 切题准确率不高** — 依赖题号正则，遇到"1."和"1、"混用、分页断行等情况容易漏切或错切
4. **同步解析** — 大文件（几百道题）在 HTTP 请求中同步解析，用户体验差（无进度反馈）
5. **Excel 列名容错有限** — 目前写死的列名映射表，用户用了中文缩写（如"题号""题型""答案"的不同变体）可能匹配不上
6. **无图片嵌入** — `Question.content.images` 字段存在但导入模块不会填充，所有导入题无图
7. **文件级重复检测未实现** — Level 1 题目内容 hash 已用于导入标记和发布拦截，但同一文件重复上传仍会新建 batch_id，没有基于文件内容 SHA256 的上传级去重
8. **导入管线同步阻塞** — 16 阶段管线在单线程中同步执行，大文件导入 HTTP 连接超时风险（已在 P4 引入分块 runner 缓解）

</details>

---

## 2026-06-21 历史扩展记录（非当前实现清单）

> 以下 Phase 1–3 与“明确不做”保留作当时规划/验收背景；当前入口、27 阶段管线、能力配置和边界以本文顶部及 [CURRENT_STATE.md](../project/CURRENT_STATE.md) 为准，旧 `import_service` 示例不作为当前路由或服务接口说明。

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
- 27 阶段完整管线；显式可恢复 artifact 与 checkpoint 支持中断恢复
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
