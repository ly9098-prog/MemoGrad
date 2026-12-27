# 手机交互追修调研

2026-11-20。本轮先采集新截图并在实际 Page 代码／原生编译模板中复现。Firecrawl 在本session已确认不可用，Search1API额度已耗尽，改用Bing RSS与官方原文。搜索输出作为线索，不作为技术结论。

按仓库Bug检索顺序：social-search.xml（Reddit限定）返回无关微软网页；community-search.xml（小程序wx:if布局跳动）仅返回平台入口；github-search.xml返回GitHub通用入口。均无匹配案例，未重复空查。最终结合本地旧代码RED回归、实际模板布局测量和微信官方资料判断。

采用来源：

- https://developers.weixin.qq.com/miniprogram/dev/reference/wxml/conditional.html ：条件渲染会创建／销毁节点，反复切换应考虑稳定挂载。本轮摘要／返回占位稳定，图谱scope和scene同一次setData发布。
- https://developers.weixin.qq.com/miniprogram/dev/framework/performance/tips.html ：setData与渲染层性能入口；没有据此宣称实际帧率。
- https://developer.apple.com/design/human-interface-guidelines/toolbars ：采用临时隐藏工具栏时必须提供可靠唤醒方式、控件克制原则；原生WeChat行为按本项目实现，不引入iOS组件。
- https://developer.apple.com/design/human-interface-guidelines/sheets ：采用内容高度与任务对应、减少冗余控件原则。
- https://docs.ankiweb.net/ankimobile/study-screen ：学习内容优先、可配置交互作为参考；未更改学习算法。
- https://lucide.dev/icons/ ：联网搜索命中并读取官方图标页。GitHub commits API限流，改以git ls-remote确定main为742ea78395b4122e13fd46743caba5140f47fb66；图标从此固定提交的官方raw下载。

icon-sources.json记录来源、源文件SHA256和下载状态。circle-alert／triangle-alert旧名称404，核查官方目录后采用circle-exclamation-point。几何路径与viewBox原样保留，仅stroke currentColor换为#3A6F5B；版权与许可保留在源码资源LICENSE。未安装新依赖。

apple-controls.txt属于Control Center，语义不适用本轮，未采用。研究原文保留作为诊断证据，不提交或清理。

## 选科弹层追加调研：shadcn/ui

用户明确要求参考 shadcn.com。已读取官网、Drawer、Toggle Group 文档、对应开源 TypeScript 源码及 MIT 许可，原文与下载记录存于 shadcn-*.txt／shadcn-sources.json。官方文档当日重定向到 /docs/components/base/，同时逐字读取已存在的 new-york-v4 Drawer／Toggle Group／Toggle 源码，以下采纳项以这些具体源码为依据，不混称组件运行时。

- https://ui.shadcn.com/docs/components/drawer ：单一背景、内容自然高度、顶部细边、紧凑 header/footer；不沿用 Web 组件依赖。
- https://ui.shadcn.com/docs/components/toggle-group ：选项以群组和状态表达，无多层卡片。
- https://raw.githubusercontent.com/shadcn-ui/ui/main/apps/v4/registry/new-york-v4/ui/toggle.tsx ：default 使用透明背景，选中使用 accent；保留手机 44px 点击下限，不直接抄 Web 的 32–40px 高度。
- https://raw.githubusercontent.com/shadcn-ui/ui/main/LICENSE.md ：MIT，已保存原文；本轮参考布局和交互原则，以原生 WXML/WXSS 实现，不新增 React、Radix 或 Vaul。

本轮采用 64px 四宫格选项、默认透明、选中淡底/细边/check、303px 双行弹层；实际 Chromium 原生模板合成测量见 visual-report-rshadcn1.json，不是微信运行时或真机结果。
