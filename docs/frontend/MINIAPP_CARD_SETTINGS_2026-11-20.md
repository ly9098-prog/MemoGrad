# 小程序图谱设置、数字动效与公式背诵验收记录

日期：2026-11-20。基线：`d3a2508e`。本轮开始时工作区干净。

## 实现

1. 图谱设置改为独立底部面板；入口使用同套 Lucide sliders-horizontal 图标与 44px 热区。显示选项改为幂等的“自动/全部”，布局微调默认收起，展开后可滚动访问原有四项参数及重置。面板包含安全区，标题不折行；缩短参数名称并增大滑杆、标签及关闭图标。
2. WXS 直接使用官方 `Math`，删除测试中的伪 `getMath` 注入。保留视图层合帧、结束回传、revision/sequence 拒旧及既有手机节点热区。
3. 首页 hero 的目标跳转学习计划 `subpackages/plan/index`；每日题量仍从该页面保存的 `home_today_goal_total` 读取。删除原位选择器及其事件、样式和无用缓存。工作台去掉重复描述，今日寄语收紧为 24rpx/1.6 正文与 20rpx/24rpx 留白。
4. 练习设置的收益区改为无独立卡壳的一行“完成后查看本组复盘与成长反馈”，保留原有登录/科目条件。
5. 三页共享数字动效样式，默认数字可读，门控释放后才安装上下交替位移动画。按位置保留节点，不以变化的数值重建节点；去掉透明/缩放首帧及重复的父级变换。相同目标刷新不重播；连续天数统一由 numberReveal 更新，番茄时长仍仅最终值飞入。保留 ready → 数据提交 → nextTick → viewport 与隐藏/恢复保护。
6. 公式 reader 提供“浏览/背诵”，默认浏览完整内容；背诵直接翻转同一主卡面，不保留外层重复卡壳。长题面与答案各自滚动，“显示答案/返回题面”均保持 44px 热区。模式/内容变化复位题面，收藏元数据变化保留当前面，放大与切卡手势边界继续复用既有实现；删除旧折叠状态、重复内容和死样式。
7. 可靠性 CI 的固定小程序检查清单同步加入图谱、门控和公式回归。Linux 缺少 Windows 原生编译器时，编译产物测试明确 SKIP；不依赖编译器的 WXS 源码手势回归继续执行。

## 联网依据

- [微信 WXS 基础类库](https://developers.weixin.qq.com/miniprogram/dev/reference/wxs/07basiclibrary.html)：核对内置 Math 及使用到的 abs/min/max/sqrt/atan2/pow/PI；不存在 getMath 工厂。
- [微信交互动画](https://developers.weixin.qq.com/miniprogram/dev/framework/view/interactive-animation.html)：沿用视图层 setStyle/requestAnimationFrame/callMethod 边界。
- [WeUI ActionSheet 官方源码](https://github.com/Tencent/weui-wxss/blob/master/src/example/actionsheet/actionsheet.wxml)：底部面板、遮罩、标题和关闭语义。
- [Material Bottom Sheets](https://m1.material.io/components/bottom-sheets.html)：面板按内容组织，保留外部关闭区域，长内容可滚动。
- [Obsidian Graph view](https://help.obsidian.md/plugins/graph) 及[帮助源码](https://github.com/obsidianmd/obsidian-help/blob/master/en/Plugins/Graph%20view.md)：区分 Display/Forces，向心/斥力/引力/长度的既有含义。
- [Lucide sliders-horizontal](https://github.com/lucide-icons/lucide/blob/main/icons/sliders-horizontal.svg)：保持官方几何，仅固定已有主题描边色；许可与来源沿用 assets/icons/practice 说明。

## 验证

- WXS 源码 fixture 移除伪全局后，先复现与用户日志一致的 `getMath is not defined`，修正后手势回归通过。
- 新测试 `test-knowledge-wxs-runtime.js` 执行安装的原生 WCC 产物及其基础库。旧产物 RED 捕获被编译器吞掉的 ReferenceError，当前产物 GREEN，完成真实编译后的 sync/start/move/end 与坐标/sequence 回传断言；未注入 Math/getDate/getMath。
- 图谱专项 51/51 通过；数字与首页最终定向 74/74 通过；公式翻面行为 9/9、布局/数学完整性与原生模板浏览/背诵/长内容/图像/空态分支通过。
- 原生 WXML 8 个入口 + 1 WXS，WXSS 8 个入口 + 6 个导入编译通过。编译不等同于微信运行时验收。
- 第一轮 320/390/430px 共 27 个合成浏览器场景通过。集中修正关闭图标、滑杆宽度与标签尺寸后，第二轮 36 个场景通过，无横向溢出/页面异常；短屏展开设置可滚动到重置，公式浏览可滚动到末尾，模式及动作按钮热区检查通过。两轮上限已完成，不再追加视觉微调。
- 证据：`docs/frontend/evidence/miniapp-card-settings-2026-11-20/`。其中 preview 由原生 WXML 生成模板、当前 WXSS 和合成数据驱动；不声称真机 FPS 或真实账号/API 验收。

- 最终全量 Node：2861 项中 2860 通过，1 项既有失败（test-study-plan-save.js:123 仍期望 localhost，当前配置为 https://xzshub.top）。本轮未修改该测试或 API 基址。
- 渲染回归 31/31，18 个 JS 语法检查通过，可靠性工作流 YAML 的 3 个 job 可解析，dashboard 原生 Babel 兼容回归 2/2 通过。
- 独立 review-agent 完成 graph/home/practice、数字/公式与 CI 增量三批审查，最终 No findings，无未解决 finding；新增 CI 命令段本地 77/77 通过。
- 预览进程已停止，仅删除本任务生成且已被第二轮替代的第一轮截图；保留两轮报告、最终截图、验证摘要与已有缓存。文档受仓库现有忽略规则影响，保留本地，不强制加入提交。
- 准备仅提交本任务源码/回归/CI路径；不推送、部署或同步 Windows。真实微信/真机触摸和动画流畅度仍待验收。

本地提交：`7dadec8c7ea42cfdeb11d98c977c99daa426a57c`（35 个路径，964 新增 / 1313 删除）。提交后工作区干净，无 AI attribution trailer；未推送、部署或同步 Windows。
