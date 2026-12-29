# 双环境 OCR 架构 — 实现记录

> 2026-12-29 核对：profile 数值与部署档案选择已按 `backend/app/core/ocr_profile.py`、`deployment_profile.py` 更正；生产主机以当前单节点 K3s 迁移记录为准。
> 2026-11-12 修正：本地 GPU 不是 WSL 内 CUDA。WSL GPU 不可用；本地 GPU 由 Windows 侧 PaddleX GPU 服务提供，WSL 后端通过 `httpx` 调用它。WSL 内的 OCR 服务仅支持 CPU。生产服务仍只调用轻量外部 HTTPS OCR API。

## 目标

根据 `DEPLOYMENT_PROFILE`（并兼容 `APP_ENV` 与旧 `DEPLOY_PROFILE`）加载对应部署档案：

- **本地开发**（Windows 侧 RTX 3060）：Windows PaddleX GPU 服务提供高精度推理；WSL 后端通过 `httpx` 调用，profile 允许大文件批量任务并启用旋转检测。实际 HTTP 大文件仍需同时放宽流式上传上限，见下文 2026-12-29 边界；WSL 内本地 OCR 仅支持 CPU。
- **服务器生产**（2026-12-27 迁移后的单节点 K3s 宿主机为 4 vCPU / 约 3.57 GiB RAM）：CPU 轻量，单文件快速响应，旋转检测关闭，施加上传限制

## 设计方案

采用 **配置档案（Profile）+ 上传验证器** 模式。保持一套 OCR 引擎代码，不拆分类、不引入抽象工厂。

## 新增文件

### `app/core/ocr_profile.py`

定义 `OCRProfile` frozen dataclass，包含：

| 字段 | 说明 |
|------|------|
| use_gpu | 本地 profile 基线为 `True`，production 基线为 `False`，由 `OCR_USE_GPU` 配置覆盖；`cloud_api` 启动校验强制要求 `OCR_USE_GPU=false`。实际本地 GPU 能力仍由 Windows PaddleX HTTP 服务承担 |
| max_workers | OCR 并发线程数 |
| timeout_seconds | 单次 OCR 超时 |
| min_image_width | 图片最小宽度（小于此值会放大） |
| enable_rotation | 旋转候选检测开关 |
| enable_ai_correction | AI 纠错开关（预留） |
| allowed_source_types | 允许的文件类型 |
| max_pdf_pages | PDF 最大页数限制（0=不限） |
| max_upload_bytes | 单文件上传大小限制 |
| max_batch_files | 批量上传文件数限制（0=不限） |

两套预设档案通过 `get_ocr_profile()` 按部署档案选择：

| 参数 | local_import | cloud_api / production |
|------|-------------------|------------|
| use_gpu | True | False |
| max_workers | 2 | 1 |
| timeout_seconds | 1200 | 300 |
| min_image_width | 1500 | 1200 |
| enable_rotation | True | False |
| allowed_source_types | pdf, excel, image, txt | pdf, image, txt |
| max_pdf_pages | 不限 | 30 |
| max_upload_bytes | 不限（0） | 5MB |
| max_batch_files | 不限 | 1 |

选择逻辑：规范值为 `DEPLOYMENT_PROFILE=local_import|cloud_api`；旧 `DEPLOY_PROFILE=local|production` 仅兼容且与规范值冲突时启动失败。生产环境要求 `APP_ENV=production` 与 `DEPLOYMENT_PROFILE=cloud_api` 配套。

> **实际 HTTP 上传边界（2026-12-29 源码核对）：** 表内值属于 `OCRProfile` / `UploadValidator` 策略，不等于路由的完整行为。App pipeline/resume 与 Admin 单文件入口会先调用 `stream_to_temp()`，未传 `max_size` 时 PDF 默认受 `PDF_MAX_FILE_BYTES` 5MB 限制、其他格式默认受 `IMAGE_IMPORT_MAX_BYTES` 5MB 限制；因此 `local_import` 的 `max_upload_bytes=0` 并不表示默认 HTTP 上传无上限，需同时调整对应流式上限。`max_batch_files` 目前只是 profile 字段，`validate_batch_size()` 没有调用点；Admin 批量图片入口实际使用全局 `BATCH_IMAGE_MAX_FILES`（默认 100），不会按 `cloud_api` 的 `max_batch_files=1` 拒绝。PDF 页数则由后续 `validate_pdf_pages()` 继续执行 profile 上限。

### `app/services/upload_validator.py`

`UploadValidator` 类提供三个验证方法：

- `validate_file(filename, size, content_type)` — 验证文件类型和大小
- `validate_pdf_pages(total_pages)` — 验证 PDF 页数
- `validate_batch_size(file_count)` — 验证批量数量

超限返回 HTTP 400，提示"建议在本地导入后同步至云端"。

## 修改文件

下表为 2026-12-29 当前实现承接位置；2026-11 初始引入时的旧方法名记录保留在后续审计章节中。

| 文件 | 变更 |
|------|------|
| `app/core/config.py`、`app/core/deployment_profile.py` | 配置 `DEPLOYMENT_PROFILE` 规范字段与 `DEPLOY_PROFILE` 兼容字段，并在冲突或非法组合时启动失败 |
| `app/services/upload_validator.py`、`app/api/v1/imports.py`、`app/api/v1/admin_imports.py` | 上传入口接入文件类型、大小与 PDF 页数验证；批量数量验证方法尚未接入调用方 |
| `app/core/ocr_runtime_config.py` | 将 profile 与 OCR 配置合并为不可变 runtime config，供 Gateway/worker 使用 |
| `app/core/ocr_engine.py` | 使用 `min_image_width`、`enable_rotation`、检测阈值和 runtime backend 执行预处理与旋转候选 |
| `app/features/pipeline_scanned_inputs.py`、`app/features/ocr_adapter.py` | 非 `cloud_api` 扫描 PDF 使用 profile 超时、批大小与并发约束执行 OCR；`cloud_api` 在该入口显式拒绝，保留文本层提取边界 |
| `app/main.py`、`app/services/runtime_http_startup_diagnostics.py` | 启动诊断日志打印 profile、GPU、worker 和页数上限 |

## 初始实现审计记录（历史）

以下为初始实现后的审计结论，保留作演进证据；其中旧包装器方法名已在 OCR 引擎和 runtime 层重构中迁走：

1. **P0**：`_ocr_with_rotation_candidates()` 未读取 `enable_rotation`，production 环境仍执行旋转（每张图多 3 次推理）。修复：函数头判断 profile 开关，关闭时直接返回首次结果。
2. **P1**：`ocr_pages()` 和 `ocr_pages_with_boxes()` 的 `max_workers` 仍读 `settings.OCR_MAX_WORKERS`。修复：改为 `get_ocr_profile().max_workers`。
3. **P1**：图片分支中 `settings.IMAGE_IMPORT_MAX_BYTES` 与 validator 重复检查。修复：删除冗余硬编码检查。

## 已知遗留

- `cloud_api` 的 PDF 提取不会自动调用 `OCRGateway.recognize_pages()`：文本层不足 100 字符时前置 OCR 入口直接拒绝，空 blocks 导入失败，非空稀疏 blocks 继续后续管线但不会自动整页视觉重建；图片/批量图片的 Gateway 路径与此独立。
- `enable_ai_correction` 字段未被消费（pipeline 使用 OCRFixRouter 统一管理纠错路由，不再依赖此开关；旧版 `ocr_correction.py` 已精简为向后兼容包装）
- 旧 `/api/v1/import/upload`、`/api/v1/import/image/upload` 等入口已完全移除，不再提供 410 过渡路由；当前上传入口为 App `/api/v1/import/pipeline/upload` 与 Admin `/api/admin/v1/imports/*`
- OCR 检测阈值参数（det_db_thresh 等）未纳入 profile（两环境当前用相同值）

## 验证方式

- `APP_ENV=development` + `DEPLOYMENT_PROFILE=local_import` + `OCR_EXECUTION_BACKEND=paddlex_http` → local profile 的 `UploadValidator` 不设大小上限，但 HTTP 流式接收仍默认限制 PDF 5MB；除非另调流式上限，否则“上传大 PDF 不受限”不成立。OCR 2 线程 + Windows PaddleX GPU 服务 + 旋转检测；WSL 内 CUDA 不可用
- `APP_ENV=production` + `DEPLOYMENT_PROFILE=cloud_api` → production profile 校验 >5MB 文件、>30 页 PDF 与 `.xlsx`；流式入口可能更早按 5MB 拒绝。OCR 1 线程 + CPU + 无旋转；批量图片实际仍以 `BATCH_IMAGE_MAX_FILES=100` 为入口上限，而非 profile 的 1
- `测试套件 1474 passed` 为 2026-06 P8 当时统计（24 pre-existing failures 非 P8 引入），不是 2026-12-29 的完整复测结果
- P6 新增性能 Profile：每个 stage 独立记录耗时/AI调用/tokens/缓存命中率，通过 diagnostics.performance_profile 暴露

---

## 相关链接

- [[docs/architecture/SYSTEM_ARCHITECTURE.md|SYSTEM_ARCHITECTURE]] — 系统架构
- [[docs/architecture/PRODUCTION_ARCH.md|PRODUCTION_ARCH]] — 生产架构
- [[docs/architecture/API_ROUTER_STRUCTURE.md|API_ROUTER_STRUCTURE]] — 路由结构
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/architecture/OCR_FLOW.md|OCR_FLOW]] — OCR 导入流程
