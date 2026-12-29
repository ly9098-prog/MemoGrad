---
type: historical
status: historical
---

# Admin 工作台 P0 项目审计

> 审计日期：2026-11-14（Asia/Shanghai）。范围：本地 Admin 静态架构、现有质量检查、未登录浏览器基线。
> 基准 HEAD：`0a6024536748ab60f4736d7f3fd4977e775b217f`。
> 状态：P0 时点静态审计已完成；登录后视觉/真实业务基线 BLOCKED；P1–P5 当时未执行（P1–P4 的后续状态见 [current_task.md](../../prompts/tasks/current_task.md)）。
> 修订方案见 [implementation-plan.md](implementation-plan.md)，机器可读结果见 [baseline.json](evidence/baseline.json)。

## 1. 结论

**需要修订原计划。项目已使用 Tailwind v4，不应执行按 v3 前提指定的初始化命令。** 本次未运行 shadcn CLI、未安装依赖、未修改应用源码或业务行为。

已有品牌 Token、登录页视觉、基础控件、领域组件和大量契约测试，应增量统一。优先解决同名组件兼容、全局 CSS 优先级和浮层行为，再按域逐页迁移；不需要另建组件平台、表单引擎或状态管理层。

本轮没有本地运行的后端、隔离测试库和已验证测试账号会话。浏览器仅使用本地前端和合成输入；保护页面检查中 `/api/*` 被拦截为 503，外部请求被阻断，未执行真实登录或数据写入。

## 2. 规则、工作区与证据边界

- 已读取根级规则、`admin-frontend/AGENTS.md`、README、`docs/INDEX.md`、`docs/project/PROJECT_RULES.md`、Admin 架构与 UI 规则；未发现适用于本次 `docs/ui-refactor/` 的额外 AGENTS 文件。
- 初始未跟踪文件：`.playwright-cli/`、`backend/service_compatibility.py`、`error_log.txt`；均保留，不读取其业务内容、不纳入本次改动。
- `/docs/` 被 `.gitignore:90` 忽略，`git ls-files docs` 为空。本轮文档和截图是本地交付，不会自动出现在 Git diff 或随提交同步；未改 ignore 规则、未强制暂存、未提交。
- 代码检索使用 codebase-memory 的本地 CLI（同一 MCP 引擎），先检查 `index_status`：ready，索引时间 `2026-11-13T20:11:29Z`。已执行覆盖检查；`coverage/` 被索引排除，针对已定位的 `coverage/page.tsx` 读取源码补证，并用 Git 跟踪清单和生产构建路由表补齐页面清单。
- 索引还记录部分测试及少量源码的局部解析缺口；调用数量只用来判断共享组件影响面，不能证明完整调用链或运行时行为。当前源码、锁文件、构建和测试结果优先。
- 文档只记录已观察事实；页面清单的存在与构建成功不代表已登录逐页验收。

## 3. 当前架构与依赖

| 项目 | 当前核验结果 | 对计划的影响 |
| --- | --- | --- |
| Next / React / React DOM | `16.4.6` / `19.2.4` / `19.2.4`，声明、锁定、安装一致 | 保持版本 |
| Tailwind / PostCSS 插件 | `tailwindcss`、`@tailwindcss/postcss` 均锁定/安装 `4.3.0`，声明 `^4` | 保持 v4，不升级或降级 |
| CSS 入口 | `src/app/globals.css` 使用 `@import "tailwindcss"` 和 `@theme inline` | 不生成 v3 directives/config |
| PostCSS | 实际为 `postcss.config.mjs`，插件 `@tailwindcss/postcss` | 原计划中的 `.js` 路径应改正 |
| TypeScript | 已使用；安装 `5.9.3`，`strict: true`，`@/* → ./src/*` | 无需引入 TS 或另建 alias |
| 路由 | App Router；`(auth)` 登录、`(admin)` 业务及 imports 嵌套布局 | 保留 route groups 和现有路径 |
| 服务端输出 | `next.config.ts` 为 `output: "standalone"`；开发重写指向配置的后端 | 不改部署/代理配置 |
| 数据与状态 | TanStack Query、Zustand、统一 API client | 不引入新的数据流 |
| 表格 | 已声明 TanStack Table；共享 DataTable 当前为本地轻量 table 渲染 | 不以接 shadcn 为由重写表格引擎/分页 |
| 图表 | Recharts、ECharts 均已声明 | 不删除或更换引擎，统一必要的外观和尺寸 |
| 图标/数学 | Lucide、KaTeX | 复用；保留数学样式和字体 |
| 基础类工具 | `clsx`；`src/lib/utils.ts` 的 `cn` 只返回 `clsx(inputs)` | 接入 `tailwind-merge` 会改变合并语义，需单独验证 |
| shadcn | 当前无 `components.json`；package 未声明 Radix、CVA、tailwind-merge、Sonner、next-themes | 尚未正式接入，不能将现有 `ui/` 当成默认 shadcn |
| 主题 | 根布局/Providers 没有主题 Provider，CSS 没有完整暗色变量覆盖；页面存在局部 `dark:` 类 | 默认只验收现有浅色；完整深色为额外范围 |

根布局引入 `globals.css`、`katex.min.css` 和 React Query Provider。`(admin)/layout.tsx` 进入 AdminShell；后者负责 bootstrap、未登录跳转和页面滚动。Sidebar 消费 `src/lib/routes.ts`，保留角色/权限筛选及分组展开逻辑。Topbar 有用户信息、角色和登出。

`AdminShell` 对 `/formulas/new` 与数字公式编辑路由隐藏全局 Topbar，并调整内容 padding，避免与编辑器自带固定头部重叠。这是应保留的有意差异，不能为了“布局统一”移除。

## 4. 页面清单与迁移账本

Git 跟踪的 `page.tsx` 共 **32** 个：`(admin)` 内 **30** 个，登录 **1** 个，根重定向 **1** 个；框架 `_not-found` 不计入业务入口。以下完整路径均以 `admin-frontend/src/app/` 为根。

所有页面尚未迁移。下表“功能基线”是需要保留/验收的项目，不表示本轮已执行真实操作。

| # | URL | page.tsx 相对路径 | 功能基线/重点 |
| --- | --- | --- | --- |
| 1 | `/` | `page.tsx` | 重定向至 `/dashboard` |
| 2 | `/login` | `(auth)/login/page.tsx` | 登录表单、密码显示、错误、next 返回 |
| 3 | `/dashboard` | `(admin)/dashboard/page.tsx` | 统计/趋势/状态，错误和空态 |
| 4 | `/app-users` | `(admin)/app-users/page.tsx` | 查询、分页、用户状态和确认 |
| 5 | `/admin-users` | `(admin)/admin-users/page.tsx` | 账号表单、角色、保护操作 |
| 6 | `/roles` | `(admin)/roles/page.tsx` | 角色与权限矩阵、受限访问 |
| 7 | `/audit-logs` | `(admin)/audit-logs/page.tsx` | 筛选、详情、变更比较 |
| 8 | `/subjects` | `(admin)/subjects/page.tsx` | 科目治理、树、启停 |
| 9 | `/syllabus` | `(admin)/syllabus/page.tsx` | 考纲版本与知识点 |
| 10 | `/coverage` | `(admin)/coverage/page.tsx` | 考纲/科目筛选、覆盖与质量报告 |
| 11 | `/knowledge-graph` | `(admin)/knowledge-graph/page.tsx` | 图谱、布局和诊断 |
| 12 | `/questions` | `(admin)/questions/page.tsx` | 列表、筛选、详情、编辑、批量、版本 |
| 13 | `/review` | `(admin)/review/page.tsx` | 重审、回滚、批量部分失败 |
| 14 | `/imports/questions` | `(admin)/imports/questions/page.tsx` | 导入题目列表 |
| 15 | `/imports/tasks` | `(admin)/imports/tasks/page.tsx` | 上传/任务/进度/失败反馈 |
| 16 | `/imports/batch-image` | `(admin)/imports/batch-image/page.tsx` | 批量图片与结果 |
| 17 | `/imports/text-import` | `(admin)/imports/text-import/page.tsx` | 文本草稿、校验、导入 |
| 18 | `/imports/review` | `(admin)/imports/review/page.tsx` | 证据、编辑、人工审核、补答案 |
| 19 | `/imports/maintenance` | `(admin)/imports/maintenance/page.tsx` | 运维/维护操作确认 |
| 20 | `/imports/history` | `(admin)/imports/history/page.tsx` | 批次详情、发布和删除确认；不能因 tabs 未展示而遗漏 |
| 21 | `/formulas` | `(admin)/formulas/page.tsx` | 列表、筛选、状态和版本 |
| 22 | `/formulas/categories` | `(admin)/formulas/categories/page.tsx` | 分类树与选择 |
| 23 | `/formulas/new` | `(admin)/formulas/new/page.tsx` | 专注编辑、新建与校验 |
| 24 | `/formulas/[id]` | `(admin)/formulas/[id]/page.tsx` | 专注编辑、版本、图资源 |
| 25 | `/exams` | `(admin)/exams/page.tsx` | 试卷列表与操作 |
| 26 | `/exams/[id]` | `(admin)/exams/[id]/page.tsx` | 试卷详情与关联题 |
| 27 | `/recommendation/strategies` | `(admin)/recommendation/strategies/page.tsx` | 策略配置 |
| 28 | `/recommendation/experiments` | `(admin)/recommendation/experiments/page.tsx` | 实验管理 |
| 29 | `/recommendation/metrics` | `(admin)/recommendation/metrics/page.tsx` | 指标与空态 |
| 30 | `/recommendation/reports` | `(admin)/recommendation/reports/page.tsx` | 报表与健康提示 |
| 31 | `/ai-settings` | `(admin)/ai-settings/page.tsx` | 模型/OCR/向量配置、长表单 |
| 32 | `/system/tasks` | `(admin)/system/tasks/page.tsx` | 任务诊断、查询及受控操作 |

## 5. 组件清单及保留策略

`src/components/` 有 **46** 个 `.tsx` 文件，清单如下（相对该目录，省略 `.tsx`）。这些是模块文件数量，不是 React 导出数量。

| 目录 | 文件 | 处理原则 |
| --- | --- | --- |
| `ui/`（14） | `button`, `input`, `card`, `confirm-dialog`, `drawer`, `custom-select`, `select`, `custom-checkbox`, `toggle`, `message-toast`, `permission-guard`, `latex-renderer`, `math-formula`, `mixed-latex-renderer` | 先兼容原接口；权限/数学组件保留职责 |
| `layout/`（4） | `admin-shell`, `sidebar`, `topbar`, `admin-footer` | 视觉与响应式增量改造，保留导航/认证边界 |
| `admin/`（1） | `management-ui` | 已有页头/指标/面板/空态等复用层，优先统一 |
| `data-table/`（1） | `data-table` | 保留 data/columns/emptyText 接口和既有列表逻辑 |
| `audit-logs/`（7） | `audit-log-drawer`, `audit-log-filters`, `audit-log-item`, `audit-log-list`, `change-comparison`, `question-detail-card`, `raw-json-viewer` | 保留审计字段及差异展示 |
| `formulas/`（7） | `formula-category-dialog`, `formula-category-picker`, `formula-edit-workbench`, `formula-editor-form`, `formula-graph-asset-panel`, `formula-graph-spec-panel`, `function-properties-panel` | 保留编辑器、分类树和图资源处理 |
| `questions/`（6） | `question-analysis-editor`, `question-analysis`, `question-image-field`, `question-knowledge-points-editor`, `question-version-picker`, `quick-add-options` | 保留题目编辑与版本/图片行为 |
| 根目录（6） | `ai-model-config-banner`, `question-content-renderer`, `question-options`, `status-badge`, `structured-table-editor`, `structured-table` | 保留领域渲染，不被基础组件替代 |

页面目录另有 **70** 个非 page/layout/providers 的 `.tsx` 模块：

| 相对 `src/app/(admin)/` | 数量 | 文件 |
| --- | --- | --- |
| `ai-settings/components/` | 6 | `ai-completion`, `model-cards`, `ocr-accordion`, `stat-cards`, `trend-chart`, `vector-config-section` |
| `dashboard/components/` | 2 | `dashboard-trend-chart`, `review-status-chart` |
| `imports/components/` | 3 | `import-toast`, `import-workspace`, `ocr-mode-selector` |
| `imports/review/components/` | 23 | `batch-answer-results`, `image-answer-results`, `missing-option-image-alert`, `multi-blank-answer-summary`, `multi-blank-choice-editor`, `multi-blank-choice-preview`, `option-visual-editor`, `option-visual-preview`, `review-answer-editor`, `review-answer-preview`, `review-batch-answer-dialog`, `review-batch-complete-dialog`, `review-detail-drawer`, `review-drawer-edit-form`, `review-filter-toolbar`, `review-json-view`, `review-list`, `review-option-editor`, `review-pagination`, `review-question-preview`, `review-source-evidence`, `review-stem-editor`, `review-visual-segment-editor` |
| `questions/components/` | 11 | `question-answer-display`, `question-code-editor`, `question-custom-checkbox`, `question-difficulty-badge`, `question-option-editor`, `question-secondary-info`, `question-table-editors`, `question-type-badge`, `question-version-comparison`, `question-version-diff`, `question-version-value` |
| `questions/` | 19 | `question-answer-editor`, `question-batch-selection-bar`, `question-copy-button`, `question-detail-drawer`, `question-detail-view`, `question-drawer-body`, `question-drawer-edit-form`, `question-drawer-header`, `question-edit-basics`, `question-edit-submit-footer`, `question-filter-toolbar`, `question-list-card`, `question-list-feedback`, `question-list-pagination`, `question-list-toolbar`, `question-message-toast`, `question-side-detail-panel`, `question-stem-editor`, `question-version-history-section` |
| `review/components/` | 6 | `review-batch-result`, `review-batch-selection-bar`, `review-detail-drawer`, `review-pagination`, `review-question-list`, `review-toolbar` |

不为目录整齐移动这些模块。表单校验、请求、草稿、查询和 mutation 分别保留在现有页面、hooks、lib 内；没有统一 React Hook Form/Zod 表单平台，不应为视觉统一引入一套。

### 关键兼容接口

- Button：已有六种 variant（`primary/secondary/danger/dangerOutline/success/ghost`）、`sm/md`。shadcn 默认 variant/size 不同，直接覆盖会破坏调用。
- Input：已有 `default/ghost`，不能直接抹掉 ghost 编辑模式。
- ConfirmDialog：已有 `open/onConfirm/onCancel/loading/confirmDisabled/children`；loading 禁用取消与 Escape，支持初始聚焦、焦点返回。
- Drawer：已有 Portal、退出动画、滚动锁、焦点返回，嵌套确认框依赖最顶层模态判断。替换成 Sheet 必须保留行为。
- CustomSelect/Select：搜索、清空、禁用项、键盘及 Portal 交互需逐一对齐；不强制转换所有值、事件为另一种签名。
- 通知：共享 MessageToast、ImportToast、题库 Toast 等并存；先统一外观，不默认更换通知状态模型。

索引图中 Button 有 71、cn 有 67、Input 有 23 个 CALLS 入边，ConfirmDialog 有 18 个，足以说明共享组件改动影响面较大；该数字是索引结果，不能作为完整消费者数量。

## 6. 当前视觉体系与可验证问题

现有全局主色 `#4a6f8a`、深主色 `#2d5068`、页面底色 `#f3efe8`、卡片 `#fefcf9`；品牌是蓝灰/暖白，已有细网格、轻环境光和多档阴影。登录页在 `.auth-surface` 内另有作用域变量，已具备双栏桌面和单栏窄屏布局。

字体使用系统回退栈，`@theme inline` 提供 sans/mono/display 别名；没有引入独立界面字体包，不能把 CSS 中字体名称等同于已下载字体。KaTeX 的数学字体是运行所需资源。

| 优先级（审计问题） | 当前证据与影响 | 最小建议 |
| --- | --- | --- |
| 高 | v3 前提与真实 v4 冲突，原 CLI 固定版本的适用性未证明 | 不运行旧命令；P1 核验并固定兼容版本 |
| 高 | 同名 Button/Input/ConfirmDialog/Drawer 的 props 与默认 shadcn 不同 | 保留外部接口，先试点与定向测试 |
| 高 | `globals.css:1064` 起存在无 layer 的表单 `font: inherit`，全局 `a` 规则也影响样式优先级 | 验证 layer 与字体/链接覆盖，不全量重写 CSS |
| 中 | `topbar.tsx:29` 的窄屏 Menu 按钮没有 onClick/导航面板，Sidebar 在 lg 以下隐藏 | P3 补最小窄屏导航，复用当前权限与路由；本轮仅静态确认，未登录实测 BLOCKED |
| 中 | 存在局部 `dark:`，但无完整暗色变量及切换机制；登录页模拟深浅系统偏好底色相同 | 明确默认浅色范围，不宣称已有暗色支持 |
| 中 | `--color-accent` 目前是危险红；shadcn accent 通常为中性强调背景 | 显式命名/映射，避免色义错配 |
| 中 | 多处 bg-white、局部色值、独立面板与状态徽标 | 按域迁移到语义 Token，保留业务文案 |
| 中 | 现有 lint 有 137 条 warning，包含 Hooks、ARIA、未使用项和图片相关提示 | 记录基线；触及相关组件时修复，不用本任务扩展成全仓清债 |

未进行全站对比度测量或性能评测，不给未经证实的 WCAG 合规/性能评分。

## 7. 功能与视觉基线

### 已执行

在 `admin-frontend/` 执行现有 `npm run check`，总体退出码 0：

| 检查 | 结果 | 边界 |
| --- | --- | --- |
| `npm run typecheck` | PASS | 当前类型检查 |
| `npm run lint` | PASS_WITH_WARNINGS：0 error、137 warnings | 不代表零问题；未降低规则 |
| `npm run test` | PASS：152 文件、1884 测试 | Vitest 4.1.12；包含页面/身份/接口/业务契约，不能代替浏览器与真实后端 |
| `npm run build` | PASS | Next 16.4.6 生产构建，路由包含 `/coverage` 和动态详情 |

Vitest 现有 include 是 `src/**/*.test.ts`，不能假定新建 `.test.tsx` 自动执行。运行时还提示 Vitest/Vite 配置未来 native loader 兼容 warning，本轮不修改配置。

浏览器使用本机 Chromium 的 Playwright CLI；前端临时运行在 `127.0.0.1:3107`。生产构建使用项目现有本地构建环境；浏览器拦截真实 API 和外部访问。临时 `next start` 可访问，但提示 standalone 应使用 `.next/standalone/server.js`，未修改部署配置，采证结束停止临时服务。

| 场景 | 实测结果 | 证据/限制 |
| --- | --- | --- |
| 登录 1440×1000、768×1024、390×844 | 可加载；三个宽度均无文档横向溢出 | 截图见下方；不是物理设备触控验收 |
| 两个表单字段 | required 且关联 label | 未执行真实登录提交 |
| 密码显示/隐藏 | type 在 text/password 间切换 | 合成输入，无账号凭据 |
| 系统深色/浅色偏好 | `.auth-surface` 背景均为 `rgb(250, 248, 245)` | 仅证明该背景不切换，不是全站主题验收 |
| `/questions`、`/imports/review`、`/formulas/new` 未登录访问 | 返回 `/login?next=...` | API 被拦截为 503，不能证明真实 refresh-cookie/401 行为 |
| 上述行为采证中的 pageerror | 0 | 未覆盖全站与登录后行为 |
| Console | 1 个预期资源 503 错误 | 来自被拦截的 `/auth/refresh`，不得写成 Console 零错误 |

截图采集时统一 `prefers-reduced-motion: reduce`，避免动态环境光导致基线不稳定：

- [桌面登录页](evidence/login-1440.png)
- [平板宽度登录页](evidence/login-768.png)
- [移动宽度登录页](evidence/login-390.png)

### BLOCKED / 未验证

| 项目 | 原因 | 解阻方式 |
| --- | --- | --- |
| 30 个 Admin 页面的登录后截图、空态/错误态基线 | 本轮未启动隔离后端/数据库，未建立测试会话 | 使用合成数据启动隔离 API/测试库，提供完整权限及受限角色测试账号；各域迁移前采集 |
| 真实登录、refresh、登出、权限拒绝与保护账号 | 本轮不使用用户/生产身份，拦截不等于真实后端 | 在隔离环境执行真实登录和角色矩阵回归 |
| CRUD、上传、导入发布、批量部分失败 | 需要隔离数据和任务环境；P0 未执行写操作 | 各批准备最小 fixture，仅写入专用测试数据 |
| 实时 AI/OCR/任务完整处理 | 依赖额外服务，本轮未调用 | UI 可用固定 fixture 验证展示；真实服务另行安排，不混为 PASS |
| 独立 QA | `.claude/agents`、`.codex/agents` 有开发/审查角色，未发现专用 QA 配置；本轮由审计者采证 | P5 明确执行者与独立性，不要求为此先建平台 |

仓库未配置 Playwright npm script/config 或依赖；本机可用 CLI 已用于本轮浏览器采证。后续应复用此能力，确需持续回归再补最小配置。

## 8. 接入方案与预计文件

shadcn 官方 [Tailwind v4 / React 19 指引](https://ui.shadcn.com/docs/tailwind-v4) 已核对：支持 v4 的 `@theme`/`@theme inline`，同时说明已有 v3 项目可保留 v3；这不构成让当前 v4 项目降级的理由。**本轮未核验具体 CLI 发布版本或生成组件的 peer 依赖，不能承诺 2.3.0 或其他版本已兼容。** 在 P1 临时副本验证并记录固定版本后再引入。

| 阶段 | 预计新增/修改文件 | 控制范围 |
| --- | --- | --- |
| P1 | `admin-frontend/components.json`、`package.json`、`package-lock.json`、必要 `src/components/ui/*` | 只合并真实需要的配置与依赖；无核心版本变更 |
| P1/P2 | `src/lib/utils.ts`（仅在合并策略确需变化时）、`src/app/globals.css` | cn 全站语义单独评估；CSS 增量映射，不替换原文件 |
| P2 | `docs/ui-refactor/design-system.md` | 只写已实施值和使用规范 |
| P3 | `src/components/layout/{admin-shell,sidebar,topbar}.tsx`、必要 `src/components/admin/management-ui.tsx` | 保留公式专注模式、权限来源与滚动边界 |
| P4 | 本报告页面表中的入口及其实际展示组件、相关现有测试 | 按域分批；不预先承诺每个文件都必须修改 |
| P1–P5 | `docs/ui-refactor/migration-report.md`、相关 `src/**/*.test.ts`、必要浏览器证据 | 每批记录，避免重复报告体系 |
| 规则同步 | `docs/frontend/ADMIN_UI_RULES.md`、`docs/INDEX.md` | 实施后再同步已实现设计事实；本轮仅登记文档入口 |

默认不改 `src/lib/api/*`、`src/lib/auth/*`、`src/lib/permissions/*`、业务 hooks/DTO、后端、小程序、CI 和部署配置。现有测试可补充必要兼容用例，但不能用删断言或改请求预期让视觉改造通过。

## 9. 本轮交付与下一阶段边界

- 已完成：依赖/布局/组件/测试审计、32 入口与共享/页面内组件盘点、静态基线、登录页截图与未登录行为采证、修订计划。
- 部分完成：全站视觉/功能基线；登录后部分仍 BLOCKED，不能写成 P0 全量验收通过。
- 未完成：shadcn 接入、Token 映射、布局/页面迁移、P5 最终及独立 QA。
- 已发现问题：Tailwind 前提错误、共享组件接口差异、CSS layers 覆盖风险、窄屏导航静态缺口、主题范围不清和既有 lint warnings。

下一阶段按修订计划补齐受影响页面基线，并在临时副本验证 shadcn 最小接入。当前交付不包含代码改造、提交、推送或部署。
