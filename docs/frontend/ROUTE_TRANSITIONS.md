# 小程序页面转场规范

> 2026-11-16 按 `miniprogram/styles/route-transition.wxss`、25 个注册页面与 `miniprogram/tests/test-route-transition-contract.js` 更新。本文只记录当前实现；微信开发者工具/真机视觉验收仍未完成。

## 1. 目标与边界

- 微信原生路由负责前进、返回、`redirectTo` 和 `reLaunch`；页面动画不延迟导航。
- 动画只补充内容出现时的视觉连续性，不改变页面栈、返回路径、计时器、草稿、提交、滚动位置或登录来源返回。
- 页面首次展示或主要内容就绪时触发一次；`onShow` 返回、分页、计时、普通数据刷新不得重复整页动画。
- 不对包含 `position: fixed` 弹层、底栏或 Canvas 的祖先施加 transform；此类场景使用仅透明度过渡。
- 所有共享转场在 `prefers-reduced-motion: reduce` 下关闭，内容保持可见。

## 2. 共享类

| 类 | 场景 | 时长 | 位移 | 实现 |
| --- | --- | --- | --- | --- |
| `.route-enter-page` | 普通业务页 | 250ms | Y 12rpx | opacity 0→1 |
| `.route-enter-detail` | 层级详情页 | 240ms | X 16rpx | opacity 0→1 |
| `.route-enter-task` | 刷题、复习、考试任务页 | 180ms | Y 6rpx | opacity 0→1 |
| `.route-enter-opacity` | 结果页、Canvas、固定弹层或底栏敏感页 | 160ms | 无 | opacity 0.92→1 |
| `.route-enter` | 兼容旧调用 | 180ms | 无 | opacity 0.92→1 |

统一缓动：`cubic-bezier(.16, 1, .3, 1)`。优先使用 `transform` 与 `opacity`，不改变布局尺寸。所有类使用 `animation-fill-mode: backwards`，确保带 delay 的模块在等待期间保持初始帧，不会先闪现完整内容再重新淡入；不使用 `both/forwards`，避免 transform 永久改变 fixed 后代的定位上下文。

## 3. 页面映射

| 页面组 | 页面 | 当前处理 |
| --- | --- | --- |
| 首页 | `pages/home/home` | 内容分区使用 `route-enter-page`，保留既有错峰 delay |
| 登录 | `pages/login/login` | 内容分区使用 `route-enter-page`；启动过渡态保留兼容 `route-enter` |
| 协议 | `pages/agreement/{user,privacy,ai}` | 内容分区使用 `route-enter-page`，移除页面私有 `pageEnter` |
| 学习报告 | `pages/dashboard/dashboard` | `route-enter-opacity`，避免整页 transform 影响 Canvas/固定弹层 |
| 番茄钟 | `pages/pomodoro/pomodoro` | 保留既有 180ms 仅透明度入场 |
| 动画预览 | `subpackages/animation/animation-index` | `route-enter-opacity` |
| 公式库/阅读器 | `subpackages/formulas/{library,reader}` | 普通页/详情分类 |
| 专注统计 | `subpackages/productivity/pomodoro-stats` | `route-enter-opacity`，Canvas 安全 |
| 刷题 | `subpackages/study/practice` | 配置态与作答态使用 `route-enter-task` |
| 错题本 | `subpackages/study/wrong-book` | `route-enter-opacity`；首次内容或游客态完成后固定类名。详情返回沿用页面栈中的列表状态，仅筛选跨日或详情确实改变错题时静默刷新；日期同步值未变化时不写页面数据，列表与任务流同批提交，避免返回期间整页重绘和内容高度变化 |
| 错题详情 | `subpackages/study/wrong-detail` | `route-enter-opacity`，避免影响固定底栏与弹层 |
| 今日复习 | `subpackages/study/review-today` | 作答内容使用 `route-enter-task`，概览/结果保留既有 `motion-page-enter` |
| 练习结果 | `subpackages/study/practice-result` | `route-enter-page` |
| 学习计划 | `subpackages/plan` | `route-enter-opacity`，避免影响固定拖动 FAB；`onShow` 静默刷新，不切换 loading 重播 |
| 套卷列表/历史 | `subpackages/exam/{paper-list,history}` | `route-enter-page` |
| 套卷作答 | `subpackages/exam/exam-runner` | `route-enter-opacity`，避免影响固定归档恢复层 |
| 套卷结果 | `subpackages/exam/result` | `route-enter-opacity` |
| 知识科目 | `subpackages/knowledge/knowledge-subject` | 保留既有 `page-reveal` 错峰揭晓 |
| 知识点详情 | `subpackages/knowledge/knowledge-detail` | `route-enter-opacity`，避免与内容切题过渡争用 transform |
| 导出配置/记录 | `subpackages/export/{export-config,export-records}` | 内容层使用 `route-enter-page`；固定提交栏保持独立 |

## 4. 批次记录

1. 第一批：公式库/阅读器、套卷列表/历史/结果、学习计划；修复学习计划返回重播。
2. 第二批：首页、登录、协议页；移除页面私有 `pageEnter`，统一到共享分类。
3. 第三批：刷题、错题本、错题详情、今日复习、练习结果、套卷作答；固定底栏、FAB 与恢复层敏感的页面使用仅透明度。
4. 第四批：知识详情、专注统计、导出配置/记录、动画预览、学习报告。
5. 第五批：契约测试、文档同步与全量回归；番茄钟/知识科目既有动效保持不变。

## 5. 验证

```bash
cd miniprogram
node --test tests/test-route-transition-contract.js
node --test tests/*.js
node tests/render_regression/run.js
node scripts/architecture/page-budgets.js
node tests/test-main-package-size.js
```

2026-11-16 审查修复后本地结果：契约 8/8、小程序全量 2787/2787、渲染回归 31/31、页面预算与主包体积检查通过、`git diff --check` 通过。

未完成：微信开发者工具编译、模拟器截图、真机帧率/减少动态效果/固定底栏位置/分包首次加载与返回状态人工验收。
