# P5 Admin 路由扫描（2026-11-15）

## 范围

- 视口：1440×1000、768×900。
- 29 个入口：28 个静态 Admin 路由 + 当前存在的 `/formulas/290`。
- 共 58 次加载；使用本地 Admin `:3000`、本地 Backend `:8000` 和开发管理员会话。

## 结果

- 导航错误：0。
- 文档级横向溢出：0。
- pageerror：0。
- HTTP 200：58/58。
- Console error：2 次，均为 `/imports/maintenance` 在两个视口中的既有 `GET /api/admin/v1/imports/pipelines` 404。

## 边界

该扫描只证明页面可达、无文档级横向溢出和无运行期异常；不证明真实写操作、完整权限组合、独立 QA 或生产环境通过。完整 JSON 位于 `/tmp/ui-refactor-current/p5-route-scan-2026-11-15.json`。
