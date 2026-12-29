---
type: historical
status: historical
---

# Admin UI 升级迁移与验证记录 · Part 2：登录、内容工作区与焦点收尾

[← 返回迁移报告索引](../migration-report.md)

## 8. 分支审查修复与登录玻璃增强（2026-11-15）

- 修复公式创建／编辑页因布局例外而强制折叠侧栏的问题；桌面悬停、键盘焦点均可展开，并可访问子导航与唯一登出按钮。
- 修复旧 hovered 状态压过显式菜单激活的问题；点击或键盘激活另一父项时清除旧悬停，仍只展开一组。
- 知识图谱的 overlay 全屏降级复用 `BodyPortal`，脱离页面入场动画的 transform 包含块；正常与原生全屏保留原位，Escape 恢复普通面板。1440×900 下实测面板 left/top 为 12px、bottom 为 888px，未越出视口。
- 在已有未提交登录页上增量增强，不恢复或覆盖用户既有重构：按用户选择切换到石墨蓝灰（A），把玻璃改为低不透明度深色基底、30px 模糊、126% 饱和度、细边框与轻微指针反射，去除造成塑料感的乳白厚涂层；倾斜上限为 X ±8°／Y ±10°，使用稳定父级坐标、限幅和 380ms 缓动，聚焦输入时静止，触屏／减少动画时禁用倾斜。认证、API 和跳转逻辑不变，globals.css 本轮未修改。
- 上一轮新增／补充侧栏显式激活、公式编辑器展开、图谱全屏挂载、登录倾斜／复位／触摸／减少动画回归。该轮 `npm run check` 通过：167 个测试文件、1967 项测试，TypeScript 与 33 条路由 Production Build 通过；ESLint 0 errors／136 warnings。
- 上一轮本地生产构建的 Playwright 合成响应验收通过：公式编辑器鼠标／键盘展开、菜单显式切换、图谱降级全屏与 Escape、登录密码显隐、提交 loading／单次请求、泛化错误与编辑清除、聚焦静止与减少动画。1440×1000、768×900、390×844、320×568、844×390 均无横向溢出；短视口允许纵向滚动；0 pageerror。首次脚本将 Next 路由 announcer 与登录错误同选导致断言歧义，修正为 `#login-error` 后通过，非业务缺陷。
- 证据：`/tmp/memograd-glass-fixes-check.log`、`/tmp/memograd-glass-verification.json`、`/tmp/memograd-glass-verification.cjs`、`/tmp/memograd-login-glass-1440.png`、`/tmp/memograd-login-glass-390.png`、`/tmp/memograd-login-glass-tilted.png`；Impeccable 机械检查结果为 `[]`，不替代视觉与交互验证。
- 用户已选定石墨蓝灰（A）并写入登录页；其余配色候选截图仅保留在隔离浏览器中。未执行 Git 提交／push／合并／部署，也不代表真实后端、生产账号或独立 QA 验收。

### 8.1 石墨蓝灰与薄玻璃最终修订（2026-11-15）

- 范围仅登录页展示层与本节／Admin UI Rules 文档；保留已有未提交工作，不新增依赖，不修改认证、API、权限、跳转及后台全局主题。
- 采用用户选择的 A 石墨蓝灰；卡片使用 34% 深色底、30px 模糊、126% 饱和度。桌面与手机实看后，一次性移除全屏噪点、双重外描边，减弱左上白膜与背部光晕，保留细边缘高光、轻微指针反射和原倾斜行为。
- 最终代码重新运行 `npm run check` 通过：167 个测试文件／1967 项测试，TypeScript、33 路由 Production Build 通过；ESLint 0 errors／136 warnings，不将既有 warning 描述为零警告。
- 最终生产构建的 Playwright 合成响应验证通过：登录玻璃计算样式、倾斜范围、输入聚焦静止、密码显隐、loading／单次提交、泛化错误及编辑清除、减少动画；同时复验公式页鼠标／键盘展开侧栏、父菜单显式切换、图谱降级全屏与 Escape。1440×1000、768×900、390×844、320×568、844×390 无横向溢出，短视口可纵向滚动，0 pageerror。
- 最终检查日志：`/tmp/memograd-graphite-final-check.log`；浏览器脚本／报告：`/tmp/memograd-graphite-verification.cjs`、`/tmp/memograd-graphite-verification.json`；浏览器输出：`/tmp/memograd-graphite-browser.log`。本轮 Impeccable detector 仅执行一次，结果 `[]`，执行在最后一次噪点／反光收敛前，不作为最终视觉通过依据。
- 已实看最终桌面／手机截图：`<local-home>/.codex/visualizations/2026/11/14/01a1d942-05da-78e0-ad5e-4a35c71ab2b2/login-palettes/graphite-refined-1440.png`、同目录 `graphite-refined-390.png`；倾斜截图为同目录 `graphite-refined-tilted.png`。
- 边界：认证请求均使用合成响应，不代表真实后端、生产账号或独立 QA 验收；未提交、push、合并或部署。上述两篇 docs 当前被 Git 忽略，已本地更新，未强制暂存。

## 9. P1／P2 内容工作区重构（2026-11-15）

### 9.1 范围与设计

- 按 [current_task.md](../../../prompts/tasks/current_task.md) 的修订计划，以 `/dashboard` 和 `/questions` 为优先样板；不重新初始化 shadcn，不升级 Next.js／React／Tailwind，不新增依赖，不改 API、认证、RBAC、路由和业务查询。
- 新增 `.admin-content-theme` 内容主题，仅作用于主工作区和 Portal 浮层；根 Token、侧栏和登录页保持不变。内容区采用冷灰画布、白色主表面、深蓝灰文字和青蓝强调，侧栏继续沿用暖白／蓝灰视觉。
- Dashboard 改为“标题与刷新 → 四个关键指标 → 次级指标带 → 宽幅趋势＋待办／审核 → 运营详情”。保留原有六个查询、7／30 日趋势、刷新防重、权限门禁和系统降级语义。
- Questions 改为“标题与总量 → 合并搜索／筛选 → 紧凑列表 → 右侧预览”的工作区；列表行减少独立卡片包裹，完整详情、编辑、版本和删除继续使用原抽屉与确认框。保留 URL 同步、分页、选择、导出、批量入口和只读权限。
- Portal 抽屉、确认框和题目提示显式继承内容主题；完整详情中重复的“辅助信息”已去除；320px 下分页按钮允许换行，避免“下一页”被裁切。

### 9.2 文件与边界

- 主题与布局：`admin-frontend/src/app/globals.css`、`src/components/layout/admin-shell.tsx`、`src/components/layout/navigation.module.css`、`src/components/admin/management-ui.tsx`、`src/components/ui/confirm-dialog.tsx`。
- Dashboard：`src/app/(admin)/dashboard/page.tsx`、`components/dashboard-trend-chart.tsx`、`components/review-status-chart.tsx`。
- Questions：`src/app/(admin)/questions/page.tsx`、`question-filter-toolbar.tsx`、`question-list-card.tsx`、`question-list-feedback.tsx`、`question-list-pagination.tsx`、`question-list-toolbar.tsx`、`question-side-detail-panel.tsx`、`question-detail-drawer.tsx`、`question-detail-view.tsx`、`question-message-toast.tsx`、`components/question-secondary-info.tsx`。
- 侧栏 DOM、样式、宽度、展开收起、权限、搜索、用户区和退出入口未改；登录页未改；`package.json` 和锁文件未改。

### 9.3 检查与浏览器验收

- `npm run check` 退出码 0：167 个测试文件／1967 项测试通过；TypeScript 通过；33 条路由 Production Build 通过；ESLint 0 errors／134 个既有 warnings。
- Playwright 本地开发环境覆盖 Dashboard 与 Questions 的 1440、1920、768、390、320 宽度；文档级无横向溢出，Console error 0，pageerror 0。
- 共享主题代表性冒烟：`/app-users`、`/roles`、`/audit-logs`、`/imports/tasks`、`/ai-settings` 在 1440 宽度加载后文档级无横向溢出；Console error 0。该结果只证明共享 Token 未造成即时布局/运行时回归，不代表这些页面的 P3 结构重构已完成。
- 交互核验：侧栏收起／悬停展开、7／30 日切换、刷新、关键词搜索、科目筛选、分页、行选择与批量条、右侧预览、完整详情抽屉、编辑入口、删除确认与取消均通过；选中行与批量勾选未互相触发。
- 视觉核验：Dashboard 主次指标、趋势与待办比例清楚；Questions 首屏密度提升，复杂公式和长文本仍在自身容器内换行／滚动；移动端为单栏列表并隐藏右侧预览。
- 证据：`/tmp/ui-refactor-current/dashboard-1440.png`、`dashboard-1920.png`、`dashboard-768.png`、`dashboard-390.png`、`dashboard-320.png`、`questions-1440.png`、`questions-1920.png`、`questions-768.png`、`questions-390.png`、`questions-320.png`、`questions-drawer-1440.png`、`questions-confirm-1440.png`、`sidebar-hover-1440.png`；关键副本见 `evidence/qa-2026-11-15-dashboard-workspace-1440.png`、`evidence/qa-2026-11-15-dashboard-workspace-390.png`、`evidence/qa-2026-11-15-questions-workspace-1440.png`、`evidence/qa-2026-11-15-questions-workspace-390.png`、`evidence/qa-2026-11-15-questions-drawer-1440.png`、`evidence/qa-2026-11-15-sidebar-hover-1440.png`。

### 9.4 状态分类

- **已完成**：P1 Dashboard、P2 Questions、内容主题作用域、窄屏分页修复、详情重复信息修复、全量前端检查、两页多视口与关键交互验收。
- **部分完成**：全站 P3 推广；当前只完成两个优先样板页，其他 Admin 页面仍沿用旧内容视觉。
- **未完成**：暗色主题、主题切换、独立 QA 最终签收、生产管理员登录后的真实数据验收、生产部署与最新 UI 上线。
- **BLOCKED**：computer-use 的 `node_repl` 仍被 `sandboxCwd` 校验拦截；独立 QA 平台未交付；生产验收缺少授权与凭据。
- **已发现的问题**：本地 `/health/ready` 仍返回 503（`db_pool` 的 `NullPool` 与 Alembic stale），未在 UI 范围修复；不代表本轮前端构建或页面交互失败。
- 本轮未提交、未推送、未部署；主工作区用户已有改动未触碰。

### 9.5 Questions 层级与 sticky 回归修复（2026-11-15）

- 已复现“更多条件”浮层被下方列表遮挡：`ManagementPage` 的入场动画为每个直接子项建立 stacking context，筛选工具栏内部的 `z-30` 无法越过后出现的列表容器。修复为筛选工作区根节点 `relative z-20`，保留内部浮层层级；同时把浮层宽度限制为 `min(300px, 100vw - 2.5rem)`，避免 320px 视口左侧裁切。
- 已复现右侧详情卡随页面滚动离开视口：网格使用 `items-start` 时，`aside` 高度退化为 sticky 子项自身高度，粘附容器没有可移动空间。修复为 `aside` 增加 `self-stretch`，保留列表卡的紧凑高度，同时让 sticky 在整行高度内生效。
- 验证：`question-filter-toolbar.test.ts` 3 项通过；Playwright 在 1440px 验证“常用筛选/更多条件”均覆盖列表与详情卡上方，滚动后详情卡保持在主工作区顶部；390px 与 320px 无文档级横向溢出，320px 浮层左右边界为 `5–285px`。本次修复后 Console error 0。
- 证据：`/tmp/questions-more-fixed-1440.png`、`/tmp/questions-sticky-fixed-1440.png`、`/tmp/questions-more-fixed-390.png`、`/tmp/questions-common-fixed-1440.png`。
- 全量门禁：`npm run check` 退出码 0；167 个测试文件／1967 项测试通过；TypeScript、Lint（0 errors／134 个既有 warnings）、33 条路由 Production Build 全部通过。
- 边界：本次只修复 Questions 展示层级与滚动定位，未改变查询、分页、选择、导出、详情/编辑/删除或权限行为。

### 9.6 Questions 详情抽屉底部留白修复（2026-11-15）

- 用户截图中的“版本历史”和“辅助信息”位于 `QuestionDetailView` 的 `px-7` 容器之外，标题和说明直接贴到抽屉左边界。为 `QuestionVersionHistorySection` 与 `QuestionSecondaryInfo` 增加可选 `className`，抽屉视图传入 `px-7`；侧栏预览不传，保持原有 `p-5` 体系。
- `辅助信息` 的顶部边框仍跨越完整抽屉宽度，内容与标题与题干、选项、答案、解析的左右边界对齐；未改变折叠、版本选择、版本对比或导入信息字段。
- 验证：抽屉相关测试 6 项、查询边界测试 59 项通过；1440px 实看“版本历史”“辅助信息”均从抽屉内容基线开始；`npm run check` 退出码 0：167 个测试文件／1967 项测试，TypeScript、Lint（0 errors／134 个既有 warnings）、33 条路由 Production Build 全部通过。
- 证据：`evidence/qa-2026-11-15-question-drawer-padding-1440.png`。

## 10. P3 分域收敛与响应式细节（2026-11-15）

### 10.1 范围

- 继续使用现有 `.admin-content-theme`、`ManagementPage`、`ManagementPanel`、`MetricStrip` 与语义 Token，不新增 UI 框架、状态层、表单引擎或运行时依赖，不修改 API、认证、RBAC、路由、查询参数和业务状态。
- `/review`、`/formulas`、`/syllabus`、`/system/tasks`、`/ai-settings` 已完成上一轮结构收敛：审核列表与公式卡改为连续工作面板，考纲版本与知识点减少独立卡片，系统诊断保留业务必要分组，AI 设置保留配置分区和指标带。
- `/coverage` 的“治理范围与覆盖矩阵之间异常空白”在 1440×900、1440×1000 和实际加载后均未复现；本轮未为不可复现问题改写布局。
- 推荐四页原先仍使用独立 `Card` 与外层表格卡片叠加，已统一为连续诊断面板和嵌入式表格；仅保留诊断分组、告警和表单区域的必要容器。
- `/ai-settings` 的模型配置表在窄屏不再压缩“功能映射”列，改为自身横向滚动；`/system/tasks` 操作列增加最小列宽和 `whitespace-nowrap`，避免“详情／执行”被拆成竖排。

### 10.2 实际修改

- 推荐报表：`src/app/(admin)/recommendation/reports/page.tsx` 移除 `KVCard`／`Card`，用连续指标带、`ManagementNotice` 和嵌入表格组织健康度、推荐质量与知识图谱质量。
- 推荐指标：`src/app/(admin)/recommendation/metrics/page.tsx` 将日期筛选放入 `ManagementPanel` 头部，指标表嵌入面板，说明和加载状态放入底部状态行。
- 推荐策略：`src/app/(admin)/recommendation/strategies/page.tsx` 将默认策略说明改为提示带，策略表与编辑表单改为统一面板并复用 `Input`／`FieldLabel`。
- 推荐实验：`src/app/(admin)/recommendation/experiments/page.tsx` 将新建、实验列表和分组对比改为统一面板，复用 `Textarea`／`CustomSelect`／`Input`。
- 表格基础层：`src/components/data-table/data-table.tsx` 增加可选 `className`，允许面板内表格移除重复边框；默认外观保持不变，现有调用不受影响。
- 窄屏表格：`src/app/(admin)/ai-settings/components/model-cards.tsx` 为模型表建立 `min-w-[880px]` 的自身滚动区；`src/app/(admin)/system/tasks/page.tsx` 调整任务表操作列宽并禁止操作文本换行。

### 10.3 验证

- `npm run check` 退出码 0：167 个测试文件／1967 项测试通过；TypeScript、Lint（0 errors／134 个既有 warnings）和 33 条路由 Production Build 全部通过。
- 改动文件定向 `npm run typecheck` 与 ESLint 通过；推荐页契约测试与 `DataTable` 测试共 18 项通过；`git diff --check` 无输出。
- Playwright 实看推荐四页 1440／390：文档级无横向溢出；推荐报表热门题目抽屉可打开并以 Escape 关闭；日期输入可更新；策略编辑面板可打开／关闭；实验新建表单可打开／取消。
- 全 Admin 路由在 390 与 320 宽度扫描：27 个已覆盖路由文档级均无横向溢出；知识图谱保留自身画布内部尺寸，不撑开文档。AI 设置模型表在 390px 下使用内部横向滚动，文档宽度保持 `384/390`。
- 1440px 检查 `/recommendation/reports`、`/recommendation/metrics`、`/recommendation/strategies`、`/recommendation/experiments`、`/ai-settings`、`/system/tasks`、`/coverage`：Console error 0、pageerror 0。
- 证据：`evidence/qa-2026-11-15-recommendation-reports-1440.png`、`qa-2026-11-15-recommendation-reports-390.png`、`qa-2026-11-15-system-tasks-actions-1440.png`、`qa-2026-11-15-ai-models-390.png`。

### 10.4 状态

- **已完成**：推荐四页结构收敛、嵌入式表格复用、模型表与任务操作列窄屏修复、全量前端门禁、全路由 390／320 文档级溢出扫描。
- **部分完成**：P3 全站交互回归仍按页面分别记录；独立 QA 最终签收、生产管理员登录后的真实数据核验和生产部署未执行。
- **未完成**：暗色主题、主题切换、独立 QA 平台、生产发布与最新 UI 上线。
- **未验证**：推荐页写操作仅验证面板开关和日期筛选，未触发真实聚合、补跑、策略保存或实验创建；这些接口行为仍以现有测试和隔离环境为准。

## 11. P3 可访问性与交互收尾（2026-11-15）

### 11.1 修复

- 动画折叠容器：`/syllabus` 的新建表单与科目分组、`/roles` 的权限分类、`/ai-settings` 的第三方 API 示例区在关闭态补 `aria-hidden` 与 `inert`，避免动画期间隐藏输入仍进入 Tab 顺序；展开态恢复可聚焦。
- 创建分类弹窗：`/formulas/categories` 的 `FormulaCategoryDialog` 改为共享 Radix `Dialog`，保留原有创建请求与字段，补齐标题/描述、关闭按钮名称、Escape、焦点进入、关闭后返回触发按钮和 Portal 层级。
- 分段选择语义：`/imports/batch-image` 的 OCR 模式选择器增加 `role="group"`、组名称与按钮 `aria-pressed`，当前模式不再只依赖颜色。
- 测试契约：`imports/questions` 详情已使用共享 Dialog 后，旧 overlay 契约测试同步改为验证共享 Dialog，其余仍使用自制 Portal 的导入浮层继续保留原断言。

### 11.2 代表性交互回归

- `/formulas/categories`：分类搜索、树节点切换、子项管理、状态切换后取消、`新建分类`/`同级新增` 弹窗的 Escape 与焦点返回。
- `/imports/batch-image`：科目下拉选择、空文件时 `开始导入` 禁用、OCR 模式切换及 `aria-pressed`。
- `/imports/text-import`：输入/预览 Tab 切换、文本输入与解析入口；未执行真实导入写入。
- `/imports/maintenance`：告警/清理 Tab、Dry-Run；未执行真实清理。
- `/knowledge-graph`：节点选择、邻居切换、缩放/重置、overlay 全屏与 Escape。
- `/exams/[id]`：题号导航打开题目详情弹层并以 Escape 关闭。
- `/formulas/[id]`：预览区域、内容编辑 Tab、块搜索、完成返回列表。
- `/formulas/new`：页面加载、基础信息/编辑分区与必需操作入口；未执行保存草稿。
- `/syllabus`、`/roles`、`/ai-settings`：收起态焦点退出、展开态焦点恢复。

### 11.3 门禁与边界

- `npm run check` 退出码 0：167 个测试文件／1967 项测试；TypeScript；Lint 0 errors／133 个既有 warnings；33 条路由 Production Build。
- 30 个已覆盖 Admin 路由在 390px 与 320px 宽度复扫：文档级无横向溢出、无 pageerror；交互页面 Console error 为 0，唯一例外是 `/imports/maintenance` 既有查询 404。
- **已知问题**：`/imports/maintenance` 的 `GET /api/admin/v1/imports/pipelines` 仍返回 404，属于既有后端路由顺序问题，本轮未改后端；告警查询因此不能标记为通过。
- **未验证**：Playwright 无头环境中的原生 Fullscreen API Escape 退出不能作为有效证据；已单独验证 overlay fallback 的 Escape。真实写操作、生产管理员登录后的真实数据验收、独立 QA 最终签收仍 BLOCKED。
- **状态**：P3 代表性交互与可访问性收尾完成；完整 CRUD/真实数据和生产验收未完成。未提交、未推送、未部署。

## 12. P5 路由扫描、独立审查与题库抽屉焦点（2026-11-15）

### 12.1 独立代码审查

- 审查者：Rawls（独立审查代理）；范围仅限折叠容器、共享 Dialog、OCR ARIA 语义、契约测试及直接调用链。只读验证，未修改代码、未提交、未部署。
- Critical 0。Important 1：两个结构契约测试的名称暗示已覆盖 Escape、焦点和 Portal 行为，实际只做源码模式匹配；已将名称收敛为“共享 Dialog 结构契约”，未引入 jsdom 或新测试依赖。
- Minor：审查建议删除 `/formulas/categories` 的手动焦点恢复，理由是 Radix 内置 `FocusScope` 会自动返回焦点。浏览器实测该弹窗没有 `DialogTrigger`，关闭后焦点落到 `body`；恢复逻辑保留，建议不采纳。
- Minor：`.playwright-cli/` 产物未忽略；已在根 `.gitignore` 增加该目录，避免页面快照和日志误入版本控制。

### 12.2 题库详情抽屉焦点边界

- `QuestionDetailDrawer` 原实现只有 `role="dialog"` 和 Portal，打开后没有把焦点移入抽屉，Tab 可进入背景，关闭后也不返回触发元素。
- 修复采用组件内局部焦点管理：打开时保存当前焦点并聚焦抽屉，`focusin` 离开时拉回；关闭时恢复触发元素。`aside` 增加 `tabIndex={-1}`。
- 滚动锁、Escape、未保存修改保护和嵌套确认框仍由页面层 `useQuestionEditor` 统一持有；抽屉不重复注册 Escape，避免绕过危险操作确认。嵌套确认框通过顶层 `[role="dialog"][aria-modal="true"]` 判定拥有焦点。
- 抽屉内存在 Portal 到 `document.body` 的选择器（题目版本选择、`CustomSelect`、共享 `Select`、公式分类选择）。这些浮层增加 `data-focus-passthrough`，共享 `Drawer` 与题库抽屉在焦点陷阱中放行该标记，避免把搜索框或选项焦点抢回底层抽屉。
- Playwright 验证：30 次 Tab 后焦点仍在抽屉内；删除确认框打开后拥有焦点，Escape 只关闭确认框；确认关闭后焦点回到删除按钮；抽屉关闭后焦点回到“完整详情”触发按钮；滚动锁从 `hidden` 恢复为空；Console error 0。
- 版本选择器验证：打开后焦点位于“搜索版本号、修改人或修改原因”输入框，未被底层抽屉夺回。

### 12.3 全路由桌面／平板扫描

- 29 个 Admin 路由入口（28 个静态入口 + 当前存在的 `/formulas/290`）在 1440×1000、768×900 两个视口共执行 58 次加载。
- 结果：导航错误 0、文档级横向溢出 0、pageerror 0；29 个入口均返回 HTTP 200。唯一 Console error 为 `/imports/maintenance` 既有 `GET /imports/pipelines` 404，在桌面和平板各出现一次。
- 该扫描只证明路由可达、页面无文档级溢出和运行期异常；不证明写操作、真实业务数据、权限组合或生产环境通过。

### 12.4 修改文件与门禁

- `admin-frontend/src/app/(admin)/questions/question-detail-drawer.tsx`
- `admin-frontend/src/app/(admin)/questions/question-detail-drawer.test.ts`
- `admin-frontend/src/lib/modal-focus.ts`
- `admin-frontend/src/components/ui/drawer.tsx`
- `admin-frontend/src/components/ui/drawer.test.ts`
- `admin-frontend/src/components/ui/custom-select.tsx`
- `admin-frontend/src/components/ui/select.tsx`
- `admin-frontend/src/components/questions/question-version-picker.tsx`
- `admin-frontend/src/components/formulas/formula-category-picker.tsx`
- `admin-frontend/src/components/formulas/formula-category-dialog.test.ts`
- `admin-frontend/src/app/(admin)/imports/import-overlay-contracts.test.ts`
- `.gitignore`
- `npm run check` 退出码 0：167 个测试文件／1967 项测试、TypeScript、33 条路由 Production Build；Lint 0 errors／133 个既有 warnings。
- 证据：`/tmp/ui-refactor-current/p5-route-scan-2026-11-15.json`、`/tmp/pw-ui-qa/question-drawer-check.js`、`/tmp/pw-ui-qa/focus-check.js`。
- **状态**：已完成独立审查回归、题库详情抽屉焦点修复和桌面／平板全路由扫描；独立 QA 最终签收、真实写操作和生产验收仍未完成。未提交、未推送、未部署。

## 13. 导入审核浮层焦点收尾（2026-11-15）

### 13.1 共享焦点能力

- 新增 `admin-frontend/src/lib/use-modal-surface.ts`，统一处理模态浮层的焦点进入、`focusin` 陷阱、关闭后返回、可选 Escape 和顶层模态判断。题库详情抽屉从局部实现收敛到该钩子；导入审核详情、AI 批量补全和快速补充答案弹层接入同一路径。
- 页面级 Escape 仍承担业务守卫：`/imports/review` 只有当审核抽屉是顶层 `[role="dialog"][aria-modal="true"]` 且不存在 `data-focus-passthrough` 浮层时才关闭。这样嵌套确认框、批量弹层和 Portal 下拉不会被抽屉误关闭。
- 编辑态科目下拉补 `data-focus-passthrough`，并在触发按钮与 Portal 根节点处理 Escape；下拉关闭不回写业务字段，审核抽屉保持打开。

### 13.2 浏览器回归

- 审核详情：打开后焦点进入；30 次 Tab 不逃逸；点击“通过”打开“通过导入题目”确认框，确认框拥有焦点，Escape 只关闭确认框；审核抽屉仍可见；关闭后焦点返回“预览详情”触发按钮。
- 编辑态科目下拉：打开后 `data-focus-passthrough` 浮层可见，Escape 后下拉隐藏而审核抽屉仍可见。
- AI 批量补全：焦点进入弹层，Escape 关闭，焦点返回“AI 批量补全”按钮。
- 快速补充答案：本地没有待审核批次，按钮为禁用状态，未执行打开/关闭回归；不能据此宣称该弹层已通过浏览器验收。
- 题库详情与题目版本选择器在共享钩子重构后复验：焦点陷阱、嵌套删除确认、Escape、关闭返回、滚动锁和版本搜索框焦点均通过。

### 13.3 门禁与状态

- `npm run check` 退出码 0：167 个测试文件／1967 项测试、TypeScript、33 条路由 Production Build；Lint 0 errors／133 个既有 warnings。
- 本批新增/修改文件：`src/lib/use-modal-surface.ts`、`src/app/(admin)/questions/question-detail-drawer.tsx`、`src/app/(admin)/imports/review/page.tsx`、`src/app/(admin)/imports/review/components/review-detail-drawer.tsx`、`review-batch-answer-dialog.tsx`、`review-batch-complete-dialog.tsx`、`review-drawer-edit-form.tsx`。
- **已完成**：导入审核详情、AI 批量补全、科目下拉和题库详情焦点/Escape 回归。
- **未验证**：快速补充答案弹层运行时交互、真实审核写操作、独立 QA、生产管理员登录后的验收和生产发布。

## 14. 导入题目详情焦点与模态 Escape 收尾（2026-11-15）

### 14.1 问题与修复

- Playwright 实测 `/imports/questions` 的详情弹层由 `previewId` 状态程序化打开，使用共享 Radix Dialog 但没有 `DialogTrigger`。按 Escape 或关闭按钮后，Radix 默认焦点回落落到 `body`，没有回到行内“查看”按钮。
- `ImportQuestionsPage` 新增 `previewTriggerRef`，点击“查看”时记录 `event.currentTarget`；`DetailModal` 在 `DialogContent.onCloseAutoFocus` 中阻止默认行为并聚焦仍连接的触发按钮。详情请求、文本/JSON 切换、审核批次链接和关闭按钮行为未改。
- 同时把导入题目列表从“每题一张圆角卡”收敛为同一面板内的连续数据行，使用分隔线、行 hover 和统一内边距；字段、状态、批次、题干预览和“查看”操作保持不变。
- `use-modal-surface` 及两个页面级 Escape 守卫原先通过全文档 `querySelector` 判断 `data-focus-passthrough` / 展开 combobox / listbox。现收敛为 `hasOpenTransientOverlay()`，只把可见的瞬态浮层视为接管 Escape，避免隐藏浮层吞掉顶层模态的 Escape。
- 可见浮层仍按现有设计接管 Escape，避免下拉与父模态同时关闭；跨模态的 owner 精确绑定未在本轮引入，属于后续如出现多浮层并存的独立改进项。

### 14.2 浏览器回归

- `/imports/questions` 1440：详情打开后焦点位于“文本”标签；Escape 关闭后 `role="dialog"` 数量为 0，activeElement 为“查看”按钮；点击“关闭导入题目详情”关闭时同样回到“查看”。
- `/imports/questions` 搜索“循环队列”后行数收敛为 1，打开详情并 Escape 后焦点仍回到“查看”；390 宽度下文档 `scrollWidth=384`、`clientWidth=390`，无横向溢出，连续列表保持可读。
- `/imports/review`：编辑态科目下拉打开后 `data-focus-passthrough` 可见；第一次 Escape 只关闭下拉，抽屉保持打开且焦点回到“选择科目”；第二次 Escape 关闭抽屉，焦点回到图标按钮“预览详情”。
- `/admin-users`：新建管理员表单打开后焦点进入 `admin-username`，Escape 关闭后回到“新建管理员”触发按钮。
- `/exams/[id]`：题号导航用按钮打开和用快捷键 `J` 打开均进入数字输入框；Escape 关闭后分别回到题号按钮和快捷键触发前的“返回列表”按钮。

### 14.3 门禁与提交

- `npm run check` 退出码 0：168 个测试文件／1970 项测试通过；TypeScript；Lint 0 errors／133 个既有 warnings；33 条路由 Production Build 通过。
- 全路由回归：30 个 Admin 入口在 1440×900 下均 HTTP 200，文档级横向溢出 0，pageerror 0；唯一 Console error 仍是 `/imports/maintenance` 既有 `GET /imports/pipelines` 404。
- 提交：`ba371e86 fix(admin): 修复导入题目详情焦点返回并收敛列表`、`4c0391f5 fix(admin): 收紧模态浮层对隐藏下拉的 Escape 判定`；均已推送 `origin/codex/admin-ui-refactor`，未合并 `main`、未部署。
- 本批文件：`imports/questions/page.tsx`、`imports/import-overlay-contracts.test.ts`、`lib/modal-focus.ts`、`lib/modal-focus.test.ts`、`lib/use-modal-surface.ts`、`admin-users/page.tsx`、`imports/review/page.tsx`。

### 14.4 独立审查边界

- 独立审查代理已启动并给出有限结论，但因重复调用同一 `git show` 被系统停止，未完成逐文件覆盖；其 `npm run check` 结果对应工作区而非当时 HEAD，不能作为最终独立 QA 签收。
- 审查把侧栏、登录页、顶栏、`components.json` 和 Radix/CVA/tailwind-merge 相对 `origin/main` 的差异列为 Critical。这些改动来自本计划开始前的 `abdb5bb3`、`d1ec5a96` 等提交，当前计划以当时分支为“现状”基线；本批未修改侧栏或登录页，不能据此回退用户已确认的现状。
- 审查指出 `lib/permissions/permissions.ts` 的 `system:read` 与 Dashboard 诊断查询门禁属于边界外改动。该改动同样来自 `abdb5bb3`，本批未改；是否保留应作为独立技术债决策，不在本轮擅自回退或扩大权限改动。
- 真实数据写操作已由 §15 的 `/exams` 隔离闭环补齐；仍需独立 QA 最终签收、生产管理员登录后的验收和生产发布。`/imports/maintenance` 的既有 404 与 `/exams` 删除后的详情 404 Console 错误均未在 UI 范围修复。源码字符串契约测试仍不能替代浏览器行为测试，本轮新增的焦点/Escape 行为已有 Playwright 证据。
- 未处理项：`/ai-settings` 与 `/imports/*` 的页面标题仍有自定义 `h2`／`h3` 层级，未在本轮改为 `ManagementPageHeader` 的 `h1` 结构；这是语义层优化，不影响当前视觉与交互，需在后续可访问性批次单独处理。
