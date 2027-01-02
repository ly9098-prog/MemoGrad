# 小程序、用户 Web 与 UI

> 主题导航，更新于 2026-12-29。小程序和 Web 共享后端，但页面/渲染/交互规则不同，不要互相套用。

## 先读

1. [小程序 UI 规则](../frontend/UI_RULES.md)
2. [组件规则](../frontend/COMPONENT_RULES.md)
3. [设计系统](../frontend/DESIGN_SYSTEM.md)
4. [Admin UI 规则](../frontend/ADMIN_UI_RULES.md)

## 客户端形状

- 小程序：原生微信小程序，`app.json` 当前 2 个主包页面 + 12 个分包内 26 页，共 28 个注册页面；`account` 分包包含通知列表与详情。
- 用户 Web 与 Admin 共用 `admin-frontend/`；生产按域名/服务拆分，但源码同仓。
- 小程序主包保持登录/首页；学习、考试、知识、公式、番茄钟、导出在分包。
- 用户 Web 根路径按 Host 分流：Admin Host 进入 `/dashboard`，其他 Host 进入 `/welcome`。`/welcome` 用 Three.js + Theatre.js 呈现四幕产品官网，并提供静态/降级路径与奶蛙互动彩蛋。
- 用户 Web 提供登录、Dashboard、练习、知识点练习（`/practice/knowledge`）、错题、今日复习（`/mistakes/review`）、公式、题库、知识图谱、通知、账号设置；桌面与小程序共用通知数据和已读状态。
- 最新品牌以 `miniprogram/assets/icons/memograd-mark.svg`、Web 静态品牌资源与 README 预览为准；截图/旧 Logo 只作为日期证据。

## 关键规则

| 主题 | 文档 |
|---|---|
| 页面视觉、图标、卡片、导航 | [UI_RULES](../frontend/UI_RULES.md) |
| 组件命名、按钮、标签、跨分包复用 | [COMPONENT_RULES](../frontend/COMPONENT_RULES.md) |
| Token、颜色、字体、圆角、阴影 | [DESIGN_SYSTEM](../frontend/DESIGN_SYSTEM.md) |
| 题干/选项/LaTeX/图片渲染不变性 | [render-invariant](../frontend/render-invariant.md) |
| 页面转场分类 | [ROUTE_TRANSITIONS](../frontend/ROUTE_TRANSITIONS.md) |
| 冷启动恢复 | [LAUNCH_RESUME](../frontend/LAUNCH_RESUME.md) |
| 公式阅读器 | [FORMULA_READER_UI](../frontend/FORMULA_READER_UI.md) |
| 用户 Web 登录 | [USER_WEB_AUTH](../frontend/USER_WEB_AUTH.md) |
| 站内、邮件与双通道通知 | [通知中心契约](../backend/notifications.md) |
| Admin 设计系统实施记录（历史） | [ui-refactor/design-system](../ui-refactor/design-system.md) |
| 学习统计页历史规划（已拆分） | [DASHBOARD_UI_OPTIMIZATION_PLAN](../frontend/DASHBOARD_UI_OPTIMIZATION_PLAN.md) |

## 当前基础样式（节选）

- 小程序页面默认背景：`#F8FAFF → #EEF5FF`；正文 `#18233A`（`miniprogram/app.wxss`）；微信窗口/导航默认背景 `#F4F4EE`（`miniprogram/app.json`）。全局 `.color-*` / `.bg-*` 等工具类已移除，页面配色由局部 WXSS 定义，`styles/tokens.wxss` 只保留少量共享原语。
- Admin 内容主题：`--admin-canvas: #f3f7fb`、`--admin-ink: #152b3b`、`--admin-primary: #25638a`。
- 精确值以 `miniprogram/app.wxss`、`miniprogram/styles/tokens.wxss`、`miniprogram/app.json`、`admin-frontend/src/app/globals.css` 为准。

## 验证边界

- 小程序没有统一 `npm test`；测试是独立 Node 脚本，修改渲染后还需微信开发者工具编译和真机/模拟器验收。
- 当前静态计数为 395 个顶层小程序 `tests/test-*.js` 脚本（顶层 JS 合计 398 个），管理端为 253 个 Vitest 测试文件；管理端测试入口是 `npm run typecheck`、`lint`、`test`，构建改动再加 `npm run build` 或 `npm run check`。
- 设计/截图证据在 `frontend/evidence/`、`ui-refactor/evidence/`；它们是日期证据，不等于当前页面。
