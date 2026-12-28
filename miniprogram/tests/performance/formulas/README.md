# 速记卡性能基准 · 2026-12-28

目标是减少实际逻辑层准备、重复渲染和 setData 负载。没有达到或证明两个页面端到端提升 1000 倍。

## 方法

`results.json` 保存五轮前后交替执行的原始样本、中位数及三个被测运行文件的 SHA-256。每个变体使用独立 Node 子进程，调用真实库页、阅读器、组件、KaTeX、富文本解析器；平台和网络是模拟实现。输入为 20 张内容互不相同的求导卡，含公式、记忆条件和例题。

首次列表准备只运行一次；重复列表准备运行八次取均值。阅读器首次卡准备在分页基准前测量；重复访问两张卡共 40 次取均值。分页分别模拟已有 20/200/1000 条后的追加，每轮五次取均值。跨五轮报告中位数。收藏测试使用 200 条已准备列表。字节数是实际 patch 的 UTF-8 JSON 长度。

“首次准备”仍已加载 KaTeX 模块；组件模块在库页模块之后加载，因此模块耗时不代表真实冷启动。这里只测实际 JS 准备/patch 序列化规模，不测 setData 原生桥耗时、微信 WebView 布局绘制、网络延迟或真机首屏，不用结果外推整页速度。

## 结果

| 指标 | 修改前 | 修改后 | 改善 |
| --- | ---: | ---: | ---: |
| 列表首次准备 20 张 | 58.409 ms | 58.011 ms | 基本持平 |
| 列表重复准备 20 张 | 25.726 ms | 1.061 ms | 24.3 倍 |
| 已有 20 条后追加准备 | 0.380 ms | 0.106 ms | 3.6 倍 |
| 已有 200 条后追加准备 | 7.193 ms | 0.077 ms | 93.9 倍 |
| 已有 1000 条后追加准备 | 151.497 ms | 0.286 ms | 529.5 倍 |
| 已有 1000 条追加 patch | 11,300,955 B | 223,339 B | 约 1/50.6 |
| 阅读器首次准备 | 8.456 ms | 7.876 ms | 约 1.07 倍 |
| 阅读器重复访问准备 | 2.343 ms | 0.035 ms | 66.8 倍 |
| 公式宽度测量 patch | 20,843 B | 103 B | 约 1/202.4 |
| 阅读器掌握标记 patch | 10,763 B | 65 B | 约 1/165.6 |
| 200 条列表收藏 patch | 2,215,553 B | 82 B | 约 1/27019 |

小于 0.1ms 的数字易受计时器和调度噪声影响，倍数只是此次环境样本。组件模块加载中位数由 2.096ms 增为 2.822ms；缓存有创建和首次序列化成本，报告保留该回退结果。

## 实现与边界

- 分页原来的 concat + findIndex 去重为平方复杂度，改为 Set 线性扫描；仅追加新行，已有列表包含重复 ID 时回退整表修正。接口仍实时读取，没有 API 数据缓存。
- 失效的异步列表结果在装饰/数学渲染前检查版本与会话，避免替换筛选或离页后做无用计算。
- 收藏、图片失败、掌握状态及原生公式测量使用字段级 patch。收藏筛选移除行时仍需要重发缩短的列表。
- 列表标题/预览节点按原始内容和展示模式缓存，128 项、最多 256 Ki 个序列化 UTF-16 单元。
- 阅读器组件缓存最多八份纯渲染结果、512 Ki 个序列化 UTF-16 单元。完整内容 key 随内容变化；原生测量行对象每次挂载独立，缩放布局在宽度标记变化后失效。
- 两份缓存合计序列化权重上限约 768 Ki UTF-16 单元，不是 JavaScript 堆大小或实际字节内存上限。单份过大的结果正常渲染但不进入缓存；失败/降级卡片不进入完整卡缓存，以免短暂错误污染重试。
- 缓存只保存公式/正文生成的展示节点，收藏、掌握标记、会话和 API 响应保持实时；不写磁盘。缓存命中仍需向原生视图传递实际节点，不能声称消除了渲染耗时。
- 没有采用完整内容延迟加载或删减公式，避免影响手势、放大、例题及无障碍行为。

## 复测

仅测当前版本：

```bash
node miniprogram/scripts/benchmark-formulas.js --runs 5 --output /tmp/formulas-current.json
```

还原本轮开始时的三个基线文件到临时目录，再比较。必须使用与该补丁匹配的本轮最终源码；基线依赖仍复用当前公式规范化器、解析器和 KaTeX，这些依赖本轮没有修改。

```bash
mkdir -p /tmp/formulas-before/library /tmp/formulas-before/reader /tmp/formulas-before/components/formula-card
cp miniprogram/subpackages/formulas/library/index.js /tmp/formulas-before/library/index.js
cp miniprogram/subpackages/formulas/reader/index.js /tmp/formulas-before/reader/index.js
cp miniprogram/subpackages/formulas/components/formula-card/index.js /tmp/formulas-before/components/formula-card/index.js
patch -d /tmp/formulas-before -p1 < miniprogram/tests/performance/formulas/restore-baseline.patch
node miniprogram/scripts/benchmark-formulas.js --baseline-dir /tmp/formulas-before --runs 5 --output /tmp/formulas-comparison.json
```

微信端还需分别记录冷打开/已加载后返回、筛选切换、长列表追加及滑动切卡，在相同设备与数据下通过 Performance 面板核验首屏、长任务和原生桥数据量。没有真机数据时不承诺 1000 倍。

## 回归结果

93 项公式与首页速记相关测试全部通过、无跳过；标题/分类/完整公式渲染独立脚本通过。全量小程序回归 3,569 项，其中 3,563 通过、6 项修改前已有的包体/行数预算失败，无跳过，没有新增失败或放宽门禁。缓存容量/淘汰、内容变更、原生测量隔离、错误重试、失效请求取消渲染、增量追加、状态字段 patch 均有专项回归。
