# main 切换与首批依赖升级（2026-11-19）

本轮按分支评估落实第一批本地维护；没有推送代码、远端合并/关闭 PR、触发镜像发布、部署或修改生产数据。

## 切换与保护

主目录 `<workspace>` 已从 `codex/miniapp-ui-upgrade` 切换到 `main`。切换前备份 127 个已修改/未跟踪路径的内容及 SHA256 清单、tracked binary diff 和暂存区。只对阻塞的 `.github/workflows/reliability.yml` 做定向 stash；切换后恢复了原有两条测试入口，另外 126 个路径逐字保持一致。stash `69df555f5b739a44c5cb464bff630e2008ac586e` 作为备份保留。

隔离维护工作区以 `791c071f` 起步；期间 main 新增 `996198ca` 的模型目录启用优先行为，已纳入验证基线。后端/小程序源码和依赖未受该并行提交影响，管理端验收在最新基线重跑。

## 实际改动

1. 后端 study_hub 架构门禁对齐现有实现：知识点决定科目归属、仅聚合活动知识点与有答题证据的状态、兼容历史置信度、低置信度不投影确定分数。没有改动业务算法或放宽查询门禁。补充四种 AST 变异，验证权威科目、活动状态、置信度聚合和正答题次数约束不能回退。
2. 后端 Dockerfile 显式预建 `avatars`、`question-assets`、`formulas` 三个静态资源挂载目录，设置 app 属主与 755 权限；把另一 detached worktree 中已有的独立修复纳入版本历史。已有命名卷不会因此被自动 chown。
3. 采用 #41 的 typescript-eslint 8.73.0 / minimatch 11.0.9 传递依赖更新、#33 的 Acorn 8.19.0、#37 的 Tailwind/@tailwindcss/postcss 4.3.5 配套锁文件更新。66 个 admin 锁条目的版本/位置变化与原始 PR 完全一致，包含平台可选包与去重。TypeScript 保持 5.9.3，React/react-dom 保持 19.2.4，Next 保持 16.4.6。

## 验证

- 干净 main 复现共同门禁：1 failed / 3 passed；失败是旧 UserKnowledgeState.subject_id 源码断言，与前端依赖无关。
- 修复后后端推荐/概览/架构/生产挂载 48 passed；Docker TLS、生产 requirements 锁覆盖、运行资源启动架构 8 passed。compileall、全 app Ruff 约定门禁、修改测试文件严格 Ruff、diff 检查通过。
- 首轮 Admin npm ci 与 npm run check 通过：185 个文件、2195 项测试；类型检查、33 路由生产构建通过，lint 0 errors / 75 个既有 warnings。
- 小程序 npm ci 成功，reliability.yml 的完整命令块退出 0，执行 199 条 Node 命令；TAP 汇总 2766 passed，另有旧式独立脚本输出，渲染 fixture 31/31。避免把不同形式的测试统计不加区分地相加。
- 初轮生产构建浏览器 23 项通过：登录与模型目录 1440/768/390px、输入与排序、触屏 44px 热区/弹层范围、无横向溢出、JS/CSS 加载与运行时错误、无模型配置写请求。浏览器使用隔离模拟 API，不接触真实账户/模型配置。
- 独立 reviewer 只读审查 5 路径，No findings；独立运行 24 项测试、严格 Ruff 和 3 份 KaTeX 产物 Acorn ES2015 解析均通过。没有把继承同一模型的独立审查称为跨模型审查。
- 最新 996198ca 基线最终 Admin npm run check 再次通过：185 个文件、2200 项测试、类型检查、0 lint errors / 75 个既有 warnings、33 路由生产构建；重启隔离预览并用新浏览器上下文复验23项全部通过。main 已由 996198ca 快进至 b43fcc0c，合入前131个并行dirty路径的SHA256/删除状态与暂存区全部保持一致。

本轮本地提交：

- `0c0727d4`：`test(study-hub): 对齐掌握度聚合架构契约`
- `e29eb3ea`：`fix(docker): 预建可写静态资源卷目录`
- `b43fcc0c`：`build(deps): 升级首批前端构建与语法工具依赖`

作者沿用仓库 lmh，无AI attribution；只提交明确的5路径，没有纳入主目录既有dirty工作。实际新依赖安装和验证均在隔离工作区完成，没有覆盖主目录正在使用的 node_modules；主目录后续启动开发环境时按新锁文件执行 npm ci。

## 边界与后续

本机没有 Docker，未重新构建后端镜像或验收实际命名卷；静态挂载/目录检查不替代镜像运行验证。微信开发者工具和真机未验收。本地浏览器/单测不等同生产 CI 已绿，远端升级 PR 仍保留开放。

下一批为 aiosqlite/Alembic，必须同步 Python3.11/Linux 带 hash 的生产 requirements.lock，分别完成 SQLite 生命周期和隔离 PostgreSQL 迁移回环。四个 Docker Action 按 push=false 的独立工作流验收；当前没有 Docker，不提前声称可合并。React 配对、Table9/TS7/NumPy2、Gunicorn/Uvicorn 仍按原评估独立迁移。

完整证据：`<local-home>/.codex/visualizations/2026/11/19/01a1f2de-adf7-7600-8915-acf63e6abafb/first-batch/`。本文件与 docs 更新仍遵循仓库现行 ignored 文档策略，不强制纳入 Git。

临时维护分支已删除，预览服务与浏览器已停止。验证 worktree 已 detached 且工作区干净；Codex 将其注册为本聊天主工作区，归档工具返回 `The task's primary checkout cannot be removed.`，故保留该目录，没有绕过保护删除。实际项目主目录仍在 main，该验证 worktree 不占用 main。
