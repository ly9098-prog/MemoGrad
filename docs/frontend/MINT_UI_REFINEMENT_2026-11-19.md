# 小程序登录材质、首页掌握度与图谱细节优化

更新：2026-11-19。实现及本地检查完成，尚未进行微信运行时／真机验收。代码未提交、未推送、未部署。

后续状态：本轮与首轮实现已随最终精修一并提交为 `6bfea146`，未推送或部署；最新验证与提交记录见 [最终精修记录](MINT_UI_POLISH_2026-11-19.md)。下文保留本轮当时的结果。

本轮承接 [首轮薄荷设计与公式翻转](MINT_UI_REFERENCE_2026-11-19.md)，采用用户新增的 `MemoGrad_登录页_按钮_双行信息.png`。用户指定的 impeccable、design-taste-frontend、unslop 用于既有产品界面的材质、排版与动效收敛；不改变已有认证、刷题、公式和学习记录边界。

## 页面结果

| 范围 | 本轮实现 |
| --- | --- |
| 登录 | 近白背景与低饱和环形柔光；薄透明圆盘、细边和轻折射；深绿双行按钮；保留原生 checkbox 行为并统一方框视觉；协议、游客、错误与加载状态保留 |
| 首页 | 去掉主要卡片的雾状渐变和投影，使用白色表面、浅细边与留白；四科改为树／CPU／层叠／地球线性图标，统一“状态＋已练题数”底部两行 |
| 图谱 | 纯白画布、细灰绿连线、按连接数调整节点大小；选中点强调直接邻居和祖先路径；随缩放显示名称、自动避让标签，保留“全部显示”开关和原有力度设置 |
| 清理 | 删除 7 张闲置 PNG、旧雷达动画模块及其调用，移除首页 335 条无引用 CSS 规则与 2 个闲置 keyframes |

公式的 3D 双面翻转与刷题功能保留，仍纳入本轮回归检查。

## 掌握度修复及口径

已复现的直接原因是首页原本把所有低于 85% 的分数统一显示为“掌握不足”。此外，Hub 聚合曾将缺失的分数投影为 0，前端在 Hub 无分数时又会把 Dashboard 的正确率作为掌握度。这三者会混淆真实低分、样本不足和评估不可用。

本轮复用 V3 现有的 40／70／85 分档和 0.3 置信门槛，不修改存储分数或评分公式：

- `weak / developing / good / mastered` 分别呈现“需要强化／持续巩固／较为稳定／掌握稳固”。先按未取整的原值分类，再格式化展示。
- 样本不足或缺少分数时返回 `mastery_score: null`，首页显示 `--` 与“样本积累中”。Hub 请求不可用且已有做题统计时，显示“评估暂不可用”。
- 科目归属使用有效 `KnowledgePoint.subject_id`，排除已停用知识点；隔离 SQLite 用例覆盖知识点变更归属及不同用户。这是归属加固，不代表已证实生产存在错误归属。
- 历史 `confidence=0` 且已有观测的记录，在读取时按现行 `min(attempt_count / 10, 1)` 计算兼容置信度；不回写数据库。
- `data_available` 仍表示有观测，低置信观测不会因此从推荐候选中退出。新增 `status`、`observed_point_count` 并验证响应模型序列化。
- Hub 的 `attempt_count` 是知识点观测次数，一道题可以更新多个知识点。首页“已练 N 题”与答对数量只使用 Dashboard 的题目统计，不用观测次数拼成题数。

聚合保留已练知识点的算术平均，未引入加权评分、整科覆盖率阈值或数据迁移。首页明确标注“基于已练知识点的评估”，不能把局部高分理解为整科覆盖充分。

接口字段说明同步至 [API_SPEC](../backend/api/06-pomodoro-exam-formula-guest.md#408-智能学习中心的掌握度)。后端的真实业务库、生产数据及端到端 API／微信链路未在本轮验证。

## 在线参考与适配

图标来自 [Lucide 官方仓库](https://github.com/lucide-icons/lucide/tree/main/icons)，保持原几何，仅调整描边色和宽度；`circle-alert` 使用 [lucide-static 0.468.0](https://cdn.jsdelivr.net/npm/lucide-static@0.468.0/icons/circle-alert.svg)。来源映射及 ISC／Feather MIT 许可保留在 `miniprogram/assets/icons/home-mastery/README.md` 和 `LICENSE`。未新增 npm 运行时依赖。

图谱核对了 [Obsidian 官方 Graph view 说明](https://raw.githubusercontent.com/obsidianmd/obsidian-help/master/en/Plugins/Graph%20view.md)：节点大小反映连接数量、邻接关系强调、缩放与拖动、文字显示阈值、显示及力度设置。小程序以触摸选择代替桌面 hover，保留真实层级连线、分页、局部下钻和深层索引定位，不生成虚构知识关系。自动标签使用中英文宽度估算进行避让；用户可切换全部显示。相机移动与标签更新不会重跑力布局。

外部搜索服务曾因额度返回 402，后续改用可访问的搜索结果及官方 GitHub 原文；不以失败搜索或无关社区结果作为修复依据。

## 清理证据

资产先核对 JS／WXML／WXSS／JSON 的直接引用，再检查目录级动态拼接和暗色／选中变体。保留番茄钟、诊断等动态生成路径的图标，也保留仍使用的 Lottie 依赖及动画。

- 删除的 7 张图片：旧 `home-mastery` 四科 PNG、`home-hero/study-report.png`、考试结果页 `crown.png / radar.png`。
- 删除的代码：`pages/home/utils/mastery-radar.js`，以及 controller 中的 require、启动和清理调用。
- 以上 8 个文件共 22,786 字节，详见 [删除清单](evidence/mint-refine-2026-11-19/removed-resources.json)。
- 首页清理了 335 条无引用样式规则及 `radarExpand / pointReveal`，明细见 [CSS 清理记录](evidence/mint-refine-2026-11-19/home-css-cleanup.json)。现有动态数字和真实页面状态样式保留。

## 验证

| 检查 | 本轮最终结果 |
| --- | --- |
| 小程序全量 `node --test tests/*.js` | 2804 passed，0 failed／skipped |
| 题干渲染回归 | 31/31 passed |
| 后端 Hub／mastery／模块边界回归 | 103 passed；包含本轮聚合、边界、低样本、历史置信度及序列化用例 |
| Python | 改动文件严格 Ruff、全 app 约定 Ruff、compileall 通过 |
| 原生 WXML | 9 个模板入口及 2 个导入编译通过 |
| 原生 WXSS | 7 个入口及 6 个导入编译通过 |
| 包体与媒体源码预算 | 主包 503.5 KiB，study 1512.2 KiB，总媒体 159.0 KiB，全部预算通过 |
| 组件路径 | 52 处引用完整 |
| 浏览器预览 | 两轮批量检查；最终 30 条记录，320／390／430px，无横向溢出、缺失图片、console error 或 pageerror |
| 差异检查 | 本任务文件 `git diff --check` 通过；全工作区另有并行 Admin 改动的文件末尾空行提示，未修改这些文件 |

小程序新增回归覆盖可靠分数与题数分离、四档状态、未取整边界、低样本／失败状态，以及图谱邻接高亮、标签复位、避让与缩放、手势不改变布局。后端测试使用隔离 SQLite／既有测试隔离，不使用生产凭据。

预览基于原生编译 WXML、当前 WXSS 和合成数据，在 Chromium 中渲染；checkbox／标签开关的 DOM 桥接仅用于预览，不能作为微信事件、原生控件或认证流程验收。两轮截图后已停止继续视觉迭代。公式预览仍验证到中间 `matrix3d`、两面同高、背面滚动及返回、减少动态效果。

## 查看结果

- [登录页](evidence/mint-refine-2026-11-19/round-2/login-390.png)、[320px 登录](evidence/mint-refine-2026-11-19/round-2/login-320.png)、[已勾选协议](evidence/mint-refine-2026-11-19/round-2/login-checked-390.png)
- [首页](evidence/mint-refine-2026-11-19/round-2/home-390.png)、[评估不可用](evidence/mint-refine-2026-11-19/round-2/home-unavailable-390.png)、[空数据](evidence/mint-refine-2026-11-19/round-2/home-empty-390.png)
- [图谱总览](evidence/mint-refine-2026-11-19/round-2/knowledge-390.png)、[选中邻接关系](evidence/mint-refine-2026-11-19/round-2/knowledge-selected-390.png)、[放大与标签避让](evidence/mint-refine-2026-11-19/round-2/knowledge-detail-390.png)、[设置面板](evidence/mint-refine-2026-11-19/round-2/knowledge-panel-390.png)
- [原生编译记录](evidence/mint-refine-2026-11-19/native-check.json)、[最终浏览器记录](evidence/mint-refine-2026-11-19/round-2/browser-check.json)、[Node 摘要](evidence/mint-refine-2026-11-19/node-tests-summary.txt)、[后端测试记录](evidence/mint-refine-2026-11-19/backend-tests.txt)

下一步仍是微信开发者工具完整项目编译，以及 Android／iOS 真机检查玻璃层合成、原生 checkbox／登录错误反馈、真实接口状态、公式翻转／滚动、图谱触摸／缩放／分页及后台恢复。浏览器与源码包体检查不替代这些验收。
