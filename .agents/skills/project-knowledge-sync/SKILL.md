---
name: project-knowledge-sync
description: 在 MemoGrad 根据代码、迁移、契约、缺陷或发布证据更新 docs/ 时使用。统一维护权威正文、主题导航、文档状态、历史更正和机器索引，处理知识库漂移、重复内容、断链与锚点失配。
---

# MemoGrad 知识库同步

以[维护规范](../../../docs/MAINTENANCE.md)为准。本文中的知识库指仓库 `docs/`，正文路径均相对该目录。只要求核查时，报告差异和建议落点，保留工作树原状。

## 从变化定位唯一正文

1. 在仓库根确认 `git status --short --branch`，按用户指定的提交、工作区差异或发布证据提取变更事实。已有文档改动按段落保留，大规模重组前做目录级备份。
2. 从[首页](../../../docs/README.md)、[总索引](../../../docs/INDEX.md)或 `topics/` 进入。执行 `python3 scripts/docs/kb.py search "模块名或契约名"`，阅读命中的章节、相关主题页和正文，核对权威级别、用途及日期。工具直接搜索当前 Markdown。
3. 按事实范围核验。源码实现查当前分支的路由、模型、迁移、配置和 OpenAPI。测试结果注明版本、命令和环境。生产状态查对应 SHA、发布记录与运行证据。证据冲突时写清版本、日期和适用范围，缺证据标“待确认”或“未验证”。
4. 同一事实选一处权威正文。按[维护规范第 10 节](../../../docs/MAINTENANCE.md#10-更新触发矩阵)逐项核对受影响的入口。下表用于定位，多类变更取并集。

| 变化 | 优先核对 |
|---|---|
| App / Admin API | `backend/API_SPEC.md` 和 `backend/api/` 对应分册，管理接口看 `admin/ADMIN_API_SPEC.md`。路由组织变化同步路由结构说明。 |
| ORM、表与迁移 | `backend/DB_SCHEMA.md`、`backend/db/` 对应分册，管理表另查 `admin/DB_SCHEMA_ADMIN.md`。 |
| 身份、登录、协议 | `auth/multi-identity-auth.md`、当期认证记录与 `project/PROJECT_RULES.md`。协议发布统一维护 `operations/client-consent-release.md`，核对根和前端规则入口。 |
| 刷题、复习、统计 | 由 `topics/learning.md` 定位算法、兼容规则及 API 分册，标清存量与新增数据的行为。 |
| AI、OCR、导入 | 查 `topics/import-ai.md`、`architecture/OCR_FLOW.md`、`ai/` 与 `ocr/OPERATIONS.md`，核实 Prompt 版本及降级行为。 |
| 客户端、UI、渲染 | 查 `topics/clients.md`、`frontend/` 对应组件、设计系统及渲染规范。管理权限、审核与审计从 `topics/admin.md` 进入。 |
| 部署、故障、长期决策 | 运维入口 `operations/README.md`、单节点手册、部署方案和发布记录。缺陷分别归入 `project/BUGS_HISTORY.md` 或 `project/DEPLOY_BUGS_HISTORY.md`。长期决策写入 `architecture/adr/` 并链接主题页。 |

## 写入与更正

- 先写适用范围、当前结论或操作入口，紧邻结论注明证据。只有概览事实改变才更新[当前实现快照](../../../docs/project/CURRENT_STATE.md)。导航、兼容入口用简短说明和相对链接指向正文。保留旧链接，移动或改标题时核对反向引用与锚点。
- 新正文用小写短横线命名。按维护规范第 3、4、6 节选择 `type` 和 `status`，补齐 `title`、`owner`、`updated`、`tags`。标题与唯一一级标题一致，负责人填模块名，日期取最后实质更新日。仅当前权威正文标 `canonical: true`。
- 历史快照保留原结论，追加带日期的更正、证据与替代入口。冻结材料保留原件，在维护中的入口说明替代关系。计划、审计、原始证据各归其位，敏感信息先脱敏。
- 超过 800 行或 100 KB、用途混杂、操作入口超过三屏时检查拆分规则和已有豁免。按领域分册，原页保留最多 160 行索引，各分册链接回索引。查阅型长文登记保留原因。

## 重建并复核

修改正文后在仓库根依次执行，失败时从源文档修正并重跑。

```bash
python3 scripts/docs/kb.py build
python3 scripts/docs/kb.py check --strict
python3 scripts/docs/kb.py search "本次变更的关键词" --limit 5
```

- 严格检查要求非研究类本地断链和锚点失配均为零。失败时用 `python3 scripts/docs/kb.py check --strict --json` 定位源页和目标。单独读取 `_meta/health.md` 中的研究资料链接、本地未入库证据缺失、重复标题和超长文。
- 复核检索结果能定位正确版本的正文。检查 `git diff -- docs/` 和 `git status --short -- docs/`，确认 `_meta/` 下目录、搜索索引、健康报告和 Agent 入口由工具生成。新证据用 `git ls-files`、`git check-ignore -v` 核对跟踪状态。
- 交付时列出更新的正文及入口、构建和严格检查结果、仍缺的证据。索引通过后仍需人工核对文档事实与实现。
