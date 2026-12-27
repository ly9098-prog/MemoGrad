# 小程序第二轮视觉优化与代码审查

日期：2026-11-20。基线：`7dadec8c7ea42cfdeb11d98c977c99daa426a57c`，开始时工作区干净。

## 审查与范围

用户要求先审查、再联网调研进行第二轮优化、最后提交。独立 reviewer 对上一提交相对
`d3a2508e` 的完整 35 路径重新审查，结论 **No findings**，固定快照定向 134 项通过。
该结论仅覆盖上一提交；本轮差异另行复审。

沿用已确认的薄荷色、单层主卡和原生小程序交互，范围限于首页、图谱设置/索引及公式 reader。
不变更 API、身份、推荐数据、题目计算、图谱手势通道或数字动画控制器。

## 调研与实际采用

- [WeUI ActionSheet 源码](https://github.com/Tencent/weui-wxss/blob/master/src/example/actionsheet/actionsheet.wxml)
  与 [Slider 源码](https://github.com/Tencent/weui-wxss/blob/master/src/example/slider/slider.wxml)：
  继续使用原生底部设置、明确标题/关闭及滑块/当前值。
- [NN/G Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/)：
  低频布局参数默认折叠；展开后才显示参数说明，恢复默认操作始终可见。
- [Obsidian Graph view](https://help.obsidian.md/plugins/graph) 及
  [官方帮助原文](https://github.com/obsidianmd/obsidian-help/blob/master/en/Plugins/Graph%20view.md)：
  保留 Display/Forces 层次，根据四项参数真实含义解释调节方向。
- [Anki Studying](https://docs.ankiweb.net/studying.html)：
  背诵保留先回想再显示答案；合并 reader 重复模式文案，卡内只保留一处明确提示。
- [W3C Target Size Enhanced](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html)：
  以 44 CSS px 作为本次合成预览的触摸几何校验标准，不把 CSS px 冒充 iOS pt 或 Android dp。
  同时应用 UI/UX Pro Max 的已匹配 Touch Spacing/Touch Target Size 与 Line Height 建议。
  其 Web Line Length 条目仅作长屏阅读参考，不直接套用到窄屏中文小程序。

以上链接本轮均成功读取原文。搜索服务此前不可用，因此本轮直接读取已知的一手来源；
没有把不可用搜索页当作证据，没有新增依赖。

## 实现

1. 首页主/次操作保留并排靠左，320px 下不再随 rpx 缩小到 44px 以下；保留学习计划入口。
   静态工具行去掉重复分类，任务题量/预计时间保留；统一几何箭头并保留垂直居中。
2. 图谱设置说明名称显示行为；四项布局参数补充调节方向与可访问名称，斥力数字精度匹配步长。
   恢复默认布局移到滚动区外，短屏展开可滚动读到最后一项。
3. 图谱控件 44px、8px 间距，窄屏可换行；索引改为单一边框表面，选中态去掉重复竖条/图标抬升。
   名称与元信息设置小屏字号下限，保持既有树形缩进、定位及状态文本。
4. 公式模式、序号、收藏合到同一工具行，去掉卡类型与背诵提示的重复层。
   回想提示移出题面滚动区，长标题仍可滚动；收藏/切卡固定 44px。
   底部切卡使用安静的薄荷实底，清除 reader 过时布局、被覆盖的滑动变换及无用动作样式。
   保留公式完整内容、横向滚动、放大、浏览/背诵、3D 翻面和减少动态效果支持。

## 验证状态

- 原生局部编译：8 个 WXML 入口 + 1 WXS，8 个 WXSS 入口 + 6 导入通过。
- WCC 实际编译产物的 WXS 基础库/手势检查通过；未注入虚构的 getMath。
- 公式布局、数学完整性、原生模板模式及长内容分支检查通过。
- 渲染回归 31/31；本轮第一批图谱定向 50/50。
- 全量 Node 2861 项中 2860 通过、1 项既有失败：`test-study-plan-save.js:123`
  预期 localhost，当前实际配置为 `https://xzshub.top/api/v1/study-plan`。
  该测试和 API 配置没有在本轮修改。
- 第一轮 54 个场景、第二轮 80 个场景完成；最终覆盖 320/375/390/430px，包含
  568px 短屏设置、模拟 34px 底部安全区、随机第 120/120 张、长标题与长答案、深层索引。
  无横向溢出/页面异常，按钮热区、恢复默认固定位置和末项可达性检查通过。
- 第二轮发现未选中模式文字对比度 4.477:1，调深为现有次级文字色后继续未完成场景；
  本轮修改范围已测文字的最低记录对比度为 4.738:1。番茄统计旧辅助标签另有 3.26:1
  的诊断记录，属于未修改样式，不将其纳入本轮视觉对比通过声明。
- 最终 132 项定向 Node 检查通过，3 个变更 JS 语法与 `git diff --check` 通过。
  独立 reviewer 对本轮完整 11 路径及最终颜色增量均 **No findings**，无未解决 finding。
- 删除本轮已被最终结果替代的第一轮截图，保留两轮报告、最终截图、原生编译报告和验证摘要。
  仅终止本任务准确路径的预览进程，缓存保持；未推送、部署或同步 Windows。

本地提交：`36014616eb450ba313dc7af7021403481acd375a`，11 路径、164 新增 / 316 删除。提交后 Git 工作区干净，无 AI attribution trailer。真实微信运行时、真机手势/翻面帧率、系统字体放大仍未验收；
模拟安全区仅说明该 CSS 留白分支，不等同于设备验收。

证据目录：`docs/frontend/evidence/miniapp-visual-round2-2026-11-20/`。
预览使用原生编译的 WXML、当前 WXSS 和明确的合成数据；不等同于微信运行时、真实账号 API、
真机触摸或帧率验收。文档与截图沿用仓库忽略规则保留本地，不强制加入提交。
