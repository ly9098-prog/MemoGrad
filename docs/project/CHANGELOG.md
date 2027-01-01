# 变更日志

> 记录项目重大变更。

---

## 2026-12-31：复习调度重构与 Web 今日复习工作区（`9303061be`，已随 v5.6.6 部署）

- **合并与范围**：`9303061be` 将 `ly9098-prog/review-scheduling-feasibility`（`3f71eb066`）合入 `main`，包含版本化复习间隔策略、今日软预算与考期分散、同知识点变式、计时归属表与并发安全改造，以及 Web `/mistakes/review` 工作区与小程序今日复习同步更新；合并无冲突，合并树与受审特性提交一致，无部署工具变更。
- **后端**：新增 `REVIEW_SCHEDULE_POLICY`（新错题默认 `retention_v2`，存量与历史记录保真为 `sm2_v1`）、`review_interval_policy.py`、`review_exam_planning.py`（按学习计划与考期计算软预算、14 天内降载 25%、考前最多 7 天分散）、`review_variants.py` 与 `review_session_occurrences` 计时归属；`review_scheduler.py` 按用户全局锁与规范题目锁顺序串行，批内重复返回 `REVIEW_BATCH_DUPLICATE`，错误结果使用所属排期的 `algorithm_version`。迁移 `v39_review_interval_policy`、`v40_review_session_occurrences`、`v41_review_schedule_mastered_at`（当前 head）。
- **前端与小程序**：Web 新增 `/mistakes/review` 今日复习工作区（软预算与优先级、逐题提交与幂等重试、旧版本刷新、变式入口、掌握/撤销），首页与错题本入口统一进入该页；小程序 `review-today` 同步阶段、优先级与考期提示。
- **验证**：合并后 `compileall`、`ruff` 通过，`alembic heads` 单头 `v41_review_schedule_mastered_at`；后端复习套件 212 项通过、32 项 PostgreSQL-only 跳过，`deploy/k3s/tests` 469 项通过、5 项跳过，小程序复习断言 32 项与 Vitest 复习/路由 29 项通过，`docs/kb.py check --strict` 与 `git diff --check` 通过。PostgreSQL 专属用例与新增 CI PostgreSQL 服务在合并时尚未在 CI/生产验证。
- **部署与边界**：生产于 2027-01-01 由 `v38_notification_channels` 经 v39/v40 维护迁移升至 v41（停机约 44 秒），随后 `v5.6.6`（`f2029feca`，Deploy `53075717209`）完成发布；页面与调度的生产逐功能验收未执行，详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md) 与 [复习间隔策略迁移](../backend/REVIEW_INTERVAL_POLICY_MIGRATION.md)。

## 2026-12-31：知识点练习页交互优化与交卷统计刷新（`89ca768c0`，已随 v5.6.6 部署）

- **交互**：`/practice/knowledge` 增加即输即搜（250ms 防抖、IME 期间不提交、回车立即提交、Escape/清空即时）、搜索与筛选只作用于当前范围子树、“只看有题知识点”与按目录/题量排序（FLIP 过渡并遵循 `prefers-reduced-motion`）、可访问帮助弹层说明题量/覆盖/答题记录/当前范围口径；目录一级可收起、二级默认收起并在切换科目后重置。
- **刷新**：交卷后记录待确认练习 `request_id`，结果页与返回知识点页通过 `GET /practice/session/knowledge-summary` 有限轮询（`processing` 每 2 秒、最多 8 次；网络/5xx 最多 3 次退避）；`ready` 后再次失效 overview、`knowledge-practice` 与 `practice-subjects` 缓存，`unavailable` 不展示变化区；等待耗尽显示“仍在汇总中”与手动重新检查，不伪造 0 或空变化。
- **验证与边界**：`admin-frontend/npm run check` 通过（TypeScript、ESLint 0 errors/73 条既有 warnings、267 个 Vitest 文件 2787 项测试与 Next 构建）；本地真实后端联调验证父知识点作答后的列表/概览刷新与 `knowledge-summary` 轮询；未修改后端，未执行生产逐功能或小程序真机验收。详见 [USER_WEB_AUTH](../frontend/USER_WEB_AUTH.md#2026-12-31-知识点练习页practiceknowledge)。

## 2026-12-30：Web 按知识点练习页与知识地图可练题量（本地提交）

- **前端（`fa60a3b7a`，分支 `ly9098-prog/web-knowledge-practice`）**：新增用户 Web `/practice/knowledge` 知识点练习页，读取 `knowledge-map/overview` 与 `subjects/{subject_id}` 展示知识点目录、去重可练题量与答题统计，按 `knowledge_point_id` + `include_descendants` 发起随机练习；交卷后失效知识地图缓存并返回该页。非法深链、`scope_ready=false`、404/503 与 Admin 会话有独立状态，不把未知题量显示为 0；整科目入口只展示概览并禁用开始，避免与普通科目题池口径混淆。详见 [USER_WEB_AUTH](../frontend/USER_WEB_AUTH.md#2026-12-30-知识点练习页practiceknowledge)。
- **后端（`50a3b6d80`，分支 `ly9098-prog/nixie`）**：`GET /api/v1/knowledge-map/overview` 的科目汇总新增 `trainable_question_count`，`GET /api/v1/knowledge-map/subjects/{subject_id}` 节点新增 `subtree_trainable_question_count`（活跃考纲、按题去重）；修复停用知识点仍出现在地图、`coverage_ratio` 可能超过 1 的问题；未登录鉴权断言统一为 401 + `WWW-Authenticate`；`/practice/questions` 的 `knowledge_point_id`/`include_descendants` 沿用既有契约并补全文档。修复本地 SQLite 历史 `task_outbox` BIGINT 主键导致 `batch-submit` 500 的启动重建问题，并加入回归与 Deploy 固定清单。无数据库迁移。
- **验证与边界**：后端聚焦与消费者回归 320 项、小程序消费者 44 项、前端只读定向 36 项通过；前端 `npm run check` 通过（TypeScript、264 个测试文件 2757 项测试、Next 构建、ESLint 0 errors / 73 条既有 warnings）；隔离 SQLite 真实后端与真实浏览器完成登录、父/叶知识点取题、`batch-submit`、结果页及返回刷新 E2E，并验证 401/404 与 1440/390px 布局。真实异步投影 worker 更新、PostgreSQL 大数据量、生产发布与小程序真机验收未完成；目录题量与练习实际题池的已知差异见 [知识图谱兼容基线](../architecture/KNOWLEDGE_GRAPH_COMPATIBILITY.md)。

## 2026-12-29：健康检查与角色健康协议 1（`a064a942c`，已随 v5.6.3 部署）

- **源码提交与发布**：`a064a942c` 已推送至 `origin/main`；相关实现已随 `v5.6.3`（`cce2f3863`，Deploy `52506927563`）部署，服务器 `release.py` 已包含角色健康协议 1 预检并经该次发布验证。
- **API readiness**：根 `/health/ready` 增加 4 秒总预算、3 秒关键依赖预算、队列/暂存容量 250 毫秒并行诊断与 60 秒/5 秒分级缓存；远端 OCR 不再参与流量准入，显式 PaddleX 诊断改用同源 `/openapi.json` 且仅 2xx 成功。健康访问日志过滤常规成功，保留失败、恢复与慢请求。
- **角色健康**：worker/scheduler 增加协议版本 1 的本地心跳和 startup/liveness/readiness exec 探针；发布预检会验证候选镜像的协议、心跳、CLI 与退出清理，缺少协议的历史镜像在停写前被拒绝。
- **验证与边界**：提交记录中的后端定向回归 614 项、K3s 工具回归 406 项及 119 个 subtest 通过，Ruff、compileall、actionlint 通过。生产新镜像与服务器 `release.py` 已随 `v5.6.3` 生效；普通 Deploy 不会自动把角色 exec 探针写入在线 Deployment，清单状态以实际 Deployment 为准。细节见 [BUGS_HISTORY](BUGS_HISTORY.md) 和[健康检查边界](../operations/k3s-github-actions.md#健康检查边界)。

## 2026-12-29：v5.6.2 发布链路优化与生产更新

- **部署编排**：Deploy 将测试拆分为 architecture、api、services 三组并行执行，同时构建候选镜像；测试与 K3s 工具门禁全部通过后才提升正式版本与 SHA 标签。上传增加字节进度、120 秒停滞检测、60 分钟总时限和进程组清理，Actions 以 65 分钟上限监控服务器发布。
- **兼容与安全**：offline 包继续兼容生产现有网关和发布程序；registry 增量拉取保留为需服务器配套安装后的显式选项。annotated tag 改为安全强制刷新，避免 Release 自动触发 Publish 时因本地 tag 形态不同而拒绝更新；正式标签写入继续使用 digest、revision、version、source 与 origin 门禁。
- **生产发布**：推送 `main` `b6c2e3aaf` 并创建 tag `v5.6.2`；Deploy run `52355473130` 全阶段成功，新流程将发布 job 耗时由上一版约 76 分钟缩短到约 6 分 45 秒。本次部署使用 406,558,387 字节 offline OCI 包，上传 290 秒、排队 2 秒、服务器监控 66 秒；详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
- **门禁与验收**：`b6c2e3aaf` 的 CI、Reliability Gate、CodeQL 与 Deploy 均成功；API 健康、用户 `/welcome`、Admin `/login` 与 `/welcome` 均返回 200，用户根路径按预期 307 跳转 `/welcome`，Admin 用户汇总接口在未认证时返回 401。本次无 Alembic 迁移或小程序上传。
- **GitHub Release**：创建并发布 `v5.6.2`，为非 Draft、非 Pre-release 的 Latest Release；Release 自动触发的 Publish Container Images `52373586532` 成功发布 `5.6.2`、`5.6`、`5`、`v5.6.2`、`sha-b6c2e3aa` 与 `latest` 镜像标签。Release 构建未再次部署生产。
- **后续门禁修复**：`main` 提交 `72129ccca` 修复 Reliability Gate `52367257304` 暴露的小程序分包/媒体体积超限，优化公式背景 WebP 并去重 quiz-runner 模块，未放宽预算。修复后 CI `52371142245`、Reliability Gate `52371142257`、CodeQL `52371141312` 均成功；该提交晚于并独立于 `v5.6.2` tag。

## 2026-12-28：v5.6.1 生产更新与 Admin 权限边界修复

- **正式发布**：发布 tag `v5.6.1`，revision `e2a7a571f`；Deploy run `52205116984` 全阶段成功，生产更新完成。发布包含 `v5.6.0` 之后的 CodeQL / Secret Scanning 整改、用户汇总查询、Admin 登录与权限边界修复以及前端死代码清理；详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
- **质量门禁**：目标 revision 的 CI、Reliability Gate 与 CodeQL 均成功；本次发布无 Alembic 迁移，工作流继续执行后端回归、双镜像构建、不可变 digest 校验、受限上传与服务器侧健康检查。
- **发布验收**：API 健康检查、用户 `/welcome`、Admin `/login` 与 `/welcome` 均正常；Admin 域 `/api/admin/v1/app-users/summary` 已加载并正确要求登录，生产 Admin `/app-users` 静态 chunk 包含对应汇总查询参数。
- **运行观察**：单节点发布期间捕获到短暂入口不可达，并在约一分钟后恢复；Deploy 步骤耗时约 76 分钟，原因未从工作流日志中定位，已在部署记录中保留观察。

## 2026-12-28：v5.6.0、通知中心、官网与单节点 K3s 发布

- **正式发布**：发布 `v5.6.0`，tag 指向 `9ffaa3a63`；Deploy run `52167904340` 完成镜像构建、OCI 打包、受限 SSH 上传与服务器侧发布。生产 8 个 Deployment 就绪，迁移 version 为 `v38_notification_channels`，未在本次发布中执行 Schema 升级。完整发布、镜像 digest 与回退证据见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
- **运行架构**：生产由旧 Compose 迁移至单节点 K3s v1.37.4+k3s1；K3s 内置 SQLite 仅承载控制面，业务 PostgreSQL 15/pgvector、Redis 7 与持久化卷保持独立。发布入口由 tag 固定 commit、GitHub Actions 构建 digest 镜像并经受限网关交给服务器侧 `release.py`，旧 Compose 发布被 ACTIVE 标记拦截。
- **通知中心**：新增站内通知、邮件通知与双通道发送，支持广播/定向、定时发布、编辑/删除待发送通知、撤回、已读/未读、富文本块、图片上传、收件人预览与邮件投递状态；迁移为 `v35_station_notifications` 至 `v38_notification_channels`，前端补齐 Web、小程序和 Admin 通知管理入口。
- **产品官网与品牌**：用户 Web 根路径进入 `/welcome` 四幕 3D 产品官网，采用 Three.js + Theatre.js，支持桌面/触屏巡游、降级路径及奶蛙打招呼/连点逗笑彩蛋；README 预览图、品牌标识和彩蛋动图同步更新。
- **文档与质量门禁**：补齐 K3s 发布/回退、通知中心、v5.6.0 发布记录；刷新 `CURRENT_STATE`、路线图、主题导航、数据库注册表与历史文档生命周期。干净提交 `f106e294e` 的 CI、Reliability Gate 与 CodeQL 工作流均成功。
- **本地安全整改（当时状态，后续已发布）**：v5.6.0 发布时，一批 CodeQL 与 Secret Scanning 发现仍在本地处理且尚未部署；后续由 `c02319dec` 提交并随 `v5.6.1` 发布。具体重扫结论仍以对应提交后的 Security 页面为准。

## 2026-12-12：项目知识库重构与检索收敛（本地文档）

- 将 25KB 旧索引（320 行、覆盖 151/299 篇）改为“任务入口 `docs/README.md` + 高层路由 `docs/INDEX.md` + 12 个主题 MOC + 机器目录”；旧索引归档到 `_meta/history/INDEX_2026-11-04.md`。
- 新增 `scripts/docs/kb.py`：生成 `catalog.json`、`search-index.json`、`catalog.md`、`health.md`、`agent-index.md`，并提供本地检索、断链与锚点检查。2026-12-12 在 354 篇 Markdown 上实测检索约 0.19–0.20 秒/次。
- 长文拆分：API（1,562 行 → 索引 + 7 分册）、DB Schema（1,712 行 → 索引 + 6 分册）、PDF 审计（2,071 行 → 索引 + 5 案例分册）、OCR 案例（2,030 行 → 索引 + 6 案例）、Admin UI 迁移日志（1,272 行 → 索引 + 5 分册）、AI 数据审计附录（4 个附录）、Dashboard 规划（索引 + 5 分册）。原文证据保留。
- 新增 [CURRENT_STATE](CURRENT_STATE.md) 静态实现快照与 [MAINTENANCE](../MAINTENANCE.md) 维护规范；修正账号密码、React 版本、存储设计、Admin 部署状态、UI 配色、sessionStorage 规则、Alembic head 等文档漂移。
- 校验：`python3 scripts/docs/kb.py build` + `check --strict` 通过；非研究类本地断链 0、锚点失配 0；研究资料缺失链接 159 条单独统计。未运行后端/前端/小程序测试，未做生产查询或发布。
- 说明：本条记录的是当时的忽略状态；后续 `docs/**/*.md` 与 `_meta` 目录文件和检索工具已纳入 Git 跟踪，当前边界见 [MAINTENANCE](../MAINTENANCE.md)。

## 2026-12-03：修复 GitHub CI 迁移回归版本断言（1faa28ad）

- CI 失败根因：`test_admin_mini_binding_migration.py` 执行 `upgrade head` 后仍断言版本为 `v33_detached_wechat`，新增 v34 迁移后必然失败。测试现通过 Alembic `ScriptDirectory.get_heads()` 读取仓库迁移图；保留账号、身份、关联数据检查，并增加降级版本、再次升级版本与外键完整性断言。未跳过测试、未放宽 workflow 门禁、未修改迁移与业务代码。
- 已提交并推送至 `main`。本地迁移相关 6 项测试及 Ruff 通过；GitHub CI 运行 `46932993829` 全部成功，主回归 9,636 项通过、41 项跳过；Reliability Gate `46932993810`、CodeQL `46932997439` 均成功。本次仅修复测试，不需要重新部署后端。

## 2026-12-02：复习结果知识点、AI 复盘事实校验与刷题页 LaTeX 修复（本地）

- 练习结果“未标注知识点”：根因是 `GET /review/today` 与 `POST /review/today/next-batch` 的 `ReviewQuestion` 从不返回知识点，且小程序 `review-result-payload-builder.toLightQuestion` 组装结果 payload 时丢弃知识点字段。后端 `ReviewQuestion` 增加 `knowledge_points` 并按 revision 批量加载（`load_revision_kp_names`），小程序结果 payload 透传该字段，练习结果页可正确显示知识点。核对本地库：全部 active 题目的最新 revision 均已有 `question_version_knowledge_points`，无需补数据。
- 错题详情“新复盘未通过答案事实校验，无法重新生成”：根因是 `diagnosis_contradicts_grounding` 对单选项用 18 字半径做关键词/文本扫描，会把“正确答案12，你漏选了12”这类正常解释误判为“漏选 B/漏选 12”，并把“B树/C语言”等术语中的字母当作选项键；同时 `answer_check` 校验不接受模型回填选项文本（如 `12`）而非键（`B`）。改为：无确定 missing/extra 事实时不做矛盾判定；选项键按独立 token 识别并排除 CJK 术语、单字母邻近窗口收紧；数值选项文本不参与矛盾扫描；`answer_check` 允许按权威选项文本等价回填。补充单选/多选/组合选项回归测试。
- 今日复习刷题页选项 LaTeX：`(+1.125)_10×$2^{10}$` 类混合文本的裸下标 `_10` 已在 `stem-render` 文本扁平化中修复（study 与 exam 同步），render regression 与实跑均输出 `(+1.125)₁₀×2¹⁰`。设备端仍显示旧样式说明小程序产物未更新到含该修复的版本。
- 验证：后端相关 pytest（AI 分析 286 项、复习调度/投影/持久化等 155 项）通过，Ruff 与 `compileall` 通过；小程序 `review-result-payload-builder`、`render_regression`（108 项）、`review-today` 架构边界通过。未提交、未推送、未部署，亦未连接生产。

## 2026-11-21：普通用户读取复用 Admin API、统一 Web 入口与微信绑定（本地）

- 普通用户只读浏览不再新增独立只读 JWT/Cookie 或 `/readonly/*` 业务接口。题库/图谱复用原 Admin API，后端先验证 Admin token，再独立验证普通用户 token，并只允许 5 条明确 GET 白名单；白名单外接口返回 403。
- 普通用户列表强制已审核、启用，忽略导入批次并关闭 OCR/源文件内部搜索；详情先按可见性查询。普通用户响应经 `sanitize_question_content` 清洗，移除 `source_snapshot_url`、`visual_regions` 等 OCR/视觉元数据，且不返回导入、源文件、审核/审计、图谱置信度与来源诊断；Admin 原响应保持兼容。
- 用户登录、注册、账号中心、协议页、题库与图谱已进入 `admin-frontend/`；API client 按 `admin`/`user` scope 使用各自 base URL 与 refresh，身份切换清空 Query 缓存。`web-frontend/` 尚未退役。
- 统一工程根路径按请求 `Host` 分流：Admin 主机进入 `/dashboard`，用户主机进入 `/questions`；Admin 主机由 `ADMIN_WEB_HOST` 识别，未配置时保留 `/dashboard` 旧行为。
- Web 发起、小程序确认的微信绑定已实现：短时一次性挑战、独立 `poll_token`、`user_id + nbf` 绑定、原子消费、取消/过期/冲突和限流；`poll_token` 通过 `X-Wechat-Bind-Token` 请求头传递，不进入访问日志；小程序确认页仅在明确点击后调用 `wx.login`，不自动注册或合并账号。
- 审查修复：Admin/user refresh 单飞按身份域隔离，`clear()` 后不再触发 Admin refresh；Admin 误入 `/account` 重定向到 `/profile`；用户侧边栏按 learner 路由高亮；微信 access token 缓存 TTL 不再回退默认值；新增白名单、OCR 元数据、版本历史与小程序码 TTL 回归。
- 已通过后端定向回归 160 项（16 skipped）与 Ruff、Admin 2223 项、用户 Web 16 项、小程序 295 项 Node 回归及两端 typecheck/Lint/生产构建；真实微信/GitHub/SMTP、生产双域链路未验证。
- 尚未提交、推送、部署或执行生产切换。历史只读方案见 [普通用户只读浏览：历史独立只读方案](../auth/ADMIN_READONLY_2026-11-21.md)。

## 2026-11-19：小程序现有安全审查问题修复（本地）

- 按用户要求停止扩面审计，仅修复现有清单：会话撤销与账号缓存隔离、题目审批/版本和考试答案门禁、App 操作权限、AI 配额计量与原子预留、注销后的写入/任务清理、头像并发与回退清理、导出容量及敏感遥测。
- 配额结算保留实际消费并只退未使用额度，覆盖 SQL 用量快照过旧的竞态；worker 恢复 App 用户上下文，预热输入限制为 1–50 个正整数且去重。
- 查询过滤器限制长度与项数；图片/PDF 在解码分配前检查预算；导出 WebSocket 增加发送/关闭超时与 pong 节流；错题任务流改为 SQL 完整汇总和有限预览加载。
- 最终隔离后端回归六组共725项、小程序58项通过；新增11个后端回归文件接入CI。完整导出OMML扩展验证有15项因本地缺少可选latex2mathml未通过，未宣称完整导出验收。
- 用户追加授权后，本地 SQLite 已备份并从v19经v20迁移至v21；补齐JSON文本归属回填，302条outbox中79条回填、223条保留空归属，历史业务字段和记录数保留，迁移相关23项回归通过。CI新增回归文件更新为12个。
- 原审计标记为用户中止，未验证候选和部署依赖不计为已修复；验证记录、备份与有限剩余清单见 [修复记录](../security/MINIPROGRAM_SECURITY_FIXES_2026-11-19.md)。本地提交`2a3025a4`包含134个安全修复路径，23个无关并行路径保留；未推送、部署或操作生产。

## 2026-11-18：导入失败恢复、内容查看与历史重构（本地）

- 管线支持原文件手动重传，批量任务每次仅重传一个失败条目；保留成功项和原参数，补充状态抢占、队列拒绝恢复与原文件校验。
- 历史页区分题目批次与处理任务，后端读模型纳入批量图片和零题失败记录；批次详情提供分页元数据，补齐精确批次筛选。
- 导入任务与批量图片提供题目内容查看、原图缩放及来源返回；批量配置改为独立侧栏，文本解析错误码统一中文，保留刷新内容与当前视图。
- 使用合成图片对本地 Windows PaddleX 完成一次实际推理验证；没有复现附件中原图片的偶发超时，不将该探测视为原任务完整验收。详细验证见 [迁移记录 §32](../ui-refactor/migration-report.md#32-导入恢复内容查看与历史重构2026-11-18)。

## 2026-11-18：后台 OCR 导入取消与切页恢复（本地）

- `/imports/tasks` 与 `/imports/batch-image` 在同一后台标签页保留上传请求、文件选择和进度；取消上传保留所选文件。文件入队后的识别继续处理。
- 管线进度接入 SSE，断线或无进度事件时用状态接口校正。批量图片按请求中的图片 ID 匹配结果，等待整批进入终态后显示审核入口。
- 更新 [Admin API 规范](../admin/ADMIN_API_SPEC.md) 与 [OCR 导入使用说明](../architecture/OCR_USAGE.md)。

## 2026-11-16：小程序页面转场分类与重播修复（本地）

- 在 `miniprogram/styles/route-transition.wxss` 建立普通页、详情、学习任务、仅透明度四类共享转场，统一缓动并保留减少动态效果降级；Canvas、结果页和固定弹层敏感页面只使用透明度。
- 25 个注册页面完成核查：首页、登录、协议、刷题、错题、复习、套卷、公式、导出、知识详情等迁入分类；番茄钟与知识科目保留既有局部入场，避免叠加。
- 学习计划 `onShow` 改为静默刷新，修复返回时 `loading` 切换导致路由动画重复播放。
- 审查修复：转场统一 `animation-fill-mode: backwards`，消除延迟模块首帧闪现；学习计划、错题详情、错题本、套卷作答因包含固定 FAB/底栏/恢复层改用仅透明度；错题本新增一次性 `contentEntered`，空列表返回不再重播；移除协议页遗留 reduced-motion 死规则。
- 新增 `miniprogram/tests/test-route-transition-contract.js` 并接入可靠性 CI；审查修复后契约 8 项、小程序全量 2787 项、渲染回归 31 项、页面预算与主包体积检查及 `git diff --check` 通过。
- 本地提交：`8d456903 feat(miniprogram): 统一分类页面转场动画`。未合并主分支、未推送、未部署；微信开发者工具、模拟器截图、真机动画与分包加载验收待完成。

## 2026-11-13：科目禁用状态贯通小程序（本地修复）

- 公共学习目录和正式/游客刷题范围统一遵守后台科目启停状态，停用父级时不暴露其后代；删除高数、线代、英语、政治绕过禁用状态的例外。
- 小程序共享、study 分包与番茄钟的科目过滤统一排除禁用节点及其分支；番茄钟每次加载请求当前目录，不再直接复用旧的 24h 本地选择器缓存。后台写入继续触发服务端共享缓存失效，缓存键升级隔离旧规则数据。
- 番茄钟配置态清除失效的旧选择，加载中/失败/未选择时禁止开始；新建会话拒绝禁用祖先下的科目，既有历史统计归属保持不变。相关后端回归 385 项、小程序全量 2722 项、渲染回归 31 项通过。
- 提交前审查修复：目录请求失败时跳过运行快照的映射迁移，保留旧计时恢复数据；祖先链按启停状态校验，启用的自定义分类不会额外阻断其下的英语等有效科目。补充真实页面/加载适配器/迁移器贯通回归及自定义分类启停回归。
- 最终提交：`950c3c87 fix(subjects): 贯通科目禁用状态并修复小程序选择与恢复`，仅包含 23 个任务相关源码/测试文件；最终后端 387 项、小程序全量 2723 项、渲染 31 项通过。未推送或部署；本地文档继续遵守现有忽略规则。
- 不涉及 Admin `/review` 并行任务、数据库迁移或生产发布；线上接口、微信模拟器与真机尚待复验。

## 2026-11-06：共享 AI 健康租期、预热重试预算与队列策略收敛

- 模型健康成功状态租期由 30 秒延长为 30 分钟（`healthy_until`），距上次成功超过 5 分钟按需后台刷新，刷新期间未过期的成功状态仍可用；实际复盘/AI 老师调用成功续期共享状态，较早发起的成功调用不能覆盖较新的故障。口径见 [[docs/architecture/AI_ANALYSIS_HISTORY.md|AI_ANALYSIS_HISTORY]] §20 与 `docs/backend/API_SPEC.md` 可用性章节。
- 预热与队列：`checking` / `transient` / `status_unavailable` 判定为可恢复，沿既有队列有界退避并尊重共享冷却（检查中至少 65 秒）；预热死信不再强制 1 次预算，手动重试历史 `ai_service_unavailable` 死信恢复至少 3 次尝试。重试策略选择集中在 `worker_task_types.py` / `task_queue_v2_dead_retry_contract.py`，通用队列不再解析 AI 错误文本；`retry_delay` clamp 折叠进 v2 fail retry budget。
- 小程序错题详情：可用性模块统一管理暂停/恢复/主动等待/重试计时器；隐藏暂停检查并失效在途响应，返回复用有效成功缓存、按剩余冷却恢复重试；检查中主动点击保留一次生成意图，无主动操作不自动生成。交互细则见 `docs/frontend/UI_RULES.md`。
- CI/测试：`reliability.yml` 固定 fakeredis 版本并清理过期 reliability 测试候选；`pytest.ini` 显式钉住 pytest-asyncio 默认 fixture loop scope 为 function。
- 后端已于 2026-11-06 发布生产（app + worker，无数据库迁移），验收与回退入口见 [[docs/project/DEPLOY_CHANGELOG.md|DEPLOY_CHANGELOG]] §0.2/§0.3；真实题目生成与历史死信重试待复验。

## 2026-11-05：游客体验与自主登录（本地整改）

- 默认首页允许匿名浏览公式与试做最多 5 道真实题目，登录只由明确点击触发且可取消；不新增手机号授权，头像/昵称由用户主动编辑。
- 新增游客科目、出题和只读判分 API；批次独立签名、绑定不可变版本、固定 24 小时有效，不写个人学习数据。公式公共读取使用可选身份，收藏与正式刷题保持鉴权。
- 游客本机草稿与账号恢复数据分开保存，保留正式刷题/复习/番茄钟的冷启动恢复和用户隔离。接口、启动和平台待验收项见 [[docs/api/GUEST_EXPERIENCE_API.md|GUEST_EXPERIENCE_API]]、[[docs/frontend/LAUNCH_RESUME.md|LAUNCH_RESUME]]。
- 本轮仅本地实现与自动回归；未部署、迁移、上传或重新提审，微信开发者工具与真机验收待完成。

## 2026-09-22 ~ 2026-10-23

对照已落地实现补记（重构战役收尾）。历史审计报告不改写。

- **运行时重构战役收尾（阶段完成）**
  - 第五十三至一百一十二阶段：HTTP lifespan / 独立 worker / scheduler 的启动、信号、关闭、失败清理边界逐批迁移至中立模块（`core/runtime_*`、`services/runtime_*`、`practice/scored_*` 等），登记见 `docs/architecture/REFACTOR_INVENTORY.md` §4/§6；后端静态依赖 584 模块 / 2,265 边 / 0 静态循环（2026-10-23 复跑 `backend/tests/architecture/dependency_scan.py`）。
  - observability（`d6c5232a`/`9f29e9fc`，2026-09-29）：Redis 容量监控与答题投影键监控，见 `docs/architecture/REDIS_USAGE.md` §7。
  - admin-auth（`beb1a0ca`，2026-10-04）：后台认证相关变更。
  - 2026-10-22 统计/番茄钟/复习重构系列（14 个 refactor 提交）：pomodoro 统计科目投影/窗口/来源累计/响应组装拆分、stats 共享自然日时间投影（`039537f2`）；复习流分离来源定位/AI 建议与答案等价/列表徽章/筛选与抽屉/补全草稿/确认弹层/快速补答案视图/批量补全结果/图片答案流程/审核反馈与确认状态（至 `f4e60284`）；新增 `docs/architecture/REVIEW_QUEUE_COMPATIBILITY.md` 登记审核队列排序/过滤/分页口径。
  - 番茄钟完成通知的微信订阅消息推送链路已于 2026-07-29（`0063f278`）移除；`pomodoro_sessions` 通知字段保留但无发送方，事实说明见 `docs/architecture/POMODORO_NOTIFICATION.md`。
- **Redis 备份目录改造**（commit 206efb60）
  - `deploy/scripts/redis_backup.sh` 默认归档到宿主机 `<deploy-root>/redis_backups`（`BACKUP_DIR` 默认 `PROJECT_DIR/redis_backups`，可用 `REDIS_BACKUP_DIR` 覆盖）；`redis_restore.sh` 用法同步；`deploy.sh` 暴露 `backup-redis` / `redis-restore` 子命令，`deploy/Makefile` 有 `redis-restore` 目标。文档口径见 `docs/project/DEPLOY_PLAN.md` 与 `docs/architecture/REDIS_USAGE.md` §8。
- **生产补录番茄钟记录（一次性运维留痕，2026-10-04/05）**
  - 生产 `pomodoro_sessions` 为用户 1 补录两条 `completed` 记录：ID 391（操作系统，2026-10-05 02:00–02:45 北京时间，2700 秒）与 ID 392（英语，2026-10-05 14:50:54–15:06:54 北京时间，960 秒）；均为 free 计时（`work_duration=break_duration=0`），无暂停记录；已通过生产数据库回查确认。原记录在 原 `DEPLOY_PLAN.md`（现 `DEPLOY_CHANGELOG.md`）§9.6/§9.7，因属一次性数据操作已移出部署文档。

---

## 2026-09-13 ~ 2026-09-21

对照 `e8beb2e2` 之后已落地的实现补记。历史审计报告不改写。

- **408 考试域**
  - 试卷增加稳定 `public_id`（32 位 hex，迁移 `e408examref20260913`）。管理端按数字 id 与 `public_id` 都能读、改、换题、发布、归档、恢复。
  - 用户端 `/api/v1/exams`：已发布试卷列表与详情、开始作答（`request_id`）、逐题保存、交卷、结果、历史。交卷可携带尚未单独 PATCH 的本地答案，同一事务落库并判分。
  - 未完成草稿：服务端按试卷 `duration_sec` 超时后记为 `expired`。小程序本地草稿离开作答页 60 分钟失效（`EXAM_DRAFT_TTL_MS`）；待提交快照保留 7 天。`POST /exams/attempts/{id}/abandon` 释放进行中的尝试，`abandoned` 不作为可续答记录，也不进历史列表。
  - 软删除（迁移 `e408examdelete20260915`）：写 `deleted_at`，`is_active=false`，非归档状态改为 `archived`；作答与审计保留。管理端列表排除已删除试卷。
  - 408 选择题卷结构：40 题 × 2 分。真题必须正好 40 道 `single_choice`，题号区间为数据结构 1–10、组成原理 11–22、操作系统 23–32、计算机网络 33–40。模拟卷最多 40 道。同一年未删除的真题，发布时不能已有另一份已发布试卷；从归档恢复时不能已有另一份草稿或已发布试卷。
  - 管理端 `POST /api/admin/v1/imports/questions-csv`（`import:write`）把导出的题目 CSV 直接写入题库，校验失败返回 `QUESTION_CSV_VALIDATION_ERROR` / `QUESTION_CSV_TOO_LARGE`，不是 AI/OCR 绕过人工审核的路径。
- **多空题型拆分**（`48c2cb60`，迁移 `v13_multi_blank_multiple_choice`）
  - `multi_blank_choice` 为每空单选；`multi_blank_multiple_choice` 为每空多选，答案形如 `①:A,C;②:B`。存量多字母槽位重分类为后者。判题按槽位集合比较，顺序无关。
- **错题分析锚定**（`c417af4c`）
  - `app/ai/answer_grounding.py` 用服务端已核对的漏选/错选事实约束模型；`answer_check` 不一致或诊断与事实矛盾时 fail-closed 修复后再缓存。细则见 `docs/ai/AI_PIPELINE.md`。
- **向量**
  - embedding 按 `(question_id, model_id)` 与 `content_hash` 增量写入，内容未变不重复调用模型。
- **番茄钟统计**（`b1685daa`）
  - `stats` / `daily-summary` / `statistics-overview` 只统计已结束的 `completed` / `interrupted`。`running` / `paused` 只走 `/pomodoro/active`。
- **公式图**
  - 生产 compose 的 app、scheduler、worker 挂载命名卷 `formulas_data:/app/static/formulas`，容器重建不丢上传图。
  - 新上传主图长边压到 ≤1600 并 PNG optimize；列表优先缩略图；阅读页固定宽高比视口，不再自动放大裁边。
  - 挂在章节上的卡片计入 408 科目与章节筛选。管理端公式/题目列表的筛选与选中态写入 URL。
- **小程序渲染**
  - 代码块抽成共享组件，SEGMENTS 模式保留 code segment。KaTeX 转原生 rich-text，并拆分过大的 vendor 文件。

## 2026-09-12 / 2026-09-13

- **AI 模型配置软删除（稳定模型 ID）**
  - `eeb7695f` `admin_ai_model_configs` 增加 `deleted_at` 软删除；删除模型后引用它的历史记录（如 `question_embeddings.model_id`）ID 保持稳定。Resolver 只解析未删除配置。新增迁移 `d5f6a7b8c9d0`。
- **question_embeddings 改 model_id 外键**
  - `033c3884` 以 `b3d4e5f6a7b8` + `c4e5f6a7b8c9` 两步迁移将 `question_embeddings.embedding_model` 字符串列替换为 `model_id` FK → `admin_ai_model_configs`；运行时向量服务改按 `subject_id` + `model_id` 过滤。已部署生产（2160 行回填 model_id=70）。
- **知识点唯一约束放宽**
  - `23905f44` 移除知识点全局/跨科目唯一限制，同科目内同名节点合法（迁移 `r408kpunique20260912`）；配套 408 知识图谱全量重构（499 节点/839 边）。
- **测试目录重组**
  - `59a8149e`/`14f9c660` 后端测试合并为规范包结构（architecture / test_api / test_services 等）；CI `ci.yml` 固定文件清单同步更新。
- **刷题 UX**
  - `770c544b` 练习科目选择底部弹层（学科图标 + 新样式）与 quiz-runner 推荐条；`365f0889` 修复 knowledge session subject_id 与发起批次科目对齐。

## 2026-09-07 ~ 2026-09-11：408 学习体系

- **408 智能学习中心域**（`5e810f6b`、`92798088`、`96f8d0cd`、`a8464975`、`6614f6ae`）：408 选择题考试域、知识地图、错因诊断、AI 教师、速记卡扩展（`826cf2a3`）、长期学习计划 `study_plan`（`0b026e73`）、题库覆盖率治理（`8b425a29`）、考纲版本治理 `syllabus`（`468c0557`，PostgreSQL 索引名缩短修复 `e41f8504`/`d99ebe5e`）、canonical 科目边界收紧（`78e27b30`）。
- **练习与投影稳定性**：顺序练习预约防重（`3ee9dc94`，迁移 `s408seq20260911`）、练习会话范围持久化（`84d2a2ca`，迁移 `s408pscope20260909`）、答案修订 current 一致性（`08c27ce1`）、outbox 修复与恢复（`f3a8e148`、`2453aa33`）、掌握状态并发安全与撤销（`a028ed92`）、题目版本与学习状态一致性（`1cc55b7e`，迁移 `e0f1a2b3c4d5`）、per-answer practice_records 强制（`ed8f8ab4`，迁移 `a4c5d6e7f8b9`）、practice_session 幂等 payload（`c8d9e0f1a2b3`）。
- **AI 分析**：错题 AI 分析流改进（`8f5a8c52`）、GPT-5.6 错误分析延迟上界（`5a7138d8`）、AI 分析超时降级（`93a1fd6c`）、AI 模型路由完善（`d46b8cfb`）、AI 教师知识点呈现结构化（`5faca505`）。
- **导入链路加固**：导入解析与 LaTeX 预览改进（`cf62a761`）、导入工作流与任务恢复加固（`38bce8b4`）。
- **小程序视觉与体验**：学习空状态刷新（`3baeb4b7`）、学习工作流改进（`ede05a14`）、首页薄荷主题（`b18b62df`）、学习看板/错题本视觉（`7393c4df`）、知识图谱交互多轮迭代（`827ce118`、`cf1a2024`、`c9acf1a8`、`1e25c868`、`f43ffcc9`）、主包体积缩减（`d1a24fcb`）。

## 2026-09-03 ~ 2026-09-06

- **AI 分析视觉链路收敛**（8 月 16 日系列提交的后续）：错题分析只读题库题图，移除用户截图上传与 vision 特征路由（`cab3585f`、`12b78d0c`）；缓存新鲜度体系——输入/模型双签名 + stale 状态 + 提交后预热（`d0583f9f`）；错误码体系——provider 异常分类 + prewarm 重试/死信语义（`a6d31524`）；纯文本题目缺视觉资源时 fail fast（`0f705e93`）；视觉证据探针修复（`fb205238`）。
- **RBAC 权限细化**：knowledge/recommendation 独立权限 + admin 角色权限集重构（`7cc68893`）；super_admin 专属角色页 + 管理员管理页（`9011e858`）。
- **头像与时间标准化**：用户头像持久化 `/static/avatars` 命名卷（`e788bb24`）+ 命名空间拆分（`4a0980a6`）；后端时间序列化统一 UTC Z 输出（`4ea1c0ef`），前后端接入 china-time 工具（`faa3d6f9`、`e46958b3`）；容器统一 `TZ=Asia/Shanghai`（`a8eca7f8`）。
- **生产 worker 服务**：新增 worker 服务消费 Redis v2 任务队列（`ae75de56`），OCR 仅走外部 API（`5834ec78`、`da37d342`、`f6604890`）。
- **管理端**：系统任务中心——调度任务目录 + Redis 遥测 + PG 备份观测/手动执行（`c1b0cd3f`）；公式库管理端改版（`6a1c9e9d`、`43f088a2`）；题库导出 CSV/DOCX（`dd2c47fd`、`629f0983`）；题目版本知识点规范化 + OCR 缓存指标（`bfdf6470`）。
- **异步任务体系**：AI 运行时统一准入控制——有界并发/限流/熔断/成本上限 + Redis 共享 token 预算（`e804809e`）；答案投影改事务性 outbox 异步化（`f03af645`）+ 对账器（`994b57b9`）+ Redis 故障遗留 failed 行恢复（`f3cb9f58`）；outbox/Redis 队列/投影回执三源健康诊断页（`0e9bda16`）。
- **番茄钟稳定性**：`/start` 幂等键 `client_start_id`（`0cfc64aa`）；专注生命周期离线/重试安全 + 单活跃会话约束（`b7d9f3aa`，迁移 `w7x8y9z0a1b2`、`x8y9z0a1b2c3`、`y9z0a1b2c3d4`）；错题首次复习从北京时间次日开始（`e8b97bdb`）。
- **OpenAPI 契约门禁**：关键前端操作类型化响应 + operationId 唯一性（`77b13717`）；`/api/v1/practice/questions` 补响应模型（`9ee1c581`）。

---

## 2026-09-02

- **安全边界与系统运维权限收敛**
  - 用户与 Admin JWT 使用独立签名域（可分别配置 `USER_JWT_SECRET` / `ADMIN_JWT_SECRET`，缺省时从 `APP_SECRET` 派生）。
  - `APP_ENV` 与 `DEPLOYMENT_PROFILE` 双向校验；生产必须使用 `cloud_api`，冲突配置启动失败。
  - 系统健康、任务、队列、trace 与 PostgreSQL 备份接口使用 `system:read` / `system:write` / `system:backup`，备份响应不泄露服务器路径。
  - 公开健康端点收敛响应信息，生产 metrics 需要 `OBSERVABILITY_TOKEN`。
  - 相关提交：`8382e78f`、`d4137a26`。

- **题目渲染与图片加载优化**
  - Admin 题目页对编程题使用专用代码渲染，默认筛选有效题目。
  - 小程序新增会话级题目图片预解码缓存，当前题优先预热相邻题图片；图片渲染使用缓存本地路径并减少布局抖动。
  - KaTeX 对圈数字符号做兼容标准化。
  - 相关提交：`b6232f33`、`5365f139`。

- **文档同步**
  - 更新总体架构、Admin API/RBAC/审计入口、复习数据库约束和 Memory System，移除与当前代码冲突的旧状态描述。

---

## 2026-08-10

- **题库知识点改为关联表单一事实源**
  - `e791c979` `question_knowledge_points` 关联表为唯一事实源，移除 `questions.knowledge_points` JSON 列（DB 结构性变更）。
  - `Question` 模型现通过 `knowledge_point_links`（`QuestionKnowledgePoint`，保留 role/weight/source/position 元数据）关联；`kp_links` 为 viewonly secondary 关系。`questions.knowledge_points` 列已不存在。
- **知识图谱相关服务同步调整**
  - `1e8e9022` `sync_to_cloud` 知识点改走关联表 `load_question_kps`。
  - `2421794e` 题库搜索匹配知识点名与别名 —— keyword 命中 `knowledge_points.name/aliases`。
- **管理端题目图片与选项管理**
  - `faa36879` 管理端题目图片/选项管理 —— 快捷加选项、题干与选项插图/替换/删除。
  - `4fbefd9e` 根相对资源 URL 解析失败致题图空白修复 + nginx CSP 放行资源源。
  - `d25cdd3f` 题干大图替换插入区 + 选项单行并列布局。
  - `bb5130e3` 题图上传先校验题目存在/权限；选项合并大小写不敏感并保留富键。
  - `b0190943` 公式卡 PUT 版本号与审计链去同步冲突 —— 行锁 + max 版本推导。
  - `29394c26` backfill 实写路径事务冲突修复。
- **受影响文档**：`docs/project/CHANGELOG.md`、`docs/project/POMODORO_V2_MIGRATION.md`（本批不涉）。

## 2026-08-09

- **刷题时长纳入番茄学习统计（大功能）**
  - `7b79ca2a` 新增 `PracticeSession` 模型（`backend/app/models/practice_session.py`）：一次完整刷题会话一条记录，与 `PracticeRecord`（单题）语义分离；`duration_sec` 纳入学习统计。
  - `(user_id, request_id)` 部分唯一索引幂等去重，网络重试不重复插 session；`started_at/finished_at/duration_sec` + subject/mode/question 计数。
  - 统计页 `build_pomodoro_statistics_snapshot` 混入 `_load_overlapping_practice_sessions`：刷题时长通过 `split_duration_excluding_intervals` 排除已计时的番茄 active 区间按比例归因，避免与番茄时长 double count。
  - `/pomodoro/history` 改为 `PomodoroSession + PracticeSession` 按 `start_time` UNION DESC 全局翻页混排，带唯一 `record_key`（`pomodoro:<id>` / `practice:<id>`）。
  - 受影响文件：`backend/app/models/practice_session.py`（新增）、`backend/app/services/pomodoro_service.py`、`backend/app/services/pomodoro_attribution.py`。
- `edd623ab` practice-result 错题列表定高滚动，切换筛选保持高度稳定
- `04cce17d` 管理端题目搜索框 300ms 防抖
- `d4ec0a7e` 小程序首页/Dashboard 进入后预下载 study 分包，降低核心学习首跳等待

## 2026-08-08

- **番茄钟统计页统计计算收敛（一次加载 + 一次归因）**
  - 统计页原先在一次页面加载里并行请求 4 个接口（`/stats` + `/trends` + `/daily-summary` + `/history`），三个统计接口各自独立重新加载重叠窗口并各自跑一次 Python 归因。本次收敛为一次窗口加载 + 一次归因。
  - 后端 `pomodoro_service.py` 新增内部服务 `build_pomodoro_statistics_snapshot(db, user_id, *, target_date, trends_days, need_stats, need_trends, need_daily_summary)`：按请求维度计算各自窗口，取 union 一次加载 sessions + pause intervals、每 session 归因一次，聚合出 stats/trends/daily_summary。归因引擎 `pomodoro_attribution.py` 未改动（仍是唯一真相源）。
  - `_load_overlapping_sessions(..., with_subject=False)` 按场景降载：stats/trends 只 select attribution 所需列且不加载 Subject、pause 走一次批量 IN 查询（分片 500）；daily-summary 才 JOIN subject。
  - `get_stats / get_trends / get_daily_summary / get_subject_breakdown` 全部改为 `build_pomodoro_statistics_snapshot` 的薄包装。
  - API 层新增 `GET /api/v1/pomodoro/statistics-overview?date=YYYY-MM-DD`（date 可选，默认当前学习日），一次返回 `{ stats, trends, daily_summary }`，`daily_summary` 内含 subjects。
  - 移除 `GET /api/v1/pomodoro/trends` 与 `GET /api/v1/pomodoro/subjects`（仓库全量确认零调用者）。保留 `/stats`（timer 页今日卡片仍用）、`/daily-summary`（历史日期导航仍用）、`/history` 等。
  - Schema：新增 `PomodoroStatisticsOverviewResponse`；删除 `PomodoroSubjectBreakdown`（被移除的 /subjects 路由专用）。
  - 小程序 `pomodoro-stats/index.js`：统计页 `loadData()` 从 4 个并行请求收敛为 `/pomodoro/statistics-overview` + `/pomodoro/history` 两个请求；历史日期导航仍调 `/pomodoro/daily-summary` + `/pomodoro/history`。
  - 性能：统计页首屏 DB queries 从 11 → 5，attribution runs 从 3 → 1。
  - 测试：新增 `backend/tests/benchmarks/bench_pomodoro_snapshot.py`（90 天 synthetic benchmark）；`test_pomodoro_study_day_stats.py` 新增 4 个 query-count 回归测试（组合计算恰 3 条语句、pause 批量无 N+1、get_stats 不加载 Subject、90 天不随天数线性）。
  - 受影响文件：
    - `backend/app/services/pomodoro_service.py`
    - `backend/app/api/v1/pomodoro.py`
    - `backend/app/schemas/pomodoro.py`
    - `miniprogram/subpackages/productivity/pomodoro-stats/index.js`
    - `backend/tests/benchmarks/bench_pomodoro_snapshot.py`（新增）
    - `backend/tests/test_services/test_pomodoro_study_day_stats.py`
  - 受影响文档：`docs/project/CHANGELOG.md`

## 2026-07-25

- **后端生产强化修复（P0/P1 安全审计）**
  - **任务队列 fencing**：`execution_generation` 递增后旧 worker 写操作被自动拒绝；owner loss 后 worker 立即取消处理，任务回队。
  - **Enqueue 回滚链修复**：全部 7 个 enqueue 调用点检查 `EnqueueResult.accepted`，拒绝时回滚 pipeline 状态并返回 503。
  - **BoundedExecutor**：新增有界线程池执行器，支持 atomic 准入控制、per-call 超时、异常安全 metrics（17 项单元测试覆盖全部路径）。
  - **PDF 流式内存治理**：`iter_pages()` 逐页渲染 + `RenderedPage.aclose()` 释放；`render_pages()` 全量接口在 cloud 部署中拒绝；`PdfResourceLimitError` 结构化错误码映射 HTTP 413/422/429/503/507。
  - **SSE 连接控制**：per-user 上限 5、全局上限 50；idle timeout 300s（从末次业务事件计算，heartbeat 不刷新）；低基数 Prometheus 计数器（无 user_id label）；指数退避 fallback polling（2s → 60s）。
  - **数据库连接池角色隔离**：web (pool 3 / overflow 5) × workers + worker (pool 2 / overflow 3) + scheduler (pool 1 / overflow 2)；启动时校验总预算 ≤ MAX_CONNECTIONS。
  - **ORDER BY random() 修复**：practice 补全题在表 >2000 行时改用 count + random offset。
  - **复合索引 v10**：5 个 composite btree 索引（CONCURRENTLY 创建），覆盖 due questions / pipeline 过滤 / practice 历史 / review 队列。
  - **Alembic chain**：`v10_performance_indexes` 继承 `v9_formula_approved_to_published_migration`。
  - **启动自检增强**：新增 PDF 规则检查（cloud: window>0, concurrency=1, pages≤30）和 DB 连接预算检查。
  - **生产配置 validator**修复：`set_draining` 异常处理从 `pass` 改为 `logger.warning`。
  - **测试**：17 项 BoundedExecutor 单元测试新增通过；73 项现有测试通过（1 项预存 OCR 测试失败，无关）。
  - **部署文档同步**：DEPLOY_PLAN.md 新增 Section 7（新增 env vars、部署顺序、回滚方案、启动自检清单）。

---

- **多空选择题前端性能审计与修复（Phase 6 完成）**
  - **quiz-runner 局部 setData 优化**：observer 通过 `_lastRenderModel` 引用比较区分题目切换与空选项更新；选项点击仅更新 `_blankOptionGroups` 路径，避免重新解析题干、代码块和图片。
  - **多空选项点击优化**：practice.js 和 review-today.js 的 `selectBlankOption` 改用路径精确 setData，合并多次调用为一次，移除 `_updateComputedFields` 等多余回调。
  - **修复多空选择题部分选项无法点击**：修正 touch/swipe 事件竞争条件，`swipeTapLockUntil` 锁定时长从 300ms 降至 100ms，避免误吞合法点击。
  - **修复多空选择状态更新抖动**：消除 observer 中 `_renderModel` 因引用变化触发的重复解析，确保仅选项选中状态变更时不影响题干和图片渲染。
  - **图片显示优化**：`computeExtraImages` 使用 SEGMENTS 模式图片去重，`wx.previewImage` 数据在题目变化时预准备，选项点击不触发图片重载。
  - **真机验证**：practice（连续点击/切题/提交）、review-today（加载下一批/逐空作答）、wrong-detail（只读详情/图片预览）全部通过。
  - 受影响文件：
    - `miniprogram/components/quiz-runner/quiz-runner.js`
    - `miniprogram/pages/practice/practice.js`
    - `miniprogram/pages/review-today/review-today.js`
    - `miniprogram/utils/question-runner-adapter.js`
    - `miniprogram/utils/answer.js`
  - 受影响文档：`docs/project/CHANGELOG.md`
  - 测试：446 项全部 PASS（含多空专项 45 项），JS 语法验证通过

- **多空选择题完整支持（Phase 1-4 完成）**
  - ...

## 2026-07-16

- **多空选择题上线前审计与修复（Phase 5 完成）**
  - **代码审计修复 3 项 Bug**
    - `answer_matcher.py`: 修复 `extract_explicit_answer` 对多空选择题圈号答案（①B、②D）的验证，此前 validation regex 拒绝以非 A-D 开头的内容，导致 OCR 多空答案从未被提取。新增圈号格式检测分支。测试：3 项。
    - `question_pipeline.py`: 修复 `normalize_answer` 对显式标记为 `multi_blank_choice` 的题目答案未规范化到 canonical 格式（①:B;②:D），此前非 auto-detect 路径保持原始格式，导致前端 `normalizeBlankAnswer` 解析失败。新增专有分支调用 `parse_multi_blank_answer` + `serialize_multi_blank_answer`。测试：3 项。
    - `answer.js`: 修复 `normalizeBlankAnswer` 仅支持 `slot:value` 格式，新增圈号对（①B、②D）、括号数字（(1)B、(2)D）、中文自然语言（第1空B）三种 fallback 解析器。测试：5 项新增。
  - **回填脚本安全强化**
    - `_assess_candidate` 新增 `ambiguous` 状态：空位数与答案槽位数不一致时标记为歧义并跳过，不再信任 answer 槽位定义。
    - 新增 OCR 圈号差异安全归一化（1 ↔ ①，匿名 ↔ 显式），仅当数量一致时允许。
    - 新增 `答案值不在组选项中` 检查。
    - 新增 CLI 参数：`--question-id`、`--import-id`（定点检查）、`--report-json`（机器可读报告）、`--yes`（非交互确认）。
    - apply 模式新增交互确认（除非 `--yes`）。
    - 新增 `_build_report` / `_print_report` 输出完整统计：扫描数、候选数、转换数、歧义数、跳过数。
    - 新增第二次 dry-run 幂等性验证提示。
  - **数据验证脚本**
    - 新增 `scripts/verify_multi_blank_choice_data.py`：只读扫描 10 种风险类别（missing_groups, duplicate_group_id, missing_answer_slot, extra_answer_slot, invalid_answer_option, legacy_answer_format, options_groups_conflict, hash_mismatch, suspected_misclassified, blank_count_mismatch）。
    - 高风险问题存在时返回非零退出码。
    - 支持 JSON 报告输出。
  - **小程序 practice-result 逐空展示**
    - 新增 `buildBlankResultsViewModel` 函数：按 blank_option_groups 顺序生成逐空视图模型（id, userKey, userText, correctKey, correctText, isCorrect, isAnswered）。
    - 逐空显示：错误状态高亮用户选错、未作答显示"未作答"、全部正确时显示"全部正确"。
    - 展示"答对 X/Y 空"统计。
    - WXML 新增 conditional 分支：`item._isMultiBlank` 触发多空布局。
    - WXSS 新增 80+ 行多空样式（圆角卡、颜色编码、状态标记）。
    - practice-result.js 内联 `normalizeBlankAnswer` 兼容 canonical 和圈号对格式。
  - **本地数据库回填演练说明**
    - 脚本已通过 Python 语法和导入验证
    - `_assess_candidate` 全部安全校验逻辑已在 Python 层测试通过
    - 执行完整回填需连接真实数据库（开发/测试环境），当前无可用 SQLite 测试数据库
  - **回归测试**
    - 后端 multi_blank_choice 专项：98 项全 PASS
    - 后端 service tests：1908 passed, 3 skipped
    - 后端 API tests：261 passed
    - 小程序 multi-blank 测试：45 项全 PASS
    - 后端 feature tests：12+ passed
  - **Runbook**
    - 新增 `docs/project/MULTI_BLANK_CHOICE_RELEASE_RUNBOOK.md`：发布前条件、数据库备份、部署顺序、回填 dry-run/apply/验证/幂等检查、API smoke test、小程序验收、监控、回滚步骤、禁止命令。
  - 审计发现的问题：3 项（均为 Bug）
  - 实际修复的问题：3 项（answer_matcher, question_pipeline, answer.js）
  - 受影响文件：
    - `backend/app/features/answer_matcher.py`
    - `backend/app/features/question_pipeline.py`
    - `backend/scripts/backfill_multi_blank_choice.py`
    - `backend/scripts/verify_multi_blank_choice_data.py`（新增）
    - `miniprogram/utils/answer.js`
    - `miniprogram/pages/practice-result/practice-result.js`
    - `miniprogram/pages/practice-result/practice-result.wxml`
    - `miniprogram/pages/practice-result/practice-result.wxss`
    - `miniprogram/tests/test-multi-blank-answer.js`
    - `backend/tests/test_services/test_multi_blank_choice.py`
    - `docs/project/CHANGELOG.md`
    - `docs/project/MULTI_BLANK_CHOICE_RELEASE_RUNBOOK.md`（新增）
  - 尚存风险：
    - 本地数据库回填演练因无可用的 SQLite 开发数据库无法执行；需在测试/开发 PostgreSQL 实例上运行 dry-run + apply + 二次 dry-run 完整流程
    - practice-result 页面使用内联 normalizeBlankAnswer 而非 answer.js 的版本（微重复）
    - wrong-detail 页尚未验证 per-blank 展示
  - **Phase 1 — 后端数据契约、答案解析、判题**
    - 新增 `backend/app/features/multi_blank_choice.py`：统一工具模块，提供 `extract_blank_slots`、`parse_multi_blank_answer`、`serialize_multi_blank_answer`、`build_blank_option_groups`、`validate_multi_blank_question`、`detect_shared_option_multi_blank`。
    - 答案兼容 12+ 种格式（canonical `①:B;②:D`、`①B、②D`、`第1空B`、位置型 `A,B` 等）。
    - 精确判题：槽位覆盖检查 + 多余槽位拒绝 + 顺序无关。
    - 发布校验：缺/多余槽位、非法选项、空组全部拒绝。
    - Hash 包含 `blank_option_groups`（`normalize_hash_blank_groups` 方法）。
    - 92 项单元测试通过。
  - **Phase 2 — 导入识别、审核与发布**
    - 导入管线自动检测共享选项多空题（2+ 空 + 选项 + 多槽位答案）。
    - `answer_matcher.py` 新增 `①B、②D` OCR 答案格式。
    - `admin_import_service.py` 保存时自动重建 `blank_option_groups`。
    - 管理端审核 UI：逐空选项按钮、可编辑选项文本、canonical answer 保存。
  - **Phase 3 — 小程序答题体验**
    - `answer.js`：`isAnswerCorrect` 拒绝多余槽位。
    - `practice.js`：`selectBlankOption` 使用 `isQuestionAnswered` 修正部分作答误标。
    - 小程序纯函数测试 37 项（parse/serialize/判题/多余槽位/旧格式兼容）。
  - **Phase 4 — 历史数据修复、端到端测试、文档**
    - `scripts/backfill_multi_blank_choice.py`：幂等回填脚本，扫描 `question_imports` + `questions` 中误分类的多空题（dry-run / apply）。
    - 端到端管道测试 22 项（11 用例矩阵 + 数据契约验证）。
  - 数据契约：`question_type=multi_blank_choice`、`options=null`、`parsed_options=null`、`answer="①:B;②:D"`、`content.blank_option_groups=[{"id":"①","options":[...]}]`。
  - 受影响文件：`backend/app/features/multi_blank_choice.py`（新增）、`backend/scripts/backfill_multi_blank_choice.py`（新增）、`backend/app/features/answer_matcher.py`、`backend/app/features/question_pipeline.py`、`backend/app/services/admin_import_service.py`、`backend/app/features/question_publish_service.py`、`admin-frontend/src/app/(admin)/imports/review/page.tsx`、`miniprogram/utils/answer.js`、`miniprogram/pages/practice/practice.js`、`miniprogram/tests/test-multi-blank-answer.js`（新增）。
  - 受影响文档：`docs/project/CHANGELOG.md`。## 2026-06-22

- **修复：OCR 代码块围栏断裂导致代码结构泄漏（BUG-001）**
  - `code_detector._fence_code_blocks()` 新增单行桥接规则：孤立低分行（score=0）相邻两行均为代码行（score≥1）时提升为 score=1，防止 OCR 单行乱码导致 ``` 围栏提前关闭。
  - 修改仅限 `code_detector.py` 5 行，不涉及 OCR 管线、清洗规则、code_integrity、AI repair。
  - 22 个 OCR 回归测试全部 PASS，实际图片端到端验证通过。
  - 受影响文件：`backend/app/features/code_detector.py`。
  - 受影响文档：`docs/BUGS.md`、`docs/BUGS_HISTORY.md`、`docs/project/CHANGELOG.md`。

## 2026-06-21

- **P8 功能冻结 + 回归加固 + 部署验证 + 种子数据完成**
  - 功能冻结检查：18 个模块全部冻结，仅允许 bugfix。
  - 回归测试加固：新增 52 个测试（ocr_alert_rules 28 tests + ocr_case_exporter 24 tests），覆盖 P7 新增模块。
  - pipeline_artifacts assertion 修复：cleanup_expired 返回值结构变更导致测试断言错误已修正。
  - 生产部署验证：5 容器健康 / 新模块加载正常 / HTTPS 可达 / API 端到端通过。
  - 清理 Dry-Run：scanned=18, would_delete=0，无异常。
  - subjects 种子数据：插入 10 条学科记录（4 一级 + 6 二级）。
  - Release Candidate 判断：`ready_for_beta`，无阻断问题。
  - 受影响文件：`backend/app/features/pipeline_artifacts.py`、`tests/test_pipeline_artifacts.py`、`tests/test_features/test_ocr_alert_rules.py`、`tests/test_features/test_ocr_case_exporter.py`。
  - 受影响文档：`docs/audit/ocr-pipeline-full-engineering-audit.md`、`docs/project/CHANGELOG.md`。

- **P7 生产运维 — 观测沉淀 + 告警 + 清理 + 样本导出 + 运维文档完成**
  - 观测指标沉淀：`GET /imports/pipelines` 端点，API 层聚合 quality_report，无 DB migration。
  - 告警规则：`ocr_alert_rules.py` 7 条规则（import_failed / high_risk / manual_review / ai_answer / cache_hit / duration / ocr_fail），pipeline 完成自动评估。
  - 清理任务：OCR cache TTL 14d + artifact dry-run + 统一 `POST /maintenance/cleanup` 端点。
  - 失败样本导出：`ocr_case_exporter.py` raw_data 截断 2000 字符 + expected_template 全部为空 + 单题/批量端点。
  - 管理端运维页：健康摘要 + 告警展示 + Dry-Run/确认清理 UI + layout 新增"运维" tab。
  - Preflight 检查：`scripts/ocr_preflight_check.py` 离线 5 项 + 可选在线 3 项。
  - 运维文档：`docs/ocr/OPERATIONS.md` + `TROUBLESHOOTING.md` + `DEPLOY_CHECKLIST.md`。
  - 受影响文件：`backend/app/features/ocr_alert_rules.py`（新增）、`backend/app/features/ocr_case_exporter.py`（新增）、`backend/app/api/v1/admin_imports.py`、`scripts/ocr_preflight_check.py`（新增）、`admin-frontend/src/app/(admin)/imports/maintenance/page.tsx`（新增）。
  - 受影响文档：`docs/ocr/*`、`docs/audit/ocr-pipeline-full-engineering-audit.md`、`docs/project/CHANGELOG.md`。

- **P6 验收 + 性能 Profile + 失败归因 + 精调 + Dashboard + CI 策略完成**
  - 验收样本扩充：10 类样本模板（高数/线代/概率统计/408 代码/408 表格/多列/水印/计网/OS），含 case.json 元数据。
  - 性能 Profile：`PipelineStage` 内置 input_count/output_count/cache_hit/cache_miss/ai_calls/tokens_used，聚合到 diagnostics。
  - 失败自动归因：`ocr_failure_analyzer.py`（772 行）16 种失败分类 + 11 checker 函数。
  - 小范围精调：text_normalizer 扩充教育品牌水印 + 中文页码行过滤，code_detector 扩充 408 C/C++ 数据结构关键词。
  - 管理端 Dashboard：tasks 页面新增质量概览卡片（风险分布/AI 答案/公式截图/性能概览/高风险跳转）。
  - 三级测试策略：acceptance runner 支持 --strict 模式，CI 不依赖真实样本。
  - 受影响文件：`backend/app/features/ocr_failure_analyzer.py`（新增）、`backend/app/features/text_normalizer.py`、`backend/app/features/code_detector.py`、`admin-frontend/src/app/(admin)/imports/tasks/page.tsx`。
  - 受影响文档：`docs/audit/ocr-pipeline-full-engineering-audit.md`、`docs/project/CHANGELOG.md`。

- **P5 管线拆分完成**
  - P5-2：`pipeline_orchestrator.py` 渐进拆分 → 7 个 `pipeline_stages/` 模块（match/math_detect/table_detect/normalize_schema/repair/review），文件行数 4454→4081。
  - P5-3：`question_pipeline.py` 拆出 4 个子模块（question_ai_complete.py / question_ai_enrich.py / question_draft_generator.py / question_import_writer.py），保留全部向后兼容重导出。
  - Qwen 清除：删除 qwen_adapter.py（309 行），路由链简化为 PaddleOCR-VL → DeepSeek → Rule。
  - Vision 消费端落地：添加 feature="vision" 到 FEATURE_VALUES + admin UI；pipeline _run_extract 接入 resolve_active_model(feature="vision") 作为 PaddleOCR-VL 回退。
  - 受影响文件：`backend/app/features/pipeline_stages/*`（新增）、`backend/app/features/question_ai_complete.py`（新增）、`backend/app/features/question_ai_enrich.py`（新增）、`backend/app/features/question_draft_generator.py`（新增）、`backend/app/features/question_import_writer.py`（新增）、`backend/app/features/ocr_fix/qwen_adapter.py`（删除）。
  - 受影响文档：`docs/audit/ocr-pipeline-full-engineering-audit.md`、`docs/project/CHANGELOG.md`。

## 2026-06-20

- **P4 真断点恢复 + 幂等入库 + 导题验收报告完成**
  - 新增 `pipeline_artifacts.py` 提供文件级 artifact 存储（`.backend_cache/pipeline_artifacts/{pipeline_id}/`），支持 split / normalize_schema / repair / math_detect / table_detect / review 共 6 种 artifact 类型。
  - 真断点恢复：resume 时自动检测 artifact，从 normalize_schema / repair / math_detect / table_detect 恢复 questions，跳过已完成 stage，不再重跑 OCR 和 AI 修复。
  - 幂等入库：`submit_to_review` 通过 `subject + question_hash` 全库去重，`duplicates_filtered` 写入 review_commit diagnostics。
  - 导入质量报告：`_build_quality_report()` 在 pipeline 完成后输出风险分布 / AI 答案 / 公式截图 / 表格 / 缓存 / 去重统计，通过 `quality_report` 字段返回。
  - 清理策略：新增 `POST /cleanup/expired` 端点（completed: 24h, failed: 7d），artifact 目录写入 `.completed` / `.failed` marker。
  - 验收脚本：`tests/ocr_acceptance/run_acceptance.py` 支持真实样本验收。
  - artifact store 单元测试 18 项通过。
  - 受影响文件：`backend/app/features/pipeline_artifacts.py`（新增）、`backend/app/features/pipeline_orchestrator.py`、`backend/app/api/v1/admin_imports.py`、`backend/app/schemas/import_review.py`、`tests/test_pipeline_artifacts.py`（新增）。
  - 受影响文档：`docs/audit/ocr-pipeline-full-engineering-audit.md`、`docs/project/CHANGELOG.md`、`prompts/task/ocr-import-p4-true-resume-idempotency-acceptance.md`。

## 2026-06-18

- **修复：`_extract_stem()` 无选项时误剥离圈号前缀行**
  - `question_normalizer.py` 中 `_extract_stem()` 的 `_OPTION_LINE_RE` 缺少 `option_lines` 前置守卫，当上游未检测到选项时仍匹配 `① A. n + 1` 类行并从题干中剥离。
  - 修复：在 `_OPTION_LINE_RE.match()` 前增加 `option_lines and` 守卫。
  - `test_partial_missing` 测试数据补齐 Q1 完整 A/B/C/D 选项。
  - 新增 `test_cross_path_consistency()` 跨路径一致性冒烟测试，防止两条标准化路径（Path A: module-level `normalize_question()` / Path B: `QuestionNormalizer.normalize()`）功能发散。
  - 受影响文件：`app/features/question_normalizer.py`、`tests/test_services/test_question_normalizer.py`、`tests/test_question_pipeline.py`。
  - 受影响文档：`docs/ai/STANDARDIZATION_FLOW.md`、`docs/project/CHANGELOG.md`。

## 2026-06-10

- **AI 解析设置页面 — 配置接口实施完成**
  - 新增 `AdminAiModelConfig` 表（`admin_ai_model_configs`）：模型配置，API key 使用 Fernet 加密存储。
  - 新增 `AdminAiConfig` 表（`admin_ai_configs`）：键值对配置表，存储 17 个 AI Prompt / OCR / 补全策略配置项。
  - 新增 `GET /api/admin/v1/ai-models` — 模型列表（不含 api_key，含 `api_configured: bool`）。
  - 新增 `PATCH /api/admin/v1/ai-models/{id}` — 更新模型字段（api_key="****" 时不修改，设为 default 时自动清除其他 default）。
  - 新增 `GET /api/admin/v1/ai-configs` — 扁平 JSON 键值对读取。
  - 新增 `PATCH /api/admin/v1/ai-configs` — 部分更新（不存在的 key 忽略，prompt 字段 max_length=5000）。
  - 权限控制：使用已有 `ai_setting:read` / `ai_setting:write` 权限。
  - 审计日志：PATCH 操作记录 `severity=normal`，action=`ai_config.update` / `ai_model_config.update`。
  - 前端 ModelCards / OcrAccordion / AiCompletionPreview 三个组件对接后端 API，骨架屏加载态、错误态保留上次数据。
  - 模型卡片提示"当前版本实际使用模型为 DeepSeek V4 Flash，此处配置仅作为记录"；配置区域提示"配置已保存，将在后续版本中生效"。
  - 修复：prompt 字段 max_length=5000 校验、TypeScript 类型修正、文案修正 (DeepSeek → DeepSeek V4 Flash)、错误态保留上次值、配置区域提示文案补全。
  - 受影响文档：`docs/admin/ADMIN_API_SPEC.md`、`docs/admin/DB_SCHEMA_ADMIN.md`、`docs/admin/AUDIT_LOG.md`、`docs/admin/ADMIN_ARCHITECTURE.md`、`docs/project/CHANGELOG.md`。

## 2026-06-02

- **真实题库相似匹配纠错层接入导入管线**
  - 新增 `backend/app/features/similarity_matcher.py`，位于 repair 与 review 之间。
  - 加载同科目已有正式题目，使用 difflib 计算相似度比率，阈值 >= 0.85 时附加 `similarity_suggestion` 字段。
  - 仅作为建议，不自动覆盖或纠正，结果供人工审核参考。
  - `pipeline_orchestrator` 已插入 `similarity_match` 阶段并输出诊断信息。
  - 19 项回归测试通过。
  - 提交：`affa30e feat: add similarity matching correction layer to import pipeline`。
  - 变更原因：为 OCR 导入提供基于已有题库的相似题建议，提升人工审核效率。

- **AI OCR Correction Layer 接入导入管线**
  - 新增 `backend/app/features/ocr_correction.py`，位于 `normalize_text` 与 `analyze_structure` 之间。
  - 自动检测 OCR 噪声信号（乱码字符、短行、缺失题号、选项碎片化），噪声超阈值时调用 DeepSeek AI 修复。
  - 使用独立 token budget，auto 模式下仅在检测到噪声时触发，AI 不可用时静默降级。
  - `pipeline_orchestrator` 已插入 `ocr_correction` 阶段并输出诊断信息。
  - 新增 `ocr_correction` system prompt（`backend/app/ai/prompts.py`）。
  - 20 项回归测试通过。
  - 提交：`e88a33b feat: add AI OCR Correction Layer to import pipeline`。
  - 变更原因：提升 OCR 导入成功率，修复换行错乱、选项错位、题号缺失等噪声问题。

- **OCR 结构分析接入导入主链路完成**
  - `DocumentStructureAnalyzer` 已接入图片导入管线，结构结果会传给 `split_questions(..., structure=structure)` 与 `match_answers(..., structure=structure)`。
  - `SEPARATED` 场景下，切题阶段会跳过纯答案页，避免答案页被重新切成假题目。
  - `answer_pages` 统一返回真实页码 `page`，不再使用 `block_index`，以便答案匹配与页码语义一致。
  - 结构分析补齐空输入诊断字段：`diagnostic_reason`、密度统计、OCR 噪声计数与布尔型存在标记。
  - 相关回归测试已补充并通过。
  - 变更原因：同步已完成的 OCR 结构分析与导入链路增强；本次仅更新文档，不改业务代码。

## 2026-06-01

- **OCR 图片导入诊断与失败分类完成**
  - 图片上传入队前校验 `OCR_ENABLED` 与 PaddleOCR 依赖可用性，避免后台任务延迟失败。
  - 图片导入状态保留 OCR 运行时诊断、原始/清洗文本预览、长度/行数差值、OCR stats 与切题诊断。
  - 切题诊断新增 `normalized_block_count`、`text_block_count`、`raw_question_count`、`raw_questions_preview`、`failure_reason`，fallback 区分 `text_present_but_no_question_boundary` / `no_text_blocks` 并标记 `fallback_created`。
  - 图片管线失败分类为 `ocr_empty_text`、`text_present_but_split_failed`、`missing_options`、`pipeline_failed`，审核边界不变：仍全部进入 `question_imports` 后人工确认。
  - 变更原因：同步已完成的 OCR image import diagnostics classification；本次仅更新文档，不改业务代码。

- **OCR 图片导入可靠性 P0/P1 完成**
  - 图片导入状态响应现在会返回 OCR 诊断与切题诊断：原始/清洗后文本长度、行数、预览、长度差值；清洗后为空时会标记 `ocr_empty_after_cleaning`。
  - 管线在“有规范化文本但找不到题号边界”时会生成低置信度 fallback 审核项，避免整批静默丢失。
  - 题目切分增强支持圈号前缀选项、紧凑 inline 选项与连续题号边界识别，文本标准化会更保守地保留结构化选项行。
  - OCR 图像预处理补充 `ImageOps.exif_transpose()`，减少手机拍照方向异常导致的识别偏差。
  - 变更原因：同步已完成的图片导入可靠性增强与回归验证结果；本次仅更新 OCR / 导入相关文档，不改业务代码或测试。

## 2026-05-31

- **文档整理与关键文档同步**
  - 对齐 `CLAUDE.md` 与当前 docs 索引，明确 App 仍坚持微信 openid + JWT、无传统账号系统；Admin RBAC 属于后台管理域，不改变 App 登录模型。
  - 同步 `question_imports` 当前字段：审核元数据、AI 辅助导题字段与数学公式图片化 `math_regions`，并强调 AI 结果必须进入暂存区人工审核。
  - 同步 AI 学习引擎端点：`/ai/explain`、`/ai/recommend`、`/ai/report`、`/ai/analyze-mistake`，记录 token 限额与基础 AI 服务剩余缺口。
  - 更新 OCR/导入文档中 Level 1 题目去重与文件级去重边界，避免把已实现题目 hash 去重误写成未实现。
  - 未删除文档：本次未发现可在当前证据下安全删除且不影响索引的明确冗余文档；保留不确定文档并通过索引限定用途。
  - 变更原因：执行 docs 目录整理任务，优先编辑现有关键文档，不修改业务/配置/测试代码。

- **Redis-backed 图片导入状态完成**
  - `GET /api/v1/import/pipelines/{pipeline_id}` 按 legacy `get_pipeline_status` → Redis `import:image:pipeline:{pipeline_id}` → 同进程 `_image_pipeline_store` 查询，只有 legacy 与 image 状态都缺失时返回 404。
  - 图片状态写入先更新内存，再 best-effort 写入 Redis，TTL 86400 秒；Redis 支持跨 worker 短期状态共享与 TTL 内重启恢复。
  - `REDIS_URL` 未配置或 Redis 不可用时回退为同进程内存状态，不保证跨 worker / 重启恢复。
  - 图片导入终态为 `completed` / `failed`，非终态包括 `queued` / `ocr_running` / `parsing`；前端仅应在终态停止轮询。
  - 生产 Docker Compose 默认注入 `REDIS_URL=redis://redis:6379/0`。
  - 变更原因：同步已完成的 Redis-backed image import status 实现；受影响文档为 `docs/backend/API_SPEC.md`、`docs/architecture/OCR_FLOW.md`、`docs/ai/OCR_STRATEGY.md`。

## 2026-05-30

- **题库 Level 1 完全重复检测完成**
  - 导入阶段 `question_imports` 新增 `question_hash`、`duplicate_status`、`duplicate_of_question_id`、`duplicate_of_import_id` 字段；正式题库 `questions` 新增 `question_hash`。
  - 发布 / 审核通过阶段按 `subject + question_hash` 做完全匹配拦截，避免重复题进入正式题库。
  - 新增 Alembic migration `j1f2a3b4c5d6_add_duplicate_question_hash_fields.py`，并补充启动补列逻辑。
  - 审核队列、批次详情与 admin import schema 返回重复相关字段；日志统一使用 `[DuplicateCheck]`。
  - 变更原因：同步题库去重已实现状态；受影响文档为 `docs/backend/DB_SCHEMA.md`、`docs/ai/STANDARDIZATION_FLOW.md`、`docs/architecture/OCR_FLOW.md`、`docs/backend/API_SPEC.md`、`docs/admin/ADMIN_API_SPEC.md`、`docs/admin/DB_SCHEMA_ADMIN.md`、`docs/admin/REVIEW_FLOW.md`。

- **Admin Phase 7: 后台 AI 解析设置与全局月度额度完成**

- **Admin Phase 6: Next.js Admin Dashboard 前端主要实现完成**
  - 新增 `admin-frontend`，使用 Next.js 16、React 19、React Query、TanStack Table、Zustand、Recharts 与 Tailwind CSS 4。
  - 页面覆盖 `/dashboard`、`/login`、`/app-users`、`/admin-users`、`/questions`、`/review`、`/roles`、`/audit-logs`。
  - Phase 6 前端仅消费 `/api/admin/v1`，不修改后端 API、DB schema 或权限语义。
  - 修复 build/lint 问题，并同步 audit-log 查询参数别名：`pageSize`、`resourceType`、`from`、`to`。
  - 已通过 `npm --prefix admin-frontend run lint` 与 `npm --prefix admin-frontend run build`。
  - 变更原因：同步 Admin Phase 6 前端实现状态与文档边界；受影响文档为 `docs/admin/README.md`、`docs/admin/PHASE_PLAN.md`、`docs/frontend/ADMIN_UI_RULES.md`。

## 2026-05-29

- **Admin Phase 5: 审计日志与统计后端完成**
  - 新增 `GET /api/admin/v1/audit-logs` 与 `GET /api/admin/v1/audit-logs/{id}`，支持多维过滤、分页、默认近 183 天与 1 年跨度限制。
  - 新增 `GET /api/admin/v1/dashboard/overview`、`/daily`、`/questions-stats`，覆盖总览、每日趋势与题目分布统计。
  - Dashboard overview 使用现有 FastAPI `app.core.cache`，支持 TTL 抖动与防穿透锁；Redis 不可用时降级直查 DB。
  - 变更原因：同步 Admin Phase 5 后端实现状态与实际 FastAPI/SQLAlchemy 方案；受影响文档为 `docs/admin/*` API、审计日志与 Redis 规划。

## 2026-05-24

- **Stage 11: 刷题系统重构** — PracticeRecord 从会话级改为逐题记录
  - 新增 `GET /practice/questions` 支持随机/顺序模式 + 知识点筛选
  - 新增 `POST /practice/submit` 单题提交（大小写不敏感判题）
  - 新增 `POST /practice/batch-submit` 批量提交
  - 新增 `GET /practice/stats` 刷题统计（含连续天数）
  - 新增 `GET /questions/{id}/detail` 含答案详情（答后可见）
  - 答错自动同步错题本，错题重做触发 SM-2 更新
  - 小程序刷题页支持随机/顺序模式切换
- 文档结构重构：将 `/docs` 和 `/prompts` 按职责分类，建立 AI 工程化文档体系
- 新增导入管线开发 Prompt（stage1-9）
- 新增 features/ 目录架构设计

## 2026-05-22

- CURRENT_ARCHITECTURE.md 基于代码真实状态更新
- 记录 API 端点总数（47个）和已知技术债务

## 更早

- MVP 核心功能开发完成
- 各阶段开发文档归档到 `docs/achieve/`

---

## 相关链接

- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/project/ROADMAP.md|ROADMAP]] — 现行范围
- [[docs/project/DEPLOY_PLAN.md|DEPLOY_PLAN]] — 部署与运维
- [[docs/project/BUGS_HISTORY.md|BUGS_HISTORY]] — 缺陷历史归档
