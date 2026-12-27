# 首页箭头对齐与数字飞入时机

日期：2026-11-20。范围：小程序首页、学习报告、番茄统计。沿用现有薄荷配色、字形、卡片内容与上下交替飞入；本轮不涉及后端、管理端业务、生产或 Windows 镜像同步。

## 实现

- 首页推荐卡片原先 `align-items:flex-start` 导致右箭头随文字顶部对齐。为共享 `.route-arrow` 设置 `align-self:center`，保留左侧图标和文字布局。
- 新增共享 `utils/digit-reveal-gate.js`，由已渲染的 `setData` 回调挂起待播任务；等待页面 `onReady`、当前页面可见、`wx.nextTick` 和数字区域进入视口后再释放。
- 首页与学习报告逐项设置观察目标及 CSS 播放状态。学习报告下方数字保留独立待播任务，即使顶部计数已结束，进入视口后仍可播放飞入。相同值刷新不取消未播任务；新数据保留未播字段。
- 计数时钟在首个可见数字的播放状态完成渲染后启动，避免逻辑层先消耗时间。番茄学习时长保持终值单次提交，仍只有 CSS 数字飞入，不恢复时长 count-up。
- 观察器及异步回调带版本校验，隐藏时断开观察，返回后重新观察；卸载时取消。首页先核对身份并避开资料编辑面板，身份变化清理旧任务；学习报告拒绝旧请求的延迟渲染回调。
- 学习报告的两个 hero 面板常驻，隐藏面板的几何区域仍可与视口相交。增加内容可见性条件，并在切换回汇总面板后重新观察待播任务。
- 番茄时长入口跟随已渲染内容 revision，刷新请求序号变化不会取消当前已显示内容的待播入口。
- 保留 reduced motion：系统要求减少动态效果时，数字直接可见。

## 审查与回归

code-reviewer 确认一项 Important：番茄数字已提交但未播放，hide/show 触发新刷新后，按请求序号拒绝旧入口并删除待播任务，会留下透明数字。已通过真实 lifecycle controller + page adapter 回归先复现失败，再移除请求代际对已渲染入口的错误失效判断，转为内容 revision 校验。最终复核结果在下方收尾记录。

`tests/test-digit-reveal-gate.js` 覆盖慢渲染、先 ready 后响应、离屏、隐藏/恢复、卸载、过期回调、零值、逐区域观察、同值刷新、时长版本替换、旧 dashboard 请求、后台返回延迟刷新与隐藏报告面板。

架构转发模板及受影响测试夹具随实际依赖同步，未放宽现有模块/页面行数门禁。无新增 npm 依赖。

## 已验证证据

证据目录：`docs/frontend/evidence/miniapp-digit-timing-2026-11-20/`。

- 本机 WeChat 原生编译器：13 WXML roots/2 imports、12 WXSS roots/6 imports，退出码均 0。
- 渲染 fixture：31/31。
- 三档 320/390/430，home/dashboard/stats 共 9 组：没有横向溢出；首页两箭头中心偏差 <1px；等待 650ms（长于飞入时长）后仍暂停，逐区域滚入后播放并达到最终显示。
- reduced motion 下 animation:none，opacity:1。
- `visual-report.json` 明确记录：当前原生编译模板 + 当前 WXSS + 真实 gate 模块的 Chromium API bridge、合成数据；不代表完整微信运行时或真机验收。

## 交付边界

原生微信完整运行时、Android/iOS 真机、真实网络延迟与系统后台行为仍待实际设备验收。本次未推送、部署或同步 Windows。

## 最终结果

- code-reviewer 复核：No findings；新增 gate 回归 13/13。
- 全量 `node --test miniprogram/tests/test-*.js`：2832 项，2831 通过，1 失败。失败为既有 `test-study-plan-save.js` 配置基线：测试预期 localhost，当前配置返回 https://xzshub.top；本次未修改该配置。
- 14 个受影响 JavaScript 文件语法检查、`git diff --check` 通过。
- 临时预览进程已关闭；仅保存最终检查日志、review RED 证据和预览工件，无新增依赖或构建产物入库。
