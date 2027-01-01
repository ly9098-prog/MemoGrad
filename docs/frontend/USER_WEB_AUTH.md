# 用户 Web 认证入口

> 更新时间：2027-01-01
> 当前实现（2026-12-29 源码核对，2026-12-30 增补知识点练习页、首次设置密码与登录衔接，2026-12-31 优化交互与刷新，2027-01-01 增补今日复习工作区）：
> - 用户 Web 侧栏将“刷题”和“知识点练习”收拢到“练习”分组；`/practice/knowledge` 保留知识地图目录、随机练习与交卷后统计刷新，见 [知识点练习页](#2026-12-31-知识点练习页practiceknowledge)。
> - 用户 Web 新增 `/mistakes/review` 今日复习工作区，统一承接首页今日复习与错题本“到期复习”入口，见 [今日复习工作区](#2027-01-01-今日复习工作区mistakesreview)。
> - 2026-12-30 普通用户首次设置密码改为只输入新密码并完成滑块确认；后端静默生成稳定随机登录名。重新登录页通过同源一次性 `sessionStorage` 消费并预填后端返回的最终登录标识（优先已验证邮箱，否则生成别名），不写入 URL、不使用 `localStorage`，无该状态时安全回退。普通用户密码策略统一为至少 8 个 Unicode 码点、至多 72 个 UTF-8 字节，允许空格和中文，不再强制大小写/数字组合；Admin 密码策略保持独立。
> - 根路径按请求 `Host` 分流（`admin-frontend/src/app/page.tsx:8-17`）：Admin Host 进入 `/dashboard`，其他 Host 进入 `/welcome`。`/welcome` 为 Three.js + Theatre.js 四幕产品官网，未登录访客仍可通过页面入口进入用户登录/注册流程。
> - 用户 `/account/login` 当前包含账号密码、邮箱验证码、注册、GitHub，以及由 `/auth/wechat/capabilities` 能力接口条件启用的微信 Web 登录；管理员 `/login` 支持用户名密码、已验证邮箱验证码与 `/forgot-password` 找回密码。
> - 微信 Web OAuth 与“微信小程序账号关联”是两条独立能力。前者由 `useWechatWebEnabled` 读取服务端能力开关；后者位于 `/account/settings` 的“微信小程序账号”，能力开启时完成滑块验证生成一次性关联码，并在小程序显式确认后统一学习账号（以小程序账号为主合并，解绑不拆分记录），实现见 `admin-frontend/src/components/profile/user-mini-binding.tsx:37-68`。
> - 能力开关与部署状态分开表述：源码已有路径不等于当前环境已启用；Web 微信 OAuth、用户/管理员小程序关联分别受对应服务端开关控制。相关实现与验收边界见 [Web 微信授权与 UnionID 关联](../auth/wechat-web-unionid_2026-11-28.md)、[用户小程序账号关联](../auth/user-mini-binding_2026-11-29.md)。
>
> **历史记录**：以下 2026-11-20 至 2026-11-27 的日期段落按原文保留；其中“根路径均进入 `/dashboard`”“微信 Web 绑定待定/无绑定接口或账号合并”等只代表当时状态，当前行为以上述核对及后续实现记录为准。
>
> **2026-11-20 历史状态：** 15:48:18 已部署至 `https://xzshub.top`；四域 11/11、生产浏览器登录入口通过。真实 GitHub 成功授权与邮箱验码仍待本人账号验收。最新证据见 [生产发布记录](../auth/AUTH_DOMAIN_PRODUCTION_2026-11-20.md)。
>
> **2026-11-21 历史状态：** 生产用户 Web 与 Admin 已于 21:40:47 切换同一 `admin-frontend/` 工程，21:56:24 补充跨域登录入口；域名、认证域及 host-only Cookie 继续隔离。用户随后明确否定“小程序确认绑定”方案：当时约定小程序仅微信一键登录，全部身份管理在 Web，微信 Web 绑定方式待定。相关旧绑定实现和旧 `web-frontend/` 已从本地源码移除；该纠正尚未发布的说法属于当日状态，后续能力见文首。详见 [多身份认证与四域入口](../auth/multi-identity-auth.md)。
>
> **2026-11-24 历史状态：** 统一工程的 `/` 均进入 `/dashboard`，页面根据认证身份呈现管理工作台或用户工作台预留内容；后期 `/welcome` 已替换用户根路径，见文首。`/workbench` 已删除且两域均返回 404。未登录时，已配置的 Admin／用户站点分别进入 `/login`／`/account/login`；未配置或共用主机时，`/dashboard` 保留管理员登录入口。认证域和 Cookie 隔离保持既有实现。发布提交 `f8d46d9b`，生产隔离 fixture 验证通过。

## 页面定位

### 2026-12-30 首次设置密码与重新登录衔接

- 账号安全页的“登录密码”在未设置时仅展示“设置密码”弹窗：只输入一次新密码并完成滑块确认，不显示“登录账号”输入框，不提前说明或确认生成登录名，也不发送手动 `username`；设置后仍按现有安全语义撤销 refresh 会话、更新 `user_nbf` 并跳转登录页。已有 GitHub/邮箱/微信登录方式继续可用。
- 后端首次设置成功后在原响应字段 `status`、`reauthentication_required` 之外返回 `login_account`、`login_account_type`（`email`/`username`）和 `email_verified`。当前用户有已验证邮箱时优先返回规范化邮箱；没有可用邮箱时返回生成的 `mg-...` 登录名或旧客户端提交的规范化用户名。未验证邮箱不会返回为该标识，也不能用于密码登录。
- 前端仅在首次设置成功后写入同源 `sessionStorage` 键 `user_password_changed_login`（内容为后端返回的最终登录标识），随后跳转 `/account/login?password_changed=1`。登录页挂载时立即读取并删除该键，将账号输入框预填为对应邮箱或登录名并切回账号密码模式；不会把账号/邮箱放入 URL 或 `localStorage`。若键不存在或存储不可用，则保持空账号并正常展示现有“登录密码已更新，请使用新密码重新登录。”提示。
- 账号安全页继续展示密码身份的“登录账号：”及其生成别名；重新登录后无需记忆未展示的登录名。
- 普通用户密码基础规则为至少 8 个 Unicode 码点、至多 72 个 UTF-8 字节；允许空格、中文和其他 Unicode 字符与粘贴，不要求大写、小写、数字或特殊字符组合。超过 72 字节显式拒绝、不静默截断；登录接口只按 bcrypt 72 字节上限校验，继续接受既有短密码或历史密码。Admin 登录/改密/找回密码仍使用独立的 12 位且含大小写字母和数字策略。

### 2026-11-21 实现记录（历史；当前能力见文首）

- 用户 `/account/login` 与管理员 `/login` 均位于 `admin-frontend/`，直接复用从管理员页面提取的 `LoginCard` 组件和同一 CSS module。共同的 `.stage` 最大宽度为 430px；输入外壳、输入文字、自动填充、按钮与响应式间距同源。
- 用户登录保留账号密码、邮箱验证码和 GitHub；用户页底部不再显示管理员登录链接。管理员登录仍保留自己的独立身份域及已有入口。
- 邮箱为空时发送按钮禁用；禁用态使用 `not-allowed` 光标，实际请求有独立 loading 状态。邮箱格式继续由原生 email 输入校验。
- 未同意协议时通过现有 Radix Dialog 展示卡片式提示，关闭后聚焦协议勾选；提示不插入登录卡片、不改变卡片高度，未同意前不提交登录或注册。
- 用户滑块验证改为独立单层弹窗，桌面最大宽度 480px；验证码组件按容器宽度重新计算图片、拼图与坐标映射，移动端自适应，不将桌面像素位移直接传给后端。保留键盘验证、重试和取消。
- 2026-11-26：验证码交互换成官方 `go-captcha-react` 的 Slide 组件（后端按 go-captcha v2 slide 协议生成与校验，见 [登录滑块审查记录](../auth/LOGIN_SLIDER_IP_LOCK_2026-11-20.md)）；图片与坐标仍按容器宽度缩放，键盘验证、重试和取消保留。
- 2026-11-26（后续）：滑块弹窗改为纯白商业风格（344px 白卡、浅灰滑轨 + 白方滑块），移除键盘验证入口与面板；失败提示改为滑轨内联状态（验证失败/已刷新/频率/网络，红色 tone，手柄复位），加载失败改为图片区「点击重试」，不再显示独立错误块。前端键盘回退暂不可用。
- 2026-11-26（提示样式）：登录页右上角 `AuthToast` 改为 Apple 风格白灰玻璃拟态：`#f5f5f7` 78% 底色 + `saturate(180%) blur(20px)` 背景模糊、1px 半透明白描边与顶部内高光、16px 圆角、`#1d1d1f` 正文；图标去掉彩色底片，info/success/danger 仅以中性/绿/红图标区分；入场改为自上落下 + 轻微缩放，保留关闭按钮与 reduced-motion 降级。
- 2026-11-26 安全修复：`SliderCaptcha` 必传 `purpose`（`login`/`register`/`activate`/`recover`）与 `email`，start 请求携带 `{purpose, email}`，票据与挑战按域、用途、邮箱、IP 绑定；滑块弹窗打开期间邮箱输入保持禁用。`/forgot-password` 管理员密码恢复首次发送与重发都先完成滑块；注册起始接口按 IP 限流，用户名/邮箱冲突只在验证码校验通过后才返回统一 409，起始接口不再用于枚举。
- 登录协议与验证码弹窗使用登录页专用的深色模糊遮罩，背景登录卡片被完整压暗，不再透出可读控件；弹窗打开不改变登录卡片高度。
- `/account` 新增个人资料表单：昵称编辑/重置、Unicode 码点长度校验；头像选择、预览、保存和取消；上传失败保留待保存图片与草稿；同一会话内离页时完成的保存仍同步用户缓存，换账号或退出后不写回旧资料。
- `/account` 只承载头像、昵称、邮箱安全入口和登录身份，不再重复放置题库与知识图谱学习入口；这些入口继续由主导航承载。
- 登录页移除装饰性英文眉题；主按钮和 GitHub 动作使用独立的 loading 文案；登录失败在表单内显示可关闭的错误卡片，按登录方式区分“账号或密码”和“验证码”提示，不再使用底部通栏。
- 复用现有用户域 `GET/PUT /api/v1/users/me` 和 `POST /api/v1/users/me/avatar`，不新增重复接口。昵称最多 64 字符；头像前端限制 JPG/PNG/WebP、5MB，服务端继续执行图片真实性、尺寸、标准化、持久化和回滚校验。邮箱修改跳转现有安全设置，不随普通资料表单提交。
- 参考若依 `RuoYi-Vue v3.8.9` 的 [userInfo.vue](https://github.com/yangzongzhuan/RuoYi-Vue/blob/v3.8.9/ruoyi-ui/src/views/system/user/profile/userInfo.vue) 和 [userAvatar.vue](https://github.com/yangzongzhuan/RuoYi-Vue/blob/v3.8.9/ruoyi-ui/src/views/system/user/profile/userAvatar.vue)，沿用资料编辑、独立头像预览/上传、成功刷新资料的交互；不复制本项目不存在的手机号、性别等字段。

本节为本地实现；本轮没有发布生产。前端 typecheck/Lint/192 files 2250 tests/build 均通过；后端资料与头像 29 项、隔离 SQLite HTTP 9 项通过；浏览器三档视口 15 个状态无溢出、无 pageerror。浏览器 API 使用模拟响应，实际 HTTP 使用隔离认证依赖与内存头像存储；不计为生产账号或真实邮箱/验证码验收。证据保存在 `/tmp/memograd-web-account-20261121`。下文保留旧独立工程的历史设计与验收，不作为当前页面规范。

## 2026-11-20 初始登录页设计与验证（历史）

以下保留 2026-11-20 初始用户登录页设计、参考和验收记录；当前登录页已增加注册、微信条件入口与双模式布局，结构和行为以文首与 `admin-frontend/src/app/(auth)/account/login/page.tsx` 为准。

用户 Web 未登录页复用现有 Admin 登录的深色蓝灰背景、玻璃卡片、输入框和反馈语言，但按长期使用场景保持单列极简结构：

1. 页顶只保留 `MemoGrad` 文字标识。
2. 卡片不放小程序 logo、副标题、功能介绍、模式标签或常驻安全说明。
3. GitHub 是首个全宽登录动作；分隔线后是邮箱验证码表单。
4. 协议勾选是登录与首次注册的共同必要控件。
5. 错误仅在实际发生时以内联文本出现，不占用常态空间。

邮箱验证码发送后，页面在同一位置切换为验证码输入、5 分钟提示、更换邮箱和重发倒计时；标题变为“验证邮箱”，收起 GitHub 与分隔线，聚焦当前步骤，不新增弹窗或第二层卡片。

## 参考与选用

- [Vercel Login](https://vercel.com/login)：单列标题、邮箱动作、全宽身份服务按钮、底部协议链接。
- [Supabase Sign in](https://supabase.com/dashboard/sign-in)：全宽 `Continue with GitHub`、`or` 分隔线、邮箱表单与协议文案。
- [Cal.com Login](https://app.cal.com/auth/login)：身份动作与邮箱处于同一认证序列，控件尺度一致；[项目源码](https://github.com/calcom/cal.com)。第二轮实读页面后保留本项目现有单列结构。
- [GitHub Logo Brand Toolkit](https://brand.github.com/foundations/logo)：旧独立用户站点曾使用官方 Invertocat 静态 SVG，资源已随旧工程退役并保存在源码归档。当前统一工程的用户登录页使用现有 Lucide `GitBranch`，不再声明存在旧站同名静态资源。

页面借用信息层级和标准动作顺序，不复用第三方视觉资产、组件库或品牌元素。

## 实现边界

- 不新增图标或 UI 依赖；`lucide-react` 继续只用于页面已有的通用状态图标。
- 用户与 Admin 共用 `admin-frontend/` 工程、视觉语言和交互习惯，但认证状态、JWT、Cookie 和身份域继续隔离。
- 登录页不展示 GitHub 稳定 ID、会话隔离、OTP 摘要等实现细节；这些事实保留在认证与隐私文档。
- 移动端保持单列，320px 宽度不得出现横向滚动。

## 本地验证

- `npm run typecheck`、`npm run lint`、`npm run test`、`npm run build` 通过。
- Impeccable detector 返回空数组。
- Playwright 检查 1280×720、390×844、320×568；320px 下普通和错误状态均为 `scrollWidth=clientWidth=320`。
- 官方 GitHub SVG 在浏览器中成功加载；未勾选协议时 GitHub 动作显示内联错误。

前三轮仅完成本地验证；2026-11-20 已实际部署生产四域 Nginx／用户 Web，四域检查 11/11、真实浏览器用户登录／Admin 密码及邮箱共 6 个状态通过。真实 GitHub 授权、邮箱验码和微信平台／真机仍待验收；本地模拟结果不计为真实账号成功登录。

2026-11-20 历史审查与优化：验证码自动聚焦、发送期间禁用、共享倒计时、协议新标签页、refresh 单次重试和退出竞态保护已完成；5 项 Vitest 与完整构建通过。账号长昵称限制两行并保留完整 title。当时新增的小程序绑定入口已按 2026-11-21 用户纠正移除，不属于现行能力。历史结果见 [审查与优化记录](../auth/AUTH_DOMAIN_REVIEW_2026-11-20.md)。

2026-11-20 第二轮：GitHub/邮箱主控件统一 48px，保留官方 GitHub SVG 与蓝灰登录表面；输入焦点、选区和提示反馈回归同一配色。更换邮箱表单移到已连接身份之后，未安全验证时主按钮显示“先验证当前邮箱”并复用既有流程；展开与收码自动定位输入，一次性凭证提交后立即清除本地验证状态。最终 `npm run check`（5 项 Vitest）、Impeccable 空结果和三档共 9 个浏览器状态通过，API 使用模拟响应。详见 [第二轮记录及证据](../auth/AUTH_DOMAIN_ROUND2_2026-11-20.md)。

2026-11-20 第三轮：先实读 Supabase、Cal.com、shadcn OTP 与 WAI 表单反馈，保持原有极简蓝灰登录和浅色工作台。协议、邮箱与验证码错误分别关联控件，服务失败不误标邮箱；“更换”邮箱后返回输入焦点并保留地址。安全验证完成后返回待换邮箱，长昵称与用户 ID 分行，反馈长邮箱正常换行；320px 成功提示从首次 498px 溢出修复为 320px。最终 `npm run check`（5 项 Vitest）、Impeccable `[]` 与 1280/768/390/320px 共 13 个浏览器状态通过，无 pageerror，API 为模拟响应。所测按钮和非 checkbox 输入高度至少 44px；真实第三方和生产登录仍待验收。详见 [第三轮记录及证据](../auth/AUTH_DOMAIN_ROUND3_2026-11-20.md)。

## 生产发布补充（2026-11-20，历史）

用户根路径未登录时直接呈现同一登录组件，`/login` 也可访问；管理端独立位于 `https://admin.xzshub.top`，www 301 到用户主域。生产 1280px／390px 登录与 Admin 两种登录方式共 6 个状态无横向溢出、无 pageerror；截图等待入场动画结束。

本次 clean Docker 构建发现锁文件嵌套 picomatch 解析不一致，已单独修正并提交 `b1b9d12b`，没有改变直接依赖或放宽 `npm ci`。本地 clean install 与完整 check、生产构建通过。

真实 GitHub 发起、PKCE、浏览器 state Cookie 和取消回调通过，最终现网 token 无效 code 探针返回预期拒绝，authorize 为 302 到 GitHub 登录页；真实账号成功回调仍待验收。真实 SMTP 及生产邮箱 start 200 通过，收件箱和验码登录仍待验收。微信账号如何进入统一 Web 身份管理尚待确定；不再指引用户在小程序绑定邮箱，也不因首次 GitHub 登录自动合并旧账号。


## 2026-11-23 用户端公式预览与账号绑定修复（2026-11-24 已发布，历史状态）

> 本段保留 2026-11-23 当时状态；其后 2026-11-28/29 已增加 Web 微信 OAuth 能力开关与 Web/小程序显式账号关联，“微信绑定待定/无实际账号合并”不再代表当前实现，详见文首链接。

- 主导航增加 `/dashboard` 工作台、`/practice` 刷题、`/mistakes` 错题本；当时用户内容共用占位组件，保留用户指定的“用户端相关功能敬请期待，完整功能使用暂时移步小程序端”文案（2026-11-27 已由下述 Web 学习端页面替换）。工作台与管理端复用同一地址和页面入口，普通用户不请求管理端运营数据；不再提供 `/workbench` 页面。
- 普通用户可进入 `/formulas`，复用现有目录、列表、数学排版和预览；读取 `/api/v1/formulas/catalog`、`/api/v1/formulas`、`/api/v1/formulas/{id}` 的已发布投影，不扩展 Admin 接口白名单。用户路由校验禁止公式新建、分类管理与编辑路径。
- 公开目录的 `available_count` 适配为现有目录计数；学科、章节、分组分别使用公共接口支持的过滤参数；管理状态和图像生成状态不转发。
- 绑定邮箱、GitHub 开始请求允许现有客户端续期；GitHub 成功回到账号设置后主动以新 Cookie 刷新用户会话和身份列表。取消、冲突与验证失败返回账号设置页显示反馈；一次性 step-up 凭证不因失败自动重放。
- 个人资料的邮箱入口直接展开绑定/更换表单。表单支持焦点、验证码重发倒计时、目标邮箱提示与就地错误；更换邮箱复用安全验证和现有 change 接口，重发使用上一 challenge 而非已消费的 step-up token，更换后要求重新登录。
- 未连接微信的用户看到“绑定微信账号 · 敬请期待”静态占位；无微信绑定接口、挑战、二维码或实际账号合并功能。
- OAuth 参考：[GitHub 官方授权流程](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)。真实 GitHub 授权和收件箱验码尚需真实账号验收；本地验证使用临时数据库与隔离 API fixture。相关后端错误回跳和前端流程已随 `f8d46d9b` 发布生产。

<a id="2027-01-01-今日复习工作区mistakesreview"></a>

## 2027-01-01 今日复习工作区（/mistakes/review）

- 路由与入口：页面为 `admin-frontend/src/app/(admin)/mistakes/review/page.tsx`，交互集中在 `admin-frontend/src/components/learner/mistakes/review-workspace.tsx`，逐题反馈与变式入口在 `review-feedback.tsx`。首页今日复习卡以 `?autostart=1` 进入并自动领取首批；错题本“到期复习”按所选每组题数跳转 `?batch_size=`（10/20/30，选“全部”按后端单组上限 40）；普通错题重练仍走 `/practice`，不得借 `/practice/batch-submit` 代替复习提交。管理员会话（`accessMode !== "user"`）显示“今日复习”引导占位，不请求用户复习接口。
- URL 与题量：`batch_size` 取 5/10/20/30/40，默认 10，越界值夹到该区间，页面内也可切换每组题数；`autostart=1` 仅在概览仍有剩余题时自动领取，且只执行一次。
- 数据与契约（复用现有 `/api/v1`，无新增 API、表结构或迁移）：`GET /review/today/overview`、`POST /review/today/next-batch`（`batch_size`）、`POST /review/grade-batch`、`GET /review/today/result`、`POST /review/{schedule_id}/master`/`unmaster`、`GET /review/questions/{question_id}/variants`。字段与排序口径见 [错题与复习 API](../backend/api/03-wrong-review.md) 与 [复习算法](../architecture/REVIEW_ALGORITHM.md)。
- 概览：展示剩余题量、今日进度（已完成/到期）、预计分钟、今日到期、已逾期、剩余批次与“建议先做”；软预算提示为“今日建议先做 X 道，其余 Y 道可以继续领取，不会硬截断”；目标考期已过时提示预算已回退为每日 40 道软建议，考期提示按 `exam_phase`、`days_to_exam`、`plan_target_date` 展示；剩余为 0 时开始按钮禁用并提供“去练习新题”。
- 作答与草稿：逐题作答，答案与当前题按“用户 + `group_id`”写入 `localStorage`，同组重新领取或刷新后恢复，提交成功后清除；草稿读写失败（隐私模式、配额）不阻断流程。
- 提交与幂等：只提交已作答题，未答题留在待复习队列；至少作答一题才可提交。每份提交带逐题 `request_id`，网络失败保留同一份 payload 重试，不重复计时；400/409 或逐题 `refresh_required` 视为任务状态已变化，锁定作答并提示刷新后重新领取最新概览与题目，已成功题目不重复计入；`grade-batch` 超时为 120 秒。
- 反馈与后续：逐题展示结果、下次复习时间与解析；同知识点变式可用时以单题随机练习打开 `/practice`（`question_ids`、`autostart=1`，回跳 `/mistakes/review`）。可对题目标记掌握（从当前批次移除并刷新概览，提示可撤销）或撤销掌握；撤销时若排期已移出复习计划（`active=false`）则提示无法撤销。提交后失效 `wrong-questions`、`wrong-stats`、`wrong-task-flow`、`review-today` 缓存；“继续”时重新获取概览，仍有剩余则领取下一组，否则展示 `/review/today/result` 今日结果。
- 边界：页面只是 `/review/today/*` 契约的 Web 外壳，复习排序、今日软预算、版本化间隔（新错题 `retention_v2`、存量 `sm2_v1`）、考期分散与并发锁均以后端为准；`v5.6.6`（`f2029feca`，Deploy `53075717209`）的部署验收未包含本页逐功能生产验收，真实复习流程仍待生产账号验证。

<a id="2026-12-30-知识点练习页practiceknowledge"></a>
<a id="2026-12-31-知识点练习页practiceknowledge"></a>

## 2026-12-31 知识点练习页（/practice/knowledge）

- 路由与入口：`admin-frontend/src/app/(admin)/practice/knowledge/page.tsx`；用户端侧栏“练习”父级下展示二级入口“刷题”（`/practice`）与“知识点练习”（`/practice/knowledge`），保留现有路由、选中态和用户模式可见性。父级沿用现有侧栏的点击/悬停展开、键盘操作、移动端抽屉和筛选搜索行为；管理员会话（`accessMode !== "user"`）显示引导占位，不请求用户知识地图接口。实现集中在 `admin-frontend/src/components/learner/knowledge-practice/` 与 `admin-frontend/src/lib/learner/knowledge-practice.ts`，未新增后端 API、表结构、迁移或运行时依赖。
- 数据源：`GET /api/v1/knowledge-map/overview`（`scope_ready`、`subjects[].trainable_question_count` 等科目汇总）与 `GET /api/v1/knowledge-map/subjects/{subject_id}`（有序扁平 `nodes`、`subtree_trainable_question_count`、direct `attempt_count` / `correct_count` / `wrong_count`、additive `subtree_attempt_count` / `subtree_correct_count` / `subtree_wrong_count` 与 `subtree_coverage_ratio`）。列表行优先读取 `subtree_*`，选中父范围时直接读取该节点 `subtree_*`，不再累加所有后代，整科目继续读取 overview 的 subject summary；旧后端缺少 `subtree_*` 时回退 direct 统计，缺失值保持未知，不写成 0。`subtree_*` 表示知识点观测次数，不按题目去重。科目直接使用 overview 返回的用户 scope 4 个核心科目，不再与 `/practice/subjects?available_only=true` 取交集；默认选中首个有可练题量的科目，显式 `subject_id` 必须精确匹配，且拒绝与请求科目不一致的详情响应。契约见 [知识地图 API](../backend/api/05-knowledge-import-rag.md)。
- 页面状态与 URL：`subject_id`、`knowledge_point_id`、`q`、`sort`（`outline` 目录顺序 / `questions` 题量由多到少）、`count`（5/10/20/30/40/50，默认 10）、`available=1`。非法 ID 或不属于当前科目目录的知识点显示明确的恢复入口，不会回退首个科目或把失配知识点扩大为“全部范围”。
- 目录、搜索与统计：左侧“知识点目录”一级行使用原生按钮控制面板，收起时仍可见可点，`aria-expanded` 与箭头状态同步；二级目录默认收起，切换科目后重置为本级默认状态。搜索输入即搜（250ms 防抖），中文 IME composition 期间不提交，回车立即提交，Escape 和清空按钮立即清空并保持输入可访问；搜索与筛选只作用于当前范围子树，不改变范围统计的分母。列表支持“只看有题知识点”和“按目录排序/题量由多到少”切换；筛选高度变化和按 key 的排序 FLIP 使用原生 Web Animations / CSS 过渡，均遵循 `prefers-reduced-motion`。概览右上角问号为可访问帮助按钮，经门户展示“目录关联题量、知识点可靠覆盖、答题记录、当前范围”口径，其中答题记录明确说明为每次作答累计的知识点观测次数、不按题目去重；支持 Escape、点击外部关闭与焦点回退。目录下方、概览底部和科目栏的冗余小字已移除，保留未知值、错误和空态提示。概览显示“目录关联题量”（节点取 `subtree_trainable_question_count`，整科目取 `trainable_question_count`）、“知识点可靠覆盖”（`subtree_coverage_ratio` / `coverage_ratio`）、答题/答对/答错/近期错题记录（优先 `subtree_*`，整科目用 subject summary）。题量缺失显示“— / 题量暂不可用”，接口失败或 `scope_ready=false` 显示未就绪/失败态，不把未知填成 0，也不伪造比例。
- 开始练习：只有选中具体知识点且其目录关联题量 > 0 时才可开始，深链为 `/practice?subject_id=…&mode=random&count=…&knowledge_point_id=…&knowledge_point_name=…&include_descendants=1|0&autostart=1&return_to=<当前知识点页>`；父节点 `include_descendants=1`、叶子节点 `0`，复用现有随机练习流程，提交仍走 `POST /practice/batch-submit`。整科目（“全部知识点”）只展示概览并禁用开始按钮（提示“请选择具体知识点”），避免把只统计考纲关联题量的概览对应到包含未关联考纲题目的普通科目题池。请求参数见 [题库与练习 API](../backend/api/02-questions-practice.md#get-practicequestions)。
- 交卷后：交卷成功后立即失效当前用户的 knowledge-map 概览、知识点目录与 `practice-subjects` 前缀缓存，并记录待确认的练习 `request_id`。结果页与提前返回的知识点页都调用 `GET /api/v1/practice/session/knowledge-summary?request_id=<submission_request_id>`：`processing` 每 2 秒轮询、最多 8 次（约 16 秒）；网络或 5xx 最多 3 次按 1/2/4 秒退避，也可手动重新检查；404/401/422 不自动重试并分别处理。等待耗尽仍为 `processing` 时显示“知识点仍在汇总中”和“重新检查”，不显示最终 0 或空变化。`ready` 后停止轮询、展示 chapter/points，并在返回或刷新知识点页前再次失效 overview、`knowledge-practice` 与 `practice-subjects` 前缀；`unavailable` 不显示知识点变化区、不自动重试，并仍失效一次知识地图查询。响应不存在 `failed`，继续轮询或投影异常停留在 `processing` 时由上述超时态兜底，避免无限轮询。知识点页重新挂载时也会重新请求概览与当前科目目录；页面不乐观累加或伪造统计。结果页继续识别知识点练习的 `return_to` 并显示“返回知识点练习”入口。401 沿用现有会话过期处理（跳转 `/account/login?next=…` 且不触发知识点接口）；目录 404 提示目录已变化并可重载；其他失败可重试重载。
- 文案与范围边界：“目录关联题量”只说明考纲关联的题目数，不代表练习服务实际题池或本次发题数；实际发题以 `GET /practice/questions` 返回为准，多父边场景下练习范围可能大于目录题量（见 [知识图谱兼容基线](../architecture/KNOWLEDGE_GRAPH_COMPATIBILITY.md)）。
- 验证（2026-12-31）：`admin-frontend/npm run check` 通过：TypeScript、全量 ESLint（0 errors、73 条既有 warnings）、267 个 Vitest 文件／2787 项测试与 Next 生产构建。真实浏览器 fixture 在 1440px 与 390px 下验证侧栏“练习”二级目录、目录一级收起与二级展开、即输即搜/IME/清空、筛选高度过渡、排序 FLIP 与 reduced-motion、帮助弹层键盘与裁切、精简文案，以及交卷返回后的有限轮询与缓存失效。另以 `tellin` 后端独立 web/worker/scheduler 和 Redis 完成真实联调：父知识点 `include_descendants=1` 作答两题后，列表与概览从 `4/3/1` 刷新为 `6/4/2`，父节点 direct 仍为 0，`knowledge-summary` 从 `processing/2` 轮询到 `ready/0` 后重新请求 overview 与 subject；1440px 与 390px 无横向溢出。本轮未修改后端；`scope_ready=false`、目录 404 等稳定环境分支由 fixture 与单测覆盖，PostgreSQL 大数据量性能不在本轮验收范围。
- 提交与发布状态（2027-01-01 核验）：本页交互优化 `89ca768c0`（2026-12-31）已合入 `main`；初版 `fa60a3b7a` 随 `v5.6.5` 部署，优化后的页面代码随 `v5.6.6`（`f2029fecaea75e5f975715dfacf3062d691e3fd8`，Deploy `53075717209`）进入生产镜像，未单独执行该页面的生产逐功能验收。2026-12-30 的历史实现记录见 [BUGS_HISTORY](../project/BUGS_HISTORY.md) 与 [CHANGELOG](../project/CHANGELOG.md)。

## 2026-11-27 用户 Web 学习端（/dashboard、/practice、/mistakes）

- `/dashboard` 学习工作台：昵称/连续天数/等级欢迎区、推荐卡、4 个 KPI、7/30 天题量与正确率趋势、学科表现、薄弱知识点（`/stats/dashboard-insights`，含 `subject_id`/`knowledge_point_id` 深链）、复习风险、最近练习与错题、365 天热力图。各卡片独立 loading/empty/error，单个接口失败不阻断整页。
- `/practice` 刷题：科目树、随机/顺序/智能三种模式、题量 5/10/20、知识点专项（仅 random，可含子知识点）、错题重练（`question_ids`，仅 random，最多 50）。答题卡抽屉、标记、逐题计时与后台时间扣除、`sessionStorage` 草稿恢复（24h）、交卷确认；交卷后展示正确率、逐题解析与知识点变化。答案序列化为单选 `A`、多选 `A,C`、多空 `①:A;②:B`；判题只在 `POST /practice/batch-submit` 发生。
- `/mistakes` 错题本：统计、任务流/全部两种视图、科目/错因/知识点/日期筛选、分页、详情抽屉、批量标记掌握/取消掌握/移出（二次确认），单题与同科目多选重练；跨科目重练在 UI 中提示按科目分组。
- 用户模式所有请求固定 `scope: "user"`，复用 `/api/v1` 现有接口，未新增后端 API、DB 字段、迁移或权限；管理员访问 `/practice`、`/mistakes` 仍显示引导占位，不请求用户接口。未新增运行时依赖。
- 验证：`npm run typecheck`、`npm run lint`、`npm run test`（learner 纯函数 4 个测试文件 55 项；全仓 2378 项）、`npm run build` 通过；Playwright 使用浏览器请求拦截的固定 fixture 走通工作台、设置→答题→交卷→结果（含知识点摘要）、错题本任务流/全部/详情/批量/筛选、错题重练自动开局与 `return_to` 返回，1280/768/390/320px 无横向滚动，无 console error。独立审查发现的 P0–P3 问题（双 `request_id` 契约、0–1 比例字段、提交幂等重试、空批次/顺序轮次、草稿时长、竞态与可访问性）已修复并复验。
- 已知限制：上述浏览器验证使用模拟 API 响应，未使用真实账号/生产数据；真实后端联调、生产发布与移动端真机验收仍待完成。后端只在交卷后返回答案与解析，因此 Web 不支持逐题即时判题；错题指向的题目停用或删除时定向取题会整批拒绝，页面提示返回错题本。
