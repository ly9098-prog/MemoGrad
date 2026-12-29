# 项目路线图

> 2026-09-23 重写，2026-12-29 按 `v5.6.2`、通知中心和单节点 K3s 现状校正。旧版仍写着「MVP 完成 + 导入管线开发中」，和现行代码不符。
> 能力细节以仓库根目录 `README.md`、`docs/project/CHANGELOG.md` 和代码为准。本文件只说明现在做到哪，以及哪些旧文档不能再当施工单。

---

## 当前阶段

项目已上线运行，当前处于稳定性治理、生产运维收敛和后续兼容性验证阶段，不是 MVP 功能开发阶段。最新正式发布为 `v5.6.2`（tag 指向 `b6c2e3aaf`），生产已运行在单节点 K3s 上。tag 后的 `72129ccca` 修复了 `main` 的小程序体积门禁，`a064a942c` 又提交了健康检查与角色健康协议 1；二者均未包含在 `v5.6.2` Release 中，也未重新部署生产。

功能主线已经落地。`prompts/tasks/project_global_refactor/current_task.md` 的最近记录停留在 2026-11-02 的 `ENV-BLOCKED`，`closure-ledger.md` 是当时的有限领域收口账本；它们是历史重构/环境验收记录，不再自动视为当前唯一活动施工队列。是否继续剩余环境验收或正式关闭，需要维护者基于当前代码与生产状态另行确认。`next_task.md` 已明确为历史任务书，不自动开工。

不要从本文件或 `prompts/tasks/backlog/` 里再开一套功能。后续新工作须有明确任务或缺陷证据，并通过验证、发布和回退边界后再实施。

---

## 相对旧路线图已经补上的部分

旧版只覆盖刷题、错题、SM-2、Excel/PDF/Word 导入和 Docker。其后已进代码、并记在变更日志里的包括：

- **管理端**：Next.js 后台，`/api/admin/v1`，RBAC、审计、导入审核、AI 模型配置。
- **408 考试**：试卷 `public_id`、40 道选择题结构、作答草稿、超时、放弃、交卷、结果、历史、软删除。管理端可组卷、发布、归档、恢复。
- **学习闭环**：知识地图、考纲版本、题库覆盖率、学习计划、错因诊断、考后 AI 教师入口。错题分析用服务端已核对的作答事实约束模型。
- **公式**：公式库、公式卡、函数图。生产用命名卷 `formulas_data` 保存上传图。
- **番茄钟**：统计只计入已结束的 `completed` / `interrupted`。
- **导出**：错题与学习数据导出。
- **题目类型**：`multi_blank_choice`（每空单选）和 `multi_blank_multiple_choice`（每空多选）。
- **向量**：embedding 按 `(question_id, model_id)` 与 `content_hash` 增量写入。
- **通知中心**：站内通知、邮件与双通道发送，支持广播/定向、定时、编辑、删除、撤回、已读回执和邮件投递状态；迁移为 `v35_station_notifications` 至 `v38_notification_channels`。
- **用户官网与客户端**：用户 Web 根路径进入 `/welcome` 四幕 3D 产品官网，并包含奶蛙互动彩蛋；Web 与小程序均接入通知中心。
- **生产与发布**：单节点 K3s 运行 PostgreSQL、Redis、`app`、`worker`、`scheduler`、Admin、Web 和 Nginx；GitHub Actions 按 release tag 构建固定 digest 镜像并经受限网关发布，不自动执行迁移。细节见[部署与运维入口](../operations/README.md)、[K3s 迁移运行手册](../operations/k3s-single-node-migration.md)和 [GitHub Actions 发布](../operations/k3s-github-actions.md)。

学员端页面以 `miniprogram/app.json` 为准：主包只有登录和首页；学习、考试、知识、公式、番茄钟、导出都在分包里。

---

## 科目边界

408 是唯一有 canonical 科目树和选择题考试域的范围：数据结构、计算机组成原理、操作系统、计算机网络。

高等数学、线性代数、英语、政治可以出现在学员端科目选择里（`backend/app/core/subject_scope.py` 的 `EXTRA_STUDY_SUBJECT_CODES`）。它们不是第二套考试产品，不要按 408 的试卷和知识地图范围去扩。

社区、排行榜、实时协同、手写 OCR、在线公式编辑器仍然不做。普通用户账号密码与多方式登录已在后续实现（见 [CURRENT_STATE](CURRENT_STATE.md) 与 [multi-identity-auth](../auth/multi-identity-auth.md)），不再属于“不做”范围；管理员自注册与既有账号自动合并仍禁止。详见 `docs/project/PROJECT_RULES.md`。

---

## 活动任务与历史资料

| 位置 | 实际含义 |
|------|----------|
| `prompts/tasks/backlog/` | 历史任务书。文件开头已标明不要施工 |
| `prompts/tasks/project_global_refactor/` | 历史全栈重构入口、原计划、有限账本和验收证据；最新记录为 2026-11-02 `ENV-BLOCKED`，未正式关闭 |
| `prompts/tasks/next_task.md` | 已完成的历史任务书，不自动开工 |
| `docs/planning/TASK_PLAN.md` | 公式图片化的旧阶段设计稿，不是当前排期 |
| `docs/achieve/` | 阶段归档。仓库里没有 `/prompt.md` |
| `docs/project/BUGS.md` 里已标修复的 OCR 案例 | 回归记录，不是新 bug 列表 |

历史审计报告保持原样，不改写成现在的承诺。

---

## 仓库里没有确认的事

- 微信小程序是否已经提交审核。旧路线图把它列在「规划中」，仓库没有提审结果。
- OCR 扫描版 PDF 的全量准确率验收。非 `cloud_api` 画像已实现扫描 PDF 前置 OCR，生产 `cloud_api` 仅处理 PDF 文本层；已有部署记录中的导入 / OCR / 刷题链路自检不等于全量 E2E。`docs/achieve/README.md` 仍把 Phase 8 标为待 E2E 验证。

---

## 相关链接

- [PROJECT_RULES](PROJECT_RULES.md) — 长期项目规则
- [CURRENT_STATE](CURRENT_STATE.md) — 当前实现快照
- [CHANGELOG](CHANGELOG.md) — 项目变更记录
- [DEPLOY_PLAN](DEPLOY_PLAN.md) — 部署架构与旧 Compose 回退参考
- [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md) — 生产发布与部署变更记录
- [部署与运维入口](../operations/README.md) — 当前 K3s 运行与发布
- [DEPLOY_BUGS_HISTORY](DEPLOY_BUGS_HISTORY.md) — 部署问题与修复记录
- [BUGS_HISTORY](BUGS_HISTORY.md) — 缺陷历史归档
- [TASK_PLAN](../planning/TASK_PLAN.md) — 历史任务计划
