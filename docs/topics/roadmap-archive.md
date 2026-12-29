# 路线图、计划与阶段归档

> 主题导航，更新于 2026-12-29。计划不是施工单；未实现内容不得写成承诺。

## 先读

1. [ROADMAP](../project/ROADMAP.md)
2. [MVP_SCOPE](../project/MVP_SCOPE.md)
3. [当前实现快照](../project/CURRENT_STATE.md)
4. [阶段归档](../achieve/README.md)

## 怎么读计划

| 位置 | 含义 |
|---|---|
| `project/ROADMAP.md` | 当前阶段与范围；不排新功能 |
| `project/MVP_SCOPE.md` | 原 MVP 清单（已完成）；不是现行路线图 |
| `planning/` | 功能规划、设计分析、风险；可能是旧稿 |
| `prompts/tasks/backlog/` | 历史任务书，文件自身标明不要施工 |
| `prompts/tasks/project_global_refactor/` | 历史全栈重构入口、有限账本与环境验收证据；最新为 2026-11-02 `ENV-BLOCKED`，未正式关闭 |
| `prompts/tasks/next_task.md` | 已完成的历史任务书，不自动开工 |
| `engineering/records/` | 工程过程与依赖治理记录，不是当前施工单 |
| `docs/achieve/` | 阶段完成归档；不是待办 |

## 当前方向

- 项目已上线，主线是稳定性、兼容性、可维护性和生产验收，不是 MVP 功能扩张。
- 408 是唯一有 canonical 科目树和选择题考试域的范围；数学/英语/政治是学习科目，不是第二套考试产品。
- `v5.6.2` 已发布，生产 revision 为 `b6c2e3aaf`；tag 后的 `72129ccca` 修复了 `main` 的小程序体积门禁，`a064a942c` 提交了健康检查与角色健康协议 1，但二者均未随 Release 发布或重新部署生产。全栈重构账本中的环境缺口仍作为历史记录保留，继续执行前须重新核对现状与授权。
- 不从 backlog 或旧路线图自行开新功能。

## 常用入口

- [TASK_PLAN](../planning/TASK_PLAN.md)（旧阶段设计稿，非当前排期）
- [图片导入分析](../planning/image-import-analysis.md)
- [图片导入架构](../planning/image-import-architecture.md)
- [图片导入风险](../planning/image-import-risk-review.md)
- [图片导入路线图](../planning/image-import-roadmap.md)
- [Phase 1–7 归档](../achieve/)
- [工程过程记录](../engineering/README.md)
- [DEPLOY_PLAN](../project/DEPLOY_PLAN.md)（部署现实，不是产品路线图）

新增计划时：写清状态 `proposed`、范围、依赖、验收和退出条件；实现后才把结论提炼进 reference/current，不把计划原地改成“已完成”而不留日期。
