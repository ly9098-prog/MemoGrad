---
type: historical
status: historical
---

# Admin 设计系统实施记录

> 日期：2026-11-15。状态：历史 P1–P4 语义 Token 收敛记录保留；本轮在 `codex/admin-ui-refactor` 完成 Dashboard／Questions 内容工作区重构、P3 代表性页面交互回归与可访问性收尾。完整写操作/真实数据验收、独立 QA、生产管理员登录后的验收与生产发布仍未完成。
> 事实来源：`admin-frontend/src/app/globals.css`、`admin-frontend/src/components/ui/`、`admin-frontend/src/components/layout/`。
> 本文只记录已落地内容；未实现的暗色主题、独立间距档位和未迁移页面不写成已完成。
> 2026-11-17 补记：当前 Dashboard 的产品事实、冻结边界、固定参考方向与质量标准见 §12；此前各节保留为对应日期的历史记录，本轮独立收尾审查及本地提交见 `migration-report.md` §20。
> 文档分工：本文记录已实施的 Token、品牌与页面例外；通用 Web UI 交付基线及外部规范适配统一维护于 [ADMIN_UI_RULES](../frontend/ADMIN_UI_RULES.md) §17–§18，不据本次规则更新宣称全站已完成验收。
> 2026-11-17 六页补记：题库治理内容页对现行通透冰蓝系统的扩展见 §22；仅记录源码事实，最终工程检查与浏览器等验收由迁移报告及本轮证据记录。

## 1. 设计方向

采用 **Premium Ambient SaaS + MemoGrad Blueprint**：蓝灰品牌色、暖白表面、克制环境光、清晰信息密度。业务页面优先保证可扫描性与操作反馈，不复制 shadcn 默认视觉，也不为每个页面重复增加装饰层。

## 2. 语义 Token

Token 以 `:root` CSS 变量定义，并通过 `@theme inline` 暴露给 Tailwind。页面和基础组件优先消费语义名，不新增散落色值。

| 用途 | Token | 当前值 |
| --- | --- | --- |
| 页面背景 | `--background` | `#f3efe8` |
| 主前景 | `--foreground` | `#1e2b38` |
| 卡片表面 | `--card` / `--surface` | `#fefcf9` |
| 浮层表面 | `--popover` | `#fffdfa` |
| 品牌主色 | `--primary` | `#4a6f8a` |
| 主色悬停 | `--primary-hover` | `#2d5068` |
| 主色前景 | `--primary-foreground` | `#ffffff` |
| 次级表面 | `--secondary` | `#eef3f6` |
| 弱化表面 | `--muted` | `#efebe5` |
| 弱化文字 | `--muted-foreground` | `#586d7b` |
| 强调表面 | `--accent` | `#e8f0f5` |
| 危险色 | `--destructive` | `#bd4545` |
| 成功色 | `--success` | `#4b774b` |
| 警告色 | `--warning` | `#c49a6b` |
| 边框 | `--border` | `#ddd6cc` |
| 输入边框 | `--input` | `#d8d1c7` |
| 焦点环 | `--ring` | `#4a6f8a` |
| 遮罩 | `--overlay` | `rgba(16, 24, 40, 0.42)` |
| 侧栏 | `--sidebar` | `rgba(255, 253, 248, 0.82)` |

语义状态同时提供 `success-light`、`warning-light`、`destructive-light` 等浅底色，以及 `*-foreground` 文字色；状态不能只靠颜色表达。

## 3. 字体、圆角、阴影与动效

- 正文使用 `Noto Sans SC` / system UI；展示标题使用 `Noto Serif SC`；等宽信息使用 `JetBrains Mono`。字体沿用现有配置，不在业务页面另起字体栈。
- 业务组件圆角以 `rounded-xl`、`rounded-2xl`、`rounded-3xl` 为主要档位；输入与按钮为 `rounded-xl`，卡片为 `rounded-2xl`/`rounded-3xl`。侧栏与顶栏按参考使用紧凑 `rounded-md`，不再采用大圆角卡片式分组。
- 阴影使用 `--shadow-card`、`--shadow-crisp`、`--shadow-floating` 三个既有层级，避免每页自行叠加厚阴影。
- 动效使用 `--motion-fast`（180ms）、`--motion-base`（240ms）和 `--ease-out-ui`；入口动画和 Dialog 动画在 `prefers-reduced-motion` 下关闭。
- 间距继续使用 Tailwind 现有尺寸档位；本轮没有另建一套 token 化 spacing 体系。
- 默认只交付浅色主题；`dark` 完整主题尚未实现，不能把局部 `dark:` 类当作双主题验收。

## 4. 基础组件约束

- `Button`：保留 `primary`、`secondary`、`danger`、`dangerOutline`、`success`、`ghost` 六种 variant 和 `sm/md`；内部使用 CVA，但对外 API 不变。
- `Input`：保留 `default/ghost`；默认态使用 `muted` 表面、`input` 边框和 `ring` 焦点环。
- `Card`：保留现有 `CardHeader/CardTitle/CardDescription/CardAction/CardContent/CardFooter` 接口，表面由 `.surface-card` 提供。
- `Dialog`：基于 Radix Dialog，负责 Portal、遮罩、焦点管理和 Escape/遮罩关闭；`ConfirmDialog` 保持 loading 时禁止关闭、焦点返回和嵌套模态语义。
- `ConfirmDialog` 的受控调用不要求 `DialogTrigger`：打开时记录原焦点，关闭时恢复到仍连接文档的原元素；标题和描述关联交由 Radix 生成唯一 ID。移动端仅显示图标的登出按钮保留 `aria-label="登出"`。
- `Textarea`：新增语义化多行输入，已用于小程序用户封禁原因。
- `StatusBadge`：已合并为 `components/status-badge.tsx` 单实现。默认 `pill` 胶囊变体；`management-ui` 通过 `variant="compact"` 适配层保留紧凑点状变体，`accent` 作为 `primary` 的旧称兼容。两种变体共用语义色和状态点映射。
- `Table`：新增 `TableContainer/Table/TableHeader/TableBody/TableRow/TableHead/TableCell` 等共享原语；`DataTable` 已迁移，表头、边框、空态和悬停态消费语义 Token。
- `ManagementPage`：保留现有页面壳结构，将 `--mgmt-*` 映射到 `border/card/secondary/accent/muted-foreground`，并把 `MetricStrip/MetricCard/ManagementNotice/ManagementProgress` 收敛到语义状态色。
- `Overlay/Toast`：`ManagementPage` 使用 `isolate` 建立页面 stacking context，全屏 `QuestionDetailDrawer`、题目反馈 `QuestionMessageToast` 与导入审核抽屉通过 `createPortal(..., document.body)` 挂到根层；服务端静态渲染保留内联回退。页面内浮层不得依赖高于 Topbar 的 `z-index` 穿透该 stacking context。
- 导入题目详情、快速补充答案、AI 批量补全、导入共享 Toast 和审核结果 Toast 同样 Portal 到 `document.body`，避免页面入场动画的 `transform` 改变 fixed 定位及滚动行为。

### 4.1 侧栏与顶栏参考重构（2026-11-15）

- 仅调整 `Sidebar`、`Topbar`、`AdminShell` 与相邻测试，保留现有暖白／蓝灰色调、菜单权限、路由、认证接口和页面内容。未新增依赖。
- 最新修正：288px 侧栏／64px 桌面顶栏（窄手机 56px），40px 品牌标识、40px 一级行和 36px 子项，保留菜单本地搜索、细线子菜单与底部登出；顶栏仅显示位置与会话信息，移除重复登出。
- 桌面收起状态不持久化；窄屏保留 Dialog 焦点管理与导航后关闭，分组 ID 与桌面实例隔离；公式专注编辑页仍隐藏全局顶栏，且不会因桌面收起状态丢失导航。
- 回归结果：`npm run check` 通过（165 个文件、1938 项测试、TypeScript 与 33 路由 production build）；全量 ESLint 0 error／137 warning，沿用的路由同步 `useLayoutEffect` 警告仍存在。最后补充会话信息 `role=group` 后，重跑相邻 14 项测试、目标文件 ESLint 与 production build 均通过。
- Playwright 使用本轮 production build、合成会话与 API 响应，验证菜单本地搜索／空态、权限先过滤、当前路由与手风琴、桌面折叠／恢复、折叠后客户端进入公式专注页和返回、移动导航点击后关闭／Escape／遮罩／焦点恢复、独立分组 ID、短屏底部登出及 reduced motion；1440／1024／768／390／320 宽度均无文档横向溢出。
- 浏览器无非预期 Console error 或 page error；最后一次登出特意返回 503，产生一条预期资源错误，确认会话清理后仍回到登录页。未执行真实后端／生产验收，不据此声称业务数据全流程通过。
- 本轮证据：`/tmp/memograd-navigation-check.log`、`/tmp/memograd-navigation-final-build.log`、`/tmp/memograd-navigation-browser.json`、`/tmp/memograd-navigation-browser.cjs`；截图 `/tmp/memograd-navigation-1440.png`、`/tmp/memograd-navigation-collapsed.png`、`/tmp/memograd-navigation-mobile-320.png` 等。均为本地临时验收产物，不作为源码提交。

### 4.2 导航参考还原修正（2026-11-15）

- 根据用户比例、过度留白、双退出和交互生硬的反馈修正：首次进入总览默认展开已有题目导航，不添加无功能信息填空。后续按用户反馈恢复单组手风琴；每个导航实例至多展开一组，切换分组、路径、搜索与图标栏恢复均不叠加展开状态。
- 桌面收起变为 72px 图标栏，单一登出入口仍可用；分组／搜索从图标栏恢复。侧栏与正文按 280ms grid 轨道过渡，子菜单 240ms grid 揭示，移动抽屉改为左侧进入／退出，reduced motion 禁用空间动画。
- 移除路由变化后同步 setState 的 layout effect，直接结合路径和手动覆盖值推导展开状态；未改变权限、路由、认证、业务 API 或登录页。关闭子菜单使用 `inert`／`aria-hidden` 和 `tabIndex=-1`，避免动画中隐藏链接仍可聚焦。
- 顶栏改为小号语义面包屑：MemoGrad／当前导航分组／当前页面；总览等直属路由只显示品牌与页面，深层路径沿用 `getActiveAdminRoute` 匹配标签。窄手机隐藏品牌段而不是丢失当前页面，不新增大标题。
- 本轮定向回归 3 个文件／45 项通过；`npm run check` 通过 TypeScript、全量 Vitest（165 个文件／1951 项）与 Production Build（33 个页面），ESLint 为 0 errors／136 warnings，4 个本轮修改文件的定向 ESLint 无告警。
- 使用本轮生产构建、合成会话与 API 响应，在 1440／1024／768／390／320 宽度验证：三级面包屑、直属总览路径、单组开合、搜索与路径切换、图标栏恢复、移动导航独立 ID／关闭／焦点恢复、单一登出入口、权限先过滤与 reduced motion 均通过；无横向溢出、无浏览器控制台错误。未连接真实后端，不代表生产验收。证据：`/tmp/memograd-navigation-hierarchy-check.log`、`/tmp/memograd-navigation-hierarchy.json`、`/tmp/memograd-navigation-hierarchy-desktop.png`、`/tmp/memograd-navigation-hierarchy-mobile-320.png`。

### 4.3 顶栏移除与悬停式侧栏（2026-11-15）

- 按最新参考图移除全局顶栏及面包屑，桌面侧栏默认收为 72px 图标栏；展开使用 480ms、收起 360ms 的减速 grid 轨道过渡，离开后收起。侧栏底部同一行展示用户头像、用户名与角色，唯一登出入口为行尾图标按钮；图标栏只保留头像，展开后显示登出图标。
- 父级分组改为悬停展开子项，并加入 220ms 停止移动意图与 140ms 离开缓冲：指针移动期间持续重置计时，快速划过图标栏不会展开子项，避免下方目标被推开；停止移动后才展开。侧栏或分组因展开而移动时，假 `pointerleave` 会校验指针是否仍在新边界内，不误收起；指针离开模块后收起。展开使用 520ms、收起 400ms 的高度与透明度过渡，仍维持单组手风琴，点击（含键盘 Enter／Space）可切换，悬停已展开时点击保持展开。导航标签悬停时文本向右移动 3px，离开后平滑回位；关闭子项仍立即 `inert` 且退出 Tab 顺序。
- 主区域为与侧栏直接贴合的独立滚动面板：外边距 0，仅左上角 20px 圆角（窄屏 16px），顶部细边框经圆弧接入左侧分界线，移除浮层阴影，外壳与侧栏底色一致。同时移除外壳 1680px 与共享 `ManagementPage` 1580px 两层默认居中限宽，使收起后的空余宽度直接交还内容，仅保留桌面 32px／窄屏 16px 正文内边距；专注公式编辑器保留零内边距。侧栏采用 46px 一级行、40px 子项、15px 一级字号和 20px 图标，保持既有过渡节奏。窄屏使用左上角 44px 浮动菜单按钮，保留移动抽屉的关闭与焦点恢复语义。未改变 API、权限、认证、路由或业务数据。
- 品牌标识按参考改为 40px 圆角超椭圆（14px 圆角），保留 `MG` 文字识别；未更换品牌色或字体。
- 宽屏补充：仪表盘根容器另有 `max-w-[1680px]`，也已移除；只移除外壳或共享容器的限宽仍会将剩余空间堆积到右侧。页面正文和业务数据保持不变。
- 最新验证：`npm run check` 通过 TypeScript、全量 Vitest（165 个文件／1954 项）和 Production Build（33 个页面），ESLint 为 0 errors／136 项既有 warnings。隔离浏览器回归通过 2560／1920／1440／1024／768／390／320 七档宽度：无横向溢出，桌面展开和收起时侧栏与主面板间距均为 0，正文右侧仅保留 32px 内边距；另在 1920px 仪表盘实测两种状态均无根容器限宽。默认 72px／悬停 288px、480ms／360ms 轨道过渡、520ms／400ms 子菜单过渡、快速划过目标稳定于 416px 且首次点击展开、标签右移 3px 后回位、单一登出、移动抽屉与焦点恢复、reduced motion 均通过；控制台无错误。使用合成会话与 API 响应，仅验证布局和导航，不代表真实后端或生产验收。证据：`/tmp/memograd-joined-layout-check.log`、`/tmp/memograd-joined-navigation.json`、`/tmp/memograd-joined-dashboard-expanded.png`、`/tmp/memograd-joined-dashboard-collapsed.png`。

### 2026-11-15 审查回归修复验证

- 管理端 `typecheck`、全量 Vitest（161 个文件 / 1924 项）和 Production Build 通过；ESLint 为 0 errors、137 warnings。
- 使用生产构建 CSS 与实际组件，在 1280px / 390px Chromium 隔离页面验证详情/批量浮层覆盖可视区且滚动不偏移、导入 Toast 根层定位、取消/确认/Escape 关闭后焦点返回、loading 禁止 Escape 关闭和移动登出可访问名称。路由与认证使用测试替身，不代表完整业务或生产验收。
- 导入审核列表在窄屏允许徽标和操作换行，题干不得被压缩为 0 宽；表格必须位于自身横向滚动容器内，不能由父级裁切操作列。
- 不为没有真实消费者的页面预装 Checkbox、Tabs、Tooltip、Skeleton、Sonner 等组件。

## 5. 使用规则

1. 新组件和新页面优先使用语义 Token；旧页面在所属迁移批次逐步收敛，不进行全仓机械替换。
2. 登录页按当前已确认的石墨蓝灰玻璃视觉使用独立 `login.module.css` 与 `--login-*` 变量，限定在登录路由；不影响管理工作台 Token、KaTeX 字体与渲染样式。此前配色迭代见对应日期的实施记录。
3. 普通文本对比度目标至少 4.5:1，大文本至少 3:1；键盘焦点必须可见。
4. 不新增第二套菜单、权限、状态管理或表单引擎；视觉改造不得改变业务请求、校验、路由和权限行为。
5. 未完成页面、未验证交互和未实现的暗色主题继续标记为“待迁移”或“BLOCKED”，不以全局 CSS 更新替代逐页验收。

## 6. 已知缺口

- 30 个 Admin 入口已完成页面壳覆盖：21 个直接使用 `ManagementPage`，7 个导入页由导入布局包裹，2 个公式专注编辑页保持例外。
- 最新全量 `npm run check` 已通过：158 个测试文件、1913 项测试、0 lint error、33 条构建路由。
- `/questions` 已在真实 FastAPI + 临时 SQLite + 合成数据环境中完成登录、列表、详情/编辑抽屉、可逆保存、受限角色只读与 CSV 导出下载；`/imports/review` 已用合成文本导入题完成审核抽屉、题干编辑保存、通过和发布，1440/390 均无 Console/page error；`/imports/tasks` 已完成真实 multipart CSV 上传，`/review` 已展示批量审核 1 成功/1 失败明细；`/imports/batch-image` 已完成真实 PaddleX 图片 OCR 并生成待审核单选题，纯图片 PDF 已走通 `/imports/upload` 的 OCR/解析/去重管线；`/exams/[id]` 与 `/formulas/[id]` 使用合成数据在 1440/768/390 验证无横向溢出和页面错误，30 个 Admin 入口均已覆盖三档视口。其他复杂页面的真实数据 CRUD、生产管理员登录后的真实数据审核仍未执行，标记 BLOCKED。
- 部分图表、图谱和复杂编辑区仍保留专用色值；未做无收益的机械替换。
- 推荐四页、Dashboard、小程序用户、管理员、审计日志组件、`/roles` 权限矩阵、`/subjects`、`/syllabus`、`/coverage`、`/questions`、`/review`、全部 `/imports/*` 页面及导入共享组件、`/exams` 列表、`/exams/[id]`、公式共享组件与三页公式工作台、`/knowledge-graph`、`/ai-settings` 及组件、`/system/tasks` 已完成通用表面/状态/浮层语义化；Dashboard/推荐图表序列色、`/exams/[id]` 科目调色板、任务趋势图序列色和 OCR 紫色分类强调保留专用值。`/roles` 已完成真实超级管理员会话的矩阵、锁定与保存确认/取消验收，受限角色已完成只读题目界面与路由门禁验收；`/imports/review` 的合成文本审核/编辑/发布闭环、`/imports/tasks` 的 CSV 上传与 PDF OCR 管线、`/review` 的批量部分失败、`/questions` 的 CSV 下载和 `/imports/batch-image` 的真实图片 OCR 已完成；批次 B/C 其余真实数据流程与生产管理员登录后的真实数据审核仍为 BLOCKED。
- `/imports/review` 的状态与风险内联颜色已改用 `var(--destructive)`、`var(--warning-foreground)`、`var(--success)` 等语义变量；45 个测试文件、393 项通过。
- 状态徽标和主要前景/背景组合已完成对比度测量；普通文本目标 4.5:1 的组合由 `admin-frontend/src/lib/design-tokens.test.ts` 锁定。语义色因此从较亮的成功/危险色调整为当前值，未逐页改色。
- 暗色主题、完整 spacing scale、主题切换持久化不在本轮已交付范围。
- 21st.dev 的 MCP 搜索尚未执行；Playwright 参考浏览和局部复现有证据，但不等于 MCP 链路已验证。
- 全站带数字色阶的 Tailwind 调色板类扫描为 0；`text-white`/`bg-black` 仅保留在按钮前景、图片遮罩和登录页作用域。`/exams/[id]` 四科调色板、`/system/tasks` 图表序列色、AI OCR 紫色分类强调等有业务含义的 rgba/hex 专用视觉值继续保留。无 `var(--color-*)`、`var(--ink)`、`bg-white`、`bg-[rgba(254,252,249,...)]` 残留。
- 题目编辑器 22 个文件约 159 处 `slate/amber/red/emerald/green/orange` 类已迁移到语义 Token，两个类名断言同步更新；当前不能仅凭静态扫描宣称所有视觉组合已通过独立验收。

## 7. 内容工作区主题与两页重构（2026-11-15）

### 7.1 主题作用域

本轮不重建全站 Token，也不改侧栏和登录页；在既有根 Token 之外新增 `.admin-content-theme`，包裹所有 Admin 主工作区及其 Portal 浮层。这样侧栏继续使用原有暖白／蓝灰视觉，内容区统一获得更冷、更清晰的表面；其中 Dashboard 与 Questions 同时完成了结构重构，其余页面目前只受共享 Token 影响，尚未逐页迁移。

| 内容语义 | 值 | 用途 |
| --- | --- | --- |
| 画布 `--admin-canvas` | `#f4f7f8` | 主内容底色与内嵌面板交界 |
| 正文 `--foreground` | `#172b36` | 标题、主要数据和高对比正文 |
| 主表面 `--card` | `#ffffff` | 面板、工具条、列表和预览 |
| 次表面 `--secondary` / `--muted` | `#eef3f4` | 分组、控件底和弱化行 |
| 辅助文字 `--muted-foreground` | `#566975` | 说明、辅助元信息 |
| 强调 `--primary` | `#236879` | 主要操作、选中态和焦点 |
| 强调浅底 `--accent` | `#e4f0f2` | 当前行、筛选和轻量反馈 |
| 边框 `--border` | `#dce5e8` | 面板、分隔线和输入边界 |
| 焦点环 `--ring` | `#236879` | 键盘焦点，不可移除 |
| 成功／警告／危险 | `#2f7a57`／`#a86a22`／`#b54747` | 保留现有业务语义 |

- 根 Token 保持不变；内容区不反写根变量，不通过共享字体、全局按钮默认值或祖先布局间接改变侧栏。
- `AdminShell` 只给 `main` 和加载骨架增加 `admin-content-theme`；侧栏 DOM、宽度、展开收起、权限、搜索、用户区和退出入口未动。
- 全屏抽屉、确认框和 Toast 使用 `createPortal(..., document.body)` 时同步带上 `admin-content-theme`，避免 Portal 落在根主题而出现色温或边框跳变。
- `navigation.module.css` 的工作区背景改为消费 `--admin-canvas`，仅用于让主面板与侧栏分界线自然衔接，不改变侧栏自身颜色或交互。
- 内容层级遵循“减少卡片堆叠”：优先用同色系背景明度、渐变、间距、留白和排版层级区分模块；仅在强调信息分组、交互区域或重要数据时使用卡片。避免用独立卡片、边框、圆角和阴影把页面切碎。

### 7.2 结构与组件

- Dashboard 采用“页面标题与刷新 → 四个关键指标 → 紧凑次级指标带 → 宽幅趋势＋待办／审核 → 运营详情”的阅读顺序。趋势、待办、审核分布和系统状态都消费既有查询结果，不新增数据域。
- Questions 采用“标题与总量 → 合并搜索／筛选 → 单工具条列表 → 右侧 sticky 预览”的工作区；完整详情、编辑、版本和删除仍通过原抽屉和确认框承载。
- 列表行以题干为第一视觉层，编号、题型、难度、状态、科目、年份和更新时间使用稳定位置；选择与打开详情保持独立事件，不把选择范围改成所有结果。
- 320px 下分页控制允许换行，避免“下一页”被裁切；窄屏隐藏右侧预览，列表保持单栏可操作。
- 完整详情只保留一份“辅助信息”，由 `QuestionDrawerBody` 统一承载；`QuestionDetailView` 不再重复渲染。

### 7.3 验证与边界

- `npm run check` 退出码 0：167 个测试文件／1967 项测试；TypeScript、ESLint（0 errors／134 个既有 warnings）和 33 条路由 Production Build 通过。
- Playwright 本地开发环境覆盖 Dashboard／Questions 的 1440、1920、768、390、320；无文档级横向溢出、无 Console error、无 pageerror；侧栏悬停展开、7／30 日、刷新、搜索、筛选、分页、选择、详情、编辑和删除确认取消均通过。
- 共享 Token 在 `/app-users`、`/roles`、`/audit-logs`、`/imports/tasks`、`/ai-settings` 的 1440 代表性冒烟中未产生横向溢出或 Console error；这不等于这些页面已完成逐页结构迁移。
- 当前为本地开发服务、开发数据和实现者验收，不等于生产、独立 QA 或完整 CRUD；P3 已推进推荐四页及诊断页结构收敛，剩余页面仍需逐项交互回归，暗色主题和主题切换仍未实现。
- 证据暂存于 `/tmp/ui-refactor-current/`；关键截图副本为 `docs/ui-refactor/evidence/qa-2026-11-15-dashboard-workspace-1440.png`、`qa-2026-11-15-dashboard-workspace-390.png`、`qa-2026-11-15-questions-workspace-1440.png`、`qa-2026-11-15-questions-workspace-390.png`、`qa-2026-11-15-questions-drawer-1440.png`、`qa-2026-11-15-sidebar-hover-1440.png`。未提交、未推送、未部署。

## 8. P3 分域收敛（2026-11-15）

- 推荐报表、指标、策略和实验页统一采用“页面标题 → 说明／提示 → 单一工作面板 → 嵌入表格／表单”的结构；统计指标优先使用连续指标带，不再为每个指标建立独立卡片。
- 面板内部表格可以通过 `DataTable` 的可选 `className` 去掉重复边框和圆角，避免 `ManagementPanel` 与表格容器形成双层卡片；默认 `DataTable` 外观保持兼容。
- 推荐报表将“健康度／推荐质量／知识图谱质量”作为三个连续诊断面板；告警使用语义提示带，异常明细表通过顶部分隔和局部表头归组。
- 推荐策略和实验的编辑表单复用 `FieldLabel`、`Input`、`Textarea` 与 `CustomSelect`；页面只保留一个主操作和既有次要操作，不新增业务能力。
- 窄屏数据表优先保留最小列宽并在自身容器横向滚动，不把功能标签、状态和操作列压成竖排；`/system/tasks` 操作入口必须保持单行可达，`/ai-settings` 模型表在 390px 使用内部横向滚动。
- `/coverage` 的桌面异常空白在本轮 1440×900／1440×1000 实际加载中未复现，未引入布局性补偿；后续若再次出现，应先记录滚动容器、网格子项尺寸和数据状态，再定位原因。

### 8.1 验证

- `npm run check` 退出码 0：167 个测试文件／1967 项测试、TypeScript、33 条路由 Production Build；Lint 0 errors／134 个既有 warnings。
- 推荐四页定向类型检查、ESLint、`DataTable` 与推荐页契约测试通过；Playwright 1440／390 实看无文档级横向溢出。
- 全 Admin 27 个路由在 390／320 宽度扫描无文档级横向溢出；推荐页抽屉、Escape、日期输入、策略编辑和实验新建均保持可操作。
- 证据见 `docs/ui-refactor/evidence/qa-2026-11-15-recommendation-reports-1440.png`、`qa-2026-11-15-recommendation-reports-390.png`、`qa-2026-11-15-system-tasks-actions-1440.png`、`qa-2026-11-15-ai-models-390.png`。

## 9. 可访问性收尾（2026-11-15）

- 动画折叠区域不能只用 `grid-rows-[0fr]` 和透明度隐藏。关闭态必须同时设置 `aria-hidden` 与 `inert`，让内部输入/按钮退出辅助技术树和 Tab 顺序；展开态移除两者。已用于 `/syllabus`、`/roles`、`/ai-settings`。
- 需要 Escape、焦点陷阱和层级保证的弹窗优先使用 `components/ui/dialog.tsx` 的共享 `Dialog`，不要在页面内重复实现 `role="dialog"`、遮罩和 Portal。创建分类弹窗已迁移，并在关闭后把焦点返回触发按钮。
- 二态/多态分段控件必须有稳定的 `role="group"` 名称和 `aria-pressed`（或等价 radio 语义），当前选中状态不能只依赖颜色。OCR 模式选择器已补齐。
- 共享 Dialog 仍允许专用焦点策略；新增弹窗若由页面控制卸载，必须在页面层显式保存并恢复触发元素焦点，不能假定 Portal 卸载会自动完成。
- 相关验证：167 个测试文件／1967 项测试、33 条路由构建；30 个已覆盖 Admin 路由在 390／320px 无文档级横向溢出。具体页面证据与已知 404 见 `docs/ui-refactor/migration-report.md` §11。

## 10. 浮层焦点与嵌套模态（2026-11-15）

- 新建浮层优先使用 `components/ui/dialog.tsx` 或 `components/ui/drawer.tsx`；当页面需要定制头部、滚动区或业务布局而保留自制浮层时，至少必须实现：打开时焦点进入、Tab／`focusin` 焦点陷阱、关闭时焦点返回触发元素。
- 页面级已经管理 Escape、滚动锁或未保存修改确认时，浮层组件不得重复注册等价关闭逻辑；所有可关闭入口必须经过同一业务守卫，避免绕过危险操作确认。
- 嵌套确认框或下拉浮层打开时，由 DOM 中最后一个 `[role="dialog"][aria-modal="true"]` 拥有焦点和 Escape；底层抽屉只负责在自身为顶层时接管焦点。
- 从抽屉内 Portal 到 `document.body` 的选择器浮层必须标记 `data-focus-passthrough`；抽屉焦点陷阱需放行该标记，否则会抢走搜索输入或选项按钮的焦点。共享 `Drawer`、`QuestionDetailDrawer`、`CustomSelect`、`Select`、题目版本选择器和公式分类选择器已统一该约定。
- `QuestionDetailDrawer` 已补齐焦点进入、焦点陷阱和关闭返回，同时保留页面层滚动锁与 Escape 业务守卫。浏览器证据见 `docs/ui-refactor/migration-report.md` §12。
- 结构契约测试只能命名为“使用共享 Dialog 结构”，不得用源码字符串断言冒充 Escape、焦点或 Portal 行为测试；行为边界必须由浏览器回归或真实 DOM 测试证明。
- 自制模态浮层复用 `src/lib/use-modal-surface.ts`：它统一管理焦点进入、`focusin` 陷阱、关闭返回和可选 Escape；页面层已有业务关闭守卫时只传焦点参数，不重复关闭。Portal 下拉继续使用 `data-focus-passthrough`，避免被模态焦点陷阱夺回。

## 11. Dashboard 高还原试验区（2026-11-16）

- 当前只对 `/dashboard` 生效，样式集中在 `dashboard-workspace.module.css` 的 `.dashboard` 作用域；不改全局 `.admin-content-theme`、共享 Button/Card 默认值、侧栏或登录页。试验区通过用户视觉确认前，不把本页变量直接提升为全局 Token。
- 本页局部变量以 `--dash-*` 命名：`--dash-ink`／`--dash-muted`／`--dash-faint` 负责文字层级，`--dash-line`／`--dash-line-strong` 负责细边界，`--dash-teal`／`--dash-teal-bright`／`--dash-violet`／`--dash-blue`／`--dash-pink`／`--dash-green` 只承担数据序列与业务状态；工作面使用页面内 `rgba`／`linear-gradient`，不声明没有消费者的 panel 变量。
- Synthex 负责环境层：冷青灰到薄荷的连续渐变、点阵和斜线纹理、轻字重大数字；Nexus 负责结构层：标题操作行、横向指标带、约 2/3 + 1/3 主辅栅格和底部双栏；Movara 负责重点分组：核心指标与今日待办使用文件夹页签和连续任务行，局部绿／粉柔光只表达状态。
- 文件夹轮廓不是通用卡片样式，只用于需要强调分组边界的区域；普通内容继续使用同色系背景明度、间距和排版层级，避免重新落入“每个模块一张独立卡片”的碎片化。
- 图表保留真实序列、周期和提示语义；悬浮提示使用 `role="tooltip"`，周期与图例按钮保留 `aria-pressed`，`prefers-reduced-motion` 下关闭非必要动画。320px 宽度下日期、周期和刷新控件不得换行溢出。
- 趋势纵轴使用 6 个整数刻度，按峰值约 1.12 倍取整。检查过程中曾出现峰值 39 → `0–50`；最终数据增长后为 `0–60`。该规则只影响坐标展示，不改变统计计算。零值仍保持零，不使用演示数据填充。
- 同一总量和同一科目数只在主要位置显示一次：审核分布不再重复大号题库总量，题库结构不再重复科目数；必要计数保留在明细统计或图例中。
- 1024px 仍保持主分析与今日待办双列，1023px 以下转单列；运营详情仍在 1120px 以下转单列，避免右侧系统运行区过窄。1024×900 下运营详情应进入首屏。1120px 以下标题说明降为 12px，指标说明允许换行，避免侧栏展开时孤字换行或省略“累计／今日”计数。
- 520px 以下隐藏页面标题说明，避免 390px 出现孤字换行并压缩标题区；标题、日期、刷新操作和任何业务内容不删减。
- 推广规则：用户确认 Dashboard 后，先提炼在两个以上页面真实复用的 Token／容器，再迁移 `/questions` 等页面；不得整份复制本页 CSS Module，也不得为统一样式改动既有业务查询、权限门禁或路由。
- 当前状态：第二轮实现、第三轮视觉收口、工程门禁、交互回归和只读权限回归已完成，等待用户视觉验收；未提交、未推送、未部署。详见 `migration-report.md` §19。

## 12. Dashboard 双参考重构扩展（2026-11-17）

### 12.1 PRODUCT TRUTH / 冻结边界

- 使用者是治理考研题库、导入与审核队列的 Admin 运营人员；Dashboard 负责读取运营统计、发现待办并进入已有工作区，审核与导入仍需人工确认。产品数据来自现有 Admin API，不采用参考中的营收、会话、归一化月度雷达或自动生成的活动记录。
- 本轮仅扩展 `/dashboard`，实现位于当前仓库 `admin-frontend/src/app/(admin)/dashboard`；旧工作树路径 `postgraduate-ai-ui-refactor` 已不存在。延续已建立的 MemoGrad 蓝灰工作区。侧栏、登录页、全局 Token、共享组件默认样式、认证/RBAC 与 API schema 冻结，未新增依赖，也不代表全站设计系统重新推广。
- 本文是既有 `docs/` 权威正文内的普通扩展；不另建根 `PRODUCT.md`、`DESIGN.md`、`.impeccable/design.json` 或平行设计文档。实现与验证记录见 `migration-report.md` §20；独立收尾审查已将四项修复判为 resolved，范围与限制见该节。

### 12.2 Surface direction / 固定参考与质量标准

方向为 **Operate：清晰、平静、准确**。首屏先读指标与待办，年度活动是主要探索区域，系统状态保持低视觉权重；方向由以下两份用户附件固定：

- AnalyticsBento：`<local-home>/.codex/attachments/3d85905c-1c0b-42b1-9140-1eec77a84f35/已粘贴的文本.txt`，采用克制边界、等宽数字、精确折线、分段控件与面积比例。
- ContributionSkyline：`<local-home>/.codex/attachments/7470e998-da91-4872-a35d-7b0b09e2b53c/已粘贴的文本.txt`，采用同一日期网格从 2D 热力图连续变为 3D 波浪升起的活动天际线，保留日期检查、键盘浏览和鼠标旋转/复位。

| 页面表达 | 实际 Admin 数据与用途 |
| --- | --- |
| 连续四指标带 | `overview` 的 `users_total`、`questions_total`、`questions_pending_review`、`imports_pending`，附今日新增/累计批次说明 |
| 宽趋势 + 紧凑待办 | `daily` 的 `users_new/questions_new/imports_new/audits_total`，保留 7/30 日与图例；待审核、待导入和关键审计对应既有工作区 |
| 年度 2D/3D 日历 | 365 个上海自然日的 `questions_new` 或 `imports_new`；每格一天，两种视角共用日期和计数 |
| 面积比例题库分布 | `questions-stats` 的科目、审核状态、难度；矩形面积按实际题量，已通过占比为已审核 + 已发布 |
| 安静系统状态带 | `ai-stats`、`health/ready` 与授权后的 `tasks/diagnostics`；展示 AI 用量、任务与服务状态 |

质量标准：四指标共享连续底面，趋势/待办主次明确，年度日历与比例分布可辨识，底部系统区不抢占分析层级；1440/1024/390/320 宽度无文档或主内容横向溢出。缺失指标显示 `--`，缺失日期保持未知，真实零值保留为 0；空态、失败态和无权限态不能由样例数据替代。2D/3D 必须保持同一数据模型，分段选择、图例、键盘提示和每日表格均可达，减少动画时直接完成切换；具体证据边界以 §20 为准。

### 12.3 继承 Token、局部几何与交互

- 当前继承源为 `admin-frontend/src/app/globals.css` 的既有 `.admin-content-theme`：画布 `--admin-canvas=#f3f7fb`、表面 `--admin-surface=#ffffff`；`--dash-ink/muted/faint` 分别映射 `--admin-ink/ink-muted/ink-subtle`（`#152b3b/#52697a/#586f81`），`--dash-blue` 映射 `--admin-primary=#25638a`，`--dash-line` 映射 `--admin-line=rgba(84,110,129,0.14)`，成功/警告/危险沿用 `#24735b/#96601f/#b33e50`。这些是继承现状，不是本轮新增的全局 Token。
- 局部数据色：趋势为蓝 `#246b96`、青 `#147a83`、紫 `#8172a6`、钢灰 `#52697a`；活动五级蓝灰为 `#e7edf0/#c5dce7/#87b4cb/#4e8eaf/#246589`；分布使用低饱和蓝/绿/紫/沙色，审核状态保留语义区分。未知日期另用 `#f2f4f6` 并提供文字说明。
- 几何限定于 Dashboard CSS Module：主分析列比 1.85:1、探索区 1.45:1，间距/面板内距 24px、圆角 16px、控件 8px；按内容容器 1080/820/600px 收敛，820px 以下主区单列，600px 以下指标为 2×2、面板圆角 12px。沿用现有字体，启用 tabular nums，主数字 36px、窄屏 32px；系统区用细分隔线保持平面层级。
- 局部动效为 180ms 控件反馈、920ms 数字交错（逐位 35ms）、1200ms 趋势描线与约 1300ms 日历变形；数字沿用按 `metricKey` 记忆的首次/值变化动画，同值返回不重播，逐位上下交替。减少动画时关闭 CSS 动画并直接完成 Canvas 切换。
- 可访问性保留可见焦点、具名分组/`aria-pressed`、趋势 tooltip、方向键/Home/End/Escape、活动 `aria-live` 读数及可展开每日表格；系统区只保留外层有效标题关联，内层使用普通容器。操作提示按 `(hover: hover) and (pointer: fine)` 区分鼠标与触摸能力，触摸端只承诺点按查看；保留 `pan-y` 滚动。
- Canvas DPR 上限 2，rAF 在静止或离屏时停止；卸载时取消帧、断开 Resize/IntersectionObserver 并解除事件和媒体查询订阅。上海日期标签与短期/年度窗口共用 `referenceTime`，跨日手动刷新用新范围的 query key 显式 `fetchQuery`，避免继续请求旧窗口；详见 §20.1。

## 13. 工作台稳态交互与 AI 总览（2026-11-17）

本节是用户在 §12 之后明确授权的扩展：将 Dashboard 展示名改为“工作台”、修复年度日期与记录联动、迁入 AI 设置总览并添加模型入口。延续原品牌与局部布局，不新增全站设计方案。侧栏只调整对应导航名称，结构、动效和权限过滤不变；登录页、全局 Token、后端接口、依赖及业务写操作不在本轮修改范围。

### 13.1 可定位、低闪动的年度活动

- 年度日期范围与“按上海自然日统计”固定在图表上方；日期/数值读数移到图表下方的独立行，预留稳定高度。短暂扫过格子不持续更新读数，停留约 100ms 才展示该日预览，格间隙不重置为年度范围。
- 预览与确认使用不同状态：悬停仅预览，点按或方向键/Home/End/Enter/Space 确认日期；确认后高亮每日表格行并在已展开的记录容器内居中定位。先选日期再展开同样定位，整个页面不随之滚动。离开图表恢复确认日期，Escape 清除选择，旋转不选日。
- 每日表格保留未知日与真实零值差异，增加具名可聚焦滚动区、固定表头和已选日期说明。卸载仍清理所有帧、事件、观察器与新增的悬停计时器，触屏保留 `pan-y`。
- “需要处理”行保留 12px 内边距与 8px 悬停圆角；分隔线从内容内缘起止，避免边框与图标相贴及圆角分隔线弯折。鼠标与键盘焦点提供一致的行背景反馈。

### 13.2 AI 运行信息与配置分工

- 顺序为运营四指标 → 趋势/待办 → 年度活动/题库分布 → AI 解析总览 → 系统状态。AI 总览采用单一连续工作面，六指标共享指标带，下方保留一张按调用/Token/成功率/耗时切换的 SVG 趋势；7/30 日为本地窗口切换，并提供键盘、点按和表格替代。
- `page.tsx` 负责请求和门禁；`DashboardAiOverview` 只渲染 `{ data, loading, error }`，不重复请求。展示、纯数据投影和局部样式分别收敛于 Dashboard 目录；原设置页独占的两个总览组件已迁出，不保留两套总览实现。
- 新数据源复用 `/ai-settings/stats?days=30`，不改服务端协议。summary 按服务端本月口径标注，趋势日期按 `MM/DD` 原顺序使用，预计费用明确“非账单”；无调用时成功率/耗时为 `--`，首次失败不伪造数值，刷新失败保留上次数据。
- 完整总览和模型入口复用设置页既有访问限制；无该权限的工作台角色保持原基础 AI 摘要，不新增设置统计请求。有完整总览时停用旧 7 日 AI 摘要，系统区只保留异步任务与服务健康，避免同页重复信息。
- 模型入口为 `/ai-settings?tab=models`；设置页默认模型，移除旧总览，其余五个栏目沿用现有组件和写操作。栏目使用原生链接语义、URL 驱动当前项，`useSearchParams` 位于 Suspense 内，支持前进返回与非法参数回退。

### 13.3 技能适配与验证边界

本轮按 Impeccable 的 Operate 方向和 Unslop 原则定向优化，保持平静、准确、紧凑；design-taste-frontend 明确不适用于 Dashboard，因此只采纳适用的对齐、排版与实屏检查，不执行营销页方向抽签或图片数量要求。不新增根级产品/设计文件，不以外部审美规则改变真实数据或既有权限。具体工程检查、浏览器合成响应证据、独立源码审查与限制见 `migration-report.md` §21。

## 14. 工作台五参考布局与视觉层级（2026-11-17）

用户进一步授权参考五张工作台的布局及其他视觉优点。本节替代 §12.3 中旧两行不同列比、四指标等权及 AI 单列的局部安排，保留 §13 的数据、访问限制和交互。本轮属于既有工作台的结构与视觉优化，不重新推广全局设计系统。

### 14.1 参考到产品的映射

以下五张图已从 Windows 临时目录对应的 `<local-home>/AppData/Local/Temp/` 路径实际读取；表内文件名是用户提供的原始附件。截图所含品牌仅用于识别参考，不构成采用其设计系统或产品业务的声明。

| 参考 | 附件 | 采纳到工作台的具体特征 |
| --- | --- | --- |
| Donezo | `codex-clipboard-c9e354ce-b094-4be7-a9aa-c19e6a737c31.png` | 单个重点指标、紧凑任务列表、主辅内容分工；重点色适配为既有品牌蓝 |
| Financial Dashboard | `codex-clipboard-f0f51da7-2b3a-42d9-8656-58d9c3e98c73.png` | 安静环境色、轻控件边界、数字与单位的大小及字重对比 |
| Crextio | `codex-clipboard-e6168796-2a83-4a04-b0e8-61cfab3609e1.png` | 低饱和环境层、轻字重大数字与低权重说明，共同构成连续页面 |
| Codename | `codex-clipboard-c35d9d49-2c3f-4cf9-9d14-66caaf7edfbe.png` | 重点摘要与紧凑明细并置，减少重复标签与无意义边框 |
| Twisty | `codex-clipboard-d4e2e78d-f3c0-4ad7-9cdf-48017a5b24d4.png` | 白色主分析面与开放辅助列表形成对比，以主图和工作任务决定面积 |

不迁入参考中的营收、员工、人像、会议、计时器、搜索、升级推广或缺少真实业务分母的进度环；不新增装饰性按钮或假数据。沿用 MemoGrad 字体、图标和蓝灰主题，不复制参考的绿色/黄色/橙色品牌，也不新增 UI 库或依赖。

### 14.2 本轮历史实现（现行修订见 §15）

- 顶部题库总量放首位，使用 `#1e4a66` 至既有 `--dash-blue` 的小范围品牌渐变，白色主数字 46px、浅蓝说明 `#dcebf4`；其他三项保留普通数字和审核/导入语义色。窄屏核心指标为 2×2，题库主数字 36px；不将此重点表面作为通用卡片默认值。
- 工作台背景从浅蓝灰过渡到既有画布及冷灰，颜色仅在 `.dashboard` 作用域。运营趋势和年度活动采用白色工作面，待办直接落在画布上，题库分布使用更轻的同色系表面；不叠加边框、投影、玻璃和发光制造层级。
- 原两套网格合并为 `workspaceGrid`，主辅列统一约 2:1；1080px 以下容器收为 1.75:1，840px 以下依 DOM 顺序转单列。主图、年度活动共用左列，待办、分布共用右列；待办行最小 64px，保留上一轮的 12px 行内边距，内容自然增高。
- 趋势四项摘要同时承担序列开关，删除重复图例行；鼠标、键盘 Space/Enter 和 `aria-pressed` 均可用，名称包含指标、周期和累计值/加载状态。数据投影、周期查询、序列计算与数字动画记忆不变。
- AI 总览宽屏为左侧 2×3 指标、右侧趋势，间距/分隔内距 32px；AI 容器 ≤960px 时上下布局并将六指标排成三列，≤600px 时两列。汇总与趋势仍保留各自原有周期含义。
- 表面圆角 16px、窄屏 12px，控件 8px；相关信息间距为 8/12/16px，主要分组为 24/32px。触屏主要切换按钮、展开记录和入口至少 44px，窄屏辅助说明按有意义的片段换行，不截断业务信息。

### 14.3 评估与边界

采用 Impeccable Operate 模式；先独立评估阅读顺序、分组、节奏、结构、密度、适配和极端状态，再综合编辑前的布局机械检查。design-taste-frontend 的适用范围明确排除 Dashboard，本轮只采用符合用户参考与现有产品的排版、配色连续性、表面及空间原则；不执行营销页图片数量、展示字体、滚动叙事、双主题或新设计库安装要求。

完成后按一轮桌面/平板/手机批量检查、一次收尾修正及最终确认交付，未继续生成无目的的视觉变体。源码审查发现的摘要读屏数值丢失已修复并独立确认 resolved。工程、实际截图、53 项交互回归及最终 21 项确认的原始证据与限制见 `migration-report.md` §22；视觉是否达到用户预期仍由用户确认。

## 15. 工作台色彩呼应与真实图表面积修订（2026-11-17）

用户明确指出 §14 的蓝色重点卡孤立、热力图缩小，以及 AI 左右结构虽可保留但显臃肿。本节修订这三项，不将前一轮机械检查通过视作用户视觉认可。

### 15.1 从五参考提取的现行特征

- Donezo 的强调色在主指标及其他实际业务区重复出现；Financial Dashboard 的橙色贯穿操作和数据；Codename 的洋红贯穿摘要与图线。采纳“有功能含义的色彩呼应”，不再把单个彩色卡片本身当作辨识度。
- Crextio 的连续环境层与不同模块比例、Twisty 的大主图及开放辅助列表继续保留。年度图的实际可读面积优先于把页面压短；待办与分布不为等高而填充无意义内容。
- 保持蓝灰品牌与既有数据系列、警告/危险语义色，不复制参考的金融、人事或推广内容，不新增装饰图形和循环动效。

### 15.2 已实施的局部方案

- 在 `.dashboard` 内共享 `--dash-accent-surface`（`#1e4a66` 至既有 `--dash-blue`）、白色前景及 `#dcebf4` 次级前景，供题目总量及 AI 连续统计区域共同使用。不是全局 Token 变更，AI 外层移除白色背景和内距，保留右侧独立白色趋势面。
- 3D 绘图区从 196px 恢复到桌面 320px，中等单列 300px、窄屏 220px；2D 为 172px/窄屏 124px。缩放与命中继续共用既有投影，不改统计模型。1440px、同一合成数据下，将新图临时恢复为旧 196px 高度作运行时对照，实际着色包围盒宽约 304.9px，新尺寸约 555.8px；这不是仅增加空白高度。
- AI 宽屏仍为左侧 2×3 指标、右侧趋势；列间只保留 24px，取消原 32px gap 加 32px 内距的双重通道。数字 24px/30px、指标行距 16px；六项口径归并到共用说明，精确值与读屏单项口径保留，零样本仍显式提示。
- AI 图表实际几何和 CSS 高度同时由 216px 改为 168px，避免单纯压缩 SVG 导致字体缩小。重复趋势副文案移除，完整键盘说明和表格通过“每日数据与操作说明”渐进展开；图表仍有随时可读的 `aria-describedby`。1440px 合成页面实测整个 AI 区高度 386px。
- 峰值日期变为原生按钮，点按/Enter 直接展开、确认并在每日记录容器内定位。共享 `commitDate` 独立于 Canvas，engine 只同步绘制；没有 2D context 时仍可使用表格及峰值入口。
- AI 指标/周期的选中底色以 240ms 横移，所选曲线以 480ms 描绘；相同曲线的悬停不重放描线。待办箭头在悬停/键盘焦点横移 3px，目标位置与行内距不变。AI 读数与年度图一样采用 100ms 稳定预览，点按和键盘即时；刷新清理计时器及待预览索引。
- 保留 2D/3D 变形、数字首次/值变化记忆、日期定位、权限和失败保留旧数据。减少动画时关闭新过渡与描线，Canvas 静止/离屏停止绘制、卸载清理沿用既有实现。

### 15.3 外部交互参考与边界

实际读取 [Carbon Motion](https://carbondesignsystem.com/guidelines/motion/overview/) 的 productive motion：操作反馈、控件状态、渐进展开保持克制、不中断任务；结合 [WCAG Animation from Interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) 保留非必要动效停用。未采用来源代码或引入动画依赖，不据此宣称全站 AAA 合规。

本轮 Firecrawl CLI 未安装，Search1API 返回 402/零积分；随后直接读取上述官方网页成功。未宣称完成搜索排名、热门案例检索或 Firecrawl 调用。实现和验证限工作台，具体 60 项首轮检查、26 项最终确认、独立源码修复及截图见 `migration-report.md` §23。

## 16. 工作台图表层级与概览高度修订（2026-11-17）

本节按用户最新要求修订 §15 的可见口径说明、AI 图表及概览高度；保留既有品牌、布局主辅列与年度图实际尺寸。

### 16.1 高星来源与采用点

通过 GitHub API 实际搜索、核实仓库元数据并读取以下源码；星数为 2026-11-17 的快照。许可分别为 shadcn/ui 的 MIT、ECharts 与 Tremor 的 Apache-2.0；本轮自主实现设计规律，未复制其源码、执行安装命令或新增依赖。

| 实际读取来源 | 采纳的视觉/交互规律 |
| --- | --- |
| [shadcn Area Gradient](https://github.com/shadcn-ui/ui/blob/e62c9435fff729a175f38983dee73b2cb4f6a069/apps/v4/registry/new-york-v4/charts/chart-area-gradient.tsx)、[Line Interactive](https://github.com/shadcn-ui/ui/blob/e62c9435fff729a175f38983dee73b2cb4f6a069/apps/v4/registry/new-york-v4/charts/chart-line-interactive.tsx) | 指标与图例一体、横向轻网格、单调平滑、颜色面积淡出；避免堆叠全等装饰卡。 |
| [ECharts LineSeries](https://github.com/apache/echarts/blob/34f4d927eafe251f26f63afd3aeefa30f2feba30/src/chart/line/LineSeries.ts) | 重点线宽和点位、`connectNulls` 关闭的真实性；不为视觉引入新的 Canvas 图表实例。 |
| [Tremor AreaChart](https://github.com/tremorlabs/tremor/blob/ca4d588f47820ff3d514d37fa4ee08a4222dec11/src/components/AreaChart/AreaChart.tsx) | 渐变面积、紧凑数值浮层、稳定游标、稀疏点位。最近代码推送 2025-10-10，仅参考模式，不以星数代替维护评估。 |

UI/UX Pro Max 的 `dashboard time series --domain chart` 命中时间趋势建议：当前低于 1000 点使用 SVG，区分线型、保留键盘与数据回退。React 栈的 tooltip/keyboard 查询及一次重试没有命中，未当作检索成功；实现沿用项目既有交互契约与 Impeccable Operate 的任务优先原则。

### 16.2 已实施的局部变化

- 运营 SVG 几何由 180px 改为 224px，CSS 与 viewBox 同步；默认新增题目为重点，2.6px 重点线与顶部 24% 向下消退的面积共用数据，其他序列沿用蓝/紫/灰数据色和不同线型，保持可切换和累计名称。峰值说明来自实际样本，不能增造起伏或截掉零基线。
- AI 连续蓝色六指标与右侧白色趋势仍是一个分组，删除共用自然日/月统计和费用段落，单项统计口径与无样本反馈保留。右侧显示实际日期值，调用/Token 展示近 7/30 天合计，质量指标展示同期最高，不重新计算并冒充服务端月均值。
- AI 168px 绘图高度保留，改为平滑线和淡面积，采用现有蓝/紫/青/琥珀色区分指标，普通文字保持中性色。横轴使用服务端 MM/DD 原顺序，减少密集空心点；保留真实缺样本断点和孤立样本点。
- 新增小型纯模块 `components/trend-geometry.ts`，同时供两图使用。曲线控制点限制在相邻样本值范围内，线与面积按缺失样本分段；计数轴从 0 起且取整数步长，耗时轴允许小数并保留亚秒级刻度。未创建通用图表框架。
- 仅年度/分布概览在桌面同排拉伸，题库分布的 treemap 弹性增高。年度 3D/2D 画布分别保持 320/172px（窄屏沿用 220/124px）；展开记录时右侧恢复自然高度以避免连带膨胀。待办按内容自然排列，窄屏不套桌面固定高度。
- 2D 常驻操作说明移除，3D 仅保留旋转/复位与复位按钮；Canvas 可访问说明、峰值定位及每日记录表不变。
- 两图鼠标预览使用 100ms 稳定窗口；触屏点按即时提交，鼠标离开和失焦/Escape 可清除运营图提示。触屏完成点按后自动产生的离开事件仅取消待预览计时器，保留提交结果；关闭全部序列后重新显示时，重新观察实际容器宽度。
- 运营重点线 1200ms、AI 切换线 900ms/面积 600ms；静态数据悬停不重新描线。减少动画时保持完整线条并关闭动效。

本轮实际门禁、浏览器证据与一次源码问题闭环见 `migration-report.md` §24；不据此宣称用户视觉验收、真实设备或生产验收已完成。

## 17. 工作台深浅青配色、记录连续展开与珍珠白侧栏（2026-11-17）

> 历史轮次：本节配色与连续工作面/记录开合已由用户本轮反馈修订，现行实现见 §18。保留本节作为此前交付记录，不作为新要求。

本轮由用户明确授权两处重点表面的配色调整、年度/AI 展开形态与过渡，以及侧栏配色。§15–§16 的相同蓝色表面和原生 details 方案属于前轮实现，不再作为当前要求；既有图表数据、登录页、根 Token 与侧栏结构/行为继续保留。

### 17.1 色彩关系

- 工作台总量表面使用深海青同色系渐变 `#163f44 → #2b6263`，白色数值、`#d8ebe5` 次要文本；AI 六项统计使用浅海盐表面 `#e1eeea → #f1f7f3`、深青正文与 `#486761` 标签。用深浅呼应替代重复的两大块深蓝。
- AI 的成功率、响应、Token、预计费用分别采用克制的青绿、棕、蓝灰、暖灰数值色。颜色不改变统计口径，不用颜色代替名称/单位；未知值和质量无样本继续为 `--`。
- 侧栏采用 `#f9fbfa` 珍珠白底、`#243e3b` 正文、`#5a6d67` 次要文字、`#e3eee8` 浅鼠尾草选中面与 `#285c50` 强调文字；头像为浅灰绿底。移除导航青蓝环境光、背景模糊和选中条渐变，搜索面为纯白，不改变间距/结构。变量仅在 `.sidebar` 内覆盖；外壳 `#f7faf8` 只承接左上圆角边缘。
- 上述为工作台与导航的局部修订，内容页蓝灰主题及已有图表系列色保留，不扩散为新的全站换色或登录页改造。

### 17.2 布局与动画

- 年度活动和题库分布位于同一连续工作面的第一行，保持概览上下边线；年度记录作为跨两列的第二行展开。单列顺序为年度、年度记录、分布。取消原来由 `details[open]` 突然改变分布高度的条件样式。
- AI 使用一个连续白色工作面，浅色六指标和趋势仅在第一行对齐，调用明细横跨第二行；展开后不把左侧六指标分散到整张长卡。中等与窄屏仍按容器宽度回退三列/两列指标、上下排列。
- 新增仅在工作台复用的 `RecordDisclosure`，两个真实消费者共享按钮、展开语义、自然高度过渡和隐藏规则。使用 CSS Grid `0fr/1fr`，展开 560ms/收起 480ms，配合短淡入、箭头翻转；可中途反向，不锁操作、不用任意超大 `max-height`。折叠即 `inert` 和 `aria-hidden`，减少动画时立即到最终态。
- 年度画布保持 320/172px 桌面和 220/124px 窄屏尺寸，2D/3D 高度以 700ms 连续改变，ResizeObserver 使用实际尺寸重绘；模型变形、DPR 上限、停止/清理及触屏纵向滚动继续保留。桌面旋转/复位行在 2D 隐藏并预留位置，避免额外一行突然增减。
- 两张明细表使用安静的浅底 sticky 表头、行悬停/选中面及局部滚动，触发区可见“展开记录/收起记录”和实际天数。年度选择、峰值程序展开与动画结束的定位均只滚动记录区；先选日期再展开也保留定位。AI 明细跟随原 7/30 日和图表选择，统计与权限契约不变。

### 17.3 在线来源与实现边界

2026-11-17 实际读取了 [CSS-Tricks Grid 自然高度过渡](https://css-tricks.com/css-grid-can-do-auto-height-transitions/)、[WAAPI details 示例](https://css-tricks.com/how-to-animate-the-details-element-using-waapi/)、[Chrome intrinsic-size 插值说明](https://developer.chrome.com/docs/css-ui/animate-to-height-auto)、[MDN interpolate-size](https://developer.mozilla.org/en-US/docs/Web/CSS/interpolate-size) 和 [MDN details](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/details)。GitHub MCP 核实 Radix Primitives 为 19,506 stars、MIT、未归档，读取 [Collapsible 固定版本源码](https://github.com/radix-ui/primitives/blob/eb3a2b7091293e27df8f9ba906632d8daa3d81a3/packages/react/collapsible/src/collapsible.tsx)。

采用 Grid 自然高度、原生 button 与显式展开语义、可打断/接续状态；不复制示例控制器，也不安装 Radix Collapsible 或动画包。`interpolate-size` 尚有浏览器可用性限制，故没有将它作为唯一方案或修改全局 `:root`。实际读取与方向记录保留在 `/tmp/dashboard-surface-motion-20261117/direction.md`；没有将前轮不可用的 Firecrawl CLI 记为本轮成功工具。

按 Impeccable Operate 和 Unslop 的局部修订方式执行，不新增装饰图、营销文案、虚构数据或并行设计文档。浏览器帧采样与完整门禁见 `migration-report.md` §25；源码审查为只读独立审查，不冒充独立浏览器或真实设备验收。

## 18. 蓝灰磨砂玻璃、独立模块与记录弹窗（2026-11-17）

用户要求将首页卡片改为 Apple 风格玻璃质感，不再接受灰绿；年度/分布、AI 六项统计/趋势恢复为独立模块，记录移入遮罩弹窗以消除首页开合拉伸。五张既有参考图与两张本轮截图已从 Windows 对应的 WSL 路径打开核对，采用其轻分隔、主次比例、深浅色呼应与浅色导航特点。

### 18.1 材质与局部 Token

- 工作台画布为冰白/蓝灰的低对比背景层次；总量表面为 `#203e63eb → #365c83ed → #456789f2`，次要文字 `#edf4ff`。AI 汇总采用半透明冰蓝 `#eaf3ffbd → #dce8f4a6 → #f4f6fbbd`，正文 `#243d58`、标签 `#4f657e`，与总量以同色明度呼应。
- 主图、年度、分布与 AI 趋势使用半透明白表面、20px backdrop blur、125% 饱和度、1px 细高光与轻阴影。只在明确分组的模块使用，不给每个统计数字新增玻璃容器，不引入循环追光/倾斜/指针动画。
- 颜色与材质集中于 `dashboard-workspace.module.css` 的局部变量；`.recordTheme` 提供与 `.dashboard` 一致的 Portal Token。`record-dialog.module.css` 为弹窗显式提供材质，继承 `admin-content-theme`；表格选中/表头为雾蓝。
- `@supports` 提供不支持背景模糊时的实色基底，`prefers-reduced-transparency` 关闭模糊并改实色，`forced-colors` 保留边界与正文；不将这些 CSS 分支的检查冒充真实 Safari/Firefox 验收。
- 侧栏为 `#f7f9fc` 银白、`#34475d` 正文、`#596b82` 次要文字、`#e3ecf7` 选中面、`#2e527f` 强调，头像为 `#e3ebf6`。只调整导航局部颜色及外壳圆角基底；结构、72/288px、悬停与分组时序、权限与唯一登出均不变。

### 18.2 模块与记录交互

- 年度活动与题库分布恢复独立模块，沿主辅列齐边，间距 20–24px；年度画布维持 320/172px 桌面、220/124px 窄屏，2D/3D 原有 700ms 连续高度过渡保留。
- AI 汇总/趋势为两个独立等高模块，宽屏比例与既有布局保持接近，24px 间距；汇总内六指标仍为一个 dl。窄屏按容器断点上下排列，汇总中等三列/窄屏两列，不用空占位填充卡片。
- 原 `RecordDisclosure` 重命名为两个真实消费者复用的 `RecordDialog`，复用已有共享 Dialog/Radix 依赖。文档流只保留固定尺寸的“查看记录”入口，表格在 body Portal 弹窗中挂载，支持内部纵向及必要横向滚动；不再通过明细开合改变首页高度。
- 年度先选日期再开记录、直接打开单日最高、Canvas 不可用时峰值入口均保留；实际挂载后定位到对应行，仅滚动表格，关闭分别返回普通入口或峰值入口。弹窗关闭后重开仍保留选中日期；AI 记录保留原 7/30 日窗口、四指标单位和无样本语义。
- Radix 管理焦点圈定、Escape 与遮罩关闭，工作台补充明确的入口焦点恢复；背景独立 main 只在确有滚动条时预留 gutter，避免引入横向位移。权限、请求互斥、失败保留数据、数字动画记忆及所有真实统计口径沿用既有契约。

### 18.3 官方依据与验证范围

已在线读取 [Apple Materials](https://developer.apple.com/design/human-interface-guidelines/materials)、[Apple Liquid Glass](https://developer.apple.com/documentation/TechnologyOverviews/liquid-glass)、[MDN backdrop-filter](https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter) 和 [Radix Dialog](https://www.radix-ui.com/primitives/docs/components/dialog)。Apple 区分控件/导航层 Liquid Glass 与内容层标准材质，本轮内容卡片为 Web 磨砂玻璃近似，不称原生 Apple 液态玻璃或真实光学折射。UI/UX Pro Max 精确查询命中玻璃材质与焦点可见规则；不将推荐参数当成工程性能保证。

本轮在线来源、实际截图与检查保存在 `/tmp/dashboard-glass-dialog-20261117/`；最终状态见迁移报告 §26，旧轮次结果不计入本轮验证。


## 19. 冰蓝连续玻璃工作面与开放分布（2026-11-17）

本节承接用户对 §18 的新反馈：侧栏、3D 热力图保持原样，保留冰蓝与 Apple 风格磨砂质感，减少独立卡片、边框、圆角和阴影。现有代码是局部优化的视觉依据，不新建全站主题或平行 PRODUCT/DESIGN 文档。

- **运营工作面**：`dashboard-workbench.tsx` 仅新增一层 `overviewSurface`，承接原四个核心指标及原趋势/待办行；数据和事件原样传递。移除独立深蓝总量卡及运营图卡，用总量 46px/雾蓝文字、其余指标 36px、区域留白建立主次；窄屏保留两列指标。
- **表面与文字**：顶部 `#dce9f9b8 → #f1f7ffb3 → #ffffff9e`，AI `#dce8f6c7 → #edf4fcad → #ffffffa8`；两层磨砂使用 20px blur、125% 饱和度和单条顶部内高光，不叠加外边框或外阴影。新表面内辅助文字为 `#4d647a`，AI 汇总标签沿用 `#4f657e`；颜色限于工作台局部 CSS。
- **题库分布**：保留原主辅列宽、padding 和等高关系，取消外围卡片；科目/难度使用 `#b9d2e8 / #c9ddeb / #d9e7f1 / #e6eef7 / #edf2f9`，审核维度的语义色不变。面积、命中、数量、占比与图例逻辑不变。
- **AI 工作面**：六项汇总和趋势共享一层磨砂，内部不再使用独立表面或指标分隔线。桌面两列指标与趋势并排，≤960px 堆叠并用三列指标，≤600px 用两列；窄屏 Token 数字 20px，其余汇总 24px，保留精确值。
- **冻结与降级**：侧栏、年度活动源码与 59 项 activity/skyline 样式声明保持基线，年度画布原尺寸/过渡/旋转/日期交互及记录弹窗不变。新工作面提供实色、不透明度偏好和 forced-colors 回退；强制颜色下分布块补可见边界。查询、权限、刷新、无样本和错误语义不变。

实现与本轮验证证据见迁移报告 §27；此前 §18 的独立分布/AI 卡片规则由本节替代，侧栏仍沿用前轮最终版本。

## 20. 工作台对齐、指标与控件细化（2026-11-17）

承接 §19 的冰蓝连续工作面，按 Impeccable 的 Operate/polish 与 [Unslop](https://heydamir.design/unslop)（[@heydamir](https://x.com/heydamir)，CC BY 4.0）的轻度修订方式收齐间距与控件。用户已明确保留的冰蓝玻璃、侧栏和年度活动图继续作为视觉依据。

- 顶部工作面移除统一外 padding，由指标区与原趋势/待办区分别承担内容缩进；趋势/待办复用下方年度/分布的原网格、列比例与间距。桌面内容缩进 24px，≤1080px 为 20px，≤600px 横向 16px；AI 表面采用相同缩进。年度卡片的 1px 高光边界保留，标题起始线容许对应的 1px 差异。
- 四项 KPI 去除装饰图标与多余标题容器，只保留标签、数值和辅助说明；总量字号、数字基线、动画记忆、加载和错误状态不变。待办说明精简为“当前审核、导入与审计队列”。
- 运营周期、题库分布维度和 AI 分段控件使用 2px 内衬及 32px 按钮，鼠标界面外高均为 36px。触屏按钮仍至少 44px 高；分布的局部选择器在触屏分支同步覆盖，避免优先级导致目标缩水。AI 指示片的 inset 和宽度计算随内衬调整。
- 年度图共用的基础 `.segmented` 尺寸保持原值；本轮尺寸规则只作用于运营周期、分布模块与 AI 局部样式。不新增卡片、描边、阴影、字体包或依赖，不改变背景、玻璃材质和现有数据行为。

基线已本地提交为 `2dc78889`；本轮三文件细化单独保留在工作区。实际检查与本轮证据见迁移报告 §28。


## 21. 通透冰蓝表面、日志模型与官方图标（2026-11-17）

按用户截图反馈，在 §20 的布局基础上减弱冰蓝涂抹感并消除待办区底部空白；侧栏及年度 2D/3D 源码、材质、画布尺寸和交互保持原样。继续按 Impeccable Operate/distill 与 [Unslop](https://heydamir.design/unslop)（[@heydamir](https://x.com/heydamir)，CC BY 4.0）适配现有界面，用户指定的玻璃与冰蓝优先。

- 画布取消 radial 色斑，仅保留 `#eff5fc → #eaf1f9` 的低对比纵向背景。运营与 AI 工作面统一为 `#ffffff6b`，24px blur、110% 饱和度、单条顶部内高光；去掉有色表面渐变，保留开放排版及既有文字对比度。无模糊和减少透明度时回退 `#f4f8fc`。
- 待办与趋势在主辅网格内同高，列表 `flex: 1` 并分配纵向留白，说明贴近底边。单列布局按内容自然高度，不补装饰卡片或虚构指标。
- 费用指标替换为“主要调用模型”，取汇总窗口内两类 AI 日志的最多调用名称；无记录及历史协议占位符保持未知。后端同步移除估价字段、固定比例和单价公式，原成功率、耗时、Token 和趋势时间口径保留。
- Token 汇总显示 K/M/B，最多两位小数，例如 `1,248,620 → 1.25M`；精确整数保留在 title、读屏完整文本和原记录表，紧凑值对读屏隐藏以免重复。模型名称以 18px/24px 显示（≤600px 为 16px/22px），允许换行，紧邻 20px 官网图标。
- `src/lib/ai-model-icons.ts` 是工作台和 AI 设置两个真实消费者的共享图标映射，名称识别优先于网关 Provider。未知模型只显示名称；通用网关不冒用品牌。模型 Provider 预设补齐 Kimi、GPT、Claude、Gemini，保留原 Provider 标识与所有已有配置，不自动写数据库或发起真实模型调用。Claude 当前要求兼容网关，不新增原生 Messages 适配。

### 21.1 资产来源

2026-11-17 直接读取各官网 HTML 的 `link rel=icon` / `apple-touch-icon`，下载其声明资产到 `admin-frontend/public/model-icons/`；保持原始字节，不描摹、重绘或用第三方图标包代替。Claude 对话站返回 403，改从可访问的官网 `claude.com` 获取声明的 SVG。SVG 已解析并确认不含 script/foreignObject，PNG 已校验格式。

| 本地资产 | 官方页面 | 官网声明资产 | SHA-256 |
| --- | --- | --- | --- |
| `deepseek.svg` | [https://chat.deepseek.com/](https://chat.deepseek.com/) | [原始文件](https://fe-static.deepseek.com/chat/favicon.svg) | `90d7e400ca261d28dfb7982bfade335912b3a27a620faee9a787f8a52164fd43` |
| `qwen.png` | [https://qwen.ai/](https://qwen.ai/) | [原始文件](https://img.alicdn.com/imgextra/i4/O1CN01OXv3EM1FN8t9W4P79_!!6000000000474-2-tps-80-80.png) | `cd9390bc4209c319121d111f3a1f535b3c7dd909b8f860d41acc9744138d58df` |
| `glm.svg` | [https://chat.z.ai/](https://chat.z.ai/) | [原始文件](https://z-cdn.chatglm.cn/z-ai/static/logo.svg) | `07a45e8e35b0b631ed2c68cd1cb041f9721b1ceeb0bd0e34f1459b0304a741c7` |
| `kimi.png` | [https://www.kimi.com/](https://www.kimi.com/) | [原始文件](https://www.kimi.com/pwa-192.png) | `6c14f9c3062e953b3ed57ae3e19db931c1c1bba38d4d8d55550544f31d55e469` |
| `gpt.svg` | [https://chatgpt.com/](https://chatgpt.com/) | [原始文件](https://chatgpt.com/cdn/assets/favicon.6a33781f61.svg) | `2021463df9935dda89cef407aa564bced9d83b4f9b6ae8945d649e56676624f0` |
| `gemini.png` | [https://gemini.google.com/](https://gemini.google.com/) | [原始文件](https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png) | `5e7cfecaa53f4f65a313fe89b0f389548126544a78fad8489510c70ae641a4a1` |
| `claude.svg` | [https://claude.com/](https://claude.com/) | [原始文件](https://claude.com/icon.svg) | `b150888bc7257af83e3b85d3c2be4294f88986026f8168f6c12fc1fde6697350` |

本节仅记录来源，品牌标识权利归各方；没有据此声明获得品牌授权。页面与源文件证据保存在 `/tmp/dashboard-clear-glass-model-20261117/web/`，工程检查、浏览器截图和验收边界见迁移报告 §29。

## 22. 六页题库治理连续工作区（2026-11-17）

按 [题库治理工作区方向契约](admin-governance-workspace.md)，将 §21 的通透冰蓝材质延伸至六个内容页，模式为 Operate。保留原字体、原生表单与表格、数据及权限边界；开放标题、紧凑统计与正文构成连续工作面。此扩展不修改全局 Token、侧栏、Dashboard、登录页或其他导入页面，也不替代前文按日期保留的历史记录。

### 22.1 局部 Token 与表面

实现来源为 `admin-frontend/src/components/admin/workspace.tsx` 和相邻 `workspace.module.css`。变量限定于 `.page`、`.embedded`、`.overlay`，并在该范围映射既有 `foreground/primary/card/border` 与部分 `--mgmt-*`；不覆盖 `:root` 或共享组件默认值。

| 用途 | 当前局部值 | 应用 |
| --- | --- | --- |
| 画布 | `#eff5fc → #eaf1f9` | 单一纵向背景，无 radial 色斑 |
| 正文 / 辅助文字 | `--ws-ink: #152b3b` / `--ws-muted: #4d647a` | 标题、正文与说明 |
| 重点 / 悬停 | `--ws-blue: #25638a` / `--primary-hover: #1c5275` | 主操作、链接、焦点及选择标记 |
| 轻分隔 / 柔和分区 | `--ws-line: #64809924` / `--ws-soft: #e8f0f7` | 行分隔及既有管理表面的局部映射 |
| 状态 | `--ws-success: #24735b` / `--ws-warning: #875916` / `--ws-danger: #ab3d50` | 提示与重点指标，配合文字而非只靠颜色 |
| 工作面 | 默认 `#f4f8fc`；支持模糊时 `#ffffff6b`、`blur(24px) saturate(110%)` | 单层连续表面、16px 圆角、仅顶部内高光 `inset 0 1px 0 #ffffffe6` |
| Portal 详情 | `#f5f9fe`，16px 圆角 | 实色阅读层，细高光边界及 `0 20px 80px #233d5826` 浮层阴影，不叠加背景模糊 |
| 排版 | 主标题 30/40px、500；节标题 16/24px、600；指标 32/40px、500 | 沿用应用字体，数字使用 `tabular-nums`；正文及说明主要为 12–14px |
| 控件 / 状态 | 控件圆角 8px；徽标圆角 4px | 默认输入至少 40px，按钮至少 36px、小号 32px；触屏分支将主要控件增至至少 44px |
| 节奏 / 动效 | 内容缩进 24px；反馈 180ms、`--ws-ease: cubic-bezier(0.22, 1, 0.36, 1)` | 分隔、留白和轻底色分组；减少动画时关闭局部过渡与动画 |

工作面先声明干净的实色底，只有正向 `@supports (backdrop-filter: blur(1px))` 分支启用透明与模糊，不支持模糊时工作面直接使用实色底。此处没有把 Dashboard 的减少透明度或 forced-colors 专用分支移植为六页已实现能力。

### 22.2 共享原语与六个消费者

`WorkspacePage` 提供画布与局部主题；`embedded` 只继承主题而不重复铺画布。`WorkspaceHeader` 提供 h1、说明、元信息与动作；`WorkspaceSurface` 承接连续正文；`WorkspaceMetrics/Metric` 使用 dl/dt/dd、加载占位及可选 attention/danger 数值。`WorkspaceSectionHeader` 是正文节标题；`WorkspaceNotice` 是四种语义提示的展示原语，播报角色由页面按场景指定。

六页均消费 `Page/Header/Surface/Metrics/Metric/Notice`；除运维页外均使用 `SectionHeader`。以下文件均位于 `admin-frontend/src/app/(admin)/`：

| 路由 / 实际页面文件 | 正文形态与附加原语 |
| --- | --- |
| `/imports/questions` · `imports/questions/page.tsx` | 一个工作面连接四指标、筛选与只读题目行；`WorkspaceSelect` 筛审核状态，详情显示文本/JSON及原始解析数据 |
| `/imports/maintenance` · `imports/maintenance/page.tsx` | 一个工作面连接四指标、告警/存储 Tab、清理主区与步骤说明、扫描结果表 |
| `/subjects` · `subjects/page.tsx` | 三指标与树状缩进目录连续排布，旁栏说明核心范围与启停规则；使用原 Toggle 和 ConfirmDialog |
| `/exams` · `exams/page.tsx` | 四指标连接可收起新建区、状态筛选及目录；`WorkspaceSelect` 选择类型/年份，桌面表格与手机行列表分别排版 |
| `/syllabus` · `syllabus/page.tsx` | 统计带、版本索引/成员编辑区及覆盖/映射按任务分组；目录按科目与真实章节折叠，章节默认收起，映射复用具名 CustomSelect，确认复用 ConfirmDialog |
| `/coverage` · `coverage/page.tsx` | 范围、四指标、状态筛选与矩阵相接，另按真实数据展示年份完整性及内容/图谱问题；`WorkspaceSelect` 选择考纲/科目 |

`imports/layout.tsx` 只对 `/imports/questions` 与 `/imports/maintenance` 两个精确路径使用外层 `WorkspacePage`；两页内部为 `embedded`。其轻量横向导航保留六个已有入口、`aria-current="page"` 与原路径，其他导入路由继续使用原 `ManagementPage` 分支。

`WorkspaceSelect` 包装既有 `CustomSelect`，复用 Portal 浮层、搜索和键盘选择，支持禁用选项、空选项及 `clearable`；调用方通过 `htmlFor/id` 关联提供名称，也可传入 `aria-label`／`aria-labelledby`，不能只靠 placeholder。选择后焦点返回触发按钮。考纲手工映射使用相同组件，不新增平行下拉实现。

`WorkspaceFilters` 用原生 `details/summary` 保留展开语义和键盘操作：桌面展开且不额外显示摘要，≤767px 初始收起并显示范围摘要；媒体查询仅在进入/跨断点时调整展开状态，不因筛选值更新重置用户选择。题目搜索保留在外，批次/科目/状态按需展开；覆盖报告范围与统计口径合并到同一展开区。

**连续工作面规则**：指标、筛选、表格和树状行不再各套一个卡片。分区靠留白、行分隔、选中状态及轻底色完成，只有不同任务组和真正浮层使用独立表面。

### 22.3 窄屏、滚动与详情

- 页面根节点保持 `min-width: 0` 与正常溢出；桌面画布抵消壳子 32px 内边距，≤1023px 顶部留 68px 避让移动菜单，≤767px 横向内边距为 16px。手机标题与主要操作放同一行，说明及范围独占下一行；指标为两列、24px 数值和紧凑说明，科目三指标中的首项跨整行，全部数据保留。导入导航在进入页面/宽度变化时局部显示当前页签，不滚动主区或移动焦点。
- **溢出修正落在滚动容器**：`.tableScroll` 使用 `position: relative; max-width: 100%; overflow: auto`、细滚动条和横向 overscroll 约束；消费者提供可聚焦且具名的 region，表格提供 caption 与列头。保留局部 sticky 表头，不用根节点 `overflow: hidden` 遮住操作或扩展文档裁切。
- 覆盖矩阵桌面最小宽度 1112px、滚动区最高 680px，表头与首列保持 sticky，交叉表头层级高于两者。≤767px 隐藏桌面矩阵，改用原生 `details/summary`：摘要显示知识点、科目、总量与状态；展开后用三列 dl 显示真题、模拟、简单、中等、困难和缺解析六项计数，继续提供 KP ID、完整年份、来源、题型计数、问题说明及“看题库/去导题”链接。年份完整性表仍局部横滚，不以手机摘要代替全部报告。
- 试卷 ≤767px 切为自然行列表，保留年份、类型、题量/分值、时长、版本、历史作答和来源。科目旁栏先移至目录后，再排为单列；手机目录隐藏范围列，名称、编码、路径及启停仍可达。考纲索引桌面为 248px（中宽 220px），手机改为具名自定义版本选择器，先版本/成员编辑，再统计和映射；编辑头部、批量工具与分组收紧，不缩减触屏操作高度。未选中成员框的 1px 边线为 `#6b879f`，同时面向内外相邻表面检查 3:1 非文字对比度。
- 手机覆盖状态复用自定义选择器，与关键词搜索并排；桌面继续显示带计数的状态按钮。两种控件共享同一状态与本地过滤，不新增报告请求。
- 导入题目详情复用共享 Dialog/Radix 的 body Portal，在 `DialogContent` 显式加 `admin-content-theme` 与 `ws.overlay`，不依赖原页继承。保留具名关闭按钮、标题/说明关联、文本/JSON 分段、内部 dvh 滚动区，以及原查看按钮的关闭焦点恢复。读取失败明确显示列表暂存内容；详情只是检查入口，不改变审核状态。此为源码实现说明，焦点与浏览器表现仍须以本轮实际验收为准。

### 22.4 操作契约与证据边界

- 导入题目保留 review-queue、单题详情与 batch_id 路径，匹配总数与本页最多 50 条明确区分；审核/发布继续进入原人工审核链路。
- 运维保留告警读取及原清理端点的 `target: "all"`、`dry_run: true/false`；先预检，再核对目标、数量、空间与跳过项，经过“确认清理”和“确认并执行清理”才执行。失败显示告警不可用，不把未读到数据写成零异常，也不因视觉改造自动触发清理。
- 科目保留 `subject:write`、启用子级补齐祖先、存在活动下级时阻止停用、产品根停用 ConfirmDialog，以及写入失败恢复原状态；其他允许的启停仍按原契约即时保存。试卷保留 `question:write`、原年份/时长校验、草稿创建后按 public_id 跳转、搜索及筛选行为。
- 考纲保留 `knowledge:write`、草稿可编辑与生效/归档只读、成员保存及映射请求。新增 `pendingAction` 将激活、归档、删除手工映射统一交给共享 ConfirmDialog，确认后才调用原 mutation；保存期间锁住确认，成功关闭。失败时通过 ConfirmDialog 现有 children 在弹窗内显示当前操作的 alert，取消重置该 mutation 的旧错误，不让背景错误充当模态反馈。激活入口同时要求非空且已保存的成员范围；未保存变更不会随激活动作隐式提交。没有新增后端接口、数据模型或领域操作。
- 覆盖范围仍按原报告参数读取，题量阈值按失焦/应用提交，年份只约束真题年份报告；关键词/状态为本地过滤。更新时保留上次报告并明确提示旧范围，刷新失败保留报告并标出不一致可能，不制造成功或零值。

本节只记录截至写入时已核对的源码与方向契约；最终 TypeScript/lint/测试/构建、浏览器、独立审查、真实后端和生产验收结果由主流程写入 `migration-report.md` 及本轮证据记录，不复用初始检查数字冒充最终通过，也不在此重跑 UI polish/review。

方法参考 [Impeccable](https://impeccable.style/) 的 Operate 与文档提炼指导，以及 [Unslop](https://heydamir.design/unslop)（[@heydamir](https://x.com/heydamir)，CC BY 4.0）；按项目现有 docs 结构合并，不创建平行根 DESIGN/PRODUCT 文档。

## 23. 共享折线图组件（2026-11-27）

本节按用户最新要求修订 §16 的“未创建通用图表框架”：管理端与用户端的折线图改为复用同一个 SVG 图表组件。旧结论只保留为历史记录，不再作为当前实现约束。

### 23.1 组件与边界

- `admin-frontend/src/components/charts/chart-line.tsx`：共享 `ChartLine`，提供平滑/线性曲线、缺失值断线、左/右双轴、可选浅色柱、面积渐变、末点/全点标记、十字准线悬浮提示、方向键/Home/End/Escape 与 `aria-describedby`。提示层使用 `role="tooltip"`；图例不属于图表本体，由各页面按自身控件规范实现。图表默认提供 `aria-live="polite"` 读数（页面已有读数时用 `liveReadout={false}` 关闭），并用 `ariaDescribedBy` 关联页面说明。
- 坐标留白按 `labelSize` 与 CJK/ASCII 字符宽度估算；首/末 x 刻度分别锚定 `start`/`end`（单点居中）；提示宽度由 JS 常量与内联样式统一（184px），位置经 `clampTooltipLeft` 夹紧在绘图区内。
- `chart-line-model.ts`：纯键盘/指针索引模型，单独测试端点、窗口收缩后的失效光标恢复、刻度锚点与提示夹紧行为。
- `chart-line.module.css`：CSS-only 描线、面积淡入、柱体生长与提示样式；`prefers-reduced-motion` 下关闭非必要动画。
- `src/lib/charts/geometry.ts`：曲线、面积、缺失值分段、整数/小数刻度与百分比固定域。未引入 `motion`、ECharts 或第二个图表运行时；现有 Recharts 仅保留在任务页饼图等非折线场景。
- 图表本体是裸的绘图区；各页面继续使用自己的卡片头部、指标带与筛选控件，不在图表内再嵌一层卡片，符合连续工作面规则。
- 管理端通过 `theme` 把网格、坐标、浮层映射到 `--dash-*`；用户端使用全局 `--border`、`--muted-foreground`、`--card`、`--primary`。序列色由调用方传入，保留 Dashboard 的 `--dash-chart-*` 与任务页既有业务色。

### 23.2 接入范围

| 页面 | 组件 | 变化 |
| --- | --- | --- |
| 管理端 `/dashboard` 运营趋势 | `dashboard-trend-chart.tsx` | 四序列、主序列强调/面积、序列开关、7/30 天；旧手写 SVG、悬停计时器与本地宽度测量移除 |
| 管理端 `/dashboard` AI 调用趋势 | `ai-trend-chart.tsx` | 调用/Token/成功率/耗时切换、7/30 天、空样本提示；图表活动索引回调驱动读数与明细表选中 |
| 管理端 `/system/tasks` 任务执行趋势 | `tasks/page.tsx` | 四序列紧凑面积图改为共享组件，外部图例与饼图保留 |
| 用户端 `/dashboard` 学习趋势 | `learner/dashboard-trend.tsx` | 题量浅色柱 + 正确率右轴折线改为共享组件，周期摘要、大数字、图例行与周期对比保留 |

旧 `dashboard/components/trend-geometry.ts` 及其测试、AI 几何/键盘辅助函数已由共享几何与交互模型取代；原有平滑曲线、缺失值分段、整数刻度与亚秒精度断言迁移到 `src/lib/charts/geometry.test.ts` 与 `chart-line-model.test.ts`。

### 23.3 验收口径

- `npm run typecheck`、`npx eslint`（0 error）、`npm run test`（207 文件 / 2383 项）通过；生产构建在隔离副本中验证（exit 0，43 个预渲染页面），不干扰本地 dev server。
- 浏览器实测管理端运营趋势、AI 调用趋势、任务趋势与用户端学习趋势：悬浮提示、方向键/Home/End/Escape、序列开关（页面自有）、7/30 天切换、AI 指标切换均正常；提示层在 606/695/730px 与窄屏 240–248px 图表内均保持 8px 内边距夹紧；管理端 1280/320 与用户端 1280/320 宽度均无文档级横向溢出；AI 图表不重复渲染 live region 且 `aria-describedby` 同时指向页面说明与活动提示；键盘读数为“日期：序列值”格式。
- 本地管理端/用户端会话由后端认证代码签发短时 token，仅用于本机视觉验收；未改动生产、未使用生产账号或凭据。
