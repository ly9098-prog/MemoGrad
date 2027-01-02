# AGENTS.md

适用于 MemoGrad（postgraduate-ai）整个仓库。进入子目录时同时遵循沿途的 `AGENTS.md`，更具体的规则优先。Web 开发先读 [admin-frontend/AGENTS.md](admin-frontend/AGENTS.md)。Claude Code 另见 `CLAUDE.md` 和 `.claude/rules/`。

## Agent 执行与沟通约束

1. 确认当前目录、分支与工作树。用 `git status --short --branch` 识别已有改动，保留用户文件、暂存内容和其他任务的工作。
2. 先读 [README](README.md)、[项目规则](docs/project/PROJECT_RULES.md)、目标模块说明与相邻测试。用[当前实现快照](docs/project/CURRENT_STATE.md)定位代码，按当前分支的源码、配置、迁移和 OpenAPI 核实实现。生产状态以对应发布记录和实际运行证据为准。
3. 按用户目标确定影响面与验收标准。已授权的步骤直接完成，只有缺失信息影响正确性或授权范围时才澄清。遵循指定流程，保留现有质量门禁。
4. 优先复用现有模块，保持高内聚、低耦合。需要外部方案时优先核对 GitHub 上的成熟实现，评估兼容性、许可、安全、维护成本和回退方式。抽象要有真实消费者或测试收益，既有技术债按账本分批治理。
5. 用脚本和测试校验结果。改动、失败或疑点触发相关复验。交付时简述结果、实际验证、阻塞和待验收项。审查优先列出有证据的缺陷、影响和修复建议。

## 检索与排错

### 代码

- 会话开始或上下文压缩后，用 `list_projects` 或 `index_status` 确认 codebase-memory 项目根路径、分支、索引代次和状态。多工作树按实际路径选项目。索引未就绪且工具可用时用 `index_repository` 重建。
- 默认按 Verify 核查。用 `search_graph` 定位符号，`trace_path` 追踪相关调用方向，`get_code_snippet` 核实实现。复杂关系用 `query_graph`，架构概览用 `get_architecture`。快速定位的 Scout 结果标为初步结论，要求全量审计时按 Auditor 核对范围、双向关系和分页。
- 路径确定后，用 `check_index_coverage` 一次覆盖所有证据路径。判断缺失或完整性时加上目录范围并读完相关分页。对过期、跳过、排除、解析不全或未知的部分，按路径和缺口直接核对源码。字符串、配置、脚本或图谱信息不足时可用定向 `rg`。说明影响结论的覆盖限制。
- 委派前先查图谱和覆盖，交接核验级别、项目与代次、范围、查询和分页进度、符号与调用链、路径缺口、已查源码及待解问题。工具不可用时按给定证据核对源文件并说明限制。

### 文档

- 项目知识库和 Wiki 统一指向 `docs/`。从[知识库首页](docs/README.md)、[总索引](docs/INDEX.md)或 `docs/topics/` 进入，在仓库根执行 `python3 scripts/docs/kb.py search "关键词"`，按结果读取正文。外部 Wiki、历史审计和计划仅供追溯。
- API、数据库、AI/OCR、客户端规则和部署变化按[维护规范](docs/MAINTENANCE.md)同步对应正文。保留历史证据，用日期和替代文档标明更正。区分源码实现、测试结果与生产发布，缺少证据时标注“待确认”或“未验证”。

### Bug 修复

1. 先查 [BUGS_HISTORY](docs/project/BUGS_HISTORY.md) 和同类记录，部署问题另查 [DEPLOY_BUGS_HISTORY](docs/project/DEPLOY_BUGS_HISTORY.md)。采集脱敏错误、触发条件和最小复现。
2. 外部检索依次查社交媒体、技术社区、GitHub、官方文档。来源不可用或无相关结果时进入下一项。疑难或复发问题先检索再修复，API 和版本行为用对应版本的官方资料与本地复现核实。重要建议交付前联网复核。
3. 同一问题连续两次修复或假设验证失败后，换输入、调用层级、最小复现或环境对照，记录已排除的假设和新证据。仍有疑点时请其他可用模型独立挑错，验证后采纳。缺少其他模型时如实说明并用可执行验证收敛。
4. 修复根因，覆盖必要的上游数据、接口与调用方，补相应回归测试。修复后在对应问题记录中写明根因、影响面、处理方式、验证和发布状态。

## 数字快捷指令

用户单独发送下列数字时，按当前任务范围执行对应动作。

| 指令 | 动作 |
|---|---|
| `101` | 推送：检查分支与远端状态后，普通推送当前分支 |
| `110` | 提交并推送：提交相关变更后，普通推送当前分支 |
| `111` | 提交：审查变更并创建 Git commit |
| `222` | 代码审查：检查质量、缺陷、安全和回归风险 |
| `333` | 测试：运行相关测试和验证检查 |
| `444` | 实施：继续功能开发或执行既定计划 |
| `551` | 修复并提交：修复问题、完成验证后创建 Git commit |
| `555` | 修复：诊断并解决现有问题 |
| `666` | 状态：检查项目进度、Git 状态和遗留问题 |
| `777` | 总结：归纳变更、决策和剩余工作 |
| `888` | 安全审计：识别安全漏洞和风险 |
| `990` | 合并但不清理分支：合并已确认分支并推送改动；不删除任何分支，也不清理工作树（需要清理时另用 `999`） |
| `999` | 合并并清理：合并已确认分支、推送改动、删除已合并分支，并在备份未提交改动后清理工作树 |

`110 = 111 + 101`，`551 = 555 + 111`。`990` 与 `999` 的合并和推送步骤相同，但不删除分支、不清空工作树；需要清理时再执行 `999`。执行 `999` 前确认目标分支及各工作树的未提交改动，清理前备份并核实可恢复性，可用 `git stash --include-untracked` 保存受跟踪和未跟踪的改动。另行保护受忽略规则影响的本地文件。

## 模块与开发边界

| 目录 | 职责与约定 |
|---|---|
| `backend/` | Python 3.11+、FastAPI、异步 SQLAlchemy、Alembic。`app/api/` 负责协议与参数校验，业务逻辑放 `app/services/` 或 `app/features/`，模型和响应契约分别在 `app/models/` 与 `app/schemas/`。 |
| `admin-frontend/` | 用户 Web 和管理后台共用 Next.js App Router 工程。使用 strict TypeScript、TanStack Query、Zustand 与 Tailwind CSS。按锁文件核对依赖版本，先读已安装 Next.js 的相关本地指南，复用现有 API client、组件、权限与会话逻辑。 |
| `miniprogram/` | 原生微信小程序。遵守主包、分包和媒体体积预算，保持环境选择和[渲染不变性](docs/frontend/render-invariant.md)。新增图标按项目规则复用 `assets/icons/` 并记录授权。 |
| `deploy/` | 单节点 K3s 工具、Nginx、备份与旧 Compose 回退资料。生产操作按[运维手册](docs/operations/README.md)执行。 |

- **后端**　沿用既有 Pydantic、分页、错误、日志与事务契约。新增 Python 代码使用类型注解，按 `backend/ruff.toml` 检查。新增或拆出的业务模块遵循 300 行/文件、50 行/函数预算，既有超限模块按实际维护问题治理。
- **身份与权限**　普通用户以 `users.id` 持有学习数据，`user_auth_identities` 承载小程序微信、已验证邮箱、GitHub、可选账号密码与受开关控制的网站微信。`users.openid` 仅作迁移兼容。小程序登录使用微信。Admin 使用独立账号、JWT、Cookie、RBAC 和审计，禁止管理员自注册。Public API 为 `/api/v1`，Admin API 为 `/api/admin/v1`。共享只读入口遵守既有白名单和响应裁剪。
- **账号关联**　普通用户账号统一须双端明确同意并通过冲突检查，仅迁移白名单内的数据。禁止自动合并与覆盖。管理员关联仅通过有效映射动态提供受限 App 权限，学习身份和 Admin 登录凭据保持隔离。详见[多身份认证](docs/auth/multi-identity-auth.md)。
- **数据一致性**　跨环境同步必须用 `sync_uuid` 匹配，严禁按本地 numeric ID 修改生产记录。科目归属以 `knowledge_points` 为准，题目关联由 `question_knowledge_points` 维护，SM-2 调度以 `review_schedules` 为准。表结构变更使用 Alembic，复杂查询先核对数据量与执行计划。
- **导入与审核**　导入遵循 `question_imports` 暂存和人工确认。管理员 CSV 直导是既有例外，`question_csv_import_service.py` 可直接写入 `questions`，仅限现有授权入口。禁止扩展例外或借此让 AI/OCR 结果绕过审核。OCR 自动纠错顺序为 PaddleOCR-VL → OpenAI-compatible LLM → 规则回退，保留安全和质量门禁。详见 [OCR 流程](docs/architecture/OCR_FLOW.md)。
- **AI**　核心刷题须能在 AI 不可用时运行。实际模型、地址和凭据经 Admin API 管理，存于 `admin_ai_model_configs`，密钥由 `AI_CONFIG_ENCRYPT_KEY` 加密。模型软删除并保持 ID 稳定。运行时 Prompt 在 `backend/app/ai/prompts*.py`，变更时同步版本、缓存兼容与回归测试。开发 Prompt 在 `prompts/`。
- **范围**　遵守项目规则中的明确禁项，包括擅自引入 LangChain、LlamaIndex、微服务、集群扩张、社区和排行榜。保持现有单节点部署边界。

## 客户端协议与登录发布

小程序、用户 Web、Admin 共用工程或后端涉及协议、登录、构建及部署时，先读[客户端协议版本与登录发布检查](docs/operations/client-consent-release.md)。每次发布固定 tag 的完整 SHA，核对实际客户端包、前端构建参数/镜像标签、后端有效配置及服务器预检工具版本；未知或不匹配先解决再发布。协议日期不随应用版本自动递增，`NEXT_PUBLIC_*` 不能靠运行时改环境修正。协议升级先评审旧客户端兼容、维护切换与回退组合，保留用户主动重新同意。发布后分别验收小程序、用户 Web 和 Admin 实际登录及受保护页面；健康检查 200 不代表登录通过，普通用户协议校验也不等于 Admin 登录契约。

## 按改动选择验证

依赖安装与本地启动见 [README 本地启动](README.md#quick-start)。在对应模块目录运行命令，使用隔离测试环境、合成数据和测试配置。后端测试依赖可在虚拟环境执行 `python -m pip install -e ".[test]"` 安装。

| 改动 | 工作目录 | 验证要求 |
|---|---|---|
| 后端 | `backend/` | `python -m compileall -q app`、`ruff check app/ --ignore I001,F401,N818`、对改动的 Python 文件执行严格 `ruff check`，再用 `APP_ENV=test python -m pytest` 显式指定受影响的测试路径。全量入口为 `APP_ENV=test python -m pytest tests/ -q`。 |
| API、模型、迁移、队列、OCR、权限 | `backend/` | 补对应的 API、集成或回归测试。迁移检查 `alembic heads`，在隔离库验证升级。依赖 PostgreSQL/pgvector、Redis、OCR、GPU 的用例按 `pytest.ini` 和 CI 配置准备环境。 |
| Web / Admin | `admin-frontend/` | 按锁文件用 `npm ci` 安装依赖。执行 `npm run typecheck`、`npm run lint`、`npm run test`。涉及构建时用 `npm run check` 一次完成前三项和 `npm run build`。 |
| 小程序 | `miniprogram/` | 按改动选取 `node tests/test-config-resolution.js`、`node tests/test-render-invariant.js`、`node tests/render_regression/run.js` 和相关专项脚本。页面或渲染变化还需微信开发者工具编译、模拟器与真机验收。 |
| 知识库 | 仓库根 | 修改正文后依次执行 `python3 scripts/docs/kb.py build` 和 `python3 scripts/docs/kb.py check --strict`。`docs/_meta/` 生成文件由工具维护。 |
| 发布工具 | 仓库根 | 执行 `python3 -m pytest deploy/k3s/tests -q`，按 CI 准备工具依赖。工作流变更核对触发条件、权限与相关门禁。 |

`backend/pytest.ini` 的默认 `testpaths` 只覆盖部分目录。新增、移动或重命名纳入 CI 的测试时，同步 [.github/workflows/ci.yml](.github/workflows/ci.yml) 的固定清单并核对 Deploy 分组。可靠性门禁另见 [reliability.yml](.github/workflows/reliability.yml)。按实际执行结果报告通过、失败、跳过及环境限制。

## Git、敏感信息与生产操作

- **提交与推送**　按用户授权分别执行。提交前检查 `git status`、`git diff --check`、`git diff --cached --check` 和暂存差异，仅提交任务相关文件。按[提交规范](docs/COMMIT_RULES.md)使用 Conventional Commits，保留维护者 Git 身份，禁止添加自动生成的 AI 署名或 attribution trailer。推送前核对分支和远端，使用普通 `git push`。
- **保护工作区**　禁止用 `git reset --hard`、`git checkout --` 等命令覆盖用户改动。历史重写、强推、删除用户文件和破坏性清理均须明确授权。删除数据、卷或备份前确认影响范围及可恢复备份。
- **敏感信息**　通过 `.env.example` 核对配置项，示例使用占位符。真实 Token、密码、AppSecret、AI/OCR 凭据、私钥和生产连接串禁止进入源码、文档、测试、日志、截图或提交。排除真实 `.env`、证书、数据库、备份、日志、缓存、虚拟环境、`node_modules`、`.next` 和构建产物。
- **发布入口**　生产部署、迁移、重启、配置修改及生产数据操作须单独授权。发布 GitHub Release 可触发 [Publish Container Images](.github/workflows/publish-images.yml)。生产部署通过 [Deploy](.github/workflows/deploy.yml) 在 `main` 上手动选择语义化版本标签，核对目标提交和门禁，再经受限 SSH 网关发布固定 digest 镜像。详见 [GitHub Actions 发布手册](docs/operations/k3s-github-actions.md)。
- **生产运行**　单节点 K3s 使用内置 SQLite 存放控制面数据，业务使用 PostgreSQL/pgvector 和 Redis。生产后端采用 `APP_ENV=production`、`DEPLOYMENT_PROFILE=cloud_api`，HTTP、worker 和 scheduler 独立运行。普通镜像发布只更新镜像，Schema、清单、配置和恢复另走维护流程。按手册确认停写、备份、回退条件与发布后验收。
- **故障与回退**　失败时先核对发布结果、阶段和待处理标记，再依手册恢复。保留受限网关和 `deploy/k3s/.generated/ACTIVE` 保护。`deploy/scripts/deploy.sh` 与 `deploy/docker-compose.prod.yml` 仅作旧环境回退资料。生产日常操作禁止 `docker compose down`、`docker compose build --no-cache`、`docker system prune -a` 和删除 volume。
