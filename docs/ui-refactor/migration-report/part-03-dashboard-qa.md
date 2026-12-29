---
type: historical
status: historical
---

# Admin UI 升级迁移与验证记录 · Part 3：真实写入、独立 QA 与 Dashboard

[← 返回迁移报告索引](../migration-report.md)

## 15. 隔离环境真实写操作（2026-11-15）

### 15.1 测试环境

- 使用开发库副本 `/tmp/ui-refactor-write-test-20261115.db`，后端隔离运行于 `127.0.0.1:8001`，Admin 前端隔离运行于 `127.0.0.1:3001`；前端通过同源 rewrite 访问隔离后端，未连接 `:8000` 开发服务或生产环境。
- 浏览器认证态从本地开发会话迁移到隔离端口，仅用于本次测试；未记录、输出或提交 Token、密码和用户数据。

### 15.2 已完成闭环

- 在 `/exams` 新建草稿 `UI验收临时试卷-20261115-A`：`POST /api/admin/v1/exams/papers` 返回 200，页面进入详情，标题、类型、年份和建议时长均正确显示。
- 在 `/exams/[id]` 将名称改为 `UI验收临时试卷-20261115-B`：`PATCH /api/admin/v1/exams/papers/public/{id}` 返回 200，标题与保存状态同步更新。
- 通过详情页“删除”确认框执行软删除：`DELETE /api/admin/v1/exams/papers/public/{id}` 返回 200，随后返回 `/exams`，列表刷新为 4 份且临时试卷不再出现。
- 删除后列表 `document.documentElement.scrollWidth=1434`、`clientWidth=1440`，无文档级横向溢出；页面无 `pageerror`。截图：`evidence/qa-2026-11-15-exams-after-delete-1440.png`。

### 15.3 发现的问题与边界

- **已知既有问题**：删除成功后，详情查询仍对已删除的公开 ID 发起一次 `GET /api/admin/v1/exams/papers/public/{id}`，服务端返回 404，浏览器 Console 记录一次错误。对比 `de42025f^` 可见该删除 mutation 在本轮 UI 重构前已存在；本轮不对其后端/查询策略作无关修改，已在最终 QA 中列为已知 Console 错误。
- 本闭环只覆盖 `/exams` 的代表性创建、编辑、软删除和列表刷新，不代表所有 Admin 页面、所有角色、分页筛选后的写入或生产数据均已验收。
- 本轮未修改应用代码、未新增依赖、未提交或部署；证据采集完成后已停止隔离 PID `507099`／`507798`／`507825`，`:8001` 与 `:3001` 均不可达；开发服务 `:3000` 与 `:8000` 仍返回 200，未被停止或改写。
- 独立 QA 尝试：两次只读审查代理均实际执行 `npm run check`，原始日志 `/tmp/qa-review-npm-check-4c0391f5.log` 和 `/tmp/qa-admin-ui-refactor-20261115-check.log` 显示相同门禁结果（168 个测试文件／1970 项测试、0 lint errors／133 warnings、33 路由构建成功）；但两个代理都未返回最终审查报告，不能作为独立 QA 签收。该失败与“实现者自测”分开记录。

## 16. Portal 内容主题继承修复（2026-11-16）

### 16.1 问题与修复

- 复核发现若 Portal 直接挂到 `document.body` 时不带 `.admin-content-theme`，会继承根节点的暖纸变量而不是主内容区的冷灰变量；受影响的实际界面包括审核详情抽屉、审核批量弹层、共享 `Drawer`、下拉浮层、管理员表单、模型配置抽屉、导入/审核提示和试卷题号导航。
- 只在这些 Portal 根节点补 `admin-content-theme`，不修改 API、路由、权限、查询、表单状态或业务交互；共享 `Drawer`、`CustomSelect`、`Select`、分类选择器、版本选择器已在内容区统一继承。AI 模型添加/配置抽屉内的 Provider 预设下拉同样直接 Portal 到 `body`，已同步补主题类。
- 新增源码契约断言防止共享 Drawer、审核 Portal、导入提示和审核页提示再次丢失主题作用域。

### 16.2 验证

- `npm run check` 最终退出码 0：168 个测试文件／1974 项测试通过；TypeScript；Lint 0 errors／133 个既有 warnings；33 条路由 Turbopack Production Build 通过。
- 首次 Turbopack build 在 `.next` 缓存状态下出现子进程端口绑定 `os error 1`；移出 `.next` 后 Turbopack 构建通过，另行执行 `next build --webpack` 也通过，确认是缓存/环境态问题而非源码构建失败。
- 用隔离的合成认证/API 响应在 `/admin-users` 打开“新建管理员”弹窗和角色下拉：弹窗 `--card=#fff`、计算背景为白色系，下拉计算背景 `rgb(255, 255, 255)`，两者均带 `admin-content-theme`，Console error 0。
- 证据：`evidence/qa-2026-11-16-theme-portal-form-1440.png`、`/tmp/ui-theme-portal-verified-1440.png`、`/tmp/ui-theme-fix-check-final.log`。
- 独立聚焦审查返回 1 条 P3：模型抽屉内的 Provider 下拉未继承内容主题；修复后重新执行 `tsc --noEmit`、变更文件 ESLint（0 errors／4 条既有 warnings）与全量 Vitest（168 文件／1974 项通过）。

### 16.3 边界

- 本批只验证了管理员表单及其 Portal 下拉；审核详情/批量弹层和共享 Drawer 通过源码主题作用域与既有浏览器回归约束，未重新执行其全部真实数据流程。
- 本批随 Portal 主题补丁按显式路径提交并推送当前分支；未合并 `main`、未部署、未触发生产验收。

## 17. 独立 QA 复核与最终 HEAD 运行时回归（2026-11-16）

### 17.1 独立只读 QA

- 独立只读 QA（非本分支实现者）对 `codex/admin-ui-refactor @ 8702a497` 执行复核；完整报告见 `evidence/independent-qa-2026-11-16.md`。
- **分支代码与构建 PASS**：`npm run check` 退出码 0；168 个测试文件／1974 项测试通过；TypeScript、ESLint（0 errors／133 个既有 warnings）、33 条路由 Production Build 全部通过；构建后工作区干净。
- 范围审计：`main...HEAD` 的 195 个文件全部位于 `admin-frontend/`，另加根 `.gitignore`；未发现后端、API client、认证 store、RBAC 规则、路由注册表、middleware、CI、部署配置、数据库迁移或环境文件改动。
- `system:read` 仅新增前端 PermissionKey 类型，并让 Dashboard 的 `task-diagnostics` 按该权限请求；后端已存在同名权限（`admin_bootstrap_service.py`、`b6c7d8e9f0a1_add_system_rbac_permissions.py`），不是新授权规则。
- 依赖与 shadcn 配置为加法变更：`@radix-ui/react-dialog@1.3.1`、`class-variance-authority@0.7.1`、`tailwind-merge@3.7.0` 与 `components.json`，锁文件无删除或升级；迁移记录 §1 已登记为 P1 最小接入，但仍需在任务记录中保留明确批准。
- 基线说明：`main..HEAD` 包含计划基线之前的提交（`abdb5bb3..d1ec5a96`：登录页重写、侧栏悬停展开、依赖接入）。任务文档更新时间晚于 HEAD 且措辞引用了倾斜交互，迁移记录 §14.4 也说明这些提交来自计划开始前；但仓库内没有可机读的基线 commit。建议将 `d1ec5a96` 登记为本轮 UI 基线，最终签收前由所有者书面确认。
- 独立报告结论：代码与构建可以签收；任务整体（真实数据写操作、生产验收）仍不能签收。

### 17.2 最终 HEAD 定向运行时回归

- 用生产构建启动临时 `next start`（`:3001`），使用合成认证/API 响应，不连接后端、数据库或生产；验收后已停止，`:3001` 不可达。
- 共 29 项检查全部通过，Console error 0、pageerror 0：
  - 1440／1280／1024 宽度：侧栏 72px↔288px 悬停展开／收起，主内容跟随侧栏宽度，文档级无横向溢出。
  - `/admin-users`「新建管理员」弹窗：`--card=#fff`，计算背景为白色系；角色下拉有可选项、背景 `rgb(255, 255, 255)`。
  - Escape 分层：第一次只关闭下拉并保持弹窗，第二次关闭弹窗；焦点返回“新建管理员”。
  - 390 宽度：管理页无横向溢出，移动导航打开／Escape 关闭通过。
  - 登录页 1440／390：无文档级横向溢出，无 Console／pageerror。
- 证据：`evidence/final-head-runtime-check-2026-11-16.json`、`evidence/final-head-2026-11-16-1440-collapsed.png`、`final-head-2026-11-16-1440-hover.png`、`final-head-2026-11-16-1440-dialog.png`、`final-head-2026-11-16-390-mobile-nav.png`、`final-head-2026-11-16-login-1440.png`、`final-head-2026-11-16-login-390.png`。
- 该回归使用合成响应，只证明布局、主题、焦点和移动导航；不代表真实数据写操作或生产验收。完整 30 路由矩阵见 §17.3。

### 17.3 最终 HEAD 全路由矩阵

- 使用隔离后端（系统 Python＋`/tmp/ui-qa-py` 临时依赖目录，`:8000`）和 `/tmp/ui-refactor-write-test-20261115.db` 数据库副本；Admin 开发服务跑在 `:3000`（后端 Origin 允许列表包含该端口），未连接生产、未修改应用源码。验收后 `:3000`／`:8000` 均已停止。
- 30 个入口 × 1440／768／390 三档视口 = 90 项检查：28 个静态入口、`/formulas/290` 和 `/exams/946a550bd8774e5d89998e5ddeb3cfd2`（已发布试卷）。全部返回 HTTP 200；导航错误 0、文档级横向溢出 0、pageerror 0。
- 唯一 Console error 为既有 `/imports/maintenance` 的 `GET /imports/pipelines` 404，在桌面／平板／移动各出现 1 次；该问题后端与查询调用均未在本轮修改，保持已知问题。
- 试卷详情在三档视口均正常渲染（页面标题为年份“2014”），无横向溢出；公式详情 `/formulas/290` 同样通过。
- 证据：`evidence/final-route-scan-2026-11-16.json`、`evidence/final-route-scan-2026-11-16-{desktop,tablet,mobile}-maintenance.png`。

### 17.4 最终 HEAD 真实写操作（管理员账号）

- 在同一隔离后端和 `/tmp` 数据库副本上完成一次真实写闭环：`/admin-users` 创建“QA 写操作”管理员（角色 `admin`）→ 编辑显示名 → 停用账号；测试账号保留为停用状态，仅存在于 `/tmp` 副本。
- 10 项检查全部通过，Console error 0、pageerror 0；创建后行可见且为“启用中”，编辑后显示名更新，停用后变为“停用中”。
- API 复核：新账号 `role_id=2`、`is_active=false`、显示名为编辑后的值；`GET /admin-users?keyword=...` 返回 200。
- 证据：`evidence/final-head-2026-11-16-admin-user-write.json`、`evidence/final-head-2026-11-16-admin-user-write-1440.png`。
- 边界：本轮未在最终 HEAD 重跑导入/审核/发布、CSV、OCR、试卷创建/删除等其余写流程；这些流程的既有证据来自 §15 及 11-14 的隔离库记录，不能把本次单页写闭环扩大解释为全部真实写操作完成。

### 17.5 最终 HEAD 只读角色复核

- 在隔离环境创建 `user` 角色管理员并通过 `?next=/questions` 登录，避免先触发无权限的 Dashboard；11 项检查全部通过，Console error 0、pageerror 0。
- 权限断言：`/auth/me` 返回 `role=user`，权限仅含 `question:read`、`subject:read`、`knowledge:read`、`formula:read`、`formula-category:read`，不含 `question:write`。
- `/questions` 列表正常返回 20 条；选中题目后侧栏显示“完整详情”，但不渲染“编辑”“删除”按钮；导出入口仍可用。测试账号验收后已通过 API 停用（200），仅存在于 `/tmp` 数据库副本。
- 证据：`evidence/final-head-2026-11-16-readonly-role.json`、`evidence/final-head-2026-11-16-readonly-questions-1440.png`。
- **既有问题（部分修复）**：只读角色登录后默认跳转 `/dashboard` 会发起 6 个仪表盘查询并收到 403，已在 §17.10 修复并复验；直接访问 `/admin-users` 仍会产生无权限查询，留给后续独立权限路由批次。

### 17.6 最终 HEAD 真实写操作（试卷）

- 在同一隔离后端和 `/tmp` 数据库副本上完成 `/exams` 创建草稿 → 修改名称 → 软删除：`POST 200`、`PATCH 200`、`DELETE 200`，删除后列表不再包含该试卷。
- 7 项检查通过，pageerror 0；Console 记录 2 次 404，均来自删除后详情查询的既有路径（与 §15 登记一致），不阻塞创建/编辑/删除结果。
- API 复核：删除后 `GET /exams/papers` 返回 200 且不含该 `public_id`；`GET /exams/papers/public/{id}` 返回 404（既有行为）。测试产生的孤儿草稿已通过 API 清理，未留下活动测试试卷。
- 证据：`evidence/final-head-2026-11-16-exam-write.json`、`evidence/final-head-2026-11-16-exam-write-1440.png`、`evidence/final-head-2026-11-16-exam-write-after-delete-1440.png`。

### 17.7 状态与剩余

- **已完成**：独立 QA 的代码／构建复核；最终 HEAD 的定向运行时回归；最终 HEAD 的完整 30 路由矩阵（90 项）；最终 HEAD 的管理员账号创建/编辑/停用真实写闭环；最终 HEAD 的只读角色复核；最终 HEAD 的试卷创建/编辑/删除真实写闭环；最终 HEAD 的文本导入→补科目→审核通过（自动发布）→正式题库可查闭环；最终 HEAD 的导入题目驳回闭环；最终 HEAD 的 CSV 直接导入闭环；最终 HEAD 的 `/imports/history` 遗留 `approved` 记录独立发布按钮闭环；Dashboard 无 `dashboard:read` 时不再发起仪表盘查询；导入发布统计漏计修复；未合并 `main`、未部署。
- **未完成**：OCR 图片/PDF 真实写流程（外部端点不可达）；生产管理员登录后的验收、生产日志（含 Server Reference ID）核对、生产发布。
- **已知既有问题**：只读角色直接访问 `/admin-users` 仍会产生无权限查询；`/imports/maintenance` 的 `GET /imports/pipelines` 404；`/exams` 删除后详情 404。
- **待所有者确认**：计划基线 commit（建议 `d1ec5a96`）；3 个运行时依赖与 `components.json` 的批准记录。
- **P3 已收敛**：`/ai-settings` 与 `/imports/*` 的 `h1` 语义、`useModalSurface` Escape 决策单测、共享 `Drawer` 接入 `hasOpenTransientOverlay()` 均已完成，详见 §17.9。
- **提交边界**：`8702a497` 已推送；本地新增 `58e37098`、`4fde4872`、`059c34a5`，尚未推送。

### 17.8 最终 HEAD 导入／审核／CSV 真实写闭环（2026-11-16）

- 使用 `/tmp/ui-refactor-write-test-20261116.db`（由上一轮隔离库复制的测试副本）启动隔离后端 `:8000` 与 Admin `:3000`；登录账号、Token、数据库均为本地测试环境，未连接生产、未修改应用源码。验收后 `:3000`／`:8000` 已停止。
- **导入审核焦点回归**：`/imports/review` 打开审核抽屉、30 次 Tab 焦点不逃逸、嵌套确认框拥有焦点、确认框 Escape 后抽屉保留、科目下拉 Escape 只关闭下拉、抽屉关闭后焦点返回“预览详情”、批量补全弹层焦点进入/返回，共 8 项断言通过；Console error 0。“快速补充答案”因当前无可用待审批次保持禁用，未执行打开/关闭。证据：`evidence/final-head-2026-11-16-import-focus.json`。
- **文本导入→审核→发布**：在 `/imports/text-import` 粘贴一题含 LaTeX 的合成文本，解析为 1 条有效题并导入批次 `BATCH_20261116_020203_9b1528`；在 `/imports/review` 打开导入 #1615，编辑补选科目“数据结构”（`subject_id=7`）并保存，审核通过后状态为 `published`，正式题库生成题目 #3491。API 复核题干包含验收标记、科目为 7、解析与答案正确；正式题库按标记检索 `total=1`。17 项检查通过，Console error 0、pageerror 0。证据：`evidence/final-head-2026-11-16-import-review-write.json`、`evidence/final-head-2026-11-16-import-approve-1440.png`。
- **导入题目驳回**：对隔离库既有待审题 #1609 执行驳回并填写原因“UI验收：缺少答案，驳回”；API 复核 `status=rejected` 且原因保留。证据：同一 JSON 与 `evidence/final-head-2026-11-16-import-reject-1440.png`。
- **CSV 直接导入**：在 `/imports/tasks` 上传 1 行合成 `questions` CSV（`subject_id=7`、答案 `B`、`source_type=csv`、唯一 `sync_uuid`），页面返回“共 1 行，新增 1 题，跳过 0 题”；正式题库生成题目 #3492，API 复核科目、来源类型、答案均保持。7 项检查通过，Console error 0、pageerror 0。证据：`evidence/final-head-2026-11-16-csv-import-write.json`、`evidence/final-head-2026-11-16-csv-import-1440.png`。
- **独立发布按钮**：在隔离库构造遗留 `approved` 批次 `QA_PUBLISH_20261116_021804`，在 `/imports/history` 点击“发布”并确认；导入 #1617 状态变为 `published`，正式题 #3494 生成且可按验收标记检索，Console error 0、pageerror 0。9 项检查通过。证据：`evidence/final-head-2026-11-16-import-history-publish.json`、`evidence/final-head-2026-11-16-import-history-publish-1440.png`。
- **发布统计缺陷（已修复）**：旧实现中 `_migrate_old_approved` 在批次查询前处理 orphan `approved` 记录，`publish_questions` 随后查不到该记录，响应返回 `published=0`。现改为在目标范围内直接标记已关联正式题的遗留记录，并按 `published` 统计；orphan 记录仍通过 `publish_single_question()` 发布。复验批次 `QA_PUBLISH_FIX_20261116_023200` 显示“已发布 1 题”，导入 #1619 为 `published`、正式题 #3496 可检索，详见 §17.10。
- **OCR：BLOCKED**：后端配置的外部 PaddleX 端点 `http://172.27.64.1:8080/health` 在 WSL 内连续 3 次复核均 5 秒连接超时（最新 `2026-11-16T02:14:27+08:00`，curl 退出码 28），未上传图片、未创建 OCR 任务，也不把历史 PaddleX 证据当作本轮最终 HEAD 验收。证据：`evidence/final-head-2026-11-16-ocr-readiness.json`。
- 本轮脚本副本：`evidence/scripts/import-review-focus-check.js`、`evidence/scripts/import-review-write-check.js`、`evidence/scripts/csv-import-write-check.js`。所有写操作仅作用于 `/tmp` 数据库副本，未提交、未推送、未部署。

### 17.9 P3 标题语义与共享模态收尾（2026-11-16）

- **标题语义**：`/ai-settings` 页面标题与权限不足态改为 `h1`；`/imports/tasks`、`/imports/text-import`、`/imports/batch-image` 共用的 `ImportWorkspaceHeader` 顶层标题改为 `h1`；`/imports/review`、`/imports/questions`、`/imports/history` 页面标题改为 `h1`；`/imports/maintenance` 增加视觉隐藏的 `h1`“导入运维”，不改变现有布局。各页均只保留一个页面级 `h1`。
- **共享 Drawer Escape**：`components/ui/drawer.tsx` 在原有顶层模态判断之外接入 `hasOpenTransientOverlay()`；存在可见 combobox／listbox／`data-focus-passthrough` 时，Escape 先交给瞬态浮层，不关闭抽屉。源码契约测试同步更新。
- **`useModalSurface` 单测**：抽出纯函数 `shouldHandleModalEscape()`，覆盖非 Escape、已阻止、无回调、禁用、目标浮层、其他浮层、非顶层模态 7 类拒绝条件和完整放行条件；`use-modal-surface.test.ts` 同时校验 Hook 仍调用该决策函数。DOM 生命周期与焦点陷阱继续由既有 Playwright 覆盖。
- 门禁：`npm run typecheck` 通过；`npm run test` 169 个测试文件／1983 项测试通过；`npm run lint` 0 errors／133 个既有 warnings；`npm run build` 33 条路由全部生成，Turbopack 编译成功。
- 运行时回归：`/audit-logs` 打开共享 Drawer 后，注入可见 `role="listbox"` 时 Escape 不关闭抽屉，移除浮层后 Escape 关闭并把焦点还给触发按钮；`/ai-settings` 与 7 个 `/imports/*` 页面均恰好一个 `h1` 且名称正确。共 20 项检查通过，pageerror 0；唯一 Console error 仍是既有 `/imports/pipelines` 404，已与“意外错误”分开记录为 0。
- 证据：`evidence/final-head-2026-11-16-p3-heading-drawer.json`、`evidence/final-head-2026-11-16-p3-maintenance-h1-1440.png`；脚本副本 `evidence/scripts/p3-heading-drawer-check.js`。
- 边界：本批已提交为 `58e37098`，尚未推送；未合并 `main`、未部署。OCR 端点最新复核仍超时，OCR 写流程继续 **BLOCKED**。

### 17.10 Dashboard 权限门禁与发布统计修复（2026-11-16）

- **Dashboard 权限门禁**：根因是只读角色无 `dashboard:read`，默认进入 `/dashboard` 时仍发起 6 个查询并收到 403。现以 `isAuthenticated && !isBootstrapping && hasPermission(permissions, "dashboard:read")` 控制查询，并在无权限时显示“无权限查看仪表盘”状态，不渲染数据工作区；查询定义、原有接口和权限体系未改。
- **发布统计漏计**：`publish_questions()` 不再在批次查询前执行全局 `_migrate_old_approved()`；范围内已关联 `question_id` 的遗留 `approved` 记录直接标记为 `published`，reason 为 `legacy_question_link`，计入 `published`。未关联正式题的记录继续走 `publish_single_question()`，避免重复建题和统计归零。
- **前端验证**：`npm run check` 退出码 0；169 个测试文件／1985 项测试通过，TypeScript、Lint（0 errors／133 个既有 warnings）与 33 条路由 Production Build 全部通过。定向契约测试新增无 `dashboard:read` 时 6 个查询全部禁用、权限状态渲染 2 项断言。
- **后端验证**：`python3 -m pytest tests/test_services/test_question_publish_service.py -q` 收集 24 项，16 passed、8 xfailed（既有测试基础设施债）；`python3 -m ruff check` 与 `python3 -m compileall -q app tests` 通过。新增用例覆盖已关联正式题的遗留记录不重复建题且统计为 1。
- **Dashboard 运行时回归**：隔离环境创建 `user` 角色账号（权限仅含 5 个只读权限）并登录 `/dashboard`；11 项断言通过，`dashboard` API 请求 0 个、403 为 0、权限状态和说明可见、Console error 0、pageerror 0；测试账号已停用。证据：`evidence/final-head-2026-11-16-dashboard-readonly.json`、`final-head-2026-11-16-dashboard-readonly-1440.png`。
- **发布运行时回归**：隔离库构造遗留 `approved` 批次 `QA_PUBLISH_FIX_20261116_023200`，在 `/imports/history` 点击发布并确认。页面显示“批次 QA_PUBLISH_FIX_20261116_023200 发布完成，已发布 1 题。”，导入 #1619 为 `published`、关联正式题 #3496，正式题库按标记检索 `total=1`；11 项断言通过，Console error 0、pageerror 0，`knownPublishCountMismatch=null`。证据：`evidence/final-head-2026-11-16-import-history-publish-fix.json`、`final-head-2026-11-16-import-history-publish-1440.png`。
- **提交**：`4fde4872 fix(admin): 按权限收敛仪表盘请求`、`059c34a5 fix(backend): 修正导入发布统计漏计`；均为本地提交，未推送、未合并 `main`、未部署。所有写操作仅作用于 `/tmp` 数据库副本。

## 18. Dashboard 高还原试行（2026-11-16）

### 18.1 范围与实现

- 本轮只改 `/dashboard`，执行分支为 `<workspace>` 的 `codex/admin-ui-refactor`；侧栏、登录页、用户区、全局顶栏和 `.admin-content-theme` 保持冻结。
- 新增 `admin-frontend/src/app/(admin)/dashboard/components/dashboard-workbench.tsx` 与 `dashboard/dashboard-workspace.module.css`；重写 `dashboard/page.tsx`、`dashboard-trend-chart.tsx`、`review-status-chart.tsx`。
- `page.tsx` 只保留认证、权限、六个查询、刷新并发和业务跳转；所有渲染集中到工作台组件，页面视觉变量限定在 `.dashboard` 作用域，不向共享 Button/Card 默认样式扩散。
- 未改 API 地址、请求参数、响应结构、数据库、认证、RBAC、路由、业务计算或状态管理；未新增依赖，未升级 Next.js、React、Tailwind 或图表库。

### 18.2 三份参考的具体映射

- **Synthex**：冷青灰到薄荷的环境渐变、半透明工作面、轻字重大数字、点阵／斜线图表纹理、胶囊周期控件；主趋势区保留四项真实序列和 7／30 日窗口。
- **Nexus**：标题与日期／刷新操作同排、横向核心指标带、约 2/3 + 1/3 的主辅分析栅格、底部题库结构与系统运行双栏；紫／青／粉只用于数据序列和状态，不把整页做成单一品牌色模板。
- **Movara**：核心指标文件夹页签、今日待办的文件夹轮廓、连续任务行、绿／粉局部柔光和乳白层次；不复制 CRM 字段、虚构经营数字或展示图透视外框。
- 页面没有新增原作中的营销指标、导出、通知、拖拽编排或装饰性控件；“高级感”判断以截图中的具体区域对应为准，不使用相似度百分比。三份参考与实现的总览对照见 `evidence/dashboard-reference-board.png`。

### 18.3 业务行为保持

- 六个查询的归属、query key、时间窗口、`staleTime`、`retry` 与 `enabled` 条件保持不变；`dashboard:read` 无权限时仍只显示权限状态，不发数据请求。
- 手动刷新仍通过 `Promise.allSettled` 并发刷新六个已授权查询，按钮禁用、Toast 和完成态保持可用。
- 7／30 日切换仍更新 `from`／`to` 并重新请求 daily；图例开关、悬浮提示、审核分布、题库结构、AI／Redis 降级和三个待办跳转均保留原有业务语义。

### 18.4 验证

- **工程门禁**：`npm run check` 退出码 0；169 个测试文件／1985 项测试通过；TypeScript 通过；Lint 0 errors／132 个既有 warnings；33 条路由 Production Build 通过。
- **机械检查**：Impeccable 对 Dashboard 五个改动文件执行 `detect --json`，返回 `[]`。
- **高还原与响应式**：Playwright 12 项通过；1440／1280／768／390 无文档级横向溢出、Console error 0、pageerror 0、HTTP 4xx/5xx 0；额外 1024／320 扫描无横向溢出，320 宽日期胶囊为单行。
- **交互回归**：23 项全部通过，覆盖 7／30 日切换（30 天查询实际跨 30 日）、图例关闭／恢复（新增题目序列路径 2→0→2）、悬浮提示排除隐藏序列、刷新禁用态与 Toast、刷新重发六个查询、三个待办链接及 `/review` 实际跳转；Console error 0、pageerror 0。
- **只读权限回归**：11 项通过；`user` 角色无 `dashboard:read` 时显示“无权限查看仪表盘”，Dashboard API 请求 0 个、403 为 0，测试账号已停用；Console error 0、pageerror 0。

### 18.5 证据与边界

- 截图：`evidence/dashboard-hifidelity-1440.png`、`dashboard-hifidelity-1280.png`、`dashboard-hifidelity-768.png`、`dashboard-hifidelity-390.png`、`dashboard-hifidelity-1440-bottom.png`、`dashboard-hifidelity-390-bottom.png`、`dashboard-hifidelity-320.png`、`dashboard-hifidelity-1440-tooltip.png`、`dashboard-before-after-1440.png`、`dashboard-reference-board.png`。
- JSON：`evidence/dashboard-hifidelity-check.json`、`dashboard-hifidelity-interactions.json`、`dashboard-hifidelity-responsive.json`；只读权限证据沿用 `final-head-2026-11-16-dashboard-readonly.json`。
- 脚本：`evidence/scripts/dashboard-hifidelity-interactions.js`；高还原脚本由本轮 `/tmp/pw-ui-qa/dashboard-high-fidelity-check.js` 执行，结果已固化为上述 JSON。
- **部分完成**：Dashboard 视觉与运行时验收已完成，等待用户视觉确认；只有确认后才进入 `/questions` 或其他页面。
- **未完成**：其他 Admin 页面迁移、全局设计系统推广、Dark Mode（当前壳无主题切换入口，未新增）、生产管理员验收、生产发布。
- **边界**：所有运行时数据来自本地开发库／`/tmp` 数据库副本；未提交、未推送、未合并 `main`、未部署。OCR 继续沿用既有 **BLOCKED**，未重复探测。

## 19. Dashboard 第三轮视觉收口（2026-11-16）

### 19.1 本轮调整

- 本轮不重做结构，只在第二轮基础上修正仍可指认的比例和重复信息问题；实际修改集中在 `dashboard-workbench.tsx`、`dashboard-trend-chart.tsx`、`review-status-chart.tsx` 与 `dashboard-workspace.module.css`，`page.tsx` 保持第二轮版本。
- 趋势纵轴改为 6 个整数刻度，按峰值约 1.12 倍取整。检查过程中曾出现峰值 39 → `0–50`；最终数据增长后为 `0–60`，曲线不再固定只占绘图区约三分之二高度，只改展示坐标，不改统计计算。
- 删除审核分布标题旁重复的题库总量，以及题库结构标题旁重复的科目数；必要计数保留在明细统计、柱条标签和审核图例中。
- 主分析区与今日待办在 1024px 仍保持双列，1023px 以下转单列；运营详情仍在 1120px 以下转单列，避免系统运行区过窄。1024×900 下运营详情从 y≈711 开始，已进入首屏。1120px 以下标题说明降为 12px、指标说明允许换行，避免侧栏展开时孤字或省略关键计数。
- 520px 以下隐藏页面标题说明，消除 390px 的孤字换行，并把趋势区起点从 y≈411 提前到 y≈368；标题、日期、刷新操作和业务内容不删减。
- 六个查询、query key、7／30 日窗口、刷新并发、`dashboard:read` 门禁、三个待办入口和所有数据字段均未改变；侧栏、登录页、全局 Token、API、RBAC、路由和数据结构未动。

### 19.2 验证

- **工程门禁**：`npm run check` 退出码 0；169 个测试文件／1985 项测试通过；TypeScript 通过；Lint 0 errors／132 个既有 warnings；33 条路由 Production Build 通过。
- **Playwright**：`evidence/scripts/dashboard-round3-check.js` 共 54 项通过，覆盖 1440／1280／1024／768／390／320、纵轴六刻度、1024 双列、重复信息清理、移动端标题压缩、7／30 日切换、图例开关、悬浮提示、刷新禁用态与 Toast、六个查询重发、三个待办入口及 `/review` 跳转；Console error 0、pageerror 0。
- **侧栏展开回归**：13 项通过；1024 与 1440 侧栏展开后均无文档级横向溢出，主分析区保持双列，1024 运营详情仍进入首屏，标题说明为单行，最后一个指标说明不被省略；Console error 0、pageerror 0。
- **只读权限**：11 项通过；`user` 角色无 `dashboard:read` 时显示权限状态，Dashboard API 请求 0 个、403 为 0，测试账号已停用；Console error 0、pageerror 0。
- **机械检查**：Impeccable 对 Dashboard 五个展示文件执行 `detect --json`，返回 `[]`。

### 19.3 证据与边界

- 截图：`evidence/dashboard-round3-1440.png`、`dashboard-round3-1280.png`、`dashboard-round3-1024.png`、`dashboard-round3-768.png`、`dashboard-round3-390.png`、`dashboard-round3-320.png`、`dashboard-round3-1440-bottom.png`、`dashboard-round3-390-bottom.png`、`dashboard-round3-1440-tooltip.png`、`dashboard-round3-1024-expanded.png`、`dashboard-round3-1440-expanded.png`、`dashboard-round3-readonly-1440.png`。
- 对照：`evidence/dashboard-round3-before-after-1440.png`、`dashboard-round3-reference-board.png`、`dashboard-round3-detail-compare.png`。前后对照使用同视口，但本地审计事件数在两次截图之间发生变化，图内已注明不是同一数据快照。
- JSON：`evidence/dashboard-round3-check.json`、`dashboard-round3-sidebar-expanded.json`、`dashboard-round3-readonly.json`；脚本：`evidence/scripts/dashboard-round3-check.js`。
- **状态**：工程与运行时检查完成，视觉仍未验收；只有用户确认 Dashboard 后才进入 `/questions` 或其他页面。
- **未完成**：其他页面迁移、全局 Design System 推广、Dark Mode、生产管理员验收、生产发布。
- **边界**：所有运行时数据来自本地开发库；未提交、未推送、未合并 `main`、未部署。OCR 继续沿用既有 **BLOCKED**，未重复探测。
