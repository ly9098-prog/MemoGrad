# 独立 QA 尝试与修正后验收（2026-11-15）

> 结论：**独立 QA 最终签收 BLOCKED**。首轮独立代理产出了 90 条路由矩阵原始证据；后续两次独立代理未在时限内交付最终报告。修正后的交互 harness 由主代理执行并通过，但这只能作为产品验证，不能冒充独立签收。

## 1. 执行范围

- 隔离环境：真实 FastAPI + Next.js 16.4.6 + 临时 SQLite，仅合成数据。
- 命令门禁：`cd admin-frontend && npm run check`。
- 路由矩阵：30 个 Admin 入口 × 1440/768/390，共 90 次加载。
- 交互：登录/登出、未登录重定向、侧栏展开、题目详情 Dialog、角色权限矩阵、审计日志抽屉/分页、导入表单门禁、移动菜单、canonical 试卷详情。
- 未访问生产，未部署、未迁移、未写生产数据。

## 2. 命令结果

| 项目 | 结果 |
| --- | --- |
| `npm run check` | 退出码 0 |
| TypeScript | PASS |
| ESLint | 0 error / 137 既有 warning |
| Vitest | 158 个测试文件 / 1913 项通过 |
| Production build | PASS，Next.js 16.4.6，33 条路由，约 48.28s |

## 3. 路由矩阵

| 分类 | 数量 | 说明 |
| --- | --- | --- |
| 干净通过 | 84 | 无 Console/page/HTTP 错误，无文档级横向溢出 |
| 通过但有既有问题 | 3 | `/imports/maintenance` 的 pipelines 查询 404，页面本身 200 |
| 原脚本误判 | 3 | `/exams/1` 是历史 numeric ref，会跳到 public UUID；不是产品失败 |
| 修正后产品失败 | 0 | 未发现新的 UI 回归 |

canonical 试卷详情 `/exams/75068298458c4815b8f71966144e2057` 在 1440/768/390 均通过：标题“试卷管理”、合成内容存在、无 Console/page/HTTP 错误、无横向溢出。

## 4. 关键交互

| 交互 | 结果 |
| --- | --- |
| 未登录访问 `/dashboard` | PASS，重定向 `/login?next=%2Fdashboard` |
| 错误登录 | PASS，显示“用户名或密码错误”；401 为预期认证探测 |
| 正常登录 | PASS，进入 `/dashboard`，0 Console/page/HTTP 错误 |
| 桌面侧栏分组展开并进入 `/app-users` | PASS |
| 390px 移动菜单展开并进入 `/app-users` | PASS，菜单关闭 |
| 题库搜索 + 详情 Dialog + Escape + 焦点返回 | PASS |
| 角色矩阵：超管锁定、非超管脏状态、保存确认取消、重置 | PASS |
| 审计日志筛选、详情抽屉、Escape、分页 | PASS，第 1/9 页到第 2/9 页 |
| 导入任务空值门禁 | PASS，按钮 disabled |
| canonical 试卷详情三档视口 | PASS |

## 5. 主题与限制

- 深色主题：**N/A**。当前源码没有 `.dark`/`dark:` 主题实现，只有浅色主题在范围内；未伪造双主题通过。
- 独立 QA：**BLOCKED**。首轮独立代理产出原始路由矩阵，但未交付最终报告；后续两次独立代理超时。
- 生产登录后的权限/CRUD/真实数据审核：**BLOCKED**，缺少生产管理员凭据，且未获生产写入授权。
- 生产发布/最新 UI 部署：**NOT_EXECUTED**。

## 6. 已知问题

1. `/imports/maintenance` 的 `GET /api/admin/v1/imports/pipelines` 返回 404；后端 `admin_imports.py` 将 `GET /{batch_id}` 注册在 `GET /pipelines` 之前，属于既有路由顺序问题。
2. 生产 admin 最近 24 小时日志出现 185 次 `The Server Reference ID did not match the expected format. Received "x".`；原因未确认，未在本次 UI 范围修复。

## 7. 证据

- `qa-2026-11-15-independent-route-matrix.json`
- `qa-2026-11-15-corrected-interactions.json`
- `qa-2026-11-15-independent-npm-check.log`
- `qa-2026-11-15-independent-shared-ui-review.json`
- `qa-2026-11-15-independent-final-*.png`
