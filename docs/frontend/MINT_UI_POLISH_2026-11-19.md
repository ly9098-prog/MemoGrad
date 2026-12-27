# 小程序薄荷界面精修、审查与提交记录

更新：2026-11-19。本轮实现与本地验证完成，已在 `codex/miniapp-ui-upgrade` 提交 `6bfea146`（`fix(miniprogram): 精修薄荷界面并修复掌握度与图谱交互`）。提交48个相关文件，作者保持 `lmh`，无 AI attribution；提交路径与清单一致，本任务工作区和暂存区干净。未推送、部署、迁移或操作生产数据，其他并行改动保留。

承接 [设计还原与公式翻转](MINT_UI_REFERENCE_2026-11-19.md) 和 [通透材质、掌握度与图谱优化](MINT_UI_REFINEMENT_2026-11-19.md)。用户授权继续精修、使用 review-agent 审查、修复并提交上述三轮的相关实现；追加修复知识图谱搜索框与筛选条件贴紧的问题。

## 页面结果

| 页面 | 最终调整 |
| --- | --- |
| 登录 | 保留薄透明玻璃圆盘、柔绿环光与深绿双行按钮；收紧品牌区空白，协议说明及链接分成两行；保留原生 checkbox 行为，扩大触摸区域，错误就近显示 |
| 首页 | 白色工作面与细边，四科使用 Lucide 树／芯片／层叠／地球；移除无动作的三点装饰；统一掌握分、状态、题数的层级与高度；学习入口与工具文字更易读；寄语改为轻分隔 |
| 公式 | 保留 520ms、560rpx 同尺寸双面翻转；背面完整公式与提示可滚动；正面长标题与标签可滚动，提示固定；收藏移至顶部计数旁，切卡控件采用明确热区；修正标签循环别名 |
| 刷题 | 去掉格纹、波线、环形及装饰英文；近白页面、稳定浅色摘要与白色设置面；用细边和浅色区分选择态，保留选中标记避让与既有流程 |
| 知识图谱 | 真实层级、邻接／祖先强调、按连接数调整节点、标签随缩放显示及避让；扩大设置与缩放热区，改善浮层排版；搜索与筛选以显式 24rpx 外边距分组 |

首页掌握度沿用既有 40／70／85 分档和 0.3 置信门槛。后端按有效知识点归属聚合，读取兼容历史零置信度；缺失或低样本分数显示未知。首页题数使用 Dashboard 题目统计，与知识点观测次数分开。没有改变评分公式、回写历史数据或应用迁移；具体口径见前轮记录及 [API_SPEC](../backend/api/06-pomodoro-exam-formula-guest.md#408-智能学习中心的掌握度)。

## review-agent 审查与修复

审查对象是本任务全部拟提交差异：48 个路径，含前三轮小程序 UI／交互、后端投影、资源和测试；并行 Admin、OCR 与脚本修改不在审查及提交范围。按用户指定的 review-agent 先执行完整只读审查，再进入修复阶段。此阶段由当前 agent 完成，未委派审查，不表述为其他模型独立审查。

确认并修复的 findings：

- **[P2] 公式正面长标题会超出固定舞台。** 320px 下，104 字标题在原正面布局中使内容超出卡片并挤出翻面提示。正面标题／标签现在置于原生纵向 scroll-view，保留手势隔离和点击翻面，提示留在固定区域。三档视口验证滚动到底可见全部 8 个标签，提示没有越界，翻转及返回正常。
- **[P3] 小屏图谱标签低于目标字号。** 原 world 字号上限 36px 在 320px 默认缩放下仅约 10.63px。上限调整为 48px，仍由相机缩放反算目标 12px；回归覆盖 320／390／430px 默认与两倍缩放。

用户追加的间距问题：`.atlas-tools` 是普通 block，`gap` 不生效，而最终 `.filter-theme-card` 又把原外边距覆盖为 0。移除这条无效 gap，改用显式 `margin-top:24rpx`。最终浏览器测量如下：

| 视口宽度 | 搜索框至筛选区 | 默认图谱标签字号 |
| --- | --- | --- |
| 320px | 10.234px | 11.992px |
| 390px | 12.469px | 11.988px |
| 430px | 13.750px | 11.987px |

长标题验证另外发现既有标签循环使用 `tag` 却缺少 `wx:for-item="tag"`，已在同一组件补齐，并以原生编译模板确认 8 个标签实际显示。该问题为既有遗漏，不计为本次差异引入的 review finding。

上述修复经定点差异核对和可执行验证收敛；当前没有未解决的已确认 findings。微信运行时与真机验收仍有下述边界。

## 资源清理

三轮合计删除 7 张无引用 PNG、旧首页雷达模块及调用；首页移除前轮 335 条和本轮 12 条无引用规则、2 个旧 keyframes，刷题移除本轮 25 条装饰规则。引用证据保存在 [资源检查](evidence/mint-polish-2026-11-19/resource-reference-check.json) 和 [本轮样式清理](evidence/mint-polish-2026-11-19/detail-cleanup.json)。

仍被学习计划页复用的 `top-card-background-cropped.png`、`smart-study-curve.png`、`smart-study-leaf.png` 已保留；动态暗色／选中图标与使用中的 Lottie 保留。新增图标的来源与许可留在 `assets/icons/home-mastery/README.md` 和 `LICENSE`，没有新增运行时依赖。

## 最终验证

| 检查 | 结果 |
| --- | --- |
| 小程序全量 `node --test tests/*.js` | 2804 passed，0 failed／skipped |
| 题目渲染回归 | 31/31 passed |
| 后端 Hub／mastery／模块边界 | 103 passed |
| Python | compileall、全 app 约定 Ruff、4 个改动文件严格 Ruff 均通过 |
| 原生 WXML | 9 个入口与 2 个导入编译通过 |
| 原生 WXSS | 8 个入口与 6 个导入编译通过 |
| 源码包体／媒体门禁 | 主包 503.4 KiB、study 1509.7 KiB、媒体总量 159.0 KiB，通过 |
| 组件路径 | 52 处 usingComponents 引用完整 |
| 最终浏览器预览 | 36 条记录，320／390／430px，无横向溢出、缺图、console error 或 pageerror |
| 本任务差异与提交 | 暂存差异检查通过；提交48路径与清单一致，无额外文件或 AI attribution，本任务无剩余改动 |

浏览器检查覆盖登录勾选／加载／错误、首页游客／空数据／评估不可用／长昵称、公式透视中间帧与同高双面／背面滚动及返回／减少动态效果／正面长标题与多标签，以及图谱选择／放大／设置／标签开关／搜索筛选间距。本轮两轮批量视觉检查已完成，停止追加视觉抛光。

证据使用原生编译 WXML、当前 WXSS、合成数据和 Chromium；预览的 DOM 事件桥接不等于微信原生控件和认证验收。后端回归使用隔离测试数据，不是业务库或真实 API 端到端验收。未执行微信开发者工具完整项目运行和 Android／iOS 真机验收；玻璃层合成、原生 checkbox／登录、公式滚动手势、安全区、图谱触摸／缩放／后台恢复仍需设备确认。

## 查看证据

- [登录页](evidence/mint-polish-2026-11-19/round-2/login-390.png)、[首页](evidence/mint-polish-2026-11-19/round-2/home-390.png)、[刷题](evidence/mint-polish-2026-11-19/round-2/practice-390.png)
- [320px 图谱与搜索筛选间距](evidence/mint-polish-2026-11-19/round-2/knowledge-320.png)、[图谱设置](evidence/mint-polish-2026-11-19/round-2/knowledge-panel-390.png)、[320px 长标题与全部标签](evidence/mint-polish-2026-11-19/round-2/formula-long-scrolled-320.png)
- [浏览器验证](evidence/mint-polish-2026-11-19/round-2/browser-check.json)、[原生编译](evidence/mint-polish-2026-11-19/native-check.json)、[Node 日志](evidence/mint-polish-2026-11-19/node-tests-final.txt)、[后端日志](evidence/mint-polish-2026-11-19/backend-tests-final.txt)
- [48 路径任务清单](evidence/mint-polish-2026-11-19/task-paths.json)
- [提交后检查](evidence/mint-polish-2026-11-19/post-commit-check.json)

文档、预览脚本和截图按仓库既有 ignore 配置保留本地，不强制加入源码提交。
