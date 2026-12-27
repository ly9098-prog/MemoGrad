---
title: 生产架构：单节点 K3s 与管道历史边界
type: reference
status: reference
owner: deploy
updated: 2026-12-28
tags: [architecture, deploy, ci, ocr, history]
canonical: true
---

# 生产架构：单节点 K3s 与管道历史边界

> 2026-12-28 校正。本文前半部分给出当前生产入口；后半部分保留 2026-06-24 的三层 CI Gate / 四层 Pipeline 原文，仅用于追溯历史决策。

## 当前生产架构（2026-12-28）

- **运行入口**：单节点 K3s v1.37.4+k3s1，单 server；K3s 内置 SQLite 只承载集群控制面。业务数据仍使用 PostgreSQL 15/pgvector，缓存/队列使用 Redis 7。旧 Compose 仅作回退资料。
- **8 个 Deployment**：`postgres`、`redis`、`app`、`worker`、`scheduler`、`admin`、`web`、`nginx`。`admin` 与 `web` 共用前端镜像、按域名入口运行；`app` 是 HTTP API，`worker` 消费异步任务，`scheduler` 负责周期任务、导出与通知派发/邮件投递。
- **可选 OCR 进程**：`app.ocr_worker.daemon` 可在独立环境轮询远程 OCR 任务；当前 K3s 8 个 Deployment 不包含该进程，`worker` 显式配置 `OCR_EXECUTION_BACKEND=disabled`。OCR 能力受配置控制，核心刷题不依赖 OCR 或外部 AI。
- **发布链**：GitHub Actions `deploy.yml` 在 release tag 固定 commit 后构建并发布两个固定 digest 镜像，经受限 SSH 网关上传到服务器，由 `release.py` 停写、备份、轮换应用镜像并按顺序恢复；部署不自动执行 Schema 迁移。
- **CI**：当前仓库只有 4 个 workflow：`ci.yml`、`reliability.yml`、`deploy.yml`、`publish-images.yml`。旧文档中的 `run_pipeline_ci.py`、OPTIONS/STRUCTURE/OCR 三层 gate 和“OCR deprecated / 11 tests fail”已不存在，不能据此运行命令或判断当前门禁。
- **当前操作入口**：[部署与运维](../operations/README.md)、[K3s 迁移运行手册](../operations/k3s-single-node-migration.md)、[GitHub Actions 发布](../operations/k3s-github-actions.md)、[部署方案](../project/DEPLOY_PLAN.md)、[当前实现快照](../project/CURRENT_STATE.md)。
- **OCR 当前参考**：[OCR 流程](OCR_FLOW.md)、[OCR 管线架构](OCR_PIPELINE_ARCHITECTURE.md)、[OCR 策略](../ai/OCR_STRATEGY.md)、[OCR 运维](../ocr/OPERATIONS.md)。2026-07-19 的审计快照单独保留为[OCR 历史状态](../audit/ocr_pipeline/CURRENT_STATE.md)。

> **以下为 2026-06-24 历史原文。** 它记录了当时的选项提取、结构冻结与 OCR degraded 方案，不代表 2026-12-28 的 CI、生产部署或 OCR 状态；保留原文用于追溯决策，不得把其中的命令、测试数或状态当成当前验收结果。

---

## 历史记录：CI 三层 Gate 结构

```
┌─────────────────────────────────────────────────────────────┐
│                    CI Runner (run_pipeline_ci.py)            │
│                                                             │
│  python run_pipeline_ci.py                                  │
│                                                             │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  Tier 1: OPTIONS (options_pipeline)       36 tests  │   │
│  │  ► 必须 100% pass                                     │   │
│  │  ► failure = CI fail                                  │   │
│  │  ► pytest -m "options_pipeline"                       │   │
│  │  └─ test_options_never_dropped.py (15 defense tests)  │   │
│  │     test_question_normalizer.py (21 pipeline tests)   │   │
│  └──────────────────────────────────────────────────────┘   │
│                            │                                 │
│                            ▼                                 │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  Tier 2: STRUCTURE (not ocr_deprecated)  1058 tests  │   │
│  │  ► 必须 100% pass                                     │   │
│  │  ► failure = CI fail                                  │   │
│  │  ► pytest -m "not ocr_deprecated"                     │   │
│  │  └─ 包括: splitter / normalizer / freeze / analyze    │   │
│  └──────────────────────────────────────────────────────┘   │
│                            │                                 │
│                            ▼                                 │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  Tier 3: OCR (ocr_dependency)              11 tests   │   │
│  │  ► failure = allowed (ignored in gate)                 │   │
│  │  ► 仅标记 degraded                                     │   │
│  │  ► pytest -m "ocr_dependency" (xfail allowed)          │   │
│  │  └─ 已知失败: OCR service deprecation (非 pipeline bug)│
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

### Gate 规则

| Tier | Marker | CI Gate | Failure 处理 |
|------|--------|---------|-------------|
| OPTIONS | `options_pipeline` | ✅ Hard gate | CI fail |
| STRUCTURE | `not ocr_deprecated` | ✅ Hard gate | CI fail |
| OCR | `ocr_dependency` | ⚠️ Degraded-OK | Logged, non-blocking |

### 运行方式

```bash
# CI 入口 (推荐)
python run_pipeline_ci.py

# 或直接 pytest
pytest -m "options_pipeline"                          # Tier 1
pytest -m "not ocr_deprecated"                        # Tier 2
pytest -m "ocr_dependency"                            # Tier 3

# 全部 (含已知 OCR 失败)
pytest
```

---

## 历史记录：Pipeline Runtime Flow (4-Layer SSOT Architecture)

```
                                raw_blocks
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────┐
│  Layer 0: Structure Freeze Layer                         │
│  ┌────────────────────────────────────────────────────┐  │
│  │  frozen_option_registry (page→options)             │  │
│  │  当 frozen_options 存在时，跳过所有 regex 提取      │  │
│  │  保证:layout spatial data > regex extraction        │  │
│  └────────────────────────────────────────────────────┘  │
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────┐
│  Layer 1: Question Type Classifier (question_type_classifier.py)
│                                                          │
│  ┌────────────────────────────────────────────────────┐  │
│  │  SSOT (Single Source of Truth)                     │  │
│  │                                                    │  │
│  │  detect_options_from_text(raw_text) → bool         │  │
│  │    ├─ Method 1: 标准行首 A./B./C./D.              │  │
│  │    ├─ Method 2: 行内选项 A.xxx B.xxx               │  │
│  │    ├─ Method 3: 编号选项 (1)(2)(3)(4)              │  │
│  │    ├─ Method 4: 圈号 ①②③④                       │  │
│  │    ├─ Method 5: 显式关键词                          │  │
│  │    ├─ Method 6: 断裂 OCR 容错                      │  │
│  │    └─ Method 7: 宽格式 A  xxx                      │  │
│  │                                                    │  │
│  │  extract_options_from_text(raw_text) → {key:text}  │  │
│  │    ├─ Method 1: 逐行 A. xxx                       │  │
│  │    ├─ Method 2: 圈号 ①. xxx → A                   │  │
│  │    ├─ Method 3: 宽格式 A  xxx                     │  │
│  │    └─ Method 4: 行内 A.xxx B.xxx                  │  │
│  │                                                    │  │
│  │  classify() → {has_options, reason, confidence}     │  │
│  │    ├─ Priority 1: is_frozen → has_options=True     │  │
│  │    ├─ Priority 2: detect_options → True            │  │
│  │    ├─ Priority 3: splitter content → True          │  │
│  │    └─ Priority 4: default → False                  │  │
│  └────────────────────────────────────────────────────┘  │
│                                                          │
│  ★ ★ ★ ★  SSOT 位置  ★ ★ ★ ★                            │
│  detect_options_from_text 和 extract_options_from_text    │
│  是 pipeline 中唯一的选项检测/提取入口。                   │
│  所有 fallback (splitter / normalizer) 必须委托到此。      │
└──────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────┐
│  Layer 2: Question Splitter (question_splitter.py)       │
│                                                          │
│  职责: 切分题号 + 识别选项边界                             │
│  - 题号检测: 7种正则模式                                  │
│  - 选项提取: 委托 SSOT (extract_options_from_text)        │
│  - 行续接: 选项内容跨行拼接 (splitter 专属)                │
│  - OCR 容错: 8→B, 6→B, 0→D, Ｏ→D                       │
│  - 双栏合并检测 + 跨页恢复                                │
│  - 输出 option_lines + has_options                       │
│                                                          │
│  ❌ 不允许: 在 splitter 内复制 SSOT 检测逻辑              │
└──────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────┐
│  Layer 3: Question Normalizer (question_normalizer.py)   │
│                                                          │
│  职责: 标准化 + 类型推断 + 选项引擎                        │
│  - 调用 classify() → has_options gate                    │
│  - options 来源 (优先级):                                 │
│    ① blank_option_groups → 空 (多空选择题)                │
│    ② option_lines → 直接使用 splitter 结果                │
│    ③ SSOT fallback → extract_options_from_text()         │
│  - question_type 推断                                    │
│    ① 多空选择 → multi_blank_choice                       │
│    ② 有选项 → single_choice (classifier 可覆盖)           │
│    ③ 无选项 → subjective                                 │
│  - 标准化: stem / options / answer / explanation          │
│                                                          │
│  ❌ 不允许: 重新引入 fallback extraction 分支             │
└──────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────┐
│  Post-Stage: OPTIONS ENFORCEMENT (pipeline_orchestrator)  │
│                                                          │
│  detect_options_from_text(raw_text) == True 但 options    │
│  为空时 → 发出 [OPTIONS-ENFORCE] 警告 + risk_flags        │
│                                                          │
│  这是最后的防御线 (不修复/不注入, 仅告警)                  │
└──────────────────────────────────────────────────────────┘
                                    │
                                    ▼
                           normalized_questions
```

---

## 历史记录：SSOT 位置与引用关系

```
question_type_classifier.py           ← SSOT (唯一真相源)
  ├── detect_options_from_text()       ← 检测, 7 种模式
  └── extract_options_from_text()      ← 提取, 4 种方法
         ▲                    ▲
         │                    │
         │                    └──────────┐
         │                               │
  question_splitter.py          question_normalizer.py
  └── _extract_options()        └── _extract_fallback_options()
       委托 SSOT 宽模式提取             直接委托 SSOT
  └── scan_entire_block()
       委托 SSOT 全文扫描
```

### 不变式 (Invariant)

```python
detect_options_from_text(raw_text) == True
⇒ extract_options_from_text(raw_text) != {}
```

违反 → pipeline bug → `[OPTIONS-ENFORCE]` 告警触发。

---

## 历史记录：OCR Degraded Dependency（已失效）

```
┌──────────────────────────────────────────────┐
│           OCR 服务 (PaddleOCR)                │
│                                              │
│  已废弃 (deprecated)                          │
│  - 11 个已知测试失败                          │
│  - 不影响 options/structure pipeline          │
│  - 不影响核心刷题流程                          │
│                                              │
│  标记: pytest.mark.ocr_deprecated             │
│        pytest.mark.ocr_dependency             │
│                                              │
│  CI 行为:                                    │
│  - ocr_dependency gateway: DEGRADED-OK       │
│  - 不阻塞 CI                                  │
│  - 仅记录 degraded 状态                       │
└──────────────────────────────────────────────┘
```

### 隔离机制

1. **pytest marker 隔离**: `ocr_deprecated` + `ocr_dependency`
2. **CI runner 三层 Gate**: OCR tier failure = allowed
3. **pytest.ini**: `addopts = -v --tb=short` (默认不跳过, 但 CI gate 不依赖)
4. **运行时隔离**: `OCR_ENABLED=false` 可完全禁用 OCR 服务 (不影响刷题)

---

## 历史记录：2026-06-24 系统状态（已失效）

| 维度 | 状态 | 说明 |
|------|------|------|
| Options Pipeline | 🟢 Production Ready | 36 项防御测试全部通过, 不变式验证通过 |
| Structure Pipeline | 🟢 Production Ready | 1058 项测试全部通过 |
| OCR Service | 🔴 Deprecated | 11 项失败, 被隔离, 不影响核心流程 |
| CI Gate | 🟢 Operational | 三层结构: OPTIONS(硬) / STRUCTURE(硬) / OCR(退化允许) |
| SSOT | 🟢 Clean | 所有 fallback 正确委托, 无重复检测分支 |

---

## 相关链接

- [SYSTEM_ARCHITECTURE](SYSTEM_ARCHITECTURE.md) — 系统架构
- [API_ROUTER_STRUCTURE](API_ROUTER_STRUCTURE.md) — 路由结构
- [PROJECT_RULES](../project/PROJECT_RULES.md) — 长期项目规则
- [部署与运维](../operations/README.md) — 当前 K3s、发布与回退
- [DEPLOY_PLAN](../project/DEPLOY_PLAN.md) — 部署架构与旧 Compose 回退
- [DEPLOY_CHANGELOG](../project/DEPLOY_CHANGELOG.md) — 生产发布与部署变更记录
- [DEPLOY_BUGS_HISTORY](../project/DEPLOY_BUGS_HISTORY.md) — 部署问题与修复记录
- [REDIS_USAGE](REDIS_USAGE.md) — Redis 使用边界
