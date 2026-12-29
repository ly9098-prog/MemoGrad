# 设计系统 (Design System)

> 2240AI 小程序设计系统。2026-12-29 按 `miniprogram/app.wxss`、`styles/tokens.wxss` 与 `styles/components.wxss` 复核；旧全局颜色/间距/圆角/文字/阴影工具类已在 `20060b481` 移除，现行基础样式由页面默认与页面/组件局部 WXSS 共同承担。
> 本文仅维护原生微信小程序 Token；Web Admin 的 CSS 变量、主题及页面例外见 [Admin 设计系统](../ui-refactor/design-system.md)，通用 Web UI 交付规则见 [ADMIN_UI_RULES](ADMIN_UI_RULES.md)。

---

## 视觉层次与卡片克制

减少卡片堆叠，优先使用同色系层次构建视觉结构。避免过度使用独立卡片、边框、圆角和阴影来划分内容区域；优先通过背景明度、同色系渐变、间距、留白和排版层级区分模块。仅在需要强调信息分组、交互区域或重要数据时使用卡片容器。整体保持视觉连贯、轻盈、克制，避免界面碎片化。

## 页面切换动效

页面切换动效统一遵循 [[docs/frontend/UI_RULES.md|UI_RULES]]「交互规则」与 [[docs/frontend/ROUTE_TRANSITIONS.md|ROUTE_TRANSITIONS]]：原生路由负责前进/返回，缺少衔接的正文使用 `styles/route-transition.wxss` 的分类类（普通页 300ms、学习任务 240ms、仅透明度 220ms、骨架 200ms），统一使用 `cubic-bezier(.22,.82,.22,1)` 与 `animation-fill-mode: backwards` 避免延迟模块首帧闪现。不设置初始隐藏，不移动固定操作栏，不增加 JS 动画计时器；减少动态效果时关闭该动效。加载型页面在正文就绪后接入，已有入场效果的页面保持单一动效。

## 现行基础样式（2026-12-29）

- `miniprogram/app.wxss:1-16` 全局引入字体、`tokens.wxss`、`components.wxss`、`route-transition.wxss` 与 `physical-motion.wxss`，并提供页面默认背景 `#F8FAFF → #EEF5FF`、正文 `#18233A`、字号 `28rpx`、行高 `1.5` 及盒模型。
- `miniprogram/styles/tokens.wxss:1-36` 只保留 `.safe-bottom`、受控遗留的 `.line-icon` 与 `.motion-press`；不再提供 `.color-*`、`.bg-*`、`.p-*`、`.m*-*`、`.gap-*`、`.radius-*`、`.text-*`、`.shadow-*` 等全局工具类。
- `miniprogram/styles/components.wxss:1-42` 只保留 `.stat-label`、`.subject-icon`、`.empty-state`、`.empty-title`、`.empty-desc`、`.section-title`；不再提供全局 `.card`、`.btn-*`、`.tag-*` 或 `.list-item`。
- `miniprogram/app.json:6-13` 的微信窗口/导航默认背景为 `#F4F4EE`、黑色文字；具体页面通过自身 WXSS、页面 JSON 和 `premium-nav` 定义局部配色。
- 页面可在局部 WXSS 定义自己的颜色、间距、字号、圆角和阴影；需要共享的样式必须存在真实复用，并同步 `tokens.wxss` 或 `components.wxss`。不要从已删除的 2026-11-04 Token 表新增类名。

## 主题现状（mist-review 与历史 premium-review）

2026-12-29 核对当前 `quiz-runner` 调用点：

- `subpackages/study/wrong-detail/wrong-detail.wxml:137-139` 使用 `theme="mist-review" mode="wrong-detail"`，配套样式在 `components/quiz-runner/mist-review.wxss`。
- `subpackages/study/review-today/review-today.wxml:119-121` 使用 `theme="default" mode="review"`，属于下方 `practice-mint` 方案；复习设置页的状态标签继续使用局部 `mint`/`mist` 导航变体。
- `subpackages/study/practice/practice.wxml:200-202` 与 `subpackages/exam/exam-runner/index.wxml:17-19` 使用默认主题，不传 `premium-review`。
- `subpackages/study/practice-result/` 使用独立的浅薄荷纵向报告，不使用深色 `premium-review` 主题。

`quiz-runner.wxss` 中仍保留 `.runner-theme-premium-review` 历史样式块，但当前 WXML 调用点没有 `theme="premium-review"`。如需修改当前流程，应读取对应调用方和局部样式；不要继续把 `premium-review` 写作 review-today、wrong-detail 或 practice-result 的现行主题。`wrong-detail` 的导航与底部操作布局以其页面 WXSS 和 `mist-review` 样式为准；review-today 概览仍保留 `trail-arc`、独立操作 dock 与 `page-meta` 100vh 约束。


## 刷题主题变体（practice-mint）

`subpackages/study/practice` 的练习设置/结果、今日复习与 study 完整
`quiz-runner mode="practice"/"review"/"exam"` 按“清新简约 · 专注刷题”薄荷方案实现。
紧凑错题详情以及考试列表/结果页保持独立布局；exam 答题组件与 study 同步，但依赖留在各自分包。共享答题样式集中在组件内的
`practice-theme.wxss`，由 `quiz-runner.wxss` 导入，使用 `runner-reference` 作用域。

| 语义 | 色值 | 用途 |
|------|------|------|
| 薄荷绿 | `#7ED8B5` | 进度、选项状态、强调 |
| 浅薄荷绿 | `#EAF9F4` | 次操作、选中项、辅助背景 |
| 白色 | `#FFFFFF` | 独立题卡、计时器 |
| 深绿 | `#3A6F5B` | 文字、主操作；按钮由薄荷深绿渐变过渡 |

已实现的布局与行为：

- 2026-11-30 刷题配置页按用户参考图改为深森林绿 `#2E5E49` 上半区、
  薄荷绿 `#64C48E` 半圆题量仪表与白色圆角控制面板。导航使用独立
  `premium-nav variant="forest"`，微信胶囊保留系统实现，其余导航变体不受影响。
  科目入口旁展示最近的另一个科目；模式和题量始终展开，开始按钮位于面板底部。
  5／10／20／30 的仪表数字、刻度尺和题量按钮共用原有 `setCount` 事件；
  仪表仅表示本组设置，不表示学习进度。顺序模式显示“自动／由章节诊断确定”，
  隐藏手动指针与选中题量，三个题量入口均禁用；切回随机／智能保留手动偏好。
  原选科底部弹层的模板、样式与控制器保持原样。图标复用已有本地 Lucide，
  半圆与细刻度为数值驱动的 SVG 图表，经本地 data URI 交给原生 image；
  只有设置变化才更新图像，答题进度更新不重复传输。验证记录见
  [配置页参考图重构](PRACTICE_SETUP_REFERENCE_2026-11-30.md)。
- 顶部保留返回和答题卡入口，移除刷题模式的英文重复题号；导航行通过
  `navigationBarHeight`（默认 44px）接收页面计算的微信胶囊导航高度。
- 科目标题下方将题号、总题量和带时钟图标的计时器同排，保留分段进度。
- 题卡按内容自然高度排版，不再通过 `min-height: 100%` 填满屏幕；翻题/交卷按钮
  固定于页面底部（含安全区），不属于题目滚动区；题目滚动区预留按钮高度，长题干、代码、图片末行不会被遮挡。
- 切题底板保持完全不透明且不移动；仅题卡内部内容以 100ms 轻淡至 0.88、沿翻题方向移出 12rpx；父页面更新题目时将本地 `_displayQuestion` 快照、选项、必要的滚动复位与入场类一次提交，以 220ms、36rpx 定向滑入并恢复不透明。移除全透明准备帧与 `wx.nextTick` 二次提交，入场不叠加 opacity transition。
  动画结束事件负责解锁，300ms 定时器仅作缺失事件的兜底；父页面未更新时超时恢复显示。动画期间锁定重复翻题与选项点击。 底部上一题/下一题/交卷按钮保持固定视觉壳，不绑定瞬时 `_animating` class 或 opacity，避免按钮在切题时闪烁。
  顶部始终完整显示，已删除自动折叠状态、开关属性、展开方法、折叠模板与对应样式；已在顶部时不重复复位滚动；题头、计时器与底部导航不参与位移动画。紧凑复习与自行处理动画的父页面保持原流程。
  滚动只记录题目区位置，不修改顶部高度；答题卡跳题、手势翻题、选项与多空选择、
  末题交卷、提交禁用和加载状态使用既有组件事件，不改答题与提交协议。
- 设置模式选中项采用浅薄荷底、深绿边框与勾选标记，题量采用深绿胶囊与刻度指针；
  科目入口使用向下箭头。
- 保持题干五种渲染模式互斥，不另建题干渲染路径；模板只读取组件本地已提交的 `_displayQuestion`，防止父属性先刷新题干、随后才启动动画。
- CODE / MIXED 渲染块按题目 ID 重建，避免沿用上一题的代码横向滚动偏移。切题时题干与选项一起移动，底板、题头、计时器和固定操作条不参与。
- study 与 exam 的 runner JS/WXML/WXSS/主题样式保持一致；exam 本地注册 mp-html / math-question，并拥有本地 code-block 模板、样式、行分割工具与同步的 stem-render 渲染契约，不跨分包引用组件。exam 普通题干与 MIXED 文本块输出真实富文本节点，修复旧 plainText-only 契约造成的空白题干；结构化题干的文字与附加代码段不会被误判为过时片段。
- exam 保留倒计时、只读到时保护、标记、交卷与草稿恢复业务；导航行通过页面计算的 `navBarHeight` 留出微信胶囊空间，计时器辅助标签区分“剩余时间”与“已用时”。标记题用暖色虚线边框，当前题边框优先。
- 答题卡入口使用联网取得的 Lucide `notebook-tabs` SVG，路径保持官方源几何，仅固定薄荷描边色；来源及许可证见 `miniprogram/assets/icons/practice/README.md` 和 `LUCIDE-LICENSE.txt`。
- 底部上一题/下一题（末题为交卷）共用一个稳定的主操作节点，由 `onPrimaryNavigation` 分派下一题或交卷；切题锁定只在 JS 方法层生效，不切换按钮的视觉禁用态，避免固定操作条闪烁。

- 最近科目采用 96rpx 高的单行横向滚动胶囊：深绿选中态、48rpx 科目图标与小箭头；移除重复状态文案、呼吸光点、装饰背景和阴影。继续使用现有最近科目缓存与选择逻辑，长科目名截断显示，辅助标签保留完整名称及选中状态。
- 退出练习提示采用薄荷主题的极简文字与双按钮布局，无警告图标或红色退出按钮；确认后回到当前 `practice` 页面设置界面，保留科目选择。
  提交进行中、提交已接受和待确认快照仍走既有保护分支，不因视觉调整丢弃待确认交卷记录。
- 错题本和练习结果题目索引的无错题状态共用 `study/components/wrong-book-empty` 插画组件；结果页显式使用 `variant="compact"`，插画宽 224rpx、标题 30rpx、说明 22rpx；错题本保持原默认尺寸。结果页面保留全对、跳过或部分作答对应文案。
- 首页底部今日寄语使用浅薄荷描边、22rpx 标签和 24rpx/1.6 正文，内边距为 20rpx 24rpx；继续绑定真实 `dailyBoostText`。练习收益区缩为无独立卡壳的一行提示。
- 切题动画与最近科目按压反馈支持 `prefers-reduced-motion: reduce`，关闭视觉运动；减少动态效果下仍保留切题状态与输入保护。

验证入口：`cd miniprogram && node tests/test-practice-reference-ui.js`。
新增行为回归：`node tests/test-study-ui-refinements.js`，检查淡出/数据更新/滑入时序、重复操作锁、异常恢复与退出保护分支；同样支持传入 WXML 编译产物，验证极简确认框、最近科目、共享空状态与首页便签的真实模板分支。同步回归入口：`node tests/test-quiz-runner-sync.js`，可传入 WXML 编译产物，检查两套组件一致性、原子渲染、长题滚动复位、动画期间作答/标记/交卷保护、五种渲染模式与本地分包导入。
该脚本检查布局约束、选中态、箭头方向与组件导航/提交/折叠行为；可选地传入
微信 WXML 编译器的 JS 产物路径，额外验证实际模板的首题、末题及非练习模式。
2026-10-07 使用本机微信原生 WXML/WXSS 编译器验证上述页面与组件（含模板和样式导入），编译及模板分支测试通过；源码体积和打包质量脚本通过。
单文件编译不等同于真机验收。
2026-10-07 已打开微信开发者工具，并将本轮 10 个修改文件定向同步到 Windows 项目镜像（未做全量同步）。
使用临时合成数据、运行时请求 mock 验证首页 NOTE、最近科目、结果错题复盘空状态，以及完整 runner 的下一题、上一题、答题卡跳题与重复点击锁定；截图确认题头和底部导航保持稳定。
模拟器记录的三个切题序列约 0.3s 完成并解锁，未出现重复点击多跳题；此为状态时序取证，不是帧率或真机流畅度测试。过滤 console 中的 SyntaxError / TypeError / ReferenceError 与动画事件错误，无命中。
验证后恢复请求 API，并重新进入练习设置页清除临时页面状态；未交卷、未写入学习记录。真机动画与系统减少动态效果设置仍需验证。
同日追加切题闪烁修复：去掉整张题卡淡至透明与隐藏准备帧，将运动隔离到 `runner-question-motion`；动画结束监听绑定在运动层自身。模拟器对下一题、上一题与跳题采样，题卡底板 opacity 始终为 1、transform 为 none，内容 opacity 最低 0.92；重复点击没有额外跳题，最终输入已解锁。此为运行时样式采样，不是逐帧录像或真机帧率验证。

练习模式图标使用 Lucide 原始 `shuffle` / `list-ordered` / `target`，计时器使用 `clock`；
本地 SVG 仅设置薄荷主题描边色，来源与许可证保留在 `miniprogram/assets/icons/practice/`。
顶部摘要按参考图方案二使用图标圆底、摘要文字、浅薄荷“调整”胶囊。
科目选择弹层、练习确认框、结果复盘弹层、今日复习题量/决策弹层使用同一色调；
正确/错误/警告保留语义色，不把错误状态强行变绿。
今日复习通过 `reviewNavigationHeight` 设置可用视口高度，使用共享 runner 的内部滚动布局。


2026-10-07 runner 同步收尾：study/exam 的普通题、CODE 长题、答题卡与新图标已经在模拟器中检查；两套切题样式采样均检测到实际位移，底板 opacity 始终为 1、内容最低 0.88，下一题重复点击/上一题/跳题后正常解锁。视觉检查发现 exam 旧渲染契约的空白普通题干，已同步 stem-render 并再次确认题干可见；标记按钮显式覆盖旧荧光边框，标记答题卡移除旧内描边叠加。
同步回归、13 项独立 Node 检查（含渲染 fixture）、study/exam 及相邻页面的原生 WXML/WXSS 编译和编译模板回归通过；Windows 镜像仅定向同步本轮相关源码，未全量 rsync。测试使用合成题目，exam 运行时网络同步与草稿持久化临时禁用，未交卷或写入真实学习记录。
内部 scroll-view 的自动化 scrollTo 未能命中嵌套元素；滚动事件不改题头高度与新题原子复位由 Node 回归覆盖，实际手势滚动、真机主观流畅度与系统减少动态效果设置仍待验证。

### 今日复习提交约束（2026-10-08）

- 今日复习复用 `submit-confirm` 的 `theme="mint"` 与 `layout: 'minimal'`：白色卡片、深绿主按钮、浅薄荷次按钮，不显示顶部装饰条、圆形图标、英文标签或按钮箭头。
- 保留现有分组复习流程，每次提交要求当前复习组的所有题目完成作答，多空题每一空均需填写；不再提供“仅提交已答”或“按不会处理”。标记掌握后移出当前组的题目沿用既有处理。
- 未完成提示只有“继续作答”按钮，点击后定位当前组第一道未完成题；点击遮罩关闭提示也不会提交。全部完成后才显示“继续检查 / 提交复习”。
- 提示期间拦截重复提交；确认后再次校验组与答案，避免异步弹窗期间状态变化导致不完整提交。新增 `tests/test-review-submit-completion.js` 覆盖上述行为与多空完成判断。本轮模拟器/真机视觉验证未执行。

### 练习结果错因回显（2026-10-08）

- “错题分析 / 错题复盘”卡片的错因标签取自归一化后的 `errorDiagnosis.primaryLabel`，兼容 snake_case、camelCase 和诊断响应包装，不再单独读取原始字段。
- 结果页显示以及可见期间载入新结果数据时，通过已有 `/wrong-questions/{id}/diagnosis` 接口刷新当前错题的最新错因，去重并限制最多 4 个并行请求；同步更新复盘列表、筛选列表和错题列表，保留筛选与批量选择状态。
- 页面隐藏、卸载、结果载荷更新或批量错因保存时使旧请求失效；请求失败保留已有错因。`tests/test-practice-result-diagnosis.js` 覆盖标签兼容、返回刷新、列表同步、请求失败与旧响应保护。本轮未进行微信模拟器/真机交互验证。

2026-12-01 今日复习结果统一：每组提交后进入既有 `practice-result`，共享结果报告、题目索引与 AI 复盘。中间组通过 `navigateTo` 保留复习会话，展示「本组复习完成」、剩余题数和「继续复习」；返回时只触发一次原有 `nextGroup`，保留失败重试题的答案与不可变提交标识。最后一组仍使用当前会话累计结果并替换复习页面。缓存失败或中间组导航失败保留原页内结果作为回退，已确认提交不重发。回归覆盖每组跳转、累计统计、部分失败、缓存和导航失败、返回续练以及原生编译模板的标题／按钮分支；本轮未进行微信模拟器／真机运行验收。

### 番茄钟表盘字体流萤（2026-10-08）

- 仅定时计时新增 `.ring-time-timed`，复用自由计时既有 `free-shimmer` 关键帧；自由计时模板、渐变、暂停样式保持原样（4 秒线性循环、200% 背景宽度、文字裁剪），不增加 JS 动画或更新定时器。
- 自由计时保留绿色渐变与字体规格；定时计时以窄幅同色系高光带流动（替代不明显的透明度渐变），只改变原色的局部明暗，保留浅色/深色主题专注阶段的 `#168CB8` / `#72DDF2` 和休息阶段的 `#C66A1B` / `#F8B96B`，字体尺寸、字重、字距与光晕不变。
- 倒计时暂停时停用字体流萤；系统减少动态效果时只停用倒计时动画并恢复原色实心文字，不改变自由计时既有行为。`tests/test-pomodoro-timer-shimmer.js` 验证共享样式与配色契约；本轮未进行微信模拟器/真机动画视觉验证。

---

## 相关链接

- [[docs/frontend/UI_RULES.md|UI_RULES]] — 小程序 UI 规则
- [[docs/frontend/COMPONENT_RULES.md|COMPONENT_RULES]] — 组件规范
- [[docs/frontend/render-invariant.md|render-invariant]] — 渲染不变性

### 练习结果参考报告（2026-12-01）

`practice-result/report-content.wxml` 与 `report-content.wxss` 承载报告主体：
浅薄荷 `#F2FAF5` / `#FBFDFC` / 白底、深绿 `#022C22` 数值与 `#065F46` 主按钮，
错误状态用 `#EF4444`。微信胶囊按系统实际边界留白，顶部和底栏固定，
正文单一纵向滚动。大号正确率、分段逐题条、四项统计、七日胶囊柱、自然高度
题目索引与双列勋章按参考图排布；索引支持全部/错题与批量标记。

`utils/report-view.js` 只构造真实数据的展示字段，`report-page-methods.js` 注入 API
和微信能力承载报告交互；页面保留原有控制器边界，未增加依赖。徽章只显示真实
进度与解锁状态，接口缺失奖励及单题耗时则省略。0% 与无作答有独立图形语义。

原题目解析及 AI 抽屉模板保留在 `index.wxml`，样式归入 `result-reader.wxss`；
结果正文重构不改变它们的生成、重试、关闭与缓存协议。原生编译、真实模板
分支回归、浏览器布局代理和打包检查记录见
[PRACTICE_RESULT_REFERENCE_2026-12-01.md](PRACTICE_RESULT_REFERENCE_2026-12-01.md)。
