# 小程序 README 总览图

在仓库根目录运行。README 使用 [8 张精选图](../../assets/miniprogram-highlights.webp)，点击后打开 [完整 25 张总览](../../assets/miniprogram-overview.webp)。精选图直接复用逐张原图，由 `generate-highlights.py` 生成；可在本地打开 [index.html](../../assets/miniprogram-overview/index.html) 查看完整图排版源文件，原图在同目录的 [screens](../../assets/miniprogram-overview/screens/)。

## 生成与检查

需要 Node.js 22+、已有的 Playwright 与 Chromium、Python 3 + Pillow、微信开发者工具附带的原生 `wcc` / `wcc.exe`，以及中文字体。本次复用机器已有工具，没有新增 npm 依赖、下载浏览器或连接业务接口。Linux 本次使用 WenQuanYi Zen Hei；其他字体和浏览器版本可能改变排版与像素。

先指定本机工具路径；Playwright 可以使用现有工程依赖或工具缓存，无须安装到本仓库：

```bash
export WCC_PATH='/absolute/path/to/WeChatDevTools/node_modules/wcc-exec/wcc.exe'
export PLAYWRIGHT_MODULE='/absolute/path/to/node_modules/playwright'
# 若使用 Playwright 默认浏览器缓存，此项可以省略。
export CHROMIUM_EXECUTABLE='/absolute/path/to/chrome-headless-shell'

# 先采集页面并生成 1200px 宽的小尺寸审查图。
node scripts/readme-miniapp/generate.cjs --draft
python3 scripts/readme-miniapp/verify.py --draft

# 确认草图后复用截图，生成 3600px 宽的最终无损 WebP。
node scripts/readme-miniapp/generate.cjs --compose-only
python3 scripts/readme-miniapp/verify.py
```

不带参数会重新采集全部页面并生成最终图。`--compose-only` 校验页面源码、资源、数据夹具、适配器与截图哈希；它只允许复用未改变的采集结果。修改 `sheet.css` 后可以直接重排，修改小程序源码、`fixtures.cjs`、`runtime.css` 或渲染适配器后需重新采集。已保存的图像与清单可仅用 `verify.py` 检查，不需要浏览器或开发者工具。

完整总览素材更新后，用 `python3 scripts/readme-miniapp/generate-highlights.py` 重建 README 精选图和校验清单。精选页为学习首页、学习报告、专项练习、错题本、408 真题、知识点详情、速记卡库和番茄钟统计。

生成器使用临时目录保存 PNG 和编译中间结果，完成后仅移除自己创建的临时目录。原有 `assets/miniprogram-preview.webp`、`miniprogram-review.webp` 保留为历史素材，中英文 README 均改用本总览图。

## 来源与边界

- 页面结构、条件分支、循环和 WXS 来自当前 `miniprogram/`，经微信原生 WXML 编译器输出 VDOM；组件按当前 `usingComponents` 展开，WXSS 导入与本地图片、字体直接复用。
- `fixtures.cjs` 提供固定日期的合成数据，不使用真实账号、消息、题库、关联码、Token 或后端。学习报告使用真实 `buildTrends` / `buildTrendPlot` 输出七天折线图；速记卡浏览与背诵分别渲染；专注统计调用原有 `renderTrendBars` 绘制模拟数据。
- `source-renderer.cjs` 只采集 Page/Component 声明及必要的纯视图转换。不会调用页面生命周期或 API；浏览器 HTTP(S) 请求被阻断。单页视口为 390 × 844，2 倍采集，得到 780 × 1688 的无损 WebP。
- `runtime.css` 适配原生标签、导航、状态栏和胶囊。手机外壳属于总览排版；它不是采集自真实手机。浏览器组件样式作用域、原生标签、字体、安全区、手势和 Canvas 环境与微信存在差异，不能用本图证明微信模拟器、Android/iOS 真机、交互、性能或真实数据链路验收。
- 仓库没有安装 `miniprogram-automator` / `miniprogram-ci`，本轮没有使用已连接的微信自动化会话。原生编译器与 Chromium 已实际执行；这是源码渲染预览。
- [Playwright 截图接口](https://playwright.dev/docs/screenshots) 的 `fullPage` 用于输出整张总览；最终 PNG 中间结果由 Pillow 编码为 WebP。生成器同时验证图片解码与手机框边界。

`manifest.json` / `draft-manifest.json` 记录 Git revision、Node/Chromium 版本、编译器哈希、输入文件哈希、每张截图、原始路由、最终尺寸和输出哈希。它们描述本次源码快照，不能证明线上版本。

## 覆盖清单

分母为 `app.json` 注册的 **28 个完整路径**，包含 2 个主包页面和 26 个分包页面。分子按完整路径去重，为 **24 个页面，85.7%**；总览有 **25 张预览**，速记卡的浏览与背诵共用同一路由，仅计一次。弹层、组件、查询参数和不同状态均不增加覆盖分子。脚本会拒绝未解释的新路由和低于 80% 的覆盖。

| 预览 | 页面 | 注册路径 |
|---|---|---|
| 01 | 学习首页 | `pages/home/home` |
| 02 | 学习计划 | `subpackages/plan/index` |
| 03 | 学习报告（七日模拟折线） | `pages/dashboard/dashboard` |
| 04 | 微信登录 | `pages/login/login` |
| 05 | Web 账号关联 | `subpackages/account/admin-binding/index` |
| 06 | 专项练习 | `subpackages/study/practice/practice` |
| 07 | 练习结果 | `subpackages/study/practice-result/index` |
| 08 | 错题本 | `subpackages/study/wrong-book/wrong-book` |
| 09 | 错题详情 | `subpackages/study/wrong-detail/wrong-detail` |
| 10 | 今日复习 | `subpackages/study/review-today/review-today` |
| 11 | 408 真题套卷 | `subpackages/exam/paper-list/index` |
| 12 | 计时考试 | `subpackages/exam/exam-runner/index` |
| 13 | 考试结果 | `subpackages/exam/result/index` |
| 14 | 考试记录 | `subpackages/exam/history/index` |
| 15 | 错题导出设置 | `subpackages/export/export-config/export-config` |
| 16 | 知识图谱 | `subpackages/knowledge/knowledge-subject/index` |
| 17 | 知识点详情 | `subpackages/knowledge/knowledge-detail/index` |
| 18 | 速记卡库 | `subpackages/formulas/library/index` |
| 19 / 20 | 速记卡浏览 / 背诵 | `subpackages/formulas/reader/index` |
| 21 | 番茄钟 | `pages/pomodoro/pomodoro` |
| 22 | 专注统计 | `subpackages/productivity/pomodoro-stats/index` |
| 23 | 消息中心 | `subpackages/account/notifications/index` |
| 24 | 消息详情 | `subpackages/account/notifications/detail` |
| 25 | 导出记录 | `subpackages/export/export-records/export-records` |

未展示的 4 个页面仍保留在分母：

| 注册路径 | 原因 |
|---|---|
| `pages/agreement/user` | 用户协议，长正文与另外两份协议共用 `agreement-document.wxml` |
| `pages/agreement/privacy` | 隐私政策，同布局长正文 |
| `pages/agreement/ai` | AI 免责声明，同布局长正文 |
| `subpackages/animation/animation-index/animation-index` | 开发用动画预览，不属于主要学习流程 |

视觉采用项目现有品牌和浅纸色背景，五组各五张，统一手机边框、短标签和留白。1200px 草图用于总览审查；README 内可辨识页面结构与流程，细节应点击最终大图或查看单页原图。

## 本次验证（2026-12-29）

最终图 3600 × 9654，2,803,228 字节（无损 WebP）；草图 1200 × 3218。25 张单页均可解码，25 个手机框均在画布内；浏览与背诵截图不同，学习报告七日折线与专注统计柱图已做局部放大审查。以 900px 宽检查 README 缩放效果，页面标题与分组可辨识，正文细节通过原图阅读。

原生编译覆盖 75 个 WXML/WXS 文件；保存并核验 830 个源码/资源哈希。配置解析 28 项、渲染不变量 47 项、渲染夹具 108 项通过；84 个组件引用路径与包质量检查通过，生成脚本语法检查和 README 相对链接检查通过。没有修改小程序运行时源码。

知识库 build 已执行；严格检查报告 177 处现有非研究类断链、0 处锚点失配，仓库 HEAD 的 `docs/_meta/health.md` 已记录同样的 177 处问题。生成过程仅改变元数据时间戳，已移除这些时间戳改动；未扩大修改文档范围。微信模拟器、真机与 API 端到端验收未执行。
