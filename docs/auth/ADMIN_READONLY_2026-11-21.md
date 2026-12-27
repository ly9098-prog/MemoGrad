# 普通用户只读浏览：历史独立只读方案

> 日期：2026-11-21（Asia/Shanghai）
> 状态：**已被“复用 Admin API + 方法/路径白名单 + 安全投影”取代，不再作为现行实现或目标架构。**
> 本文保留为历史记录，说明上一轮本地方案为何被收敛；当前行为以代码、[multi-identity-auth.md](multi-identity-auth.md) 和 Admin/API 文档为准。

## 1. 历史方案

上一轮曾实现第三套 `memograd-admin-readonly` 身份域：

- 独立 JWT secret、audience、access/refresh 与 `admin_readonly_refresh_token` Cookie。
- 用户 Web 经 `/admin-bridge` 创建 60 秒一次性 PKCE 交接 code，Admin `/readonly/complete` 兑换只读会话。
- `/api/admin/v1/readonly/questions*`、`/readonly/knowledge*` 专用业务路由与安全投影。
- Admin 前端独立的 `/readonly/start`、`/readonly/complete`、只读题库组件和只读 auth store 分支。

该方案能隔离权限，但复制了业务 API、认证会话与页面组件，增加长期维护和回归成本。用户提出的原则是：只读 token 可以继续使用同一 API client，刷新走各自身份域；权限控制应由后端白名单和投影完成，不应为只读再建一套业务接口。

## 2. 当前替代方案

### 身份与会话

- Admin 仍使用 `/api/admin/v1/auth/*` 与 Admin refresh Cookie。
- 普通用户仍使用 `/api/v1/auth/web/*` 与用户 Web refresh Cookie。
- 两类 token 分别验证，不共享 secret、audience、Cookie 或 RBAC；不存在 `admin_readonly_*` 身份。

### 统一读取入口

`backend/app/core/admin_read_access.py` 先尝试 Admin token，Admin 继续检查原 RBAC；失败后再独立验证普通用户 token，并只允许以下方法与路径：

| 方法 | 路径 |
| --- | --- |
| GET | `/api/admin/v1/questions` |
| GET | `/api/admin/v1/questions/subject-options` |
| GET | `/api/admin/v1/questions/{int}` |
| GET | `/api/admin/v1/knowledge/subjects` |
| GET | `/api/admin/v1/knowledge/graph` |

白名单外接口对普通用户返回 403，普通用户请求 `HEAD` 也不在允许范围。普通用户列表强制 `review_status=approved`、`is_active=true`，忽略 `import_batch_id`，关闭 OCR/源文件/来源文件名内部搜索；详情先按可见性查询，未审核或停用题返回 404。

### 安全投影

- 普通用户使用 `backend/app/schemas/admin_read_access.py`，并通过 `sanitize_question_content` 移除 `source_snapshot_url`、`visual_regions` 等 OCR/视觉元数据；响应不返回导入批次、源文件、审核/审计时间、图谱置信度、来源与诊断字段。
- Admin 响应模型与权限行为保持原样。
- 前端复用原题库、图谱页面，仅按 `accessMode` 隐藏写、导出、版本历史、勾选和批量操作。

### 前端

- 用户登录、账号中心、协议页、题库与图谱已进入 `admin-frontend/`。
- 用户 API 使用 `scope: "user"` 请求 `/api/v1`，Admin API 使用默认 `scope: "admin"` 请求 `/api/admin/v1`。
- 普通用户刷新走 `/api/v1/auth/web/refresh`，Admin 刷新走 `/api/admin/v1/auth/refresh`。
- 旧的 `/readonly/*` 路由、独立 refresh、交接页面、只读题库组件和对应测试已删除。

## 3. 历史验证与当前边界

历史方案曾记录的后端 72 项、扩展 153 项、Admin 2219 项和用户 Web 18 项测试，只证明当时那套独立只读实现，不代表当前方案。当前方案的验证结果见 [prompts/tasks/current_task.md](../../prompts/tasks/current_task.md)。

当前仍未验证：

- 真实生产双域浏览器中的 Cookie、Origin、反向代理和 CSP。
- 真实微信小程序码、开发者工具、真机扫码和已发布版本页面路径。
- 真实 GitHub OAuth 成功回调与 SMTP 收件箱。
- 生产切换、`web-frontend/` 退役与回滚演练。

本文件不构成上线结论；未提交、未推送、未部署。
