---
name: engineering-workflow
description: 在 MemoGrad 实现功能、按计划开发、重构或准备 Git 提交与 PR 时使用。整合编码规范、开发流程、测试验收和 Git 工作流，适用于后端、用户 Web、Admin 与微信小程序。
---

# MemoGrad 开发工作流

本技能整合[编码规范](../../../docs/engineering/coding-style.md)、[开发流程](../../../docs/engineering/development-workflow.md)和 [Git 工作流](../../../docs/engineering/git-workflow.md)。示例有冲突时，按当前用户授权、[仓库规则](../../../AGENTS.md)、沿途子目录规则、[项目规则](../../../docs/project/PROJECT_RULES.md)和[提交规范](../../../docs/COMMIT_RULES.md)执行，用当前实现核实行为。

## 确定改动和验收范围

1. 执行 `pwd`、`git status --short --branch`，识别已有工作和暂存内容。读 [README](../../../README.md)、[实现快照](../../../docs/project/CURRENT_STATE.md)、模块说明和相邻测试。Web 先读[子目录规则](../../../admin-frontend/AGENTS.md)及已安装 Next.js 对应指南。
2. 把需求对应到用户入口、预期行为和可执行验证。简单修改直接实施。跨模块或涉及新依赖时，按依赖顺序列出文件、契约、各阶段的验证命令和预期结果。仅在缺失信息影响正确性或授权时澄清。
3. 默认按 Verify 核对图谱项目、工作树和代次。用 `search_graph` 找现有实现，`trace_path` 追踪调用方和依赖，`get_code_snippet` 看关键逻辑。汇总证据路径做 `check_index_coverage`，缺口直接读源码。先查现有组件、客户端和服务，再评估成熟开源实现的版本兼容、许可、安全、维护与回退成本。

## 实现和自查

- 按业务职责组织代码，保持依赖方向清楚。抽象须有实际消费者或可测试性收益。新增或拆出的业务模块遵循 300 行/文件、50 行/函数预算。用提前返回减少深层嵌套，既有超限模块按实际问题和技术债账本处理。
- 跨模块数据优先复制后更新。事务所有者可原地更新 SQLAlchemy 实体，保留 ORM 生命周期。异步访问沿用现有会话和事务边界，表结构用 Alembic，复杂查询先核对数据量与执行计划。
- 后端新增 Python 代码写类型注解。FastAPI 在边界用 Pydantic 校验输入，业务放入 `app/services/` 或 `app/features/`。沿用响应、分页和错误契约。外部请求复用现有客户端，校验返回数据与文件内容。配置放入项目配置层，日志保留脱敏上下文，界面给出可操作的错误提示。
- Web/Admin 复用严格 TypeScript 类型、API client、查询缓存和权限组件，保持两端会话隔离。小程序核对主包、分包、媒体预算和[渲染不变性](../../../docs/frontend/render-invariant.md)。涉及登录、协议或构建发布，先查[三端协议规范](../../../docs/operations/client-consent-release.md)。
- 新行为优先用最小失败用例确认预期，排除依赖或导入错误后实现，再在测试保持通过时重构。缺陷按[根因排查流程](../bug-fix/SKILL.md)处理。纯文档或配置使用相应校验器。以实际行为和仓库门禁判断覆盖范围。

## 验证与交付

按[仓库验证表](../../../AGENTS.md#按改动选择验证)执行涉及的各模块检查。在隔离环境使用合成数据。

| 范围 | 运行位置和关键检查 |
|---|---|
| 后端 | 在 `backend/` 执行 `python -m compileall -q app`、`ruff check app/ --ignore I001,F401,N818`、改动文件严格 Ruff 和 `APP_ENV=test python -m pytest <受影响测试路径>`。默认 `testpaths` 仅覆盖子集。迁移另查 `alembic heads` 并在隔离库升级。 |
| Web/Admin | 在 `admin-frontend/` 按锁文件用 `npm ci` 安装依赖，运行 `npm run typecheck`、`npm run lint`、`npm run test`。涉及构建时改用 `npm run check` 一次覆盖。 |
| 小程序 | 在 `miniprogram/` 按改动运行 `node tests/test-config-resolution.js`、`node tests/test-render-invariant.js`、`node tests/render_regression/run.js` 和专项脚本。页面或渲染变化还需开发者工具编译、模拟器和真机验收。 |
| 发布工具 | 仓库根执行 `python3 -m pytest deploy/k3s/tests -q`，核对工作流触发条件、权限与依赖。 |
| 项目文档 | 按[知识库同步流程](../project-knowledge-sync/SKILL.md)更新对应正文并重建、严格检查。 |

新增、移动或重命名纳入 CI 的测试时，同步 `.github/workflows/ci.yml` 固定清单，核对 Deploy 分组和 Reliability Gate。按[审查流程](../code-review/SKILL.md)复查差异，逐项验证反馈。修正后重跑相关检查，报告通过、失败、跳过、环境阻塞和待验收项。

## Git 与 PR

1. 根据授权分别执行提交、推送、合并与清理。单独数字指令按[快捷指令表](../../../AGENTS.md#数字快捷指令)解释。生产操作、小程序上传另需相应授权。
2. 提交前查 `git status`、`git diff --check`，按明确路径或改动块暂存。检查 `git diff --cached --check` 和完整 `git diff --cached`。已有无关暂存时隔离提交范围，保留他人暂存与工作区内容。排除凭据、日志和构建产物。
3. 用 `<type>(<scope>): <简短描述>`，范围可省略。标题建议在 72 字符以内，正文解释原因并关联已有任务。保留维护者身份，禁止自动添加 AI 署名。提交后用 `git log -1 --format=fuller` 核对身份与完整消息。
4. 推送前核对远端、分支和上游差异，使用普通 `git push`，新分支按需用 `-u` 设置上游。发现分叉先查清双方历史。准备 PR 时用 `git log <基线>..HEAD` 和 `git diff <基线>...HEAD` 覆盖全部提交，写清行为变化、验证结果和遗留事项。
