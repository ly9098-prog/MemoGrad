# 登录辅助区：高星开源参考与实现（2026-11-19）

用户最新反馈登录按钮下方排版仍一般，要求先联网参考高星热门项目。基线 `4177bb05`，分支 `codex/miniapp-ui-upgrade`。本轮只修改登录 WXML／WXSS；主按钮、背景光晕、圆盘材质、所有 JS 登录与协议记录逻辑未修改。

## 已核验的开源实现

星数于本轮通过 GitHub repository search 获取，三个仓库均非 archived、近期仍有更新。只借鉴布局和层级，没有引入其代码、依赖或认证逻辑。固定 commit 的源码下载存于证据目录 research/。

| 项目／本轮星数 | 实际源码 | 已观察到的组织方式 | 本页采用 |
| --- | --- | --- | --- |
| shadcn/ui · 128486 | [login-03 登录表单](https://github.com/shadcn-ui/ui/blob/968d8cb9dc42ae5d52e8fd356cf84596ec832a26/apps/v4/registry/new-york-v4/blocks/login-03/components/login-form.tsx) | 登录操作附近以居中 FieldDescription 组合提示与跳转；表单卡片外的协议另用 px-6、text-center，外层 gap-6 | 区分动作与说明、居中协议、通过组间留白建立层级 |
| Supabase · 115134 | [登录布局](https://github.com/supabase/supabase/blob/8feb4a04a453edf1116748904dd20fc2eb7c6ddf/apps/studio/components/layouts/SignInLayout/SignInLayout.tsx)；[登录路由](https://github.com/supabase/supabase/blob/8feb4a04a453edf1116748904dd20fc2eb7c6ddf/apps/studio/routes/_auth/sign-in.tsx) | 登录操作与注册入口分组，注册入口为弱提示＋下划线链接；法律文案位于表单主区域之外，以 text-xs、居中、限宽／平衡换行呈现 | 次要访客入口轻重有别；协议聚合并居中，备案单独成层 |
| AFFiNE · 74667 | [认证共享布局样式](https://github.com/toeverything/AFFiNE/blob/dc2b2212441602452f3cf0ea50a4eaedaf03bcc2/packages/frontend/component/src/components/auth-components/share.css.ts)；[Email 登录步骤](https://github.com/toeverything/AFFiNE/blob/dc2b2212441602452f3cf0ea50a4eaedaf03bcc2/packages/frontend/core/src/components/sign-in/sign-in-with-email.tsx) | AuthContent 使用 flexGrow，AuthFooter 独立承载补充信息及返回，重复组间距为20px | 按职责建立纵向分组和一致间距，不把全部信息压成同一文字层级 |

这些项目部分使用“继续即同意”的文案，MemoGrad 保留既有主动勾选，不照搬同意流程；本轮没有新增登录方式。

## 实现

- 居中的原生 checkbox 与“我已阅读并同意”组成同一个 label，整行44px可点；三份协议链接作为独立兄弟区域，点击不会改变同意状态。
- 三份协议去掉书名号，以中点分隔、轻下划线标识可点击性；始终使用12px文字以避免320px屏幕rpx缩小到10px。
- “暂不登录，”为辅助提示，“先浏览体验”为较深色的操作，沿用原有整体点击处理；pending 状态不受这两个新文本样式影响。
- 备案保留完整编号“桂ICP备2026003057号-2X”，去掉重复“ICP备案号：”，与访客入口增加分组留白。
- 移除已经没有模板使用的 agreement-copy 样式。

## 验证与审查

- 原生 wcc／wcsc：WXML1入口、WXSS1入口＋1样式导入，退出0。
- 浏览器两轮批量预览：320×568、390×844、430×932；最终8条布局及状态记录通过，横向溢出0、缺图0、console／pageerror0。
- 三档均验证共同中央轴线、三协议完整同排、最小字号12px、checkbox44px点击高度、备案可滚动到达、说明文字可切换勾选、三个协议链接各自指向正确data-type且不切换勾选。
- 已检查勾选／loading／错误／pending／开发入口；loading禁用登录和勾选，水波暂停。第一轮脚本试图用Playwright普通click点击disabled label，被自动等待拒绝；改用实际鼠标坐标点击验证禁用控件不改变状态，产品代码无需调整，最终通过。
- 全量 Node **2805/2805**；渲染回归 **31/31**；后端compileall与约定全app Ruff、任务diff检查通过。
- 主agent按review-agent完成完整只读差异审查，No findings；Arendt独立只读评估三档截图和完整差异，无findings。未进行跨模型审查。

证据：`docs/frontend/evidence/mint-login-references-2026-11-19/`，当前最终截图为 round-2/login-320.png／390.png／430.png，聚焦辅助区为 round-2/login-support-390.png。预览采用原生编译WXML、源码WXSS和合成数据，不能替代微信开发者工具完整运行、真实认证API、原生控件及Android／iOS真机验收。

## 交付状态

实现、本地验证及两份只读审查已完成，已提交 `00efd60e`（`fix(miniprogram): 重排登录协议与辅助入口`），作者lmh且无AI attribution。提交内容已核实仅本轮两个登录文件，本任务路径无剩余改动；逐条比较非本任务index条目，保留全部Admin／后端／OCR／脚本并行修改及其暂存状态。docs／prompts保持当前ignored策略，不强制加入提交；不推送、不部署、不操作生产。
