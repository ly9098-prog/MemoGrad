---
type: historical
status: historical
---

# Admin UI 升级迁移与验证记录 · Part 5：题库治理、导入恢复与清理

[← 返回迁移报告索引](../migration-report.md)

## 30. 六页题库治理工作区重构（2026-11-17）

### 30.1 实现范围

用户指定使用 Impeccable 与 Unslop，将 `/imports/questions`、`/imports/maintenance`、`/subjects`、`/exams`、`/syllabus`、`/coverage` 重构到已确认 Dashboard 的通透冰蓝方向，并要求按 0–100 自评、以 98 分以上为目标。本轮实际替换了六页的标题、统计、筛选和数据布局，而非在原卡片外覆盖一层 CSS。

新增局部 `workspace.tsx` / `workspace.module.css`，由六页实际共享；输入、按钮、开关、Dialog 和 ConfirmDialog 继续复用现有基础组件，筛选使用带标签的原生 select。导入布局仅在两个目标精确路径使用新外壳，其他导入路由保持原分支。科目保留树状缩进和启停边界；试卷采用可新窗口打开的原生详情链接；考纲使用版本索引与成员工作面；覆盖矩阵在 ≤767px 改用可展开的知识点明细，保留各项计数、来源、年份、题型、问题及操作。

四项统计不再各自套卡片。标题开放在冰蓝画布上，连续表面使用透明白、24px blur / 110% 饱和度及实色回退。没有修改侧栏、全局 Token 或 Dashboard；现行规则和设计参数见 `ADMIN_UI_RULES.md` v1.34、设计系统 §22 与 [方向契约](../admin-governance-workspace.md)。方法来源保留 [Unslop](https://heydamir.design/unslop)（[@heydamir](https://x.com/heydamir)，CC BY 4.0）。

考纲激活、草稿归档、删除手工映射现在先经过共享 ConfirmDialog，成员调整未保存时阻止激活；确认后仍调用原 mutation。新增 10 项闭包/元素契约测试，检查打开确认不写入、未保存守卫、三种动作分发、取消不写入、三种失败提示在当前弹窗内以及无关错误不串入；取消同时 reset 当前 mutation。它们不模拟 React 调度或真实 DOM；浏览器另验确认、失败、取消与重试。导入清理的 Dry-Run 及二次确认、科目乐观回滚与根科目确认、试卷公开 ID 和分钟换算保持。

独立审查后的修正同时覆盖窄屏工作效率：标题/动作并排、统计紧凑；题目次要筛选与覆盖范围使用原生可展开区，覆盖状态使用原生选择器；考纲手机端先版本选择/成员，后统计及映射。全部指标和控件保留，触屏主要操作仍至少 44px。导入导航局部滚动显示当前项，不移动主区/焦点；成员未选中边线加深至 `#6b879f`。这些是针对审查列出问题的修正，不更换桌面方向或加入视觉变体。

### 30.2 本轮证据

证据根：`/tmp/admin-six-pages-20261117/`。所有浏览器场景使用本地 `127.0.0.1:3100` 的生产构建、隔离合成账号与被拦截的 API 响应；写入、清理和状态变更只进入请求替身，没有调用真实业务数据或清理真实文件。

| 检查 | 实际结果与边界 |
| --- | --- |
| 最终工程门禁 | `check-delivery.log` 退出码 0：TypeScript、174 文件 / 2092 项 Vitest、ESLint 0 errors / 79 既有 warnings、33/33 页面构建通过；首轮为 2082 项，随后分两批加入 6+4 项确认回归，旧日志保留 |
| API 调用对照 | `request-contracts.json`：六页 24 处 `apiRequest` 调用与任务前 HEAD 的语法树一致，忽略格式及无语义括号；证明源码端点/载荷表达式保持，不代替服务端验收 |
| 最终浏览器 | `delivery/report.json`：268/268 PASS；新增 `delivery/mobile-report.json` 53/53 与 `delivery/confirmation-report.json` 30/30，合计 351 项 PASS；正常场景 pageerror / console error 为 0。六页分别覆盖 1440、1024（侧栏展开）、390/320（触屏模拟） |
| 布局及可读性 | 上述 24 个路由/视口组合中文档与主工作区无横向溢出；当前可见文本合成对比度、控件名称、唯一 h1/ID 及 ARIA 引用抽查通过。二维内容仍可局部滚动，不据此宣称全站 WCAG 合规 |
| 交互 | 导入文本/JSON、正反 Tab 留在 Dialog、Escape 返回原按钮及只读请求；运维预检/取消/二次确认/Tab 方向键；科目父子守卫、启用 PATCH 与根确认字段；试卷筛选、公开 ID、创建分钟换算及导航；考纲成员排序/保存、确认/取消、映射增删和生效版本只读；覆盖阈值、完整年份、本地关键词及手机展开明细 |
| 状态 | 六页空态与合成失败态；科目、试卷、考纲的只读写入控件门禁。合成 503 的预期网络错误不混入正常场景错误统计 |
| 新增手机检查 | 两个窄屏下首条工作内容均进入首屏；导航当前项完整可见且不滚动主区；键盘展开筛选、已用条件计数、不因值更新收起；覆盖状态本地筛选不发报告请求；手机切换考纲版本后草稿可写、生效只读 |
| 确认失败恢复 | 三种操作分别模拟 403：弹窗内提示可见、取消回到原按钮、重开无旧错误、重试成功关闭且错误清除；旧遮罩后错误复现及其截图保留 |
| 非文字对比度 | `delivery/checkbox-contrast.json` 对四种视口截图取样：实际未选中边线 RGB 107/135/159，内外表面分别 RGB 250/252/254 与 244/249/253，约 3.652:1 / 3.544:1，四项均超过 3:1；不是全站控件合规声明 |
| 范围保护 | `scope-check.json`：任务前记录的 32 个保护文件哈希一致，包含侧栏/壳子、全局样式、共享旧管理组件、Dashboard 和同期用户文件 |
| 静态设计检查 | 对六页及新局部组件/样式有界扫描一次，`detect.json` 为 `[]`；此后为明确缺陷修正与语义整理，未循环扫描或生成视觉变体 |

原页面在 `before/` 留存；首轮在 `after/`，其中 263 项里 252 项通过，11 项失败原样保留。五项是考纲/覆盖在指定视口的主区溢出，定位为绝对定位的辅助标题脱离滚动容器；在 `.tableScroll` 建立定位上下文修正，没有用页面根裁切掩盖。其余为测试定位与等待问题：Next 路由播报器被计为第二个 alert、Auth POST 被误计写入，以及失败态早于查询重试结束；修正脚本后确认，未更改产品重试策略。

首轮独立审查判定 `recapture`：320px 覆盖展开截图实际只拍到页面顶部，未据此给分。后续截图保存展开后的滚动位置，实际显示六项计数、元数据与两项操作；初次无效证据继续保留。完整独立审查 `review-final.md` 判定 `fix`，明确列出弹窗失败反馈、成员框对比度和手机当前页签三项问题，给出修正前均分 92.2，未用测试通过率换算高分。

三项问题逐项修正；同时根据该审查已列出的窄屏工作内容偏后问题调整任务顺序和筛选展开。新增检查保留了首轮脚本定位错误（侧栏与导入导航都存在当前项，脚本需限定 nav；原生 select 的 exact 标签匹配包含选项文案，最终补上显式名称）及考纲 320px 首条成员曾在 763px 的失败记录；最后经实测缩紧索引和选择栏后为 709px。`before/`、`after/`、`final/`、`review-fixed/`、`accepted/` 及 `delivery/` 均保留，最新交付证据只认 `delivery/` 与 `check-delivery.log`。

修正后独立审查 `review-closure.md` 严格按已列问题收尾：三项发现及已列窄屏工作内容偏后问题全部 resolved，限定修正包未发现新增回归，结论 `ship`。收尾审查只重新打开四张指定修正截图与三份 JSON 报告，未再执行全量缺陷搜寻，亦没有提供新的数值评分；`ship` 覆盖被评分的修正项，不将其扩写成全站或生产审查通过。专用 shipped reviewer 角色在当前环境不可用，实际由独立 code-reviewer 代理按技能降级指南完成完整审查及修正评分，并如实记录替代方式。

### 30.3 交付边界

本轮没有新增运行时依赖、后端接口、数据库迁移或生产操作；源码留在当前工作区，未新增提交、推送或部署。之前 Dashboard 和 README 的本地提交已完成，本轮不重复吸收或改写。`docs/` 沿用现有忽略规则，不强制暂存；旧截图、日志及同期用户文件保留。

真实后端事务/权限/审计、真实账号、生产数据、Safari/Firefox、真实设备、完整屏幕阅读器与实际浏览器缩放验收未执行。自评分仅用于本轮前端范围，不是用户审美确认或生产/WCAG 合规认证。

### 30.4 最终自评分

按[方向契约及评分口径](../admin-governance-workspace.md#评分口径)，实施者对六页逐项自评：方向/材质 19/20，任务/数据 20/20，响应式 25/25，业务/失败恢复 20/20，可访问性/键盘 14/15，每页 **98/100**，整体 **98/100**。这些为修正后的自评，与完整独立审查修正前的 92.2 分分开记录，不声称独立审查者认证了 98 分。

保留的两分为：玻璃材质尚未跨浏览器及真实显示设备校准（方向/材质 1 分）；真实读屏器和物理触屏操作尚未验证（可访问性 1 分）。其余评分依本轮已验证的任务范围、四档布局、手机入口、API 保留及失败恢复作出，不用测试数量替代视觉判断，不推及未来数据规模或未验证设备。交付截图见证据根 `delivery/{imports-questions,imports-maintenance,subjects,exams,syllabus,coverage}-{1440,1024,390,320}.png`。

## 31. 三页导入审查修复与连续工作区（2026-11-18）

### 31.1 审查与修复

用户要求先由 `code-reviewer` 审查 `/imports/tasks`、`/imports/batch-image`、`/imports/text-import` 的现有改动，再修复并使用 Impeccable、Unslop 优化前端。两次独立只读审查由 Bernoulli 与 Hegel 完成；这是独立 Agent 源码审查，不声称使用了不同底层模型。实现阶段另用浏览器复现旧响应覆盖问题，并按实际后端返回契约修复请求下标映射。修正如下：

1. 文本导入第一次暂存有效题后，修复剩余题可以继续提交；成功项和重复项按原始解析编号记录，后续只提交有效、尚未处理的题。部分失败保留行内原因，可以仅重试失败项，成功项不重发。
2. 后端响应中的 `block_index` 来自本次请求数组的枚举下标，不能直接用于原始解析结果。前端先通过固定的请求列表映射回原始编号，覆盖无效题过滤、删除及分次提交，避免锁错题或重复暂存。`duplicate` 表示没有创建新暂存项，现单独显示“重复已跳过”。
3. 解析期间改写原文后，旧响应不再覆盖新输入。解析／暂存使用请求快照、修订号、AbortController 与即时防重入；卸载时取消请求，快捷键连续触发只产生一次请求。暂存期间禁止编辑输入，题目编辑未保存时禁止确认导入。
4. PDF 排队时不再出现“第 0 页”，也不将总进度换算为虚构的当前页。页面展示服务端返回的实际选定页范围，文件／批量缩略图继续使用真实内容或文件类型图标。

OCR 共享会话、SSE 与状态补偿沿用任务开始时的既有未提交实现，未为三页再建一套 owner；本轮补充浏览器回归并保留相关前后端测试。职责及取消／恢复边界见 [Admin 导入兼容基线](../../architecture/ADMIN_IMPORT_COMPATIBILITY.md#2026-11-18-补充上传会话与文本逐题重试)。

### 31.2 前端结果

三页接入已有 `WorkspacePage` 和导入导航，导入专用 CSS 从全局入口移至 `imports/import-workspace.css`。沿用已确认的银白冰蓝及透明白玻璃表面，减少分散卡片、厚阴影与涂抹渐变，通过明度、间距与排版建立输入、参数、进度和结果层级。去掉重复面包屑、英文装饰标题、假纸堆、扫描条及无实际作用的预览；选择文件、添加／补充图片均为有名称的原生按钮。

文本导入保留原文、预览、校验及逐题编辑，简化空态和重复预检说明，提供填入示例及已有 `CustomSelect` 科目选择。输入／预览按钮使用 `aria-pressed`；结果区分有效、需处理、已暂存、重复跳过与失败。移动端重排输入／预览与参数，修正共享表单最小高度覆盖 range 轨道的问题。CSS 包含无 blur、减少透明度及 forced-colors 的回退。侧栏、Dashboard、3D 热力图与其他治理页未作为本轮重构对象，未新增运行时依赖。

方法来源保留 [Unslop](https://heydamir.design/unslop)（[@heydamir](https://x.com/heydamir)，CC BY 4.0）。

### 31.3 实际验证

证据根：`/tmp/import-workspace-review-20261118/`。浏览器连接本地 `127.0.0.1:3000` 开发服务，使用合成登录及拦截的 API 响应；没有调用真实 OCR、写入真实题库或操作生产。

| 检查 | 实际结果与范围 |
| --- | --- |
| 最终完整前端门禁 | `npm-check-final.log`：`npm run check` 退出码 0，TypeScript、177 文件／2103 项 Vitest、ESLint 0 errors／76 既有 warnings、33/33 页面生成及生产构建通过 |
| 定向回归 | `final-targeted.log`：3 文件／29 项通过，覆盖导入页面契约、共享上传会话与 SSE；本轮新增四项旧解析丢弃、修复余题、失败项重试及响应下标映射／重复项标志回归 |
| 后端相关既有改动 | `backend-before.log`：`test_import_sse_metrics.py`、`test_batch_image_stream.py`、`test_import_sse_metrics_compatibility.py` 共 27 项通过／2 既有 warnings；本轮没有新增后端业务修改 |
| 浏览器 | `browser-report.json`：53/53 PASS，未捕获页面异常为 0；`browser-checks.js` 与原始 `browser-output.log` 保留 |
| 交互范围 | 解析快捷键防重入、改原文拒绝旧响应、修复余题单独提交、部分失败仅重试失败项、上传与处理时切页、PDF 排队真实 4–7 页、取消保留草稿且拒绝迟到响应、批量一次上传、终态 watchdog 补偿、示例、科目选择及 forced-colors 下操作入口 |
| 响应式范围 | 三页分别覆盖 1440、1024、390、320 CSS px，无文档级横向溢出、无原生 select、每页一个 h1；不将视口测试等同真实触屏或完整缩放验收 |
| 设计与差异 | Impeccable 有界扫描一次，`impeccable-detect.json` 为 `[]`；目标 TS/TSX 的 `git diff --check` 通过，新 CSS 无行尾空白。保留用户全局文件原有换行，不借机全局格式化 |

基线截图位于 `before/`，最终截图位于 `after/`，包括三页四档视口及 `tasks-queued.png`、`text-parsed.png`。桌面任务页、文本解析结果、窄屏批量页及排队态已实际查看。主区有独立滚动容器，手机截图只展示当前视口，不冒充完整页面长图。

浏览器脚本首轮因“新建导入”匹配到两个同名按钮而停止；限定标题区后完整 53 项通过，没有为定位器改动产品行为。前次完整构建后又修正结果下标与重复项文案，已在最终版本重新执行上述完整门禁；旧日志保留，不用前次构建代表最终源码。

### 31.4 交付边界

切页恢复仅指当前登录壳存续期间的站内导航。上传会话存于内存，未实现刷新／关闭浏览器后的恢复；取消客户端上传也不代表服务端受理后的 OCR 被终止。真实 Admin 会话、真实 OCR／worker／数据库写入、生产、Safari／Firefox、物理触屏及屏幕阅读器未执行验收。

本轮未提交、推送、合并或部署。任务开始时已有三页、共享上传会话、SSE 及相关后端等未提交改动，均保留；同期 `run.sh`、OCR 依赖／兼容文件与诊断日志未被回退或吸收提交。正式 `docs/` 沿用现有忽略规则，不强制暂存；截图、诊断及用户数据保留，本地开发服务继续运行。

## 32. 导入恢复、内容查看与历史重构（2026-11-18）

### 32.1 后端恢复与错误处理

本轮依据用户提供的 `img_20261118_173342_8e13b749 / 1.png` 日志修复失败后的手动重传路径。日志证明远程 OCR 超时，原空 `httpx.ReadTimeout` 的字符串丢失具体原因；补充脱敏异常类型、尝试次数及连接／读取超时预算，没有盲目延长 timeout 或增加重试次数。HTTPX 超时分类依据 [官方文档](https://www.python-httpx.org/advanced/timeouts/)。

原 `/pipelines/{id}/resume` 已存在，问题是空 checkpoint 取值和恢复类型分派不完整。本轮由恢复服务保留原参数、校验原文件及 SHA-256，再进入既有队列。新增 `/batch-image/items/{id}/retry` 每次只重传一个失败原图，复用原 job 和成功项；入队失败按抢占条件恢复原失败字段，避免丢失错误和结束时间。原参数 context 优先、旧队列 payload／checkpoint 回退，信息不足时返回 `IMPORT_RECOVERY_CONTEXT_EXPIRED`，前端引导新建。

实现阶段的独立源码审查发现 v2 不读取原序号、图片／Excel 恢复错误进入通用管线、retry task ID 超过 64 字符、跨 task 的 generation 不能直接比较、异常后执行状态妨碍再次恢复，以及入队补偿丢失原字段，共 6 项；均已修复并加入对应回归。另一次有限闭环审查发现公共 PDF 恢复未适配新的任务交接限制，已在现有 Public 入口接入原子预留及条件补偿，保留创建者权限、PDF 校验和旧 worker 写回守卫；新增实际入口进入 v2 handler 的回归。

该公共恢复 P1 经原审查者有限复核已关闭，结论 `No findings`，仅覆盖该条的原子预留、相同 retry token、条件补偿及旧 owner 撤销；没有重复执行测试，也不扩写成全后端审查通过。前端三项修正的有限复核亦为 `No findings`，新 `useEffectEvent` 订阅调整由最后完整工程门禁覆盖，没有为该内部改写再次跑整套浏览器截图。

### 32.2 前端与历史读模型

沿用现有银白冰蓝的 Operate 界面，不新增依赖、不更换侧栏或 Dashboard。批量图片设置由狭小底栏改为 312px 侧栏，手机顺序重排，增加真实图片缩放；任务与批量页提供服务端分页的题目内容查看，包含普通／多空选项、公式、答案与解析，关闭恢复触发器焦点。去掉重复流程说明，保留文件限制、CSV 路径差异等必要信息。文本解析码统一中文，增加全部／需处理筛选与实际默认科目参数。

历史原本已有批次列表、详情、发布和删除 API。本轮补齐精确批次筛选、详情分页元数据及管线／batch-image 联合历史，包含失败与零题任务。页面以题目批次／处理任务两个视图组织；300ms 防抖搜索、CustomSelect、URL 筛选／分页／详情、来源白名单返回、权限及操作确认均保留。不能将 API 补齐描述成重建全部历史接口。

刷新保留现有快照、题目与文件节点，生成完成不再自动切到质量报告；上传受理前后缩略图 key 保持。独立前端审查复现 3 个 P2：部分成功批次没有历史恢复入口、从历史重传首图后不能选择第二张，以及实色遮罩盖住已加载图片。修正后对这 3 项有界复验，另兼容旧记录缺少 `image_import_id` 的稳定条目 key，确认连续恢复两张不会串文件或成功状态。

### 32.3 实际验证与证据

主要证据根为 `/tmp/import-recovery-20261118/`。浏览器使用本地 `127.0.0.1:3000`，API 为合成响应；后端服务回归使用内存 SQLite、请求替身与外部网络守卫。与真实 OCR 探测分别记录。

| 检查 | 实际结果与边界 |
| --- | --- |
| 最终前端完整门禁 | `npm-check-accepted-final.log` 退出 0：TypeScript、180 文件／2152 项 Vitest、ESLint 0 errors／76 既有 warnings、33/33 页面生成及生产构建通过；`frontend-source-manifest.json` 保存所验收导入范围的源码哈希 |
| 定向回归 | `unit-fixes.log`：5 文件／66 项通过；含同任务重传、成功项不重发、连续不同原图恢复、历史部分成功入口、中文错误码与多空选项查看 |
| 首轮合成浏览器 | `browser-report.json`：58/58 PASS，未捕获页面异常 0；覆盖同任务恢复、SPA、刷新前后几何尺寸一致、内容分页、焦点返回、原图缩放、文本校验与提交，以及四路由在 1440／1024／390／320 CSS px 下无文档级溢出、无原生 select、单一 h1 |
| 三项修复闭环 | `review-closure/review-report.json`：3 项／8 断言通过；连续两张均按各自 item ID 发送原始 File 字节，普通批次只发失败图，成功节点保持挂载，1440px 下两张 PNG 解码且遮罩透明；未无理由重跑原 58 项全套 |
| 后端有限 gate | `/tmp/backend-import-gate-20261118.log`：347 passed／3 warnings，涵盖恢复、历史、v1／v2 worker、OCR client、准入及架构边界；网络守卫拦截 1 次尝试。compileall、全 app Ruff 与修改服务严格 Ruff 通过 |
| 公共恢复补修 | `/tmp/backend-public-resume-gate-20261118.log`：159 passed／1 warning；末次 `/tmp/backend-public-resume-final-20261118.log`：6 项新增恢复回归通过，网络守卫均无拦截；两批与 347 项有重叠，不合计成单次全套数量 |
| 实际 OCR 探测 | `ocr-probe-final.json`：用合成 PNG 通过当前配置的 Windows PaddleX HTTP client 实际识别，success，5 行有效文本，约 0.31 秒；不调用真实题目写入和 LLM |

各次失败日志保留：初次类型检查暴露可空选项／条目 ID 和字面量拓宽；React Compiler 对嵌套可变依赖的手动 memoization 检查失败，改用普通事件函数及 React 19.2 `useEffectEvent` 管理全局粘贴订阅，未关闭规则。最终以上述完整门禁为准。早期截图中图片被实色遮罩覆盖的问题已在闭环截图修正，交付缩略图只认 `review-closure/batch-image-thumbnails-1440.png`。

后端曾尝试全量 pytest，未完成：`/tmp/backend-import-pytest-20261118-final.log` 保留 3946 passed／32 failed／233 skipped 等结果，并在本地 OCR 进程池测试处中止；包括架构历史扫描、OMML、Redis 配置及部署画像等失败。没有将它写成全量通过，亦未借本轮扩大修复无关模块。

### 32.4 边界与交付状态

原失败图片没有再次执行，因此不能宣称附件中那一次超时的根因已消除；实际合成 OCR 成功仅证明当前服务可执行推理。真实 Redis 多 worker 时序、PostgreSQL 行锁／fence、真实题库写入、AI 全链、生产、物理触屏、Safari／Firefox及屏幕阅读器未完成验收。

站内切页复用当前登录壳的内存会话；F5 后可从历史选择原文件恢复，但不自动保存本地 File。上下文过期需新建；批量失败项逐张重传；取消上传不等同停止服务端已受理的 OCR。

本轮未提交、推送、合并或部署。现有用户和前轮改动、诊断、截图与开发数据均保留；未停止用户 3000／8000 开发服务，仅关闭本轮浏览器会话。正式 docs 沿用忽略规则，不强制暂存。

## 33. AI 设置、知识图谱与前端死代码清理（2026-11-19）

### 33.1 AI 设置与登录

`/ai-settings` 四页签（模型／补全／向量／OCR）接入既有 Editorial 版式；配置保存前补全前端校验，未保存时 `beforeunload` 阻止关闭。本轮把同一保护扩展到站内普通锚点跳转：捕获阶段拦截同页链接，`confirm` 确认后才放行。浏览器前进／后退和 `router.push` 仍未拦截，属于已知残留。

登录页失败闪烁来自错误提示与提交态的重排；改为稳定占位后错误只替换文案，不改变布局。Ollama 等不可用状态继续走既有健康检查，不伪装成功。

### 33.2 知识图谱密度与交互

早期先通过减少总览节点、调整簇内参数降低密度；后续用户反馈仍然扎堆。以下为早期参数，当前已由 [自由布局与交互修正](../../frontend/KNOWLEDGE_GRAPH_INTERACTION_2026-11-19.md) 替代：

- 总览 `max_nodes` 由 120 降到 96，聚焦／搜索仍为 56；簇环基础半径乘以 0.82，簇内连线距离系数由 0.36 提到 0.48。
- 标签字号由 10.5／12 降到 10／11.5，并按最小重叠比 `bestRatio` 分层透明度（>0.85 为 0.42，>0.6 为 0.65，>0.35 为 0.82，其余 1）。

用浏览器脚本对实际画布采样（`/tmp/kg-density.mjs`）：修复前 120 节点、缩放 72.5%、最近邻中位距 30.0px、标签重叠 103 对；修复后 96 节点、缩放 87.3%、最近邻中位距 38.6px、无近重叠节点对、标签重叠 47 对。仅验证本机合成数据，不代表生产题库或所有视口。

同轮保留前次已完成的 Obsidian 式交互：父节点半径放大、悬浮高亮节点及其连线（描边而非加粗）、标签固定在节点正下方、滚轮缩放的平滑插值与 `requestAnimationFrame` 合并重绘、导出菜单支持 PNG／JPG／SVG／HTML，并移除顶栏重复的全屏按钮，右下角缩放组件复用同一个全屏开关。

### 33.3 前端死代码清理

删除确认无引用的模块：`review-status-chart.tsx`、`ocr-mode-selector.tsx`、`import-workspace.tsx`（保留仍被导入布局引用的 `import-workspace.css`）、`model-cards.tsx`（与 `model-workbench` 重复的 2090 行旧实现）、`permission-guard.tsx`、`audit-logs/value-renderer.ts`、`knowledge-graph-geometry.*`、`knowledge-graph-layout.*`、`imports/hooks/useImportConfig.ts`。

清理无引用导出：`getTableSegments`、`normalizeFormulaFields`、`question-types` 中的 `getTypeLabel`／`isCanonicalType`／`toSelectOptions`／`FALLBACK_CODES`／`FALLBACK_LABEL_MAP`、`StructuredTableList`、`management-ui` 的 `PremiumSection*`／`PremiumStat`／`PremiumAccent`、`resourceTypeLabel`（保留 `RESOURCE_TYPE_LABELS`）、`collapseEdgesByPair`／`nodeRadius`／`estimatedLabelWidth`、`EditableOption`；`syncDerivedMultiBlankFields` 去掉未使用的 `prev` 参数并同步调用点。

保留：`src/lib/latex-symbols.ts`（`admin-frontend/tests/test-latex-symbols.ts` 使用）、`src/lib/api/types.ts` 中未被页面引用的响应／请求类型（作为后端 OpenAPI 合约镜像）、通用 UI 组件库中暂未使用的导出（设计系统表面）。这些是有意保留，不是遗漏。

### 33.4 验证与边界

| 检查 | 实际结果 |
| --- | --- |
| 完整前端门禁 | `npm run check` 退出 0：TypeScript、182 文件／2160 项 Vitest、ESLint 0 errors／72 既有 warnings、33/33 静态页面与生产构建通过 |
| 未使用符号检查 | `tsc --noUnusedLocals --noUnusedParameters` 通过；独立导出扫描未再发现生产孤立模块 |
| 知识图谱密度 | 见 §33.2 采样数据与 `/tmp/kg-density.png` 截图 |

`/syllabus` 只读版本不可用的标签复选框已隐藏（`606639c1`）。Canvas 键盘节点导航和正式 Playwright e2e 仍未实现；本轮未触碰并行进行的小程序与后端 `study_hub` 改动，未提交、推送或部署。
