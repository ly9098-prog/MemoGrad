# 知识库维护规范

> 适用对象：项目维护者、文档维护 Agent、代码审查者。
> 生效日期：2026-12-12。本文定义“怎么写、放哪里、何时更新、如何验证”，不复制业务正文。

## 1. 目标与非目标

目标：

- 让读者在 **3 次点击或 1 条命令** 内找到当前事实；
- 让同一事实只有一个权威正文，历史记录保留但不再争夺“当前状态”；
- 让文档可以被机器建立目录、检索、检查断链和识别超长文；
- 让每次代码/部署变更都能明确映射到需要同步的文档。

非目标：

- 不追求“所有文档都重写一遍”；
- 不以文档行数、文件数或不可复现的“1000 倍”作为质量指标；
- 不把未实现计划写成承诺，不用旧审计替代当前运行事实；
- 不引入 MkDocs、Docusaurus 或其他站点框架，除非后续明确需要发布静态站点。

## 2. 外部方法与本项目取舍

2026-12-12 调研并核验了以下公开方法（链接当日可访问）：

| 来源 | 采用的原则 | 本项目的落地方式 |
|---|---|---|
| [Diátaxis](https://diataxis.fr/) | 按读者需求区分 tutorial / how-to / reference / explanation，避免一种文档承担全部目的 | 当前事实、操作指南、稳定参考、历史证据、计划、兼容入口分层；主题 MOC 按任务组织 |
| [Write the Docs: Docs as Code](https://www.writethedocs.org/guide/docs-as-code/) | 文档与代码同仓、可评审、可自动化检查 | 文档留在 `docs/`，使用统一命名、链接和 `scripts/docs/kb.py` 校验 |
| [Google Developer Documentation Style Guide](https://developers.google.com/style) | 面向任务、清晰标题、术语一致、少用含糊表达 | 页面先写“解决什么问题”，术语表统一 API/Admin/OCR/SM-2 等叫法 |
| [MkDocs Material Search](https://squidfunk.github.io/mkdocs-material/setup/setting-up-site-search/) | 全文搜索应覆盖标题、正文和章节，结果可直接定位 | 提供零依赖本地检索 CLI；未来若发布站点，可直接沿用现有目录和标题 |
| [lychee](https://github.com/lycheeverse/lychee) | 链接检查应自动化、可重复、区分外部与研究资料 | `kb.py check` 区分项目断链和研究资料断链；项目断链作为门禁 |
| [ADR](https://adr.github.io/) | 关键决策记录上下文、取舍和后果，历史决策不静默改写 | 架构决策保留在 `architecture/adr/`，新决定追加日期和替代关系 |

没有采用的做法：

- **没有**批量把所有文档改写成同一种模板。历史审计、部署证据和兼容记录需要保留原始上下文。
- **没有**引入静态站点构建依赖。当前 `docs/` 同时服务 Obsidian、GitHub 浏览和 Agent 检索；新增框架会增加安装、构建和发布成本。
- **没有**为了“短”删除证据。长审计和 OCR 案例拆成索引 + 分册，原始内容保留。

## 3. 内容类型

新建文档时先选类型；类型决定目录、标题和生命周期。

| 类型 | 回答的问题 | 典型位置 | 是否可当“当前事实” |
|---|---|---|---|
| `current` | 现在实现了什么、还有什么未验证 | `project/CURRENT_STATE.md` | 是，但须注明核验日期和来源 |
| `reference` | API、Schema、配置、规则、组件契约是什么 | `backend/`、`admin/`、`frontend/`、`architecture/` | 需与代码/运行时核对 |
| `how-to` | 如何部署、备份、排障、导入、测试 | `project/DEPLOY_*`、`ocr/OPERATIONS.md` | 否，按步骤执行前确认环境 |
| `history` | 某次变更/发布/故障发生了什么 | `project/*CHANGELOG*`、`project/BUGS_HISTORY.md`、`achieve/` | 否，作为日期快照 |
| `audit` | 某次只读审计的范围、证据和结论 | `audit/` | 否，作为证据 |
| `plan` | 计划做什么、为什么、风险是什么 | `planning/`、`*_PLAN.md` | 否，计划不是承诺 |
| `evidence` | 截图、日志、JSON、研究副本 | `*/evidence/`、`audit/evidence/` | 否，只证明当时环境 |
| `stub` | 兼容旧链接 | `docs/` 根目录短文件 | 否，必须指向正文 |

## 4. 生命周期与状态

文档状态使用以下词，不要自造近义词：

- `active`：当前维护，内容或链接应在变更时同步。
- `reference`：长期参考，允许日期较早，但修改相关代码前必须复核。
- `historical`：日期快照，不追改历史事实；如发现错误，追加更正说明。
- `proposed`：计划/方案，尚未实现，不得作为施工单或发布承诺。
- `frozen`：审计、验收或归档材料，只读保留。
- `superseded`：已被明确替代；保留原因和替代文档链接。
- `evidence`：原始证据，不承担解释职责。

纠正旧文档时：

1. 不删除原结论；
2. 在顶部或相邻位置加“YYYY-MM-DD 更正”；
3. 写清旧结论、当前事实、证据路径和替代文档；
4. 若旧文档仍会被检索到，降低其权威级别或移到历史归档，而不是让读者猜。

## 5. 权威与冲突规则

优先级从高到低：

1. 已部署代码、运行时 OpenAPI、实际数据库、真实配置和可复现证据；
2. 根 `AGENTS.md`、`docs/project/PROJECT_RULES.md`、当前用户授权与安全边界；
3. `docs/project/CURRENT_STATE.md` 及主题 MOC 指定的 canonical 文档；
4. 参考手册和日期快照；
5. 历史记录、计划、审计、外部研究副本。

同一事实禁止在两个正文各维护一份。出现重复时：

- 选一个“唯一正文”；
- 另一处改成短链接或明确的历史快照；
- 根目录兼容入口只保留标题、权威路径和维护规则；
- 生成目录可重复，因为它是机器索引，不是正文。

## 6. 新文档元数据

新文档建议带 YAML front matter；历史文档不强制回填，但 canonical 文档应补齐：

```yaml
---
title: 简短唯一标题
type: reference      # current | reference | how-to | history | audit | plan | evidence
status: active       # active | reference | historical | proposed | frozen | superseded | evidence
owner: backend
updated: 2026-12-12
tags: [api, auth]
canonical: true
---
```

规则：

- `title` 与一级标题一致；不要用“文档”“说明”“总结”作为唯一标题；
- `updated` 是最后实质更新时间，不是文件复制时间；
- `owner` 用模块名（`backend`、`admin`、`frontend`、`ocr`、`deploy`），不用个人姓名；
- `canonical: true` 只给当前正文；历史/证据文件不要标；
- 2026-12-29 静态核验：19 篇文档带 front matter，其中 7 篇已包含 `title/type/status/updated`；外部参考兼容页和本轮历史标记可能只保留部分字段。历史文档不强制回填，新增 canonical/reference 文档应尽量使用完整字段。

## 7. 写作结构

推荐顺序：

1. 一句话说明本文回答什么问题；
2. 状态/适用范围/更新日期；
3. 先给结论或操作入口；
4. 细节、边界、错误处理和证据；
5. 相关文档与维护触发。

硬性可读性要求：

- 一级标题只有一个；二级标题承担主要导航；
- 超过 12 行的表格或代码块前先给一句读法；
- 长清单按任务或领域分组，不按时间倾倒；
- 不使用“上面说过”“众所周知”“应该可以”等无法验证的表达；
- 结论旁给证据路径；无法确认的内容标“待确认/未验证”。

## 8. 拆分规则

触发条件（任一）：

- 超过 **800 行**；
- 超过 **100KB**；
- 一个页面同时承担索引、教程、完整 API/Schema 和历年记录；
- 读者需要滚动超过 3 屏才能找到当前操作入口。

拆分方式：

1. 原文件保留为 **≤160 行索引**：范围、状态、结论、分册目录、维护规则；
2. 分册按领域或稳定边界切分，不按“每 500 行”机械切割；
3. 每个分册有唯一标题、返回索引链接和自身适用范围；
4. 更新原文件锚点引用；如果无法保持旧锚点，至少更新仓库内所有引用；
5. 保留原始证据，不把拆出去的正文删掉；
6. 运行 `kb.py build`，确认目录和健康报告更新。

已完成的拆分：

| 原文档 | 新结构 |
|---|---|
| `backend/API_SPEC.md` | `backend/api/00-conventions.md` … `06-pomodoro-exam-formula-guest.md` |
| `backend/DB_SCHEMA.md` | `backend/db/00-registry.md` … `05-operations-exams.md` |
| `audit/question_imports_pdf_audit.md` | `audit/question_imports_pdf_audit/cases-*.md` |
| `ocr/OCR_FIX_CASES.md` | `ocr/ocr_fix_cases/case-01.md` … `case-06.md` |
| `ui-refactor/migration-report.md` | `ui-refactor/migration-report/part-01-foundation.md` … `part-05-governance.md` |
| `AI_DATA_AUDIT.md` | `audit/ai_data_audit/appendix-a-knowledge-points.md` … `appendix-d-reproduction-evidence.md` |
| `frontend/DASHBOARD_UI_OPTIMIZATION_PLAN.md` | `frontend/plans/dashboard-ui-optimization/00-*.md` … `04-*.md` |

保留为单文件的长文（已在目录/健康报告中标注）：

- `audit/PRODUCTION_DATABASE_FIELDS_2026-11-19.md`：按表排列的逐字段查阅清单，拆开反而增加跨表查找成本；它是历史快照，不是当前 schema。
- `admin/ADMIN_API_SPEC.md`：仍在 800 行阈值附近，且大量内部锚点被引用；先保持单文件，若继续增长再按认证/导入/题库/运维拆分。
- `project/DEPLOY_CHANGELOG.md`：按日期追加的发布历史；拆成季度文件会破坏现有日期检索，先用发布日期和目录检索。
- `project/BUGS_HISTORY.md`：按日期追加的跨模块缺陷历史；拆分历史正文会破坏稳定锚点，先用日期、标题和检索定位，再定期评估是否改为索引加分册。

## 9. 链接与命名

- 仓库内链接优先使用相对路径 Markdown：`[标题](path/to/doc.md)`；
- Obsidian wiki link 可用于已有笔记，但新增 canonical 导航优先 Markdown，便于 GitHub/脚本解析；
- 根目录兼容入口用 `docs/...` 绝对仓库路径；
- 标题锚点使用稳定英文或明确中文，不用“1.2.3”临时编号作为唯一锚点；
- 图片/证据链接必须相对当前文档可解析；指向被 `.gitignore` 排除且未纳入版本库的本地证据文件时单独统计为“本地证据链接”，不计入断链门禁，当前工作树缺失的条目会列在 `health.md` 中；第三方研究副本的缺失链接单独统计，不混入项目导航；
- 文件名使用小写 kebab-case；日期快照用 `_YYYY-MM-DD` 或目录名；`operations/releases/` 发布记录沿用 release ID 的 `-YYYY-MM-DD` 后缀，避免标题里堆版本号。

## 10. 更新触发矩阵

| 代码/运行变化 | 必须同步 |
|---|---|
| App API 路由/请求/响应 | `backend/API_SPEC.md` 索引 + 对应分册；必要时 `API_ROUTER_STRUCTURE` |
| Admin API | `admin/ADMIN_API_SPEC.md` |
| ORM/迁移/字段 | `backend/DB_SCHEMA.md` + 分册；Admin 表同步 Admin Schema |
| 认证/身份/绑定 | `auth/multi-identity-auth.md` + 当期 auth 记录 + `PROJECT_RULES` 的当前口径 |
| 用户协议/隐私版本、登录构建参数或协议发布预检 | `operations/client-consent-release.md` 唯一正文 + 根/前端 `AGENTS.md` + 相关 auth/运维入口；记录目标 SHA、实际包与镜像版本、后端有效值、旧客户端兼容/回退及三端登录验收，不以健康检查替代 |
| OCR/AI/导入 | `architecture/OCR_FLOW.md`、`ai/*`、`ocr/OPERATIONS.md` |
| 刷题/错题/复习 | 对应 architecture 兼容/历史文件、`backend` API 分册 |
| UI/设计系统/渲染 | `frontend/UI_RULES.md`、`COMPONENT_RULES`、`DESIGN_SYSTEM`、`render-invariant` |
| 部署/K3s/Compose/Nginx/环境变量 | `operations/README.md` + `operations/k3s-single-node-migration.md` + `project/DEPLOY_PLAN.md`（架构/回退） + 发布记录 |
| Bug 修复 | `project/BUGS_HISTORY.md` 或对应 debug 记录；先查旧案例 |
| 新长期决策 | `architecture/adr/`；在相关 MOC 加链接 |

## 11. 自动校验

工具：`scripts/docs/kb.py`（Python 标准库，无第三方依赖）。

```bash
python3 scripts/docs/kb.py build
python3 scripts/docs/kb.py check --strict
python3 scripts/docs/kb.py search "关键词" --json
python3 scripts/docs/kb.py list --lifecycle reference
```

输出：

- `docs/_meta/catalog.json`：机器目录；
- `docs/_meta/search-index.json`：检索元数据；
- `docs/_meta/catalog.md`：按目录的全量可读目录；
- `docs/_meta/health.md`：断链、锚点失配、本地证据链接（未入库，含本工作树缺失列表）、研究资料断链、超长文、重复标题、生命周期分布。
- `docs/_meta/agent-index.md`：Agent 最小阅读集、主题 MOC 和 canonical 文档清单。

门禁：

- 非研究类本地断链和本地锚点失配必须为 0；
- 指向未跟踪且被 `.gitignore` 排除文件的本地证据链接单独统计，不阻断门禁；`health.md` 中的“本工作树缺失”条目应核对证据是否已归档，长期未归档的在正文注明本地留存位置或待确认状态；
- 新增/修改的 canonical 文档必须有标题、状态和入口；
- 超过阈值的长文必须拆分或登记豁免原因；
- 生成的 catalogue/health 必须与当前 Markdown 同步。

## 12. 审查节奏

- **每次变更**：同步对应正文，运行 `build` + `check --strict`。
- **每月**：查看 `_meta/health.md` 的超长文、重复标题和旧 date 文档；处理仍被引用的过期入口。
- **每季度**：复核 `project/CURRENT_STATE.md` 与核心 reference 的实现一致性。
- **发布后**：更新部署记录和 `CURRENT_STATE` 的“已验证/未验证”边界；不要把“已提交”写成“已部署”。
- **审计后**：把结论放入审计/历史文件，把仍然有效的规则提炼到 reference，避免审计报告长期冒充规则。

## 13. 版本控制与备份

- `docs/` 曾整体被 `.gitignore` 忽略。当前规则放行 `docs/**/*.md`、`docs/_meta/catalog.json`、`docs/_meta/search-index.json`、`scripts/docs/README.md` 与 `scripts/docs/kb.py`；`.gitignore` 不会自动取消既有跟踪，因此早期纳入的图片、日志和 JSON 证据仍保持跟踪。2026-12-28 核验时 `docs/` 共 520 个已跟踪文件（365 个 Markdown、77 个 PNG、50 个 JSON、17 个日志及其他工具/脚本）；新增非 Markdown 证据仍须先审核是否可提交。修改前用 `git status`、`git ls-files` 与 `git check-ignore -v <path>` 确认。
- 大批量重构前创建目录级备份；本次重构前的快照为 `/tmp/postgraduate-ai-docs-20261212.tar.gz`（本机临时备份，不作为仓库交付物）。
- 不提交真实 `.env`、Token、密码、数据库、日志、截图中的敏感信息。
- 不删除用户文件、证据或历史记录；需要退役时先归档并保留链接。

## 14. 性能验收口径

“1000 倍”不是一个可复现的文档指标。本项目改为可验证的目标：

- **入口缩短**：从阅读 25KB 旧索引/约 5.7 万行 Markdown，变为先看 `README` 的 12 行任务表或一个主题 MOC；
- **检索缩短**：`kb.py search` 在本地对当前正文 Markdown 做标题/章节/正文检索，2026-12-12 重构后实测约 **0.18–0.23 秒/次**；
- **定位可解释**：每条结果返回路径、权威级别、生命周期和命中摘录，不需要二次猜文件名；
- **维护可检查**：断链、长文、重复标题和目录覆盖率由脚本生成，而不是人工记忆。

后续若要用真实基准，记录命令、机器、文档数量和耗时，不用不可复现的营销倍率替代验收。

## 15. 迁移遗留与待办

- `audit/question_imports_*` 存在多个历史版本，尚未确认唯一最新版；主题 MOC 只把它们标为历史证据，不自动宣布替代关系。
- 根目录 19 个兼容入口保留，用于旧链接；新增导航不再复制正文。
- `engineering/` 保存外部开发规范参考和历史过程记录，冲突时以根 `AGENTS.md`、`project/PROJECT_RULES.md`、`COMMIT_RULES.md` 和代码为准；`operations/` 统一保存部署运行手册、发布记录与证据。
- `docs/_meta/history/INDEX_2026-11-04.md` 是旧索引归档，只用于追溯，不再维护。
