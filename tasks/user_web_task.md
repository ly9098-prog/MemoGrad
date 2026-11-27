# Web 用户端 /dashboard、/practice、/mistakes 执行任务

日期：2026-11-27。分支：`codex/user-web-pages`（基于 `main`）。状态：本地实施与验证完成，待真实后端联调与生产发布（另行授权）。

## 背景与范围

`admin-frontend/` 同时服务用户 Web 与管理后台。`/dashboard`、`/practice`、`/mistakes` 当前是 `LearnerComingSoon` 占位，本任务将其替换为可用的学习端页面。

已确认 P0：

- `/practice`：随机、顺序、智能三种模式 + 知识点专项 + 错题重练；不含 408 套卷。
- `/mistakes`：统计、任务流/全部、筛选、详情、批量掌握/取消掌握/移出、单题与同科目批量重练；不含 AI 复盘与错因编辑。
- `/dashboard`：KPI、7/30 天趋势、学科表现、薄弱知识点、复习风险、365 天热力图、最近活动；不含 AI 诊断。

非目标：套卷/模拟考试、今日复习页、番茄钟、导出、学习计划、新后端接口、DB 迁移、新前端工程、新依赖、暗色主题、游客练习、生产部署。

## 复用与禁止项

复用：

- `src/lib/api/client.ts` 的 `apiRequest` / `toQuery` / `ApiError`，固定 `scope: "user"`。
- `useAuthStore` 的 `accessMode`、`learnerUser`、`isBootstrapping`。
- `AdminShell` / `Sidebar` 的 learner 导航与 `isLearnerPath` 白名单。
- `QuestionContentRenderer`、`MathFormula`、`LatexRenderer`、`normalizeQuestionOptions`、`parseMultiBlankChoiceAnswer`、`updateMultiBlankChoiceAnswer`、`extractBlankSlotIds`。
- `Button`、`Card`、`Dialog`、`Drawer`、`EmptyState`、`ManagementSkeletonRows`、`StatusBadge`、`MetricCard`、`message-toast`。

禁止：

- 修改后端 API、DB schema、权限语义、认证实现。
- 在用户模式请求 admin scope 或管理端运营数据。
- 新增运行时依赖。
- 改动或提交当前工作树中其他任务的未提交文件。

## 页面与交互

### `/dashboard`

欢迎区（昵称、连续天数、等级/经验、推荐卡、继续练习/复习错题）→ 4 个 KPI → 7/30 天趋势 → 学科表现 → 薄弱知识点 → 复习风险 → 最近练习/错题 → 365 天热力图。各卡片独立 loading/empty/error。

接口：

- `GET /stats/dashboard-v2?trend_days=7|30&include_yearly_summary=true&include_growth=true&include_adaptive=true`
- `GET /stats/trends?days=365`
- `GET /stats/dashboard-insights?days=30&include_subjects=false&include_topics=true`
- `GET /practice/records?page_size=5`
- `GET /wrong-questions?page_size=5`
- 备用 `GET /practice/weak-knowledge-points?limit=5`

### `/practice`

状态机：`configuring → loading → answering → submitting → result`，错误可回到 `answering`。

设置：科目树（`GET /practice/subjects`）、模式（random/sequential/smart）、题量（5/10/20）、知识点（`GET /knowledge-points/tree?subject_id`，仅 random + `include_descendants`）、最近科目（localStorage，key 含 userId）。

答题：`QuestionContentRenderer` + 可交互选项（单选/多选/多空/填空/问答）；答案序列化（多选 `A,C`，多空 `①:A;②:B`）；进度条、答题卡抽屉、标记、每题计时、后台暂停。

交卷：`POST /practice/batch-submit`（`batch_token` + `session` + `answers` + `skipped_question_ids`，`timeoutMs=120000`）；失败保留草稿；409 提示冲突。

结果：正确率环、答对/错/跳过/用时、逐题答案解析、知识点变化（`GET /practice/session/knowledge-summary?request_id`，processing 轮询最多 3 次）、错题重练/查看错题本/再来一组。

草稿：`sessionStorage`，key `user:{id}:practice:{request_id}`，TTL 24h。

### `/mistakes`

统计 `GET /wrong-questions/stats`；任务流 `GET /wrong-questions/task-flow`；全部 `GET /wrong-questions` 分页；筛选科目/错因/知识点/日期；详情 `GET /wrong-questions/{id}`；批量 `POST /wrong-questions/batch`（`mark_mastered` / `unmark_mastered` / `remove_from_book`）。

重练：单题/同科目多选 → `/practice?subject_id=...&question_ids=...&autostart=1`；跨科目提示分组。

空状态：无错题、筛选无结果、加载失败。

## 分阶段清单

- [x] 分支与任务文件；阅读 Next 16 本地文档。
- [x] learner 类型、API 封装、query key。
- [x] 纯函数与 Vitest：答案序列化、会话 reducer、提交载荷、结果映射、筛选参数、掌握标签。
- [x] `/dashboard` 页面与组件。
- [x] `/practice` 设置/答题/答题卡/结果。
- [x] `/mistakes` 统计/筛选/列表/详情/批量/重练。
- [x] 响应式、键盘、焦点、减少动效、空/错状态。
- [x] 文档更新（PRODUCT.md、USER_WEB_AUTH.md、README.md）。
- [x] `npm run check`、本地端到端、四档视口。

## 验收

- `cd admin-frontend && npm run typecheck && npm run lint && npm run test && npm run build`。
- 单测：答案序列化、reducer、提交载荷、结果映射、错题筛选/分组、user scope 请求。
- 契约：learner 页面不调用 admin scope；请求字段与后端 schema 对齐。
- 本地：登录用户站点，走通 设置→答题→交卷→结果→错题本→重练；1280/768/390/320 无横向滚动、无 pageerror。
- 无本地数据时只验证空状态或浏览器 fixture；不伪造生产账号/数据。

## 已知限制

- 后端只在交卷后返回答案与解析，不能逐题即时判题。
- 错题跨科目重练受 `subject_id` 范围限制，需分组。
- 题目停用/删除时 `question_ids` 会整批拒绝。
- access token 现有实现写 `sessionStorage`，与 `ADMIN_UI_RULES.md` 的“仅内存”描述有历史差异；本任务不改认证。

## 验证结果（2026-11-27，本地）

- `npm run typecheck`、`npm run lint`、`npm run test`、`npm run build` 通过；learner 纯函数测试 4 个文件 55 项，全仓 206 个测试文件 / 2378 项全绿。lint 在新 learner 文件中仅有 8 处 `react-hooks/set-state-in-effect` 警告（0 error），为数据加载后同步 UI 状态的既有模式。
- Playwright（Next dev，端口 3002；API 使用浏览器请求拦截的固定 fixture，非真实后端）：
  - `/dashboard` 完整渲染概览、趋势、薄弱点、学科、复习风险、最近活动与 365 天热力图。
  - `/practice` 设置 → 取题 → 单选/多选作答 → 跳过一题 → 交卷 → 结果计数（0 对 / 1 错 / 1 跳过）、知识点摘要、错题重练深链自动开局；刷新后草稿恢复。
  - `/mistakes` 任务流、全部错题、详情抽屉、标记已掌握（“已更新 2 条”）、移除确认对话框、全选/批量操作、筛选与重置全部可用。
  - 320×568、390×844、768×1024、1280×720 均无横向溢出；测试路径无 console error。
- 未验证：真实用户账号与真实后端联调、真实数据量下的分页/性能、生产构建部署、移动端真机与微信生态内浏览器。

## 真实后端联调（2026-11-27，本地隔离环境）

环境：工作树后端 uvicorn（`127.0.0.1:8000`，`USER_WEB_BASE_URL=http://localhost:3002`，隔离 SQLite 副本，测试用户 id 703）+ Next dev（3002）。浏览器未使用请求拦截，所有数据经真实前端代码路径发往真实后端。登录页表单未实际提交：本地后端配置了真实 SMTP（避免发信）、GitHub OAuth 与滑块验证码本地未配置，测试会话由后端认证代码直接签发到隔离库；登录页/captcha 流程仍仅由此前的 fixture 测试覆盖。

实测请求与结果（状态码取自后端访问日志）：

| 步骤 | 真实请求 | 结果 |
|---|---|---|
| 工作台 | `GET /stats/dashboard-v2`、`/stats/trends?days=365`、`/stats/dashboard-insights`、`/practice/records`、`/wrong-questions` | 全部 200，卡片正常渲染 |
| 刷题设置→取题 | `GET /practice/subjects`、`GET /practice/questions`（随机 5 题） | 200 |
| 交卷 | `POST /practice/batch-submit` | 首次 500：隔离库停在 alembic v26，`practice_records` 缺 `practice_session_id`/`answer_timing`（工作树 head 为 v28，属另一任务迁移）；手工补列后同一载荷重试 200 |
| 结果 | 结果页 + `GET /practice/session/knowledge-summary?request_id=practice_86ef...` | 20%（答对 1 / 答错 4 / 跳过 0），摘要 200 |
| 错题本 | `GET /wrong-questions/stats`、`/task-flow`、`/wrong-questions?page=1&page_size=20`、`/wrong-questions/293` | 全部 200，4 条错题、掌握 20%，详情抽屉正常 |
| 批量掌握 | `POST /wrong-questions/batch`（mark_mastered × 4） | 200，UI 提示“已更新 4 条”，列表与统计随即刷新 200 |
| 错题重练 | 点击“重练这道错题” → `GET /practice/questions?subject_id=7&count=1&mode=random&question_ids=227` | 200，自动开局进入第 1 题 |
| 返回错题本 | 答题页“退出”→确认 → `return_to=/mistakes` | 进入 `/mistakes` |

浏览器 console 检查 0 error（仅 2 条 info）。未测试：真实登录表单/验证码、`remove_from_book`（破坏性，未执行）、生产环境与生产账号、真实数据量分页性能。

## 独立审查与修复（2026-11-27）

独立 code-reviewer 审查后按 P0–P3 全部处理，关键修复：

- P0：`session.request_id` 改用后端 `submission_request_id`，`answers[].request_id` 使用 `request_id`（推荐反馈 id），并修正知识点摘要查询；新增契约测试覆盖两个 id 不同的情况。
- P1：统计接口的 `accuracy`/`mastery_rate`/`mastery_percent` 均为 0–1 比例，统一经 `ratioPercent`/`masteryPercentValue` 归一为百分数后再展示，修正工作台、趋势、热力图、学科条与错题掌握度。
- P2：交卷改为固定快照幂等重试；空批次与顺序轮次完成区分并自动调用 `/practice/sequential/reset`；答题中禁止退出；取题卸载守卫（兼容 StrictMode 不中止首个请求）；草稿恢复把离线间隔计入后台时间；薄弱知识点无效 id 不再生成错误链接。
- P3：结果页保留原始题号、选项图片按题重置、`used_time` 按访问片段累加、分页越界夹紧、知识点筛选改为回车/失焦提交、批量 0 更新提示、详情图片走 `resolveAssetUrl`、`return_to` 校验后生效、单选支持 roving tabindex + 方向键、结果正确率/进度条/趋势补读屏文本、清理未使用导出与重复实现。
- 记录但未按“拆文件”处理：`practice-session`/`practice-setup`/`practice-result`/`mistakes-workspace` 仍超过外部编码文档的 300 行建议；按 `AGENTS.md` “不为行数盲目拆分”，已抽取计时器与答题卡两个真实职责，其余保持现状，后续按功能迭代再拆。

## 变更记录

- 2026-11-27：创建任务文件，按已批准计划开始实施。
- 2026-11-27：完成三个页面、纯函数与测试、文档更新和本地端到端验证。
- 2026-11-27：完成独立审查 P0–P3 修复与复验（全量 check 通过、浏览器流程复测），待提交与真实后端联调。
- 2026-11-27：完成真实后端联调（隔离 SQLite + 测试用户），刷题/交卷/结果/错题批量/重练/return_to 全部走通；本地库迁移落后导致的交卷 500 已定位为环境问题，补列后重试成功。