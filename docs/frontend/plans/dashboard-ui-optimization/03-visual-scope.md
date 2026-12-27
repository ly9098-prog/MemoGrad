# 学习统计页 UI 规划 · 视觉规范与范围

## 第四部分：视觉规范与实施边界

> [返回文档总览](../../DASHBOARD_UI_OPTIMIZATION_PLAN.md)

## 七、视觉设计规范

### 1. 色彩

继续使用项目现有设计系统：

```text
页面背景：#F7F5F0
卡片背景：#FFFFFF
主色：#5B7B9A
主色浅背景：#EDF1F5
成功色：#6B9B6B
成功浅背景：#EFF5EF
警告色：#C49A6B
警告浅背景：#F5F1EB
风险色：#C47A7A
风险浅背景：#F5EFEF
主文字：#2D3E50
次文字：#6B7B8D
提示文字：#9AABBA
边框：#E8E5E0
```

### 2. 圆角

建议：

```text
页面主卡片：24rpx - 28rpx
普通卡片：20rpx - 24rpx
小标签：999rpx
图表容器：20rpx - 24rpx
```

### 3. 阴影

采用轻阴影：

```text
0 6rpx 28rpx rgba(43, 60, 80, 0.06)
```

避免：

- 多层重阴影
- 强浮层感
- 玻璃拟态 blur
- 强科技大屏光效

### 4. 字体层级

建议：

```text
页面标题：38rpx - 44rpx
模块标题：30rpx - 32rpx
核心数字：34rpx - 44rpx
正文说明：24rpx - 26rpx
辅助文字：20rpx - 22rpx
```

### 5. 图表风格

图表应：

- 低饱和
- 简洁
- 有文字说明
- 不只依赖颜色
- 不过度装饰
- 保持移动端可读

---

## 八、实施范围

### 允许修改

```text
miniprogram/pages/dashboard/dashboard.wxml
miniprogram/pages/dashboard/dashboard.wxss
miniprogram/pages/dashboard/dashboard.js
```

### 必要时可参考但不优先修改

```text
miniprogram/styles/tokens.wxss
miniprogram/styles/components.wxss
```

除非发现 dashboard 必须依赖新增通用样式，否则不建议扩大范围。

---

## 九、禁止修改范围

本轮禁止修改：

```text
backend/
miniprogram/utils/api.js
miniprogram/pages/practice/
miniprogram/pages/import/
miniprogram/pages/import-batch/
miniprogram/pages/wrong-book/
miniprogram/pages/wrong-detail/
miniprogram/components/math-question/
miniprogram/components/mp-html/
```

禁止原因：

- 本轮聚焦学习统计页。
- 不应影响刷题、错题、导入、OCR、AI 分析等业务链路。
- 避免引入不必要回归风险。

---

## 十、实现原则

### 1. 不新增依赖

不引入：

- ECharts
- F2
- AntV
- icon 库
- npm 图表库

图表使用微信小程序原生 Canvas 绘制。

### 2. 不改业务接口

保持：

```js
api.get('/stats/dashboard')
```

不改：

- API 路径
- 请求参数
- 数据结构来源
- 登录鉴权逻辑

### 3. 只做展示字段预处理

允许在 `dashboard.js` 中增加展示辅助字段，例如：

```js
_accPct
_accClass
_sharePct
_color
_shortDate
_viewRatePct
_abandonRatePct
```

这些字段只用于页面展示，不影响业务数据。

### 4. 保留关键小程序绑定

必须保留：

```text
wx:if
wx:for
wx:key
canvas-id
id
bindtap
```

尤其是 canvas：

```text
subject-donut-canvas
trend-line-canvas
```

如果后续新增图表，应明确 canvas-id，不与现有 canvas 冲突。

---
