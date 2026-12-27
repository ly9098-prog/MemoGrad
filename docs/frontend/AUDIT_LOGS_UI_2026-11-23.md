# 审计日志页面与目录控件统一

范围：参考 `/app-users` 优化 `/audit-logs`，仅调整管理端呈现与查询交互，不改后端接口、权限、数据库或审计写入行为。

## 已实现

- 页头复用 ManagementPage、ManagementPageHeader，刷新集中在页头；主卡片复用 Card，结果筛选使用「全部记录 / 操作成功 / 操作失败」，不虚构缺少接口支持的分组统计。
- 复用 DirectorySearch、FilterChip、DirectoryPagination、useDirectorySearchShortcut、CustomSelect 和 DateRangePicker，不引入依赖，不复制搜索、日历或分页组件。
- 搜索维持 200 字符限制与 300ms 防抖；输入及时同步，清空或重置取消未提交搜索，避免旧计时器恢复已清除的关键词。弹窗、下拉或日历内不抢 `/` 焦点。
- 操作、资源、级别、结果、关键词与日期可逐项移除。操作日期仍按北京时间零点转 UTC，结束日期用次日零点的排他上界，保持既有契约。
- 原纵向记录列表改为语义化表格，集中显示操作与摘要、操作人、关联资源、级别、结果、时间/IP 和详情；资源优先显示已有中文映射，未知类型回退原标识。操作名称与详情按钮都打开原有抽屉。
- 分页复用现有 buildPagination，支持 10/20/50/100 条；切换条数和提交筛选回到第一页。保留缓存刷新、骨架、错误重试和筛选空态；空态不放在宽表格内部，避免窄屏提示位于可视区之外。
- 表格在自身区域横向滚动，移动端筛选堆叠；详情抽屉补充标题与显式关闭按钮。

## 本地验证

- 审查修复后的全量类型、Lint、测试与生产构建流程通过：197 个测试文件、2303 项测试；Lint 0 error / 72 项既有 warning。
- 收尾后定向 3 文件 / 41 项测试与类型、变更文件 ESLint、生产构建通过。
- Impeccable 机械检测返回空结果，Git diff 空白检查通过。
- Playwright 使用本地开发服务与 43 条合成审计数据，没有连接生产或使用真实账号、没有审计写请求。验证搜索快捷键、清空、待提交搜索重置、结果标签、分页、每页条数、详情开关、日历边界、资源筛选参数、503 重试恢复、窄屏文档无横向溢出与表格局部滚动。
- 截图与执行证据在本地 `/tmp/audit-after-desktop.png`、`/tmp/audit-after-mobile.png`、`/tmp/audit-ui-check-result.txt`、`/tmp/audit-ui-final-result.txt`。临时路径不作为远端长期制品。

## 代码审查与修复

- 独立 code-reviewer 只读审查发现两项缺陷：缓存占位期间能点击旧分页，可能将缩小后的筛选结果带到不存在的页；具名但无 ID 的历史操作者被误标为系统操作。
- 共享 DirectoryPagination 新增可选 disabled，默认保持原行为；审计列表在 isFetching 时禁用所有分页按钮，避免使用过期页数。姓名先 trim，只有 ID 与有效姓名都缺失才显示系统操作，具名无 ID 显示「未记录 ID」。
- 4 项新增回归用例先复现失败，再修复通过；定向 2 文件 / 22 项测试通过，独立复核结果为 No findings。
- 清理被共享控件替代的搜索状态、计时器和分页渲染，以及不再使用的刷新 props、状态下拉选项与导入；未扩展删除范围。
- 最终生产构建的 Playwright 合成 API 回归通过：43 条数据，延迟筛选期间全部分页禁用，结果缩小到 1 页后恢复；历史操作者标识、搜索重置、筛选、分页、条数、详情与 390px 布局均通过。审计 API 写请求为 0；证据见发布目录中的 audit-reviewed-browser-result.txt。
- 分页修复与 [TanStack Query 官方分页文档](https://tanstack.com/query/latest/docs/framework/react/guides/paginated-queries) 对缓存占位期间禁用不可靠导航的建议一致；本页采用更严格的请求期间全部禁用。

## 提交与生产交付

- 本地提交：`caf6e3a3808f32249640e8d2768958db6b68f855`，仅 9 个管理端源码/测试文件，未推送。保留并行后端、微信小程序及 clean-wsl-memory.sh 的无关工作区改动。
- 按本轮明确授权仅更新 admin/web。镜像 `sha256:e285d8612bf40aa4a2baa38ebcd4922c29d3868e6e3d8b4226d8bd27c4b39b19`；BUILD_ID `t1pyQIsVYhT3oSQHT0rkn`。本地构建显式设置两个生产 Web 域名；94 个当前 JS 不含 localhost/127.0.0.1:8000，API 保持同源。
- 制品上传 SHA256 通过；隔离容器预检 4 个页面与 203 个静态文件通过。新镜像合并旧静态资源，39 个仅旧版本使用的静态路径保留。
- 生产两域共 406 项静态 HTTP/哈希校验、18 项域名边界检查通过。Admin/Web 两容器 restart=0；其他 6 个服务的容器 ID、镜像、StartedAt、restarts 与配置哈希均保持。仅 graceful reload Nginx，未改配置、未更新后端、未执行迁移。
- 真实公网无会话浏览器：Admin 审计页跳转 `/login?next=%2Faudit-logs`；用户登录页只请求本身份域 refresh；预期 401。分别检查 25/14 个当前引用 JS，页面异常、CSP 错误与开发地址请求均为 0。后端内部 readiness 200、status=ok、degraded=false。
- 未使用真实账号验证生产登录后的审计数据；本地合成数据流程与真实公网未登录边界验收不可混同。
- 发布证据、源码/静态备份与制品位于生产 `<backup-dir>/audit-ui-20261123-reviewed/`。回滚镜像为 `deploy-admin:before-audit-ui-20261123`、`deploy-web:before-audit-ui-20261123`，本轮未清理这些证据与资源。
- 文档目录被 Git 忽略，本文不随源码提交。

## 筛选栏同排布局优化（已发布）

- 用户反馈日期被固定分到第二行，宽屏搜索与下拉之间留白过大。本轮按“提交并更新部署”授权，仅调整筛选栏布局并更新 admin/web。
- 搜索、操作、资源、级别、操作日期和重置进入同一个命名容器网格。筛选区实际宽度达到 64rem 时六项同排；40–64rem 分成两行；更窄时按阅读顺序堆叠，资源与级别并排。控件统一 40px 高、12px 间距，已选标签仍独立位于下方。
- 局部覆盖共享搜索框最大宽度和日期按钮视口固定宽度，不改共享组件与其他页面；操作/资源收起时隐藏英文标识，菜单内仍保留标识及搜索能力，避免窄屏中文被挤掉。
- 类型检查、全量 Lint（0 error／72 warning）、197 文件／2304 项测试通过；新增同一筛选组的结构及重置回归测试；Impeccable 机械检测无发现。
- 本地合成 API 浏览器覆盖 320–2400px 的 11 个视口，以及已选长操作、资源、双日期、文字放大和日历关闭/重置。验证宽容器六控件同排、无文档横向溢出、中文资源名称仍可见，日期请求仍携带原 from/to 参数。没有访问生产数据。
- 生产制品在本地再次回归：布局检查全部通过；原审查回归 13 项通过、审计 API 写请求为 0。
- 提交 `73fc9621184391f02ef2595a6f25872ef82ea480`，仅 2 个管理端文件，未推送。
- 仅更新 admin/web：镜像 `sha256:c1bab1f529dda8be9d8bdb5838d195696c44f5d9635d15562fea257728ad55be`，BUILD_ID `z5SF-TshIdn9J2HyNj61N`。隔离预检 4 页面／208 静态通过；两域 416 项静态 HTTP／哈希、18 项域名边界通过，44 个旧版本专用静态路径保留；两容器 restart=0、日志错误 0，其他 6 个服务与配置哈希不变。真实公网无会话浏览器分别只请求自身身份域 refresh（预期 401），25／14 个当前 JS 无页面异常、CSP 错误或开发地址请求；后端 readiness 200、未降级。
- 未使用真实账号验证生产登录后的筛选布局；本地合成截图不是生产验收。证据与截图：`<backup-dir>/audit-layout-20261123/`（含 `audit-layout-artifact-layout.txt`、`audit-layout-artifact-functional.txt`、`audit-filter-layout-desktop.png`、`audit-filter-layout-mobile.png`）。回滚标签 `deploy-admin:before-audit-layout-20261123`、`deploy-web:before-audit-layout-20261123`。
