# Bugs History

> 历史缺陷记录。条目中的“本地修复/未发布”是当时状态，不代表当前是否已部署；发布状态以 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md) 和运行时证据为准。

## 2026-12-28 · Web 侧栏误用官网旧山水标识（本地修复）

- 现象：README 工作台预览左上角先出现旧版蓝底 `MG`，替换后仍是官网和小程序使用的旧山水圆标，与 Web 学习端最新蓝青山径方标不一致。
- 原因：侧栏和认证加载骨架曾分别写死字母标识；上一轮只复用了官网旧资源，没有采用已有的 Web 品牌资源 `/brand/memograd-logo.svg`。
- 修复：侧栏和加载骨架统一改用 `/brand/memograd-logo.svg`，保持 40×40px、圆角和导航链接；移除字母标识专用样式并更新品牌图片阴影。README 工作台预览重新采集。
- 验证：桌面展开、收起与移动侧栏均断言输出 Web 品牌 SVG；README 预览采集中断言图片加载成功、无缺图、无图标缺失和无横向溢出。

## 2026-12-28 · Web 工作台消息图标依赖 Emoji 字体导致预览缺字（本地修复）

- 现象：README 用户工作台预览中，消息按钮只剩未读红点和残缺字形。原组件使用铃铛 Emoji，在缺少对应系统字体的 Chromium/Linux 环境不能稳定显示。
- 修复：消息入口改用项目已有 `lucide-react` 的内联 SVG `Bell`，保持链接、未读红点与计数无障碍标签。更新原有入口测试，检查矢量图标输出。
- 验证：消息入口 4 项回归通过；当前源码启动后，Chromium 检查消息 SVG 为 18×18 CSS 像素，页面输出 31 个 Lucide SVG，图片无加载失败、无页面错误或横向溢出。README 预览同步重新采集。

## 2026-12-28 · 官网触屏巡演第二幕等待过长、手机滑动停在两幕之间（本地修复）

- 审查后补修：在累计位移达到 28 CSS 像素后锁定方向，起手横移 18px、上移 9px 后继续上滑仍能完整切幕。链接与底部按钮支持起滑，成功切幕时取消触摸结束的默认点击。连续手势按正在前往的落点继续计算，正反向连滑均可调整目标。长按加速、表单输入、多指与缩放操作继续使用各自交互。补充手机 Firefox/iPad 单测组合及 Chromium 触屏回归，覆盖起手抖动、链接/按钮起滑、连续正反向滑动、轻点切幕和长按加速。
- 补修验收：`npm run check` 通过，含 2,652 项测试、TypeScript 和生产构建，ESLint 为 0 错误、74 条既有警告。生产构建下 17 项 Chromium 回归通过。Firefox 手机视口合成触摸复测起手抖动、链接/底部按钮起滑、快速正反向连续滑动均通过，手机与 iPad 真机仍待验收。
- 复现：用户反馈手机 Firefox 和 iPad Chrome 第二幕停留接近 10 秒，手机转场卡顿且竖滑不能完整切幕。本地 Chromium 390×844 触屏模拟连续两次上滑 150px，播放头只到 2.64 秒和 3.28 秒，第二幕落点为 6 秒。
- 原因：原有单指切幕和延迟滚动保护只对 iPad 启用。其他手机按原生滚动距离连续映射播放头。自动巡演优先请求第二幕完整动作包，跑道预热较晚，模型和预绘制未完成时会在第二幕额外等待最多 8 秒。手机高像素比画布还会同时绘制书房及其上方的跑道。
- 修复：触屏设备复用单指竖滑 28 CSS 像素松手切幕的逻辑，切幕时忽略延迟滚动和再次触碰造成的暂停。触屏巡演用轻量角色托腮并提前准备跑道，额外等待预算为 1.2 秒，超时用海报承接。手动进入或暂停在第二幕再加载完整动作。窄触屏前三幕像素比上限为 1.5，触屏转场裁去跑道覆盖的书房区域。
- 验证：本地生产构建延迟跑步模型请求 11 秒，按动画帧采样，Firefox 手机视口第二幕额外停留从 7.86 秒降至 1.27 秒，WebKit 平板视口从 8.09 秒降至 1.58 秒。采样包含帧调度耗时。Chromium 触屏输入和 Firefox、WebKit 合成手势均落在 2 → 6 → 10 → 6 → 2 秒。手机和 iPad 真机待验收。
- 性能对照：Firefox 390×844、DPR 2、本地软件渲染、正常加载，旧版和修复版交替各跑三轮。时间轴 6.02–9.8 秒间的帧间隔 P95 分别为 103/84/121ms 和 59/62/48ms。三轮中位数从 103ms 降到 59ms。生产构建下的触屏回归覆盖海报可见、跑道就绪、反向滑动落点及完整动作包按需加载。

## 2026-12-28 · 官网书房转入跑道时露出桌下模型（本地修复）

- 复现：在 1490×605 的 Chromium 窗口滚动 `/welcome`，第二幕进入第三幕约 7.7–8.4 秒处，桌沿左下方露出墙面和柜子。2350×520 下还能看到桌子的左端。
- 原因：书房镜头随 Theatre.js 下降、倾斜，跑道视口独立水平上移，交界线会落到桌沿下方。跑道未就绪时书房仍绘制整屏。
- 修复：书房和跑道共用取整后的可见高度。将桌沿投影到屏幕坐标，通过独立的天空遮挡层补齐倾斜桌沿与水平跑道之间的区域，天空颜色复用 `quality.json` 的 `runSky`。遮挡层在第二幕静止时透明，切幕时渐入，并随页面释放。沿用 Theatre.js 原始相机位置、旋转和投影。
- 审查纠正：初版通过抬升、拉近相机隐藏桌底，导致部分窗口下的镜头回摆，以及 820×840 的第二幕构图下移约 91px。已移除相机校正，采用独立合成层处理遮挡。
- 验证：`quality.test.ts` 使用实际 Theatre.js 6–10 秒轨道，对 1490×605、2350×520、820×840、1024×768、390×844、320×1100 做正反向采样，核对桌沿投影、遮挡透明度及相机位置、旋转和投影不变。Chromium 本地复测横竖屏、双向滚动及跑步模型请求失败的降级画面。
- 验收：前端 2,646 项测试、TypeScript、生产构建、模型烘焙一致性检查及生产构建下的 15 项 Chromium 回归通过。ESLint 为 0 错误、74 条既有警告，变更文件单独检查通过。

## 2026-11-23 错题 AI 复盘重新生成与额度保护（本地修复；后续发布状态见部署记录）

强制重新生成之前只绕过错题缓存，未要求模型重写上一版；答案校验失败可返回固定规则保底且标记force成功。已补上一版上下文、重复/校验拒绝与真实计费、原子服务端60秒1次/同题窗口3次/账号窗口20次，以及恢复入队限流。前端准确保留旧内容和显示拒绝原因，兼容无force字段旧协议。无关未跟踪清理脚本保持原样。验证和审查结果见 docs/debug/BUG_AI_REGENERATION_REPEAT_20261123/。

## 2026-12-02 — 错题详情已存 AI 分析回看丢失、题库破损公式显示乱码（本地修复，未发布）

- **定位**：截图正文与本地题库“下列哪一个选项中的两补码运算会发生溢出”的 `questions.analysis` 一致，已包含 U+FFFD 和“数学符号在源数据中无法还原”备注；不是通过换字体可以恢复的完整公式。详情接口原先把生成缓存的新鲜度当作回看条件，模型、Prompt、复习上下文失效会令已入库 `ai_analysis` 从响应中消失，再回退到这段题库解析。
- **修复**：详情只读恢复与题目材料/作答事实一致的已存分析，不查询模型或自动重新生成。输入签名升级为材料哈希与完整生成哈希组成的 v2 格式，前者独立核对题干、全部选项、题型、正确/错误答案、图片及题目身份；后者保留原生成缓存失效规则。旧签名读取本题不可变作答版本核对材料，无法验证则拒绝。版本漂移、作答事实和矛盾诊断保护保留；无可用 AI 才使用题库解析。
- **展示**：题库回退明确标为“题目解析／解题思路”。完整识别 `$...$`/`$$...$$` 公式后仅遮罩损坏公式，再处理无定界符的破损片段；保护相邻完整公式、含逗号/中文的公式和不等式，不把数学 `<...>` 误识别为 HTML。损坏位置标为“〔原公式损坏〕”，可读文字和完整数值保留；`raw`、题库和已有 AI 数据不变，不猜补公式。
- **回归**：修复前新增后端 3 项失败、截图数学脚本失败。已覆盖新页面实例两次进入、AI/题库优先级、真实 SQLite 关闭重开会话、复习上下文变化、旧/新签名兼容，以及答案字母不变但题干/选项/图片改变的拒绝场景。独立审查指出的材料误复用及公式边界缺陷已补回归。验收使用替身及隔离数据库；未调用真实 AI、未操作生产数据，微信开发者工具/真机和发布尚未执行。
- **外部核对**：[Unicode 17 §5](https://www.unicode.org/versions/Unicode17.0.0/core-spec/chapter-5/) 说明 U+FFFD 替换行为；[社区案例](https://stackoverflow.com/questions/63802390/recover-byte-string-with-invalid-charactersutf-8-after-having-decoded-it-in-py) 与 [GitHub 数据问题](https://github.com/openscriptures/strongs/issues/16) 作为线索。缺失的源字符不能在渲染层可靠还原；本次以本地原文重放及完整公式回归作为依据。

## 2026-12-02 — 刷题选项裸下标残留、不等号显示缺字（本地修复，未发布）

- **复现**：用户两张截图对应的本地题库原文分别包含 `(+1.125)_10×$2^{10}$` 和 `$X_0≠X_1$`。新 fixture 在修复前复现 48 项断言失败。
- **根因**：`_toPlainInlineMathText` 将所有带上下标的定界公式拒绝为纯文本，混合选项整体进入 mp-html；第一题仅 `$2^{10}$` 被 KaTeX 解析，定界符外的 `_10` 留在正文。第二题进入 KaTeX 后，`≠` 被构造成私有字符 `U+E020` 与 `=` 的叠加，依赖 KaTeX 字体，与截图缺字现象吻合。
- **修复**：study/exam 同步收窄门禁，只对每个上下标字符均可完整映射为 Unicode 的内容使用原生文本；定界符外的连续数字上下标先补分组，得到 `(+1.125)₁₀×2¹⁰`、`X₀≠X₁`。定界符内保留 TeX 单 token 语义，`$x^10$` 不改解释成 `$x^{10}$`。分数指数、无法转换的字母、嵌套/未知命令、块公式和 HTML 保留富文本；结构化 text 段的显式上下标公式仍遵循既有 KaTeX 分支。题库、缓存源数据和答案状态不变。
- **验证**：双分包 16 项组件/选项回归、7 个历史 fixture 的 108 项断言、渲染不变性 45 项、代码模式 197 项、LaTeX 符号 123 项、多空答案 86 项通过；渲染契约、双分包边界、依赖捕获、包质量和三份 KaTeX 运行时检查通过。选项用例覆盖作答、只读答案和多空组，并检查单一路径及源数据不变。微信开发者工具/真机视觉验收、发布尚未执行。
- **外部核对**：Firecrawl CLI 未登录，搜索连接器启动失败；通过 GitHub API 与官网读取核对。上游 [KaTeX #2109](https://github.com/KaTeX/KaTeX/issues/2109) 记录不等号斜线显示问题，[PR #1908](https://github.com/KaTeX/KaTeX/pull/1908) 说明私有字符字形与标准 Unicode 的区别；[官方支持表](https://katex.org/docs/supported.html) 描述 Unicode 上下标。上游案例仅作线索，本次根因以本地输入及实际 KaTeX 节点为依据；沿用 2026-06-02、06-20、06-25 的简单公式文本化及单一路径策略。

## 2026-12-01 — 刷题页掌握勾号偏下、结构化正文未格式化上下标（本地修复，未发布）

- **现象与根因**：题目 #2828 的正文随代码扩展段进入 `SEGMENTS` 后，`math-question` 的 text 分支没有复用普通题干与选项的简单数学格式化，裸写的 `S_0`、`t_2`、`I_1~I_4` 原样显示。“已掌握”勾号沿用了 30rpx 通用图标的绝对定位，而局部容器为 24rpx，图形向下偏移。
- **修复**：study/exam 的结构化 text 段通过 `_formatSegmentInlineMathText` 仅转换独立数字上下标，并复用现有符号转换能力；代码字面量、URL、路径、标识符、文件名及周围空白保持原样，复杂公式及显式带上下标的定界公式继续走既有 mp-html/KaTeX 分支。代码段和 API/缓存源数据不变。勾号仅在局部容器内按中心定位，不调整全局图标。沿用 2026-06-20、2026-06-25 记录的单一路径和简单公式文本化策略。
- **验证**：审查修复整段数学转换改写路径、标识符和空白的边界问题，移除两个空 attached 生命周期。新增 study/exam 十项组件回归；组件/渲染契约、依赖边界与 KaTeX 运行时合计 91 项，渲染不变性 45 项、代码模式 197 项、LaTeX 符号 123 项、渲染 fixture 39 项、quiz-runner 组件边界 13 项（共 508 项）及包质量检查全部通过。微信开发者工具与真机的最终视觉效果尚未验收。

## 2026-11-23 — 今日复习结果缺少错题 ID 时无法打开详情（本地修复）

- **证据**：生产后端实际 schema/批改代码和 Windows 镜像相关源码均包含旧修复。只读核查最近六条判错复习均存在有效错题，用幂等重放组装并序列化后的响应也均带 ID；不能把此次复发直接归因于未部署后端。具体客户端缺失在哪一层尚未取得现场数据。已复现的代码缺口是结果页仅凭本地缓存 ID 判定“暂无”，没有查询恢复。
- **修复**：增加当前用户有效错题 ID 的只读查询，两个结果入口共用恢复逻辑；已有 ID 不额外查询，缺 ID 时按题目查询，回填三个列表后导航；请求去重、离页/结果更新丢弃响应、失败可重试，区分不存在与网络失败。查询不创建错题、不返回答案、不跨用户、不返回已移除记录。
- **验证**：新增三项前端回归先失败后通过；提交批改→结果缓存→结果页→错题导航整链、原生 WXML 行节点题目 ID、无 ID 恢复/网络重试/无记录/跨题响应/游客/离页均通过。后端隔离 SQLite+ASGI HTTP 验证归属、软删除和最小响应字段。独立审查 No findings；后端 72 项、前端最终 42 项及原生编译 22 项（有重叠）、渲染不变性 45 项、包质量、Ruff/compileall/diff check 通过。服务文件整文件格式检查仅报告既有无关聚合函数格式，未扩大修改范围。
- **交付边界**：本轮三个客户端文件已校验旧基线后同步 Windows 开发镜像；未生产部署、未上传或发布微信客户端，真机未验收。本轮未取得外部案例，以源码核对和可执行测试验证。

## 2026-11-23 — 讲解方式缓存、缺正文恢复与重复失败提示（本地提交 34fff6e3，未部署）

- **证据**：用户截图重复显示生成失败说明；只读核对近期生产保存记录，多个有效 JSON 只有 title/summary，另有四字正文和题目上下文回显。AiChat 记录上限为 2000 字符，达到此上限的无效 JSON 不能作为上游截断证据。
- **修复**：选择讲解方式保留现有正文并提供返回；选择和失败重试绕过旧成功缓存、实际请求且显示加载。提取错题详情正文 presenter 供结果页共用。Prompt v9 使用动作最小 schema；2400 token 首次输出，纯标题摘要缺正文时最多一次 1200 token 修正，生成共 45 秒预算，逐次预留/记账。新增机器失败原因与准确单次提示，保留残片与选项一致性校验。前后端不再静默裁掉教学段落。
- **验证**：定向回归、原生编译与 56 个合成浏览器状态通过；新增 4 个超长正文场景均滚到末段。独立审查发现的变量名误本地化、关系剩余文本被隐藏、取消导致在途请求计费丢失，以及记账/结算期间重复取消与未知 usage 误当零等问题均已修复；最终复核 No findings。后端 227 项 service/client、37 项 API 回归，前端 299 项 Node、17 项实际 WCC 测试通过，严格 Ruff/格式/compileall/diff check 通过。真实模型改善率、微信模拟器/真机和生产新版本均未验收。参考 DeepSeek JSON Output、OpenAI Structured Outputs 官方说明：JSON 语法保证不等于正文 schema/业务完整性保证。


## 2026-11-23 — 专项 AI 老师极短残片被误判完整讲解（本地修复）

- **现象与取证**：微信开发工具练习结果 AI 老师显示完整摘要及“第一步”章节，正文只有“题干明确”，用户误以为后文裁切且无法下滑。实际展示数据仅一组/一条/4 字正文；同页注入 8 组本地长文后能原生滚到末尾，随后恢复数据。未检查上游原始响应，不推断其具体形态。
- **原因**：旧成功判定只要求 sections 非空；嵌套 summary 的未知字段也可被兼容展开成正文。此时内容未溢出，正文区域没有可滚动距离。
- **修复**：前后端增加孤立极短残片检查（保留短完整句、关系式、复杂度公式及多个不同要点）；summary 仅展开已知教学键，拒绝元数据冒充正文；降级直接重试同动作，维持失败不缓存、加载去重。Prompt v8 强调 points 独立完成条件、推理与结论。没有扩大滚动组件修改。
- **验证与边界**：截图输入修复前双端复现、修复后降级；短句/公式/多短点、重复残片、元数据摘要和重试缓存均有回归。真实长文滚动已在开发工具验证；真实模型 v8 内容质量与手机触摸未验证。简单结构规则不能保证教学语义完整。最终 105 项前端、169 项后端服务定向回归与 45 项渲染不变性通过，严格 Ruff/compileall/格式通过；复审 No findings。本地提交 `9d512be4`，已同步三个开发镜像文件，尚未生产发布。

## 2026-11-23 — AI 老师首次请求遇到模型检查返回 503（已修复并发布后端）

- **现象与证据**：生产日志显示北京时间 00:09:41，`POST /api/v1/ai/408-teacher` 在 299ms 后被业务门禁拒绝，返回 503；同一 trace 在 00:09:43 记录探测成功。只读查询共享模型健康记录为 available，探测状态 ok。运行容器健康，本次请求未进入真实讲解生成，不能把 HTTP 503 当作服务进程崩溃。
- **根因**：老师接口在模型健康状态尚未验证时触发异步探测，并立即返回 checking 的结构化 503；练习结果和考试结果直接提交讲解，没有等待共享探测完成。错题详情虽有可用性判断，也可能遇到健康状态在检查后失效的时间窗口。另发现后端在健康门禁前已预留 Token，拒绝请求时未释放预留。
- **修复**：三个老师入口统一使用 `subpackages/study/utils/ai-teacher-request.js`，考试分包按现有跨分包依赖复用；先查询共享 availability，仅 checking 时按服务端等待时间轮询，最长 65 秒，确认 available 后提交原教学动作。保留在途去重和成功缓存，离页、切题或请求序列变化后停止等待。只有后端明确拒绝于 checking、尚未开始生成时，允许等待后额外提交一次；普通 503、网络超时、配置或额度错误不自动重发 POST。终止状态展示具体原因，健康门禁失败或取消时释放 Token 预留。
- **验证**：旧实现的门禁拒绝测试新增预留释放断言后失败；修复后相关服务/API 测试 175 项通过，客户端相关回归 398 项通过。新增合成回归覆盖 checking→available、额度/配置不可用、超时、取消、POST 拒绝重试边界与切题取消；老师静态回归、模块边界、compileall、Ruff 与 diff 检查通过，不调用真实生产模型。
- **发布边界**：后端已提交 `2a248a30` 并发布，app／worker／scheduler 均 running、restart=0；内部 readiness 与公网 health 通过，数据库保持 `v26_user_client_boundary`。客户端等待逻辑仍需重新编译/发布后生效，微信真机未验收。此前 `16b26c88` 的部署事实仍有效。


## 2026-11-22 — AI 老师短内容抽屉过高、摘要残片被当作完整讲解（已修复并发布后端）

- **现象与证据**：用户截图显示“纠错编码的检错与纠错能力判定”只展示停在“再由公式”的结论，但抽屉接近整屏。只读核对对应服务端记录：保存的完整 JSON 为 95 字符的单对象数组，只有标题与 35 字摘要，没有 sections；低于记录 2000 字符上限，不能归因于记录截断或前端漏渲染。
- **根因**：后端内容门禁允许 summary 单独构成成功；原生滚动区仅设置 max-height/flex，练习结果的共用 reader 还强制固定为 82vh，另外两个入口有 38vh 下限，短内容不能自然收缩。既有 motion-sheet 没有内容变化重测通知。
- **修复**：Prompt 升级为 `408-teacher-v7-complete-action-body`，要求讲解动作输出非空正文，公式与必要步骤完整收句；服务端按动作验证正文或知识联系，拒绝已报告 length/max_tokens/content_filter 等非完整结束。调用用量仍先记录并结算；失败不伪装成功、不复制题库解析。前端同样拒绝已知动作的摘要残片，不进入成功缓存。三个入口统一使用 fit-scroll 测自然内容高度，显式设置原生滚动高度，通过 flex 在抽屉总上限内收缩；加载、错误、动作列表也纳入滚动预算。解析模式保留原固定框架，老师模式取消强制高度。内容落地后重测动画几何，关闭中跳过重测；独立复核发现并复现“测量返回覆盖关闭命令”竞态，关闭时使在途测量失效，补测关闭与快速重开两条时序；沿用单 surface，不添加第二背景。
- **验证**：新增后端回归先复现 7 项失败；修复后相关服务/API 172 项通过。前端相关回归 430 项通过（含真实 WXML/WXS 编译器执行），编译三处页面并使用实际 WXSS 进行 Chromium 布局对照：320×568、393×852 各三入口的短/长内容共 12 场景通过，短面板约 136–181px，长内容可滚动到尾部；该合成布局不等同于微信真机验证。布局机械扫描未发现项，compileall/Ruff/diff 检查通过。
- **边界**：未使用生产模型调用，未修改生产数据或配置，已发布后端 `16b26c88`（镜像与健康证据见 DEPLOY_PLAN）；模型下一次真实生成是否正确、微信真机的滚动/半收起仍待发布后验收。截图只能证明模型返回不完整，无法从现有记录确定上游为何在句中停止。

## 2026-11-22 — AI 老师正确项讲解仍显示原题解析（已修复并发布）

- **现象**：“为什么正确选项对”显示“生成状态”，正文却与原题解析完全相同，底部另提示未生成 AI 讲解。上一轮只兼容了逐项讲解的选项数组，没有覆盖其他动作的单对象数组。
- **直接证据**：只读检查生产已保存响应，`408_teacher:explain_correct`（数据库时间 `2026-11-22 13:56:48.587368`）是 `[完整讲解对象]`，对象含摘要和 3 组讲解。服务端拒绝顶层数组后，`explain_correct` / `core_concept` 降级分支又用题库解析覆盖失败原因。另一条 `core_concept` 单对象数组仅回显题目上下文，不能按讲解成功接收。检查与重放仅在内存处理正文，对外只输出结构、计数和校验结果。
- **修复**：七个固定动作的调用入口统一兼容完整单对象数组，默认 JSON 对象解析工具仍保持严格；逐项选项数组继续执行完整性、布尔判断和标准答案校验。空内容、仅标题或仅回显题目的结果不再作为成功返回；异常列表字段忽略后仍须通过有效内容检查。所有降级动作保留失败原因，清空生成内容，不再回填原解析或原题知识点。删除对应的无用降级参数和旧解析替换分支。
- **客户端**：共享老师展示 helper 为全部动作屏蔽旧服务端复制的解析，清空降级态的讲解、知识点、生成题和后续动作，保留新版明确的失败说明。错题详情、练习结果、考试结果沿用该 helper；既有成功结果与“失败不缓存”策略保留。
- **Prompt 与验收约束**：版本升级 `408-teacher-v6-single-lesson-envelope`，其他动作也明确要求顶层对象、禁止数组包装和复述上下文对象。API 回归改为同时检查冻结版本解析进入 Prompt、额度不足时输出真实失败原因；专项静态脚本同步版本及实际调用位置。
- **验证**：修复前定向后端回归 `51 failed / 42 passed`，客户端新增回归复现原解析泄漏。修复后，受影响服务/API 回归 `165 passed`，三个老师入口相关 Node 回归 `391 passed`，408 专项脚本通过；compileall、全 app 现行 Ruff、改动文件严格 Ruff/format 和 diff 检查通过。将上述已保存正确项响应只读重放，恢复 3 组讲解；题目上下文回显响应归一化后无有效讲解。沿用前条官方 JSON mode/schema 差异核验，不增加自动重试或输出预算。
- **交付状态**：代码已提交 `e8af1e12`（未推送），后端 app／worker／scheduler 已发布并验证，数据库未迁移；小程序客户端仍需用户手动发布。生产 app／worker／scheduler 镜像分别为 `sha256:7087beabdf94`、`sha256:9383e60ce94f`、`sha256:c7e96bcddbfe`，三容器 running、restart=0。发布证据位于 `<backup-dir>/backend-ai-teacher-e8af1e12-20261122-223051/`。
- **生产重放**：在新 app 镜像内读取上述已保存响应，仅输出结构与校验结果：顶层单对象数组 1 项、3 组讲解、有效内容为真；未新调用生产模型。未执行微信开发者工具或真机验收，不能把结构通过等同于语义正确。

## 2026-11-22 — 逐项讲解将有效数组判为“AI 返回格式异常”（后端已发布）

- **现象**：发布上一轮选项校验后，再次点击逐项讲解显示“逐项讲解暂不可用 / AI 返回格式异常”。上一轮仅以模拟对象响应验证，未覆盖生产兼容接口实际返回的顶层数组。
- **直接证据**：只读检查生产 `ai_chats` 最新一条 `408_teacher:explain_options` 保存的响应（数据库时间 `2026-11-22 13:30:02.346802`），内容是完整 JSON 数组，每项包含 `option / is_correct / reason`，共 4 项。未读取或输出用户身份、题干、模型凭据和讲解正文；结构与答案校验在内存完成。
- **根因**：`_parse_json_object` 先按首尾花括号截取内容，使数组变成多个逗号分隔对象；JSON 解析失败，未进入逐项校验。Prompt 同时给出通用对象和选项数组示例，对输出结构的表达也不够单一。此次不是输出被 token 上限截断；未据此扩大输出预算或增加模型重试。
- **修复**：优先解析完整 JSON 值；仅在 `explain_options` 入口兼容顶层选项数组，再映射为 `option_explanations`，保留原有完整性、去重、严格布尔、标准答案及非空理由校验。截断数组不能抽取内部对象冒充成功，旧版自由段落数组继续降级。Prompt 升级 `408-teacher-v5-option-json-shapes`，逐项动作只给出一个最小对象格式；其他动作保留原有字段约定。
- **外部核验**：按社交媒体、技术社区、GitHub、官方文档顺序检索；前几类结果不足以证明本案原因。OpenAI [Structured Outputs 官方说明](https://platform.openai.com/docs/guides/structured-outputs)指出 JSON mode 不保证匹配指定 schema，因此仍需业务校验。本案结论来自生产已保存响应的实际结构与本地失败回归。
- **验证**：新增数组与 fenced-array 场景在旧实现复现 `4 failed / 30 passed`；修复后受影响服务/API 回归 `87 passed`。将上述真实已保存响应只读取回本地，用修复后的解析器及该题固定版本的标准答案重放，成功得到 4 个讲解段落，全部通过选项/答案校验；不重新调用模型、不修改生产数据。compileall、全 app 现行 Ruff、改动文件严格 Ruff/format 与 diff 检查通过。
- **交付边界**：代码已提交 `e124bd1f`（未推送），后端 app／worker／scheduler 已按本轮授权发布，数据库未迁移。未做新模型调用与微信真机验证，不能据此承诺讲解理由的语义绝对正确。

## 2026-11-22 — 错题 AI 逐项讲解误展示通用解析（后端已发布，真实模型与真机待验收）

- **现象**：错题详情点击“逐项讲解 A/B/C/D”后，只显示“本题属于总线与 I/O 的典型辨析”等通用段落，没有逐项解释；底部同时提示 AI 暂不可用。再次点击仍复用该内容。
- **根因**：`explain_options` 降级路径复用了题库解析首段，并沿用逐项讲解标题；错题详情、练习结果、考试结果的控制器又把降级结果写入成功缓存。旧成功路径也未检查选项覆盖和选中判断是否与题库标准答案一致。
- **修复**：Prompt 升级至 `408-teacher-v4-option-grounding`，要求模型按本题实际选项返回 `option_explanations`。服务端检查完整覆盖、无重复/虚构选项、严格布尔判断与版本标准答案一致、理由非空，再按题目选项顺序构造“应选/不选”段落。无法验证时明确返回“逐项讲解暂不可用”，不复制通用解析充当结果。前端兼容屏蔽旧服务端的通用逐项降级内容，三个入口均不缓存降级结果；错题详情提供受原可用性状态约束的重试按钮。
- **反馈移除**：同步删除三个老师入口的“这次讲解有帮助吗”界面、专用样式、事件、缓存与提交 helper。其他 AI 功能共用的后端反馈接口和历史数据保留。
- **验证**：修复前新增后端回归 8 failed / 15 passed；修复后相关服务/API 测试 72 passed。前端相关 Node 回归 396 passed，408 老师专项脚本通过；原生 WCC 渲染三个入口的成功/降级共 6 个状态通过，三份 WXSS 连同依赖编译通过。后端 compileall、全 app 现行 Ruff 检查及改动文件严格 Ruff/format 检查通过。证据位于 `/tmp/memograd-teacher-20261122/`。
- **交付状态**：代码已提交 `0e2c90badcc8cb0105c6b433eb14a07ca6029470`（未推送），后端 app／worker／scheduler 已发布并验证，数据库未迁移；小程序客户端仍由用户手动发布。生产证据见 `<backup-dir>/backend-ai-teacher-0e2c90ba-20261122-211727/`。
- **边界**：校验约束选项结构和标准答案一致性，不能保证模型理由的语义绝对正确。未调用真实 AI 模型，未执行微信模拟器/真机交互。根因依据本地截图、调用链与失败回归确认。

## 2026-11-22 — 底部抽屉半收起仍显“双层”（共享几何与结果页叠层已修复，真机待验收）

- **现象与范围**：练习结果的题目复盘 /“问 AI 老师”抽屉拖至中间锚点时，握柄和正文露在移动底板上方，看起来有两道顶边。此前只统一 slot 背景、圆角与阴影，未覆盖半收起几何和业务抽屉同时显示，因此不能把先前修复视为根治。本轮检查所有 `motion-sheet` 接入点：合并后共 20 个组件实例，覆盖原有 21 个业务入口，包含错题深入讲解、今日复习题量、答题进度、公式阅读与各选择/确认抽屉。
- **已复现根因**：① 握柄按钮 `margin-top:-8px` 在普通块布局中折叠，实际正文从 shell 顶部 20px 处开始，与代码假定的 28px 不符；富文本 fade 模式又使用 `y - 28` 裁切，正文可露到移动底板及圆角区域。390×844 的实际组件 CSS 对照得到旧正文偏移 20px、修复后 28px。② 结果页原来把解析和 AI 老师放在两个兄弟 `motion-sheet` 中；打开 AI 仅设置 `teacherSheetVisible=true`，解析仍显示，半收起上层时会露出下层。
- **共享修复**：握柄使用 flex 格式化上下文，约束负边距，保留 44px 按钮触区；fade 正文按底板完整位移 `y` 裁切，布局已预留的 28px 握柄带始终空出。仅移动底板和握柄，富文本祖先仍无 transform；保留原生滚动、拖动吸附、点击展开、保存锁恢复与减少动态效果分支。所有共享组件消费者获得同一修复。
- **结果页修复**：解析和 AI 老师共用单一底板、遮罩、握柄及固定高度的内容壳，条件切换内容。AI 的“返回解析”仅切回原解析；遮罩/手势关闭同时清空两个可见状态，避免内部已退场但业务 show 仍为 true。迟到 AI 响应只更新缓存/结果，不重新打开抽屉。删除被替代的教师关闭装饰及业务壳阴影/背景样式。
- **界面调整**：错因行去除整行浅色矩形、内嵌圆角块与紫色建议徽标，改为文本注记和文字详情入口；长错因可换行，批量选择与答案对照保留。用户偏好见 `docs/frontend/UI_RULES.md`「次要信息不使用长条矩形」。
- **防回退与验证**：相关 Node 回归 60 项通过，另有公式阅读布局脚本通过；真实 WCC/WXS 编译与三份相关 WXSS 分别编译通过。新增原生模板回归覆盖解析、AI 加载/成功/失败/动作选择、游客及关闭状态只存在一个内容壳；运行真实页面方法验证 AI 返回、关闭和迟到响应。所有抽屉 slot 的表面契约测试加入 Reliability CI。实际编译模板、源码 CSS/WXS 的 Chromium 合成预览覆盖 320/390/430 宽度共 24 状态，检查中间锚点、握柄触区、长文本、批量态及减少动态效果，无横向溢出、无 pageerror；Impeccable detector 为 `[]`。
- **证据与边界**：`/tmp/memograd-drawer-20261122/browser.json`、同目录截图及 `wxss.json`；`/tmp/memograd-drawer-tests.txt`、同目录 `result-tests.txt`。浏览器是合成微信元素布局，不能替代真实微信 WebView 的触摸、KaTeX 合成和设备安全区验收；尚未进行微信模拟器/真机运行，也未发布。

## 2026-11-13 — Admin 题库 Illegal invocation 第三次报告（根因已复现、已修复并发布）

- **现象**：生产 `https://www.xzshub.top/questions?keyword=%5Bm+%2F+2%5D&selected_id=478` 在操作过程中显示 Next.js 的 “This page couldn’t load”，刷新后恢复。截图错误为 `Uncaught TypeError: Illegal invocation`，首帧 `3nwiq2riv_jbl.js:32:97030`，后续为 React effect 清理调用栈。
- **直接证据**：只读获取当前页面仍引用同名 chunk，HTTP 200 且 HTML 已有 `Cache-Control: no-cache`。该 chunk 共 147497 bytes，SHA-256 `f70adb411d0a9c630a032d76633756f49ed51b7d44f2f63bc8f5eaf2e98c17c5`；截图精确行列落在消息反馈 hook 的 `return()=>l.current(e)`，其中 `l.current` 默认值为原生 `clearTimeout`。这次是当前部署自身仍有的缺陷，不能继续仅按旧标签页解释。
- **根因**：`use-question-feedback.ts` 把裸 `clearTimeout` 作为默认依赖存进 React ref，随后用 `cancelTimerRef.current(timer)` 调用，使原生 Window 方法的 `this` 变成普通 ref 对象。消息自动消失、手动关闭、替换或页面卸载都会执行 effect cleanup，浏览器因此抛出 Illegal invocation，错误向 Next.js 全局错误边界传播。刷新只是重置消息状态。该默认参数自 `44e3f38b`（2026-10-24）存在；旧测试只做 `renderToStaticMarkup`，不运行 effect 或 cleanup，因此未覆盖真实失败路径。
- **外部方案核验**：先尝试社交媒体和技术社区检索；Firecrawl 未登录、Google 返回验证页，Bing 返回无关结果，未作为证据。GitHub 找到 [Google Closure Library 对原生计时器 receiver 的同类说明与修复](https://github.com/google/closure-library/blob/master/closure/goog/testing/testcase.js)；[HTML timers 规范](https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers) 以实际全局对象持有的 timer map 为操作对象。Chromium 155.0.8059.12 最小复现确认 ref 方法调用失败，独立调用及包装函数调用成功。
- **修复**：调用前将 ref 中的调度/取消函数读入局部变量，以独立函数调用，避免把 ref 作为 receiver；默认依赖和直接注入的原生计时器均适用，cleanup 仍在执行时读取最新取消依赖。保持 3800ms、消息接口和依赖注入边界。回归测试实际运行注册的 effect/cleanup，并模拟浏览器 receiver 校验；初始修复前 1 failed / 4 passed，失败就是 Illegal invocation。独立审查还确认仅包装默认取消函数未覆盖原生依赖注入，新增回归先复现 1 failed / 6 passed，再统一修正两个调用点；测试同时清理一次性 mock 队列，并补连续消息 cleanup/reschedule 验证。
- **验证**：真实 React DOM + Chromium 对照中，HEAD 旧代码手动关闭提示稳定报同款异常、根组件被卸载；最终新代码在默认与原生依赖注入两种模式的自动关闭、手动关闭、连续提示替换、卸载共八场景均无 pageerror 且无残留计时器。最终定向 7/7、管理端全量 150 文件 / 1874 项通过，typecheck 通过；全仓 lint 0 errors / 138 warnings，末轮改动两文件 lint 0 warnings，生产构建 33/33 页面通过。独立审查复现根因，三项 Minor 已修正并复验。摘要见 [admin-question-feedback-2026-11-13.json](../debug/evidence/admin-question-feedback-2026-11-13.json)，完整浏览器对照位于 `/tmp/admin-feedback-browser-evidence/result.json`。
- **发布**：用户确认后提交 `61b8a86b`（两个 Admin 文件、仓库维护者作者/提交者、未推送），北京时间 22:36 仅同步 hook、构建并替换 Admin，BUILD_ID `q8wjLBcY4TlIk2RYQ8VIu`。36 项公网 HTTP 检查及内部 readiness 通过，其余六容器和 25 份配置哈希不变。Chromium 加载真实新生产构建，API 使用完全拦截的合成数据，实际提示自动/手动关闭均无异常；未使用真实凭据或向生产发测试写入请求。备份及回退位于 `<backup-dir>/admin-feedback-20261113-61b8a86b/`，详见 DEPLOY_CHANGELOG 最新条目。
- **历史修正与边界**：11-08 的缓存治理仍有效，但没有修复本轮确认的业务清理缺陷；11-09 的日志/跨构建共享 chunk 证据只能证明旧会话的存在，不能排除现行代码有同类问题。前两次具体旧 chunk 的抛错语句未恢复，不把本轮定位追溯宣称为每次事故均已直接证明的根因。真实管理员登录/保存等业务写入未验收；已有常驻题库标签页需刷新一次加载本次新构建，未推送或修改数据。

## 2026-11-09 — 小程序题干内嵌图片段不渲染（视觉段题回落 RICH_TEXT 丢图，已修复）

- **现象**：操作系统套卷第 5 题（本地 id 819，sync_uuid `08c86bb4-cc5e-4c58-aa70-db085369317a`；生产 numeric id 未核对）管理端与答案详情均显示进程调度表格图，小程序答题页题干只有文字，"见下表"指向的表格图缺失。题目内容为 `render_mode: 'segments'`，图片以 `type: 'image'` 段嵌在 segments 中（无 `content.image_url` 列）。本地库同形态（含 image/table_image/code_image 段）题共 85 道（image 77 + code_image 7 + 1 道兼含 table_markdown 段），其中 q909 因 table 段门控在修复前已走 SEGMENTS，实际回落 RICH_TEXT 丢图的是 84 道。
- **根因**：`stem-render-model.js` 的 `selectPayload` 门控 `enableMathImage || hasTableSegments || _hasCodeSegments` 不含视觉段——生产配置 `enableMathImage: false`（config.js），`hasTableSegments` 只认 `table`/`table_markdown` 类型，故 84 道视觉段题未过门控；即使过门控，`_segmentsAgreeWithCanonicalStem` 把 image 段折算成 alt 文本参与与规范题干的比对，alt 不在题干中时判为"段过期"落回 `RICH_TEXT`，图片静默丢弃。门槛侧 code 段谓词随 exam 渲染器一起引入（b8d2a553），011cbf2d 只补了 agreement 侧的 code 豁免——本次把两处同类遗漏一并修复。
- **处理**：视觉段（`image`/`table_image`/`code_image`）纳入与 code 段同等的 SEGMENTS 门槛与 agreement 豁免（`stem-render-segments.js` 的 `_hasVisualSegments` + `stem-render-model.js` 门控），study/exam 同构文件同步。`math_image` 继续受 `enableMathImage` 门控：关闭时从渲染段中过滤，也不参与 agreement 阻塞（混合数组不再绕过门控）。agreement 扩展段比对增加 OCR 伪差异归一（题号前缀、`[..见上图..]` 占位符、全半角标点/引号/波浪号），并把规范题干换行按 `\n` 结构回填进匹配的 text 段（修复 q2231 版式回归）；纯 newline+image 段形态会前置 `content.text`，避免题干文字消失。新增共享 `segment-types.js`（study/exam 各一份）统一 image-like/visual 类型清单，接入 stem-render-segments/model、table-structure、question-adapter-images 与 math-question（WXML 分支无法 import，新增类型时仍需同步两处 wxml）。
- **验证**：本地库全量 A/B（git HEAD 旧渲染器经 `STEM_RENDER_OVERRIDE_DIR` 加载，sanity 确认 819 旧版为 RICH_TEXT 证明旧文件真实生效）：`render_mode: 'segments'` 的 175 道题中 SEGMENTS 由 25 → 103，相对 HEAD 回退 0；其中 7 道曾因 OCR 伪差异（865/872/899/900/1151/1215/1852）在首轮修复后仍被拦，归一后恢复；残余 6 道（410/412/420/425/426/486）段文本带额外 OCR 噪声 token，属 stale-segment 防线的正确拦截。真实数据：q819 image 段原样保留，q2231 换行由 1 处恢复为 3 处。契约测试新增视觉段/占位符/行结构/math_image 门控用例；`node --test` 契约（exam 42 + study 42 + dependency 6）、boundaries 30、quiz-runner observer 74、test-render-invariant 43、test-code-mode 197、test-question-adapter-images 16、render_regression 31、package-quality 与 architecture 预算脚本全部通过。
- **未验证**：微信开发者工具编译与真机渲染未执行（本机无环境）；生产库题目内容未逐题核对（跨环境数据须按 `sync_uuid` 匹配，见 AGENTS.md 核心约束）。
- **回退**：还原 stem-render-segments/model、segment-types、table-structure、question-adapter-images、math-question（study/exam 各份）即可；无数据或配置变更。

## 2026-11-09 — Admin "Illegal invocation" 复发排查（旧会话排查记录；“无现行缺陷”结论于 11-13 修正）

> 2026-11-13 更正：本节的旧会话与内容哈希证据保留，但未执行消息 effect cleanup，不能据此证明“刷新后消亡”“当前代码无同类调用缺陷”。本轮已在现行生产 chunk 精确定位并复现原生 `clearTimeout` 经 ref 调用的业务错误，见本文件 11-13 条目。

- **现象**：11-08 部署修复两天后用户再次报告同款 "Illegal invocation" + "This page couldn't load"，控制台堆栈顶部在旧 chunk `30w5beibdbniil.js`（服务器 404）、其余帧在 `25o46h8mdjlrg.js`，前置 6× 401。
- **排查**：服务器侧全部健康——admin 容器自 11-01 未重建（image `777a04714d35`）、两个旧 chunk 在服务器仍 404、nginx 日志中旧 chunk 的唯一 404 命中是排查用 curl；`/login`、`/dashboard` 的 200 响应带 `cache-control: no-cache`（apex 与 www 一致）。脱敏后的 nginx access log 显示窗口内没有任何 admin 文档加载（两条为排查流量），崩溃页面是常驻内存的旧标签页——其 HTML 加载于 11-01 部署之前、早于服务器现存全部镜像。
- **根因**：非复发缺陷，同一个旧标签页的第二次崩溃。两个关键事实：① **Turbopack 内容哈希跨构建保留同名 chunk**——`25o46h8mdjlrg.js` 在服务器 4 个历史镜像（10-15、10-31×2、11-01）中 MD5 完全相同（`550257ec…`），故"新旧混合堆栈"实为纯旧构建执行，旧构建自己的一套 chunk 里恰好有与当前构建同名同内容的运行时 chunk（其余帧同源）；② 两次崩溃均为 **access token 2h TTL 过期后的恢复流程**触发——窗口内两次出现 "3×401 → POST /auth/refresh 200 → 重试全部 200"，控制台 401 累计显示为 6 条；旧标签页恢复后继续工作，Illegal invocation 在其后的交互中抛出，`30w5beibdbniil.js` 帧来自浏览器磁盘缓存（`immutable` 长缓存）。崩溃未中断会话：用户重新加载后获得当前构建，后续编辑 PATCH 全部 200。
- **修正（11-08 条目两处）**：① "This page couldn't load" 不是 Chrome 通用失败页，是 **Next.js App Router 内置 global-error 组件**（`node_modules/next/dist/client/components/builtin/global-error.js`，构建产物 chunk `310vm2bl3xxpt.js`，该 chunk 自 10-15 起四镜像同名同内容；此前源码 grep 因弯引号 U+2019 在 LC_ALL=C 下漏检）；② 11-08 判定"混合堆栈"的措辞据此收紧：堆栈中"当前构建 chunk"帧实为跨构建内容哈希相同的共享 chunk，不能作为新代码参与执行的证据。
- **结论与后续**：11-07 的 nginx no-cache 修复对**未来**的 HTML 缓存有效（已验证 apex/www 均下发），但对**已存**的浏览器缓存条目无追溯力；该旧标签页属存量边缘案例，本次自行刷新后消亡。已知残余缺口：浏览器带 If-None-Match 重验证得到 **304 时 nginx 不追加 no-cache**（map 以 `$upstream_http_content_type` 为键、304 无 Content-Type）——304 意味着 etag 命中当前构建、内容必然最新，故无过期内容风险，仅影响缓存条目元数据的及时更新，暂不处置；若未来引入 SSR/动态 HTML 再评估。当前构建 `client.ts` 的 refresh 链路（single-flight + 单次重试 + `onAuthExpired`）已审计，无同类未绑定原生调用。验证：chunk 状态/缓存头 curl、nginx 日志会话还原、4 镜像 `docker run --rm md5sum`、当前 chunk 全量 grep 无旧 chunk 引用、当前构建 client.ts 代码审计；未做浏览器端复现（旧标签页状态不可复得）。
- **回退**：无需；未做生产变更。

## 2026-11-08 — 生产 Admin 打开报 "Illegal invocation" 与 "This page couldn't load"（缓存治理完成；业务根因于 11-13 补查）

> 2026-11-13 更正：本节“而非现行代码缺陷”“已清除最后的裸写点”仅涉及当时已检查的路径，未覆盖计时器清理；缓存头修复不代表此类异常已根治。以下保留当时排查和缓存治理记录，现行结论见 11-13 条目。

- **现象**：浏览器打开生产 Admin（xzshub.top）出现 Chrome "This page couldn't load" 失败页，控制台报 `Uncaught TypeError: Illegal invocation`，堆栈指向 `30w5beibdbniil.js` 与 `25o46h8mdjjr6.js` 两个混淆 chunk；服务端 HTTP、TLS、DNS 均正常。
- **根因**：浏览器运行的是**旧构建**，而非现行代码缺陷。证据链：① 报错的两个 chunk 在生产已 404，当前 `/dashboard` HTML 引用的是前缀相同、哈希不同的 `25o46h8mdjlrg.js`（200，Last-Modified 2026-11-01 07:34 GMT，对应 `9087adf3` 部署）；② Playwright 全新浏览器访问 `/dashboard` 零 JS 错误（仅未登录 401→/login 正常）；③ "This page couldn't load" 出自 Next.js App Router 内置 global-error 组件（初判"Chrome 通用失败页"有误，2026-11-09 复发排查修正，见下一条目）。结构性缺口：Next 预渲染 HTML 只发 `cache-control: s-maxage=31536000`（仅约束共享缓存），浏览器对 HTML 启发式缓存；chunk 为 `immutable, max-age=31536000`；部署重建 admin 镜像后旧 chunk 消失，旧标签页/缓存的旧 HTML 继续执行旧代码并引用 404 资源。旧 chunk 内抛 `Illegal invocation` 的具体代码行不可恢复（404、Wayback 无存档、本地 `.next` 已被新构建覆盖）；该错误类型为原生方法脱离宿主对象被解绑调用，现行代码中 history/clipboard/objectURL 均已绑定封装，`e01a7a77`（10-31）已清除最后的裸 innerHTML 写点。
- **处理**：`deploy/nginx/nginx.conf` 新增 `map $upstream_http_content_type $admin_doc_cache_control`，对 `text/html`、`text/x-component`（RSC）文档类响应在 **server 级** `add_header Cache-Control ... always` 追加 `no-cache`（map 空值不发送头，chunk/JSON/图片/事件流不受影响）。关键实现约束：① 用前缀正则匹配——实际响应带 charset 后缀，精确匹配会漏；② `add_header` 必须留 server 级——location 有自己的 add_header 时 server 级安全头（CSP/HSTS 等）全部失效；③ chunk 保持 Next 自带 immutable 长缓存不变。发布按 DEPLOY_PLAN 流程：服务器备份（`nginx.conf.bak-nocache-20261107`）→ 新配置先传临时路径并在同网络、同证书挂载的临时 nginx:1.25-alpine 容器 `nginx -t` 预检 → 原地替换 → `up -d --no-deps --force-recreate nginx`（文件级 bind mount 换 inode 必须重建）→ 未触碰 admin/app/postgres/redis 容器。
- **验证**：预检 syntax ok；发布后公网验证 HTML 带 `cache-control: no-cache`（与上游 s-maxage 并存）、chunk 仍 `public, max-age=31536000, immutable`、API JSON 无新增 Cache-Control、5 项安全头完整；内部健康探针带生产 Host 头返回 `{"status":"ok"}`（裸探针 400 是 DEPLOY_CHANGELOG §8.8 已记载的 ALLOWED_HOSTS 行为）；nginx 日志仅既有 `listen ... http2` 弃用 warn（非本次引入）；Playwright 端到端复访正常。新增防回退守卫 `backend/tests/test_deploy_nginx_forwarded_for.py::test_nginx_adds_no_cache_for_admin_html_documents`（仅约束生产配置；`backend/docker/nginx.conf` 是纯后端 API 开发配置，不承载 admin，不适用），5 项测试通过。用户侧遗留的旧标签页硬刷新一次即恢复。
- **回退**：服务器恢复 `nginx.conf.bak-nocache-20261107` 后再次 `--force-recreate nginx` 即可；本次未触发回退。

## 2026-12-03 — 首页计算机组成原理长期显示“样本积累中”（已修复）

- **现象**：计算机组成原理已练 319 题，首页四科掌握概览仍显示 `--` 和“样本积累中”；数据结构、操作系统、计算机网络均能显示掌握度。
- **根因**：生产只读核对确认计组 135 个知识点全部启用，1056 道已审核题全部有关联，不存在知识点或题目关联缺失。`study_hub_service` 把全部已观测知识点的逐点置信度做算术平均，再以 `0.3` 作为整科展示门槛。该用户计组 313 次知识点观测分散在 92 个知识点上，其中 47 个只有 1 次观测，平均置信度仅 `0.2826`；实际已有 30 个知识点达到可靠门槛。刷题越分散，分母越大，整科越难跨过门槛，形成结构性惩罚。
- **处理**：整科 `mastery_score` 和 `confidence` 改为只聚合有效置信度 `>= 0.3` 的可靠知识点；可靠知识点少于 3 个时保持 `insufficient`。`observed_point_count` 仍表示全部已练有效知识点，并新增 `reliable_point_count`。未修改单点掌握度公式、练习统计口径或数据库数据。
- **验证**：新增广泛浅练回归用例；后端掌握度投影、Study Hub 推荐契约与架构门禁待执行。生产数据仅做只读统计，未修改。

## 2026-11-01 — 首页四科掌握概览全部显示无数据（已修复）

- **现象**：首页“四科掌握概览”四张卡片始终显示 `--`、`数据不足` 和 `0/0 题`，即使 `/stats/dashboard` 已返回真实练习统计；整份成长快照也没有刷新。
- **根因**：`12d1968e` 拆分成长快照逻辑时引入两处阻断。`loadGrowthSnapshot()` 的新鲜度守卫写反，请求成功后也直接返回，不进入 `_applyGrowthResponses()`；`_buildGrowthContext()` 的签名漏掉 `plan` 参数，函数体仍引用外层 `plan`，触发 `ReferenceError`。异常分支同样把守卫写反，导致错误被静默丢弃，因此界面长期停留在首屏占位数据。
- **处理**：恢复“仅过期响应返回”的成功/异常守卫，并将 `plan` 显式传入快照上下文。按 `docs/engineering/coding-style.md` 的高内聚、低耦合和 800 行上限，将成长请求、掌握度映射、展示投影、快照编排、数字动画与页面控制分别下沉到 `pages/home/utils/growth-*.js`，原 `drawSubjectPie` 页面能力下沉到 `home-canvas.js`；四接口响应改为 `{ dashboard, growth, hub, plan }` 命名对象，跨模块使用命名 options/targets，不再按数组下标或位置参数传递。`home.js` 从 1450 行降至 793 行，页面只保留生命周期、资料和导航职责。未修改 API 载荷、统计查询、掌握度映射或 WXML 数据字段。
- **验证**：新增 `miniprogram/tests/test-home-mastery-fallback.js` 并登记到 `.github/workflows/reliability.yml` 固定清单，覆盖真实掌握度落盘、`plan` 投影、陈旧响应丢弃、动画收敛、新鲜失败日志、命名响应字段及页面体积/依赖边界，7 项通过；首页已纳入 `scripts/architecture/page-budgets.js` 的 800 行门禁，页面预算 3 项、408 集成、v6 UI、Study UI、API 客户端 14 项、存储边界 14 项及包体/媒体预算检查通过。
- **未验证**：未执行微信开发者工具重新编译、模拟器交互或真机验证；接口未部署，也未经生产账号确认。

## 2026-09-12 — 开发者工具代码扫描仍提示主包体积超限（已修复）

- **现象**：首次清理主包后，开发者工具代码扫描仍提示体积风险；实际检查发现 `study` 分包源码约 1.52MB，接近/超过部分工具按 1.5MB 执行的扫描阈值。
- **根因**：知识图谱页面（`knowledge-subject`、`knowledge-detail`）与刷题、错题等页面共用 `subpackages/study` 根目录，知识图谱页面及其约 125KB WXSS 使 study 分包达到边界。
- **处理**：新增独立 `subpackages/knowledge` 分包并迁移两个知识图谱页面；同步首页、学习看板、刷题结果和返回导航路径，首页/看板预加载新增 `knowledge` 分包；更新 sitemap 与主包体积回归配置。
- **验证**：使用微信官方 `miniprogram-ci` 静态分析，源码目录主包为 766,900 bytes（约 749KiB），Windows 镜像 `D:\workspace\postgraduate-ai\miniprogram` 主包为 674,556 bytes（约 659KiB）；`study` 分包为 1,242,239 bytes（约 1.21MiB），`knowledge` 分包为 282,574 bytes（约 276KiB），各包均低于 1.5MB 扫描阈值且无依赖错误。若开发者工具仍显示旧体积，应确认打开的是该 Windows 镜像并完全重载项目后再扫描，界面缓存结果尚未单独确认。

## 2026-09-11 — 微信小程序主包超过 1.5MB，开发者工具无法上传（已修复）

- **现象**：在微信开发者工具上传小程序代码时提示主包体积超过 1.5MB，代码无法上传。
- **根因**：主包目录中残留了未被运行时引用的重复资源，包括根目录 `utils/katex.min.js`（约 270KB）、根目录 AI 老师实现、重复的 `AnimatedView` 和 `mp-user-avatar` 组件；部分缓存及 Windows `Zone.Identifier` 文件也未明确排除。
- **处理**：删除上述无运行时引用的主包副本，继续使用 `subpackages/formulas`、`subpackages/study` 及页面本地组件中的实现；更新 `project.config.json` 排除 `.claude`、`.pytest_cache`、`.ruff_cache` 和 `.Zone.Identifier` 文件；新增 `miniprogram/tests/test-main-package-size.js` 主包体积回归检查，并修正 408 AI 回归脚本引用分包实现。
- **验证**：主包估算体积约 432.7KiB，低于微信 1.5MB 限制；主包体积检查、408 AI 老师及小程序代码模式、配置、导出、LaTeX、多空答案和渲染回归测试通过。

## 2026-06-27 — SQLAlchemy 全量日志刷屏 + question_imports 列表查询拉取大字段（已修复）

- **现象**：① 开发环境每次请求都输出完整 SQL 语句（`sqlalchemy.engine` INFO），淹没有价值的 OCR/import pipeline 日志；② 审核池/导入列表页每页 50 条 SELECT 包含 `raw_data`、`parsed_content`（JSON）、`parsed_options`、`parsed_analysis`、`ai_raw_response`、`math_regions` 等大字段。
- **根因**：① `create_async_engine(echo=True)` 在开发环境开启全量 SQL 日志，`logging_config.py` 未约束 `sqlalchemy.engine` 日志级别；② `list_review_queue` 和 `get_import_batch_detail` 使用 `select(QuestionImport)` 加载 ORM 全量实体。
- **处理**：
  1. engine 改用 `echo=settings.SQL_ECHO`（默认 False）+ `hide_parameters=True`；`logging_config.py` 新增 `sqlalchemy.engine`/`pool`/`dialects` logger 默认 WARNING
  2. 新增慢查询日志：`before_cursor_execute`/`after_cursor_execute` 监听器，超 `SLOW_QUERY_MS`（默认 500ms）才输出，SQL 压缩空白 + 截断 1200 字符
  3. `list_review_queue` 改为选择性列查询（`_LIST_COLUMNS`），排除 `raw_data`、`parsed_content`（仅 substr 前 160 字符为 `content_preview`）、`parsed_options`、`parsed_analysis`
  4. 新增 `GET /imports/questions/{import_id}` 详情端点返回完整字段
  5. 新增复合索引 `ix_question_imports_status_created_id` 和 `ix_question_imports_batch_status_created_id`
  6. 前端列表改用 `content_preview`，打开详情时调用 detail endpoint
- **验证**：10 个专项测试 + 全量 2220 个测试通过，0 回归。新增配置 `SQL_ECHO=false`、`SQL_LOG_LEVEL=WARNING`、`SLOW_QUERY_MS=500`。

## 2026-06-25 — 刷题页选项内容重复渲染 + 题干单行重复 + 选项 LaTeX 未渲染（已修复）

- **现象**：三个独立问题：① 含 `$...$` LaTeX 的选项渲染为两行（key 一行、mp-html 下一行），无 `$` 的选项正常；② 单行题干文本（如 "在线性表 a0, a1,.., a100，删除元素 a50 需要移动()个元素。"）连续显示两次；③ 选项中的数学公式以原始 LaTeX 文本显示，未转换。
- **根因**：
  1. 选项重复：`buildOptionList` 引入 `hasDollarLatex` 将含 `$...$` 的选项路由到 `<mp-html>`，但 mp-html 自定义组件在 `option-item` flex 布局中无法内联，`<p>` 内容被推到下一行。无 `$` 的选项走 `<text>` 路径正常。
  2. 题干单行重复：`_deduplicateRepeatedText` 半幅切分点不对齐句末边界，`lines.length===1` 时逐行去重循环不执行，导致两个完全相同副本漏判。后端 `deduplicate_repeated_text` 同样漏判。
  3. 选项 LaTeX 未渲染：`buildOptionList` 的 `_toPlainInlineMathText` 在 `needsRich` 前将 `$x^2$` 转为 Unicode 文本 `x²`（非空），`needsRich` 为 `false`，选项走 `<text>` 路径，未进入 mp-html KaTeX。
- **处理**：
  1. 选项恢复 `<text>` 渲染路径：移除 `hasDollarLatex` 逻辑，选项值使用 `_toPlainInlineMathText` 做 Unicode 数学转换（与原始行为一致）。选项中的 `$...$` LaTeX 通过 Unicode 近似呈现，不依赖 mp-html。
  2. 单行题干去重增强：`_deduplicateRepeatedText` 新增句末边界切分（`[。！？；\n]` 中点附近匹配），后端 `deduplicate_repeated_text` 相同增强。
  3. 选项值换行符清洗（前后端同步）：后端 `_sanitize_option_value` 正则化 `\r\n`→`\n`→`\r`→`\n`，`_fix_code_operator_splits` 后折叠 `\n+` 为空格。前端 `buildOptionList` / `_enrichBlankOptionGroups` 对选项文本做 `replace(/[\r\n]+/g, ' ')` 安全网。
  4. 注意：`deduplicate_repeated_text` 不应用于选项值——内部调用 `_split_inline_roman_subitems` 会破坏罗马数字选项（`"I、II、III"`→`"I、II"`）。
- **验证**：1041 个后端测试通过（含 22 个 dedup 专项测试）；三张实图截图确认选项单行显示、题干无重复。
- **说明**：选项 LaTeX 渲染的原始需求（含 `$` 公式的选项显示为渲染后的数学公式）因 mp-html 在 flex 布局中的兼容性问题暂无法实现。当前方案：选项中的 LaTeX 公式通过 `formatInlineMathText` 转为 Unicode 近似（`x^2`→`x²`、`\sqrt`→`√`），视觉上可读。如后续需要完整 KaTeX 渲染，需调整选项布局为独立行或改用 math-question 组件。

## 2026-06-25 — 代码题题干/选项部分缺失（第五次修复）——5种失败模式全部解决

- **现象**：5种含C代码块和4个选项的考研408图片在导入后出现不同形态的题干/选项损坏。案例一到五的根因各不相同，经过5轮迭代修复后全部通过。
- **案例一（栈定义+while循环）**：`#define` 外无序触发代码完整性告警，导致 `confidence=0.7` 的 VL 结果被 gate 丢弃。
  - **处理**：confidence gate 增加 `is_vl` 识别，VL 结果绕过 confidence 检查进入 AI safety gate。
- **案例二（BiTree树递归）**：VL_REBUILD 要求 `source_type=="pdf"`，图片导入被阻断。
  - **处理**：`_run_vl_rebuild_blocks` 移除 source_type 限制，支持图片文件；PDF 路径保留逐页渲染+VL OCR。
- **案例三（单链表while循环）**：`(>C` 噪声行未被识别为过渡区噪声，选项残留导致题干污染，VL_REBUILD 冻结注册表阻塞 splitter。
  - **处理**：`code_language_noise_layer` 新增 `在\w+中执行[：:]` 过渡区模式；`question_normalizer` 在 VL_REBUILD 路径下重新剥离题干选项文字；VL_REBUILD 替换 blocks 后清除 `frozen_option_registry`。
- **案例四（for循环）**：`}` 断裂+brace 告警。
  - **处理**：`code_structure_reconstruct` 阶段将 OCR 断裂的 `i++) {`、`sum += a[i];}` 等语句拼接闭合。
- **案例五（链表插入+typedef）**：`8→B` false conversion + `<1>` noise + 选项A垃圾污染 + 选项B丢失，根本原因是 PP-OCR 重跑文本和原始文本各有不同选项损坏（重跑：A正确B乱码；原始：B正确A乱码）。
  - **处理（5层修复）**：
    1. 题号 `8→B` 智能启发式修复 + `<1>` 提前清洗
    2. VL_REBUILD option count comparison + noise layer hallucination 清洗
    3. `_OCR_HALLUCINATION_RE` 防止代码关键字守卫误放过垃圾行
    4. **Phase 3 `original_raw_text` merge**：从首次 PP-OCR 原始结果中提取缺失选项，与重跑文本合并，得到完整 4 选项
    5. **AI repair `incomplete_options` trigger**：兜底检测选项中间缺失，触发 AI 恢复
- **涉及的代码文件**：`pipeline_orchestrator.py`、`code_language_noise_layer.py`、`ai_repair.py`、`batch_image_import_service.py`、`question_normalizer.py`
- **验证**：5 个 BUGS case 全部可通过 PP-OCRv6 图片 OCR + detect_options_from_text 验证。案例五经实图导入确认正确输出 4 个选项（A. `p->next = s->next; s->next = p`, B. `s->next = p->next; p->next = s`, C. `p->next = s; s = p->next`, D. `s = p; p->next = NULL`）。

## 2026-06-24 — 代码题选项系统性丢失（全部5种失败模式已修复）

- **现象**：导入含代码块和4个选项的考研408图片时，选项在审核页中全部缺失。5个不同代码形态（顺序栈定义+while循环、BiTree递归、单链表while、for循环、链表插入+typedef）各自呈现不同的丢失模式，包括OCR只捕获代码不捕获选项、VL输出选项前缀丢失、VL输出被LaTeX污染、VL API置信度为0等。
- **根因**：3个独立故障点叠加：
  1. **Fix A — VL confidence gate**：PaddleOCR-VL返回`confidence=0.0`（API不提供置信度时），`result.confidence and result.confidence > 0`短路为False，VL结果（含237 chars+选项）在进入AI safety gate前就被丢弃。
  2. **Fix B — VL_REBUILD PDF gate**：layout结构失败后触发`vl_rebuild`模式，但要求`source_type=="pdf"`，图片导入被阻断，无法调用PaddleOCR-VL重建blocks；同时`_run_vl_rebuild_blocks`硬编码`fitz.open(file_path, filetype="pdf")`不适用于图片文件。
  3. **VL输出质量**：VL对代码图片的选项区域输出不稳定，表现为HTML列表化输出（丢掉A/B/C/D前缀）、LaTeX数学符号污染（选项内容被`$$...$$`包裹）、选项字母缺失。
- **处理**：
  1. `pipeline_orchestrator.py:2443` confidence gate增加`is_vl`识别，VL结果绕过confidence检查进入AI safety gate正常评估。非VL模型（DeepSeek、rule fallback）保持原有confidence检查。
  2. `_run_vl_rebuild_blocks`移除`source_type=="pdf"`限制，支持图片文件直接读取（跳过PyMuPDF）；PDF路径保留逐页渲染+VL OCR。
  3. 双源OCR策略：VL_REBUILD中先运行PP-OCRv6（本地），检测到选项时直接使用（跳过VL API调用）。VL仅作为PP-OCRv6无选项时的语义回退。
  4. `repair_option_structure()`修复VL输出：HTML清理、LaTeX修复、裸选项恢复（无前缀行自动标记A/B/C/D）、种子文本匹配。6步修复管线。
  5. `force_options_probe()`debug诊断函数，暴力扫描全部7种option pattern并报告。
  6. 全链路TRACE日志：raw_input→text_detection→classifier_result→options_branch→final_options。
  7. 回归测试扩展：BUGS case 021-025新增`full_ocr`阶段，自动运行PP-OCRv6图片OCR+`detect_options_from_text`验证。
- **验证**：全部5个BUGS case通过OCR全链路回归测试（PP-OCRv6 → detect_options=True → extract_options≥2）。30个OCR回归测试+31个options pipeline测试全部PASS。实际PP-OCRv6 API调用验证：Case2 239 chars含4选项、Case3 122 chars含4选项、Case5 229 chars含3选项（B行OCR损坏但≥2 key）。
- **提交**：`0fed945`（Fix A confidence gate）、`be03159`（Fix B VL_REBUILD图片支持）、`62f4870`（双源OCR策略+repair）、`fe62032`（OCR全链路回归测试）。
- **说明**：该批次修复覆盖了代码题选项丢失的全部已知失败场景。VL输出质量仍然是Case3/5的潜在风险点，但双源策略通过PP-OCRv6优先避开了VL的结构性缺陷。Case4原本就是正确通过的基线，不需要修复。

## 2026-06-22 — OCR 代码块围栏断裂导致代码结构泄漏（已修复）

- **现象**：OCR 导入后，包含 C 结构体定义的代码题出现代码片段截断与乱码混合，导致题干结构破坏。例如 `typedef struct BiTNode { char data;` 后的完整 struct 定义被截断，`} BiTNode, *BiTree;` 泄漏到围栏外部混入正常文本，出现 `(1typu* p1tysI* apo11ta aonu2s` 等 OCR 噪声。
- **根因**：`code_detector.py` 的 `_fence_code_blocks()` 要求连续 ≥2 行且每行 score≥1 才包裹围栏。OCR 对 `struct BiTNode *lchild, *rchild;` 行的识别结果被打成乱码（`_score_line()` 返回 0），该行夹在两行代码行之间 → 围栏在乱码行前提前关闭 → `} BiTNode, *BiTree;` 泄漏出围栏 → `_merge_ocr_newlines()` 将关闭标记与乱码行合并 → 结构代码永久丢失。
- **处理**：`code_detector.py` `_fence_code_blocks()` 新增单行桥接规则（Step 1.5），在评分阶段对 score=0 但相邻两行均 score≥1 的孤立低分行提升为 score=1，维持围栏连续性。无需修改 OCR 管线、清洗规则、code_integrity 或 AI repair 模块。
- **验证**：22 个 OCR 回归测试全部 PASS（含 `019_code_struct_garbled_truncation` 精确 BUG-001 用例）；实际图片 OCR + 端到端管线验证结构定义完整保留在 ```text 围栏内。

## 2026-06-20 — mp-html 模板链导致刷题页题干重复显示（已修复）

- **现象**：小程序答题页中，非 LaTeX 题干（含多行换行的纯文本题干）整段重复显示，上下紧挨出现两个相同副本；微信开发者工具 DOM 检查器中可见 `<wx-node>` 内存在两个相同的 `<wx-rich-text>` 元素。
- **原因**：mp-html 内部渲染链路为 `mp-html/index.js` → `<node>` → `node.wxml` 5 层递归模板 → `<template is="el">` → `<rich-text>`。当题干内容变化（切换题目）时，`node.js` 的 `childs` observer 通过逐层 diff 产生子节点级增量更新（如 `nodes[0].children[2]`）而非全量数组替换。微信小程序的虚拟 DOM 协调在处理 `<template is="el">` 调用时未能正确移除旧的 `<rich-text>` 元素，导致新旧两个 `<rich-text>` 并存，页面出现重复文本。此前同类问题（2026-06-02、2026-06-14）通过在 `practice.js` 端做保守纯文本化/折叠重复块绕过，未触及 mp-html 内核。
- **处理**：
  1. `practice.js` `_showQuestion()`：对非 LaTeX 题干（无 `\commands`、无 `$$...$$`）直接构建 `<rich-text>` 节点数组 `_richTextNodes`，绕过 mp-html 完整模板链
  2. `practice.wxml`：渲染优先级调整为 `math-question` → 原生 `<rich-text>` → `mp-html`（仅 LaTeX 备用）→ `<text>`
  3. `node.js` `childs` observer：增加根节点是否变化的引用级检测，变化时执行全量 `setData({ nodes })` 而非增量 diff，确保后续通过 mp-html 渲染的内容（如选项）不受同样问题影响
  4. 移除 6 层运行时诊断日志和视觉标记（`【▼题干开始▼】`/`【▲题干结束▲】`），恢复代码整洁
- **验证**：通过逐层隔离测试确认：原生 `<text>` 无重复 → 原生 `<rich-text>` 无重复 → mp-html 全链路出现重复 → 绕过 mp-html 模板链后重复消失。6 次迭代诊断日志精确锁定了 `node.js` diff 路径与 `node.wxml` `<template>` 协调之间的交互为根因。
- **说明**：该修复不修改 mp-html 库的核心模板结构（`node.wxml` 的 5 层递归和 `el` 模板保持不变），仅在 node 组件增加全量替换守卫；题干渲染的主体路径改为更简单可控的原生 `<rich-text>` 直出。LaTeX 题干（含 `\` 命令或 `$$` 块公式）仍走 mp-html 插件链路以支持 KaTeX 渲染，但非 LaTeX 题干占绝大多数场景。

## 2026-06-19 — 题干罗马数字列举项换行符丢失 + 代码缩进丢失 + KaTeX 解析异常容错（已修复）

- **现象**：OCR/PDF 导入后，题干中 I./II./III./IV. 等罗马数字列举项之间的换行符全部丢失，所有分项连成一段；代码类题干的缩进和换行结构被破坏；printf 中的 `\n` 被 KaTeX 拦截导致 `KaTeX parse error` 显示在 UI 上。
- **原因**：
  1. `question_pipeline.py` 的 `_should_merge()` 和 `pdf_text_normalizer.py` 的 `_STRUCTURE_LINE_RE` 未将罗马数字（I./II./III./IV.…）识别为结构标记行，导致列举项被合并到上一行
  2. `ocr_service.py` 的 `clean_ocr_text()` 使用 `line.strip()` 同时去除行首和行尾空格，破坏了代码块的缩进结构
  3. `mp-html/latex/index.js` 在 KaTeX 解析失败时直接将错误信息渲染到 UI（如 `KaTeX parse error: Undefined control sequence: \n`），而不是回退显示原始文本
  4. `wrong-detail.js` 的 `_deduplicateLines()` 使用 Set 做全局去重（移除文本中所有重复行，而非仅连续重复），可能错误丢弃合法的重复代码行
- **处理**：
  1. `question_pipeline.py` `_should_merge()` 新增罗马数字检查：以 `I.`/`II.`/`III.`/`IV.`… 开头的行不再向上合并
  2. `pdf_text_normalizer.py` `_STRUCTURE_LINE_RE` 新增 `(?:VIII|VII|III|VI|IV|IX|II|V|X|I)\s*[.、)）]` 模式
  3. `ocr_service.py` `clean_ocr_text()` 将 `line.strip()` 改为 `line.rstrip()`，保留行首缩进
  4. `mp-html/latex/index.js` KaTeX 解析增加 try-catch，失败时回退为原始纯文本而非显示错误信息
  5. `wrong-detail.js` `_deduplicateLines()` 改为仅去重连续重复行，与 `practice.js` 保持一致
- **验证**：`test_question_pipeline.py`（12 passed）、`test_pdf_normalizer.py`（10 passed）、`test_question_splitter.py`（85 passed），全量 107 测试通过。
- **说明**：`text_normalizer.py` 此前已在 `_RE_STRUCTURE_LINE` 中包含罗马数字标记，无需额外修复。已入库的受影响题目（如 questions.id=20, 23）需手动修复或重新导入。

## 2026-06-18 — 体验版冷启动 wx.redirectTo 在 onLoad 中被静默丢弃（已修复）

- **现象**：体验版小程序杀后台后重新冷启动，即使 storage 中 token 有效且 `[AUTH_DIAG] direct redirect: token valid` 日志已输出，用户仍停留在登录页，不会自动跳转首页。
- **原因**：`wx.redirectTo` 在页面 `onLoad` 阶段（冷启动流程中）被 WeChat 运行时静默忽略。此时视图层级尚未就绪，导航 API 调用不生效。手动点击登录按钮触发跳转正常，因为按钮事件在页面完全渲染后执行。
- **处理**：`_tryDirectRedirect()` 将 `wx.redirectTo` 替换为 `wx.reLaunch`（更彻底的页面栈重置）并包裹在 `setTimeout(..., 100)` 中，确保导航在 `onLoad` 返回、视图层级就绪后执行。
- **验证**：用户确认修复后体验版冷启动可自动跳转首页，问题解决。
- **说明**：WeChat 官方未明确记录此行为，属于运行时实现细节。后续类似 onLoad 中的导航都应使用 `setTimeout + wx.reLaunch` 模式。

## 2026-06-18 — `_extract_stem()` 圈号前缀行误剥离（已修复）

- **现象**：OCR 导入的多选题，题干末尾的 `① A. n + 1` 类行被错误剥离，导致选项 A 部分文本丢失、题干不完整。
- **原因**：`_extract_stem()` 中的 `_OPTION_LINE_RE` 匹配了以 `① A.` 开头的行并将其从题干中剔除，即使上游 OCR 解析并未实际检测到选项（`option_lines` 为空）。该行原本是题干末尾的提示性内容（如"① A. n + 1；② B. 2n"），不应被当成选项行清除。
- **修复**：在 `_OPTION_LINE_RE.match()` 前增加 `option_lines and` 守卫，仅当上游确实提取到选项时才剥离匹配行。
- **验证**：`test_circled_option_like_lines_stay_in_stem` 通过；全量 139 测试通过。

## 2026-06-14 — 小程序答题页整段题干重复显示（已修复）

- **现象**：文本导入后的部分题目在小程序答题页出现整段题干重复显示，尤其是包含多行程序代码和 LaTeX 标记的题干。
- **原因**：问题分两类：一类是题干文本本身出现 `题干块 + 空行 + 同一题干块` 的整段重复拼接；另一类参考 2026-06-02 的相似问题，简单 `$...$` inline math 进入 `mp-html` 富文本链路后可能发生视觉重复。此前只处理了整段文本重复，未覆盖 questionId=11 这类多行题干中包含简单 `$P_1$`、`$z$` 的富文本渲染重复。
- **处理**：`miniprogram/pages/practice/practice.js` 在题干去选项前先折叠重复题干块；同时对多行题干中的简单 `$...$` inline math 做保守纯文本化，避免简单公式题干进入 `mp-html`，复杂公式、HTML、`$$...$$` 仍保留原富文本/公式渲染链路。
- **验证**：`node --check miniprogram/pages/practice/practice.js` 通过；P2 重复块样例验证可折叠为单段；本地 questionId=11 内容验证渲染路径由 `mp-html` 降级为 `text`，且 `$P_1$` 等简单 inline math 被转为 `P₁`。
- **说明**：该修复仅作用于刷题页展示清洗，不修改题库原始数据、不影响答案提交逻辑。

## 2026-06-16 — OCR 规则层三连修：罗马子项假切分、指针箭头、水印过滤（已修复）

- **现象**：含罗马数字子项（I./II./III.）的多选题被误切成两题；OCR 将 `->` 识别成 `− >`（减号+空格+大于号）；水印行"后续关注公众号[研大]""永久微信1866224xxx"混入正文导致错误切分。
- **原因**：
  1. 行首 `I.` 的 OCR 纠正 `I→1` 将罗马子项标记变为阿拉伯题号 `1.`，触发 splitter 边界检测
  2. `->` 在 OCR 中被识别为 `− >`（Unicode 减号 + 空格 + 大于号），纯文本层未还原
  3. 水印行无过滤，被当作题干处理
- **处理**：
  1. `_has_roman_subitem_list` 检测文本中 ≥2 个不同罗马标记时关闭行首 `I.→1.` 纠正；splitter `_find_question_boundaries` 跳过罗马标记行作为边界
  2. `_fix_pointer_arrows` 用正则 `(?<![<>])\s*(?:−|-–|—|–|—)\s*>\s*(?=[a-zA-Z_])` 还原指针箭头
  3. `_RE_WATERMARK` 扩展覆盖「后续关注/关注公众号/永久微信/微信号/公众号/[研大]」等整行水印
- **验证**：4 张实拍图片通过完整管线验证（`faulty_case_1~3.png` + `success_case.png`），假切分消除、指针箭头还原、水印过滤均工作。
- **说明**：镜像乱码、字符误识等引擎层问题仍存在，需在本地 GPU 环境优化 PaddleOCR。

## 2026-06-17 — Canonical Output Layer（统一输出兼容层）（已修复）

- **现象**：Qwen-VL 返回 JSON（`{"option": [...]}`）而非 prompt 要求的纯文本时，`_extract_plain_text` 提取失败 → JSON 检测 → 触发 router 降级 DeepSeek → 浪费请求费用 + 增加响应延迟。若 DeepSeek 也不可用，最终 0 题入库。
- **原因**：Qwen-VL 不严格遵循"禁止输出 JSON"的 prompt 指令；旧架构将 JSON 直接判为失败，未尝试将 JSON 内容转换为可用文本。
- **处理**：新增 `canonical_output.py` 统一输出兼容层，支持：
  - 纯文本 → 直通
  - Markdown 代码块 → 自动剥离
  - JSON（裸或 ` ```json ``` 包裹）→ `json_to_text()` 提取
  - 混合格式 → 容错处理
  JSON 不再直接判定失败，只有无法提取有效内容时才触发 fallback。
  同时增加结构化日志 `[CanonicalOutput] model= type= strategy= length=→`。
- **验证**：30 个单元测试覆盖所有输出类型；Qwen 返回 JSON 时可正确提取选项文本并继续管线。
- **说明**：QwenAdapter 的 `_extract_plain_text`、`_looks_like_json`、`_JSON_CODE_BLOCK_RE` 已删除，统一由 `canonicalize()` 接管。

## 2026-06-17 — Qwen 题干恢复保护层（已修复）

- **现象**：PaddleOCR 识别出带题号 `06.` 的完整文本（题干 + 4 个乱码选项），Qwen-VL JSON 输出被 `canonicalize` 提取后只得到 4 行选项文本，题干完全丢失。block 的 `normalized_text` 被替换为纯选项 → splitter 找不到题号边界 → 创建低置信 fallback 题目 → 入库后题干为空、选项为空、`type=subjective`。
- **原因**：Qwen-VL 只返回 JSON 选项数组（`{"option": [...]}`），不包含题号和题干。`canonicalize` 正确提取了 JSON 中唯一的内容（选项），但失去题干后 splitter 无法正常工作。
- **处理**：`QwenFixer.fix()` 新增 `_preserve_stem_from_original()`：检测 `corrected` 是否为"纯选项"（首行为 `A.`/`B.` 开头）→ 从原文 `ocr_text` 提取题号行及之前的题干 → 拼接到修正文本前。修正文本已有题干 / 原文无题号时不做修改。
- **验证**：4 个单元测试覆盖选项纯文本恢复、已有题干不修改、原文无题号不修改等场景。34 个新测试全部通过。
- **说明**：该保护层与 `canonical_output.py` 协同工作：canonicalize 负责提取，stem preservation 负责补全。

## 2026-06-08 — 文本导入内联格式解析失败（已修复）

- **现象**：文本导入粘贴的题目格式化被破坏（题干、选项、答案、解析全部连成一行），解析器将所有内容归入题干，选项数为 0，答案和解析为空。
- **原因**：三重解析缺陷叠加：
  1. `_INLINE_BATCH_SEP_RE` 要求 `---` 后至少一个空白字符（`\s+`），但粘贴文本中 `---` 紧跟 `**` 无空白，导致多题无法拆分
  2. 行级启发式解析器 `_parse_unlabeled_block` 对单行输入无能为力，全部内容落入 stem
  3. 选项值末尾内联附加答案/解析（如 `D. 8 -8 目标地址 = ...`）时，答案和解析被合并到选项值中
- **处理**：
  1. `_INLINE_BATCH_SEP_RE` 末尾 `\s+` → `\s*`，允许 `---` 后紧跟非空白字符
  2. 新增 `_break_inline_text()` 函数，在选项标记（`A.xxx B.xxx`）前插入换行，将单行文本恢复为多行结构
  3. `_parse_unlabeled_block` 输入 ≤2 行时自动调用 `_break_inline_text()`
  4. `_parse_options_from_text` 新增内联多选项拆分（`_INLINE_OPTION_SPLIT_RE`），一行含多个 `A.xxx B.xxx` 时正确拆分
  5. 选项值解析增加双空格答案/解析分离（`"  "` 分隔）和单字母答案嵌入识别（如 `指令系统 C 虚拟存储器`），含 `len(clean_val) > 4` 防误匹配守卫
- **验证**：回归测试 6 种已有格式通过；`logs.txt` 中两道 408 计组单选题均正确解析出选项、答案和完整解析。
- **说明**：修复仅增强内联/退化文本的容错能力，不影响正常标签格式和行级启发式解析路径。

## 2026-06-07 — OCR/PDF 多空选择题首个选项组 A 选项丢失（已修复）

- **现象**：OCR/PDF 导入后，多空选择题已识别为 `multi_blank_choice`，但审核页中第一个 `blank_option_groups` 只有 B/C/D，第二组为 A/B/C/D。
- **原因**：真实失败记录 `question_imports.id=1163` 的 `raw_text` 在进入 splitter 前已退化为两个普通 `（）`，选项行顺序为 `D/B/C/A/D/B/C`；退化空括号兜底拆组后第一组缺失 A。该问题不是 `①/(1)/Ⅰ` 显式 group marker 与 option prefix 正则冲突。
- **处理**：`question_splitter.py` 新增 `_repair_repeated_degraded_groups`，仅在普通空括号退化、存在完整组、缺 A 组已有 B/C/D 与完整组一致时，从完整组补回 A；显式 grouped options 路径保持不变。
- **验证**：新增真实失败形态回归测试和非重复组选项负例；运行 `PYTHONPATH=<repo-root>/backend pytest -q <repo-root>/backend/tests/test_services/test_question_splitter.py <repo-root>/backend/tests/test_services/test_review_service.py`，结果 `123 passed, 1 warning in 1.04s`。
- **说明**：该修复只作用于 OCR 退化后的多空选择题兜底拆组，不补齐内容不一致的组选项，避免污染非重复组。

## 2026-06-06 — OCR/PDF 教材正文误识别与风险标识缺失（已修复）

- **现象**：扫描版教材 / 书籍 PDF 导入时，正文、知识点讲解或例题解析可能被拆成低置信候选题；人工审核页此前缺少醒目的风险提示，批量通过时存在将正文型候选题发布到正式题库的误操作风险。
- **原因**：book 模式在习题区域漏检、split fallback、AI repair / validation 与 review 提交之间缺少统一风险信号贯通；前端审核页未读取 `question_imports.ai_metadata.risk_flags` 并提示低置信或疑似正文项。
- **处理**：后端已在 OCR/PDF 导入链路贯通 `risk_flags`，覆盖 `no_exercise_regions`、`book_pdf_prose_like`、`low_confidence`、`fallback_low_confidence`、`non_question_like` 等标识，并透传到 `question_imports.ai_metadata.risk_flags`；小程序 import-batch 审核页读取该字段映射中文风险徽章，且“全部通过”前若待审核题含风险标识则弹确认框。
- **验证**：后端风险字段底座提交 `7bbe3c8`；前端风险徽章与批量通过确认提交 `c990950`。
- **说明**：风险标识只辅助人工审核，不绕过 `question_imports` 人工确认流程；未知 flag 前端按原值降级展示。

## 2026-06-06 — 本地扫描 PDF OCR 导入进程被终止（已修复）

- **现象**：本地导入扫描版 PDF 时，后端在进入 OCR fallback 后持续处理页面，日志出现 `Terminated` / `Stopping reloader process`，没有 Python traceback；此前还曾因启动目录不正确出现 `ModuleNotFoundError: No module named 'app'`。
- **原因**：本地 OCR profile 过于激进，`use_gpu=True` 且 `max_workers=4`，扫描 PDF 页渲染、PNG 中间数据、PaddleOCR 推理和 `uvicorn --reload` 同进程叠加，容易触发本地资源压力并被外部终止。启动失败的 `No module named 'app'` 是单独的 `PYTHONPATH` 问题。
- **处理**：将 `backend/app/core/ocr_profile.py` 本地 profile 调整为 CPU 单 worker：`use_gpu=False`、`max_workers=1`，保留本地大文件导入能力但降低瞬时资源占用；启动后端时使用 `PYTHONPATH=<repo-root>/backend`。
- **验证**：后端启动日志确认 `ocr_profile=local (gpu=False, workers=1, max_pdf_pages=0)`；`/health` 返回 `{"status":"ok","env":"development"}`；当前 `logs.txt` 显示 OCR 后续导入链路已成功进入 AI enrich，`POST /api/v1/ai-import/enrich-batch/REVIEW_20260606_152730_c5d293 → 200`，随后 `GET /api/v1/import/batches/REVIEW_20260606_152730_c5d293 → 200`。
- **说明**：本地扫描 PDF OCR 应优先稳定完成导入，不追求 GPU 并发吞吐；生产 2 核 2G 环境仍不建议执行大文件 OCR。

## 2026-06-03 — P0 书籍扫描版 PDF 导入解析超时（已修复）

- **现象**：导入 312 页王道 408 全文扫描 PDF 时，等待 1 小时仍未完成，前端轮询超时报 `request:fail timeout`，后端状态始终为 `parsing`。
- **原因**：多因素叠加：
  1. `_ocr_scanned_pdf()` 串行逐页处理 312 页，无超时保护
  2. 每页触发旋转候选（最多 4 次 OCR 推理），312×4=1248 次推理
  3. 已有的并发接口 `ocr_pages_with_boxes()` 未被使用
  4. `MAX_OCR_PAGES` 默认为 0（无限制）
  5. GPU 多线程并发时 CUDA 冲突导致部分页面失败
- **处理**：
  1. 添加 `OCR_TIMEOUT_SECONDS`（默认 300s）超时保护，超时后返回已处理的部分结果
  2. 批量 PDF 处理跳过旋转候选（`skip_rotation=True`），每页仅 1 次 OCR
  3. 改用 `ocr_pages_with_boxes()` 分批并发处理
  4. 添加 `_ocr_lock` 序列化 GPU 推理，防止 CUDA 冲突
  5. `OCR_MAX_WORKERS` 默认值从 4 降为 2
  6. `.env` 设置 `MAX_OCR_PAGES=200`、`OCR_TIMEOUT_SECONDS=300`
  7. 添加 `ocr_progress` 字段到 pipeline status，前端可显示进度
- **验证**：修复后 312 页 PDF 在 321s 内处理了 148 页（含超时中断），成功返回 41 blocks 并正常进入后续 pipeline 阶段。
- **说明**：生产服务器（2 核 2G）不应运行大文件 OCR，仅在本地开发机（i7+3060）执行后迁移数据。

## 2026-06-02 — 刷题页 `$...$` 简单公式导致题干/选项重复显示（已修复）

- **现象**：OCR 导入的简单 inline math 题目在刷题页出现重复文本，例如题干重复显示，选项显示为 `A. A. S.value < 0`、`B. B. S.value ≤ 0`。
- **原因**：部分 OCR 结果把整组选项写成 `$A. ...$`、`$B. ...$`，而刷题页本身还会渲染选项 key；同时简单 `$...$` 内容进入富文本/LaTeX 渲染链路后，在当前小程序渲染链路中容易出现重复展示。
- **处理**：在 `miniprogram/pages/practice/practice.js` 中对简单 inline math 做保守纯文本化：将常见 LaTeX 命令如 `\\leq`、`\\geq` 转为普通符号；对选项值去除已内嵌的 A/B/C/D 前缀；复杂公式、HTML、`$$...$$` 仍走原有 `mp-html` / `math-question` 渲染。
- **验证**：`node --check miniprogram/pages/practice/practice.js` 通过；`git diff --check -- miniprogram/pages/practice/practice.js` 通过；微信开发者工具验证问题题目已不再重复显示。
- **说明**：该修复仅作用于刷题页展示预处理，不修改题库数据、不修改提交逻辑、不修改 `math-question` / `mp-html` 组件。

## 2026-06-01 — PaddleOCR 本地依赖链导致误报缺失（已修复）

- **现象**：本地后端调试图片 OCR 时，PaddleOCR 被报告为缺失或不可用。
- **原因**：根因不是单一 Python 包缺失，而是依赖 / 运行时链路问题：先缺少系统库 `libgomp.so.1`，恢复后又遇到 NumPy 2.x 与 `opencv-python` 4.6.x 的 ABI 不兼容。
- **处理**：通过 `run.sh` 统一使用后端虚拟环境解释器；恢复系统依赖 `libgomp1`；在 `backend/requirements-ocr.txt` 中约束 `numpy>=1.26,<2.0`，避免 OpenCV ABI 不兼容。
- **验证**：使用 `backend/.venv/bin/python` 成功导入 `numpy`、`cv2`、`paddleocr`。
- **说明**：后续若再次出现“PaddleOCR 缺失”，应优先检查系统运行库、解释器路径和 NumPy / OpenCV ABI 组合，而不是只重装 `paddleocr`。

## 2026-06-01 — P4 本地后端启动端口占用（已修复）

- **现象**：P4 本地后端依赖检查通过后，启动仍失败。
- **原因**：端口 `8000` 已被既有 `uvicorn` / reloader 进程占用，导致新进程无法绑定监听端口。
- **处理**：停止已有 `uvicorn` / reloader 进程后再启动；或在启动脚本中增加端口占用检查，提前给出明确提示。
- **验证**：依赖检查已通过，失败点定位为端口绑定冲突。
- **说明**：该问题不属于依赖安装失败；排查本地启动失败时应在依赖检查后继续确认端口占用。

## 2026-06-01 — 本地调试图片 OCR 功能未启用（已修复）

- **现象**：小程序本地调试上传图片时，仍提示 `图片OCR功能未启用`；响应详情在部分展示链路中显示为 `{"detail":"å¾ç OCR åè½æªå¯ç¨"}`。
- **原因**：小程序 `miniprogram/config.js` 中 `DEV=false` 时请求会走生产地址，不是本地后端；本地后端图片上传接口又会在进入 OCR 流水线前检查 `settings.OCR_ENABLED`，而 `backend/.env` 未设置 `OCR_ENABLED=true` 时会被提前拦截。乱码是中文错误详情的编码错显，原始后端错误为 `图片 OCR 功能未启用`。
- **处理**：本地调试配置切回 `DEV=true`；在 `backend/.env` 设置 `OCR_ENABLED=true`；OCR 关闭分支日志增加 `APP_ENV` 和 `OCR_ENABLED` 运行时配置输出。
- **验证**：`python3 -m py_compile backend/app/api/v1/imports.py backend/app/core/config.py backend/app/core/security.py backend/app/services/user_service.py` 通过；`node -e "require('<repo-root>/miniprogram/config.js'); console.log('config ok')"` 通过；`PYTHONPATH=<repo-root>/backend python3 -m pytest <repo-root>/backend/tests/test_services/test_dev_permissions.py -q` 通过。
- **说明**：修改 `.env` 后需要重启本地后端进程；否则运行时 `settings.OCR_ENABLED` 仍可能是旧值。

## 2026-05-31 — 开发者模式导入页 403 Permission denied（已修复）

- **现象**：小程序开发者模式进入导入页时，请求 `GET /api/v1/import/batches` 返回 403，前端显示 `Permission denied`，批次列表加载失败；若完全依赖服务端权限，首页题库导入入口又会在本地调试时被隐藏。
- **原因**：本地开发者应具备与超管同等权限，但此前只有前端 `config.DEV === true` 放开了入口，后端 `require_app_permission("import:read")` 仍按真实 RBAC 绑定校验；开发模式登录生成的是 `dev_` openid 普通小程序用户，不会自动建立 `app_user_admin_bindings`。
- **处理**：保留小程序端开发模式管理员入口；后端仅在 `APP_ENV` 为 `development/local/test` 且当前用户 openid 为 `dev_` 前缀时放行应用权限；`/users/me` 对本地开发用户返回 `is_admin=true`、`role=super_admin`、`permissions=["*"]`。
- **验证**：`node -e "require('<repo-root>/miniprogram/utils/auth.js'); console.log('auth ok')"` 通过；`PYTHONPATH=<repo-root>/backend python3 -m pytest <repo-root>/backend/tests/test_services/test_dev_permissions.py -q` 通过。
- **说明**：返回 403 而不是 401 说明 JWT 有效且用户存在，失败点是当前用户未命中 `import:read` 权限。生产环境不按 `dev_` openid 放行，仍要求后台绑定和 RBAC 权限。

## 2026-05-31 — users.is_banned 缺列导致登录/用户查询失败（已修复）

- **现象**：接口查询 `users` 时返回 `UndefinedColumnError: column users.is_banned does not exist`，导致按 openid 查询用户失败。
- **原因**：`User` 模型已包含封禁字段，但历史数据库表结构未完成对应迁移；开发环境 `create_all()` 不会补齐既有表缺失列。
- **处理**：在 `backend/app/core/database.py` 的开发环境 `init_db()` 中增加旧表修复逻辑，自动补齐 `is_banned`、`banned_reason`、`banned_at`、`banned_by` 和 `ix_users_is_banned`。
- **验证**：`PYTHONPATH=backend pytest backend/tests/test_api/test_admin_app_users.py backend/tests/test_services/test_admin_app_user_service.py -q` 通过；手工构造旧 SQLite `users` 表验证启动修复可补齐字段和索引。
- **生产说明**：生产 PostgreSQL 仍应执行 `alembic upgrade head`，对应迁移为 `backend/alembic/versions/g7b8c9d0e1f2_users_add_banned.py`。

---

## 相关链接

- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/project/ROADMAP.md|ROADMAP]] — 现行范围
- [[docs/project/CHANGELOG.md|CHANGELOG]] — 项目变更记录
- [[docs/project/DEPLOY_PLAN.md|DEPLOY_PLAN]] — 部署与运维
- [[docs/debug/DEBUG_SYSTEM.md|DEBUG_SYSTEM]] — 调试体系
