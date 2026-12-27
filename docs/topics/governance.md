# 治理、规则与协作

> 主题导航，更新于 2026-12-28。本页不复制规则正文；改动前以根 `AGENTS.md`、项目规则和当前授权为准。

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
| 提交消息怎么写？ | [COMMIT_RULES](../COMMIT_RULES.md) |
| Agent 的检索和修改边界？ | 根 `AGENTS.md`、[AGENT-SAFETY](../security/AGENT-SAFETY.md) |
| 外部开发规范能否直接照搬？ | 先读 [engineering/](../engineering/README.md)；冲突时项目规则优先 |
| 文档如何维护？ | [知识库维护规范](../MAINTENANCE.md) |

## 当前口径（易冲突点）

- 项目已上线，处于稳定性治理和兼容重构阶段，不以“功能能跑”为交付标准。
- 普通用户有多种登录身份，包括可选的账号密码；管理员身份域独立。旧文档中“普通用户无密码”的绝对表述属于历史轮次，已由 2026-11-29 方案替代。
- 生产变更、迁移、重启、删数据必须单独授权；文档重构不等于生产发布授权。
- 不引入 LangChain/LlamaIndex、微服务、多节点 Kubernetes、社区/排行榜、管理员自注册或两个既有普通用户的自动合并；2026-12-27 的单节点 K3s 迁移是已授权的单机生产例外，不等于扩张为通用容器平台。
- “不做”清单只约束普通用户自动合并；用户主动、双方验证的账号统一按当前 auth 文档执行。

## 变更时

- 长期规则变化：同步根 `AGENTS.md`、`PROJECT_RULES.md`、本 MOC 与相关 canonical 文档。
- 只改实现细节：更新对应 reference；不要改写历史记录。
- 新增例外：写清范围、日期、授权和回退；不要用“临时”绕过安全/数据边界。
