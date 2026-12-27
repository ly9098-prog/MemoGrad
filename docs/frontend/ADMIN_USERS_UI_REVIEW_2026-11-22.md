# 管理员目录界面优化与共享控件验收

日期：2026-11-22。范围：参照 `/app-users` 优化 `/admin-users`，不更改后端 API、鉴权域或权限策略。

## 实现

- 两页共同使用 `components/admin/directory-controls.tsx` 的搜索框、筛选标签、分页与搜索快捷键；已有 ManagementPage、ManagementPageHeader、MetricStrip、MetricCard、CustomSelect、StatusBadge 继续复用。
- 管理员筛选使用现有 DateRangePicker 与日历组件替代两个原生日期输入；通过可选 dateLabel 区分创建日期与普通用户注册日期，原默认行为不变。查询仍使用北京时间日期转 UTC 起止时间的现有工具函数。
- 搜索支持清空和 `/` 聚焦；输入框、可编辑区域、菜单及弹窗内不抢焦点。角色、状态、关键词和日期支持逐项移除及全部重置。
- 页头集中刷新与新建操作，列表加载使用现有骨架和 aria-busy，不再弹出全屏加载遮罩。
- ID 合并到账号名称旁，补充用户名和创建时间，保留角色、状态、登录时间及 IP。管理员安全操作、超级管理员保护和权限判定保持原实现。
- 选择反馈与取消选择、错误重试及空结果清除筛选入口可见；分页与条数选择和普通用户页共用交互。移动端统计为双列，表格在自身区域内横向滚动。

## 验收

- `npm run check` 退出码 0：类型检查、Lint（0 error / 73 项既有 warning）、194 文件 / 2271 项测试、生产构建通过。
- 新增 6 项共享控件回归测试，覆盖搜索回调、快捷键提示、标签移除、分页边界与回调、日期无障碍名称；原 22 项身份/页面合约测试通过。
- Impeccable 静态检测结果为空；`git diff --check` 通过。
- Playwright 使用本地模拟 API 与 27 个管理员样例；未使用真实用户或生产写接口，模拟写请求数为 0。
- 验证受保护管理员所有安全操作禁用、搜索清空、角色标签移除、菜单内不抢焦点、日期查询参数、分页、行选择取消、编辑弹窗、列表 503 后重试、空结果重置及普通用户页共享搜索回归。
- 桌面 1440px 控件同排对齐、编辑按钮文字不换行；390px 窄屏文档无横向溢出、日历在视口内、统计双列、新建弹窗完整位于视口内。
- 本地截图：`/tmp/admin-users-unified-desktop.png`、`/tmp/admin-users-unified-mobile.png`。临时路径仅供本机验收，不作为长期制品。

## 发布状态

本文位于当前被 Git 忽略的 docs 目录，不随源码提交自动进入远端。

## 审查、清理与发布进度

- 用户补充授权：代码审查、修复、清理死代码、提交并更新部署；未授权 GitHub 推送或数据库迁移。
- 独立 review-agent 对全部 5 个文件完成只读审查，结论为 No findings；未发现新引入的实际缺陷或可明确删除的遗留死代码。审查者的索引快照较旧，已通过当前源码补核，不以其旧索引证明完整调用覆盖。
- 共享抽取已移除两页重复搜索/分页渲染、普通用户页原 FilterChip 和重复快捷键监听，管理员页原生日期输入及全屏加载遮罩移除；无闲置 import、无额外业务删除。
- 提交 `9e77121f68959afcdc6d002e38b04f2ef49f280b`：5 个源码/测试文件，维护者身份保持，无 AI attribution，提交后工作区干净。
- 提交前全量 `npm run check` 通过：194 文件 / 2271 项测试、Lint 0 error / 73 项既有 warning、类型检查和生产构建通过；本轮定向类型检查、5 文件 ESLint 与 diff 检查再验通过。
- 生产只读盘点：Admin/Web 修订为 `c692ab41`，8 个业务容器运行正常，readiness 为 ok 且 degraded=false，数据库仍为 v26；根分区剩余约 7.6GB。
- 发布范围仅 Admin/Web 共享前端，包含前一轮已提交 `a9bcc466` 的共享下拉白边修复；后端三角色、数据库、Nginx/Compose 模板和凭据配置不变。
- 发布备份目录 `<backup-dir>/admin-users-ui-20261122-9e77121f`：已保存发布前源码、镜像回退标签、两侧旧静态资源、容器清单与配置哈希。
- 固定提交归档 SHA-256：`5711f1b6043186939fcc4563f0f3fd3d273494a2e17ccaabdfd1529a53de650b`。镜像构建使用现有 1 核 / 1792MiB 限额 builder；构建中的线上前端仍保持旧版本。
- 2026-11-22 19:22（Asia/Shanghai）完成生产切换：Admin/Web 共用镜像 `sha256:d339704e0e35d0d154dfe67aa59659ff1c0ca5d5eab1912534a90bdefdb0b242`，BUILD_ID 为 `1-H5628jKgv6POgXvP6dV`；两容器重启数均为 0。
- 发布后核验：旧静态资源 Admin/Web 各 176 个逐文件本机响应哈希一致；新静态资源公网抽样 8 个通过；四域鉴权/路由检查 18/18 通过；Admin 登录、`/admin-users`、`/app-users`、用户登录和 API 健康检查均为 200；未登录 Admin API 边界符合预期；readiness `ok` 且 `degraded=false`；数据库仍为 `v26_user_client_boundary`。
- 公网浏览器未登录验收确认 `/admin-users` 与 `/app-users` 均正确跳转 Admin 登录并保留 `next`，用户登录页正常加载，静态资源失败数为 0；未执行真实账号登录或写操作。
- 最终生产修订记录为 `.deploy-revision-frontend=9e77121f68959afcdc6d002e38b04f2ef49f280b`，全量后端修订 `.deploy-revision=327d72c9` 保持不变。回滚目录为 `<backup-dir>/admin-users-ui-20261122-9e77121f`，仅恢复前端源码和 Admin/Web 镜像，不修改数据库。
