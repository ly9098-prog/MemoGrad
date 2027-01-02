# OCR 策略

> 2240AI 的 OCR 策略：可选、轻量、AI 辅助、规则优先。
>
> 2026-06-21 的 P8 功能冻结为历史基线；2026-12-29 已按当前 27 阶段管线、PaddleOCR 2.10 依赖和 OCR capability 口径核对。AI 视觉能力已从 DeepSeek VL 切换为 PaddleOCR-VL 外部 API。

---

## 当前定位

OCR 是**可选增强模块**，不是核心功能。通过 `OCR_ENABLED` 配置开关控制。

---

## 图片导入状态

- `GET /api/v1/import/pipelines/{pipeline_id}` 先校验当前用户拥有 `ImportPipeline`；不存在和非本人 pipeline 统一返回 404，随后读取 orchestrator/DB 状态，缺失时才回退 Redis `import:image:pipeline:{pipeline_id}` 与同进程 `_image_pipeline_store`。
- 只有持久状态与 image 状态都缺失时返回 404。
- 图片上传会在入队前按 runtime backend 校验 `OCR_ENABLED` 与 OCR 可用性：`paddlex_http` 远程模式不要求本地 PaddleOCR，缺失时返回可读错误。
- 图片状态写入先更新内存，再 best-effort 写入 Redis，TTL 86400 秒。
- Redis 用于跨 worker 短期状态共享与 TTL 内重启恢复；`REDIS_URL` 未配置或不可用时仅保留同进程内存回退，不保证跨 worker / 重启恢复。
- 终态：`completed`、`failed`；非终态：`queued`、`ocr_running`、`parsing`。前端只应在终态停止轮询。
- 状态响应会保留 OCR 运行时诊断、原始/清洗后文本预览、文本长度/行数差值、OCR stats 与切题诊断。
- 图片导入 `failure_reason` 当前分类：`ocr_empty_text`、`text_present_but_split_failed`、`missing_options`、`pipeline_failed`；切题 fallback 内部原因包括 `text_present_but_no_question_boundary`、`no_text_blocks`，并标记 `fallback_created`。

> 2026-06-01 更新原因：同步图片 OCR 导入诊断字段与失败分类，便于定位 OCR 环境、空文本、切题失败和选项缺失。

当前生产通过 K3s Secret 注入受保护 Redis ACL 连接；默认用户关闭。旧 Compose 回退自 2027-01-02 起同样关闭默认用户并改用 `app` 用户（`REDIS_PASSWORD` + 必填 `REDIS_URL`），无口令的 `redis://redis:6379/0` 已不再可用。

---

## 图片 OCR 预处理与清洗

- 当前由 `OCRGateway` 按 `OCR_EXECUTION_BACKEND` 路由到本地 `OcrEngine`/进程池或 PaddleX HTTP；`services/ocr_service.py` 仅保留兼容包装，`cloud_api` 禁止旧本地回退路径。
- 本地 `OcrEngine._prepare_image()` 依次执行 EXIF 方向校正与 RGB 载入、内容边距裁剪、倾斜校正、最小宽度缩放与最大边长 3000 限制，再按质量指标启停 `autocontrast`、中值降噪和锐化。最小宽度由 `OCR_MIN_IMAGE_WIDTH` 或 profile 回退值提供。
- 练习区域检测的轻量 OCR 只做 `autocontrast` + 缩放且 `cls=False`；普通 OCR 与带框 OCR 使用同一 runtime 配置。
- `normalize_ocr_text()`（`clean_ocr_text()` 的当前委托实现）会在“参考答案 / 正确答案 / 答案:”前补换行；裸上标修正规则限定为空格 / Tab、不跨换行，避免误伤题号切分。

---

## 技术选型

### 当前基线（2026-12-29 核对）

- **PaddleOCR**（Windows GPU 服务）：本地导入由 WSL 后端通过 `httpx` 调用 Windows 侧 PaddleOCR/PaddleX 服务；生产不运行本地 PaddleOCR
- **PaddleOCR-VL**（外部高精 OCR API）：OCR 纠错路由链首，并用于已有可用 blocks 的下游纠错/视觉重建回退；不能挽回 PDF `extract` 的空 blocks，凭证由 DB 动态管理
- **LLM 纠错（Qwen / GLM，OpenAI-compatible 网关）**：纯文本纠错回退（OCRFixRouter 第二位），凭据存于数据库 `admin_ai_model_configs`
- **PyMuPDF**：PDF 转图片
- **ThreadPoolExecutor**：并发处理多页

### 已移除

| 引擎 | 场景 | 移除原因 |
|------|------|---------|
| ~~Qwen-VL~~ | 视觉纠错 | 2026-06-21 移除，路由链现为 PaddleOCR-VL → LLM（Qwen/GLM）→ Rule |
| ~~DeepSeek VL~~ | 视觉回退 | 切换到 PaddleOCR-VL，凭证由 DB 动态管理 |
| ~~pix2tex~~ | 公式 LaTeX 识别 | 无需 LaTeX 校正，公式截图以图片形式保留 |
| ~~Mathpix~~ | 商业公式识别 | 未使用 |

---

## 触发逻辑（2026-12-29 核对）

```
上传 PDF → PyMuPDF 提取文本层并汇总字符数
  ├─ 全文 >= 100 字符 → 直接进入文本管线
  └─ 全文 < 100 字符 → OCR_ENABLED？
       ├─ YES 且非 cloud_api → 按 profile 批大小渲染 → OCR runtime → 规则清洗 → 27 阶段管线
       │    └─ OCR 空结果/质量失败且仍有可用 blocks → 下游 ocr_correction 经 OCRFixRouter 尝试 PaddleOCR-VL
       ├─ YES 且 cloud_api → load_scanned_pdf() 明确拒绝（RuntimeError），保留文本层 blocks
       │    ├─ blocks 非空（即使文本稀疏）→ 继续管线；下游纠错不会据此自动触发整页视觉重建
       │    └─ blocks 为空 → extract_pdf_content() 抛 ValueError，导入失败
       └─ NO → 记录警告；无文本层时导入失败
```

图片/批量图片上传按 `OCR_EXECUTION_BACKEND` 进入本地 PaddleOCR、PaddleX HTTP 或外部 VL 路径，不经过 PDF 渲染；`OCRGateway.recognize_pages()` 与 PDF 文本提取分支相互独立，不会自动为 `cloud_api` 扫描 PDF 补做 OCR。长 PDF 的外层分块页数由 `IMPORT_PIPELINE_CHUNK_SIZE` 控制，并由 `PDF_RENDER_PAGE_WINDOW` 限制同时保留在内存中的页面。

---

## 管线架构（当前）

```
OCR / 文本提取 → normalize_text → OCRFixRouter（PaddleOCR-VL → LLM → Rule）
  → 版面重建与路由 → 视觉区域检测 → 结构分析 / 分类 / 冻结
  → 切题 → 坐标与答案匹配 → schema 标准化 → 代码噪声与结构处理
  → 题型分类 / 批量校验 / 去重 → AI Repair（可选）→ AI 验证
  → 相似匹配 → 视觉区域分配 → 公式/表格检测 → 视觉区域裁剪
  → 审核暂存区（question_imports）→ 人工审核 → 发布
```

当前规范管线为 27 个阶段，完整顺序见 [OCR_FLOW.md](../architecture/OCR_FLOW.md)；显式 resumable artifact 由 `PipelineDefinition.resumable_artifacts()` 定义，checkpoint/artifact resume 会跳过已完成工作而非重跑 OCR。

---

## 不做的事（2026-06-21 更新）

- ❌ 手写识别
- ❌ 本地 OCR 模型训练
- ❌ 拍照搜题
- ❌ OCR 结果自动入库（必须人工审核）
- ❌ LLM 输出缓存
- ❌ 纯 AI 自动入库
- ✅ ~~公式深度识别~~ — 公式截图以图片形式保留，无需 LaTeX 校正（已实现）
- ✅ ~~本地 OCR 模型部署~~ — GPU 服务部署在 Windows 侧，WSL 后端通过 `httpx` 调用；生产只使用轻量外部 HTTPS API（已实现）

---

## 技术评估记录

### PP-StructureV2 版面分析（2026-06-02 评估）

**结论：不引入。**

| 评估维度 | 说明 |
|----------|------|
| 适用场景 | 混合版面文档（论文、报告：表格+图片+多栏正文） |
| 本项目输入 | 考研截图：均匀文本（题号+选项+答案），无表格/图片混排 |
| 已有方案 | `_detect_column_split` + `_order_ocr_lines_reading_order` 已处理双栏 |
| 引入成本 | 额外模型权重下载、推理时间翻倍、Python 3.12 兼容风险 |
| 项目原则 | "不主动加新依赖" |

> 2026-11-02 注：表中的“项目原则”引用的是 2026-06-02 评估时的背景，不自动延续为现行决策依据；当前依赖决策按生产期稳定性、安全、维护成本和可回退性评估。

当前运行脚本 `run.sh` 以 `--no-deps` 安装 `paddleocr==2.10.0`，其依赖由 `backend/requirements-ocr.txt` 显式管理；`requirements-ocr.txt` 本身不硬编码 PaddleOCR 版本。`ppstructure` 未作为当前管线入口；如未来需处理更复杂的混合版面，可重新评估。

---

## 历史展望（2026-06-21，非当前计划清单）

- ✅ PaddleOCR-VL 已接入（替代 DeepSeek VL 视觉能力），凭证由 DB 动态管理
- ✅ 数学公式截图已实现（math_detect），以图片形式保留公式区域
- ✅ 表格 Markdown 转换已实现（table_detect），保留行列结构
- 考虑：AI 补全并行化（当前 50 题串行，可 asyncio.gather 加速）
- 考虑：代码语义等价性检查（防止 408 C 代码被 AI 改写逻辑）
- 考虑：合并 llm_text_structurer 独立 token budget 到共享 token_budget.py

---

## 相关链接

- [[docs/ai/AI_PIPELINE.md|AI_PIPELINE]] — AI 管线
- [[docs/ai/STANDARDIZATION_FLOW.md|STANDARDIZATION_FLOW]] — 标准化流程
- [[docs/ai/AI_DEBUG_RULES.md|AI_DEBUG_RULES]] — AI 调试规则
- [[docs/architecture/OCR_FLOW.md|OCR_FLOW]] — OCR 导入流程
- [[docs/architecture/OCR_USAGE.md|OCR_USAGE]] — OCR 使用说明
