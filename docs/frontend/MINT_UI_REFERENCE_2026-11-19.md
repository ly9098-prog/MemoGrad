# 小程序薄荷设计还原与公式 3D 翻转

更新日期：2026-11-19。状态：代码与本地自动化检查完成，微信运行时及真机验收待完成。改动未提交、未推送、未部署。

> 本页记录首轮 patch 适配。后续按新增“双行信息”登录图进行的通透材质、四科掌握度、图标与图谱优化见 [续轮记录](MINT_UI_REFINEMENT_2026-11-19.md)。续轮已用双行按钮取代本页的独立箭头，掌握度与验证结果以续轮为准。

## 范围与参考

用户提供的 `MemoGrad_login_page.patch`、`memograd-home-mint.patch`、`MemoGrad_知识图谱_薄荷Obsidian.patch` 及四张设计图作为实现与视觉参考。本轮适配到现有小程序，保留真实数据、页面入口、认证与题干渲染边界。公式页依照用户补充，重点是 **3D 卡片翻转**。

| 页面 | 实现结果 |
| --- | --- |
| 登录 | 浅薄荷背景、圆形玻璃徽记、深绿胶囊按钮及独立浅薄荷箭头；保留协议、加载、错误、游客与开发者入口 |
| 首页 | 今日任务、真实数据圆环、四科掌握卡、工具台与每日提示；支持游客、空数据与长昵称 |
| 公式 | 正反面同尺寸、520ms 透视翻转；背面完整公式、独立横滚与纵滚、防误翻和内容更新时复位 |
| 刷题 | 设置页字号、控件热区、题量选中标记、长名称适配；答题页返回／答题卡热区、数字对比度与文本换行 |
| 知识图谱 | 无 Hero 的搜索、状态筛选、主题入口、节点图与详情卡；分页、深层定位、布局缓存与隐藏页面定时器保护 |

品牌标记使用 `miniprogram/assets/icons/memograd-mark.svg`，替换 patch 中带底色的位图，避免在圆形徽记中叠出第二层边框。未新增运行时依赖，未将设计图中的示例学习数值写入业务数据。

## 公式翻转的行为修复

- 翻转舞台为 560rpx，两面共用尺寸；使用 `perspective`、`preserve-3d`、`backface-visibility` 与 WebKit 对应声明，隐藏面的点击禁用。减少动态效果时关闭过渡。
- 原背面只取每组 `readingRows[0].lineItems[0]`，会遗漏后续公式及分行内容。现在完整遍历分组、行与片段，复用预先生成的数学节点，翻面时不重新解析公式。
- 背面使用原生纵向 `scroll-view`，每条长公式可独立横向滚动。专用“翻回正面”入口避免阅读滚动触发翻回；原有完整详情和放大阅读保留。
- 位移超过 10px、多指与取消手势设置 500ms 防误翻窗口；展开阅读期间不翻转。同 ID 的内容改变也会清理旧手势并复位正面。

专项行为回归位于 `miniprogram/tests/test-formula-flip.js`；阅读排版与渲染继续使用原有回归入口。阅读器的历史模拟器结果见 [FORMULA_READER_UI.md](FORMULA_READER_UI.md)，不能作为本轮真机验收结果。

## 知识图谱兼容修复

适配 patch 后，通过独立 reviewer 检查及本地回归修复以下问题。该审查使用可用的同模型 reviewer，不表述为不同模型的交叉审查。

1. 恢复子节点及主题分页，避免 72 节点截断后索引能选中知识点、图上却显示另一节点的情况。每页最多 8 个直接子项／主题，深层节点仍可下钻、定位。
2. 总览每页最多 8 组，每组最多 10 个后代，含中心节点最多 89 个节点；聚焦视图最多 72 个节点。布局按页缓存，单纯切换高亮不重新执行力布局，调整力度时再失效重算。
3. 固定中心节点，避免不同范围共用中心拖动位置；保留其他节点的既有拖动行为。
4. 页面隐藏／卸载时清理待执行的力布局定时器，重新显示时按脏状态恢复。

连线只表达真实的层级与归属关系，去掉 patch 自动构造的同级交叉关系。选中节点沿真实边强调到中心的路径。回归 `miniprogram/tests/test-knowledge-force-layout.js` 覆盖全部叶节点可达、大量根主题的分页预算、缓存／力度失效、索引定位一致性，以及隐藏页面清理。

## 验证与证据

| 检查 | 本轮结果与范围 |
| --- | --- |
| `node --test tests/*.js` | 最终 2796/2796 通过，0 失败、0 跳过；包含新增的 8 项翻转／图谱测试 |
| `node tests/render_regression/run.js` | 31/31 通过 |
| 公式阅读与渲染 | `tests/test-formula-reader-layout.js`、`scripts/test-formula-reader-rendering.js` 通过 |
| 408 功能／策略集成 | `scripts/test-408-feature-integration.js`、`scripts/test-408-strategy-features.js` 通过 |
| 刷题原生模板契约 | `tests/test-practice-reference-ui.js /tmp/memograd-mint-wxml.js` 通过，覆盖首／末题和模式入口 |
| 包体、媒体、组件路径 | 现有质量门禁通过；主包源码约 552.4KiB，study 约 1512.2KiB，总媒体约 173.1KiB；52 处组件引用通过 |
| 微信原生 WXML 编译 | 本轮 9 个页面／组件模板及 2 个导入模板编译通过；编译输出用于刷题契约与预览 |
| 微信原生 WXSS 编译 | 最终 7 个受影响样式入口及 6 个归一化后的导入文件编译通过，退出码 0 |
| SVG 与差异检查 | 品牌 SVG XML 解析、`git diff --check` 通过 |
| Chromium 预览 | 320×720、390×844、430×932；6 个页面及游客／长昵称、翻转、减少动态效果共 22 条记录，无横向溢出，console／pageerror 为 0 |

首轮全量 Node 检查曾出现既有 AI 冷却计时测试的 1ms 边界抖动（期望 300000，实际 299999）；该范围外测试未修改，最终全量运行通过。设计扫描的 4 条 warning 均为原生／数字字体 `Arial` 回退规则，不是编译或运行错误，保留系统字体方案。

预览用 **微信原生 WXML 编译输出、当前 WXSS 与合成测试数据** 在 Chromium 渲染。它可以检查布局及浏览器中的 CSS 透视效果，但不等同于微信模拟器、API 端到端或 Android／iOS 真机验证。包体数值来自仓库源码质量脚本，也不替代微信上传扫描。

390px 公式预览中，翻面前后舞台高度均为 291.1875px，中间帧存在 `matrix3d`，背面包含 5 条显示行；背面滚动保持当前面，返回入口成功翻回。减少动态效果时过渡时长为 `0s`。这些数值仅是该预览视口测量值。

- [登录预览](evidence/mint-2026-11-19/login-390.png)
- [首页长图](evidence/mint-2026-11-19/home-390.png)、[游客首页](evidence/mint-2026-11-19/home-guest-390.png)、[长昵称首页](evidence/mint-2026-11-19/home-long-390.png)
- [公式正面](evidence/mint-2026-11-19/formula-390.png)、[翻转中间帧](evidence/mint-2026-11-19/formula-flip-mid-390.png)、[背面](evidence/mint-2026-11-19/formula-back-390.png)、[背面滚动](evidence/mint-2026-11-19/formula-back-scrolled-390.png)
- [刷题设置](evidence/mint-2026-11-19/practice-390.png)、[答题页面](evidence/mint-2026-11-19/runner-390.png)、[知识图谱](evidence/mint-2026-11-19/knowledge-390.png)
- [浏览器检查记录](evidence/mint-2026-11-19/browser-check.json)、[原生编译记录](evidence/mint-2026-11-19/native-check.json)、[Node 最终摘要](evidence/mint-2026-11-19/node-tests-summary.txt)
- [预览脚本](evidence/mint-2026-11-19/preview.cjs)、[浏览器检查脚本](evidence/mint-2026-11-19/browser-check.cjs)；复跑需要已编译的 WXML、脚本内指定的本机 Playwright／Chromium，并从本仓库读取源码。

## 尚需微信运行时验收

在微信开发者工具完整项目编译后，确认登录协议及授权失败反馈、首页真实接口状态、公式双面背面隐藏／嵌套滚动／快速切卡、刷题首末题及底部安全区、图谱搜索／深层定位／分页／拖动及后台恢复。Android 与 iOS 各确认一次公式字体、触摸手势、3D 层合成和系统减少动态效果行为。

本轮未使用生产凭据或修改学习记录。既有 Admin、后端及其他并行改动保留，未纳入本轮交付范围。
