# 管理员个人信息与本地配置保护（2026-11-20）

## 范围与状态

工作区：`<local-worktree>`，分支 `codex/auth-domain-platform`。本地实现、验证及提交后，已于 2026-11-20 发布 `c951c178` 到生产；未执行 Git push。

- 新增 `/profile`，侧栏个人账号区与系统菜单均可进入。旧 `/security` 重定向到 `/profile#security`。
- 基本资料复用现有 Card、Input、Button、StatusBadge；显示名称保存后同步侧栏，用户名和角色只读。
- 复用原 `/security` 邮箱激活/更换、密码修改代码，抽到 `components/profile/security-settings.tsx`，不新增邮件或身份绑定协议。
- 新增 `PATCH /api/admin/v1/auth/me`，复用已有 GET；仅允许当前完整权限域管理员修改自己的显示名称。拒绝额外字段、普通用户 Token、跨站写入，写审计。无需迁移。
- 用户最新纠正替代本轮最初的登录简化：恢复原有玻璃透明度、反光、倾斜和环境/边缘光效。密码/邮箱/验证码表单共用 Grid 空间，未显示表单使用 visibility + inert + aria-hidden 保留尺寸、隔离交互；邮箱长地址单行截断但 DOM 与 title 保留完整值。卡片在 focus-within 时立即回正，避免原 380ms 倾斜回弹。

## 调研与采用边界

- [21st Sign In](https://21st.dev/community/components/s/sign-in)、[Login Minimal](https://21st.dev/@scrollxui/components/login-minimal)：实际读取页面、预览说明、依赖和 MIT 标识。仅参考表单层级，不引入其 motion 依赖。
- [Dribbble Nucleus](https://dribbble.com/shots/25536172-Login-Register-Page-Nucleus-UI)、[Smart Save](https://dribbble.com/shots/20624802-Login-Page-Smart-Save)：通过真实浏览器读取搜索列表及可见缩略图，借鉴表单单一焦点；不复制图片或主张完整作品源码可用。
- [Dribbble ProDeel](https://dribbble.com/shots/20909696-ProDeel-Account-Settings-Profile-Page)：通过 Account Settings 搜索页查看资料概览与安全区分组。只参考结构，延续 Admin 冰蓝组件。
- [shadcn login-01 源码](https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/blocks/login-01/components/login-form.tsx)及 [MIT 许可](https://github.com/shadcn-ui/ui/blob/main/LICENSE.md)：已实际读取。沿用项目既有 shadcn/Radix 风格组件，不增加组件库或表单依赖。
- [MDN inert](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/inert)、[visibility](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/visibility)：核对未显示表单的焦点/辅助技术隔离与尺寸保留行为。

## 配置保护与遗留风险

主工作区 `backend/.env` 保持未跟踪；公共模板中的认证凭据字段必须为空，并由回归测试约束。历史安全事件、轮换状态与恢复详情仅保存在私有安全档案，不在公开仓库展开。

## 生产发布

2026-11-20 17:45（Asia/Shanghai）发布 `c951c17887a15fd5149b90181dcfd6fb98b7d1ea`。同步 11 个运行文件，只重建 app、worker、scheduler 与 Admin，未执行迁移、未触碰 PostgreSQL／Redis 容器身份。

| 项目 | 结果 |
| --- | --- |
| 数据库 | `v24_multi_identity_auth`；无需新迁移 |
| 后端镜像 | `sha256:a04ccee30d6fde2ad2e1b089ac0b7652a08bcd6fb220d4d32117ceb70e34caf0` |
| Admin 镜像 | `sha256:9ffbf7b3ce615d5a03d1f2f98e6307f801778f2b3e235f26e3c2b068bab30175` |
| 运行状态 | app healthy；worker／scheduler／Admin running；上述四容器重启数均为 0 |
| 四域 | 11／11 通过，覆盖严格 TLS、身份域隔离、www 301 与 API health |
| 页面／接口 | Admin `/login`、`/profile`、`/security` 均 200；匿名 GET／PATCH `/api/admin/v1/auth/me` 均 401，apex／api 主机对应 PATCH 均 404 |
| 静态资源 | 发布前 216 个 Admin 文件全部保留，公网 HTTP 与 SHA256 **216／216** 通过 |
| 回退 | `<backup-dir>/profile-20261120-c951c178/release/rollback-runtime.py` 预检通过；不降级数据库、不恢复供应商密钥 |

生产 `.env` 以键级原子更新，权限保持 0600。用户直接在生产服务器维护 SMTP 与 GitHub 值；最终配置以服务器文件为准，发布流程不从本地 `.env` 反向覆盖。阿里云 SMTP `465/SSL` AUTH 与 NOOP `250` 通过；GitHub 在固定 Client ID 下用刻意无效 code 得到预期 `200 bad_verification_code`，OAuth 起始返回 GitHub 授权地址，callback 精确匹配 apex 同源地址且 PKCE 使用 S256。探针未输出任何凭据，也未完成真实 GitHub 账号授权或真实收件箱投递。

同日晚间追加 Admin-only 视觉修正：个人信息入口进入 `/profile` 时不再使用 `aria-current="page"` 的蓝色选中背景，悬停也不再铺蓝色背景，只保留键盘焦点环。Admin 全量检查仍为 0 error、185 文件／2202 测试通过，最终生产构建通过。最终 Admin 镜像为 `sha256:3a0f624462d1e2e0f4babd3529c53e9cabe889ab3969c06af4ad96cdd3e6df95`，容器 0 重启；公网 `/profile` 实际引用的 CSS 已确认不包含选中或悬停背景规则，发布前 231 个静态资源路径在候选镜像中完整保留。回退镜像标签为 `deploy-admin:before-sidebar-nohover-20261120`。

## 验证

- 后端认证、个人资料及公共环境模板：47 项通过；Ruff 通过。
- Admin 全量 typecheck、lint、Vitest、build 通过；185 个测试文件、2202 项测试全部通过。lint 为 0 error / 72 项既有 warning。最后一处仅 CSS 的 focus-within 修正后再次生产构建通过。
- 真实浏览器使用本地生产构建和合成 API，覆盖资料保存/失败、邮箱验证、侧栏入口、旧地址跳转及手机布局；不替代真实 SMTP/OAuth、真实管理员数据库或生产验收。
- 初轮发现个人页 ManagementPage 伪元素超出手机主区域 4px，已局部约束其 inset，不修改其他后台页面的全局布局。
- 1440px 与 320px 密码/邮箱/验证码切换：卡片 top/height 差均 0px；错误提示出现时提交按钮位移 0px；未显示表单 inert 为 true。
- 个人页 1440/390/320px 的 document/main 均无横向溢出；登录页 document 无横向溢出，main 的旧装饰光晕伪元素仍超出边界并由既有 surface overflow:clip 截断，未把此项称为全站无溢出证明。浏览器 pageErrors 为空；合成 503 请求本身会产生预期 Network console error。
- 机械 detector 按技能要求仅执行一次，结果为空数组；恢复用户钉死的玻璃效果后不重复运行或删除其视觉特点。文档角色只读比较确认复用既有系统；既存规则中仅用户名密码的描述已落后于当前邮箱能力，未借此重建全站设计文档。
- 截图、调研可见页和检查日志保留在 `docs/auth/evidence/admin-profile-2026-11-20/`，遵守仓库 docs ignore，不强制提交；生产脱敏结果另存为 `production-release-2026-11-20.json`。
- 独立收尾审查首轮 disposition: fix，发现 320px 错误态表单左偏。原因包括 Grid 默认 min-content 和玻璃卡片 overflow:hidden 形成可滚动裁切容器；现已将登录叠层及表单列约束为 minmax(0,1fr)，card 使用 overflow:clip。相同 320px 截图内容 x37/宽240、卡片 x16/宽282，内距对称；card scrollWidth=clientWidth=280、scrollLeft=0。修复后构建与同组浏览器回归再次通过，交独立 reviewer 仅复评分该修复。
- 独立 Verdict Pass：P2 resolved、remaining clear、disposition: ship，仅代表该修复复评通过，不扩称全站验收。
- 已提交并部署 `c951c178`（feat(admin): add personal profile and stabilize glass login），16 个任务文件；未推送。真实本地 `.env` 未暂存；文档与证据按既有 ignore 留本地。
