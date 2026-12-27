# 公式阅读、循环选科与图谱控件

日期：2026-11-20。基线：`36014616`。本轮使用 Impeccable / Unslop，沿用现有薄荷色和原生小程序组件。

## 已实现

1. 公式库搜索框和设置入口同排，入口显示当前浏览／背诵模式。模式选择位于卡库的“阅读与筛选设置”，详情只显示当前模式。普通、随机、收藏及直接阅读入口均使用对应模式；会话变化会使旧缓存失效。
2. 修复公式无法切卡：`storage-core` 定义了 `currentSessionGeneration`，却未导出，导致卡库写序列／阅读器读序列抛错后被既有空 catch 隐藏。补齐导出，并覆盖真实卡库进入阅读器、上一张／下一张、跨分页继续、缓存丢失后按原筛选恢复及延迟响应失效。序列缓存不保存认证令牌片段。
3. 移除整块背诵正文的错误手势隔离，保留公式独立横滑、纵向滚动、放大、多指与取消边界。切卡保持透明度过渡，避免重新引入 rich-text 祖先平移造成的历史残影问题。
4. 底部切卡胶囊的可见表面更薄，点击热区保持 44px。背诵正面的短题目居中，长题目继续滚动；提示和显示答案按钮固定在题面底部。保持单张卡的正反面结构、全部数学内容、条件和例题。
5. 刷题选科弹层使用原生 `swiper`，每次展示一门顶层学科，左右循环、关闭自动播放，只有一门时关闭循环。首次按目录的 `product_code=exam408` 选择默认学科，不硬编码科目 ID；已有有效选择再次打开时保留。科目采用两列网格，408 四科构成四宫格，分支可继续进入并返回，也可以选择当前整科范围。
6. 选科为预选后确认，取消不修改当前练习科目。目录禁用项、最近科目、练习范围和真实 ID 继续使用既有链路。底部确认区域位于滚动区之外。新 `subject-sheet-view` 集中构造展示数据，避免目录处理模块超过已有预算。
7. 图谱设置面板改为明确的屏幕定位，面板、原生滚动容器和内容区各自声明宽度；名称说明与自动／全部控件允许空间不足时换行。高级微调保持内部滚动，恢复默认按钮固定可达。
8. 图谱当前范围合并为一行，设置和缩放控件去掉厚重底块，保持 44px 热区。清除按钮移除旧 `!important` 宽度，避免在小屏压窄。
9. 点击图谱结点只更新现有场景高亮、索引选中及对应详情，不再重建全部筛选／目录／相机。旧详情短暂淡出后提交新详情，快速连点只呈现最后一次；页面隐藏提交最新选择并取消后续过渡，完整视图更新使旧过渡失效。保留 WXS 合帧手势、revision／sequence 拒旧、大结点与 44px 结点热区。
10. 最终独立审查发现 P1：把 access-token 续签误判为换号，导致公式成功响应被丢弃。修复复用现有 storage facade：运行时会话代际由稳定账号和 `clearSession` 清理次数组成，自动续签不改变它；退出、过期清理和换号仍使旧请求失效。持久缓存只记录账号归属，不写入运行时代际或认证片段，避免重启或续签造成模式复位。

## 调研依据

- [WeUI 搜索栏源码](https://raw.githubusercontent.com/Tencent/weui-wxss/master/src/example/searchbar/searchbar.wxml)：复用明确搜索输入和清空入口，不增加新依赖。
- [NNG 筛选类别与值](https://www.nngroup.com/articles/filter-categories-values/)：学科、内容类别和标签按用户需要分层，阅读模式归入设置。
- [Anki 学习流程](https://docs.ankiweb.net/studying.html)：先看题面、主动回想、再显示答案。
- [微信 swiper](https://developers.weixin.qq.com/miniprogram/dev/component/swiper.html)：`circular`、单页显示、`current`、`change` 来源及关闭自动播放。
- [微信 scroll-view](https://developers.weixin.qq.com/miniprogram/dev/component/scroll-view.html)：固定纵向可视区域，保留内容滚动与原生行为。
- [Supabase 认证状态事件](https://supabase.com/docs/reference/javascript/auth-onauthstatechange)与[官方类型源码](https://raw.githubusercontent.com/supabase/auth-js/master/src/lib/types.ts)：将 `TOKEN_REFRESHED` 与 `SIGNED_IN`／`SIGNED_OUT` 分开处理的成熟实践。未引入该 SDK；实际缺陷和修复以本项目 API/auth/storage 链路复现为依据。

原文与抓取结果保存在 `evidence/miniapp-card-navigation-2026-11-20/research/`。社交媒体和技术社区的搜索仅返回 JavaScript 跳转壳，未将其视为有效证据；Firecrawl CLI 不可用，改为直接读取上述原文。

## 验证

- 修复复审问题后的最终全量 `PRACTICE_SUBJECT_WXML=/tmp/memograd-card-navigation-wxml.js node --test miniprogram/tests/test-*.js`：2897 项，2896 通过、1 失败、0 跳过。唯一失败为既有 `test-study-plan-save.js` 期望 localhost，而当前配置为线上 API 地址；本轮未修改该配置。
- 图谱定向 55/55，包括实际原生编译 WXS；新增结点过渡 4 个用例在旧实现全部失败，修复后通过。
- 公式最终行为 30/30、storage facade 11/11、API client 30/30、API boundaries 14/14，共 85/85；公式布局、原生编译内容分支与数学渲染专项通过。分页恢复、缓存隔离、真实续签链路及失效响应有行为覆盖。存储清理／游客额外回归 51/51。
- 选科 controller／tree／selection／recent 定向 30/30，包含实际 WCC 输出的循环／单页／预选／确认／空态分支；扩展链路 81/81、300/50 模块预算 26/26 通过。
- 原生编译：6 个 WXML + 1 个 WXS，6 个 WXSS + 5 个导入，全部成功。
- 渲染 fixture：31/31；包体积检查通过；20 个变更或新增 JS 语法检查及 `git diff --check` 通过。
- 视觉检查共两轮。第一轮发现模式未选中文字对比度和旧清除按钮宽度，批量修复；同时修正合成预览对原生虚拟节点包裹的 swiper-item 展平，以正确展示非首个学科。
- 第二轮 320／390／430px、短屏 568px、长内容、题面／答案、设置展开、安全区、分级科目和空目录共 72 个场景通过：无水平溢出、检查范围内文字对比度至少 4.5:1、检查范围内点击热区至少 44px、底部确认及恢复布局按钮可达。

两轮结果与最终截图见 `evidence/miniapp-card-navigation-2026-11-20/visual-report-r2.json`。这些截图使用实际 WCC 生成的模板、当前 WXSS 和合成数据在 Chromium 中预览，未运行真实微信模拟器或物理设备；不据此声称微信原生手势、桥接时序或真机帧率已验收。直接入口无有效缓存时序列恢复最多搜索 10 页。

独立 review-agent 先完成图谱四路径审查，No findings；最终 30 路径全差异发现 1 个续签 P1，修复后增量复审 No findings，无未解决 finding。审查者独立通过真实 API/auth/storage 验证 reader／library 主动续签及 401 后续签成功，以及退出后同号重登／换号失效和新运行时缓存恢复，41 项公式／storage 回归通过。UI 在两轮视觉完成后冻结，后续只修改会话判断与测试。未推送、部署或同步 Windows。

本轮已本地提交 `e524564eff39771df4e61a1cd13272ab84b371d6`，30 个源码／测试路径。提交后工作区干净，无 AI attribution；未推送、部署或同步 Windows。`docs/` 与验收预览按仓库现有忽略规则留在本地。
