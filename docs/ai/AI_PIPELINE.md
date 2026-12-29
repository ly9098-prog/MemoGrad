# AI Pipeline

> OpenAI-compatible 网关直连方案（Qwen / GLM 等，模型由 Admin API 配置于数据库 `admin_ai_model_configs`），无 langchain/llamaindex，一次请求一次调用。
>
> 2026-12-29 核对：导入管线当前为 27 阶段；错题复盘走 `POST /api/v1/ai/error-analysis` 与当前 grounded Prompt；用户侧计费 AI 入口经用户 Token 预算预留，导入 OCR/修复使用独立全局预算。下文 2026-06 的旧阶段数和问题清单仅保留作历史评估。

---

## 当前实现

### 架构

```
用户请求 → Service 编排 → 构造 Prompt → OpenAI-compatible 网关（模型由 admin_ai_model_configs 决定）→ 解析 JSON → 缓存 → 返回
```

### 模块分布

| 文件 | 职责 |
|---|---|
| `app/ai/client.py` | httpx 异步客户端，单例，封装 `/v1/chat/completions` |
| `app/ai/prompts.py` | `SYSTEM_PROMPTS`、错题复盘 v5、学习建议、summary、导入修复/补全/结构化、OCR 纠错与代码修复 Prompt |
| `app/ai/prompts_learning.py` | 错题本 AI 洞察 v2、讲解、错因分析、学习报告 Prompt |
| `app/ai/prompts_408_teacher.py` | 408 专项 AI 老师固定动作 Prompt（`408-teacher-v10-complete-points`） |
| `app/ai/context.py` | 上下文构建（仅传必要信息） |
| `app/ai/fallback.py` | API 不可用时的降级静态响应 |
| `app/services/ai_service.py` | 基础编排层：analyze_error / generate_advice |
| `app/services/ai_learning_service.py` | AI 学习引擎：讲解、规则推荐、学习报告、错因分析、用户 Token 预算预留与结算 |
| `app/services/ai_teacher_408_service.py` | 408 专项 AI 老师：固定动作上下文、模型调用与结果修复 |
| `app/features/question_pipeline.py` | 题目标准化入口（保留 `QuestionNormalizer` + 向后兼容重导出）；AI/导入逻辑已拆至 4 个子模块（P5-3） |
| `app/features/question_ai_complete.py` | ✅ P5-3 拆出：AI 补全 + 批量补全 |
| `app/features/question_ai_enrich.py` | ✅ P5-3 拆出：AI 丰富 |
| `app/features/question_draft_generator.py` | ✅ P5-3 拆出：AI 生成草稿 |
| `app/features/question_import_writer.py` | ✅ P5-3 拆出：Excel/PDF 导入 + 审核操作 |
| `app/features/pipeline_orchestrator.py` | 27 阶段管线编排；阶段元数据 SSOT 为 `pipeline_definition.py` |
| `app/features/pipeline_stages/` | 多个独立 stage 模块，按 `PipelineDefinition` 调度 |
| `app/features/ai_safety.py` | ✅ P0 新增：AI 编辑安全门禁（diff 记录 + 版本回退 + 代码/中文/选项保护） |
| `app/features/ocr_failure_analyzer.py` | ✅ P6-3 新增：16 种失败分类 + 自动归因 |
| `app/api/v1/ai.py` | 路由：错题复盘、学习建议、讲解/推荐/报告/错因分析、408 老师与反馈 |

### 关键细节

**客户端** (`client.py`)
- 模型由 `admin_ai_model_configs` 数据库配置解析（历史默认 `deepseek-chat` 已移除），temperature=0.3
- 超时 60 秒（`AI_TIMEOUT`）
- `is_available()` 检查 API key 是否为非空且非占位符

**基础 AI 服务** (`ai_service.py`)
- `POST /api/v1/ai/error-analysis`：错题复盘（当前 Prompt 版本 `v5-grounded-regeneration`），另有 `/error-analysis/availability`、`GET /error-analysis/status/{wrong_question_id}`、`POST /error-analysis/prewarm`、`POST /error-analysis/recover`
- `POST /api/v1/ai/study-advice`：基于最近错题统计生成学习建议
- 基础服务仍是一次请求一次 LLM 调用；模型不可用时返回 fallback

**AI 学习引擎** (`ai_learning_service.py`)
- `POST /api/v1/ai/explain`：题目讲解
- `POST /api/v1/ai/recommend`：相似题推荐，当前为规则推荐，`tokens_used=0`
- `POST /api/v1/ai/report`：学习报告
- `POST /api/v1/ai/analyze-mistake`：错因分析
- 用户级额度从 `user_ai_policy_defaults` / `user_ai_policy_overrides` 解析，模型调用前统一经 `reserve_token_budget` 原子预留并按实际用量结算；markdown code fence JSON 解析兜底仍保留

**408 专项 AI 老师**
- `GET /api/v1/ai/408-teacher/actions`、`POST /api/v1/ai/408-teacher`：只接受固定动作，Prompt 版本 `408-teacher-v10-complete-points`
- `POST /api/v1/ai/feedback`：记录 AI 结果反馈

**降级策略** (`fallback.py`)
- 静态 fallback 覆盖错题分析、学习建议、讲解、学习报告等场景
- 触发条件：API key 未配置 / 请求抛 RuntimeError / token 限额用尽
- 返回结果前端可正常渲染，用户无感知

**错题分析缓存**
- 基础 `error-analysis` 结果存入 `WrongQuestion.ai_analysis`（JSON 列）
- 同一错题二次请求直接返回 `from_cache=True`，不调 API
- 当前缓存是否新鲜由题目材料、作答事实、Prompt 版本和模型配置 revision 共同判断；详情回看只在材料一致时恢复已保存分析，详见 [AI_ANALYSIS_COMPATIBILITY.md](../architecture/AI_ANALYSIS_COMPATIBILITY.md)

**错题分析作答事实锚定**（`app/ai/answer_grounding.py`，2026-09-17 引入）
- 服务端先确定性推导漏选/错选事实（`missing_items` / `extra_items`），作为唯一答案事实源注入 prompt；当前分析 Prompt 版本为 `v5-grounded-regeneration`，LLM 不得重新推断
- 生成后校验模型回填的 `answer_check` 与服务端事实一致，且 `mistake_diagnosis` 不与漏选/错选事实矛盾；不一致时 fail-closed，改用确定性修复内容（`grounding_guard=repaired`）并缓存，不重复付费调用
- 错题作答版本与题目当前版本不一致时做语义漂移守卫：历史版本答案语义无法映射到当前版本则返回版本提示分析（`revision_guarded`），不误判新选项
- 展示的"作答核对"首句始终由服务端生成，模型只补充教学解释

**调用记录**
- AI 调用写入 `ai_chats` 表（session_type / messages / response / tokens / duration_ms / context_snapshot）
- 用于成本核算和调用审计

> 2026-12-29 核对：端点、Prompt 版本、408 固定动作与用户 Token 预算预留已按当前源码更新；2026-05-31 的 Stage 13 编号仅属于旧导入流程。

### 已实现但边界需注意

- **用户侧 token 限额覆盖计费入口**：`ai_learning_service.py` 与基础 `ai_service.py` 的 `error-analysis`（含 prewarm/recover，缓存命中不计）/ `study-advice` 均在调用模型前通过 `reserve_token_budget` 准入；超限时 error-analysis 返回 `error_code=ai_quota_exceeded`、`retryable=false` 的降级结果（prewarm 不重试），study-advice 返回降级建议。导入 OCR/修复的全局 token 预算仍由 `app.features.token_budget` 独立管理。
- **summary Prompt 仍未接入基础路由**：`prompts.py` 中存在 `build_summary`，当前无 `/ai/summary` 路由。
- **基础 AI JSON 解析仍较弱**：`ai_service.py` 直接 `json.loads`，失败后包裹原始文本；AI 学习引擎与结构化输出路径已有 code fence / JSON 对象提取兜底。

---

## 当前边界（2026-12-29）

1. **summary 未接入** — Prompt 已定义但无 `/ai/summary` 路由。
2. **study_advice 无追问记忆** — 每次调用都是独立请求，不传递历史对话。
3. **基础 AI JSON 解析仍较弱** — 非标准 JSON 可能只能保留原始文本，前端需容忍降级结果。
4. **不提供流式/Tool Calling** — 输出按单次请求返回；模型不可用时按约定 fallback，不阻塞核心刷题。
5. **真实外部模型可用性与成本需环境验收** — 静态文档和本地替身测试不代表生产供应商 SLA 或真实额度行为。

---

## 历史扩展草案（2026-06，不作为当前计划）

### Phase 1 — 基础 AI 服务补齐（1-2 天）

- **JSON 解析增强**
  - 复用 `_parse_json_response` 思路，从 markdown 代码块提取 JSON
  - 兜底用正则提取 `{...}` 结构

### Phase 2 — 功能完善（1-2 天）

- **summary 接口上线**
  - 新增 `POST /api/v1/ai/summary` 路由
  - 输出：按科目/时间段汇总薄弱知识点、推荐复习重点
- **study_advice 增加简单上下文**
  - 携带最近 3 次建议记录摘要，不传完整历史
  - 避免重复建议同一知识点

### Phase 3 — 体验优化（持续）

- **重试 1 次**：遇到 5xx 或网络错误时重试 1 次后再降级
- **取消缓存过期**：`WrongQuestion.ai_analysis` 缓存增加 `cached_at` 时间戳，超过 30 天允许重新分析
- **前端反馈**：接口返回 `{..., estimated_wait_ms: int}`，小程序显示进度提示

---

## 导入管线 AI 架构

### 设计原则

1. **OCR 与 AI 解耦** — OCR 只负责文本提取，AI 只负责修复/补全
2. **AI 仅用于修复/补全/结构化增强** — 禁止将所有内容直接丢给 LLM
3. **优先规则解析** — 规则能解决的问题不用 AI
4. **Prompt 集中管理** — 运行时 Prompt 位于 `backend/app/ai/prompts*.py`，Admin 可覆盖的条目存于 `admin_ai_configs`；Agent/开发 Prompt 位于 `/prompts/`
5. **AI 能力必须可关闭** — 关闭后不影响核心导入流程

### 管线中的 AI 模块（2026-12-29 更新：27 阶段管线）

规范阶段完整顺序见 [PIPELINE_ORCHESTRATOR_COMPATIBILITY.md](../architecture/PIPELINE_ORCHESTRATOR_COMPATIBILITY.md) 与 `pipeline_definition.py`；与 AI 直接相关的阶段如下：

| 阶段 | 模块 | AI 使用 | 触发条件 |
|------|------|---------|---------|
| [4] ocr_correction | OCRFixRouter | ✅ PaddleOCR-VL → LLM（Qwen/GLM）→ Rule | 噪声/结构异常/低置信度触发 |
| [15] code_language_noise_clean | 代码语言噪声层 | 规则为主，按配置启用 | 检测到语言标识/噪声时 |
| [16] code_structure_reconstruct | 代码结构重建 | 规则优先，必要时调用结构修复 Prompt | 代码结构损坏且阶段启用 |
| [20] repair | AIRepairService | ✅ LLM 修复（Qwen/GLM） | 规则无法解析的低置信度题目 |
| [21] ai_validation | AI 验证 | ✅ LLM 验证（Qwen/GLM） | repair 后补充验证 |
| 其余 22 阶段 | extract / layout / split / match / schema / batch / vision / review 等 | 不以 LLM 作为主决策 | 规则、视觉处理或人工审核；条件阶段按 runtime options 开关 |
| — | pipeline_artifacts / quality_report / ocr_failure_analyzer | 不使用 | 显式 resumable artifacts、风险分布/性能 Profile 与失败归因 |

### AI 触发流程

```
规则与结构阶段 → 直接输出，不调用 AI；条件阶段按 runtime options 启用
       │
       ├─ [4] ocr_correction: 噪声/结构异常/低置信度 → OCRFixRouter
       │    PaddleOCR-VL（链首，外部高精 OCR API）
       │      → LLM（Qwen/GLM）纯文本纠错
       │        → Rule（原样返回，不阻塞）
       │  每次编辑经过 AI Safety Gate（diff 记录 + 代码/中文/选项保护）
       │
       ├─ [16] code_structure_reconstruct（条件启用）→ 代码结构恢复与安全门禁
       │
       ├─ [20] repair: 规则标准化后仍有低置信度题 → AIRepairService
       │    高置信度题（>0.95）跳过 AI 修复
       │    AI 修复成功 → 标记 confidence 后进入审核
       │    AI 修复失败 → 标记 unrepaired 后进入审核（人工处理）
       │
       ├─ [21] ai_validation: repair 后补充 AI 验证
       │
       └─ question_pipeline (complete/enrich): 导入后 AI 补全/丰富（可选）
```

### Token 控制策略

- AI 调用集中在 `ocr_correction`、条件代码修复、`repair`、`ai_validation` 和导入后 complete/enrich
- `ocr_correction` 使用独立全局 token budget，auto 模式仅命中触发条件时调用
- `repair` 高置信度题（>0.95）跳过 AI 修复
- 可配置日/月限额，超限后静默跳过
- 修复结果计入 `ai_chats` 表审计
- `ai_safety.py` 对所有 AI 编辑记录可审计的 `AIEditTrace`（模型、变更前后、diff）

---

### 明确不做的（2026-06-21 更新）

- ❌ Streaming 输出（小程序不适合流式渲染）
- ❌ LangChain / Agent / Tool Calling
- ❌ 对话历史无限保留（只保留最近 20 条）
- ❌ 用户自定义 Prompt
- ❌ LLM 输出缓存（每次 AI 调用独立，缓存会导致陈旧结果无法更新）
- ❌ 纯 AI 自动入库（所有导入必须经过 question_imports + 人工确认）
- ❌ 完全移除旧版 `ocr_correction.py`（保留 171 行向后兼容包装，可安全删除但需验证外部调用方）

---

## 相关链接

- [[docs/ai/OCR_STRATEGY.md|OCR_STRATEGY]] — OCR 策略
- [[docs/ai/STANDARDIZATION_FLOW.md|STANDARDIZATION_FLOW]] — 标准化流程
- [[docs/ai/AI_DEBUG_RULES.md|AI_DEBUG_RULES]] — AI 调试规则
- [[docs/backend/ai-prompts.md|ai-prompts]] — AI Prompt 事实
- [[docs/architecture/OCR_FLOW.md|OCR_FLOW]] — OCR 导入流程
