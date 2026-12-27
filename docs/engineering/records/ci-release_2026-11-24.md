# 2026-11-24 GitHub CI 与 v5.2.1

- 分支 `codex/auth-domain-platform`：远端比较 ahead=0、behind=78；头 `1078720b` 经 `863974e5` 合入 main，已删除远端分支。本地旧 worktree 保留。
- 额度集成模拟使用真实 TokenReservation，并验证 RPM 传递；不改生产额度逻辑。
- 错题本移除重复 noop，恢复 478 行预算，方法数门禁禁止重复声明。原生模板测试对齐已移除的 fallback 冗余脚注。
- 应用入口既有后台任务清理增加 6 行，预算 474→480，lifespan 180→185；增加取消调用与超时契约断言。
- 身份迁移测试动态比较 current 与唯一 head，避免固定历史版本；保留备份恢复与 schema check。
- Reliability 前端检查使用 `/api/admin/v1`，与发布镜像和同源测试一致；不修改运行时 URL 解析策略。
- 本地后端 21 passed/17 skipped（缺测试 PostgreSQL），另有私有 PostgreSQL 身份迁移/恢复/并发 2 passed。小程序 workflow 固定清单（包含原生 WXML/WXS 与 31 个渲染案例）通过。GitHub 完整结果待最终确认。
- Release 基线 v5.0.0，包含 v24/v25/v26/v27，最终 head v27_user_ai_policy；正文在 `.github/release-notes/v5.2.1-zh.md`。发布不部署生产、不执行生产迁移。

- 最终修复提交 `dabc3e60148b9db7c536652afbf0d8707af81a4c`；前端本地 202 文件/2349 项通过，typecheck/lint/生产构建通过，认证定向 43 项通过。GitHub 最终 CI 和 Reliability Gate 运行中，Release 保持草稿。

- 第三轮完整回归发现旧恢复夹具缺 created_by、admit_regeneration 参数过时、token budget 新策略依赖未登记及 HTTP/stats 函数预算。补齐夹具与调用断言，依赖门禁允许唯一策略依赖且遍历禁止回边；HTTP 状态映射与AI拒绝错误转换按职责提取，173项行为对照通过；stats 响应装配提取到既有projection，109项定向回归通过，原614/50预算保留。父侧定向136项与最终36项通过。提交77f38c05，GitHub重新验证中。

## 最终验收

- CI https://github.com/ly9098-prog/MemoGrad/actions/runs/45226342565 成功：固定回归9418 passed/40 skipped；readiness69、cloud OCR30通过。
- Reliability https://github.com/ly9098-prog/MemoGrad/actions/runs/45226342772 成功，包含真实worker/Redis恢复、身份迁移/备份恢复、pgvector与前端完整构建。
- CodeQL https://github.com/ly9098-prog/MemoGrad/actions/runs/45226343730 成功。
- 本地完整固定清单9415 passed/39 skipped；首次收集后新增4个projection测试由独立定向及GitHub完整清单验证，不累计成全量数量。
- https://github.com/ly9098-prog/MemoGrad/releases/tag/v5.2.1 正式发布latest，标签77f38c05aa0c3fd84bea1128375d201f656ea60d。发布镜像工作流45229099052运行中。

- 镜像发布45229099052已成功：后端与Admin均构建并推送完成；三项请求全部完成。https://github.com/ly9098-prog/MemoGrad/actions/runs/45229099052
