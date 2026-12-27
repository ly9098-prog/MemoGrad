# 本地分支与工作树整合（2026-11-19）

用户授权：提交 main 的现有改动，提交并合入 codex/miniapp-ui-upgrade，检查其他遗留分支与工作树并清理。本轮没有 push、删除远端分支、修改 PR、部署或执行数据库迁移。

## 整合结果

项目主目录 `<workspace>` 位于 main，最终 HEAD 为 `354483eadccf27dd508929f0908c7039b02e39dc`。执行 `git fetch --prune origin` 后，main 领先 origin/main 22 个提交。本地命名分支仅剩 main。

| 来源 | 处理结果 |
| --- | --- |
| main 原有管理端改动 | `5eac847f`：闲置组件与工具清理、多空题辅助函数参数整理、未保存修改的链接离开提示 |
| main 原有 OCR/启动改动 | `10ac63ea`：增加 Cython 依赖与导入检查、安装输出调整、Uvicorn 启动提示及 exec 进程交接 |
| merge-main 工作树 HEAD `81e71883` | 纳入此前未进入 main 的管理端边线清理、内容区圆角、导航衔接和 Worker 账号归属修复；合并提交 `b4058c4d` |
| question-search-int32 工作树 | `ad45233b`：异常响应关联编号和日志兜底；`bbdd9ace`：题库整数搜索边界、参数约束和回归入口；合并提交 `354483ea` |
| codex/miniapp-ui-upgrade，HEAD `89fe0d9a` | 所有提交原已包含在 main；再次 merge 返回 Already up to date，祖先检查成功后使用 branch -d 删除引用 |

release 合并仅出现一处 modify/delete 冲突：`admin-frontend/src/lib/api/question-types.ts`。确认模块没有外部使用者后保留其删除，继续使用现有题型实现；其余 main 清理和 release 修改自动合并。题库工作树合并无文本冲突；CI 原有测试入口全部保留，另外加入两个题库回归入口，535 个测试路径逐一核对存在。

## 验证结果

- main 提交前：Admin 类型检查通过，Vitest 185 文件／2200 项通过，ESLint 0 errors／72 warnings。
- release 整合后：Admin 类型检查、ESLint、2200 项测试及 Next.js 生产构建通过，生成 33 条路由。
- release 整合后：Worker 账号、执行、清理、兼容性与架构边界定向 pytest 235 passed。
- 题库整合后的最终源码：搜索边界、题库 API、HTTP 错误契约与中间件 pytest 148 passed／3 warnings。
- 题库独立只读审查另执行相邻服务、日志上下文、HTTP 架构与 OpenAPI 合约 78 项，全部通过；这组运行于题库来源工作树，不能替代最终整合树验收。
- 全 app Ruff 约定门禁、变更 Python 严格 Ruff、compileall、bash -n、OCR requirements 语法解析和 git diff --check 通过。

本轮没有实际安装／加载完整 OCR 栈、启动真实服务或验证微信真机。数据库仅用于显式 test 配置下的内存测试；没有连接真实开发库或生产库。本轮没有迁移文件或模型改动。

## 历史资料与清理

以下四个工作树已完成归档、逐文件 SHA-256 校验及 Git 登记清理：

- question-search-int32：源码已提交并合入 main。
- funny-jang-df410f：没有未合入提交或未提交源码，保留了本地 Claude 资料。
- practical-borg-a6c0c6：旧登录视觉草案及文档已被后续 main 实现替代，没有发现需要补入的新功能；保存原始 patch、完整修改文件、文档、任务记录与本地资料，未将旧页面和 CSS 倒灌 main。
- upbeat-feynman-3c6026：只有冷启动恢复需求记录，主要功能已经实现；作为需求确认历史归档。

冷启动原计划与现实现仍有一处明确边界：恢复本地题目时不预查发布／下架状态，由提交边界处理；不能将原草案逐项标记为原样完成。系统返回、iOS 手势等平台验收仍按 `docs/frontend/LAUNCH_RESUME.md` 清单处理。

可恢复归档位于 `<backup-dir>/branch-consolidation-20261119`，内含 README、基线 HEAD、binary patch、preserved-files、SHA-256 清单与清理记录。该私有目录还包含本地工具配置，不应提交或公开分享。可重建依赖、虚拟环境和缓存不归档。

保留两个 detached 验证工作树，HEAD 均为 main 祖先，均不占用 main：

- dependency-first-batch：当前聊天的受保护主工作树，不绕过保护删除。
- merge-main：仍有工具进程以该目录为上下文；源码干净，独有提交已经合入，暂保留目录。

两个保护性 stash `66b7c541` 和 `69df555f` 的变更行均已存在于 main；保留原 stash 并另外备份 patch，没有再次应用或删除。Dockerfile 邻接注释已变化，旧 patch 不能直接套到当前 main。

## 远端依赖分支评估

fetch 后仍有 15 个 Dependabot 远端分支。它们的原始提交均非 main 祖先，不能仅凭提交图认定升级尚未实现，也不能直接全部删除。

| 分类 | 分支目标 | 结论 |
| --- | --- | --- |
| 5 个目标已通过受控提交纳入 | minimatch/typescript-eslint、Tailwind/PostCSS 4.3.5、Acorn 8.19.0、aiosqlite 0.22.1、Alembic 1.20.1 | 无需重复合入原始 PR 提交；纳入方式、锁文件及验证见本日两批依赖报告 |
| 4 个 Docker Action 大版本升级 | build-push-action 7、login-action 4、metadata-action 6、setup-buildx-action 4 | 本机没有 Docker，仍待既定 push=false 构建验收；保留 |
| 其余 6 个升级 | React 19.3.1、Table 9.3.1、TypeScript 7、NumPy 2、Gunicorn 26.2.0、Uvicorn 0.54.0 | 当前 main 尚未采用这些目标，仍需按原评估分别迁移和验证；保留 |

本轮没有远端写操作，也没有修改 PR 状态。相关前序报告为 `dependency-first-batch_2026-11-19.md`、`dependency-second-batch_2026-11-19.md` 与 `dependency-gate-fixes_2026-11-19.md`。

## 保留事项

- 源码与暂存区均无剩余变更；main 还有 4 个未跟踪运行产物／错误日志：`backend/postgraduate.db-shm`、`backend/postgraduate.db-wal`、`backend/service_compatibility.py`、`error_log.txt`。其中 service_compatibility.py 内容是工具错误输出，不是 Python 源码。未提交或擅自删除这些文件。
- 独立审查复现了既有 HTTP 缺口：未处理异常的 500 响应缺少 CORS 与通用安全响应头，跨域浏览器可能无法读取脱敏错误正文和关联编号。基线与本批均存在，登记后另行治理，本轮未扩大修复范围。
- 文档和任务记录遵循仓库现有 ignored 策略，没有 force-add。

验证日志与最终 Git 状态：`<local-home>/.codex/visualizations/2026/11/19/01a1f2de-adf7-7600-8915-acf63e6abafb/branch-consolidation/`。
