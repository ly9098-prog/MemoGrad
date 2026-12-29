---
type: historical
status: historical
---

# Admin UI 升级迁移与验证记录 · Part 1：基础接入与最终 QA

[← 返回迁移报告索引](../migration-report.md)

> 日期：2026-11-16。状态：历史 P1–P4 基础接入与全入口语义 Token 收敛完成；内容工作区 P1／P2 完成、P3 已完成代表性交互回归与可访问性收尾。静态门禁全通过；实现者本地隔离环境完成登录、题目工作台、可逆保存、受限角色、`/roles`、三档视口、合成文本导入审核/发布、CSV 文件上传、批量部分失败、题库 CSV 下载、用户封禁/解封/导出、管理员创建/编辑/重置/强退/停用、科目启停保护、审计日志筛选/详情/分页，以及历史 PaddleX 图片/PDF OCR 验证；生产环境完成只读基础设施与公开页面验收。独立 QA 首轮产出 90 条路由矩阵原始证据；2026-11-16 独立 QA 的代码／构建复核、最终 HEAD 定向运行时回归、全路由矩阵、管理员账号／只读角色／试卷真实写闭环，以及导入→审核→发布与 CSV 直接导入闭环已完成（§17）。Dashboard 无权限请求门禁与导入发布统计漏计已在本地修复并完成运行时回归（§17.10）；OCR 写流程在本轮复验时因外部 PaddleX 端点超时 BLOCKED；生产管理员登录后的真实数据 CRUD/审核、生产发布和最新 UI 部署仍未执行。
> 本记录只登记已发生的改动、已执行检查和明确阻塞；Mock、静态检查与真实后端验收分开记录。
> 2026-11-17 补记：Dashboard 双参考重构及后续工作台优化见 §20–24；§1–19 保留历史轮次语境。最新实现、独立源码问题闭环与最终检查以 §24 为准；用户视觉确认及最新 UI 生产部署未执行。

## 1. P1：shadcn/ui 最小接入

### 已完成

- 在临时副本核验并固定 `shadcn@4.23.0` 的生成结果；未直接覆盖现有同名组件。
- 新增 `admin-frontend/components.json`，使用 `radix-nova` 风格、Tailwind CSS 入口 `src/app/globals.css`、`@/*` alias、Lucide 图标。
- 新增精确依赖：`@radix-ui/react-dialog@1.3.1`、`class-variance-authority@0.7.1`、`tailwind-merge@3.7.0`。
- `cn` 改为 `twMerge(clsx(...))`，并补充类冲突测试。
- Button/Input/Card 保留原有外部 API 和业务视觉，增加 shadcn 风格结构与 `data-slot`。
- 新增 `Dialog`、`Textarea`；`ConfirmDialog` 改用 Radix Dialog，保留 loading 时禁止关闭、Escape、焦点返回和嵌套模态语义。

### 验证

- `npm run check` 退出码 0：154 个测试文件、1889 项测试通过；类型检查、生产构建通过；ESLint 0 error、137 个既有 warning。
- 浏览器试点覆盖 Button、Input、Card、ConfirmDialog 和 `/app-users` 列表页。
- 证据：`evidence/p1-app-users-before-1440.png`、`p1-app-users-after-1440.png`、`p1-confirm-before-1440.png`、`p1-confirm-after-1440.png`。

## 2. P2：Token 与基础组件

### 已完成

- 在 `globals.css` 增量加入 `background/foreground/card/popover/primary/secondary/muted/accent/destructive/success/warning/border/input/ring/overlay/sidebar` 等语义 Token，未替换登录页作用域和 KaTeX 资源。
- 将原危险红 `--color-accent` 收敛为蓝色强调，危险语义继续由 `--color-danger`/`--destructive` 承担。
- Button、Input、Card、Dialog、StatusBadge 消费语义 Token。
- `/app-users` 封禁原因输入改用 `Textarea`。

### 验证

- 浏览器 computed style 核对：`destructive` 为 `rgb(196, 77, 77)`，`popover` 为 `rgb(255, 253, 250)`，Textarea 背景为 `rgb(239, 235, 229)`。
- 证据：`evidence/p2-app-users-after-1440.png`、`p2-confirm-after-1440.png`。
- 21st.dev 参考截图：`p2-21st-sidebar-reference.png`、`p2-21st-data-table-reference.png`、`p2-21st-dashboard-reference.png`、`p2-21st-cards-reference.png`。

### 边界

- P1–P4 合并后的全量 `npm run check` 已通过：156 个测试文件、1896 项测试、类型检查、Lint、生产构建和 33 条路由全部通过。
- 未实现完整暗色主题，也未新增独立 spacing scale。

## 3. P3：全局布局

### 已完成

- `Sidebar` 支持 `desktop/mobile` variant，继续消费现有路由注册表、权限过滤、最具体路由匹配和分组手风琴。
- `Topbar` 增加当前路由面包屑式标题、窄屏菜单按钮和现有用户/登出入口。
- `AdminShell` 增加移动导航 Dialog，复用同一 Sidebar；关闭后焦点返回菜单按钮。
- 公式新建和数字 ID 编辑页继续隐藏全局 Topbar，保留专注编辑布局。

### 验证

- `npm run typecheck` 通过；定向 Vitest 4 个文件、27 项测试通过，其中 Sidebar/身份契约 22 项、新增基础组件 5 项。
- 浏览器检查 `/app-users` 的当前路由、分组展开、Escape 关闭、焦点返回均通过，无 page error。
- 证据：`evidence/p3-shell-1440.png`、`p3-mobile-navigation-390.png`。
- `p3-mobile-navigation-390.png` 已延迟 400ms 重拍；侧栏为 opaque `rgb(254, 252, 249)`，当前路由 `/app-users`，关闭后焦点返回菜单按钮，无横向溢出。

## 4. P4：全站页面壳与共享组件

### 页面覆盖

- 30 个 Admin 入口已全部纳入统一内容层：21 个页面直接使用 `ManagementPage`，7 个 `/imports/*` 页面由 `imports/layout.tsx` 统一包裹，`/formulas/new` 与 `/formulas/[id]` 保留专注编辑例外。
- 批次 A：`/dashboard`、`/app-users`、`/admin-users`、`/roles`、`/audit-logs` 统一页头、指标条、内容宽度和审计筛选面板；随后完成 Dashboard、小程序用户、管理员和审计日志组件的表面/状态语义 Token 清理，原有查询、权限、危险操作确认和分页逻辑未改。`/roles` 权限矩阵完成静态语义 Token 清理，并在 P5 完成真实超级管理员会话视觉与交互验收。
- 批次 B/C/E：`/subjects`、`/syllabus`、`/coverage`、`/knowledge-graph`、`/questions`、`/review`、`/formulas`、`/formulas/categories`、`/exams` 接入统一页壳；已有 `ManagementPage` 的页面继续复用。`/subjects`、`/syllabus`、`/coverage` 完成表面、文字、边框、状态和焦点语义化；`/questions` 完成列表、筛选、分页、编辑外壳与详情面板语义化；`/review` 完成工具栏、列表、分页、批量结果和详情抽屉语义化；`/exams` 列表进一步完成表面、筛选、表格行和移动列表的语义 Token 清理；详情页科目专用色保留。
- 批次 D：`/imports/*` 的导航改为统一圆角、语义 Token 和共享页壳；`/imports/history`、`/imports/maintenance`、`/imports/questions`、`/imports/tasks`、`/imports/text-import`、`/imports/batch-image` 与 `/imports/review` 均完成静态语义化，导入工作区、OCR 模式选择、Toast、上传状态、审核列表、批量弹窗与证据抽屉统一消费语义 Token；审核抽屉改为 Portal 到根层，移动端审核列表改为换行与容器内横向滚动。P4 时点未执行真实上传、OCR、轮询、下载和批量部分失败；P5 已补真实 CSV 上传、批量部分失败、题库 CSV 下载、真实图片/PDF OCR 与待审核题生成。合成文本导入审核/发布已完成。
- 批次 F：推荐四页统一 `ManagementPageHeader` 和操作区，并将状态色、Toast 与告警面板收敛到语义 Token；`/ai-settings`、`/system/tasks` 接入统一页壳；登录页保持独立视觉，根入口保持重定向。
- 2026-11-14 收尾：`/exams/[id]`、`components/formulas/*`、`/formulas`、`/formulas/categories`、`/formulas/[id]`、`/knowledge-graph`、`/ai-settings` 及其组件、`/system/tasks` 完成通用表面、边框、文字、状态、焦点和浮层语义化；`SUBJECT_JUMP_STYLE` 四科调色板、`/system/tasks` 4 个图表序列色、AI 设置 OCR 过滤紫色分类强调保留为专用视觉值；未改 API、权限、路由、请求或业务计算。

### 2026-11-14 题目编辑器与残留 palette 收敛

- 题目编辑器和题库共享组件共 22 个文件、约 159 处 Tailwind `slate/amber/red/emerald/green/orange` 类迁移到语义 Token；覆盖答案选择、选项分组、代码块、版本对比、解析模块、知识点编辑、图片上传、抽屉头和题目详情。
- 迁移同时清理了审计记录之外的残留：KaTeX 错误色、`/coverage` 质量问题提示、`/subjects` 加载错误与阻断行、AI 设置能力映射分隔线、`/syllabus` 圆点、`/exams/[id]` 科目跳转 fallback。
- 同步更新 `question-answer-editor.test.ts` 与 `question-structured-editors.test.ts` 的类名断言；未删除测试意图，未绕过类型或 Lint 门禁。
- `QuestionDetailDrawer` 与 `QuestionMessageToast` 改为 `createPortal(..., document.body)`，服务端静态渲染保留内联回退。原因是 `ManagementPage` 的 `isolate` 会建立独立 stacking context，页面内 `z-40` 会被全局 Topbar 的 `z-20` 遮挡，保存 Toast 也会被抽屉遮住。
- 当前 `rg` 扫描 `admin-frontend/src` 的带数字色阶 Tailwind 调色板类结果为 0；`text-white`/`bg-black` 仅保留在按钮前景、图片遮罩和登录页作用域。试卷四科调色板、任务图表序列色、OCR 紫色分类强调等专用 rgba/hex 视觉值继续保留。

### 32 入口账本

| 入口 | 状态 | 说明 |
| --- | --- | --- |
| `/dashboard` | 已迁移 | 统一页壳；表面与状态语义化，图表序列色保留；Playwright 1440/390 代表性检查 |
| `/login` | 复用达标 | 独立登录视觉，保留原 `.auth-surface` |
| `/` | 复用达标 | 根重定向，无业务 UI |
| `/app-users` | 已迁移 | 页头、指标条、共享表格/Textarea；表面、状态和分页语义化；隔离库完成搜索、封禁/解封、状态筛选和 CSV 导出 |
| `/admin-users` | 已迁移 | 页头、指标条、保护账号与确认流程保留；列表、模态与分页表面语义化；隔离库完成创建（可登录）、编辑、重置密码、强退和停用 |
| `/roles` | 已迁移 | 页头与权限矩阵表面/边框/状态/焦点语义化；权限集合、保存确认、禁用条件和事件处理未改；超管会话完成权限矩阵、锁定、保存确认/取消和三档视口验收 |
| `/audit-logs` | 已迁移 | 页头、筛选面板；列表/详情/筛选组件语义化；隔离库完成操作筛选、详情/原始 JSON、分页和 390px 溢出检查；修复列表操作人显示优先级并补 4 项测试 |
| `/subjects` | 已迁移 | 科目树表面/文字/状态/焦点语义化；隔离库合成父子科目完成父级保护、子级启停和搜索；生产真实数据回归 BLOCKED |
| `/syllabus` | 已迁移 | 版本索引、范围选择、映射明细表面/文字/状态语义化；保存与激活逻辑保留；真实数据回归 BLOCKED |
| `/coverage` | 已迁移 | 筛选、指标、覆盖矩阵、真题质量面板语义化；查询与状态计算保留；真实数据回归 BLOCKED |
| `/knowledge-graph` | 已迁移 | 全屏图谱与交互逻辑保留；页面壳、诊断侧栏、浮层和状态文字完成通用语义 Token 清理；关系类型色保留 |
| `/questions` | 已迁移 | 列表、筛选、分页、编辑外壳、详情面板与版本组件语义化；本地隔离环境完成登录后列表、详情/编辑抽屉、可逆保存、受限账号只读与 CSV 导出下载验收；生产数据、版本回滚回归 BLOCKED |
| `/review` | 已迁移 | 工具栏、列表、分页、批量结果与详情抽屉语义化；本地隔离库完成批量审核 1 成功/1 失败明细展示；生产数据重审、回滚与确认流程 BLOCKED |
| `/imports/questions` | 已迁移 | 页面、详情弹窗与空态语义化；查询参数与审核入口保留；真实数据回归 BLOCKED |
| `/imports/tasks` | 已迁移 | 上传、进度、质量报告与恢复操作完成语义 Token 清理；真实 multipart CSV 上传已完成（2 条合成题）；纯图片 PDF 已走通 `/imports/upload` 的 OCR/解析/去重管线 |
| `/imports/batch-image` | 已迁移 | 批量图片、SSE、并发选择与结果状态完成语义 Token 清理；真实 PaddleX 图片任务已完成并生成待审核题 |
| `/imports/text-import` | 已迁移 | 文本草稿、LaTeX 规则、解析结果、编辑与导入面板完成语义 Token 清理；真实解析/入库回归 BLOCKED |
| `/imports/review` | 已迁移 | 审核列表、筛选、分页、批量答案/补全弹窗、编辑表单与证据抽屉完成语义 Token 清理；审核抽屉 Portal 与移动列表换行/横向滚动修复；45 个测试文件、393 项通过；隔离库合成文本导入完成编辑保存、通过和发布；真实 OCR 已完成，真实数据审核仍 BLOCKED |
| `/imports/maintenance` | 已迁移 | 告警、清理步骤、结果表格和确认语义化；运维操作与确认逻辑保留；真实清理回归 BLOCKED |
| `/imports/history` | 已迁移 | 批次列表、详情、发布/删除确认语义化；真实发布/删除回归 BLOCKED |
| `/formulas` | 已迁移 | 列表、分类、审核、批量与详情逻辑保留；表面、筛选、状态和空态完成通用语义 Token 清理 |
| `/formulas/categories` | 已迁移 | 分类树与配置台逻辑保留；表面、表单、状态和节点类型徽标完成语义化 |
| `/formulas/new` | 复用达标（专注例外） | 专注编辑布局，不叠加全局 Topbar/页壳 |
| `/formulas/[id]` | 复用达标（专注例外） | 数字 ID 专注编辑布局，保留版本与图资源 |
| `/exams` | 已迁移 | 列表表面、筛选、表格行和移动列表语义化；自定义行阴影保留 |
| `/exams/[id]` | 已迁移 | 固定题序、拖拽排序、J/K 跳题、移动抽屉与版本逻辑保留；通用表面/文字/状态/浮层语义化，四科调色板保留 |
| `/recommendation/strategies` | 已迁移 | 统一页头、操作区与共享 `DataTable`；状态色与 Toast 语义化 |
| `/recommendation/experiments` | 已迁移 | 统一页头、操作区与共享 `DataTable`；状态色与 Toast 语义化 |
| `/recommendation/metrics` | 已迁移 | 统一页头、操作区与共享 `DataTable`；空态浏览器检查，Toast 语义化 |
| `/recommendation/reports` | 已迁移 | 统一页头与诊断卡片；告警面板语义化，只读行为保留 |
| `/ai-settings` | 已迁移 | Tab、模型/OCR/向量配置逻辑保留；模型卡片、配置面板、趋势图和状态提示完成语义 Token 清理；OCR 紫色分类强调保留 |
| `/system/tasks` | 已迁移 | 诊断、查询、受控操作与确认逻辑保留；表面、状态、进度和浮层语义化；4 个图表序列色保留 |

### 共享层

- 新增 `components/ui/table.tsx`，提供 `TableContainer/Table/TableHeader/TableBody/TableFooter/TableRow/TableHead/TableCell/TableCaption`。
- `DataTable` 迁移到共享表格原语和语义 Token，并新增 `data-table.test.ts` 覆盖有数据、空态与 `colSpan`。
- `CardHeader/CardTitle/CardDescription/CardFooter` 改用 `border`、`foreground`、`muted-foreground`。
- `ManagementPage` 的 `--mgmt-*` 映射到语义 Token；`StatusBadge`、`MetricCard`、`ManagementNotice`、`ManagementProgress` 改用 `primary/success/warning/destructive/muted`。
- `StatusBadge` 已合并为 `components/status-badge.tsx` 单实现：默认 `pill` 胶囊变体，`management-ui` 通过 `variant="compact"` 适配层保留紧凑点状变体；`accent` 保留为 `primary` 的兼容别名。
- `AdminShell` 对所有非专注页面统一最大宽度 1680px；Dashboard 状态胶囊改用共享 `StatusBadge`。

### 验证

- `npm run check` 退出码 0：156 个测试文件、1896 项测试；ESLint 0 error、137 个既有 warning；Next.js 生产构建成功，33 条路由。
- 收尾改动后重新执行全量 `npm run check`，结果为退出码 0：156 个测试文件、1896 项测试；类型检查、Lint、生产构建和 33 条路由全部通过。
- 全站带数字色阶的 Tailwind 调色板类扫描为 0；`/exams/[id]` 四科调色板、`/system/tasks` 图表序列色、AI OCR 紫色分类强调等专用 rgba/hex 视觉值继续保留。无 `var(--color-*)`、`var(--ink)`、`bg-white`、`bg-[rgba(254,252,249,...)]` 残留。
- 题目编辑器迁移后的全量 `npm run check` 退出码 0：156 个测试文件、1896 项测试；ESLint 0 error、137 个既有 warning；生产构建 33 条路由。
- 受限角色验收后新增 Dashboard 权限门禁契约测试：`dashboard-page-contracts.test.ts` 10 项通过；全量 `npm run check` 仍为退出码 0，1896 项测试。
- 语义色对比度修复后最终全量 `npm run check` 通过：157 个测试文件、1909 项测试、0 lint error、137 个既有 warning；类型检查、生产构建和 33 条路由全部通过。
- 2026-11-14 22:18 收尾复核：`npm run check` 退出码 0；157 个测试文件、1909 项测试、0 lint error、137 个既有 warning；类型检查、生产构建与 33 条路由全部通过。
- 2026-11-14 22:50 复核（CRUD 验收后）：`npm run check` 退出码 0；157 个测试文件、1909 项测试、0 lint error、137 个既有 warning；类型检查、生产构建与 33 条路由全部通过。
- 2026-11-14 23:15 复核（审计日志验收后）：`npm run check` 退出码 0；158 个测试文件、1913 项测试、0 lint error、137 个既有 warning；类型检查、生产构建与 33 条路由全部通过。
- 2026-11-15 00:12 复核（OCR/生产只读验收与文档同步后）：`npm run check` 退出码 0；158 个测试文件、1913 项测试、0 lint error、137 个既有 warning；TypeScript、Lint、测试、生产构建与 33 条路由全部通过。证据：`evidence/qa-2026-11-15-check.json`。
- 2026-11-15 独立 QA 尝试：首轮独立代理执行 `npm run check`（退出码 0，158 个测试文件、1913 项测试、0 lint error、137 个既有 warning、33 条路由）并完成 30 个 Admin 入口 × 1440/768/390 的原始路由矩阵。90 条中 84 条干净通过、3 条 `/imports/maintenance` 带既有 pipelines 404、3 条 `/exams/1` 因历史 numeric ref 跳转到 public UUID 被脚本误判；修正后产品失败为 0。后续两次独立代理未在时限内交付最终报告。修正后的交互 harness 由主代理执行：登录/未登录重定向、桌面与移动侧栏、题目详情 Dialog/Escape/焦点返回、角色矩阵、审计日志抽屉/分页、导入表单门禁、canonical 试卷详情三档视口均通过。该结果不能冒充独立 QA 签收。证据：`evidence/qa-2026-11-15-independent-qa-attempt.json`、`evidence/qa-2026-11-15-independent-route-matrix.json`、`evidence/qa-2026-11-15-corrected-interactions.json`、`evidence/qa-2026-11-15-independent-npm-check.log`。
- 批次 D 收尾验证：`/imports/review` 45 个测试文件、393 项全部通过；`tasks`、`text-import`、`batch-image` 定向 TypeScript 与 ESLint 通过，无新增 error。状态/风险颜色断言已迁移到语义 Token，未删除测试意图。
- `/roles` 定向 `npm run typecheck` 与 ESLint 通过；权限矩阵已无 `--color-*`/`--ink`/`bg-white` 等 legacy 类残留。
- `/subjects`、`/syllabus`、`/coverage` 定向 `npm run typecheck` 与 ESLint 通过，均无 `--color-*`/`--ink`/`bg-white` 等 legacy 类残留。
- `questions/` 与 `review/` 目录已无 `--color-*`/`--ink`/`bg-white` 等 legacy 类残留；定向 Vitest 61 个文件、487 项测试通过。
- `/imports/history`、`/imports/maintenance`、`/imports/questions` 与导入共享组件定向 `npm run typecheck` 通过；ESLint 0 error，保留 1 个既有未使用导入 warning。
- Playwright 1440px 检查 `/app-users`、`/recommendation/metrics`、`/imports/questions`、`/formulas`、`/formulas/categories`、`/questions`：均无横向溢出和 page error。
- Playwright 390px 检查 `/app-users`：无横向溢出；移动导航、Escape、焦点返回通过。
- 证据：`evidence/p4-app-users-1440.png`、`p4-app-users-390.png`、`p4-recommendation-metrics-1440.png`、`p4-imports-questions-1440.png`、`p4-formulas-1440.png`、`p4-formulas-categories-1440.png`、`p4-questions-1440.png`。

### 边界

- 本轮完成的是页面壳、共享基础组件、全部 Admin 入口的通用静态 Token 收敛和代表性页面视觉迁移；复杂页面的真实数据 CRUD 和真实数据审核仍未执行；真实图片/PDF OCR、合成文本导入审核/发布、真实 multipart CSV 上传、批量部分失败与题库 CSV 下载已在隔离库执行。
- 专用视觉值只保留有业务含义的部分：试卷四科调色板、任务趋势图 4 个序列色、AI OCR 紫色分类强调、推荐/诊断图表序列色；不做无收益的机械替换。
- 推荐四页在 P4 时点只做语义 Token 清理；后续结构收敛与 Playwright 证据见 §10，不以本节历史状态覆盖最新实现。
- 已完成主要语义色对比度审计，并修正成功、危险、弱化文字和危险悬停色；`admin-frontend/src/lib/design-tokens.test.ts` 覆盖 13 组前景/背景组合，普通文本目标 4.5:1 全部通过。该测试不覆盖所有带透明度前缀的辅助文字，逐页视觉仍以浏览器检查为准。
- 批次 A 的 Dashboard 本轮未新增完整数据回归截图；`/audit-logs` 已在隔离库完成操作筛选、详情/原始 JSON、分页和 390px 溢出检查；`/app-users` 与 `/admin-users` 已在隔离库完成用户封禁/解封/导出和管理员创建/编辑/重置/强退/停用；`/roles` 已完成真实超级管理员会话下的矩阵视觉、锁定和保存确认/取消回归，但未提交真实权限变更。
- 批次 B 的 `/subjects` 已在隔离库完成合成父子科目启停保护与搜索；`/syllabus`、`/coverage` 仍只有静态语义化，真实登录、筛选、保存与激活流程尚未执行，归入 P5 BLOCKED。
- 批次 C 的 `/questions` 已完成本地隔离环境下的列表、详情/编辑抽屉与可逆保存，`/review` 已完成静态语义化与定向测试；生产数据下的草稿、版本回滚、批量审核和 `/review` 真实流程仍归入 P5 BLOCKED。
- 批次 D 已完成布局与全部导入页面的静态 Token 收敛；真实 CSV 上传、题库 CSV 下载、批量部分失败、图片/PDF OCR 和图片待审核题生成已完成；生产真实数据审核仍归入 P5 BLOCKED；合成文本导入审核/发布已完成。
- 批次 E/F 的公式编辑/图谱、AI 设置、系统任务和知识图谱已完成通用语义 Token 收敛；公式/图谱专用图表色、试卷科目调色板、任务图表序列色和 OCR 紫色分类强调保留。
- 题目编辑器 22 个文件约 159 处带数字色阶的 palette 类已完成语义 Token 迁移，当前全站同类扫描为 0；专用 rgba/hex 业务视觉值仍保留。
- `/formulas/new`、`/formulas/[id]` 的专注编辑布局是设计例外，不以统一页壳覆盖。

## 5. 21st.dev 设计参考流程

- 规则已写入 `docs/frontend/ADMIN_UI_RULES.md` §1.1 与 `prompts/tasks/current_task.md`。
- 顺序固定为：**MCP 搜索 → Playwright 浏览 → Codex 分析 → 自主复现**。
- 当前实际状态：MCP 初始化命令未执行，MCP 搜索步骤 **BLOCKED**；已用 Playwright 浏览 Sidebar、Data Table、Dashboard、Cards 参考页，并用于 P2–P4 的局部分析；未将 MCP 链路标记为已验证。
- 初始化命令仅记录为 `npx @21st-dev/cli@latest init --client codex`，不代表已安装。

## 6. P5 与阻塞

> 以下为 2026-11-14 批次的隔离 QA 记录；2026-11-16 最终 HEAD 的最新写流程与 OCR 阻塞状态见 §17.8。

- P5：静态门禁、实现者本地隔离 QA、受限角色、`/roles`、合成文本导入审核/发布、CSV 文件上传、批量部分失败、题库 CSV 下载、用户封禁/解封/导出、管理员创建/编辑/重置/强退/停用、科目启停保护、审计日志筛选/详情/分页和真实图片/PDF OCR 已完成；生产只读基础设施/公开页面验收已完成；独立 QA 首轮路由矩阵与主代理修正交互验证已完成，但独立 QA 最终签收、生产管理员登录后的真实数据 CRUD/审核、生产发布和最新 UI 部署仍未完成，标记 **BLOCKED**。
- 本地隔离 QA 环境：真实 FastAPI、`APP_ENV=test`、临时 SQLite `/tmp/postgraduate-admin-ui-qa-20261114.db`、`PROCESS_ROLE=web`、合成科目与合成题目；未读取或修改 `backend/postgraduate.db`。
- 已执行流程：登录 → Dashboard → `/questions` 列表 → 题目详情抽屉 → 编辑抽屉 → 修改题干并保存 → 恢复合成库 → 刷新保持会话 → 登出 → 受保护页重定向登录；1440/768/390 无横向溢出，390 移动导航可打开并跳转；无 page error。
- 发现的层级缺陷已修复：全屏题目抽屉和保存 Toast 通过 Portal 挂到 `document.body`，避免被 `ManagementPage` 的 isolated stacking context 截断；SSR 内联回退保留，静态测试继续通过。
- 主 QA 脚本唯一 Console 401 来自登出后访问受保护页触发的预期 refresh 探测；保存流程单独验证为 0 Console error、0 page error。该 401 不计为业务接口失败。
- 角色验收：超级管理员在 `/roles` 完成 3 个角色、14 个权限分类的矩阵加载；超级管理员角色显示只读锁定，保存按钮禁用，全部权限复选框禁用；切换普通角色权限后出现“待保存”，保存动作弹出“确认修改角色权限”，取消与重置均未写入；1440/768/390 均无文档级横向溢出。
- 受限角色验收：临时账号仅授予 `dashboard:read` + `question:read`；侧栏只保留总览与题库相关入口，题目详情可读但“编辑/删除”入口不渲染，直接访问 `/roles` 被重定向到 `/dashboard`，直接 `PATCH /api/admin/v1/questions/1` 返回 403。角色权限在测试后恢复，临时账号被停用。
- 受限角色验收发现并修复一个权限缺陷：Dashboard 在无 `system:read` 时仍请求 `/tasks/diagnostics`，产生 403。现将诊断查询、手动刷新、系统任务详情链接与队列状态展示统一按 `system:read` 门禁；新增契约测试后复验，受限账号页面为 0 Console error、0 page error，后端直接写仍返回 403。
- 导入审核闭环（实现者，非独立验收）：在隔离 SQLite 中以两条合成文本导入题完成审核抽屉打开、题干编辑保存、通过审核与发布；`question_imports` id 1/2 均为 `published`，生成题目 id 2/3 为 `approved`、active，队列清空；1440 与 390 均为 0 Console error、0 page error。审核抽屉已 Portal 到 `document.body`，1440 命中测试覆盖视口；移动端列表改为换行与容器内横向滚动，题干不再被压缩为 0 宽。证据：`evidence/qa-2026-11-14-import-review-1440.png`、`qa-2026-11-14-import-review-drawer-1440.png`、`qa-2026-11-14-import-review-saved-1440.png`、`qa-2026-11-14-import-review-confirm-1440.png`、`qa-2026-11-14-import-review-approved-1440.png`、`qa-2026-11-14-import-review-390.png`、`qa-2026-11-14-import-review-flow-report.json`、`qa-2026-11-14-import-review-mobile-report.json`。
- CSV 上传/批量部分失败/下载（实现者，非独立验收）：在 `/imports/tasks` 通过真实浏览器文件选择上传 2 条合成 CSV 待重审题，均写入正式题库；先将其中 1 条通过单题接口改为已通过，制造批量状态冲突，再在 `/review` 对两条执行批量通过。UI 显示“成功 1 项，失败 1 项”，审计记录 `requested_ids=[8,9]`、`success_ids=[9]`、`failed_items=[{id:8,error:"该题目当前状态不能执行此审核操作"}]`。最后从 `/questions` 实际下载 `questions-export.csv`（1896 字节），文件含合成题目。1440px 全流程 0 Console error、0 page error、0 HTTP 4xx/5xx。证据：`evidence/qa-2026-11-14-import-csv-upload-1440.png`、`qa-2026-11-14-batch-partial-1440.png`、`qa-2026-11-14-question-export-1440.png`、`qa-2026-11-14-question-export.csv`、`qa-2026-11-14-upload-batch-download-report.json`。
- 用户/管理员/科目 CRUD（实现者，非独立验收）：`/app-users` 对 2 条合成用户完成搜索、封禁状态筛选、带原因封禁、解封和 CSV 导出（277 字节，含两条合成用户，表头为 `ID/昵称/OpenID/状态/封禁原因/封禁时间/创建时间`）；`/admin-users` 创建普通角色临时管理员，直接登录返回 HTTP 200，再完成显示名编辑、密码重置、强制登出和停用；`/subjects` 新建合法小写编码的合成父子科目，验证父级有在线子级时停用被拦截、子级停用/启用、搜索收敛与清空恢复。1440px 全流程 0 Console error、0 page error、0 失败请求。临时管理员与合成父子科目已在测试后停用。证据：`evidence/qa-2026-11-14-app-users-banned-1440.png`、`qa-2026-11-14-app-users-export-1440.png`、`qa-2026-11-14-app-users-export.csv`、`qa-2026-11-14-admin-users-created-1440.png`、`qa-2026-11-14-admin-users-edited-1440.png`、`qa-2026-11-14-admin-users-deactivated-1440.png`、`qa-2026-11-14-subjects-parent-guard-1440.png`、`qa-2026-11-14-subjects-child-off-1440.png`、`qa-2026-11-14-crud-report.json`。
- 审计日志验收（实现者，非独立验收）：`/audit-logs` 首屏加载 20 条（当时共 147 条），操作筛选 `app_user.ban` 命中 6 条且全部匹配；详情抽屉保留原始 JSON 中的封禁原因；分页进入第 2/8 页，390px 无文档级横向溢出。复核发现列表操作人显示优先级错误（显示 `#1` 而非 `admin`），新增 `operatorLabel` 纯函数并补充 4 项测试，列表和详情统一复用。1440/390 全流程 0 Console error、0 page error、0 失败请求。最新全量 `npm run check` 通过：158 个测试文件、1913 项测试、0 lint error、137 个既有 warning、33 条构建路由。证据：`evidence/qa-2026-11-14-audit-logs-1440.png`、`qa-2026-11-14-audit-logs-filtered-1440.png`、`qa-2026-11-14-audit-logs-detail-1440.png`、`qa-2026-11-14-audit-logs-report.json`。
- 动态详情页冒烟（实现者，非独立验收）：在隔离库创建 1 份合成模拟卷（1 道题）和 1 张合成公式卡（1 个 LaTeX 块），分别加载 `/exams/1`、`/formulas/1`。两个页面在 1440/768/390 均正确显示合成标题与内容，无文档级横向溢出、0 Console error、0 page error、0 HTTP 4xx/5xx。连同 28 个静态页，30 个 Admin 入口均已覆盖三档视口。证据：`evidence/qa-2026-11-14-exam-detail-1440.png`、`qa-2026-11-14-exam-detail-768.png`、`qa-2026-11-14-exam-detail-390.png`、`qa-2026-11-14-formula-detail-1440.png`、`qa-2026-11-14-formula-detail-768.png`、`qa-2026-11-14-formula-detail-390.png`、`qa-2026-11-14-dynamic-pages-report.json`。
- 真实 OCR 验收（实现者，非独立验收）：Windows PaddleX `/health`、`/openapi.json` 均 200；直接 POST `/ocr` 对合成中文图片返回 3 行、3 个文本框、平均置信度约 0.988；项目 `PaddleXHttpOcrWorkerClient` 返回 success。Admin 隔离环境 `/imports/batch-image` 任务 `BIMG_20261114_234216_dde4fe` 完成，生成待审核题 id 3（`single_choice`，答案 B，选项和解析正确）；纯图片 PDF 经 `/imports/upload` 管线 `pl_20261114_234724_fb239f` 完成 OCR/解析，并因同一题干已存在而过滤重复项。旧超时探测文件 `evidence/qa-2026-11-14-ocr-service-probe.txt` 仅保留为历史记录。证据：`evidence/qa-2026-11-14-ocr-report.json`、`qa-2026-11-14-ocr-direct-response.json`、`qa-2026-11-14-ocr-image-batch-status.json`、`qa-2026-11-14-ocr-pdf-pipeline-status.json`、`qa-2026-11-14-ocr-synthetic-question.png`、`qa-2026-11-14-ocr-synthetic-question.pdf`、`qa-2026-11-14-ocr-imported-question-1440.png`、`qa-2026-11-14-ocr-import-detail-1440.png`。
- 本地测试服务关闭观察：Ctrl-C 终止临时 `PROCESS_ROLE=web` 时出现 1 次 OCR 共享 httpx client 双关闭异常，随后进程正常退出；已发起的 OCR、导入和浏览器验收均已完成，未影响上述结果。该生命周期问题未修改，需在独立环境中复核。
- 生产只读验收（实现者，非独立验收）：SSH 可达，`deploy.sh status` 通过；7 个容器均 running，app/postgres/redis healthy，app/worker/scheduler/admin/nginx 容器重启数为 0；公网 `/api/v1/health`、`/api/v1/version`、`/health/live` 均 200，内部 readiness 为 `{"status":"ok","degraded":false}`；`/login`、`/dashboard`、`/imports/questions`、`/imports/batch-image`、`/audit-logs` 均 200；未登录访问 `/dashboard` 正确重定向至 `/login?next=%2Fdashboard`。app 最近 2 小时无错误标记。证据：`evidence/qa-2026-11-14-production-readonly-report.json`、`qa-2026-11-14-production-login-1440.png`。
- 生产限制与已发现问题：没有生产管理员凭据，未执行登录后的权限、CRUD、真实数据审核和 OCR 发布；本轮未部署、未迁移、未重启、未写生产数据，生产容器创建于 2026-11-13，不能宣称最新本地 UI 已上线。生产 admin 最近 24 小时日志出现 185 次 `The Server Reference ID did not match the expected format. Received "x".`，需另行确认是否为扫描流量或过期 Server Action 请求，本轮未修复。
- 证据：`evidence/qa-2026-11-14-dashboard-1440.png`、`qa-2026-11-14-questions-1440.png`、`qa-2026-11-14-question-detail-1440.png`、`qa-2026-11-14-question-edit-1440.png`、`qa-2026-11-14-question-saved-1440.png`、`qa-2026-11-14-questions-768.png`、`qa-2026-11-14-questions-390.png`、`qa-2026-11-14-mobile-navigation-390.png`、`qa-2026-11-14-roles-1440.png`、`qa-2026-11-14-roles-superadmin-locked-1440.png`、`qa-2026-11-14-roles-confirm-1440.png`、`qa-2026-11-14-roles-390.png`、`qa-2026-11-14-restricted-questions-1440.png`、`qa-2026-11-14-restricted-questions-390.png`。
- 只读路由冒烟（超级管理员，1440px，28 个静态 Admin 页面）：27 个页面加载正常且无横向溢出、无 Console/page error；`/imports/maintenance` 页面返回 200，但既有查询 `GET /api/admin/v1/imports/pipelines?page=1&page_size=20&sort_by=started_at` 返回 404。该请求在 `HEAD` 的前端代码中已存在，后端 `admin_imports.py` 将 `GET /{batch_id}` 注册在 `GET /pipelines` 之前；这是与本次 UI 改动无关的既有路由顺序问题，本次未修改后端。证据：`evidence/qa-2026-11-14-route-smoke-report.json`。
- 响应式只读冒烟（同一 28 个静态 Admin 页面 × 390/768，共 56 次加载）：54 次通过，全部无文档级横向溢出、无新增 Console/page error；剩余 2 次都是 `/imports/maintenance` 的同一个既有 pipelines 404。证据：`evidence/qa-2026-11-14-responsive-smoke-report.json`。
- 独立代码审查代理未在本次执行窗口返回结果，已终止；2026-11-14 22:5x 再次启动的只读审查代理等待约 10 分钟后仍未返回，已终止。两者均不计为审查通过，也不替代独立 QA。
- 完整独立 QA 最终签收未完成；首轮独立代理产出了 90 条路由矩阵和部分交互原始证据，但未交付最终报告，后续两次独立代理超时。窄范围独立共享组件审查已完成：只读检查 Button/Input/Card/Dialog/ConfirmDialog/Drawer/StatusBadge/CustomSelect/Sidebar/Topbar 与 `tailwind-merge` 的当前 diff，未发现具体回归；因 codebase-memory 索引失败，未做图谱调用链验证，也未运行浏览器、TypeScript、Lint、测试或构建，不能替代完整独立 QA。证据：`evidence/qa-2026-11-15-independent-shared-ui-review.json`、`evidence/qa-2026-11-15-independent-qa-attempt.json`。以上实现者验证不能宣称独立验收通过；生产管理员登录后的真实数据审核、生产发布和最新 UI 部署仍未验证。
- 未提交、未推送、未部署；工作区中用户已有的 `.playwright-cli/`、`backend/service_compatibility.py`、`error_log.txt` 保持不动。

## 7. 最终 QA 验收报告

> 验收性质：实现者本地隔离验收 + 生产只读验收 + 独立 QA 尝试；独立 QA 最终签收尚未完成，不计入通过。生产管理员登录后的业务验收、生产发布和最新 UI 部署未执行。

### 7.1 状态分类

- **已完成**：P0–P4 交付、158 个测试文件/1913 项测试、30 个 Admin 入口覆盖、代表性权限/CRUD/导入/OCR 流程、生产只读基础设施与公开页面验收。
- **部分完成**：P5 端到端验收；部分复杂业务页仍只有静态、空态或代表性回归证据，不等于全量真实数据验收。
- **未完成**：独立 QA 最终签收、生产管理员登录后的权限/CRUD/审核、最新 UI 生产部署、21st.dev MCP 初始化与搜索。
- **BLOCKED**：生产业务验收缺少生产管理员凭据；独立 QA 最终签收和 MCP 步骤未完成；真实生产数据写入未获授权。
- **已发现的问题**：`/imports/maintenance` 既有 pipelines 404；生产 admin 24 小时日志 185 次 Server Reference ID 格式错误；本地临时 app 关闭时发生一次 OCR 共享 httpx client 双关闭异常。

### 7.2 状态矩阵

| 项目 | 状态 |
| --- | --- |
| P0 静态审计 | 已完成；登录后真实基线部分 BLOCKED |
| P1 最小接入 | 已完成，P1 全量检查通过 |
| P2 Token/基础组件 | 已实施；全量检查通过 |
| P3 全局布局 | 已实施；全量检查通过，移动导航截图已重拍 |
| P4 页面壳/共享组件 | 已完成 |
| P4 静态 Token 收敛 | 已完成；含题目编辑器与残留 palette 清理，全站带数字色阶的 Tailwind 调色板类扫描为 0；专用 rgba/hex 视觉值保留 |
| P5 最终验收 | 静态门禁、实现者本地隔离 QA、受限角色、`/roles`、30 入口三档视口、合成文本导入审核/发布、CSV 上传、批量部分失败与题库 CSV 下载、用户/管理员/科目 CRUD、审计日志筛选/详情/分页、真实图片/PDF OCR、生产只读基础设施与公开页面验收通过；独立 QA 首轮路由矩阵 + 主代理修正交互验证通过，但独立最终签收、生产管理员登录后的真实数据 CRUD/审核、生产发布和最新 UI 部署未完成 |
| 导入审核闭环（合成文本） | 已完成编辑保存、通过和发布；真实图片/PDF OCR 已打通，真实数据审核仍 BLOCKED |
| CSV 上传/下载与批量部分失败 | 已完成；真实图片/PDF OCR 已打通，真实数据审核仍 BLOCKED |
| 真实 OCR | 图片与纯图片 PDF 均完成真实 PaddleX 识别/解析；与生产管理员登录无关的本地隔离环境通过 |
| 生产只读验收 | 7 个容器运行、关键健康接口与公开页面可达、未登录重定向正确；未部署、未迁移、未写数据 |
| 用户/管理员/科目 CRUD | 小程序用户封禁/解封/导出、管理员创建/编辑/重置/强退/停用、科目父子启停保护已在隔离库完成；生产真实数据仍 BLOCKED |
| 审计日志交互 | 操作筛选、详情/原始 JSON、分页、390px 溢出和操作人显示修复已完成；生产真实数据仍 BLOCKED |
| 30 入口三档视口 | 28 个静态页 + 2 个动态详情页均无横向溢出和页面错误；`/imports/maintenance` 既有 404 单独登记 |
| 独立 QA | 首轮独立代理产出 90 条路由矩阵原始证据；84 条干净通过、3 条既有 `/imports/maintenance` 404、3 条 `/exams/1` 历史重定向误判；修正后主代理交互验证 6 项 + canonical 试卷三档视口通过。后续两次独立代理超时，最终独立签收仍 BLOCKED |
| 独立代码审查 | 窄范围共享组件审查未发现具体问题；未做全仓/运行时验证，完整独立 QA 仍 BLOCKED |
| 已发现的问题 | `/imports/maintenance` 的既有 pipelines 列表请求返回 404；生产 admin 24 小时日志出现 185 次 Server Reference ID 格式错误，均未在本次 UI 范围修复 |
| 21st.dev MCP 搜索 | BLOCKED，未安装 |
