---
type: historical
status: historical
---

# Admin UI 升级迁移与验证记录 · Part 4：工作台重构与视觉修订

[← 返回迁移报告索引](../migration-report.md)

## 20. Dashboard 双参考重构与文档收尾（2026-11-17）

### 20.1 范围、数据与审查修复

- 实现位于 `<workspace>/admin-frontend/src/app/(admin)/dashboard`；AnalyticsBento/ContributionSkyline 到真实 Admin 字段的映射、PRODUCT TRUTH、冻结边界与质量标准见 `design-system.md` §12.1–12.3。本轮只扩展 Dashboard，保留既有蓝灰世界，不新增依赖或推广全局系统。
- 原六个查询为 overview、7/30 日 daily、questions-stats、ready-health、7 日 ai-stats、task-diagnostics；另用**现有** `/dashboard/daily` 新增年度读取，范围为上海当天 −364 至当天（含首尾 365 日），query key 为 `["dashboard", "activity", activityRange]`，`staleTime=300_000`，`refetchOnWindowFocus=false`、`retry=false`。
- 七个查询均要求已认证、bootstrap 完成及 `dashboard:read`；diagnostics 另外要求 `system:read`，主内容的任务中心链接同样受限。导入入口为 `/imports/review` 且要求 `import:read`；题目审核按权限进入 `/review` 或 `/questions`，关键审计进入 `/audit-logs`。刷新继续并发处理授权查询。
- 上海日期标签、7/30 日窗口和年度窗口共用 `referenceTime/dateLabel`；刷新事件提供当前时间，发现跨日时，以新范围 query key 显式 `fetchQuery`，不再 refetch 旧日期窗口。新增午夜回归用例及真实挂载浏览器时钟回归均已通过。
- 缺失核心指标为 `--`；缺失活动日期为 `null`，部分覆盖只合计已返回记录并说明覆盖天数。真实 365 天全零与空响应分别显示零活动和空态；失败保留已有成功数据并提示，首载失败显示明确错误。数字首次/值变化记忆、上下交错与减少动画行为保留。
- 独立审查返回四项：跨上海午夜范围不更新、权威产品/方向/质量契约缺失、内层系统区悬空 ARIA 标题关联、触摸提示误承诺鼠标旋转。代码已补共享时间快照/跨日新 key 读取、fine-pointer 能力提示，并移除冗余内层系统 section；文档契约补于 `design-system.md` §12。当前环境未提供专用 Impeccable 收尾角色，由全新、无继承历史的通用 `code-reviewer` 代理执行同等协议。修复后该代理重读五张截图、源码与最终日志，将四项均判为 **resolved**，`remaining: clear`、`disposition: ship`；此结论只覆盖四项修复及其引入的回归检查，不扩大为全站、真实后端或生产验收。

### 20.2 修复后最终验证与日志边界

上述审查修复后，已重新执行完整 `npm run check` 和生产模式前端浏览器回归。最终工程门禁日志为 `/tmp/dashboard-reference-rebuild/final-check.log`；早期 `vitest.log/eslint.log/build.log` 仅保留为本轮过程证据。

| 检查 | 已有结果与原始证据 |
| --- | --- |
| Typecheck / 目标 ESLint | 通过；最终全量 Typecheck/ESLint 同时纳入 `final-check.log` |
| 全量 Vitest | 171 文件 / 2000 测试通过，包含新增跨午夜用例 |
| 全量 ESLint | 0 errors / 79 个既有 warnings |
| 生产构建 | Next.js 16.4.6 Turbopack 成功，33/33 页面生成；完整检查退出码 0 |
| Detector | 展示层机械检查返回 `[]`：`/tmp/dashboard-reference-rebuild/detector.json`；按技能约束仅运行一次，后续日期与可访问性修复未重复运行，不替代独立审查 |

- 浏览器合成响应检查：`/tmp/dashboard-reference-rebuild/browser-report.json` 覆盖 1440/1024/390/320，无文档级或主内容横向溢出；7/30 日、趋势键盘提示、2D/3D、旋转/复位、日历键盘、题目/导入指标、分布维度、刷新、受限角色与 overview 失败态通过。390/320 采用 `hasTouch/isMobile` 触屏模拟上下文，验证提示只承诺点按与 2D 切换，并实际点按切换视角。执行脚本为 `/tmp/dashboard-reference-verify.mjs`。
- 状态/性能检查：`/tmp/dashboard-reference-rebuild/states-report.json` 记录正常生产构建流程 Console error 0、pageerror 0；空响应、部分缺日、365 天真实零值、年度请求 503、无 `dashboard:read` 时七个资源零请求，以及 Canvas 静止/离屏停画、切换恢复均通过。DPR 上限、卸载清理与每日表格由实现核对；性能证据限绘制生命周期，未给出帧率或长期性能结论。
- `states-report.json` 还记录真实 React 挂载后从上海 23:59 跨至次日 00:01 点击刷新：页头与两个查询窗口同步进入新一天，仅发出两个新范围的 daily 读取，没有旧窗口请求；此验证未用 mock 替代 `useMemo`。Dashboard 的全部 `aria-labelledby` 引用均能解析到实际元素。
- `browser-report.json` 中 2 条、`states-report.json` 中 1 条 HTTP 503 Console 资源错误均来自主动故障注入；正常流程错误为零，503 不属于未捕获运行时异常。

### 20.3 截图原址与验收边界

| 证据 | 已有绝对路径 |
| --- | --- |
| 1440 桌面 | `<workspace>/.impeccable/review/desktop.png` |
| 1024 平板 | `<workspace>/.impeccable/review/tablet.png` |
| 390 手机 | `<workspace>/.impeccable/review/mobile.png` |
| 320 手机 | `<workspace>/.impeccable/review/small-mobile.png` |
| 2D 活动图 | `<workspace>/.impeccable/review/activity-2d.png` |
| 改造前基线 | `/tmp/dashboard-reference-rebuild/before-desktop.png` |

截图使用拦截的合成 API 响应；主内容独立滚动，整页取证按其 scroll-height 扩高视口。证据保留原址，本次未复制或删除产物。**未执行真实后端或生产验收；独立收尾四项修复已闭环，用户视觉验收仍由用户决定；本轮无 commit、push、部署或其他 Git 写操作。**

### 20.4 后续本地提交（2026-11-17）

用户随后要求提交，已在 `codex/admin-ui-refactor` 本地提交 `f61ed2c9`：`feat(admin-ui): 重构仪表盘分析与年度活动视图`，范围仅为上述 Dashboard 的九个代码／测试文件；复用 §20.2 的最终检查结果，暂存差异检查通过。未推送、未合并或部署，`.impeccable/` 诊断证据未暂存。`docs/` 仍按现有忽略规则仅在本地维护，不包含在该提交内。随后对通用前端规则的文档优化属于独立工作，不改变本节实现与验收结论。

## 21. 工作台日期联动、低闪动与 AI 总览迁移（2026-11-17）

### 21.1 已完成范围与原因

实现继续位于 `<workspace>` 的 `codex/admin-ui-refactor`，本轮用户授权为三项交互修复、AI 总览迁入、模型入口、名称调整及页面精修；通用规则见 `docs/frontend/ADMIN_UI_RULES.md` §6.2，设计约束见 `design-system.md` §13。

- **日期定位**：旧实现点选仅更新 Canvas 的索引，未联动展开列表。现在点按、方向键/Home/End/Enter/Space 确认日期后高亮对应记录；已展开时在记录滚动区内居中，先选日期再展开也定位。悬停不推动列表，3D 旋转不提交日期，整个页面不因列表定位滚动。
- **闪动修复**：旧实现跨格间隙清空选择，使年度范围/日期及时区/计数在同一位置快速替换。现在固定范围/时区行，把选日读数放在独立行，停留约 100ms 才更新文字；快速掠过不逐格刷新，离开恢复确认日期。
- **待办内距**：悬停背景与图标之间保留 12px，分隔线相应内缩，行圆角 8px；键盘焦点同样有可见反馈，导入链接仍为 `/imports/review`。
- **AI 总览迁移**：从设置页迁出六项汇总、四种趋势指标和数据表，集中至工作台的连续工作面；设置页保留模型/OCR/补全/向量/系统五个配置栏目，默认模型，不保留重复总览。原独占的 `stat-cards.tsx`、`trend-chart.tsx` 已由 Dashboard 侧新组件替代，其调用关系已核对，不删除业务能力。
- **入口与名称**：新增 `/ai-settings?tab=models`“管理模型”入口，URL 驱动设置栏目，前进返回和非法参数回退保持可用。标题、导航与权限提示改为“工作台”，`/dashboard` 和 `dashboard:read` 不变。侧栏仅改导航名称，其他结构与视觉不变。

### 21.2 查询、权限与数据边界

- 页面共八个查询定义；原基础 AI 摘要与新增完整 AI 总览互斥启用。完整总览要求工作台会话/`dashboard:read` 以及设置页既有的 `super_admin` 和 `ai_setting:read` 限制，使用 `['ai-settings', 'stats', 30]`、一分钟 staleTime、`retry=false`；其他工作台角色仍走原 `/dashboard/ai-stats?days=7`，不会请求 AI 设置统计或看到不可用模型入口。
- 刷新只读取当前角色启用的一种 AI 统计，其余原有资源及 diagnostics 的 `system:read` 门禁保留。年度读取、跨上海午夜刷新与未知日期规则沿用 §20。
- `/ai-settings/stats?days=30` 的 success_rate/avg_latency_ms/total_tokens/estimated_cost 为本月汇总，today_calls 为当日，monthly_calls 为本月；只有 daily_trends 为近 30 天，日期格式为 `MM/DD`。趋势 7/30 日切换不改变汇总周期，预计费用标明为估算而非账单。
- 首次加载失败显示明确错误及 `--`，刷新失败保留上次数据；真实零调用计数保留 0，零样本的成功率与耗时显示 `--`。不更改 API、schema、后端计算、认证或配置写操作，不新增依赖或改全局 Token。

### 21.3 实际验证结果

| 检查 | 本轮结果与日志 |
| --- | --- |
| 完整工程检查 | `npm run check` 退出码 0；TypeScript、ESLint 0 errors / 79 个既有 warnings、173 个测试文件 / 2039 项测试、33/33 页面生成；`/tmp/dashboard-workbench-20261117/final-check.log` |
| 最终构建 | 完整检查后仅整理活动组件缩进及待办分隔线，再次 `npm run build` 成功；`/tmp/dashboard-workbench-20261117/final-build.log` |
| 浏览器批量回归 | 44 项通过；1440/1024/390/320 无文档或主内容横向溢出；`/tmp/dashboard-workbench-20261117/browser-report.json` |
| 最终生产模式确认 | 11 项通过，覆盖 3D 点击、记录定位不卷动整页、直线内缩分隔、AI 查询互斥、标题关联、1440/390/320 完整页面及模型深链接；`/tmp/dashboard-workbench-20261117/final-confirm.json` |
| 机械检查 | 对九个改动展示文件仅执行一次 Impeccable detector，返回 `[]`；`/tmp/dashboard-workbench-20261117/detector.json` |
| 独立源码审查 | 独立只读代理审查本轮源码并结合上述工程/浏览器证据，报告 No findings（Critical/Important/Minor 均 0）；未重复运行检查，其结论限本轮实现 |

44 项浏览器回归包括：2D 日期点击居中与高亮、先选后展开、Home/End、鼠标快速扫 32 格时固定范围与读数变化次数均为 0、预览不移动确认行、模型直达/前进/返回/默认及非法参数、受限角色请求边界、四项 AI 指标与 7/30 日窗口、真实服务日期格式、触屏点按及 pan-y、零调用、首载失败和刷新失败保留旧值。正常桌面/触屏流程 Console error 0、pageerror 0；故障注入产生两条预期 HTTP 503 资源错误，均无未捕获页面异常。

### 21.4 文件与证据

- 修改：`dashboard/page.tsx`、`dashboard/components/dashboard-workbench.tsx`、`dashboard/components/activity-skyline.tsx`、`dashboard/dashboard-workspace.module.css`、`dashboard/dashboard-page-contracts.test.ts`、`ai-settings/page.tsx`、`ai-settings/operations-page-contracts.test.ts`、`src/lib/routes.ts`（上述应用路径相对 `admin-frontend/src/app/(admin)`，routes 位于 `admin-frontend/src/lib`）。
- 新增 Dashboard 文件：`components/dashboard-ai-overview.tsx`、`ai-stat-cards.tsx`、`ai-trend-chart.tsx`、`ai-overview-data.ts`、`ai-overview.module.css`、`ai-overview-data.test.ts`、`ai-overview-components.test.ts`；旧设置页独占的两个展示组件迁出后不保留。
- 文档：本节、`design-system.md` §13、`docs/frontend/ADMIN_UI_RULES.md` v1.24；正式正文继续仅在原始工作区 `docs/` 维护，遵守现有忽略规则，不强制暂存。
- 本轮三张用户附件已通过 `<local-home>/AppData/Local/Temp/` 对应文件读取；初始路径显示为不可读不代表未核对截图。基线复现为日期读数已变化但记录 scrollTop 为 0、选中行 0，见 `/tmp/dashboard-workbench-20261117/baseline.json`。
- 完整截图：`/tmp/dashboard-workbench-20261117/final-workbench-1440.png`、`final-workbench-390.png`、`final-workbench-320.png`；定点截图为同目录的 `final-activity-records.png`、`final-todo.png`。完整截图按独立 main 的实际滚动高度扩高视口取证，已实看，不把普通 fullPage 首屏截图冒充全页面。
- 脚本：同目录 `fixtures.mjs`、`verify.mjs`、`final-confirm.mjs`；最终确认使用本轮临时 3100 生产模式前端，结束后已关闭，原 3000 开发服务保持运行。

### 21.5 未执行与交付状态

**已完成**本轮代码、完整工程检查、合成数据浏览器回归、独立源码审查和文档。浏览器全部使用拦截的合成会话/API 响应，未更改真实数据库，不构成真实后端、独立人工视觉验收或生产验收；视觉效果仍由用户确认。未新增 Dark Mode，未扩大到其他 Admin 页面，未重复探测已说明的 OCR 环境限制。

本轮**未提交、未推送、未合并或部署**；`.impeccable/` 既有诊断证据与原始工作区并行文件保持原样，没有执行清理或删除用户文件。

## 22. 工作台五参考布局与视觉扩展（2026-11-17）

### 22.1 范围与实际变化

用户授权参考五张工作台，不仅调整布局，也吸收其数字层级、低饱和环境层、表面与控件细节。参考附件和逐图采纳见 `design-system.md` §14；共性是单个焦点、主辅分工、疏密节奏与连续视觉，不是新增金融/人事业务或照搬装饰。

实现仍位于 `<workspace>` 的 `codex/admin-ui-refactor`。本轮仅修改 Dashboard 的五个文件：

- `components/dashboard-workbench.tsx`：题库总量首位且为唯一重点指标，两个分析网格合为共享主辅列；顶部辅助说明按片段换行。
- `dashboard-workspace.module.css`：品牌重点表面、连续冷灰环境色、开放待办、共同列线、自然行距、低权重系统状态与触屏控件尺寸。
- `components/dashboard-trend-chart.tsx`：将摘要与图例合并为四个可切换指标按钮，删除重复标签，保留数据与状态切换。
- `components/ai-overview.module.css`：AI 统计/趋势宽屏左右组合，按自身容器宽度切换为上下与三列/两列指标。
- `components/ai-trend-chart.tsx`：缩短趋势说明，不改变查询、指标、周期或键盘/点按处理。

上述路径相对 `admin-frontend/src/app/(admin)/dashboard`。§21 的未提交迁移、日期定位和权限改动继续保留，本轮不重新宣称为新增能力；侧栏、登录页、全局 Token、后端、API、权限与依赖不变。文档仅更新本节、设计系统 §14 和 Admin UI Rules v1.25。

### 22.2 评估、审查与修复

- 独立布局代理只读核对五张参考、既有桌面/手机截图及定位源码，按七项布局维度提出“唯一主指标、统一列线、AI 左右组合”，同时指出待办等高拉伸与重复信息；未编辑或代跑检查。
- 编辑前布局 detector 返回 `[]`；人工/源码评估仍发现原两行 1.85:1 与 1.45:1 列比不统一、AI 区纵向占用大等问题，机械空结果不代表没有视觉问题。
- 第一轮实际浏览器检查通过后，收尾只调整窄屏说明的孤字/断行，并处理独立源码审查指出的一项 Important：摘要变为按钮后，旧 `aria-label` 只读指标名，丢失累计值。已将指标名、周期与累计值/加载状态共同纳入名称，保留 `aria-pressed`；该代理针对修复只读确认 resolved、No findings。
- 初始浏览器脚本的固定比例坐标落入新尺寸的格间隙，未取得选中行而超时；保留失败日志于 `/tmp/dashboard-reference-layout-20261117/pass1-browser.log`。脚本改为从实际 Canvas 绘制像素选择格内点，未为通过测试更改产品的点选逻辑；完成检查结果与失败过程分开记录。

### 22.3 最终验证

| 检查 | 实际结果与证据 |
| --- | --- |
| 最终完整工程检查 | `npm run check` 退出码 0；TypeScript、173 文件/2039 测试、ESLint 0 errors/79 个既有 warnings、33/33 页面生产构建通过；`/tmp/dashboard-reference-layout-20261117/final-check.log` |
| 第一轮批量浏览器检查 | 53 项通过；统一列线、唯一重点指标、摘要图例切换、AI 宽屏左右/窄屏上下、1440/1024/390/320 无横向溢出；`pass1-complete/browser-report.json` |
| 最终生产模式确认 | 21 项通过；摘要名称包含周期/值且键盘可切换、重点表面对比度、3D 日期定位不卷动整页、待办内距/直线分隔、AI 查询互斥、ARIA 关联、四档完整页面、辅助文案边界、200% CSS 缩放与模型深链接；`final/final-confirm.json` |
| 布局机械检查 | 编辑前 `layout-before-detector.json` 与最终 `layout-after-detector.json` 均为 `[]`，前者位于 `/tmp/dashboard-workbench-20261117/`、后者位于本轮证据目录；未循环扫描或生成视觉变体 |
| 独立审查 | 一项 Important 已修复并被原只读审查代理确认 resolved；其确认限源码修复，实际浏览器证据由上述脚本提供 |

53 项回归保留 §21 的日期点击/先选后展开、Home/End、快速扫格的稳定读数、模型前进返回、受限角色、四类 AI 趋势、7/30 日、触屏、零调用和失败保留旧数据等验证。正常流程 Console error/pageerror 均为 0；两条 HTTP 503 资源错误来自主动 AI 故障注入，没有未捕获页面异常。200% 使用 CSS `zoom`，不冒充浏览器工具栏缩放或真实设备验收。

### 22.4 证据与交付状态

本轮证据根目录为 `/tmp/dashboard-reference-layout-20261117/`。最终四档完整截图已实看：

- `final/final-workbench-1440.png`
- `final/final-workbench-1024.png`
- `final/final-workbench-390.png`
- `final/final-workbench-320.png`

其他定点证据为 `final/final-todo.png`、`final/final-activity-records.png`、`final/final-zoom-200.png`；第一轮 AI 左右/窄屏状态见 `pass1-complete/ai-overview.png`、`ai-1024.png`、`ai-390.png`、`ai-320.png`。执行脚本复用 `/tmp/dashboard-workbench-20261117/fixtures.mjs`、`verify.mjs`、`final-confirm.mjs`，通过独立输出目录保存本轮证据，没有覆盖 §21 的既有图片与报告。

**已完成**本轮实现、完整检查、53 项回归、21 项最终确认、布局/源码独立评估与文档；用户视觉验收待确认。所有浏览器数据均为合成拦截响应，未执行真实后端或生产验收，不据此宣称全站 UI 或性能指标达标。原 3000 开发服务保持运行，临时 3100 验证服务已关闭。**未提交、未推送、未合并或部署**，未清理或删除用户数据及诊断证据。

## 23. 工作台色彩、图表面积与 AI 密度修订（2026-11-17）

### 23.1 用户反馈与实际修改

用户否定上一轮孤立蓝卡、年度图缩小及 AI 区臃肿，要求理解五张参考的视觉特征并补充适量有用交互。本轮延续 UI 工作树及此前未提交变更，修订见 `design-system.md` §15、`ADMIN_UI_RULES.md` v1.26；未将 §22 作为当前视觉通过结论。

- 总量卡和已有 AI 六指标使用相同蓝色表面；AI 外层开放，右侧趋势使用白色分析面，六项统计仍共用一个分组。
- 桌面年度 3D 绘图区 196→320px，实际着色包围盒宽从约 304.9→555.8px（1440px、相同合成数据及运行时高度对照）；2D、窄屏各保留独立尺寸。
- AI 保留左右结构，缩减双重间距、重复口径和常驻帮助，保留精确值与月份、自然日、费用估算及无样本语义；桌面区块实测高 386px。
- 增加峰值日定位、AI 分段指示横移/切换描线、待办箭头反馈；AI 预览稳态更新，点击/键盘立即响应，支持减少动画。

本轮源码涉及 Dashboard 内八个文件：`dashboard-workspace.module.css`、`components/dashboard-workbench.tsx`、`activity-skyline.tsx`、`ai-stat-cards.tsx`、`ai-overview.module.css`、`ai-overview-data.ts`、`ai-trend-chart.tsx`、`ai-overview-components.test.ts`（首个为 Dashboard 根，其余组件均在 `components/`）。前轮设置页迁移、路由命名和权限等未提交工作继续保留。

### 23.2 审查与一次收尾修正

- 独立只读布局评估确认实际缩放受 196px 高度约束，指出 AI 64px 双重通道和重复说明，并建议峰值日直接定位。
- 独立源码审查发现两项 Important：刷新清理预览 timer 却未清空索引，导致同日预览不再安排；峰值入口依赖 Canvas engine，context 不可用时无法选择记录。均已按根因修复，原审查代理针对修复确认 resolved/No findings，未将只读确认冒充浏览器验收。
- 单元新增快速预览合并/离开取消/点击覆盖与“新趋势取消待执行预览后再次悬停同日”两项回归；跨 render 保留 refs，实际清理 effect 后更换趋势数据。
- 首轮截图后统一修正窄屏 AI 说明换行和重复 Token 单位，将单位对辅助技术保留；未扩大到其他页面或继续生成视觉变体。

### 23.3 本轮已执行验证

证据根：`/tmp/dashboard-color-rhythm-20261117/`。全部浏览器请求均为合成会话和 API 响应；3100 指本地 production build 运行模式，不是生产服务器。

| 检查 | 结果与证据 |
| --- | --- |
| 定向检查 | 初次 TypeScript 和 4 文件/45 项测试通过；后续新增第二项边界回归后，以完整检查结果为准 |
| 完整工程检查 | `npm run check` 退出码 0；TypeScript、173 文件/2041 测试、ESLint 0 errors/79 条既有 warnings、33/33 页面构建通过；`final-check.log` |
| 首轮批量浏览器 | 60 项通过；1440/1024/390/320 无文档或主内容横向溢出，覆盖实际绘图面积、蓝色表面呼应、AI 密度、峰值定位不滚整页、旧日期联动、权限/查询互斥、模型 URL、AI 四指标及周期、触屏、零值和失败保留数据；`pass1/browser-report.json` |
| 最终本地生产模式确认 | 26 项通过；含峰值键盘触发、Canvas context=null 的降级选择/定位、ARIA/摘要值、减少动画、四档完整截图、200% CSS zoom、模型入口；`final/final-confirm.json` |
| 对比度 | 两处蓝色面采用相同渐变，说明/单位/口径最小约 5.33:1，大数字约 6.50:1；不是全站对比度认证 |
| Impeccable | 首轮完整实现后单次 detector 返回 `[]`，`detector.json`；收尾修复后由完整检查及最终浏览器确认覆盖，未重复扫描 |
| 浏览器错误 | 首轮正常桌面/触屏与最终确认均 Console error 0、pageerror 0；首轮两条 HTTP 503 资源错误为主动 AI 失败注入，未产生未捕获异常 |

### 23.4 证据与交付边界

- 最终完整页面：`final/final-workbench-1440.png`、`final-workbench-1024.png`、`final-workbench-390.png`、`final-workbench-320.png`；按独立 main 实际滚动高度捕获，截图已检查，焦点轮廓属于键盘验证后的可见状态。
- 定点证据：`final/final-canvas-fallback.png`、`final-activity-records.png`、`final-todo.png`、`final-zoom-200.png`；首轮 AI 各宽度截图及外部资料原始 HTML 同目录保留。
- 脚本：本轮目录的 `verify.mjs`、`final-confirm.mjs`，复用 `/tmp/dashboard-workbench-20261117/fixtures.mjs`；不同轮次证据不覆盖。官方交互来源、搜索工具未可用情况与适用范围见设计系统 §15.3。

**已完成**本轮实现、工程检查、两轮有界浏览器检查、独立源码问题闭环和文档。视觉是否达到预期仍由用户判断，未执行真实后端、真实设备或生产验收。保留原 3000 开发服务；本轮临时 3100 服务验收结束后关闭。**未提交、未推送、未合并或部署**，未删除用户、并行工作或诊断数据。`docs/` 仍仅在原始工作区维护并受既有 Git 忽略规则保护，没有强制暂存。

## 24. 工作台高星图表参考、等高与说明精简（2026-11-17）

### 24.1 本轮范围与实现

根据用户最新截图移除两处常驻说明、修复年度活动/题库分布上下边线，优化运营与 AI 趋势。使用 Impeccable Operate/bolder 和 UI/UX Pro Max 针对性图表检索，实际检索并读取 shadcn/ui、ECharts、Tremor 源码，核实星数、许可与维护状态；具体链接及采用点见设计系统 §16、通用规则 v1.27。没有重复执行前轮 OCR 审查。

- 去掉“悬停预览 · 点按定位记录 · 方向键逐日浏览”和 AI 共用的自然日/月统计、预计费用说明段落；六项指标的单项可访问口径和无样本状态保留。
- 仅年度/分布概览同排伸展，treemap 使用可用高度；不缩热力图，不强行拉大待办空白。记录展开时右侧回到自然高度，避免随记录表增长。
- 运营图改为 224px 实际几何，默认强调新增题目及淡面积层、辅助线型区分、真实峰值说明；保留四序列开关、累计 ARIA、键盘与浮层。
- AI 168px 实际图高保留，增加真实日期/数值与周期合计或最高，使用平滑线、克制面积与重点点位，四单位及零样本语义不变。
- 两图共享保相邻极值与缺失分段的纯几何模块，计数轴采用整数零基线，亚秒耗时轴保留小数。鼠标预览合并、触屏即时点按、减少动画和宽度观察生命周期一并核验。

本轮修改既有 Dashboard 文件：`components/activity-skyline.tsx`、`dashboard-trend-chart.tsx`、`ai-stat-cards.tsx`、`ai-trend-chart.tsx`、`ai-overview-data.ts`、`ai-overview.module.css`、`ai-overview-components.test.ts`、`ai-overview-data.test.ts` 及 Dashboard 根 `dashboard-workspace.module.css`；新增 `components/trend-geometry.ts` 与 `trend-geometry.test.ts`。此前 AI 设置迁移及其他未提交文件继续保留，不当作本轮新增删除。

### 24.2 一次批量检查与收尾修复

首次完整检查通过后，第一轮浏览器在完成 41 项检查时发现主图触屏提示立即消失，停止该轮；`pass1/browser-report.json` 如实记录失败，不能当作完整 PASS。实际事件记录确认 `pointerdown(touch) → pointerup(touch) → pointerleave(touch) → click(touch)`，原离开回调立即清除提交的日期。

独立源码审查同样指出该项 Important。修复为离开总是取消待预览计时器，仅鼠标离开清除已展示值，触屏保留点按结果；原审查代理确认 resolved/No findings。源码确认不代替下面的浏览器验证。

同一次收尾还把同排高度约束限制到年度/分布，保持待办自然排列，并调整辅助线透明度及长读数换行；最终截图恢复默认新增题目重点，避免将测试末尾切换出的审计重点状态当作默认视觉。

### 24.3 实际验证

证据根：`/tmp/dashboard-chart-upgrade-20261117/`。浏览器仅连接本地 production build 前端，使用隔离合成会话及 API 拦截响应；未使用真实用户/生产凭据或进行真实后端写操作。

| 检查 | 本轮结果与证据 |
| --- | --- |
| 定向验证 | 首次 TypeScript + 4 文件/48 项测试通过；后续补充整数刻度案例，以最终完整检查为准 |
| 最终完整工程检查 | `npm run check` 退出码 0；TypeScript、174 文件/2052 测试、ESLint 0 errors/79 个既有 warnings、33/33 页面生产构建通过；`final-check.log` |
| 最终批量浏览器 | 53 项通过；五档 1440/1024/390/375/320、2D/3D 上下边线/画布尺寸、AI 等高、四指标/7/30 日、累计名称、关闭全部后重显并适配宽度、键盘/触屏、零调用、权限与查询互斥、失败保留数据、200% CSS zoom；`final/browser-report.json` |
| 桌面几何 | 1440px 下 2D 两面板均 464px，3D 均 648px；1024px 下 2D 均 514px，3D 均 640px。相同视角上下边线一致，Canvas 仍为 172px/320px；原始框数据见最终 JSON |
| 对比度 | 连续蓝色统计面标签、值及单位的最小对比度约 5.33:1；未将局部测量当作全站认证 |
| Impeccable detector | 本轮 UI 源码单次检测输出 `[]`；`detector.json`，未新增忽略或循环扫描 |
| 浏览器错误 | 正常桌面、移动与零值/权限场景 Console error/pageerror 均为 0；一次主动 AI 503 故障注入产生一条预期资源错误，旧数据和失败提示验证通过 |
| 独立源码审查 | 1 项 Important 已修复并由原审查代理确认 resolved；审查限本轮源码，未声称独立浏览器验收 |

### 24.4 证据与交付状态

最终完整截图为 `final/workbench-1440.png`、`workbench-1024.png`、`workbench-390.png`、`workbench-375.png`、`workbench-320.png`；局部截图为 `final/operations-trend.png`、`ai-trend.png`、`activity-2d.png`、`ai-zero.png`。默认/窄屏与两处图表截图已查看。`verify.mjs` 为本轮脚本，`direction.md` 记录原始检索与采用点；没有覆盖此前轮次证据。

**已完成**本轮实现、53 项最终浏览器检查、工程检查、独立源码问题闭环及规范同步。用户视觉确认、真实设备和生产验收**未执行**；CSS zoom 不冒充浏览器工具栏缩放。代码位于 `codex/admin-ui-refactor` UI 工作树，**未提交、未推送、未合并或部署**；没有安装依赖、改动后端/权限、修改侧栏/登录页或删除用户/诊断资料。`docs/` 仅维护原始工作区的现行正文，仍受既有 Git 忽略规则保护。

## 25. 工作台配色、展开过渡与侧栏颜色修订（2026-11-17）

### 25.1 范围与实际修改

用户两张截图均已从对应 WSL `/mnt/c/Users/.../Temp/` 路径成功读取，未把原 Windows 路径读取失败当作本轮截图不可用。第一张显示 AI 右侧明细把左统计拉成长卡，第二张显示年度表格开合与概览分离；本轮修订这两项并按授权优化两处重点色与侧栏颜色。

- 总量深海青与 AI 浅海盐表面形成明度呼应，AI 部分数值保留克制的多色区分；不再使用两个相同的大面积深蓝面。
- 年度/分布和 AI 统计/趋势各自组成连续工作面，明细横跨各自第二行。概览高度与明细分离，记录开合不会拉长左统计或让右分布瞬间缩短。
- 局部共用 `RecordDisclosure` 提供 560/480ms Grid 自然高度开合、快速反向、原生按钮和隐藏语义；2D/3D 高度 700ms 连续变化，旋转提示预留位置。数据、键盘/触屏、峰值选择/定位及减少动画契约保留。
- 侧栏只改为珍珠白/灰绿配色，去掉青蓝环境光、模糊和选中条渐变。保留 72/288px、导航行尺寸、父组交互、搜索/权限、底部用户和单一登出。

修改工作台的 `components/activity-skyline.tsx`、`ai-trend-chart.tsx`、`ai-stat-cards.tsx`、`ai-overview.module.css`、`dashboard-workbench.tsx`、`dashboard-workspace.module.css`，新增 `components/record-disclosure.tsx` 与 `record-disclosure.module.css`；侧栏仅修改 `src/components/layout/navigation.module.css`。没有新增依赖或修改业务 API、后端、登录页、根 Token。前轮所有未提交变更继续保留，不把其已有删除计为本轮删除。

现行规则更新至 `ADMIN_UI_RULES.md` v1.28，具体 Token、参考与设计范围见设计系统 §17。正式文档只在原始工作区维护，仍遵守已有 Git 忽略规则，没有强制暂存。

### 25.2 验证及一次收尾

证据根：`/tmp/dashboard-surface-motion-20261117/`。浏览器连接本地 3100 production build 前端，使用隔离合成会话/API 响应；这里的 production build 不指生产服务器，也不是真实后端/账号验收。

| 检查 | 实际结果与证据 |
| --- | --- |
| 定向工程验证 | TypeScript、工作台与导航共 7 个文件/85 项测试通过 |
| 首轮完整检查 | `check.log` 退出码 0，作为首次实现验证；收尾后以最终完整结果为准 |
| 最终完整检查 | `final-check.log` 退出码 0；TypeScript、174 文件/2052 测试、ESLint 0 errors/79 条既有 warnings、33/33 页面构建通过 |
| 首轮批量浏览器 | 54 项已通过，因脚本误用移动菜单可访问名称“打开导航”超时而停止；产品实际名称是“打开后台导航”。`pass1/browser-report.json` 如实为 FAIL，不标完整通过 |
| 一次收尾 | 改正测试选择器、为表格焦点轮廓保留上方空间、移除窄屏多余 overflow 裁切及无消费者的 hint 样式；没有继续生成设计变体 |
| 最终批量浏览器 | `final/browser-report.json` 为 PASS，共 58 项；覆盖 1440/1024/390/320、2D/3D 画布与概览对齐、两组独立明细、帧采样、快速反向、峰值/先选后开、AI 7/30 日、权限门禁、触屏和零样本、侧栏展开/收起及移动 Escape |
| 实际连续性 | 年度记录实测 0↔260px，AI 明细 0↔300px；开合有多组实际中间高度，快速开→关→开从当前进度接续；2D→3D 画布 172→320px 有 29 个不同采样高度。原始采样在最终 JSON；这不是所有设备的帧率保证 |
| 对齐与尺寸 | 1440 下年度/分布概览 2D 均 472px、3D 均 620px；1024 下分别 514/612px。画布桌面 172/320px、窄屏 124/220px 保留；开明细不影响同排概览高度 |
| 局部文字对比度 | 总量表面最小约 5.59:1、AI 浅色表面约 5.05:1；只覆盖本轮重点文本，不是全站合规认证 |
| 可见侧栏文字补测 | `final/navigation-contrast.json` 为 PASS：实际可见的工作台选中行约 6.45:1、未选中角色管理父标签约 5.29:1，均非隐藏子链接；Console/pageerror 0 |
| Impeccable detector | 单次扫描输出 `[]`，`detector.json`；未添加忽略规则或循环扫描 |
| 独立源码审查 | Boole 只读审查为 No findings；记录见 `review.md`。未运行浏览器，不把该结论当作独立浏览器 QA |
| 浏览器错误 | 最终正常桌面、移动、零调用与权限场景 Console error 0、pageerror 0 |

### 25.3 截图及状态

最终完整截图：`final/workbench-1440.png`、`workbench-1024.png`、`workbench-390.png`、`workbench-320.png`；局部为 `annual-expanded.png`、`ai-expanded.png`、`sidebar-expanded.png`。完整页面按独立 `main` 的实际滚动高度捕获，桌面/手机和两种展开形态已查看。

首张移动零样本局部截图受独立 `main` 滚动与截图裁切影响，上方不是完整模块；不把该图作为产品缺陷或完整视觉证据。`capture-confirm.mjs` 扩大视口后成功保存并实看 `mobile-ai-zero-expanded-corrected.png`（移动端 Console/pageerror 0），随后桌面补测因脚本在导航挂载前移入鼠标而超时，该报告如实保留 FAIL。改为 `navigation-contrast.mjs` 先等待侧栏挂载，再测量实际可见的未选中父标签文字，结果 PASS；没有再次修改产品或重跑全部工程门禁。原图与两次原始报告继续保留，不以补充脚本的结果覆盖失败记录。

**已完成**本轮实现、工程检查、最终 58 项浏览器检查、独立源码审查与规范同步。用户视觉确认、真实后端、真实设备、Firefox/Safari 和生产验收**未执行**。浏览器验证覆盖本地 Chromium，不把 CSS 方案的文档可用性说明当作跨浏览器实测通过。

代码继续位于 `<workspace>` 的 `codex/admin-ui-refactor`，**未提交、未推送、未合并或部署**；原 3000 开发服务保留，本轮临时 3100 验收服务已关闭。没有清理用户文件、证据、旧未提交内容或原始工作区无关文件。

## 26. 蓝灰磨砂玻璃、独立模块与记录弹窗（2026-11-17）

### 26.1 本轮实现

用户本轮两张截图与此前五张认可的工作台参考图均已通过 `/mnt/c/Users/.../Temp/` 对应路径读取。按最新反馈撤换上一轮灰绿色：总量卡回到深雾蓝、AI 汇总为冰蓝银白，主图/年度/分布/AI 趋势采用半透明浅面、背景模糊与细高光；侧栏改银白蓝灰，结构和交互时序保留。此为 Web 磨砂玻璃近似，不称 Apple 原生 Liquid Glass 或真实折射。

年度活动/题库分布、AI 六项汇总/调用趋势各恢复为两个独立模块，宽屏间距 20–24px 并齐边，窄屏上下排列。六项数据依然共享一个汇总容器，不新增六张嵌套卡片；待办保留开放列表。年度画布尺寸及 2D/3D 连续高度过渡保留。

`RecordDisclosure` 改为工作台局部 `RecordDialog`，复用现有共享 Dialog/Radix；记录通过 body Portal 遮罩弹窗展示，主页不再因展开记录改变高度。表格保留局部滚动、sticky 表头、日期选择和必要横向滚动。先选日期后打开、峰值直接打开、Canvas 不可用降级均保持可用；普通入口/峰值入口分别恢复自身焦点。Portal 显式传入 Admin 内容主题和工作台局部 Token，锁定独立 main 时按实际滚动条宽度决定是否预留 gutter。

本轮修改：工作台 `components/activity-skyline.tsx`、`ai-trend-chart.tsx`、`ai-overview.module.css`、`dashboard-workbench.tsx`、`dashboard-workspace.module.css`；将上一轮尚未提交的 `record-disclosure.tsx/.module.css` 重命名为 `record-dialog.tsx/.module.css`；导航只修改 `src/components/layout/navigation.module.css`。没有新依赖、API/后端/权限改动，也没有修改登录页、根 Token 或其他业务页面。前轮未提交变更和已有删除继续保留，不把它们算作本轮新增范围。

现行规则为 `ADMIN_UI_RULES.md` v1.29 与 `design-system.md` §18；§17 及迁移报告 §25 明确保留为历史。正式 docs 只在原始工作区维护，未绕过既有 Git 忽略规则。

### 26.2 检索与实际验证

证据根：`/tmp/dashboard-glass-dialog-20261117/`。本轮在线核对 Apple Materials/Liquid Glass、MDN backdrop-filter 与 Radix Dialog；Firecrawl CLI 不可用，使用 Node HTTPS 读取官方页面及 Apple documentation JSON，原始路径404与正确路径200均在方向记录中说明。没有重复检索无关 OCR 或把旧轮次 PASS 作为新结果。

| 检查 | 本轮实际结果 |
| --- | --- |
| 首轮工程检查 | `check.log` 退出码 0，作为首轮基线；行为修正后以最终日志为准 |
| 最终完整工程检查 | `final-check.log` 退出码 0；TypeScript、174 文件/2052 测试、ESLint 0 errors/79 既有 warnings、33/33 页面生产构建通过 |
| 最后 CSS 调整后构建 | 主卡高光端点收紧后执行 `npm run build`，`final-build.log` 退出码 0、33/33 页面通过；未无故重复全部测试 |
| 最终浏览器回归 | `verified/browser-report.json` 为 PASS，59 项；1440/1024/390/320、独立模块齐边、玻璃实际计算样式、两种记录弹窗、键盘正反圈定/Escape/关闭/遮罩、触屏/零调用、权限门禁、日期/峰值/Canvas 降级、减少动画/透明度和 forced-colors |
| 不拉伸/不跳位 | 1440px 合成场景打开年度记录前后 main：scrollTop 866、scrollHeight 2177、clientWidth 1361，三项保持相同；AI 明细同样不改变主页面高度或汇总卡高度 |
| 局部文字对比度 | 总量约 4.80:1、AI 汇总约 4.70:1；按实际半透明渐变端点与本轮画布范围合成测量，不冒充全站认证 |
| 入口动画 | 记录弹窗实测沿用共享 180ms 动画；开/关无文档流高度变化，减少动画时为 none |
| 模糊能力回退 | 隔离页面删除仅含 backdrop-filter 的 CSSSupportsRule 后实色基底仍可读；另以 CDP 真正启用减少透明度媒体分支。删除 CSS 分支是降级模拟，不是旧浏览器实际执行 |
| 浏览器错误 | 最终正常桌面、移动/零调用、权限、透明度回退与 Canvas 降级场景 Console error 0、pageerror 0 |
| 独立源码审查 | Boole 只读审查返回 No findings，`review.md`；不替代浏览器或用户视觉验收 |
| Impeccable layout detector | 正确 UI 工作树下输出 `[]`，`layout-detector.json`；最初在原始工作区运行的缺路径警告原样保留，不作为有效扫描结果 |
| 差异检查 | `git diff --check` 通过；仅保留已授权文件及前轮工作，无提交/推送/部署 |

### 26.3 失败证据与修正

首轮脚本用语义角色查询已经被模态隔离的背景按钮，读取其属性时超时；改为稳定 DOM 定位背景触发器。第二轮实际发现 overlay scrollbar 场景无条件设置 `scrollbar-gutter: stable` 额外缩窄 main 6px，已改为仅在真实滚动条占位时预留，最终几何对照通过。

主卡高光端点对比度初算不足，收紧为 `#456789f2`；一次浏览器连接的构建早于该 CSS 调整，旧结果仍为 FAIL，重建后通过。另两次脚本分别在 Radix 延后恢复焦点之前立刻断言、误用“退出登录”而非产品实际可访问名称“登出”，已按实际生命周期/名称修正并保留原报告。`pass1/`、`pass2/`、`final/`、`accepted/`、`confirmation/` 中失败报告不改写成 PASS；最终证据以 `verified/` 为准。没有因脚本错误改变导航行为或放宽验收要求。

最终截图为 `verified/workbench-1440.png`、`workbench-1024.png`、`workbench-390.png`、`workbench-320.png`，以及 `annual-records.png`、`ai-records.png`、`mobile-records.png`、`sidebar.png`。完整截图按独立 main 的实际滚动高度捕获；桌面/窄屏、两种明细与移动记录已查看。

**已完成**本轮实现、工程检查、59 项浏览器回归、独立源码审查与正式规范同步。用户视觉确认、真实设备、Safari/Firefox、真实后端和生产验收**未执行**；本轮使用本地 production build、隔离合成会话和 API 拦截，不能作为生产数据验收。代码继续位于 `codex/admin-ui-refactor` UI 工作树，**未提交、未推送、未合并或部署**。旧证据、用户文件、原始工作区无关变更均保留。


## 27. 冰蓝连续玻璃工作面、开放分布与冻结区域（2026-11-17）

### 27.1 实际范围

用户要求继续优化工作台，冻结侧栏与 3D 热力图，保留 Apple 风格玻璃与冰蓝色系，减少卡片堆叠。按既有实现做局部优化：顶部四指标/运营图/待办合为一个连续磨砂面，AI 六指标/趋势合为一个连续磨砂面，分布模块取消外卡片并以冰蓝明度区分科目/难度。总量由独立深色卡改为大字号雾蓝数字；待办保留原入口与语义提示，系统区继续开放布局。

本轮仅修改四个源码文件，均位于 `admin-frontend/src/app/(admin)/dashboard/`：

- `components/dashboard-workbench.tsx`：新增承载现有 KPI 和运营/待办行的容器，无请求或业务事件变更。
- `dashboard-workspace.module.css`：连续表面、局部文字与间距、开放分布及特殊媒体模式回退；年度 activity/skyline 样式与基线一致。
- `components/ai-overview.module.css`：统一 AI 表面、响应式指标网格和窄屏长数字字号。
- `components/question-distribution.tsx`：仅科目/难度的五色冰蓝数组；审核语义色与数据逻辑不变。

侧栏、活动组件、数据模型及 `dashboard/page.tsx` 哈希未变化；主辅列与年度 Canvas 宽高、模糊材质和交互保持原版。文档同步 `ADMIN_UI_RULES.md` v1.30、设计系统 §19 与本节。

### 27.2 实测与证据

本轮证据根为 `/tmp/dashboard-ice-glass-20261117/`。浏览器使用本地 Chromium、隔离合成会话与 API 拦截；最终响应式截图和主要验收连接 `127.0.0.1:3100` 的本地生产构建，未连接生产服务器或使用真实账号。

| 检查 | 实际结果 |
| --- | --- |
| 完整工程检查 | `check.log` 退出码 0：TypeScript、174 文件/2052 项测试、ESLint 0 errors/79 既有 warnings、33/33 页面构建通过 |
| 最后 CSS 修正后构建 | `final-build.log`：33/33 页面通过；不重复运行无关测试 |
| 最终浏览器检查 | `final/browser-report.json` PASS，58 项；1440/1024/390/320、无横向溢出、连续表面与去嵌套卡、响应式指标、精确 Token 不断行、7/30 日/图例/AI 四指标、审核分布、2D/3D、触屏、零样本、权限与失败态 |
| 弹窗与滚动 | 年度/AI 记录的焦点正反圈定、Escape 与返回原入口通过；打开前后 main 的宽度、总高度、scrollTop 一致 |
| 特殊媒体与材质回退 | 减少透明度关闭模糊，forced-colors 保留工作面和分布块边界；隔离移除 backdrop-filter 支持分支后实色底仍存在；不等于真实旧浏览器验收 |
| 局部文本对比度 | 新顶部工作面最低约 4.85:1，AI 工作面约 4.74:1；按实际文字色、渐变端点与保守背景区间合成计算，不冒充全站认证 |
| 正常浏览器错误 | Console error / pageerror 均为 0；503 合成失败场景的预期网络错误单独记录 |
| 冻结范围 | `final/scope-check.json`：侧栏、年度活动/模型、页面查询源码哈希一致，年度相关样式序列一致；1440 年度卡材质与原尺寸一致，3D/2D 画布仍为 320/172px，触屏 2D 为 124px |
| 独立审查 | Einstein 只读比较本轮基线返回 No findings；59 项 activity/skyline 样式声明保持。未将该审查冒充其他模型、浏览器或真实设备验收 |
| Impeccable detector | `detector.json` 为 `[]`；仅执行一次，后续窄屏/对比度修正后未循环扫描 |
| 差异检查 | `git diff --check` 通过，前轮修改/删除及无关未跟踪文件继续保留 |

完整截图为 `final/workbench-1440.png`、`workbench-1024.png`、`workbench-390.png`、`workbench-320.png`；定点截图为 `ai-320.png`、`skyline-3d.png`、`annual-records.png`、`ai-records.png`，最终桌面/窄屏及两种弹窗均已实际查看。截图根据独立 main 的 scrollHeight 扩高视口取得完整内容，另存 `workbench-preview.png` 作为普通首屏。

### 27.3 修正与验收边界

首轮 320px 截图发现长 Token 数字折行，一次批量修正为窄屏 20px，同时加深新表面内辅助文字并取消小字号警告色，最终单行与对比度通过。

验收脚本曾因使用过期样式类定位器在截图前失败，修正为现有语义/DOM 定位；初始基线脚本还修正了合成跨域响应 origin 和包含说明的 3D 按钮名称。最终失败态断言早于 React Query 重试结束，保留 `final/browser-report-initial.json` 的 FAIL 后，仅等待现有重试并复验错误分支；补验最终也在 3100 构建产物上完成，未改产品重试逻辑。`verify.cjs` 与 `finalize-error-state.cjs` 保留在本轮证据目录。旧失败证据没有改写为成功。

交接文档所列 `postgraduate-ai-ui-refactor` 工作树和 `/tmp/dashboard-glass-dialog-20261117/` 在本环境实际不存在；本轮在包含最新未提交实现的 `<workspace>` 上增量编辑，并将任务前副本与保护哈希保存至本轮 `baseline/`。不将先前交接的测试/截图结果作为本轮执行证据。

本轮未提交、未推送、未合并或部署。真实后端/真实统计、Safari/Firefox、真实设备与用户视觉确认未执行；本地 3000 开发服务保留供后续查看，临时 3100 验收进程在取证后关闭，截图和其他证据保留。

## 28. 基线提交与工作台细化（2026-11-17）

用户要求先提交上一轮，再使用 Impeccable 与 Unslop 优化。已在 `codex/admin-dashboard-glass-polish` 完成本地提交 `2dc78889b0b42f45a8c09d360ead87e402503cc8`，消息为 `feat(admin-ui): 整合工作台分析与冰蓝玻璃工作面`。显式暂存了构成完整工作台的 24 个相关文件，包括此前尚未提交的 AI 迁移、图表与记录弹窗依赖；作者/提交者保留 `lmh`，无 AI attribution，未推送或部署。路径及身份记录在本轮 `submitted-paths.json` 和 `commit.txt`。

本轮轻度细化只修改三处源码：`dashboard-workbench.tsx` 去除四项 KPI 的装饰图标、多余容器并精简待办说明；`dashboard-workspace.module.css` 复用上下两排的主辅网格和内容缩进，统一运营/分布控件尺寸；`ai-overview.module.css` 收齐桌面/平板内边距和分段控件。保留冰蓝材质、背景、数字层级和全部业务行为；未新增卡片、边框、阴影或依赖。现行规范同步为 `ADMIN_UI_RULES.md` v1.32、设计系统 §20。

证据根为 `/tmp/dashboard-impeccable-unslop-20261117/`。浏览器使用本地 Chromium、3100 端口的生产构建、隔离合成会话与 API 响应，不代表真实账号或真实数据验收。

| 检查 | 本轮实际结果 |
| --- | --- |
| 完整工程门禁 | `check.log` 退出码 0；TypeScript、174 文件/2052 项测试、ESLint 0 errors/79 既有 warnings、33/33 页面构建通过 |
| 最后纯 CSS 修正 | `final-build.log` 退出码 0，33/33 页面再次构建通过；未重复无关测试 |
| 浏览器收尾确认 | `final/browser-report.json` PASS，70 项；1440/1024/390/320 无横向溢出、上下内容对齐、KPI 无重复图标、相关鼠标控件均为 36px、触屏按钮至少 44px 高；保留周期/维度/指标切换与精确 Token 数值 |
| 交互与回退 | 年度 2D/3D、年度/AI 记录表及焦点圈定/Escape/返回、主区几何与滚动位置、零样本、权限请求门禁、错误态、减少透明度、forced-colors、无模糊回退通过 |
| 对比度与错误 | 两层新表面小字最低约 4.85:1、4.74:1；正常场景 console error/pageerror 均为 0；合成 503 的预期网络错误单列 |
| 冻结范围 | `scope-check.json` PASS：侧栏样式、年度组件/模型与页面查询哈希一致；拆分逗号选择器后，47 条年度相关选择器及其上下文/声明保持一致；1440 年度卡宽高和材质与基线相同，3D/2D 画布仍为 320/172px，触屏 2D 为 124px |
| Impeccable 检测 | 只对三处目标执行一次文本模式扫描，退出码 0、stdout/stderr 均为空，表示无主级发现；见 `detector-result.json`。最终平板 padding 修正后未循环扫描 |
| 差异 | 本轮三处源码的 `git diff --check` 通过；正式 docs 沿用既有忽略规则，不强制暂存 |

首轮检查发现 1024px 下 AI 表面的内容线相差 4px，增加 ≤1080px 的 20px 缩进分支后通过。脚本最初将 AI 图表的 `role="group"` 误计为控件，已将定位限制到 controls 容器并断言两个按钮组。首轮 FAIL 与当时截图、脚本保留在 `inspection/`，最终结果以 `final/` 为准；没有为脚本误判改变产品语义。

基线、最终完整四档截图及两处记录弹窗均保留；收尾已查看 1024px 修正结果。来源按 Impeccable Operate/polish 和 [Unslop](https://heydamir.design/unslop)（[@heydamir](https://x.com/heydamir)，CC BY 4.0）适配既有界面，用户的玻璃/冰蓝与冻结区域要求优先。

上一轮已提交，本轮三处源码细化继续保留为未提交改动，未推送、合并或部署。同期出现的 `backend/requirements-ocr.txt`、`run.sh` 和原有未跟踪辅助文件/日志不属于本轮，均保留。真实后端/生产、Safari/Firefox、真实设备与用户视觉确认未执行；3000 开发服务保留，临时 3100 验收服务取证后关闭。


## 29. 移除估价、真实模型名称与通透玻璃修订（2026-11-17）

### 29.1 本轮范围

按用户截图与追加要求，在上一轮三文件细化之上去掉 AI 预计费用及后端固定的输入/输出比例与单价公式，新增 `model_name`：按汇总窗口合并 `AiGenerationLog` 与 `AiChat` 后选调用次数最多的名称。同次数按名称排序；无记录和 `openai-compatible` 历史占位符显示未知，不从当前默认配置猜历史。原统计时间口径不变，无数据库迁移。

Token 汇总改 K/M/B、最多两位小数；精确值保留在悬停标题、读屏完整文本与原记录表。模型名与官网图标同列，320px 模型文字使用 16px/22px 以减少不自然断词。DeepSeek、Qwen、GLM、Kimi、GPT、Claude、Gemini 的原始官网资产下载到 `public/model-icons/`，共享映射供工作台和模型设置使用。现有 Kimi/GPT 候选保留 Provider 标识，补齐 Claude/Gemini 预设；Claude 明确为兼容网关接入，未新增原生 Messages 协议、写入数据库或调用真实模型。来源与哈希正文见设计系统 §21。

运营与 AI 工作面取消有色渐变，使用透明白 `#ffffff6b`、24px blur 和 110% 饱和度；底层只保留淡冰蓝纵向明度，移除 radial 蓝色涂抹。待办同排拉伸到趋势区高度，列表弹性分配留白，底部说明齐底；不添加卡片或虚构指标。侧栏、年度 2D/3D 的源码、相关材质/尺寸/交互及页面查询不变。同步现行 `ADMIN_UI_RULES.md` v1.33、Admin API v2.10、设计系统 §21 和本节。

后端新增隔离 SQLite 汇总回归并纳入 CI 的固定测试清单，覆盖两类调用、窗口/上海日期边界、同次排序、协议占位符和无调用；OpenAPI 合约覆盖两条统计入口，并确认 `model_name` 存在、`estimated_cost` 已移除。前端覆盖紧凑 Token、精确读屏文本、模型缺失与品牌匹配，不使用真实账号、用户库或模型凭据。

### 29.2 实际检查

证据根：`/tmp/dashboard-clear-glass-model-20261117`。浏览器连接本地 `127.0.0.1:3100` 的生产构建，使用隔离合成会话与拦截的 API 响应，结果不能替代真实后端或生产验收。

| 检查 | 实际结果 |
| --- | --- |
| 前端完整门禁 | `verified-check.log` 退出码 0：TypeScript、174 文件/2082 项测试、ESLint 0 errors/79 既有 warnings、33/33 页面构建通过 |
| 收尾可访问性/字号修正后 | `accessibility-final-check.log` 退出码 0：TypeScript、受影响文件 ESLint、2 文件/49 项相关测试、33/33 构建通过；未无意义重跑全量测试 |
| 后端 | `compileall -q app`、应用级 Ruff 与修改文件严格 Ruff 通过；`backend-test.log` 的隔离汇总与 OpenAPI 回归 13 项通过 |
| 工作台浏览器 | `final/browser-report.json` PASS，96 项；1440/1024/390/320 无横向溢出、同排待办齐底、表面无涂抹渐变、Token/模型/图标、周期/维度/四指标切换、年度 2D/3D、记录弹窗焦点/几何/滚动、触屏、零样本、权限及失败态 |
| 候选模型 | `final/candidate-report.json` PASS，16 项；Kimi/GPT/Claude/Gemini 候选、稳定 Provider、官网下载图标、Claude 兼容网关文案、无配置写请求、无模型调用及无页面异常 |
| 收尾可访问树与截图 | `final/accessibility-report.json` PASS，13 项；四档可访问树均读到 `1,248,620 Token`、隐藏紧凑值避免重复，模型名不溢出且样例最多两行，页面无异常 |
| 对比度 | 按透明白与保守背景合成计算，新运营表面小字最低约 5.15:1，AI 表面约 5.04:1；不冒充全站认证 |
| 冻结与来源 | `scope-check.json` PASS：导航 CSS、年度组件/模型、页面查询哈希不变，59 个年度选择器及其上下文/声明一致；`asset-verification.json` 确认七个文件与官网原始下载哈希一致 |
| 独立源码审查 | Einstein 报告一处普通 span `aria-label` 的读屏风险，已改为 `aria-hidden` 紧凑值 + `sr-only` 完整值；复查 Resolved / No findings。为独立 Agent 源码审查，不冒充不同底层模型或真实设备检查，见 `review.md` |
| Impeccable / 差异 | 有界扫描一次，`detector.json` 为 `[]`；`git diff --check` 通过 |

初次新增 ProviderIcon 的函数返回式组件触发 `react-hooks/static-components` 一条 error；改为直接引用模块级静态映射后完整门禁通过。原失败日志 `final-check.log` 保留，没有改写为 PASS。工作台 96 项和候选 16 项通过后，仅修正读屏文本与窄屏模型字号，再做受影响工程检查及 13 项浏览器确认。首轮截图和报告保留在 `inspection/`，收尾截图位于 `final/`；不循环生成视觉变体。

最终完整截图为 `final/workbench-1440.png`、`workbench-1024.png`、`workbench-390.png`、`workbench-320.png`；局部图包括 `ai-320.png`、`model-candidates.png`、两处记录弹窗与 `skyline-3d.png`。桌面、平板、窄屏 AI 与候选抽屉均已实际查看。

### 29.3 交付边界

上一版提交 `2dc78889` 已完成；本轮及其前一轮三文件细化仍为未提交改动，无推送、合并或部署。同期用户/并行任务的 `backend/requirements-ocr.txt`、`run.sh`、`backend/service_compatibility.py` 和 `error_log.txt` 保留，未吸收。正式 docs 沿用既有忽略规则，不强制暂存；旧截图、诊断和用户数据均保留。

真实后端/生产统计、真实模型连接、Safari/Firefox、真实设备和用户视觉确认未执行。3000 开发服务保留；临时 3100 验收服务取证后关闭。没有读取真实模型配置凭据或执行生产操作。
