# 小程序图谱交互、报告编译及首页细化（2026-11-20）

基线 e90152e6。本轮四张截图及粘贴报错均已读取。用户最新反馈覆盖上一轮按钮分散和描述删除的设计选择。

## 完成内容

- 登录入口使用独立柔光层，opacity/transform 做三个5秒周期，总15秒；保留气泡6秒及关闭、隐藏、卸载、减少动态效果边界。
- 学习报告数组解构会被同版DevTools Babel 7.21.4编译为slicedToArray→arrayWithHoles。改为接收结果数组后读取索引0，保留原有Promise.all并行等待。增加缺helper反例与编译产物加载回归；默认缺编译工具只SKIP编译部分，源码行为回归仍执行，显式指定工具/产物则严格失败。
- 图谱pan/pinch/节点拖动/惯性在WXS视图层处理并按rAF合帧，只有结束时向JS提交坐标。JS更新相机、手动位置、连线和标签；scene revision拒绝过期场景，sequence拒绝重复/旧提交。手势确认不再回传模型重置正在进行的新手势。放大/缩小/复位先停止惯性并提交当前camera，再调用逻辑方法。
- 图谱头部用相邻的返回、标题和设置，避免button默认布局挤占；页码为不折行的独立grid列。节点大小与44px热区保留。
- 底部知识索引采用独立图例、较大名称/元信息、44px动作和搜索热区、限制深层缩进；保留展开/收起、搜索、定位、状态及真实题量。
- 首页hero恢复描述，两个按钮靠左相邻，目标入口保留。今日学习标题优先，类型/题量/时长集中在附属行，收紧普通工具行而不恢复长段reason。
- 错题缓存说明改为“已生成的 AI 分析，仅供参考”，不再假定缓存必来自历史复盘；题库解析分支优先级保留。
- 删除旧JS手势/惯性计时链及废弃图谱头部样式，未新增运行时依赖。

## 证据与验证

- 同场景同相机、120次16ms触摸合成：改前118次跨层更新/16262B；改后1次WXS→JS提交及1次JS→视图同步，总2次/308B。这是通信量比较，不是真机FPS或全链路耗时测量。
- 图谱四文件50/50；home/wrong定向144项通过；报告源码/编译兼容和原有诊断测试3/3。
- 全量Node最终2847项：2846通过，1既有失败（test-study-plan-save.js预期localhost，而实际配置为https://xzshub.top）。不为此修改环境或学习计划逻辑。
- 渲染回归31/31，受影响JS语法和diff空白检查通过。
- 原生wcc编译6个WXML根+graph-motion.wxs，wcsc编译5个WXSS根+1导入，退出0。
- 320/390/430三档共24场景的最终合成预览通过，无横向溢出/页面错误，确认长标题、单行页码、层级索引、目标选择、相邻按钮及halo。预览由原生编译WXML/WXS与当前WXSS构造，不是微信运行时。
- Impeccable layout detector返回空数组。
- review-agent发现1个P2：上一手势确认会取消下一手势。新增真实Page+WXS延迟交错先RED后GREEN，去除确认中的模型重置，并覆盖旧重复回传。最终独立复核No findings，另验证惯性时三控件顺序。

证据目录：evidence/miniapp-graph-motion-2026-11-20/（native-check.json、visual-report.json、motion-before/after.json及PNG）。完整Node日志仅本地临时保存。

## 调研依据与边界

- Material官方列表规范：https://m1.material.io/components/lists.html —— 单行/双行内容对应密度，附属信息围绕主标题组织。
- WeUI官方示例：https://github.com/Tencent/weui-wxss/blob/master/src/example/list/list.wxml —— 主内容与尾部动作的列表结构。
- 微信交互动画官方：https://developers.weixin.qq.com/miniprogram/dev/framework/view/interactive-animation.html —— WXS、setStyle、getState、callMethod、requestAnimationFrame及change:prop语义。
- 微信编译官方：https://developers.weixin.qq.com/miniprogram/dev/devtools/codecompile.html —— Babel增强编译及helper机制。
- 社交检索器无额度、技术社区搜索页面不可用后，转GitHub/官方原文核实；没有把空搜索当作否定结论。

尚未做微信模拟器/真机拖动帧率与触摸验收；完整打包为何漏掉helper未单独定位，本轮确认修复消除了报告页面该helper依赖链。不推送、部署或同步Windows。
