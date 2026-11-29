# 关联预览误判历史投递记录为同步中

日期：2026-11-29。沿用 `codex/account-binding-boundaries` 修复分支。

## 已验证的原因

生产 `/auth/admin-binding/lookup` 返回 `ACCOUNT_SYNC_PENDING`。只读检查显示目标账号没有 pending 答题记录，但保留 145 条 `answer_projection / published` 投递记录。Outbox 的 published 表示已投递，不会随 worker 完成转成 completed；原合并检查遗漏 published，导致历史投递记录永久阻止关联。

图谱 generation 2026-11-23 早于本轮服务，相关文件已检查 coverage 并直接读取源码。外部复核 AWS transactional outbox 文档：https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html 。本项目以 PracticeRecord.projection_state 为投影完成的持久凭据，不能把“已投递”简单当作业务处理完成。

## 修复顺序

1. 双方账号统一检查待处理答题记录及未完成投递任务。允许历史 published 投递，同时继续拦截 pending 的业务投影，以及 pending / leased / 未知状态的投递。
2. Web 来源账号的已结束 answer_projection 投递记录保留原归属，移动学习记录时不搬迁／重放历史任务；来源账号其他未知任务类型继续拒绝迁移。
3. 补充真实 lookup / decision 回归，覆盖双方历史投递、已投递但业务未完成、未发布任务、未知任务及历史记录归属。复用隔离测试环境。
4. 提交后基于当前生产后端镜像仅叠加合并服务，保留上一轮修复与独立改动、构建缓存；备份及哈希校验后更新 app / worker / scheduler。使用只读生产检查复核 guard，不替用户完成关联，不修改学习数据。

## 本地验收

新增 17 项 outbox 状态边界测试，连同普通绑定、数据边界共 64 项通过；Ruff 与 diff 检查通过。后端发布备份已创建，修复提交 `26a8f817` 已部署生产后端。


## 发布验收

- 在当前生产后端镜像上只覆盖 `user_account_merge_service.py`；更新 app / worker / scheduler，其他 5 个容器保持原 ID 与镜像。988 个其他后端运行时文件保持一致，环境变量值与资源配置一致。
- 新镜像 `sha256:9ef92370b37628d87d5560d0bcc3dcc9844d2a9ea2e956137df1ba58105ec77d`。Schema 保持 v33；API 和双端个人页面 200。未清理缓存，未修改小程序与 Web 构建。
- 发布前候选镜像、发布后实际 app 均使用只读数据库事务验证本次两账号的完整迁移计划，结果通过，只包含一个 Web 登录身份。没有代用户确认绑定、创建真实会话或修改学习记录。
- 数据库备份 23,719,096 字节，源码／原镜像／配置／受保护回退脚本在服务器 `/data/backups/binding-outbox-409-20261129/`。正式验收摘要见 `docs/deployment/releases/binding-outbox-409-2026-11-29.json`。
- 关联码只有 5 分钟有效期，用户需重新生成后重试。本次解决历史 published 记录的误拦截，真实未完成投影／任务及其他账号冲突仍然受保护。
