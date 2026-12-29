# 组件规则

> 2240AI 前端组件命名、使用规范。基于小程序原生框架。
> 适用范围：`miniprogram/`；Web Admin 组件复用、键盘、焦点与浮层规则见 [ADMIN_UI_RULES](ADMIN_UI_RULES.md)，已实施原语见 [Admin 设计系统](../ui-refactor/design-system.md)。

---

## 图标

遵守 [UI_RULES](UI_RULES.md)「图标来源与实现」：所有图标须联网取得并记录来源许可，禁止 CSS／WXSS 手绘和字符拼图。组件通过 `image` 复用本地官方资源。

受控历史例外：`styles/tokens.wxss` 仍保留 `.line-icon` 及 `check/chevron/close/exclamation/dot` 伪元素，供首页游客引导关闭按钮与 study/exam 的 `quiz-runner` 实际使用；不得新增同类手绘图标，修改相关组件时再迁移为本地授权资源。

---

## 命名约定

- 页面路由：小写 + 连字符（`wrong-book`、`practice-result`）
- WXML class：小写 + 连字符（`action-card`、`subject-row`）
- JS 变量：小驼峰（`wrongStats`、`practiceCount`）
- 事件处理：`handleXxx` 或 `onXxx` 命名

---

## 共享样式与局部组件类（2026-12-29）

卡片不是默认分区手段；仅在需要强调信息分组、交互区域或重要数据时使用。模块优先通过背景明度、同色系渐变、间距、留白和排版层级区分，遵守 `UI_RULES.md`「卡片克制与同色系层次」。

`miniprogram/styles/components.wxss` 当前只提供以下共享类：

| 类名 | 用途 |
|------|------|
| `.stat-label` | 统计标签 |
| `.subject-icon` | 科目图标 |
| `.empty-state` / `.empty-title` / `.empty-desc` | 空状态容器、标题与说明 |
| `.section-title` | 区块标题 |

2026-12-26 提交 `20060b481` 已移除全局 `.card`、`.btn-*`、`.tag-*`、`.list-item` 等无消费者组件类。按钮、标签、卡片与列表由对应页面或组件在局部 WXSS 中实现；新增共享类前必须确认真实复用，避免把页面风格上升为全局契约。

---

## 布局约定

- 页面背景：默认 `#F8FAFF → #EEF5FF` 渐变（`app.wxss`）；页面可在自身 WXSS 覆盖
- 微信窗口/导航背景：`#F4F4EE`，文字黑色（`app.json` 的 `window`）；页面内自定义导航以 `UI_RULES` 和对应组件为准
- 内容最大宽度：750rpx
- 卡片间距、列表项高度与底部操作栏 padding 由具体页面或组件局部 WXSS 约定
- 页面使用 Flexbox 布局

---

## 交互规则

- **练习模式**：随机抽题 → 作答 → 提交判分 → 显示结果 → 自动记错题本
- **复习模式**：今日待复习题 → 作答 → 质量评分 → 更新 SM-2
- **导入流程**：上传 → 解析 → 暂存区 → 逐题审核 / 批量审批 → 正式入库
- **AI 分析**：用户主动触发，结果缓存，不自动调用
- **加载态**：下拉刷新 + 上拉加载更多
- **空态**：友好提示，如"还没有错题，继续加油！"
- **错误态**：显示重试按钮

---

## 全局样式引用

`miniprogram/app.wxss` 已全局引入 `styles/tokens.wxss`、`styles/components.wxss`、`styles/route-transition.wxss` 与 `styles/physical-motion.wxss`。页面 WXSS 主要维护页面独有样式，不应依赖已删除的全局颜色、间距、按钮、卡片或标签工具类。

---

## 跨分包共享组件注册

### 考试流程复用（2026-11-24）

- 刷题、复习、错题本与考试使用同一 `components/submit-confirm/submit-confirm`。
  原 study 组件原样迁入主包，并在 `app.json` 注册；考试退出/交卷采用已有 minimal 布局，
  保留考试草稿 60 分钟、交卷后不可修改等考试规则。考试不再展示待检查按钮、答题卡标记或待检查题数。
- AI 正文模板、追问动作模板和 `utils/teacher-presentation` 位于主包，供错题详情、练习结果和考试结果复用；
  错题详情的原有样式保留。考试 AI 面板先选题再选动作，提供错误/降级重试，保留 `exam_attempt_id` 上下文。
- 考试结果页使用主包 premium-nav 与可滚动内容区；展示得分/满分、答对/答错/未答，
  雷达网格改为五边形 SVG。数据坐标严格取真实百分比，全零或单轴非零时允许图形退化为点或线；
  不人为抬高 0% 以制造面积。完整知识点名称及答对/未答题数在图表后列出。
  未作答维度不标为已确认薄弱项，也不进入表现较好排名；缺失维度明确标记暂无数据。
- 得分率使用 20rpx 细圆角填充、柔和高光和稀疏刻度余量轨道，数值在轨道上方右对齐；
  底部知识点正确率使用 20rpx 细轨道、同色透明度渐变填充、细高光和空心端点，
  百分比位于轨道上方并限制在容器内，下方展示答对题数。0% 不渲染填充，100% 填满轨道。
  填充使用一次性 transform 展开，遵守减少动态效果偏好；数据条与下方实色操作按钮在高度和色彩重量上区分。
  雷达采用半透明薄荷绿数据面、实线轮廓与白底空心节点，60%/80% 网格使用虚线，刻度为 0–100。
  不添加不存在的目标或对比数据系列。
- 结果页整体层级精修（2026-11-25）：成绩数字为主要视觉锚点，作答统计在常规手机宽度下横向紧凑排列，
  小于等于 360px 时回到数字/标签上下排列。雷达后的知识点列表带“维度明细”标题，
  优秀/良好与待提升状态保留文字并配合柔和色彩区分；优势知识点区采用开放分区，减少连续白卡的重复感。
  已精修的雷达、两组进度条和胶囊操作按钮的内部样式保持不变。

回归入口沿用 `test-exam-result-page-wiring.js`、`test-exam-result-view.js`、
`test-package-quality.js`、`test-component-paths.js` 与既有 study/错题详情/原生 WXML 编译回归。
设计流程参考：Impeccable、UI/UX Pro Max、Unslop（Damir Sokolovsky / @heydamir，CC BY 4.0）。

### 共享 JavaScript 模块（2026-11-24）

普通分包的同步 `require` 只能指向主包或本分包，不能引用另一个普通分包。
微信官方依据：[分包引用原则](https://developers.weixin.qq.com/miniprogram/dev/framework/subpackages/basic.html)。
`study` 与 `exam` 共用的 `ai-teacher-408.js`、`ai-teacher-request.js` 统一放在
`miniprogram/utils/`，不保留分包内副本。考试成绩页在用户请求 AI 时才加载请求模块，
加载异常由 AI 面板处理，不阻断成绩加载；切换教学动作沿用当前结果的题目 ID。

`node miniprogram/tests/test-package-quality.js` 已包含打包范围内 JavaScript 的静态
`require` / `import` / `export ... from` 分包边界检查，拒绝主包引用分包、普通分包
相互引用及独立分包引用主包。该检查不覆盖动态计算模块路径或分包异步化 API。
`test-exam-result-page-wiring.js` 覆盖成绩页独立加载、AI 模块加载失败与教学动作上下文。

主包共享组件 `app-dialog` 和 `premium-nav` 在 `miniprogram/app.json` 的
`usingComponents` 中全局注册，分别指向 `/components/app-dialog/index` 和
`/components/premium-nav/premium-nav`；页面已有的局部声明保留。

- 当前配置使用 `lazyCodeLoading: requiredComponents` 和 `ignoreDevUnusedFiles: true`；
  全局注册与组件路径由 `cd miniprogram && node tests/test-component-paths.js` 检查。
- `app-dialog` 使用显式闭合标签（`<app-dialog ...></app-dialog>`），不使用自闭合写法。
- 极简确认框可传 `hideIcon`、`hideAccent`、`hideEyebrow`；登录提示复用该模式，不得在页面中另写原生 `wx.showModal`。
- 修改共享组件注册后，仍需在微信开发者工具编译并验证分包页面；
  Node 检查不代表开发者工具打包、模拟器或真机已验证。

---

## 组件契约：quiz-runner（统一答题 UI）

`miniprogram/subpackages/study/components/quiz-runner/` 与 `miniprogram/subpackages/exam/components/quiz-runner/` 是两份同步维护的统一答题组件，分别供 study 的 practice、review-today、wrong-detail 与 exam 的 exam-runner 使用，不跨普通分包同步引用。

- **属性**：`theme`（页面可传字符串；当前调用点使用 `default` 与 `mist-review`，`premium-review` 仅保留历史 CSS）、`mode`（`practice` / `review` / `wrong-detail` / `exam`）、`flowLayout`（页面内嵌不用自身滚动）、`compactReviewMode`（隐藏深色 hero）、`externalSwitchAnimation`（外层统一动画切题时组件只上报事件不自己加动画类）、`readonly`（只读复盘高亮正确/错误）等；完整属性见组件 `properties`
- **状态分离**：可变答题状态通过 `answerState` 属性传入，与不可变的 `currentQuestion`/渲染负载分离；兼容旧调用方在 `currentQuestion._optionList/_blankOptionGroups` 上提供作用域字段
- **渲染**：复用题干渲染不变性——`SEGMENTS / RICH_TEXT / CODE / LATEX / MIXED` 分支见 `render-invariant.md`；`CODE` 走 `scroll-view` + `<text>`（零 HTML），`MIXED` 内部按块独立渲染
- **事件**：`selectoption` / `selectblankoption` / `prev` / `next` / `jump` / `submit` / `master` / `exit` / `toggleanswercard`
- **滑动切题**：`onTouchStart/End` 识别横向滑动（`absDx >= 44 && absDx > absDy*1.1`），`data-swipe-block` 标记的图片/选项可单独拦截滑动，防止阅读代码/公式时误切题

### 页面动画约定（externalSwitchAnimation）

wrong-detail 使用此模式：题目区 + AI 学习建议放在同一个父容器，由页面统一控制一次淡出/淡入（`QUESTION_SWITCH_OUT_MS=150` / `QUESTION_SWITCH_IN_MS=170`），quiz-runner 内部不再计时，避免两个区域各自动画不同步。

---

## 组件契约：formula-card（公式卡）

`subpackages/formulas/components/formula-card/` 渲染公式卡内容（title / 公式块 / 条件 / 符号表 / 错误提示 / 示例）。

- 所有混合文字 + LaTeX 内容经 `formula-content.normalizeMixedContent` → HTML → `mp-html-parser` + KaTeX 插件渲染，链路见 `render-invariant.md`
- **行内公式横向滚动**：`shouldScrollInlineFormula`——仅当行内公式真正超长（估算可视宽度 > 34 字符）或为 array/matrix 等块环境时才加 `overflow-x:auto` 滚动容器；短公式保持 `overflow:visible`，避免 Android/微信下原生滚动条像灰色下划线出现在短公式下方
- 公式块复杂度阈值（`prepareFormulaBlocks`）：`complexity > 200` 才 `isScrollable`；`> 185` `is-dense`、`> 120` `is-compact`

---

## 小程序代码质量：包体与媒体预算

2026-10-04 在微信开发者工具 RC `2.02.2607271`、基础库 `3.6.6` 上验证：

- 扫描界面的「主包大小」项实际检查每个编译包，不仅检查主包。修复前超限的是
  `study` 分包（约 1597 KiB），而不是主包；修复包体与上传语法后约 1440 KiB，两项大小检查均通过。
- 「图片和音频资源」项按全包媒体文件合计检查 200 KiB，而非检查单文件大小。
  本次按现有 `packOptions.ignore` 统计的媒体从约 500 KiB 降至约 165 KiB。
- 仅对 `study/components/mp-html/latex/` 中六个已预构建的 `katex*.js` 文件设置
  `babelSetting.ignore`，避免增强编译将已压缩 vendor 二次展开。
  不忽略 `latex/index.js` 或其他业务文件，不关闭 ES6/增强编译或代码质量检查。
- 跳过 Babel 的 vendor 必须预先满足上传语法要求。2026-10-04 的上传错误
  `katex-core.js:1:16623 Unexpected token .` 对应 `i?.type`：现代 Node 与模拟器能运行，
  不代表上传校验能接受。三份 vendor 的 `katex-core.js`、`katex-part-64.js`、
  `katex-part-970.js` 已仅对可选链/空值合并做标准语法降级，保留空值判断、单次求值语义，
  没有对整个 vendor 做 ES5 重编译。升级 vendor 时必须同步三份文件并再次运行语法检查。
- `katex-part-64.js` 的数组单元格分配使用标准 JS `new Array(a.length)`；
  `study`、`exam` 与 `formulas` 三份 vendor 保持该行为一致。矩阵和 array 公式必须纳入回归，
  不能只验证简单公式就认定 vendor 可以直接运行。
- 图片保留 PNG/JPEG 格式、原路径与宽高比，按现有显示尺寸缩小并优化编码；
  PNG 保留透明通道。它们是有损体积优化，后续替换资源需做视觉检查。

回归入口：

```bash
cd miniprogram
npm ci  # 安装测试专用 Acorn；node_modules 不参与小程序打包
node tests/test-main-package-size.js
node tests/test-package-quality.js
node tests/test-katex-vendor-runtime.js
node tests/test-katex-upload-syntax.js
node tests/test-component-paths.js
```

大小脚本按实际 `packOptions.ignore` 排除文件，对主包/分包设置保守源码预算，
并将媒体源码合计预算限制为 190 KiB，为开发者工具的 200 KiB 阈值留余量。
该脚本不是编译器，不能用源码统计替代开发者工具的「重新扫描」；
本次另在模拟器实际 JS 上下文验证了 11 个公式的 HTML/DOM-tree 渲染。
`test-katex-upload-syntax.js` 使用 Acorn 的保守 ES2015 语法检查 study/exam/formulas 的 18 个 vendor JS，
并校验三份文件字节一致；`test-package-quality.js` 同时调用此语法检查。
Node 回归在独立进程测试 33 个公式案例，包含重音、上下标、矩阵、带分隔线数组和 aligned；
本次临时对比确认修复前后 HTML 完全一致。语法回归与质量扫描不能代替微信服务器实际上传，
本次未执行新的版本上传或发布。
Android/iOS 真机渲染仍未验证。

### 2026-12-03：学习计划页拆分为独立分包（study 源码预算回落）

study 分包源码因持续增长达到 1,542.1 KiB，超过既有 1.50 MiB 保守源码预算（未提高阈值）。
按根因处理原则，将内聚的「学习计划」页从 `subpackages/study/study-plan/` 迁到独立分包
`subpackages/plan/index`（相对依赖层级由 `../../../utils/*` 调整为 `../../utils/*`），
在 `app.json` 注册 `subpackages/plan`；`plan` 仅由首页目标入口打开，故加入首页的 `preloadRule` 保持预加载一致性，工作台不预加载。
迁移后 study 源码 1,496.4 KiB、plan 45.7 KiB，均通过 `test-main-package-size.js` 与 `test-package-quality.js`；
同步更新受影响的 `test-home-mastery-fallback.js`、`test-guest-experience.js`、`test-route-transition-contract.js`、
`test-study-plan-save.js` 及 `scripts/test-408-feature-integration.js`、`scripts/test-v6-ui-refinements.js` 参考路径。
该结论来自源码统计，不等于微信开发者工具编译或真机验收。

### 2026-12-29：quiz-runner 纯模块去重与媒体预算修复

study 分包源码再次达到 1,540.9 KiB，且公式速记背景加入后全包媒体源码达到
245.9 KiB，均超过既有 1.50 MiB 分包和 190 KiB 媒体守卫。未提高阈值：
把 study 与 exam 中逐字节一致、无内部依赖的 `question-answer-patch.js`、
`question-view-commit.js`、`navigation-methods.js` 去重到主包
`utils/quiz-runner/`；两张 756×1344 公式背景保持分辨率和裁剪不变，重新编码为
WebP quality 75。修复后 study 1,533.4 KiB、exam 750.6 KiB、主包 650.7 KiB、
媒体 181.2 KiB，全部低于既有预算；纯模块与两包本地组件边界回归通过。

### 2026-10-27：study 运行时迁入主包（历史）

该次把 study 的六个预构建文件迁到主包 `vendor/katex/`；2026-11-01 已按微信工具“主包未使用JS”提示移除，study 恢复本地全量副本。以下文本是历史状态，不代表当前结构。

study、exam 的 `latex/index.js`、Parser、组件模板和样式保留各自实现。study 的 DOM-tree
转 rich-text 与 exam 的 HTML 解析存在语义差异，不能合并包装器或替换整套组件。
2026-11-01 当前规则：普通分包不得把主包 vendor 作为运行时依赖；如再次提取主包 vendor，必须保持至少一个主包直接消费者，并重新验证微信打包扫描。
这次曾把 study 源码降至 1,124,220 字节；2026-11-01 恢复本地副本后，按 `packOptions.ignore`
排除文件的 study 源码为 1,485,461 字节（1450.6 KiB）。当时采用 1.45 MiB 临时预算
（整数上限 1,520,435 字节），余量为 34,974 字节；后续 2026-12-03 起 study 按 1.50 MiB
预算管理，精确值与守卫以 `miniprogram/tests/test-main-package-size.js` 为准。

历史测试曾有主包 vendor 哈希与六转发入口检查；`test-katex-main-vendor.js` 已删除。
当前语法/一致性与 vendor runtime 检查均覆盖 study/exam/formulas 三份副本。
比较包括默认/natural 布局、复杂矩阵、无效 LaTeX 和中文；不要求 study 与 exam 节点相同。
质量与运行时回归已接入 reliability；加载顺序对照脚本保留，但其主包 vendor 专用边界测试已删除。

恢复本地副本时最初仅有 Node 与源码体积证据；后续编译配置修复与模拟器验证见下节，
不能复用历史扫描结果作为本次验收。

### 2026-11-01：恢复 study 预构建 vendor 的精确 Babel 排除

用户截图显示「主包尺寸（不包含插件）应小于 1.5M」未通过，包体详情中 study 为 1495.1 KB。
恢复 study 本地 KaTeX 副本时同时清空了 `babelSetting.ignore`，使六个预构建文件再次进入
增强编译链。现将这六条排除路径从旧的主包位置改为当前 study 位置，避免二次编译展开；
不排除 `latex/index.js` 和其他业务代码，不新增打包忽略项，不调整大小预算。

`test-package-quality.js` 校验六条精确路径存在、仍参与打包且主包对应 vendor 文件不存在。
study 也重新纳入 ES2015 上传语法检查，防止跳过 Babel 后出现上传语法错误。
配置已同步到开发者工具实际打开的 Windows 镜像目录并触发重新编译。在模拟器加载 study
错题详情页后，直接调用该分包的 KaTeX 0.16.47，11 个公式的 HTML 与 Node 基准逐项相同，
DOM-tree 转回 markup 也全部一致；覆盖矩阵、带分隔线数组和 aligned。
本地包体/媒体门禁、18 个 vendor 文件的上传语法、33 个独立进程公式案例、43 项渲染不变性、
31 项渲染回归和 48 个组件引用检查通过。

开发者工具代码质量「重新扫描」尚未取得结果；当前命令接口未提供该扫描动作，
Windows 桌面自动化连接受 WSL 工作目录识别错误阻断。编译触发成功、模拟器公式运行和
源码统计均不能代替 1.5M 检查结果。Android/iOS 真机及服务器上传也未验证。

---

## 冷启动会话还原

冷启动默认入口还原规则见 `docs/frontend/LAUNCH_RESUME.md`：只在登录后替换默认首页跳转，
复用现有作答/草稿/番茄钟控制器；微信编译、真机及原生“回首页”行为仍待手工验收。

## 相关链接

- [现有页面物理动效组件](MINIAPP_PHYSICAL_MOTION_2026-11-20.md) — 胶囊形变、手势抽屉、共享卡片转场、交错入场与按钮弹簧的接入和验证边界。
- [[docs/frontend/UI_RULES.md|UI_RULES]] — 小程序 UI 规则
- [[docs/frontend/DESIGN_SYSTEM.md|DESIGN_SYSTEM]] — 设计系统
- [[docs/frontend/render-invariant.md|render-invariant]] — 渲染不变性
- [[docs/frontend/LAUNCH_RESUME.md|LAUNCH_RESUME]] — 冷启动会话还原
