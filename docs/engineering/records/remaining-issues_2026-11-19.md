# 剩余文件与遗留问题治理（2026-11-19）

范围：用户要求提交剩余文件并处理遗留问题。基线为 main `354483ea`；只进行本地处理，没有 push、部署、迁移或真实数据库写入。

## 运行产物处置

提交 `f0bbef88` 增加 `*.db-shm`、`*.db-wal` 与根目录 `/error_log.txt` 忽略规则。

- `backend/postgraduate.db-shm`、`backend/postgraduate.db-wal`：SQLite 运行伴随文件，保留原位，不加入 Git，不触发 checkpoint 或数据库清理。
- `error_log.txt`：保留原位，另外备份并校验内容，避免工具错误输出反复进入待提交列表。
- `backend/service_compatibility.py`：内容是 4 行 E902 工具错误输出，并非 Python 源码；校验备份后移出源码目录，保存在私有归档 `service_compatibility.tool-error.txt`。

私有归档：`<backup-dir>/remaining-artifacts-20261119`，含原始文件与 SHA-256 清单。此处的日志不作为源码提交，也不公开分享。

## HTTP 500 响应头缺失

提交 `c5e7b668` 修复未处理异常由最外层 `ServerErrorMiddleware` 返回时，响应绕过原 CORS／安全头中间件的问题。修复前已在显式 test 配置的 synthetic 应用复现：500／INTERNAL_ERROR 保留关联编号，但缺少 CORS、安全头、生产 HSTS 和认证路径禁缓存头。

实现继续使用 Starlette 的 CORSMiddleware 和项目既有安全头策略，没有复制 CORS 算法或新增依赖。`HttpApplication` 保持 FastAPI 子类接口，调用 `super().build_middleware_stack()` 构建原生错误、遥测及退出栈，再外包安全头与 CORS；配置按实例保存，来源／Host 列表复制后使用。

关联编号在进入内部栈前规范化并写入请求 state，日志层复用同一编号。允许来源可读 500 正文及暴露的编号，拒绝来源仍不获得允许来源头。生产／非生产、认证／普通路径保持各自策略。流式响应与后台任务已经发出响应后再异常时，保留原响应和异常传播，不发送第二个 500。

明确的行为变化：CORS 预检提前由外层处理，仍有安全头与规范化编号，但不再进入原 access start/finish 日志。不为恢复预检日志增加额外追踪层。

验证环境为 FastAPI 0.162.5、Starlette 1.10.0、httpx 0.28.1、anyio 4.15.1：

- 定向 middleware／错误响应／两组架构边界：122 passed，1 条既有 httpx TestClient 弃用警告。
- 扩展 HTTP 生命周期、角色启动／关闭、题库与依赖方向：初轮 458 passed／1 failed；唯一失败是下节所列、与 HTTP 修改无关的既有静态循环依赖。
- 独立只读复核未发现提交阻塞问题；额外 synthetic 补查覆盖 Host 拒绝、普通子应用与认证子应用 200／500、WebSocket、OpenAPI、dependency_overrides 和合成遥测响应开始次数。没有连接真实遥测后端。
- Ruff、compileall、git diff --check 通过。

资料核对依次尝试社交平台、社区、GitHub 和官方说明。Firecrawl CLI 不存在，使用公开 HTTP 读取资料；社交来源被拒绝，站点页面 TLS 失败后，从官方源码仓库读取说明。最终设计依据是 Starlette 的 [CORSMiddleware Global Enforcement](https://github.com/encode/starlette/blob/main/docs/middleware.md#corsmiddleware-global-enforcement)，其明确建议将 CORS 包在完整应用之外，覆盖未处理异常生成的响应；并以本机实际锁定版本回归验证。

## 架构门禁遗留循环

扩展测试发现 `ai_learning_service → vector_retrieval_service → ai_learning_service` 的静态循环。两份服务源码与任务前 `354483ea` 逐字相同，确认不是本轮 HTTP 修复引入。反向边来自向量检索对 AI 学习服务中四个额度／Token 预留函数的引用。

提交 `8b5ba254` 将用户预算下移到 `app.services.ai_token_budget`，学习服务保留原公开导出，向量服务直接依赖新模块。迁移的 7 个定义逐 AST 与原实现一致，保留额度预留、结算、取消、记账及调用者接口；没有与 OCR 全局预算合并，没有通过延迟导入隐藏循环，也没有放宽架构基线。

增加导出兼容、账本不可用时拒绝准入、向量创建／更新／跳过以及文本嵌入失败／无效结果的预算生命周期回归。CI 精确纳入四个 nodeid，对应 9 个用例；不把需要其他环境的历史向量验收整文件加入门禁。

- HTTP／生命周期／题库／架构最终集成：460 passed，3 条既有弃用警告，原循环门禁恢复通过。
- 隔离基线的用户额度、AI 学习、账单、向量与架构回归：162 passed，没有 deselect，包含实际本地 Redis 的账本保留／过期回归。
- 全应用约定 Ruff、变更 Python 严格 Ruff、compileall 与 diff-check 通过；没有新增依赖或迁移。

初轮新增向量 fixture 有 3 个失败，已修正 SQLAlchemy 同步结果对象替身，9 个向量预算用例随后全部通过。中途主目录另一个任务编辑模型和服务，曾造成语法／模型收集错误；这些不是本轮补丁失败，因此最终 162 项在已存在的干净验证工作树与任务限定补丁上执行，未排除失败用例，也未修改并行文件。

## 最终 Git 与并行任务状态

本轮三个提交均在 main，最终 `8b5ba254`，领先 origin/main 25 个提交。main 当前签出在 `<workspace>`，源码、暂存区及未跟踪状态干净。

主目录 `<workspace>` 被另一个任务切换为 `codex/database-consistency-repair` 并继续编辑数据库一致性改动。本轮只将自己的 8 路径预算补丁迁到 main、测试及提交，再精确移除来源目录的重复任务改动，逐字确认其余并行 diff 保持一致；未提交、回退或修改另一任务的模型、迁移与服务文件。

迁移补丁、新模块和 transfer-record.json 保存在上述私有归档。验证日志位于 `<local-home>/.codex/visualizations/2026/11/19/01a1f2de-adf7-7600-8915-acf63e6abafb/remaining-issues/`。文档与任务记录保持现有 ignored 策略。

远端依赖大版本迁移、Docker 构建和微信平台验收继续沿用此前分批评估，不与本轮已复现缺陷混为已完成事项。API 规范和任务记录同步更新，继续遵循现有 ignored 文档策略。
