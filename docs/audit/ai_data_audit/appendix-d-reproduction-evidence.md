# 附录 D：复现口径与机器证据

[← 返回 AI 学习行为建模前置审计](../../AI_DATA_AUDIT.md)

## 附录 D：复现口径、机器证据与源码

主快照以单个只读事务读取经过选择的结构/统计字段，然后在本机程序化分组；没有在本机导入FastAPI应用或初始化数据库。

```sql
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';
SET LOCAL idle_in_transaction_session_timeout = '60s';
SHOW transaction_read_only;
-- 下面是主要统计口径示例；不包含凭据或连接串。
SELECT user_id, count(*) AS n,
       count(*) FILTER (WHERE is_correct) AS correct,
       min(answered_at), max(answered_at)
FROM practice_records GROUP BY user_id;
SELECT p.user_id, p.answered_at, count(*) AS block_size
FROM practice_records p GROUP BY p.user_id, p.answered_at;
SELECT k.id, k.name, count(p.id) AS attempts,
       count(p.id) FILTER (WHERE p.is_correct) AS correct,
       count(DISTINCT p.user_id) AS accounts
FROM knowledge_points k
LEFT JOIN question_version_knowledge_points l ON l.knowledge_point_id=k.id
LEFT JOIN practice_records p ON p.question_version_id=l.question_version_id
GROUP BY k.id,k.name;
SELECT user_id, question_id, count(*) AS attempts
FROM practice_records GROUP BY user_id, question_id;
SELECT count(*) FROM practice_records p
JOIN question_versions v ON v.id=p.question_version_id
WHERE v.created_at > p.answered_at;
-- NULL按to_jsonb后的各字段聚合，每张实际审查表各执行一次：
SELECT e.key AS column_name, count(*) AS total,
       count(*) FILTER (WHERE e.value='null'::jsonb) AS null_count
FROM practice_records t CROSS JOIN LATERAL jsonb_each(to_jsonb(t)) e
GROUP BY e.key;
ROLLBACK;
```

NULL完整统计表清单：practice_records、answer_behaviors、review_records、practice_sessions、review_sessions、wrong_questions、question_versions、question_version_knowledge_points。按知识点统计在多链接情形下是incidence而非唯一事件总数，本快照所有有链接练习均单KP，因此其总数1,323可直接与有效练习对照。

分位数采用排序后的线性插值位置 `(n−1)×p`，不是取最近整数位置。24h/30min段在无效事件处分断，gap严格大于阈值才断；不同账号始终断开。每月按原始UTC自然月统计，active_days按上海自然日。所有正确率分母均显示，零分母不输出0%。

中间文件机器摘要（这些文件在本机临时目录，未提交；哈希只用于本次证据对应，不包含凭据）：

| 文件 | SHA-256 |
| --- | --- |
| snapshot.json | bf53b8a1d61fc76e0498587b1b541b7a738af86695aff1bc7fafb3a54404758a |
| queries.sql | e271c59d9bd8119239e21b2557c31855bd9988304160dcde19b9cebd3070b721 |
| analysis.json | 970b0cbfcdbbaae82527b4581b213b26388a7b229392602dd2549a474e3686eb |
| quality.json | cca34a06339f28a658b43314fc5dfc2707833b6172fd05305d0c58840c1f0ba3 |
| source_parity.json | 6fd076ba8b10d09a82912114f58b0ac0c0dca31718a83e734a89b9f145d4caee |

本地/生产app容器完全一致的16个源码文件（本地路径统一加backend/前缀）：

| 本地文件 | SHA-256 | 生产一致 |
| --- | --- | --- |
| backend/app/models/practice_record.py | b75c85899b2a6bd0fd76d4c10539084659bb31077f0f69084780ab56769680dc | 是 |
| backend/app/models/review_scheduler.py | 817e5cb10425345179353a65d46e5f015cc18ce3582c19a861fc861e12509cf5 | 是 |
| backend/app/models/answer_behavior.py | dda61d5993b6219ed341880d3d7e9376f9bc828c35d5964761de3628617cacaa | 是 |
| backend/app/models/admin.py | e81bfa6dd34113b6e9909db3e74afca8cbd073186b42884726c14c31d03ad2a5 | 是 |
| backend/app/services/practice/batch_persistence.py | f9fae284caffe08267ef7de933dfc09877793d729aa0bf0e2b7544cc47a220cb | 是 |
| backend/app/services/practice/batch_submission.py | f9162560fec04434fc58ba7962cf8e99ef33f3de3e1702675435755a8e8ee991 | 是 |
| backend/app/services/practice/batch_submission_flow.py | bbc79a71473a81e93c765a1d0fcccfee28931d3ef83ba8a85f399d2cf783c253 | 是 |
| backend/app/services/practice/answer_projection_stages.py | 28ce6a02358c029bed0b89569fbc1df2d180b7751b8f1c72f7b9e16d00f8690c | 是 |
| backend/app/services/practice/answer_projection_service.py | 58df26072af15ece77364867f79df87be127efa2c56ae24314093bf3f48d8258 | 是 |
| backend/app/services/mastery_service.py | fe20694f6bb23ad468ecb660a1bd54e429f7fabdfa2fbb2d4fe4d7dc9fac5308 | 是 |
| backend/app/services/review_scheduler.py | 0a5de234560eb2cf90fcfad67879b417354dca6a04e4116faceecc4a7204402e | 是 |
| backend/app/services/adaptive_learning_service.py | cd109b83ab70bc41fb9193e6b72ba267bb2b4d4556719e97af88941c6708b23d | 是 |
| backend/app/services/practice/smart_scoring.py | 6aeb9e143c30d7163116f5069fce60c71c663e9ec75af43379f70d4fec0e006f | 是 |
| backend/app/services/runtime_scheduler_startup.py | 858160cf46122acdecb747a666ade4dbb0b772eb60563bbf39f426210c892369 | 是 |
| backend/app/worker_main.py | 621417f41620cfd9b58f0db426a9664d4dc646103ffb987ec4910404291d4ed1 | 是 |
| backend/app/scheduler_main.py | de283442913d24e5c095d9ee91cc357530d4a1de51a9fddfafa9e548d6470003 | 是 |

关键静态证据定位（行号为本地审计基线，非跨版本稳定定位符）：

- `backend/app/models/practice_record.py:21`、`answer_behavior.py:20`、`review_scheduler.py:76`、`admin.py:243` 与 `admin.py:299`：事实字段、版本快照及版本知识点。
- `backend/app/services/practice/batch_persistence.py:22`：服务器批次时间；`:103`：每题事实及outbox。
- `backend/app/services/practice/knowledge_summary_points.py:40`：从持久响应提取record_id。
- `backend/app/services/practice/answer_projection_stages.py:53`：行为first/final均来自最终标签；`:78`起为版本证据投影。
- `backend/app/services/mastery_service.py:121`、`:157`、`:262`：规则分数、次数置信度及当前投影。
- `backend/app/services/review_scheduler.py:741`、`:810`、`:1105`、`:1309`：复习历史、评分更新、判题映射与服务端批次排序。
- `backend/alembic/versions/e0f1a2b3c4d5_question_revision_integrity.py:317`、`:399`：历史版本绑定和复习rating派生标签。
- `backend/app/services/adaptive_learning_service.py:800`、`practice/smart_scoring.py:144`：规则自适应与推荐组合。
- `backend/app/services/task_queue_worker.py:175`、`runtime_scheduler_startup.py:30`、`backend/app/worker_main.py`、`backend/app/scheduler_main.py`：已有后台角色与任务边界。

正式项目文档交叉核对：`docs/backend/DB_SCHEMA.md`、`docs/architecture/REVIEW_ALGORITHM.md`、`docs/architecture/PRACTICE_SUBMISSION_COMPATIBILITY.md`、`docs/project/DEPLOY_PLAN.md`。旧文档或历史审计中的计数不替代本次生产快照。
