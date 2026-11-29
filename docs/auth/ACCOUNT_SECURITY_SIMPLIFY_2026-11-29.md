# 用户个人中心：操作简化和密码生命周期

用户明确要求以滑块替代独立“敏感操作验证”，并补齐密码设置、修改、删除入口。普通用户此前需要先验证邮箱/GitHub，再勾选账号统一说明，再滑块获取关联码；现改为有效 Web 会话 + 滑块获取关联码，小程序核对并同意后统一账号。

## 认证边界

- 当前 access token 和同用户的 HttpOnly refresh cookie 都必须有效。新审批接口部署在 `/api/v1/auth/account-approval`，与现有 refresh cookie Path `/api/v1/auth` 一致；若放在 `/users/me` 会导致浏览器不发送该 cookie。
- 滑块 ticket 绑定 user/access jti、用途、IP，使用一次后失效。验证后按原内部 `step_up_token` 字段签发短时单次操作授权，自动续接当前动作，避免旧接口大规模重复实现。
- 此授权代表“有效浏览器会话同意操作”，不代表再次证明邮箱或 GitHub 身份。新邮箱仍需要验证码，第三方绑定仍走真实 OAuth。该产品取舍由用户在本轮明确确认，替代旧前置验证要求。
- 关联继续记录原 Web 身份、refresh 状态、nbf、access有效期并在小程序确认时重查；撤销、身份变化、过期和数据冲突均阻止统一。双方同意和数据保护不变。旧前端发送的 step_up_token 字段可兼容，但不再是前置条件。

## 密码接口与复用

- `POST /api/v1/auth/password/set`：登录账号、密码和单次操作授权，为当前用户增加 password identity + bcrypt credential，不创建新用户。账号大小写规范化和密码强度复用注册服务。
- `POST /api/v1/auth/password/reset`：滑块审批后提交新密码，复用既有接口；原 `/change` 保持兼容。
- `DELETE /api/v1/auth/password`：删除凭据和 password identity，必须保留另一种已验证登录方式。删除后用户名和邮箱密码登录均不能继续使用该凭据；邮箱 OTP/第三方保留。
- 设置和删除锁定原学习用户，身份/凭据/refresh 撤销在同一数据库提交。撤销缓存失败回滚新凭据/身份；nbf 已更新而数据库提交失败时按失效安全策略要求重新登录。已有密码修改、重置增加相同用户锁，避免与统一/注销竞争。
- 成功后清除浏览器 refresh cookie并要求重新登录，以更新凭据与会话状态。普通用户和 Admin 的身份域与 Token 继续分离。

## UI

移除独立敏感验证区、旧 OTP/验证状态、需要验证后再次点击的续接方式和邮箱底部灰色长条。操作就近提供按钮；最后方式保护使用禁用按钮旁的简短文字。未设置密码显示“设置密码”，已设置显示“修改密码”“删除密码”；表单采用弹窗，点击提交后滑块验证并自动提交。复用已有滑块弹窗，取消不执行操作，避免重复点击并发使用同一授权。

## 核查依据

已核对现有会话、HttpOnly cookie Path、身份表和凭据模型，以及 [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)。滑块用于控制自动化和本轮操作确认，不作新身份所有权证明。

## 发布

基于生产当前代码和镜像叠加本轮差异，保留独立功能、旧静态资源和构建缓存；不调整数据库结构，不操作现有真实用户的密码、身份或学习记录。发布、验收和恢复证据记录在本目录 evidence/account-security-simplify-2026-11-29/。

## 验证结果

- 后端 87 项独立用例通过：账号审批与密码生命周期 12、原密码认证 13、普通用户小程序关联 19、身份流程 29、滑块 14。新增审批测试使用真实服务生成/消费票据，覆盖会话绑定、重复使用、缺 Cookie、已撤销 Cookie、缺 access、错误 Origin、用户名冲突、最后身份、微信双渠道成组排除、缓存失败回滚和历史账号保护。
- 前端 7 个文件、41 项测试通过；TypeScript、定向 ESLint、diff 检查通过。操作 hook 验证取消、重入和会话变化；非 CSS 镜像测试。
- 本地实际 Next.js 页面 + mock API 浏览器检查 375/1280px；真实拖动滑块后只发送一次设置/修改/删除写请求并跳转登录；嵌套弹窗 Tab 焦点、Escape/取消、草稿保留和 busy 释放通过。小程序关联不触发通用审批或已有邮箱/GitHub 验证。以上浏览器交互未操作生产账号。
- exact-production 候选镜像在隔离 PostgreSQL 使用真实滑块票据走完设置密码→用户名登录→修改密码→删除密码，并通过无需额外 step-up 的小程序账号统一。合成测试登录间隔根据现有单调 nbf marker 等待，避免把同一秒强制创建多轮新会话作为真人操作。
- PostgreSQL 删除凭据先 flush 再删除父身份，避免 FK 级联先删除导致 ORM 产生零行删除警告。生产独立的密码服务 commit=False/审计修改保留，仅插入本轮用户行锁。
- 未改动小程序源码，无需新增 Windows 同步；生产真实账号和密码不作为测试数据。

## 生产发布结果（2026-11-29 16:22 CST）

- `5a1e5329` 已发布，后端 app/worker/scheduler 与共享 admin/web 前端均更新。8 个容器运行且 0 重启，app/PostgreSQL/Redis 健康，公开健康与页面 200。
- 新审批滑块和密码设置路由在真实用户域反向代理下返回匿名预期 401，说明路由已挂载并要求登录；既有 mini-binding/current 匿名 401 保持正常。
- 48 个前端路由、旧静态资源、984 个既有后端文件及独立生产修改保持；核对了 1,804 个既有生产源文件/配置与全部本轮运行文件；数据库结构仍为 v32_user_mini_binding，未修改现有用户密码/身份。
- 完整数据库备份 23,713,939 字节，恢复脚本已语法检查，位于 `/data/backups/account-security-simplify-20261129/rollback.py`，未执行恢复。恢复不整库覆盖用户后续修改。
- 构建缓存未清理。最终容器、镜像、页面响应、隔离 PostgreSQL 验证与恢复信息见 evidence/account-security-simplify-2026-11-29/production-verification.json。
