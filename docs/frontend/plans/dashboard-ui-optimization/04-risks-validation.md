# 学习统计页 UI 规划 · 风险与验证

## 第五部分：风险评估、验证清单与执行顺序

> [返回文档总览](../../DASHBOARD_UI_OPTIMIZATION_PLAN.md)

## 十一、风险评估

### 1. Canvas 真机渲染风险

风险：

- canvas 尺寸获取失败
- 微信开发者工具正常但真机不显示
- 高 DPI 下模糊
- 页面 setData 后绘制时机不稳定

控制方式：

- 使用 `wx.createSelectorQuery().in(this)` 获取尺寸。
- 在 `setData` callback 后绘制。
- 必要时用短延迟等待布局完成。
- 空数据时不绘图。

### 2. 小屏横向溢出风险

风险区域：

- 学科 legend
- 趋势时间轴
- 三列摘要卡
- KPI 数字过长

控制方式：

- 使用 `min-width: 0`
- 文本必要时 ellipsis
- 数字使用较小 compact 样式
- 避免固定过宽布局

### 3. 图表信息过载风险

风险：

- 同一区域展示太多指标。
- 折线、柱形、卡片全部堆在一起。
- 用户不知道重点。

控制方式：

- 每个模块只表达一个主要问题。
- 图表下方摘要不要超过 3 个。
- 辅助说明使用短句。

### 4. 风格偏离风险

风险：

- 过度科技感
- 过度 AI 化
- 强渐变
- 高饱和色
- 装饰图形抢数据

控制方式：

- 使用现有设计系统色。
- 保持暖白背景。
- 使用轻阴影。
- 不使用深色大屏风格。

---

## 十二、验证清单

### 1. 静态验证

需要检查：

```bash
node --check miniprogram/pages/dashboard/dashboard.js
```

```bash
git diff --check -- miniprogram/pages/dashboard/dashboard.wxml miniprogram/pages/dashboard/dashboard.wxss miniprogram/pages/dashboard/dashboard.js
```

检查关键内容：

- 无 WXML 明显语法错误。
- 无 WXSS trailing whitespace。
- JS 无语法错误。
- canvas-id 未写错。
- 没有误改 API 请求。
- 没有新增依赖。

### 2. 小程序开发者工具验证

需要验证：

- 学习统计页能正常打开。
- 加载态正常。
- 数据加载成功后页面正常渲染。
- 学科环形图正常绘制。
- 趋势折线图正常绘制。
- 空数据时不报错。
- 页面无横向滚动。
- 卡片间距正常。
- 小屏下文字不明显挤压。

### 3. 真机验证

建议真机检查：

- canvas 是否清晰。
- 滚动是否流畅。
- 卡片阴影是否过重。
- 趋势时间轴是否拥挤。
- 图表颜色是否可读。
- 顶部 Hero 是否与页面整体融合。

### 4. UI/UX 验证

检查：

- 信息层级是否清晰。
- 用户能否快速看懂今日表现。
- 用户能否看懂近 7 天趋势。
- 用户能否看出学科分布。
- 用户能否识别复习风险。
- 是否避免只靠颜色表达状态。
- 页面是否符合简洁、专业、现代、学习产品氛围。

---

## 十三、建议执行顺序

### 第一步：确认规划

先确认本规划是否符合预期。

确认内容包括：

- 页面结构是否认可。
- 图表方案是否认可。
- 是否增加“各科做题对比”横向柱形图。
- 是否保持当前浅色设计系统，不做深色主题。
- 是否继续只改 dashboard 页面。

### 第二步：实施 Dashboard 重构

确认后执行：

1. 调整 `dashboard.wxml` 页面结构。
2. 调整 `dashboard.wxss` 视觉样式。
3. 必要时调整 `dashboard.js` 展示字段与 canvas 绘制。
4. 保持业务逻辑不变。

### 第三步：静态检查

执行：

```bash
node --check miniprogram/pages/dashboard/dashboard.js
```

```bash
git diff --check -- miniprogram/pages/dashboard/dashboard.wxml miniprogram/pages/dashboard/dashboard.wxss miniprogram/pages/dashboard/dashboard.js
```

### 第四步：回归说明

输出：

- 修改了哪些文件。
- 每个区域如何优化。
- 哪些地方未修改。
- 哪些验证已通过。
- 哪些需要在微信开发者工具 / 真机确认。

---
