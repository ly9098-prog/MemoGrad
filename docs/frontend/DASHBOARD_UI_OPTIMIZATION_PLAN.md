# 学习统计页 UI 优化规划文档

> **Status:** historical UI planning/design input, not current implementation or a work order; current operational rules are `docs/frontend/ADMIN_UI_RULES.md`, `docs/frontend/UI_RULES.md`, and `docs/ui-refactor/design-system.md`. Note it targets the mini-program dashboard where applicable, not Admin.

## 文档导航

原文第一至十三节已按顺序拆分；本页保留标题、导航和第十四节最终推荐方案。正文未改写。

- [00 背景、目标与当前问题](plans/dashboard-ui-optimization/00-overview.md) — 任务背景、核心目标、当前页面存在的问题（原文 1-238 行）
- [01 可优化项与优先级](plans/dashboard-ui-optimization/01-priorities.md) — P0 / P1 / P2（239-447 行）
- [02 图表方案与页面结构](plans/dashboard-ui-optimization/02-charts-and-structure.md) — 推荐图表方案、推荐页面结构（448-694 行）
- [03 视觉规范与实施边界](plans/dashboard-ui-optimization/03-visual-scope.md) — 视觉设计规范、实施范围、禁止修改范围、实现原则（695-882 行）
- [04 风险、验证与执行顺序](plans/dashboard-ui-optimization/04-risks-validation.md) — 风险评估、验证清单、建议执行顺序（883-1058 行）

## 十四、最终推荐方案摘要

本次学习统计页推荐采用：

```text
顶部：轻量学习数据 Hero + 总正确率进度环
今日：四项今日表现卡
趋势：折线 / 面积图 + 摘要卡 + 时间轴
学科：环形图 + 学科列表
对比：横向柱形图展示各科题量
行为：水平进度条展示查看答案率 / 放弃率
风险：复习风险卡片，突出优先级
```

设计风格采用：

```text
暖白背景
蓝灰主色
低饱和图表
轻阴影卡片
清晰信息层级
专业学习产品氛围
```

实施策略：

```text
先确认方案
再改 dashboard 页面
不新增依赖
不改业务逻辑
不影响刷题 / 错题 / 导入 / AI 分析链路
```

---

## 相关链接

- [[docs/frontend/UI_RULES.md|UI_RULES]] — 小程序 UI 规则
- [[docs/frontend/COMPONENT_RULES.md|COMPONENT_RULES]] — 组件规范
- [[docs/frontend/DESIGN_SYSTEM.md|DESIGN_SYSTEM]] — 设计系统
- [[docs/frontend/render-invariant.md|render-invariant]] — 渲染不变性
- [[docs/project/ROADMAP.md|ROADMAP]] — 现行范围
