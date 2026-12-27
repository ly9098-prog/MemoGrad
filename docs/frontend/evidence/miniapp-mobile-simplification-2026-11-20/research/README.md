# 本轮移动界面调研

2026-11-20，直接读取原文；旧任务来源不作为新的联网验收。

- Apple [Search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields.md)：明确输入、清空与搜索范围；允许用独立 scope 控件缩小范围。用于搜索独立一行，筛选不混入输入框。
- Apple [Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls.md)：相关视图采用短文字、等宽和明确选中态，不另加介绍。用于浏览／背诵直接切换。
- Apple [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons.md)：点击区域至少44×44pt、相邻操作要有间隔、主操作突出；原生小程序采用至少44px热区并检查安全区。
- [AnkiMobile Study Screen](https://docs.ankiweb.net/ankimobile/study-screen)：题面为主，回想后点击卡片区域显示答案，底部操作可达。用于扩大背诵舞台并保留主动翻面；不添加评分业务。
- [NNG Filter Categories and Values](https://www.nngroup.com/articles/filter-categories-values/)：筛选类别清晰、可预测、按任务优先级排列。只保留科目／内容／标签等真实筛选。
- [WeUI Searchbar WXML](https://raw.githubusercontent.com/Tencent/weui-wxss/master/src/example/searchbar/searchbar.wxml)：沿用原生搜索输入，不引入新UI依赖。
- [微信 view](https://developers.weixin.qq.com/miniprogram/dev/component/view.html)／[WXS交互动画](https://developers.weixin.qq.com/miniprogram/dev/framework/view/interactive-animation.html)：核查hover-class状态和视图层响应，保留合帧手势。

已尝试的社交／技术社区搜索返回不相关结果，不作证据；Github WeUI hover/transform检索0项。Material为JS壳；旧Anki域名已跳转并跟进当前正文；Apple初猜地址404后根据页面alternate链接读取成功。Firecrawl与Search1API在本session已确认不可用，采用直接HTTP读取原文。
