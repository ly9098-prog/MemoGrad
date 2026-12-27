# 小程序手机界面简化

日期：2026-11-20。基线 `e524564e`。本轮依据用户两张截图与五项要求实施，采用 Impeccable / frontend-design。保持原生微信小程序、薄荷主题及既有公式／选科／图谱数据链路。

## 已实现

1. 删除图谱设置入口、标签全显偏好、力参数滑杆、设置状态、延迟布局处理和对应样式。图谱继续采用内置默认布局、自动名称避让和原WXS手势。没有删除用户数据、截图或历史证据。
2. 复现旧 `.graph-node-pressed` 的缩小与1px下移在松手后复位；删除这些位移和结点入场动画、`sceneAnimating`状态／timer。叶子选择改为局部flag patch，保留已挂载场景与几何，不再重新传输整组结点／边的坐标样式。分页保留当前相机，分支进入保持轻量透明度切换。
3. 选科弹层删除重复电脑图标、长滑动说明、数字页码、整科长条与底部重复范围，保留学科标题、标题侧短操作、接近方形四宫格、圆点和居中确认按钮。按当前0/1/2行收紧高度，短屏／多科目内部滚动；保留默认408、循环swiper、真实目录和ID、禁用过滤、分级进入返回、预选确认与取消。跨学科有效touch滑动清空旧草稿，防止在看不到旧选科时误提交；已提交练习配置不受影响。
4. 卡库搜索输入独立通栏；浏览／背诵直接用短切换；次要条件集中到单一筛选入口，章节／408内容类型／收藏／标签按需展开，活动筛选可清除。普通和随机阅读继续使用既有模式及序列机制。
5. 背诵卡根据窗口、导航、实测顶部位置和底部安全区计算阅读高度，充分利用屏幕，保留单卡正反翻面、独立正文滚动和可达的显示答案／返回题面。浏览保持自然高度；短屏低于最低舞台时允许外层滚动，resize拒绝旧测量。阅读器去掉祖先入场位移，切卡使用已有透明度过渡，避免原生rich-text历史残影。

## 调研

重新在线读取 Apple [Search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields.md)、[Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls.md)、[Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons.md)，以及 [AnkiMobile Study Screen](https://docs.ankiweb.net/ankimobile/study-screen)、[NNG Filter Categories and Values](https://www.nngroup.com/articles/filter-categories-values/)、[WeUI搜索源码](https://raw.githubusercontent.com/Tencent/weui-wxss/master/src/example/searchbar/searchbar.wxml)。采用清晰输入／筛选分层、短模式标签、44px热区和主阅读区原则；未添加评分、学习算法或第三方依赖。

复发bug按本地复现后社交／技术社区／Github／官方的顺序查线索。前两者结果不相关，Github WeUI hover检索无结果；最终按项目当前WXSS复现及微信view/WXS原文判断。详细原文和不可用来源见 `evidence/miniapp-mobile-simplification-2026-11-20/research/README.md`。

## 验证

- 图谱定向56/56，包括原生编译WXS；两条新增回归在旧实现分别因整场景替换与分页重置相机失败，修复后通过。独立review额外执行Page/WXS内存联测，验证拖动延迟确认、切叶、缩放、快速分支返回、隐藏／恢复。
- 最终全量 `PRACTICE_SUBJECT_WXML=/tmp/memograd-mobile-simplification-wxml.js node --test --test-reporter=spec miniprogram/tests/test-*.js`：2903项，2902通过、1失败、0skip。唯一失败仍为未改动的 `test-study-plan-save.js` 期望localhost而当前配置返回线上API；本轮未更改API配置。
- 公式reader layout／原生WXML全部内容分支、数学完整性与放大阅读，公式rendering专项，以及render fixtures31/31通过。
- 最终6个WXML+1WXS、6个WXSS+5个imports原生编译通过；13个JS语法、包体积及diff whitespace检查通过。既有测试扩展，无新增测试文件或CI入口。
- 最终独立审查覆盖23个变更路径，No findings；审查者另执行真实Page／WXS交错、筛选游客、延迟加载、resize／卸载与深层选科链路验证。本轮未修改auth／storage核心。
- 视觉第一轮69场景，发现320px旧media query覆盖翻面按钮字号，已统一设置至少14px；确认按钮收短，修复跨学科隐藏草稿问题。第二轮320／390／430px、568px短屏、932px高屏、安全区、长题面／答案、完整408筛选、分级科目及空态共75场景，0错误、0未解决finding。点击热区、检查范围内文字对比度及底部操作可达性通过。

证据位于 `docs/frontend/evidence/miniapp-mobile-simplification-2026-11-20/`。预览使用实际WCC模板与WXSS、合成数据和实际reader高度函数在Chromium运行；没有执行真实微信模拟器或手机验收，不能据此断言真机帧率和原生手势已经通过。未推送、部署或同步Windows。

本轮已本地提交 `eabd8fb3baedb5f98fcffccc7a307946c0274137`，23个源码／测试路径。提交后工作区干净；保持维护者身份，无AI attribution。`docs/`与`prompts/`依既有ignore仅在本地维护。
