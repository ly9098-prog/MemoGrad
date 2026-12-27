# 小程序现有页面物理动效

2026-11-20 建立，2026-11-21 扩展抽屉接入。范围以用户最后确认的“仅在原有页面基础上添加动画，不新增页面，不适合的效果可以不做”为准。原生微信小程序使用 WXSS、WXS 和渲染层 requestAnimationFrame；未引入 Framer Motion、Web Animations 或新 npm 依赖。

## 接入范围

| 原请求 | 已有页面上的接入 | 共用实现 |
| --- | --- | --- |
| 1. 胶囊到弹层的流体形变 | 练习设置中的科目入口 → 原选择科目弹层，使用 Dock 风格轻微回弹 | `components/motion-sheet` 的 `variant="dock"` |
| 2. 卡片到详情的共享转场 | 原公式库列表 → 原公式详情 reader，及自定义返回按钮 | `components/shared-card-transition`、`utils/shared-card-navigation.js` |
| 3. 磁吸折线图与滚动计数器 | 本轮不接入。原学习报告还包含正确题数、总量、前期对比和分组柱状图；保留其布局、序列和绘制方式 | 没有保留未使用的磁吸图表组件 |
| 4. 抽屉阻尼、速度吸附 | 全部 21 处现有底部弹层的握柄，支持展开、中间、关闭三个锚点 | `components/motion-sheet` |
| 5. 交错入场 | 练习模式选择、公式库新挂载列表项 | `styles/physical-motion.wxss` |
| 6. 0.96 按压、内阴影、释放回弹 | 科目入口、开始练习、选科确认 | `utils/press-motion.wxs` |

页面路由未增加。弹层中的原 swiper、四宫格、草稿确认和业务请求继续由原页面与控制器负责。实际底板保留原页面配色；新过渡只在交互发生时出现。

## 复用接口

### motion-sheet

已在 `app.json` 全局注册；分包内自定义组件显式声明主包路径。组件本身需保持挂载，不能在外层用 `wx:if` 立即删除。`show` 控制展示，`closing` 兼容原控制器的关闭状态，`anchor` 是原页面触发控件的选择器，`label` 是可访问名称。业务内容由 slot 提供。

```xml
<motion-sheet show="{{visible}}" closing="{{closing}}"
  anchor="#existing-trigger" variant="dock" label="选择科目"
  background="#FBFFFD" dismissible="{{!saving}}" bind:close="onSheetClose">
  <view class="motion-sheet-panel"><!-- 原弹层内容 --></view>
</motion-sheet>
```

遮罩和握柄关闭由组件完成物理退场后发出 `close({ completed: true })`；接入方立即同步业务隐藏状态，不能再等待一次退场。业务设置 `show=false` 时，组件先保留面板完成动画，再移除触摸层，不重复发送 `close`。所有完成路径都会发出 `closed({ completed: true })`，用于清理公式阅读的原生返回拦截容器。WXS 完成回调缺失时有 480ms 兜底；命令 ID 防止迟到回调关闭重新打开的面板。练习页仍通过 `subject-sheet-controller.hide(afterClose, completed)` 复用原选科业务。

`variant` 默认 `slide`，仅练习页的科目入口使用 `dock`：以入口中心的 8px 圆点作为形变起点与收起终点，不使用整条入口宽度绘制浅色胶囊；空白底板连续展开，弹簧进度约 4.3% 超调后收稳，实际缩放受限，圆角从圆点过渡到顶部 24px、底部 0。中途关闭或重开接续当前轨迹；文字只淡入、不缩放。普通带 `anchor` 的弹层保留原入口矩形，缺失入口时沿用普通滑入。`background`、`layer`、`safe-area` 适配原弹层色调、层级与安全区，`dismissible=false` 保护保存中的表单并恢复未完成拖动。

抽屉仅在握柄上捕获竖向手势，内容区原生滚动和横向 swiper 保持原功能。打开、尺寸变化以及握柄手势开始时测量当前面板，不逐帧测量。中间锚点为面板高度的 28%（最多 112px）位移，关闭锚点位于屏幕外；松手按位移和速度投影吸附，反向越界使用橡皮筋阻尼。`content-motion="fade"` 专用于公式与题目等富文本：其父层保持无 transform，只移动空白底板和握柄，正文淡出。隐藏、卸载及迟到测量通过序列号取消。

2026-11-22 半收起修正：握柄 `display:flex` 防止 44px 按钮的负上边距折叠，正文真实起点为 shell 顶部 +28px。fade 正文裁切量与移动底板的 `y` 一致，不再扣除 28px；布局已预留握柄带。单一 surface 契约还须覆盖中间锚点，不能只检查全展开时背景是否透明。练习结果合并解析/教师为一个固定高度的 reader，切换内容不叠加遮罩；“返回解析”只切内容，遮罩/手势关闭同时清空两个业务可见状态。当前组件实例总数由 21 减为 20，原 21 个业务入口保留；下表为最初接入清单，练习结果一行的两个入口现共用一个实例。复发原因与本轮验证见 `docs/project/BUGS_HISTORY.md` 的 2026-11-22 条目。

### 2026-11-21 底部弹层覆盖清单

| 既有入口 | 数量 | 保留的行为 |
| --- | ---: | --- |
| 首页资料编辑 | 1 | 保存锁定、头像与昵称表单 |
| 学习报告学科选择 | 1 | 原学科请求及切换状态 |
| 知识图谱主题选择 | 1 | 主题筛选与异步查询取消 |
| 练习设置选科 | 1 | 原四宫格、横向 swiper、草稿确认 |
| 今日复习 | 2 | 已掌握确认、每组题量选择 |
| 公式库 | 3 | 类型、科目与标签筛选 |
| study / exam 答题卡 | 2 | 原题号跳转、已答状态 |
| 练习结果 | 2 | 复习详情、教师选择 |
| 考试结果 | 1 | 教师选择 |
| 错题详情 | 6 | 教师、诊断、已掌握/待巩固/删除确认、更多菜单 |
| 公式展开阅读 | 1 | 原生 Back 拦截、完整公式、双轴滚动、阅读锁定 |

公式阅读保留透明全屏 `page-container` 负责系统返回，内部 `motion-sheet` 统一动效。正文存活至 `closed`，原生 `afterleave` 结束后方可重新打开。番茄钟的 canvas 上方居中确认与统计居中弹窗保留原形式，不作为底部抽屉迁移。

### 共享卡片转场

源页面调用：

```js
const sharedCard = require('../../../utils/shared-card-navigation')
sharedCard.open(this, event, existingDetailUrl, title, () => this.librarySessionValid())
```

触发控件需有稳定 `id`。工具测量实际卡片矩形，将一次性 key 放入原详情页路由的 `_motion` 参数；不写持久化存储。目标页面沿用现有路由，在原 WXML 中放置：

```xml
<shared-card-transition id="readerSharedTransition"
  transition-key="{{sharedCardKey}}" />
```

自定义返回按钮调用 `sharedCard.back(page, navigate, cancelled)`。`navigate(morphed)` 在实际发生共享转场时收到 `true`，可关闭原生重复滑动；没有有效来源时收到 `false`，保留普通原生导航。`cancelled` 用于释放业务侧的防重复点击标记。

几何数据一次性消费、有效期 5 秒；隐藏、尺寸变化或换卡后取消原卡片的返回转场。异步测量后检查页面可见性、存活状态和接入方 guard，避免迟到跳转。进入转场后显示原页面已有的加载/错误/正文，不等待网络完成才移除遮挡；缺失 WXS 完成回调也有有限时兜底。

### 按压与交错入场

```xml
<wxs module="press" src="../../../utils/press-motion.wxs" />
<button class="motion-press" data-motion-disabled="{{disabled}}"
  bindtouchstart="{{press.start}}" bindtouchend="{{press.end}}"
  bindtouchcancel="{{press.end}}">原按钮文字</button>
```

WXS 对按压与释放使用同一连续速度状态，释放恢复原阴影。禁用状态不启动动画。普通列表的 `motion-list-item` 使用 420ms 轻微弹性的上移入场，列表延迟按 42ms 错开、最大 210ms；新节点挂载时触发，普通数据更新不主动重播。公式库使用本地 `fl-list-entry` 状态：页面可见且 `onReady` 后，在 `setData` 完成回调中查询真实节点尺寸，按 `_entryKey` 只激活本批待入场条目；追加分页从 0ms 重新交错，收藏更新保留原节点与动画状态。所有相应样式支持 `prefers-reduced-motion`。

含原生 rich-text 的节点使用 `motion-list-fade`，只改变透明度；不把公式文本放在缩放或位移父层中。共享卡片只缩放独立的空白底板，实际详情及富文本不缩放。

## 性能边界

- `utils/motion-physics.wxs` 统一弹簧、橡皮筋和速度投影。WXS 使用官方 `Math` 与 `getDate()`，兼容编译器的数值字面量语法。
- 逐帧只写局部 transform、opacity 和形变需要的圆角、按压内阴影；不逐帧调用逻辑层 `setData`，不逐帧测量布局。
- 手势结束仅回传完成事件。动画有停止条件和最大运行时间；中断旧动画会使排队帧失效。
- 不缩放整页，不改变原生 fixed 导航和操作栏定位，不使用持续模糊或无限循环效果。
- 此实现面向流畅交互，但没有完成真机 FPS、功耗或低端机测试，不能据此声称实测稳定 60 FPS。

微信 WXS 视图层接口依据：[交互动画官方文档](https://developers.weixin.qq.com/miniprogram/dev/framework/view/interactive-animation.html)。

## 验证记录

- 六个目标 WXSS 与八个导入依赖经实际 WCSC 编译通过；两个共用组件、现有 practice/library/reader 模板及 WXS 经实际 WCC 编译通过。
- 103 项相关 Node 回归通过，0 跳过；包括物理求解、手势中断、完成态立即移除遮罩、共享导航兜底、公式布局/翻面、原路由过渡及游客模式。原生 WXS 测试运行真实编译产物。
- 31 项现有渲染回归通过；组件路径、源码包体积及 KaTeX 打包语法检查通过。
- 320/390/430 宽度的合成 Chromium 预览检查覆盖原列表、抽屉形变、关闭和卡片转场；它不能替代微信 WebView 的触摸仲裁和真机性能验收。
- 独立审查发现的“手势关闭后透明遮罩继续拦截”已先复现、再修复、复查关闭。最终未保留图表替换代码。

核心回归命令：

```bash
cd miniprogram
node --test tests/test-physical-motion.js tests/test-physical-motion-native.js tests/test-shared-card-navigation.js tests/test-practice-subject-sheet-controller.js
node --test tests/test-motion-sheet-lifecycle.js tests/test-formula-reader-layout.js
node tests/test-component-paths.js
node tests/test-main-package-size.js
node tests/test-package-quality.js
```

`PRACTICE_SUBJECT_WXML` 可指向实际 WCC 产物，以执行选科模板编译分支测试；未提供时该一项明确 SKIP。缺少本机原生编译器时，native 测试也明确 SKIP。文档位于 Git 忽略的本地 `docs/` 中，未强制加入跟踪。

## 2026-11-20 Gibbs 复审及清理

- 两项 P2 已通过失败回归复现并修复：原生返回失败时调用共享转场 cancel 恢复正文；抽屉完成消息携带测量 command.id，拒绝页面隐藏/恢复后到达的旧回调。
- 移除选科弹层旧遮罩、旧握柄、sheetUp/sheetDown/maskFade 关键帧及被新组件覆盖的背景/定位样式，测试改为核验实际 wrapper 的握柄与安全区。清理已弃用图表测试夹具的 selectAllComponents 假节点。
- 字体核查：小程序源码没有独立 woff/woff2/ttf/otf/eot 文件。公式分包 3 份内嵌字体样式表共 20 个字形、12 个族，均有对应 KaTeX 动态公式样式，且由公式库和公式卡加载。本轮没有确认可安全移除的未使用字体，保留全部公式字体。
- 更新后 WCC/WCSC 实际编译、103 项定向测试、31 项渲染 fixture、路径/包体积/KaTeX 语法和控制器预算检查通过。真机触摸及 FPS 仍待实际设备验收。

- Gibbs 最终只读复查确认两项 P2 关闭，No findings；独立相关测试 13/13 通过，包含原生 WXS 编译和两条反例重放。

## 2026-11-21 Dock 形变与全部底部弹层验收

- 用户进一步明确：Dock 风格作用于练习设置的“科目入口 → 原选科弹层”，不是练习模式卡片。仅入口形变新增轻微超调；21 处既有底部弹层共用握柄阻尼、速度吸附与回弹。
- JS/WXS 联合回归先复现再修复关闭期间 resize、测量未完成时快速关开、已完成手势回调延迟到达时加锁，以及加锁两帧后快速解锁导致面板停在偏移位置的问题。业务关闭优先；保存归位意图不会因快速解锁被清除。
- 最终合并测试 104/104 通过，0 跳过，覆盖实际 WXS 编译、组件生命周期、原选科控制器、复习题量、study/exam 答题卡一致性、图谱/报告状态与公式展开阅读及翻面。生命周期新脚本已加入 `reliability.yml` 的显式执行清单。
- 13 组受影响 WXML/WXSS 与递归依赖经实际 WCC/WCSC 编译通过；组件路径 57 处引用、源码包体积、KaTeX 打包语法、公式库 compact UI 与 `git diff --check` 通过。
- 最后一次 320/390/430 宽度合成 Chromium 确认：形变进度峰值约 1.043、收稳为 1；抽屉上圆角 24px、底角 0；中间锚点位移为面板高度的 28%；快速下滑仅触发一次完成消息，无横向溢出和浏览器脚本错误。减弱动态效果下列表动画为 0s。该预览读取实际编译模板及源码样式/WXS，仍不是微信真机运行结果。
- Gibbs 最终限定复查 No findings；独立定向测试 22/22、0 跳过，另重放快速解锁及归位过程中业务关闭。未新增 npm 依赖；未执行提交、推送或发布。真机触摸仲裁、低端机功耗及 FPS 尚未验证。

本轮主要证据保留在 `/tmp/memograd-drawers-final-tests.txt`、`/tmp/memograd-drawers-compiled.js`、`/tmp/memograd-drawers-compiled.wxss.js` 和 `/tmp/memograd-dock-browser-confirmation.txt`；预览浏览器与临时服务已关闭。

## 2026-11-21 圆点收拢与公式列表入场修复

- 根据用户截图，Dock 收拢终点改为入口中心 8px 圆点，普通带锚点的面板保留原矩形，锚点缺失时回退普通滑入。JS → WXS 几何回归覆盖 300px 宽入口，确认不会残留整条浅色胶囊。
- 真实标题解析证明，纯中文也有非空 `titleNodes`，旧判断使所有正常标题都只淡入。现在按节点类型判断：普通文字通过 `text` 渲染，14px 上移并约 1px 轻微超调；数学和格式 HTML 保留原生 `rich-text`，仅透明度变化。公式库父层改为 `route-enter-opacity`，消除富文本的位移祖先。
- 请求完成后仍需页面可见、初始视图就绪、数据提交完成和节点尺寸有效才激活动效。后台返回、慢请求、迟到查询、同 ID 新批次、分页从零交错及收藏不重播均有行为回归。动画完成只更新本条状态，不重挂列表，不以定时器延迟数据或可操作时间。
- 页面布局查询优先使用实例的 `createSelectorQuery()`；`wx.nextTick` 仅是下一时间片，不能单独当成节点已绘制的证明。官方依据：[wx.nextTick](https://developers.weixin.qq.com/miniprogram/dev/api/ui/custom-component/wx.nextTick.html)、[SelectorQuery.in](https://developers.weixin.qq.com/miniprogram/dev/api/wxml/SelectorQuery.in.html)。
- review-agent 审查发现错因保存和移出确认未把原有业务提交锁传入共用抽屉，已绑定 `dismissible`。新增两条真实业务函数与组件联动回归先失败后通过，覆盖挂起请求、遮罩关闭、失败后重试与解锁后取消。
- 最终 135/135 项相关合并回归通过，0 跳过；13 组实际 WCC/WCSC 编译通过，组件路径、包体积、KaTeX 语法及 compact UI 检查通过。320/390/430 合成 Chromium 预览使用实际组件及页面 JS、WXS、编译模板和 WXSS，并模拟平台桥：最后可见圆点约 8.2px，关闭仅一次；普通条目轨迹 14→-1→0px，富文本及其祖先无 transform；减少动态效果时全部完整显示。
- 三宽度截图仅用于局部布局及计算样式确认，不是微信真机截图。未声称实测 60 FPS；低端机触摸、功耗及原生 WebView 调度仍需实际设备验收。预览浏览器和服务已关闭。

本次证据：`/tmp/memograd-point-list-tests.txt`、`/tmp/memograd-sheet-lock-before.txt`、`/tmp/memograd-point-list-browser-confirmation.txt`，以及 `/tmp/memograd-point-list-confirmed-{320,390,430}.png`。

review-agent 最终窄范围复查 No findings，真实业务集成反例独立 2/2 通过。已按用户授权本地提交 `a022251b`（42 个明确路径），未推送。首页背景、study-plan、既有复习结果及数字动画等不属于本次提交的改动保持未暂存；混合文件仅提交抽屉相关 hunk。Git author 保持 `lmh`，无 attribution trailer。
