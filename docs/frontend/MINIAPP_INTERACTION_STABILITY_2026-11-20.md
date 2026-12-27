# 手机图谱、背诵与选科交互追修

2026-11-20。基线 `eabd8fb3`。本轮仅修改原生小程序、相关回归及 CI 固定测试清单；不涉及后端、认证、生产配置或数据。文档与证据按仓库现有 ignore 规则留在本地。

## 最终实现

- 图谱摘要保持 48px 占位，返回入口保持固定位置，标题预留两行。切换主题时范围、标题、节点和索引同次发布。主题快捷入口固定考纲顺序，不再按访问记录重排；全部主题仍可通过更多主题访问。
- 图谱保留 WXS 视图层拖动、双指缩放、节点拖动、惯性和手机大节点。工具操作、异步搜索和后台响应先结算可见相机。明确区分保持相机的场景更新与缩放／重置／尺寸变化；手势代际与有限 revision 区间保护在途的新拖动及已结束、未确认的手势。旧提交不能覆盖显式相机操作。
- 后台响应保留未提交搜索草稿、聚焦和原防抖；切后台时清理主题面板的未完成关闭状态，避免返回后遮罩锁死。索引搜索的关闭图标使用现有官方 SVG。
- 背诵舞台使用底部空间，仅预留安全区与 12px 外边距。切卡胶囊左下悬浮，5 秒无操作隐藏；触摸、阅读、滚动和切卡唤醒，持续触摸期间保持可见。隐藏时不拦截触摸、不改变卡片几何；页面隐藏暂停计时，返回重启，卸载清理。
- 背诵正反面与外层隐藏滚动条，内容仍可滚动；显示答案／返回题面与切卡热区分离。保留单主卡 3D 翻面、完整数学内容、独立公式横滑与放大。
- 卡库切换公式／函数图像时不重播整页入场，结果区保持当前可见 footprint，向上滚动回收留白。替换请求可接替旧分页，旧响应不会覆盖新分类。函数图像保留稳定区域，来源切换时拒绝迟到的旧 load/error 回调。
- 选科追加参考 [shadcn Drawer](https://ui.shadcn.com/docs/components/drawer)、[Toggle Group](https://ui.shadcn.com/docs/components/toggle-group) 与实际开源源码：单一表面、自然高度、轻选项、紧凑标题和底部操作。四宫格每项至少 64px，默认透明，选中使用淡底／细边／勾选。保留单学科 circular swiper、默认 408、真实科目 ID、禁用过滤、分级返回与预选确认／取消；长内容仍可内部滚动。
- 所有 UI 图标联网取得、记录来源与许可、禁止 CSS／伪元素／Unicode 手绘的规则写入 UI_RULES、COMPONENT_RULES 与 ADMIN_UI_RULES。本轮涉及页面使用固定上游版本的 Lucide SVG，未新增运行时依赖；不声称全站历史图标已完成迁移。

## 问题证据与修复

原生模板合成测量中，主题摘要创建／销毁让画布移动约 54px，标题换行再改变位置约 22px；固定占位后，320／390／430px 的总览、聚焦、长标题、选中和返回总览五状态画布 top／height 一致。

独立审查发现结算后新手势会被旧模型覆盖、后台刷新会清空尚未防抖提交的搜索草稿、索引关闭图标遗漏。首次手势代际修复只覆盖按住和惯性；真实 FIFO 复现进一步证明已结束但未 ACK 的第二手势也必须保留，且后续缩放必须使用同一可见相机。最终有限 revision 区间与显式保持相机模型覆盖这些情况。复现脚本保留在 [FIFO 审查证据](../debug/GRAPH_SETTLEMENT_FIFO_REVIEW_2026-11-20.md)。

视觉 R1、R2 共各 67 场景。R1 修正窄屏文字，R2 发现图谱旧 `!important` 覆盖 44px 下限和选中计数对比度 3.99；已原位修复，以 computed regression 验证三档触控下限及至少 4.5 对比度。用户追加 shadcn 之后仅对选科执行新一组 18 场景，0 findings／页面错误／网络错误。390×844 下双行弹层从 406px 缩至 303px；含 34px 安全区的短屏场景为 329px。这些数值是当前夹具测量，不是微信真机尺寸承诺。

## 验证

- 全量 Node：2927 项，2926 通过、1 既有失败、0 skip。唯一失败为 `test-study-plan-save.js` 期望 localhost URL，当前环境解析为 `https://xzshub.top/api/v1/study-plan`；未为 UI 任务修改 API 配置。
- 原生 WXML 编译：6 入口、1 WXS；WXSS 编译：6 入口、5 imports，均通过。实际编译 WXS 运行回归通过，不注入虚构 getMath 全局。
- 公式布局、原生模板分支、数学内容和渲染专项通过；既有渲染 fixture 31／31。
- 包体积与质量门禁通过，媒体 189.9 KiB，预算仍为 190 KiB。13 个修改或新增 JS 的语法及 `git diff --check` 通过。
- 21 个联网 SVG 的 geometry／viewBox 与保存原文一致。清理已替换且无引用的 6 PNG 与本轮未使用的 3 SVG：deleted=9、failed=0、remaining=0；保留仍有引用的图谱资源和全部截图／诊断证据。
- 独立审查最终增量结论：No findings。图谱定向 41／41、0 skip；FIFO 按住／取消／正常松手、节点重排／移除、reset／zoom／实际 resize／hide-show 的 revision 边界均已独立复验。最终选科增量也无新增 finding。

证据目录：[miniapp-interaction-stability-2026-11-20](evidence/miniapp-interaction-stability-2026-11-20/)。主要记录为 `all-tests-completion.log`、`native-check.json`、`visual-report-rshadcn1.json`、`graph-computed-regression.json`、`source-validation.json`、`resource-cleanup.json` 与 `research/README.md`。

本轮没有完成微信开发者工具运行时、Android／iOS 真机验收。WCC 编译与 Chromium 中的实际模板／Page 方法合成验证不能证明真机帧率、翻面合成或系统文字缩放表现；这些边界单独保留，不升级为实机通过。未推送、部署或同步 Windows。

本地提交：`173ff9aa33e6a75d89ab28bf595058a6549ee72f`，54 路径、1414 新增／531 删除；作者 lmh，无 AI attribution，提交后工作区干净。
