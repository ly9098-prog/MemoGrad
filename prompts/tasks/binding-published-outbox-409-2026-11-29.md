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

新增 17 项 outbox 状态边界测试，连同普通绑定、数据边界共 64 项通过；Ruff 与 diff 检查通过。后端发布备份已创建，生产尚未切换。
