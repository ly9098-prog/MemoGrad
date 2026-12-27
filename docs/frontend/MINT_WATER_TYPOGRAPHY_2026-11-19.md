# 公式可读性与登录水波玻璃精修

更新：2026-11-19。实现、review-agent 只读审查、修复与本地验证已完成，已提交 `c11389f9`（`fix(miniprogram): 优化公式可读性与登录水波玻璃`）；基线 `6bfea146`，分支 `codex/miniapp-ui-upgrade`。提交 11 个路径与清单和审查差异一致，本任务无剩余改动，暂存区为空；作者保持 `lmh`，无 AI attribution。本轮承接 [薄荷界面精修](MINT_UI_POLISH_2026-11-19.md)，不包含并行 Admin、OCR 或脚本改动。

## 页面结果

| 页面 | 本轮调整 |
| --- | --- |
| 公式翻转卡 | 中文采用系统字体，数学保持已有 KaTeX 字体；标题 500、正文 400、节标题 600，去掉粗重字重与负字距；背面正文 30rpx／1.8，数学 32rpx，标签 24rpx；360px 及以下提高正文、数学与辅助文字字号；保留 560rpx 同尺寸双面、520ms 翻转和长内容滚动 |
| 放大阅读 | 普通屏数学 32→36rpx，小屏 34→38rpx；同步排版预估比例，保留完整公式优先与真实超宽安全分行 |
| 登录 | 玻璃模糊由 3px 减至 1.5px，以薄边、双层高光和圆盘内部错峰水纹表现透明感；水纹只改变 transform／opacity，Logo 固定；隐藏页面或登录中暂停，减少动态效果时保留静态水纹，减少透明度时使用稳定浅色表面 |
| 首页／刷题 | 主要标题、科目、数字与操作字重收敛至 600，减轻粗重感；保留既有数据口径与用户流程 |
| 知识图谱 | “更多主题”与题数辅助文字提高到 24rpx、加深颜色；保留上轮搜索与筛选之间的 24rpx 显式间距 |

用户最后明确要求“登录页的绿色圆形背景光晕按照参考图，不要改为铺在圆盘底部”。最终实现保留近白页面，将绿色圆形柔光放在 `.login-page` 的独立背景层，按参考图左上／右下定位；删除圆盘内局部 `.disc-halo`。圆盘尺寸及水波不决定背景光晕的位置。最终登录截图与专项记录位于 `login-reference-final/`；前两轮登录截图仅作为过程证据，不代表最终构图。

无新增运行时依赖、字体或图片资源；本轮没有后端业务改动，也没有删除用户文件。

## 审查与修复

按用户指定的 review-agent 检查本轮完整差异与相关调用／测试，再进入修复阶段。审查由当前 agent 完成，未委派，不表述为其他模型独立审查。

**[P2] 同步放大阅读的字号换算比例 — `miniprogram/subpackages/formulas/utils/formula-reading-layout.js:21`。** 普通阅读数学由 28rpx 调整为 32rpx、小屏为 34rpx 后，排版 helper 仍沿用原 32／28 比例，导致宽度被高估。375px 视口下，实际能放入 351px 内容区的两个 151px 片段被误判超宽并拆行。现按普通屏 36／32、小屏 38／34 计算，同步标题高度换算。回归在 320／375／430px 下检查临界可容纳行保持完整，片段实际超宽后仍安全拆分。

修复后检查新增 utility／测试差异与最终登录背景修正，无剩余已确认 findings。

## 验证

| 检查 | 结果与证据 |
| --- | --- |
| 小程序全量 Node | 2805 passed，0 failed／skipped；[日志](evidence/mint-water-type-2026-11-19/node-tests-final.txt) |
| 题目渲染回归 | 31/31 passed；[日志](evidence/mint-water-type-2026-11-19/render-tests-final.txt) |
| Python 基础检查 | compileall 与全 app 约定 Ruff 通过；[Ruff](evidence/mint-water-type-2026-11-19/ruff-app.txt)，本轮无 Python 源码改动 |
| 最终原生局部编译 | WXML 9 入口＋2 导入、WXSS 8 入口＋6 导入；最终背景修正后重编通过；[记录](evidence/mint-water-type-2026-11-19/native-check.json) |
| 两轮浏览器预览 | 第二轮 52 条记录通过，三档宽度无横向溢出、缺图、console error／pageerror；[记录](evidence/mint-water-type-2026-11-19/round-2/browser-check.json) |
| 最终登录专项 | 用户构图纠正后追加 8 项检查通过：三档宽度背景父层与左右位置、动效运行／隐藏／加载、Logo 稳定、减少动效／透明度回退；[记录](evidence/mint-water-type-2026-11-19/login-reference-final/browser-check.json) |
| 任务差异与提交 | 仅 [11 个路径](evidence/mint-water-type-2026-11-19/task-paths.json)，diff whitespace 检查通过；提交内容与审查差异哈希一致，暂存区为空，本任务无剩余改动；[提交后校验](evidence/mint-water-type-2026-11-19/post-commit-check.json) |

浏览器检查覆盖公式正文／数学字号与字重、放大文字大于普通阅读、104 字标题和 8 个标签滚动可达、翻转中间帧／背面滚动／返回、五类公式文字对比度均不低于 4.5，以及首页空数据／不可用状态、图谱搜索筛选间距与标签。修正登录背景后只追加登录专项，没有重复全页面视觉抛光。

浏览器证据使用原生编译 WXML、源 WXSS、合成数据和 Chromium；DOM 事件桥接与静态放大面板布局不等于微信原生认证、page-container 打开／关闭或真机手势验收。未执行本轮微信开发者工具完整项目运行和 Android／iOS 真机验收；玻璃合成、字体差异、安全区、原生控件与后台恢复仍需设备确认。全量 Node 与渲染测试在最终登录背景纠正前完成；纠正只涉及 WXML／WXSS，随后重做原生编译和登录专项检查。

## 查看结果

- 最终登录：[320px](evidence/mint-water-type-2026-11-19/login-reference-final/login-320.png)、[390px](evidence/mint-water-type-2026-11-19/login-reference-final/login-390.png)、[430px](evidence/mint-water-type-2026-11-19/login-reference-final/login-430.png)
- 公式：[背面](evidence/mint-water-type-2026-11-19/round-2/formula-back-390.png)、[长标题与标签](evidence/mint-water-type-2026-11-19/round-2/formula-long-scrolled-320.png)、[放大阅读](evidence/mint-water-type-2026-11-19/round-2/formula-expanded-390.png)
- 其他页面：[首页](evidence/mint-water-type-2026-11-19/round-2/home-390.png)、[刷题](evidence/mint-water-type-2026-11-19/round-2/practice-390.png)、[图谱](evidence/mint-water-type-2026-11-19/round-2/knowledge-390.png)

文档、脚本和截图按仓库既有 ignore 配置本地保留，不强制加入源码提交。仅本地提交，无推送、部署、迁移或生产操作。
