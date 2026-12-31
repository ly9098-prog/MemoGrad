# 学习闭环：刷题、错题、复习与统计

> 主题导航，更新于 2026-12-28。业务规则以服务代码和 API 分册为准。

## 先读

1. [复习系统设计](../architecture/REVIEW_SYSTEM_DESIGN.md)
2. [SM-2 算法](../architecture/REVIEW_ALGORITHM.md)
3. [复习 API](../backend/api/03-wrong-review.md)
4. [练习 API](../backend/api/02-questions-practice.md)

## 学习数据模型

- `users.id` 拥有练习、错题、复习、番茄钟和知识点掌握度。
- `practice_records` 保存单题记录，`practice_sessions` 保存一次练习会话。
- `WrongQuestion` 保存错题分析与状态；SM-2 参数在 `ReviewSchedule`，不冗余到错题。
- `ReviewRecord` 保存复习历史；`grade-batch` 是复习评分入口。
- 练习选题的 Leitner 与复习调度是不同机制，不要混写；复习策略按每条排期 `algorithm_version` 区分，存量保留 SM-2，新错题默认使用 `retention_v2`。

## 任务入口

| 任务 | 文档 |
|---|---|
| 刷题、提交、统计 | [02-questions-practice](../backend/api/02-questions-practice.md)、[05-knowledge-import-rag](../backend/api/05-knowledge-import-rag.md) |
| 错题、诊断、复习 | [03-wrong-review](../backend/api/03-wrong-review.md) |
| 错题 AI 洞察 v2 | [wrong-book-ai-insights-v2](../backend/wrong-book-ai-insights-v2.md) |
| 复习冒烟 | [REVIEW_SMOKE_CHECKLIST](../backend/REVIEW_SMOKE_CHECKLIST.md) |
| 学习数据兼容/历史 | [LEARNING_DATA_COMPATIBILITY](../architecture/LEARNING_DATA_COMPATIBILITY.md)、[LEARNING_DATA_HISTORY](../architecture/LEARNING_DATA_HISTORY.md) |
| 错题详情兼容/历史 | [WRONG_DETAIL_COMPATIBILITY](../architecture/WRONG_DETAIL_COMPATIBILITY.md)、[WRONG_DETAIL_HISTORY](../architecture/WRONG_DETAIL_HISTORY.md) |
| 408 考试 | [EXAM_ATTEMPT_COMPATIBILITY](../architecture/EXAM_ATTEMPT_COMPATIBILITY.md)、[06-pomodoro-exam-formula-guest](../backend/api/06-pomodoro-exam-formula-guest.md) |
| 学习计划/路径 | [STUDY_PLAN_COMPATIBILITY](../architecture/STUDY_PLAN_COMPATIBILITY.md)、[06 分册](../backend/api/06-pomodoro-exam-formula-guest.md) |
| 番茄钟 | [POMODORO_NOTIFICATION](../architecture/POMODORO_NOTIFICATION.md)、[POMODORO_V2_MIGRATION](../project/POMODORO_V2_MIGRATION.md) |

## 当前边界

- 错题 AI 洞察版本为 `v2`；接口 `/api/v1/stats/ai-diagnosis`，60 天证据窗口、服务端计数、LLM 尝试和规则降级。
- 规则降级不得冒充模型分析；科目统计不得冒充知识点诊断。
- 复习评分质量 0–5、EF 下限 1.3、早期 1/6 天间隔；修改算法必须补回归测试和历史兼容说明。
- 408 是唯一有 canonical 科目树和选择题考试域的范围；数学/英语/政治不作为第二套考试产品扩张。
