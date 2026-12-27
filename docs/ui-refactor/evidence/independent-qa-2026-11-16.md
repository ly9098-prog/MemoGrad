报告已写入 `/tmp/independent-final-qa-8702a497.md`，内容如下：

# 独立最终 QA 复核报告 — codex/admin-ui-refactor @ 8702a497

- 复核角色：独立只读 QA（非本分支实现者）
- 工作区：`<workspace>`
- 复核时间：2026-11-16（Asia/Shanghai）
- 依据：`<workspace>/prompts/tasks/current_task.md`、`<workspace>/docs/ui-refactor/migration-report.md`
- 约束遵守：未改源码、未提交、未 push、未部署、未删除文件；仅生成 `.next` 构建产物；工作区结束时保持干净。

## 0. 最终结论

| 维度 | 结论 | 说明 |
| --- | --- | --- |
| 分支代码与构建 | **PASS** | `npm run check` 退出码 0；168 个测试文件 / 1974 项测试通过；TypeScript、ESLint（0 error / 133 warning）、33 路由 Production Build 全部通过；工作区干净。 |
| 范围合规 | **PASS（附 2 项基线确认条件）** | 计划内提交未见后端、API client、认证、路由注册表、CI/部署配置改动；但 `main...HEAD` 相对 `main` 包含登录页与侧栏重写、3 个运行时依赖，属于“计划基线之前”的提交，任务文档未记录基线 commit，需所有者书面确认。 |
| 生产运行时验收 | **BLOCKED / 未覆盖** | `:3000`、`:8000` 均不可达；按要求未为运行时验收强行启动长期服务。浏览器交互、真实登录态、真实数据写操作、生产日志与部署均未在本轮验证。 |
| 是否足以独立 QA 签收 | **仅足以签收“分支代码 + 构建”** | 不足以签收任务整体：缺少本 HEAD 的浏览器/焦点/主题运行时证据、生产管理员登录后的验收、真实数据写操作，以及基线确认。 |

## 1. 实际执行的命令与关键结果

| # | 命令 | 结果 |
| --- | --- | --- |
| 1 | `git status --short` | 空输出（复核开始时工作区干净） |
| 2 | `git rev-parse HEAD` / `origin/codex/admin-ui-refactor` | 两者均为 `8702a497ddc170cb2d68ec7b7da0b37387fc11f2` |
| 3 | `git log --oneline main..HEAD` | 11 个提交：`8702a497`、`4c0391f5`、`ba371e86`、`5e9b195b`、`de42025f`、`d1ec5a96`、`2c93579a`、`013b10e7`、`42770e40`、`9656f5b1`、`abdb5bb3` |
| 4 | `git diff --shortstat main...HEAD` / `--name-only` | 195 files changed, 9507 insertions(+), 7841 deletions(-) |
| 5 | `git diff --name-only main...HEAD -- ':!admin-frontend'` | 仅 `.gitignore`（新增 `.playwright-cli/`） |
| 6 | `git diff --check main...HEAD` | 退出码 0，无空白/补丁格式问题 |
| 7 | `git diff --name-only` 过滤 API/auth/routes/config/部署目录 | 无 `src/lib/api/client*`、`src/lib/auth/*`、`src/lib/routes*`、middleware、`next.config*`、tsconfig、eslint/vitest 配置、Docker/部署/env/backend/miniprogram 改动 |
| 8 | `curl 127.0.0.1:3000` / `:8000/health` | 均不可达（HTTP code `000`）；未启动服务 |
| 9 | `npm run check`（admin-frontend，`timeout 900`，日志 `/tmp/qa-check-8702a497.log`） | **退出码 0**；总耗时 **63.99 s**，峰值 RSS 约 **1.03 GiB**（未超 12 分钟，未 OOM） |
| 10 | 测试汇总（日志内） | `Test Files 168 passed (168)` / `Tests 1974 passed (1974)`；Vitest 15.34 s |
| 11 | Lint 汇总 | `✖ 133 problems (0 errors, 133 warnings)`；提示均落在既有 warning 基线 |
| 12 | Build 汇总 | Next.js 16.4.6（Turbopack）；`✓ Compiled successfully in 2.2s`；TypeScript 5.6 s；`Generating static pages (33/33)`；共 33 条路由（31 static / 2 dynamic：`/exams/[id]`、`/formulas/[id]`） |
| 13 | 构建后 `git status --short` | 空输出，构建未改写任何受版本控制文件 |

补充事实（可追溯性）：复核过程中 `main` 分支被外部推进（`b30dfcc0` → `ca42190b`，2026-11-16 01:20），但 `git merge-base main HEAD` 始终为 `0a6024536748ab60f4736d7f3fd4977e775b217f`，且 `0a602453..main` 未改动 `admin-frontend`，因此上述 195 files / 9507+ / 7841- 的比对结果不受影响。

## 2. 范围审计结论

### 2.1 结论

- 195 个变更文件全部在 `admin-frontend/` 内，另加根 `.gitignore`；**未发现后端、小程序、API client、认证 store、路由注册表、middleware、CI、部署配置、数据库迁移或环境文件改动**。
- 业务查询、API 路径、查询键、URL 同步、分页/选择/导出/审核/删除等主流程代码在计划内提交中未见实质改写；逐项 grep 仅发现展示层 className 替换、状态/主题适配和一处 Dashboard 权限门禁。
- 以下 4 类改动超出任务“默认不改”的范围或需要基线确认，已在 §3 列为 P2/P3。

### 2.2 计划内提交（`de42025f..8702a497`）

- 主要改动是共享 UI/主题、Portal 主题作用域、焦点/Escape 收敛、页面结构收敛与测试补充；未改 API、认证、RBAC 规则、路由和数据流。
- `/dashboard` 仍保留 6 个查询（overview、daily、questions-stats、ready-health、ai-stats、task-diagnostics）、查询键、`staleTime` 与刷新防重；`task-diagnostics` 增加 `system:read` 门禁（见 P3-2）。
- `/questions` 保留筛选、URL 同步、分页、选择、导出、详情/编辑/版本/删除入口；列表仅从“逐卡”改为连续行，题干摘要由 2 行收紧为 1 行。
- `/exams` 删除 mutation 与删除后详情查询未改（对应已知 404，见 §5）。
- `/imports/maintenance` 的 `GET /imports/pipelines` 调用未改（对应已知 404，见 §5）。

### 2.3 计划基线之前的提交（`abdb5bb3..d1ec5a96`，相对 `main` 仍属本分支）

| 事项 | 证据 | 判断 |
| --- | --- | --- |
| 新增运行时依赖 3 个 | `package.json`：`@radix-ui/react-dialog@1.3.1`、`class-variance-authority@0.7.1`、`tailwind-merge@3.7.0`；`package-lock.json` 仅新增 26 个包条目，无删除/升级；新增 `components.json`；`cn` 改为 `twMerge(clsx(...))`；提交 `abdb5bb3` | 任务 §7“默认不改依赖清单”，但迁移记录 §1 明确登记为 P1 “shadcn/ui 最小接入”，且为**加法**、无核心栈升级。属于已记录的范围扩展，需批准记录（P3-1） |
| 登录页视觉重写 | `d1ec5a96`：`page.tsx` 621→145 行，新增 `login.module.css` 623 行、`login-effects.test.ts` 87 行；新增鼠标倾斜交互 | 任务 §1 要求“登录页保持当前实现，本轮不调整配色/玻璃质感/倾斜交互”。`main` 上仍是 621 行旧实现、无倾斜。任务文档 mtime 为 2026-11-16 01:12（晚于 HEAD 01:09）且措辞引用了“倾斜交互”，**很可能**把该重写视为基线；但仓库内没有基线 commit 记录，需所有者确认（P2-1） |
| 侧栏重写与悬停展开 | `main` 侧栏 296 行、无收起态；HEAD 366 行 + `navigation.module.css` 385 行；桌面默认 72px 图标栏，悬停/聚焦展开到 288px（`navigation.module.css:337-360`，`admin-shell.tsx:79,101,127`），提交 `42770e40`、`013b10e7`、`2c93579a` | 任务 §1“冻结现有侧栏（品牌、宽度、展开收起、父子菜单、权限过滤、搜索、底部用户区、退出、移动导航）”。功能项均已保留（品牌、搜索、分组、权限过滤、底部用户+登出、mobile variant），但“宽度/展开收起”行为相对 `main` 已改变。同上需基线确认（P2-1/P2-2） |
| 全局 Topbar 删除 | `topbar.tsx` 整文件删除；用户/角色/登出迁移到侧栏 footer；页面标题由各页 header 承担 | 任务 §1“不新增全局顶栏”不禁止删除；功能未见丢失（登出仍在侧栏 footer）。属于 shell 结构调整，可在范围内容忍 |
| `admin-frontend/AGENTS.md` | +6/-2，内容说明该块由 `next dev` 生成/回写 | 工具生成物随提交，非业务改动（P3 备注） |

## 3. 发现的问题

### P0

无。

### P1

无（未发现会导致构建失败、数据破坏、权限绕过或主流程不可用的代码缺陷）。

### P2

**P2-1 基线不可机读确认：登录页与侧栏相对 `main` 被重写，需所有者确认冻结基线**
- 证据：`main..HEAD` 含 `d1ec5a96`（登录页 621→145 行 + 623 行 CSS + 倾斜交互）与 `42770e40/013b10e7/2c93579a`（侧栏 296→366 行 + 385 行 CSS + 72↔288px 悬停展开）。
- 任务 §1 明文冻结侧栏与登录页；若以 `main` 为验收基线，这两项属于明确越界，应判 FAIL。
- 迁移记录 §14.4 称这些提交“来自本计划开始前”，任务文档时间戳（01:12）也晚于 HEAD（01:09），支持“基线已包含”的解释；但仓库内没有记录基线 commit/tag，无法自动证明。
- 影响：签收范围与回滚边界不清；合并 `main` 后这些视觉改动会一并进入主线。

**P2-2 侧栏悬停展开导致主内容 216px 布局重排（需运行时确认）**
- 证据：`navigation.module.css` 桌面 `grid-template-columns: 72px` → `data-navigation-expanded` 时 `288px`，过渡 480ms；`admin-shell.tsx` 在 `pointerenter`/`focus` 时展开。
- 鼠标经过侧栏时整个主工作区横向重排；在 1024–1280 宽度下表格、图表和浮层定位可能跟随抖动。该交互若为已批准基线则不是缺陷，但本轮无浏览器证据，不能判定通过。
- 建议：在 1024/1280/1440 三种宽度实测悬停进出、滚动中悬停、打开抽屉后悬停，确认无内容跳动/误点。

### P3

**P3-1 依赖与 shadcn 配置超出“默认不改依赖清单”**
- 证据：3 个运行时依赖 + `package-lock.json` + `components.json`（`abdb5bb3`）。
- 评估：加法变更、无删除/升级、无新图表/状态/表单框架；迁移记录已登记为 P1 最小接入。建议在任务记录中补一条明确批准，避免后续审计把它当作未授权改动。

**P3-2 RBAC 相邻改动：`system:read` 类型 + Dashboard 查询门禁**
- 证据：`src/lib/permissions/permissions.ts` 仅新增类型联合 `| "system:read"`；`dashboard/page.tsx` 的 `task-diagnostics` 改为 `enabled: canRequestDashboard && canReadSystem`，刷新时也按权限追加。
- 后端已存在同名权限（`backend/app/services/admin_bootstrap_service.py`、`backend/alembic/versions/b6c7d8e9f0a1_add_system_rbac_permissions.py`）且 `admin_tasks.py`/`admin_system_health.py`/`admin_redis.py` 使用它，因此属于前端对齐，不是新授权规则。
- 行为变化：无 `system:read` 的管理员不再发起该请求（减少 403/Console 噪音）。建议在发布说明中标注，避免被误认为权限收紧。

**P3-3 可访问性遗留：部分页面没有 `h1`，标题层级跳跃**
- `/ai-settings` 使用 `h2`（无 `h1`）；`/imports/review` 使用 `h3`；`/imports/maintenance` 无页面标题元素；批量/审核弹层使用 `h4`。
- 核对 `main`：这些页面在重构前同样没有 `h1`，属既有问题而非本分支回归；迁移记录已承认该遗留。
- 不影响视觉与鼠标操作，但影响屏幕阅读器文档结构，建议后续单独可访问性批次处理。

**P3-4 `useModalSurface` 缺少单元测试，焦点/Escape 结论依赖浏览器证据**
- 新增 `src/lib/use-modal-surface.ts`（118 行）被题库抽屉、导入审核抽屉/两个批量弹层、管理员表单、试卷题号导航使用，但没有对应 `*.test.ts`；现有 `modal-focus.test.ts`、`drawer.test.ts`、`dialog.test.ts` 只覆盖相邻工具/组件。
- 迁移记录中的焦点结论来自 Playwright，本轮无法复跑（服务不可用），因此该共享钩子的回归保护弱于其影响面。

**P3-5 共享 `Drawer` 的 Escape 未接入 `hasOpenTransientOverlay()`**
- `src/components/ui/drawer.tsx` 的 Escape 只判断 `isTopModalSurface` 与 `defaultPrevented`；`useModalSurface` 已额外检查可见瞬态浮层。当前 `Drawer` 消费者（审计日志、重审详情、任务详情、推荐报表）内部均无下拉/combobox，故**当前无实际缺陷**；若后续在 Drawer 内放 `Select`/`CustomSelect`，可能出现“一次 Escape 同时关下拉和抽屉”。
- 属潜在一致性风险，建议后续统一到 `hasOpenTransientOverlay()`。

**P3-6 工具生成文件随提交**
- `admin-frontend/AGENTS.md` 的变更由 `next dev` 自动回写（文件内已说明）；不影响运行，但会增加无业务含义的 diff。可在后续整理提交时决定是否保留。

## 4. 抽查结论：关键共享组件与页面

| 对象 | 结论 |
| --- | --- |
| `.admin-content-theme` 作用域 | 根 Token 保持暖色；内容区/Portal 根节点使用独立冷灰 Token。逐一核对 19 处 `createPortal` 使用点（另有 `body-portal` 封装）与 4 处 `DialogContent`，均带主题类或位于主题子树内；未发现遗漏的 Portal 主题作用域。 |
| `globals.css` | 删除的全局类仅为 `auth-*`（登录页已改为 CSS Module）；`src` 内无残留 `auth-surface`/`auth-card` 引用，无悬空 `var(--color-*)` 关键引用（仅 `--color-text-secondary`、`--color-danger` 仍有使用且已定义）。 |
| `Dialog` / `ConfirmDialog` | Radix 语义、`aria-modal`、关闭按钮名称、loading 禁止关闭、焦点返回均保留；`DialogContent` 的 4 个消费者均有 `DialogTitle`（或 `sr-only` 标题）。 |
| `Drawer` | 焦点进入/陷阱/关闭返回、滚动锁、reduced-motion 保留；新主题类正确；Escape 与瞬态浮层的边界见 P3-5。 |
| `useModalSurface` / `modal-focus` | 顶层模态判定、可见浮层判定、Portal 焦点放行逻辑自洽；无单元测试（P3-4）。 |
| `status-badge` | 统一为单实现，`tone`/`variant` 类型检查通过；状态颜色使用语义 Token，未只依赖颜色（compact 变体带文字）。 |
| `DataTable` / `Table` | API 兼容，仅容器/样式与 `min-w` 调整（720→760）；空态、列函数、`colSpan` 保留，新增测试覆盖有数据/空态/colSpan。 |
| `/dashboard` | 4 个关键指标 + 次级指标带 + 7/30 日趋势 + 待办/审核/系统状态结构完整；空值、加载、部分失败、AI/Redis 未配置、权限降级均有分支；查询数量与键未变。 |
| `/questions` | 列表连续行、筛选、分页、选择、预览、详情/编辑抽屉、版本入口保留；选中态同时使用背景与左侧标记，不只依赖 hover。 |
| 登录页 | 表单提交、`safeInternalRedirect`、错误提示、密码显隐、禁用态、`aria-invalid`/`required` 均保留；倾斜交互遵循 `prefers-reduced-motion` 与鼠标 hover。 |
| `cn` 改为 `twMerge` | 对已知自定义类（`mgmt-page-enter`、`scholar-panel`、`risk-seal` 等）无冲突；类型检查与全量测试通过。 |

## 5. 已知问题是否属于本轮范围

| 已知问题 | 本轮结论 |
| --- | --- |
| `/imports/maintenance` 的 `GET /api/admin/v1/imports/pipelines` 404 | **不属于本轮 UI 范围**：后端代码零改动，`maintenance/page.tsx` 的查询调用未改；任务 §7 明确默认不改后端。保持已知问题，不擅自修复。 |
| `/exams` 删除后详情接口 404 | **不属于本轮范围**：`exams/[id]/page.tsx` 的删除 mutation/查询策略未有实质 diff；迁移记录已对照 `de42025f^` 证明为既有行为。 |
| 生产管理端日志 Server Reference ID 错误 | **本轮无法验证/不在本地范围**：仓库内无 `use server`、`server-only`、`next/headers` 或 Server Action；本地 Production Build 通过。需生产日志、部署版本与复现步骤才能归因，不能据此判本分支失败。 |

## 6. 未覆盖 / 无法验证项

1. **浏览器运行时验收未执行**：`:3000`、`:8000` 均不可达；按要求未启动长期服务。因此以下均未在本 HEAD 复验：
   - 1440/1920/768/390/320 视口、文档级横向溢出、Console error/pageerror；
   - 侧栏悬停展开/收起、移动导航、焦点返回；
   - 题库/导入审核/管理员表单/试卷题号导航的焦点陷阱、Escape 层级、Portal 下拉；
   - 主题作用域的视觉结果（只有源码级核对）。
2. **真实数据写操作未执行**：未连接开发库副本或生产库；创建/编辑/删除/审核/发布/导入上传均未跑。
3. **生产环境未验收**：未登录生产管理员，未验证生产 API、生产日志、Server Reference ID、部署版本。
4. **基线未确认**：登录页/侧栏/依赖的“计划前基线”没有可机读记录（P2-1）。
5. **共享钩子无单元测试**：`use-modal-surface` 仅有源码与 Playwright（实现者证据）覆盖（P3-4）。
6. **暗色主题/主题切换**：未实现，也不在本轮要求内；未验证。
7. **`npm run check` 环境**：使用当前工作区 `node_modules` 与 `.env.local`；`.env.local` 未被检查/输出，构建结果不代表其他环境。

## 7. 签收意见

- 作为**“分支代码与构建”**的独立 QA 证据：**可以签收**。HEAD 准确、工作区干净、全量门禁真实通过、无后端/API/认证/路由/部署改动。
- 作为**“任务整体（含 UI 运行时与生产）”**的最终签收：**不足**。还缺：
  1. 所有者书面确认基线 commit（登录页、侧栏、3 个依赖是否属于已批准基线）；
  2. 在本 HEAD 上重跑浏览器矩阵（至少 1440/768/390 + 320 核心操作），覆盖侧栏悬停、Portal 下拉、焦点返回、Escape 层级与主题视觉；
  3. 隔离库真实写操作与只读角色回归；
  4. 生产管理员登录后的只读验收与生产日志核对（含 Server Reference ID）；
  5. 对 P2-2 的悬停布局重排做接受或调整决定。

> 本报告只登记本轮实际执行的命令与证据；未执行的浏览器/生产/写操作均明确标为未覆盖，不以实现者历史记录替代独立验证。
