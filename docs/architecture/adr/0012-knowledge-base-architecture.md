# ADR-0012: Markdown 知识库与零依赖检索层

- **Status**: Accepted（2026-12-28 补充 Git 跟踪实施状态）
- **Date**: 2026-12-12
- **Scope**: `docs/`、`scripts/docs/`
- **Related**: [知识库维护规范](../../MAINTENANCE.md)、[当前实现快照](../../project/CURRENT_STATE.md)

> 2026-12-28 实施补充：本 ADR 原始上下文记录的是重构启动时 `docs/` 仍被忽略的状态。后续用户明确要求恢复并跟踪文档；当前 `.gitignore` 已选择性放行 Markdown、两份 `_meta` JSON 与 `scripts/docs` 工具，`docs/` 有 520 个已跟踪文件。ADR 的“持续分层与可校验”决策不变，但“新增 Markdown 默认不进入 Git”的限制已被本次实施更新取代；历史上下文保留用于解释 2026-12-12 的重构基线。

## Context

`docs/` 原有 299 篇 Markdown、约 5.6 万行、161MB 证据资产。`docs/INDEX.md` 为 25KB、320 行，只覆盖 151/299 个文件，并把当前事实、历史发布、计划、审计、兼容入口和证据混在同一层。结果是：

- 读者要先读长索引，再猜权威文档；
- 同一事实在根目录 stub、旧 Wiki、项目规则和历史记录中重复；
- 账号密码、Alembic head、部署状态等事实出现互相矛盾的表述；
- 长文（2,071 行 PDF 审计、2,030 行 OCR 案例、1,712 行 Schema）难以定位；
- 新文档没有稳定元数据，无法生成可靠目录或做断链检查。

2026-12-12 外部调研确认了四项通用做法：按读者需求分层（Diátaxis）、docs-as-code、统一术语/风格、自动目录与链接检查。项目同时使用 Obsidian、GitHub 浏览和 Agent 检索；`/docs/` 仍被 `.gitignore` 忽略，引用中存在生产地址和大量二进制证据。

## Decision

1. **Markdown 仍是唯一正文格式**，不引入 MkDocs/Docusaurus 等站点框架。
2. **新增三层人工入口**：
   - `docs/README.md`：任务入口和检索命令；
   - `docs/INDEX.md`：高层路由和权威层级；
   - `docs/topics/*.md`：按任务组织的 MOC，只链接、不复制正文。
3. **新增机器层**：`scripts/docs/kb.py` 生成 `docs/_meta/catalog.*`、`search-index.json`、`catalog.md`、`health.md`、`agent-index.md`，并提供本地全文检索与断链/锚点检查。
4. **内容分层**：`current`、`reference`、`how-to`、`history`、`audit`、`plan`、`evidence`、`stub`。历史/计划/审计不再争夺“当前状态”。
5. **长文拆分**：超过 800 行或 100KB 的文档保留“索引 + 分册”结构；原证据不删除。
6. **事实核验**：代码、运行时 OpenAPI、数据库和实际配置高于文档；文档中的结论必须带日期/证据边界。
7. **不跟踪整个 `docs/`**：保留现有 `.gitignore`，避免把 161MB 证据、生产地址和本地日志直接带入 Git。是否选择性跟踪 KB 页面由维护者另行决定。

## Alternatives considered

| 方案 | 未采用原因 |
|---|---|
| 继续维护 25KB 单索引 | 覆盖不足、重复维护、不能自动检查 |
| MkDocs Material 静态站 | 需要新增构建/发布依赖；现有 Obsidian 与 Agent 检索可先用零依赖方案覆盖 |
| 把所有内容推倒重写 | 会丢失历史证据、部署上下文和日期语义；成本高且不可审计 |
| 直接把整个 `docs/` 强制加入 Git | 161MB 证据、生产路径和日志有泄露/噪声风险；不能为了“可提交”放开目录 |
| 只做 AI/向量检索 | 当前文档量不需要向量库；关键词 + 标题/章节/摘要已能达到毫秒级，且可解释 |

## Consequences

正向：

- 任务入口从 320 行索引降为 12 行任务表 + 主题 MOC；
- 检索在 353 篇 Markdown 上实测约 0.19–0.20 秒/次；
- 目录、断链、锚点、超长文和重复标题可重复检查；
- API/Schema/审计/OCR/迁移日志/AI 审计/Dashboard 规划均有索引和分册；
- 历史记录保留原日期与证据，不被“当前化”重写。

代价与限制：

- `docs/_meta/` 是生成文件，修改 Markdown 后必须重新 `build`；
- 新增文档需要被 `INDEX.md` 或主题 MOC 收录，否则会成为孤儿；
- 研究资料（Apple HIG 等）的 159 个缺失相对链接单独统计，不作为项目导航门禁；
- `/docs/` 的 Git 跟踪在 2026-12-12 基线时仍不一致，重构文件默认不会进入普通 `git status`（2026-12-28 规则与状态见“跟踪规则更正”）；
- “1000 倍”不是可复现指标；本 ADR 以入口缩短、0.2 秒级检索和可检查性作为验收。

## 2026-12-28 跟踪规则更正

- 当前 Git 跟踪目标是项目 Markdown 正文、`_meta/catalog.json`、`_meta/search-index.json` 和文档工具；并非把全部 161MB 原始证据重新加入待提交集合。
- 早期已跟踪的二进制证据继续由 Git 管理；`.gitignore` 不会因规则变化自动取消跟踪。是否清理这类历史资产须单独评估和授权。
- 新文档仍遵守标题/链接校验、生命周期与脱敏规则；实际跟踪状态以 `git ls-files docs` 和 `git status` 为准。

## Maintenance

- 每次代码/部署变更按 `docs/MAINTENANCE.md` 的触发矩阵同步正文；
- 每月查看 `docs/_meta/health.md`；
- 每季度复核 `CURRENT_STATE` 与核心 reference；
- 长文拆分不删除原文；旧锚点尽量保留或更新全部引用；
- 不把历史审计/计划直接改写成当前事实，必要时追加更正和替代链接。
