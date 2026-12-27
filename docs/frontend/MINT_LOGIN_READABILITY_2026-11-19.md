# 登录辅助排版、柔和玻璃边缘与公式内容可达性

更新：2026-11-19。基线 `c11389f9`，分支 `codex/miniapp-ui-upgrade`。本轮实现、只读审查与本地验证完成，已提交 `4177bb05`（`fix(miniprogram): 优化登录排版并修复公式内容裁切`）。4路径与清单、已审查差异一致，本任务无剩余改动、暂存区为空，作者保持lmh且无AI attribution；并行 Admin、OCR 与脚本改动保留。承接 [公式字体与水波玻璃](MINT_WATER_TYPOGRAPHY_2026-11-19.md)。

## 登录调整

- 协议区改为左侧独立勾选、右侧说明与链接两行排版，共享文字起点；访客入口增加独立间距，备案保持页底层级。复选框保留 88rpx 热区，协议正文链接使用 64rpx 行内热区；三档宽度下三份协议均在同一行且点击区域互不覆盖。
- “我已阅读并同意”用原生 `label for="login-agreement"` 关联 checkbox；文档链接位于 label 外，避免打开协议时误改勾选。认证和协议保存逻辑未改动。
- 圆盘描边 alpha 从 .25 降至 .12，内侧白边从 .80 降至 .44；降低内阴影、扩散高光边缘，保留原有 1.5px 玻璃模糊与圆盘内部水波。页面左上／右下独立绿色光晕保持原位置。

## 公式内容检查与修复

独立只读布局评估由 Arendt 子agent 完成，主agent随后对建议与最终实现做可执行验证；这不是跨模型审查或微信运行时验收。基线评估见 [记录](evidence/mint-login-reading-2026-11-19/layout-assessment.md)。

常规正反面内容可以在卡内滚到末尾；背面固定窗口与隐藏滚动条使首屏容易被误判为截断。本轮打开正反面原生纵向滚动条，并补充明确文字提示，保留现有翻转和手势隔离。

同时确认并修复两个既有边界缺陷：

1. 连续长英文标签超出纵向窗口，横向尾部不可达。为标签设置 `min-width:0`、`max-width:100%`、border-box 和词内换行，保持完整文本。
2. 展开的例题／说明仍受 `max-height:6000rpx` 与 overflow:hidden 约束，长内容下半部分不能展开。本轮展开态改为 `max-height:none`；收起态继续为 0，保留透明度过渡。

背面的适用条件原来仅在无公式且无摘要时显示，下方正文始终存在。本轮只要条件存在就在背面展示，避免复习时遗漏该信息；这项属于内容呈现补全，不描述为整页数据丢失。

最终 320／390／430px 检查结果：

| 检查 | 320px | 390px | 430px |
| --- | --- | --- | --- |
| 64 个连续 W 标签：窗口／内容宽 | 256／256px | 313／313px | 346／346px |
| 背面可滚窗口／内容高 | 149／1193px | 182／1367px | 201／1506px |
| 高矩阵高度 | 242px | 278px | 306px |
| 超宽公式滑动 | 横滑到最右端 | 横滑到最右端 | 横滑到最右端 |
| 12 道长例题展开高度 | 11595px | 11344px | 12508px |
| 最后答案相对底部胶囊 | 高于胶囊约93px | 高于胶囊约114px | 高于胶囊约125px |

上述为合成边界夹具，不代表业务库中某张卡的实际内容。无需调整阅读页胶囊与已有安全占位；末段仍可滚到其上方。

## 审查与验证

按 review-agent 对本轮 4 路径最终完整差异及相关代码进行只读审查，未发现新引入且未解决的 actionable findings。此阶段由当前 agent 完成，未将同一模型自检表述为其他模型独立审查。

| 检查 | 结果 |
| --- | --- |
| 小程序全量 Node | 2805 passed，0 failed／skipped；[日志](evidence/mint-login-reading-2026-11-19/node-tests-final.txt) |
| 渲染回归 | 31/31 passed；[日志](evidence/mint-login-reading-2026-11-19/render-tests-final.txt) |
| 原生局部编译 | WXML 9入口＋2导入、WXSS 8入口＋6导入通过；[记录](evidence/mint-login-reading-2026-11-19/native-check.json) |
| 最终浏览器 | 登录7项、公式18项，共25项；三档无横向页面溢出、缺图、console error／pageerror；[登录](evidence/mint-login-reading-2026-11-19/round-2/login-check.json)、[公式](evidence/mint-login-reading-2026-11-19/round-2/formula-check.json) |
| 基础检查 | compileall、全app约定Ruff、本任务diff检查通过；[Ruff](evidence/mint-login-reading-2026-11-19/ruff-app.txt) |
| 布局扫描 | 实施前后均返回空列表；实际对齐、点击、内容可达性以浏览器测量与源代码为准 |

公式检查覆盖104字标题与8个标签、连续长词、多组公式、高矩阵、无法拆分的超宽公式、末尾变量／记忆提示／适用条件、12道长例题及收起后重新展开。数学归一化把哨兵中的 ASCII 连字符转为减号，第一次夹具断言因此失败；读取实际末例确认文本完整后，仅修正比较方式，产品代码未因此改变，详见 [夹具说明](evidence/mint-login-reading-2026-11-19/harness-note.md)。没有追加第三轮视觉抛光。

浏览器预览使用原生编译 WXML、源 WXSS、合成数据及 Chromium；事件桥接不等于微信原生 checkbox、登录、手势或运行时滚动条验收。本轮未执行微信开发者工具完整项目运行、真实API端到端或 Android／iOS 真机验收。无新增依赖、后端业务变更、资源删除或生产操作。

## 效果与来源

- [最终登录390px](evidence/mint-login-reading-2026-11-19/round-2/login-390.png)、[320px](evidence/mint-login-reading-2026-11-19/round-2/login-320.png)
- [长标签完整换行](evidence/mint-login-reading-2026-11-19/round-2/formula-long-tag-390.png)、[背面末项](evidence/mint-login-reading-2026-11-19/round-2/formula-back-end-320.png)、[长例题最后答案](evidence/mint-login-reading-2026-11-19/round-2/formula-examples-end-320.png)
- [4路径清单](evidence/mint-login-reading-2026-11-19/task-paths.json)、[提交后核验](evidence/mint-login-reading-2026-11-19/post-commit-check.json)

按项目要求先尝试社交媒体→社区→GitHub→官方检索，Google 返回脚本挑战，前三类没有取得可用案例；Firecrawl CLI及其引用的搜索技能缺失，使用普通网络读取作为回退，未安装工具或修改配置。记录见 [检索](evidence/mint-login-reading-2026-11-19/bug-search.json)。最终从 [MDN max-height](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/max-height)、[MDN word-break](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/word-break)、[微信 label](https://developers.weixin.qq.com/miniprogram/dev/component/label.html)、[微信 scroll-view](https://developers.weixin.qq.com/miniprogram/dev/component/scroll-view.html) 核实语义与属性；摘录见 [来源记录](evidence/mint-login-reading-2026-11-19/official-css-native.json)。

文档、脚本、截图继续按既有 ignore 配置保留本地，不强制加入源码提交。本轮仅本地提交，不推送或部署。
