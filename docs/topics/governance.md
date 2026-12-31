# 治理、规则与协作

> 主题导航，更新于 2026-12-31。本页不复制规则正文；改动前以根 `AGENTS.md`、项目规则、当前源码/环境开关和当前授权为准。

## 先读

1. [当前实现快照](../project/CURRENT_STATE.md)
2. [项目规则](../project/PROJECT_RULES.md)
3. 根 [`AGENTS.md`](../../AGENTS.md)
4. [提交规范](../COMMIT_RULES.md)

## 常见问题

| 问题 | 入口 |
|---|---|
| 哪些事情明确不做？ | [PROJECT_RULES · 明确不做什么](../project/PROJECT_RULES.md#明确不做什么) |
| 项目现在是什么阶段？ | [ROADMAP](../project/ROADMAP.md)、[CURRENT_STATE](../project/CURRENT_STATE.md) |
| 普通用户与 Admin 的账号/认证边界？ | [认证 MOC](auth.md)、[PROJECT_RULES · 当前认证与账号统一口径](../project/PROJECT_RULES.md#当前认证与账号统一口径) |
| 提交消息怎么写？ | [COMMIT_RULES](../COMMIT_RULES.md) |
| Agent 的检索和修改边界？ | 根 `AGENTS.md`、[AGENT-SAFETY](../security/AGENT-SAFETY.md) |
| 外部开发规范能否直接照搬？ | 先读 [engineering/](../engineering/README.md)；冲突时项目规则优先 |
| 文档如何维护？ | [知识库维护规范](../MAINTENANCE.md) |

## 当前口径（易冲突点）

- 项目已上线，处于稳定性治理和兼容重构阶段，不以“功能能跑”为交付标准。
- 普通用户登录身份包括小程序微信、本站验证邮箱、GitHub、受开关控制的 Web 微信 OAuth/UnionID，以及可选账号密码；账号密码可在 Web 设置、修改和删除，存储于 `user_password_credentials`，首次设置由后端静默生成登录名，普通用户密码至少 8 个 Unicode 码点且至多 72 个 UTF-8 字节，无独立功能总开关。管理员身份域继续独立。
- 认证开关默认值以源码为准：`AUTH_EMAIL_ENABLED=false`、`WECHAT_WEB_ENABLED=false`、`USER_MINI_BINDING_ENABLED=false`、`USER_MINI_BINDING_CLIENT_READY=false`、`ADMIN_MINI_BINDING_ENABLED=false`、`ADMIN_MINI_BINDING_CLIENT_READY=false`。Web 微信还需完整网站/小程序凭据、开放平台 namespace、固定回调与 TTL；用户统一和管理员关联均需有效小程序 AppID/Secret 且不依赖 `WECHAT_WEB_ENABLED`。生产是否开启必须检查实际环境，不能用源码或历史发布记录推断。
- Web 微信 OAuth/UnionID 只用于普通用户 Web 登录与显式身份绑定；未知 UnionID 不创建空账号，跨账号冲突拒绝，不迁移、覆盖或自动合并学习记录。
- 普通用户账号统一受 `USER_MINI_BINDING_ENABLED` 与 `USER_MINI_BINDING_CLIENT_READY` 控制，由有效 Web 会话与一次性滑块发起，小程序明确同意、重新 `wx.login` 并选择双端昵称；以小程序 `users.id` 为主，只迁移白名单内无冲突数据，任一冲突终止整次操作，禁止自动合并、静默覆盖或解绑拆分。
- 管理员与小程序学习账号的关联受 `ADMIN_MINI_BINDING_ENABLED` 与 `ADMIN_MINI_BINDING_CLIENT_READY` 控制。新请求在 Web 用滑块生成短码后，由小程序明确确认并通过 `wx.login` 校验后直接完成；旧请求保留 Web 最终确认。该关联不自动合并账号或迁移学习数据、不创建管理员、不签发 Admin JWT，也不依赖网站应用或 UnionID；有效映射通过 `require_app_permission` 动态获得对应启用 Admin 角色的 App 侧权限，删除映射保留学习会话并立即使这些权限失效。
- 旧文档中的“普通用户无密码”“小程序不得有确认页”“Web 微信绑定方式待定”“管理员关联必须返回 Web 最终确认”均属于已被 2026-11-28/29 后续实现替代的历史口径；不得据此把已实施能力继续列为禁止项。
- 生产变更、迁移、重启、删数据必须单独授权；文档重构不等于生产发布授权。
- 不引入 LangChain/LlamaIndex、微服务、多节点 Kubernetes、社区/排行榜、管理员自注册，也不按相同邮箱、UnionID、昵称或 numeric id 自动合并普通用户；2026-12-27 的单节点 K3s 迁移是已授权的单机生产例外，不等于扩张为通用容器平台。
- “不做”清单禁止的是自动合并、静默迁移和冲突覆盖；用户主动、双方验证的显式账号统一按当前 auth 文档执行，普通用户可选账号密码、Web 微信 OAuth/UnionID 与管理员小程序关联均不属于应清理掉的禁止项。

## 变更时

- 长期规则变化：同步根 `AGENTS.md`、`PROJECT_RULES.md`、本 MOC 与相关 canonical 文档。
- 只改实现细节：更新对应 reference；不要改写历史记录。
- 新增例外：写清范围、日期、授权和回退；不要用“临时”绕过安全/数据边界。
