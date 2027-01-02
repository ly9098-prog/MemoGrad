# 部署方案：K3s 当前入口与旧 Compose 回退参考

> 更新时间：2027-01-02（当前生产入口、运行版本与迁移 head；历史发布条目保留原日期）
> 当前生产入口（2026-12-27 起）：单节点 K3s。运行、发布与回退见 [operations/README.md](../operations/README.md)、[GitHub Actions 发布单节点 K3s](../operations/k3s-github-actions.md) 和[单节点 K3s 迁移运行手册](../operations/k3s-single-node-migration.md)。本文保留生产架构、环境变量与旧 Compose 回退流程；Compose／`deploy.sh` 命令仅在明确回退时使用。
> 当前迁移事实（2027-01-02 仓库与生产核验）：Alembic head 为 `v41_review_schedule_mastered_at`，迁移源文件 160 个；生产库已于 2027-01-01 由 `v38_notification_channels` 经 v39/v40 维护迁移升至该 head，2027-01-02 的 `v5.6.7` 为纯应用镜像发布、无 Alembic 迁移。下文顶部滚动发布条目是历史记录，完整发布/回滚标签见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)；旧条目中的 `v33`、`v38` 是当时状态，不代表当前 head。
>
> **当前状态（2027-01-02）：** 生产运行 `v5.6.7`，tag revision 为 `1560a2167336a568d938bca1754e973a76f874eb`（annotated tag object `0c2963ad4bc35f5ac786f1294a02ece7d4d427cc`），release_id 为 `53244973429-1`；Deploy `53244973429`（`main`、`image_transport=offline`）于 2027-01-02 03:56:28 UTC 触发、07:30:50 UTC 成功，`result.json` 为 `status=succeeded`/`stage=complete`/`elapsed_seconds=65`。本次为纯应用镜像发布、无 Schema 迁移，`CURRENT_IMAGE_RELEASE` 指向 `actions-53244973429-1`，无 `PENDING_RELEASE`；8 个 Deployment 与 Pod 就绪、0 重启，`alembic_version` 保持 `v41_review_schedule_mastered_at`，内部 readiness 与公网五项入口均通过。`#85` 的 `render.py`、nginx 模板与 `forwarded_allow_ips` 属清单/配置层变更，普通镜像 Deploy 不使其生效；同日维护窗口已重新渲染并应用相应清单，`--forwarded-allow-ips` 收紧为固定网段、`/api/internal/` 60r/m 限流与 Admin 404 生效，镜像与 tag 未变。上一版 `v5.6.6`（`f2029feca`，Deploy `53075717209`，release_id `53075717209-1`，`elapsed_seconds=57`）与 `v5.6.5` 作为生产基线保留；`v5.6.6` 发布前的 Deploy `53015628874`（schema 预检因生产 v38 与候选 heads v41 不一致被拒绝）与 Deploy `53068012497`（upload 阶段 120 秒无字节进度失败）均未停写、无 `PENDING_RELEASE`，v38→v41 维护迁移于 2027-01-01 01:15:40–01:16:24 UTC 完成（停机约 44 秒）。生产发布入口是 `.github/workflows/deploy.yml` 的手动 Deploy，默认 `offline` 传输，`registry` 模式仍为可选且尚未做生产验收。服务器侧 `release.py` 仍为包含角色健康协议 1 预检的 `2e5feebf…` 版本，`deploy_gateway.py` 保持 `810fc992…`，`v5.6.6` 与 `v5.6.7` 均无部署工具、配置或网关变更；健康检查与角色健康协议 1 沿用 `v5.6.3` 已部署基线。
>
> **以下为旧 Compose 时期滚动发布记录，仅供历史追溯；当前生产状态以本节摘要、[DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md) 和 K3s 发布手册为准。**
> 2026-12-03 15:21（Asia/Shanghai）：按“提交并部署”发布首页四科掌握度可靠证据聚合 `e2ae0199`。整科分数与置信度改为只聚合达到 `0.3` 门槛的知识点，并要求至少 3 个可靠知识点；计组生产投影由“样本积累中”恢复为 `44% / 持续巩固`。标准 `deploy.sh update` 替换 app/worker/scheduler 并重建 reload Nginx，三容器 running、`restart=0`、app healthy；运行源码哈希一致，内部 readiness 未降级，三个公网 health 入口 200，Alembic 无迁移，近段日志无错误。证据 `<backup-dir>/study-hub-mastery-e2ae0199-20261203-151921/`，回滚标签 `deploy-{app,worker,scheduler}:before-study-hub-e2ae0199-20261203-151921`；`.deploy-backend-revision=e2ae0199`。
> 2026-12-01 03:19（Asia/Shanghai）：按“提交然后更新部署”发布练习结果与详情预览后端边界。功能修订 `86d1e1cb` 为题目详情接口增加可选作答版本校验；部署验收同时发现 Gunicorn 26 未使用的控制套接字在非 root 容器启动时报权限错误，提交 `b9542f08` 显式关闭该套接字。标准 `deploy.sh update` 缓存构建并替换 app／worker／scheduler，三容器 running、`restart=0`、app healthy，源码与配置哈希一致；内部 live／ready 200 且 `degraded=false`，三个公网 health 入口 200，OpenAPI 参数契约通过，近段日志无 ERROR／Traceback。Alembic current/heads 均为 `v33_detached_wechat (head)`，无迁移；受保护配置哈希未变。证据 `<backup-dir>/practice-result-review-86d1e1cb-20261201-031452/`，回滚标签 `deploy-{app,worker,scheduler}:before-practice-result-review-86d1e1cb-20261201-031452`；`.deploy-backend-revision=b9542f08`。小程序未上传或发布。详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
> 2026-11-30：按用户要求发布错题完整题组导航后端 `177f9159`（含 `33e40bae`），复用任务流 SQL 分组并清理重复死代码；标准 `deploy.sh update` 完成 app／worker／scheduler 和 Nginx 更新，三角色 running、restart=0，readiness 未降级，四文件运行哈希一致，受保护配置未变，无数据库迁移。本地后端 152 项、小程序 418 项通过。备份证据 `<backup-dir>/wrong-navigation-20261130/`；后端标记 `.deploy-backend-revision=177f9159`。未发布小程序。详见 [审查与发布记录](../architecture/wrong-book-navigation-deploy_2026-11-30.md)。
> 2026-11-30 05:20（Asia/Shanghai）：按“清理服务器磁盘空间，镜像构建缓存不能清，旧备份可以清，悬空镜像可以清和部署无关的内容可以清”执行深度清理。删除 211 个历史版本镜像标签与 2 个悬空镜像层、2 个遗留 `memograd-frontend` 镜像、2 个 2 年前 `deploy-nginx` 旧标签（235→15 个镜像）、4 个 8 天前退出的测试容器、4 个无引用的匿名遗留卷（381MB）、无脚本引用的 `deploy-backup:latest`、`/data/build` 旧前端构建产物（126MB）与 7 天前 `/tmp` 临时脚本；`logrotate -f` 轮转并把 `messages`/`secure`/`cron` 截断至最近 2MB，journal 回收至 64M，`/var/log` 523MB→93MB。**Docker 构建缓存未清理**（297 条 / 11.06GB），业务卷、`<backup-dir>` 最新两版证据与 postgres/redis 备份、`<deploy-root>` 部署目录均保留。根盘 89%（4.8G 可用）→ 55%（19G 可用），释放约 14GB。8 个业务容器 running、`restart=0`；公网 health 与两域 `/practice`、`/mistakes` 均 200；容器内 live/ready 200 且 `degraded=false`；postgres、redis 正常；日志 0 error。证据 `<backup-dir>/disk-cleanup-20261130-0511/`。未重启服务、未改动部署与配置。
> 2026-11-30 05:10（Asia/Shanghai）：按“需要”授权提交并发布刷题恢复与错题复习缺陷修复。前端 `c3c56d0a` 修复退出后自动开局、交卷后仍提示未交卷、`return_to` 控制字符可跳外域、退出丢当前题用时、草稿 token 过期仍可恢复等问题，并抽出 `question-images`/`question-text`/`practice-prefs` 共享模块、清理 8 类死代码；后端 `56bada81` 为 `/wrong-questions` 增加 `due_only` 并复用到期子查询，前端改为单次 100 条按一级科目分组，消除跨科目复习失败。采用本机生产构建 + 服务器轻量镜像：镜像 `sha256:dfd113f22bb6065062ae7467bf047d6a9542cfbf4ed38a0c6bf05b95f1cc34ed`，BUILD_ID `O-Yku23Fk_Mv_zDvo1NMb`，admin/web running、`restart=0`。8 个公网入口正常、18/18 域名边界通过、`/practice` 15 个与 `/mistakes` 16 个 JS 三方哈希一致；无会话浏览器均正确重定向登录页且无 JS 异常；Alembic `v33_detached_wechat (head)` 无迁移；app/worker/scheduler 由标准 `deploy.sh update` 替换、`restart=0`、app healthy。按“保留最新两版 + postgres/redis”清理旧备份 898MB 并 vacuum journal 126.8MB，根盘 90%→89%（4.8G 可用）；未清理 Docker 镜像构建缓存，未删除运行镜像与卷。证据 `<backup-dir>/learner-review-fixes-c3c56d0a-20261130-0457/`，回滚标签 `deploy-{admin,web}:before-learner-review-fixes-c3c56d0a-20261130-0457`；`.deploy-revision=c3c56d0a`。未推送、未部署小程序。详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
> 2026-11-30 03:16（Asia/Shanghai）：按“移到图示的居中位置”发布前端 `571c4d0d`，将练习页返回顶部按钮从贴右缘改为与右侧 292/320px 练习侧栏中线对齐，移动端保持视口居中。生产浏览器在 1920/1440/1280/1024 宽度下实测按钮中心与侧栏中心一致，390px 移动端居中；3 秒自动隐藏和点击回顶正常。镜像 `sha256:7e39ecbb0edc06948172607fcb8a6ff391f3172877fb988811291de1c62234e2`，BUILD_ID `Nu-UbiPH5hQFT7aO9PaQy`，admin/web running、`restart=0`。8 个公网入口 200、18/18 域名边界通过、15 个 JS 三方哈希一致；无数据库迁移，其余 6 个服务与受保护配置未变。证据 `<backup-dir>/back-to-top-align-571c4d0d-20261130-0309/`，回滚标签 `deploy-{admin,web}:before-back-to-top-align-571c4d0d-20261130-0309`；`.deploy-revision=571c4d0d`。未推送、未部署小程序。详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
> 2026-11-30 03:00（Asia/Shanghai）：按“修复报错”“提交并更新部署”发布后端 `a958f86b`，修复 `POST /api/v1/practice/batch-submit` 的 `QuestionRevisionView` 无 `id` 异常。批改、PracticeRecord 落库、错题诊断统一改用 `question_id`；标准 `deploy.sh update` 缓存构建并替换 app/worker/scheduler，重建 Nginx 并 reload，三容器 running、`restart=0`，app healthy。真实生产批量提交请求由 500 恢复为 200（359ms）；三个公网 health 入口 200；app/worker/scheduler 近 10 分钟 ERROR/CRITICAL/FATAL/Traceback/AttributeError 均为 0；Alembic `v33_detached_wechat (head)` 无迁移。镜像 app `sha256:bd5d615d2d1d5be6df895ff125198c2ecceff8beed27076c10ff480581d58f82`、worker `sha256:59d35d291ae4e8e2748cd8cf76b3c910682b9e19d35fe620bb7aea58f7ef01b2`、scheduler `sha256:7026c940588ad1f0699b26028be30fbb310703858c873e9ad8d8b19a19d770`；admin/web 保持 `deploy-admin:mistakes-review-ux-4debadf5`。证据 `<backup-dir>/practice-batch-revision-a958f86b-20261130-025605/`，回滚标签 `deploy-{app,worker,scheduler}:before-practice-batch-revision-a958f86b-20261130-025605`；`.deploy-revision=a958f86b`。未推送、未部署小程序。
> 2026-11-30 02:34（Asia/Shanghai）：按“错题本英文变量中文化、公式 KaTeX 渲染、去掉按科目复习并统一 10/20/30/全部、学科下拉层级、输入框对齐”发布前端 `4debadf5`（中间版 `b5a7cba7` 已被其替换）。错题题干改为 KaTeX；移除科目复习下拉，统一按到期时间取 10/20/30/全部，同父科目子科目合并，单次最多 50 题；学科下拉父级加粗、子级 18px 缩进并显示连接线，11 项完整展示；三个筛选控件统一 40px，知识点输入增加搜索图标与清除按钮。镜像 `sha256:7933ae528f9e6e6aedef2304cbc373b4c51e3725a302e362cd559b0ba63ec027`，BUILD_ID `ImCLOHbiVlkGkokV4kyZ7`，admin/web running、`restart=0`。8 个公网入口 200、18/18 域名边界通过、16 个 JS 双域与本地哈希一致；生产浏览器实测 30 道到期题统一进入练习、30 个唯一题目 ID、控制台错误 0。无数据库迁移，其余 6 个服务与受保护配置未变。证据 `<backup-dir>/mistakes-review-ux-4debadf5-20261130-0232/`，回滚标签 `deploy-{admin,web}:before-mistakes-review-ux-4debadf5-20261130-0232`；`.deploy-revision=4debadf5`。详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
> 2026-11-30 02:02（Asia/Shanghai）：按“刷题设置页偏小、01/02/03 比例不协调、错题层级与右侧跳转、发布后清理旧备份”发布前端 `7fe8667c`。设置页宽度扩至 1400px，高屏按 `3.2:3:1` 分配三段高度，1920×1080 实测 380/359/147 且无滚动，1280×800 仍无滚动；错题组头/题干/元信息拉开层级，整行可点开详情，右侧“复习顺序”可跳转到任务流分组，英文错因代码改为中文。镜像 `sha256:9d56428d965075be31ff1c4ee6db57066869e39230f56a560423c8bb389597d3`，BUILD_ID `WFoK6s-HN2MAqzzVL7T17`，admin/web running、`restart=0`。8 个公网入口 200、18/18 域名边界通过、15 个 JS 双域与本地哈希一致；无数据库迁移，其余 6 个服务与受保护配置未变。旧备份清理释放约 904MB，`<backup-dir>` 降至 682M，根盘可用 5.5G（87%）；Docker 构建缓存、运行镜像和卷未清理。证据 `<backup-dir>/practice-layout-7fe8667c-20261130-0158/`，回滚标签 `deploy-{admin,web}:before-practice-layout-7fe8667c-20261130-0158`；`.deploy-revision=7fe8667c`。详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
> 2026-11-30 00:51（Asia/Shanghai）：按“退出返回练习配置页、题量滑块手型、错题按科目分级”发布前端 `13ad7d09`。练习退出改为回到 `/practice` 并展示可恢复草稿卡，深链 `return_to` 保持；滑块根/轨道/手柄统一手型；“全部错题”按科目分组并显示组内题数，组内卡片去掉重复科目名，分页 20→50。采用本机生产构建 + 服务器轻量镜像，镜像 `sha256:44c2706d86c6f19469704521b7fafe901ea7fe881cf09f208d8f1675657cb290`，BUILD_ID `ONo3RWasPZpOC8LFiqSyK`，admin/web running、`restart=0`。8 个公网入口 200、18/18 域名边界通过、15 个 JS 双域与本地哈希一致；无数据库迁移，其余 6 个服务与受保护配置未变。证据 `<backup-dir>/practice-exit-group-13ad7d09-20261130-0052/`，回滚标签 `deploy-{admin,web}:before-practice-exit-group-13ad7d09-20261130-0052`；`.deploy-revision=13ad7d09`。详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
> 2026-11-30 00:30（Asia/Shanghai）：按“配置页高度偏高出现滚动条、题目左上角文本冗余、移除底部模块、返回顶部居中放大”发布前端 `15cc2a8f`。配置页压缩章节/区块留白并把子方向改为宽屏四列，1280×800 主区域不再滚动；题目卡片仅保留序号、题型和作答状态，移除末尾“已到最后一题”块；返回顶部改为底部居中 48px。镜像 `sha256:3833dca9f842be0352179ae85e68da850536d3dcab62372a8eb66d0eaf3813b9`，BUILD_ID `WUJsCDkLebg0uCMZavoR6`，admin/web running、`restart=0`。7 个公网入口 200、18/18 域名边界通过、静态 chunk 双域哈希一致；无数据库迁移，app/worker/scheduler/postgres/redis/nginx 未替换。证据 `<backup-dir>/practice-compact-15cc2a8f-20261130-002820/`，回滚标签 `deploy-{admin,web}:before-practice-compact-15cc2a8f-20261130-002820`；`.deploy-revision=15cc2a8f`。详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
> 2026-11-30 00:08（Asia/Shanghai）：按“可以”确认科目层级预览后发布前端 `ab952e4d`。科目选择改为“父科目索引 + 子方向两列网格”，移除文件树式编号、导轨、连接线和折叠；仅同步 `admin-frontend/` 4 个文件，采用本机生产构建 + 服务器轻量镜像，镜像 `sha256:037d31971f48808bc8b8c8b69f29905e7301da6b50ac1df1416a9ce2ad10f5cc`，BUILD_ID `KS2QEb3AHKu0uwM-wo5aw`，admin/web running、`restart=0`。7 个公网入口 200、18/18 域名边界检查通过、静态 chunk 双域哈希一致；无数据库迁移，app/worker/scheduler/postgres/redis/nginx 未替换。证据 `<backup-dir>/subject-tree-ab952e4d-20261130-000707/`，回滚标签 `deploy-{admin,web}:before-subject-tree-ab952e4d-20261130-000707`；`.deploy-revision=ab952e4d`。详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
> 2026-11-29 23:41（Asia/Shanghai）：按“提交然后更新生产部署”发布前端 `9c3842d6`，交付刷题竖向答题/退出草稿不再自动开局、错题本任务流与圆环掌握度、题量滑块和布局位移修复。源文件已同步并哈希核对；因生产机内存仅 3.6G，服务器内完整 Next 构建出现高负载和短暂不可用，恢复后改用本地生产构建产物封装轻量镜像发布。admin/web 镜像 `sha256:8246cc1ef51a2824dc0d347539e9d04f17ee1549a7257a201d13fc0e62cc79e6`，BUILD_ID 均为 `oECP71e8hdrJgpKAsj7r4`，两容器 running、`restart=0`；`/practice`、`/mistakes`、登录页与 API health 均 200，18/18 域名边界检查通过；无数据库迁移，app/worker/scheduler/postgres/redis/nginx 未替换。证据 `<backup-dir>/practice-mistakes-9c3842d6-20261129-230917/`，回滚标签 `deploy-{admin,web}:before-practice-mistakes-9c3842d6-20261129-230917`；`.deploy-revision=9c3842d6`。后续前端发布优先采用本机构建产物，避免在低内存生产机执行全量构建。详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
> 2026-11-27（Asia/Shanghai）：按“提交并更新部署”发布后端ce45f9db。备份完整恢复验证后，由新镜像升级业务库至v28_practice_answer_timing并替换app/worker/scheduler；三角色运行正常、restart=0，API healthy、readiness不降级。1327条历史记录不回填；小程序未发布，仍需微信开发者工具/真机和平台发布。证据与回退见[DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
> 2026-11-26 22:35（Asia/Shanghai）：按“需要”授权发布 `ac769c8`，修复登录与身份认证审查发现的安全问题：Admin 登出幂等并撤销 refresh Cookie、移除全局账号锁定改为限流与失败突增审计、绑定 step-up、密码字节校验与 dummy bcrypt、邮箱枚举、OTP IP 计数、HMAC 限流 key、用户密码改/重置接口与 nginx 认证端点限流。执行 `deploy.sh update-all` 全量替换并重建 nginx；八容器 running、`restart=0`，健康检查、登出、新端点、限流与前端产物验证通过。无数据库迁移（`v27_user_ai_policy`），受保护配置哈希未变。回滚标签 `deploy-{app,worker,scheduler,admin,web}:before-authfix-ac769c8`；`.deploy-revision` 已更新为 `ac769c8`。详见 [DEPLOY_CHANGELOG](DEPLOY_CHANGELOG.md)。
> 2026-11-26 21:03（Asia/Shanghai）：按“需要”授权发布 `1851e35`，增强登录页消息提示的玻璃拟态质感：两层 135° 灰白渐变底（透出页面深色背景）、斜向镜面高光、方向性描边与顶部内高光、`saturate(200%) blur(32px)`，关闭按钮改为白色圆形玻璃底。仅同步一个样式文件并执行 `deploy.sh update-admin`、`update-web`；镜像 admin `sha256:2687db4ce7cef897d967452fdc5bb1a6728734bf919f826dd5a4c7b22d955df6`、web `sha256:9f41df24c2af8d023717935d9e7d9ab0a8f9d68fa82b96a17fb3547b4ef9ca89`，BUILD_ID 均为 `YJKGSz7CGzlcz-aOHI5QO`。两容器 running、`restart=0`；admin 首页/登录、用户登录、API health、Admin 滑块 start 均 200，构建产物与公网 CSS chunk 含玻璃规则；近 8 分钟日志无 error/traceback/fatal。app／worker／scheduler／postgres／redis／nginx 未替换，受保护配置哈希未变；无数据库迁移、无新增备份。证据 `<backup-dir>/toast-glass2-1851e35-20261126-2101/`，回滚标签 `deploy-{admin,web}:before-toast-glass2-1851e35-20261126-2101`。`.deploy-revision` 已更新为 `1851e35`；未推送、未部署小程序、未在 Safari 等真实浏览器验收。
> 2026-11-26 20:52（Asia/Shanghai）：按“需要”授权发布 `22f06bb`。登录页右上角消息提示改为 Apple 风格白灰玻璃拟态（`#f5f5f7` 78% + `saturate(180%) blur(20px)`、半透明白描边与顶部内高光、16px 圆角、`#1d1d1f` 正文、中性/绿/红图标、圆形静默关闭按钮、自上落入场）。仅同步一个前端样式文件并执行 `deploy.sh update-admin`、`update-web`；镜像 admin `sha256:33bab825b4995f1b10697ae1d43a190d11a2c29a1ad953aee86b19a752dd5a65`、web `sha256:75e8b779cc11f2cab97d3fb66e45330cec7d0c1cedaa8e4478075fbf8e30c460`，BUILD_ID 均为 `0JI6N6Xt-2qerULS6chl4`。两容器 running、`restart=0`；admin 首页/登录、用户登录、API health、Admin 滑块 start 均 200，构建产物与公网 CSS chunk 含玻璃模糊规则；近 8 分钟日志无 error/traceback/fatal。app／worker／scheduler／postgres／redis／nginx 未替换，受保护配置哈希未变；无数据库迁移、无新增备份。证据 `<backup-dir>/toast-glass-22f06bb-20261126-2050/`，回滚标签 `deploy-{admin,web}:before-toast-glass-22f06bb-20261126-2050`。`.deploy-revision` 已更新为 `22f06bb`；未推送、未部署小程序、未在 Safari 等真实浏览器验收 backdrop-filter。
> 2026-11-26 20:39（Asia/Shanghai）：按“需要”授权发布 `88a44ef`。滑块校验失败提示改为阿里云/腾讯云式轨内反馈（失败、刷新、频率、网络、验证中），移除独立错误块与「重新加载验证」链接，手柄失败时复位，第 2 次失败自动换图；图片加载失败改为图片区「点击重试」。仅同步两个前端源码并执行 `deploy.sh update-admin`、`update-web`；镜像 admin `sha256:b5513bef64aabf1985f57e64876590fd78ae0e1639fa58b4dc9196a427069c5f`、web `sha256:0dad8ece27610ce8a67767b30eaa0530e0afd2a2df83ffb06610bd5201c19373`，BUILD_ID 均为 `-XiFuRux9Xg07f8OVHljI`。两容器 running、`restart=0`；admin 首页/登录、用户登录、API health、Admin 滑块 start 均 200，构建产物与公网 chunk 含新提示文案且无键盘验证残留；近 8 分钟日志无 error/traceback/fatal。app／worker／scheduler／postgres／redis／nginx 未替换，受保护配置哈希未变；无数据库迁移、无新增备份。证据 `<backup-dir>/captcha-feedback-88a44ef-20261126-2037/`，回滚标签 `deploy-{admin,web}:before-captcha-feedback-88a44ef-20261126-2037`。`.deploy-revision` 已更新为 `88a44ef`；未推送、未部署小程序、未做真实拖拽失败验收。
> 2026-11-26 20:19（Asia/Shanghai）：按“提交然后将这次改动部署到服务器中”授权发布 `23c70a3`。滑块验证码弹窗改为纯白商业风格（344px 白卡、12px 圆角、浅灰滑轨 + 白色方形滑块 + 轨道文案，品牌钢蓝强调），并移除右上角「键盘验证」按钮与整个键盘面板；后端验证契约未变。仅同步三个前端源码并执行 `deploy.sh update-admin`、`update-web`；镜像 admin `sha256:6b51850cf98c24812b5ab1b2d74c2ea2ae0dd4e6a03e6e6b20d82ec804dcf896`、web `sha256:b0dddd090000fbdfd615f8896246240fe1b461e533f3878ef151d4cdeb9b6dd2`，BUILD_ID 均为 `8EjHTzfgZFEncWN3rxluE`。两容器 running、`restart=0`；admin／用户登录／API health 与 Admin 滑块 start 均 200，公网 CSS chunk 含新轨道文案、构建产物无「键盘验证」残留，近 10 分钟日志无 error/traceback/fatal。app／worker／scheduler／postgres／redis／nginx 未替换，`.env`、Compose、部署脚本与 nginx 模板哈希未变；无数据库迁移。本轮仅前端、无数据变更，未新增数据库备份；证据 `<backup-dir>/white-captcha-23c70a3-20261126-2017/`，回滚标签 `deploy-{admin,web}:before-white-captcha-23c70a3-20261126-2017`。`.deploy-revision` 已更新为 `23c70a3`；未推送、未部署小程序、未在真实浏览器完成拖拽验收。
> 2026-11-26 18:45（Asia/Shanghai）：按“将这次改动部署到服务器中”授权发布 `dd382ec0`，将 Admin／用户端滑块验证码由 `rc-slider-captcha` 替换为 `go-captcha` v2（后端 Pillow 移植 + `go-captcha-react@1.0.5`），覆盖 Admin 登录、用户登录、注册、邮箱验证码与安全设置；票据绑定域／用途／邮箱摘要／IP 摘要，新增 Admin 密码恢复滑块、注册冲突延迟到验证后、滑块校验限流作洪泛保护、OTP 按 IP 日配额与未知收件人独立池。`deploy.sh update-all` 构建并替换 app／worker／scheduler／admin／web 并重建 nginx；镜像 app `sha256:d5ad5b15520ba5112f9d9b30ce5b3a04e71844e0471ab6d4dc4da8502373456b`、worker `sha256:e317fe5ee1de04bb4ec953afc3273647abaa58f438638ed0e1dc88a307f4461d`、scheduler `sha256:fa6202631def1851a5f74721bbcec8280f640fbe0d35edc6544dcc0c7bbe2e7e`、admin `sha256:479f8e6e3eea924256b3a0474d456a71d7d42d6cf881f9956b2015326ca06de7`、web `sha256:0949302ab4d80527367a484ad2bc40a6f699e5bf861200b4da10502e3dd03f7a`，BUILD_ID 均为 `8S_Yzp8NZF3ZFC53glUX`。八个业务容器 running、`restart=0`，app／postgres／redis healthy；内部 live／ready 均 200 且 `degraded=false`，公网两域 health 200、用户／Admin `/dashboard` 200。三角色五个运行源码哈希与本地一致，新配置在 app 内生效，`/app/app/assets/go_captcha` 30 个文件；双端滑块 start 200、错误 Origin 403、伪造票据 verify 400。数据库 current/heads 均为 `v27_user_ai_policy (head)`，无迁移；`.env`、Compose、部署脚本与 nginx 模板哈希未变；日志 traceback／critical／fatal／unhandled／exception 为 0。备份 PostgreSQL `postgraduate_postgres_20261126_100541.dump`（SHA256 `e4609972ee0e6fbede5c18002ffc0a3a5e42c75d2424f5c0b45312e80a5b5020`）、Redis `redis_20261126_180545.rdb`（SHA256 `7ddd3c5f534a21b90eae7c9a29cabd02e4a333a2dc07b78208e8de97b585a2a4`）；证据 `<backup-dir>/auth-go-captcha-dd382ec0-20261126-184500/`；回滚标签 `deploy-{app,worker,scheduler,admin,web}:before-gocaptcha-dd382ec0-20261126`。`.deploy-revision` 已更新为 `dd382ec0`；未推送、未迁移、未部署小程序、未发送真实邮件、未人工完成真实拖拽验收。
> 2026-11-24 01:51（Asia/Shanghai）：按“提交并更新服务器部署”授权发布 v5.2.1 运行代码 `77f38c05`，交付稳定的错误码到 HTTP 状态映射、AI 准入拒绝统一投影，以及有界且可拒绝空内容的 AI 错题诊断投影。app／worker／scheduler 已替换为 `sha256:a77fda2dcf583ce39e95be66c438ae79fc29565a02a5a9496bf8c03c986125bb`、`sha256:085f1111b5f76c6b077b42931f50c42721b83659f65f3687f204f958075e1b01`、`sha256:a2302d82aa514e80c6863c8bcd2925cbbeb7f4bdc5cfd34fa806618f4785872e`；本轮前端源码未变，admin／web 保持运行原容器 `sha256:5381b5cdd2a8fcc0895cf5d7955f8a56582ecba97915ef9531764319bb16ea9f`、`sha256:20691679b0e572e2f65700f1887833cafa5c8495dd690c0e84358d9b548cd1ff`，BUILD_ID 均为 `Ux-AMDoUu0_wbz5bhOPQE`。七个业务容器 running、`restart=0`，app／postgres／redis healthy；公网 `api.xzshub.top/health`、`/health/live` 与用户／Admin `/dashboard` 均 200，内部 readiness 200 且 `degraded=false`。四个修正源文件在 app／worker／scheduler 三层哈希一致；生产容器内错误码映射、AI 诊断空值拒绝与 5／3／5／240 字符边界烟测通过。数据库 current/heads 均为 `v27_user_ai_policy (head)`，本轮无迁移；`.env`、Compose、部署脚本、备份脚本与 Nginx 模板哈希未变；六个入口／替换服务近 15 分钟日志 traceback／critical／fatal／unhandled／exception 为 0。PostgreSQL 备份 23,537,306 字节、SHA256 `2cb44d7597d266ae5eef559517d11a95f8d9aa6e0b605916b4ab112adcac361f`，Redis 备份 `redis_20261124_014551.rdb`、SHA256 `e6f3ae29d3b933bfdd3dae1e8eb33d34f842d34eed02020f1fc2c289ab5c09b6`；证据 `<backup-dir>/v5.2.1-77f38c05-20261124-014514`，回滚脚本覆盖实际替换的 app／worker／scheduler，标签 `deploy-{app,worker,scheduler}:before-v5.2.1-77f38c05-20261124-014514`。`.deploy-revision` 已更新为 `77f38c05`；未调用真实 LLM、未迁移数据库、未部署小程序。
> 2026-11-24 00:00（Asia/Shanghai）：按“提交并更新生产部署”授权发布 `f8d46d9b`，交付用户 Web 公式只读预览、邮箱/GitHub 身份绑定修复、微信绑定占位、刷题/错题本预留页，以及用户端与 Admin 共用 `/dashboard`；`/workbench` 已删除并返回 404。app／worker／scheduler 镜像分别为 `sha256:5e10ceb8f564684d74d58f22daf35e46755f7490b9f28bb0573ca4cb99c88244`、`sha256:f766cd24e5ac50e323893929fbdba263cfbf39d2c21b9e5f256e5d7b96ef6a25`、`sha256:830599d2c51f687abc78be5b2c2d4b78b47718efbb02e0aabac3b869e5d609ca`；admin／web 镜像分别为 `sha256:5381b5cdd2a8fcc0895cf5d7955f8a56582ecba97915ef9531764319bb16ea9f`、`sha256:20691679b0e572e2f65700f1887833cafa5c8495dd690c0e84358d9b548cd1ff`。七个业务容器 running、替换服务 `restart=0`，app healthy；公网 `/health`、`/health/live` 均 200。两域根路径均 307 到 `/dashboard`，Admin／用户 `/dashboard` 均 200，两域 `/workbench` 均 404；生产隔离 fixture 确认普通用户看到预留页且不请求 Admin API，管理员看到运营工作台。后端 `auth_oauth.py` 在 app／worker／scheduler 三层哈希一致，前端 BUILD_ID 均为 `Ux-AMDoUu0_wbz5bhOPQE`。数据库 current/heads 均为 `v27_user_ai_policy (head)`，本轮无迁移；`.env`、Compose、部署脚本哈希未变，近 15 分钟六个已替换/入口服务日志无 traceback／critical／fatal／unhandled／exception。PostgreSQL 备份 SHA256 `70c59c71cbd8569c6068bbcf4799e71fb374ead7b611676b92f7bfd603bbdbe2`，Redis 备份 `redis_20261123_235540.rdb`；证据 `<backup-dir>/user-web-f8d46d9b-20261123-2356`；回滚标签 `deploy-{app,worker,scheduler,admin,web}:before-web-f8d46d9b-20261123-2356`。未推送、未调用真实 LLM、未使用真实 GitHub 授权或邮箱收件验收、未部署小程序。
> 2026-11-23 21:31（Asia/Shanghai）：按“提交并更新生产部署”授权发布 `9e070b80`，交付普通用户 AI 额度批量管理、默认额度摘要与初始值填入、表格行详情、自定义下拉框，以及系统页紧凑跳转和中文影响范围。app／worker／scheduler 镜像分别为 `sha256:52d7d8852d040a3e41273da4ef25adac411fb56a52bbbb9e8e017de891b8bdac`、`sha256:48042bc6b1cef46d260bc9dd724a07f2d7d896cec29824faf493be7792fb86e3`、`sha256:12b23417d495d6dceabf89a152b44dc775c0f1963cb5ea796c3aa0c0f9805662`；admin 镜像 `sha256:5ca30394ece16c88645412d7228f639b3aaf413371c562e71ee3f479695d9f36`。七个业务容器 running、`restart=0`，app healthy；公网 `/health`、`/health/live` 均 200，容器内 readiness 200 且 `degraded=false`。新增 OpenAPI 路由 GET preset 与 PATCH batch 已在生产 app 中存在；数据库 current/heads 均为 `v27_user_ai_policy (head)`，本轮无迁移。管理端 `/ai-settings?tab=system` 与 `/app-users` 公网返回 200，根路径 307 到登录属预期；无会话浏览器仅可确认登录边界，已登录交互由本地隔离数据验收。后端与管理端日志近 10 分钟 traceback／critical／fatal／exception／unhandled 为 0；受保护 `.env`、Compose、部署脚本哈希未变。PostgreSQL 备份 22.4 MB、SHA256 `bac21d51b16af9a466f936af12917c20035e87b2bfb3bcba7c01aa5876cff64f`；Redis 备份 `redis_20261123_212306.rdb`。证据 `<backup-dir>/admin-ai-quota-9e070b80-20261123/`；回滚标签 `deploy-app:before-quota-9e070b80`、`deploy-worker:before-quota-9e070b80`、`deploy-scheduler:before-quota-9e070b80`、`deploy-admin:before-quota-9e070b80`。未推送、未调用真实 LLM、未部署小程序。
> 2026-11-23 19:08（Asia/Shanghai）：按“提交并更新生产部署”授权发布普通用户 AI 额度加固提交 `b46a3977`。生产由 `f1099696` 同步至 `b46a3977`，显式从新镜像执行 `v26_user_client_boundary -> v27_user_ai_policy`；app／worker／scheduler 镜像分别为 `sha256:d3dc3bd76f59d2e116602df6c2dc3a351681131d22d2b95fe6feb6a584e5afa0`、`sha256:63d0975884c1e7d73bfb0ba50b984fe3a77ac630beef538da8a7896633793f89`、`sha256:b1211e7103aa36b60b572e1a3b861a1cd729d5f29fe296fe4eb577311cac8ac4`。三容器 running、`restart=0`，app healthy；公网 `/health` 与 `/health/live` 均为 200，容器内 readiness 200、`degraded=false`。11 个关键运行源码在三角色内与提交逐文件哈希一致；默认策略为 60 秒／单题 3 次／账号 20 次／日 50,000 Token／月 500,000 Token／RPM 12，版本 1。生产 Redis 临时限流烟测首请求允许、第二请求拒绝，测试键已清理且残留为 0；未调用 LLM。三角色近段日志 traceback／critical／fatal／exception 为 0，Nginx 已重建并 reload。受保护 `.env`、Compose 与部署脚本哈希未变；PostgreSQL／Redis／admin／web 未替换。PostgreSQL 备份 23 MB、SHA256 `30d8c830ed9240b7787799b234eeb8a68e1aa1c9778e576a4ec3998cf1f5bf8b`；Redis 备份 SHA256 `bcea951ffe3df5b5ad14d9b9765242c30061002c13ff18eabe6bebedb460061d`。证据 `<backup-dir>/backend-ai-quota-b46a3977-20261123-190602/`；回滚标签 `deploy-app:before-ai-quota-b46a3977-20261123-190602`、`deploy-worker:before-ai-quota-b46a3977-20261123-190602`、`deploy-scheduler:before-ai-quota-b46a3977-20261123-190602`。未推送、未部署管理端或小程序。工作区管理端草稿含与后端不兼容的额度字段名，当前生产管理端仍是旧版 `1ee92a1c`，该草稿未发布，需修正并单独构建验收后再上线。
> 2026-11-23 06:02:31（Asia/Shanghai）：按“提交并更新生产部署（如需要）”授权发布错题 AI 复盘重新生成修复 `f1099696`。强制重新生成携带上一版内容并提高采样温度，重复内容或校验失败不替换旧结果；新增账号 60 秒 1 次、稳定题目 ID 滚动 24 小时 3 次、账号滚动 24 小时 20 次的服务端原子准入，恢复任务共用限制并保留原有 Token 预算。app／worker／scheduler 镜像分别为 `sha256:9d6fa39f9dd96f3bfa6402aef5e096c5af19838c5b646a87306a00d0c2c10c43`、`sha256:6e48917bc892283f5bd83c22c8f59ab57e94b9b86fc2c5304c348ac46cd77077`、`sha256:7f907f84601c070887f2bdd2dc03331072bda332dc37b71158220eb508eb481e`。三容器 running、restart=0；app healthy，内部 live／ready 均为 200 且 ready 未降级，公网 `api.xzshub.top/health` 与 `/health/live` 返回 200。三角色 Prompt 均为 `v5-grounded-regeneration`，11 个运行源码在三个容器内分别 11/11 与本地提交一致；生产 Python 对真实 Redis 执行临时准入烟测：首请求允许、第二请求 `ai_regeneration_limited`，测试键已清理，未调用 LLM。Alembic current/heads 均为 `v26_user_client_boundary (head)`，未迁移；受保护 `.env`、Compose、部署脚本与 core config 哈希未变，三角色近段日志无 traceback／critical／fatal／exception。PostgreSQL／Redis／admin／web 未替换，Nginx 按标准脚本重建并 reload。PostgreSQL 备份 22.4 MB、SHA256 `161d9b1be51a543a649af5d1410e8dbfadf4448277e9c7fa9979de30c67ec24a`；Redis 备份 SHA256 `86759b9bba2b6360bf3a140eb0f6d1ba54f3881ad5169b71d0ebbdf1fff06073`。证据 `<backup-dir>/backend-ai-regeneration-f1099696-20261123-060000/`；回滚标签 `deploy-app:before-ai-regen-f1099696-20261123-060000`、`deploy-worker:before-ai-regen-f1099696-20261123-060000`、`deploy-scheduler:before-ai-regen-f1099696-20261123-060000`，运行时回滚脚本已校验为直接恢复旧镜像，不经重新构建。未推送、未调用真实付费模型、未上传或发布小程序客户端。
> 2026-11-23 04:20:34（Asia/Shanghai）：按“更新生产部署（如需要）”授权发布 `34fff6e3`，交付 `408-teacher-v9-compact-action-output`、切换讲解后的加载/缓存修复、缺失正文单次恢复及可靠失败分类。app／worker／scheduler 镜像分别为 `sha256:0ed5789160511cd0db67bb41eedaa34318cf33912f798190a2e8a67de5049eff`、`sha256:1b93bb99e045d154f5f97fbbb858062b555f873d7d7e2f4954b54ad9df280dc2`、`sha256:0411fe665011182a0c6f8758e71e0d63f2a5f55a5b6391d70cee7b2e26bca633`。三容器 running、restart=0；app healthy，内部 live／ready 与两个公网 health 均为 200，ready 未降级；三角色 Prompt 均为 v9，五个运行源码摘要与本地一致。Alembic current/heads 均为 `v26_user_client_boundary (head)`，未迁移。生产 `.env`、Compose 与部署脚本哈希未变；三角色日志无 traceback/critical/fatal/exception。app／worker／scheduler 与 Nginx 按标准脚本重建，PostgreSQL／Redis／admin／web 未替换。未推送、未调用真实 AI 模型、未上传或发布小程序客户端，线上生成成功率改善尚未实测。证据 `<backup-dir>/backend-ai-teacher-34fff6e3-20261123-041800/`；回滚标签 `deploy-app:before-ai-teacher-34fff6e3-20261123-041800`、`deploy-worker:before-ai-teacher-34fff6e3-20261123-041800`、`deploy-scheduler:before-ai-teacher-34fff6e3-20261123-041800`，回滚命令见证据目录 `rollback.txt`。
> 2026-11-23 02:54:11（Asia/Shanghai）：按“更新后端部署”授权发布 `9d512be4`，交付 `408-teacher-v8-substantive-action-body` 与极短残片/摘要元数据校验。app／worker／scheduler 镜像分别为 `sha256:42dcbd916a129088423a7957d411c20baf280dd4623757da5a08a2af8ebcfec1`、`sha256:f1adc4f36697629e4d62ad2a918be64e75224c0ef9486f6f4da1d65187d037ef`、`sha256:7665941dcf2406aa44eb972858cefac84b30b90eee8a482018b8aab5d87b7f41`。三容器 running、restart=0；app healthy，内部 live／ready 与公网 health 均为 200，ready 未降级；数据库保持 `v26_user_client_boundary (head)`，未迁移。容器内 Prompt 与两个源码文件哈希三层一致；生产 `.env`、Compose 与部署脚本哈希未变，日志无 traceback/critical/fatal/exception。仅 Nginx 按标准脚本重建并 reload，PostgreSQL／Redis／admin／web 容器未替换。未推送、未调用真实 AI 模型、未部署小程序。证据 `<backup-dir>/backend-ai-teacher-9d512be4-20261123-024821/`；回滚标签 `deploy-app:before-ai-teacher-9d512be4-20261123-024821`、`deploy-worker:before-ai-teacher-9d512be4-20261123-024821`、`deploy-scheduler:before-ai-teacher-9d512be4-20261123-024821`。
> 2026-11-23 00:57:49（Asia/Shanghai）：按“提交并更新部署”授权仅更新 admin/web，发布审计日志筛选栏同排布局 `73fc9621`。搜索、操作、资源、级别、日期与重置进入统一容器网格，宽屏同排、窄屏按可用宽度换行；收起下拉优先显示中文。镜像 `sha256:c1bab1f529dda8be9d8bdb5838d195696c44f5d9635d15562fea257728ad55be`，BUILD_ID `z5SF-TshIdn9J2HyNj61N`。类型检查、Lint（0 error／72 warning）、197 文件／2304 项测试和生产构建通过；生产制品本地布局与功能回归通过。隔离预检 4 页面／208 静态、两域 416 项静态 HTTP／哈希、18 项域名边界通过，44 个旧静态路径保留。admin/web restart=0、日志错误 0，其他 6 个服务及生产配置哈希不变，Nginx 仅 graceful reload；后端 readiness 200、未降级。真实公网无会话浏览器仅请求自身身份域 refresh（预期 401），25／14 个当前 JS 无异常或开发地址；未使用真实账号验收登录后页面。未部署后端、未迁移、未推送。证据 `<backup-dir>/audit-layout-20261123/`，回滚标签 `deploy-admin:before-audit-layout-20261123`、`deploy-web:before-audit-layout-20261123`。详见 [审计日志页面交付记录](../frontend/AUDIT_LOGS_UI_2026-11-23.md)。
> 2026-11-23 00:27（Asia/Shanghai）：后端发布 `2a248a30`，交付 AI 老师模型检查等待与预算预留释放。app／worker／scheduler 镜像分别为 `sha256:6b654ef2af4e`、`sha256:8a4e0b98b7e3`、`sha256:ba05a4a32cb7`；三容器 running、restart=0，容器内源码哈希与本地一致，Prompt 保持 `v7`，公网 health 与内部 readiness 均为 200 且 `degraded=false`，数据库保持 `v26_user_client_boundary`。未迁移、未推送、未调用真实 AI 模型。证据 `<backup-dir>/backend-ai-teacher-2a248a30-20261123-002620/`；微信小程序等待逻辑未发布，真机未验收。
> 2026-11-23 00:25:45（Asia/Shanghai）：按本轮授权仅更新 admin/web，发布审计日志目录统一与审查修复 `caf6e3a3`。镜像 `sha256:e285d8612bf40aa4a2baa38ebcd4922c29d3868e6e3d8b4226d8bd27c4b39b19`，BUILD_ID `t1pyQIsVYhT3oSQHT0rkn`。197 个测试文件／2303 项测试、类型、Lint 与生产构建通过，独立审查两项发现修复后复核无新增问题；本地生产构建合成 API 浏览器验证通过。隔离容器 203 个静态文件、两域 406 项静态 HTTP／哈希、18 项域名边界检查通过，39 个旧版本专用静态路径保留。真实公网无会话浏览器仅请求自身身份域 refresh（预期 401），检查当前引用 25／14 个 JS，无页面异常、CSP 错误或开发地址请求；后端 readiness 200、未降级。其他 6 个服务容器及生产配置哈希不变，Nginx 仅 graceful reload；未部署后端、未迁移、未推送、未使用真实账号验收生产审计数据。证据 `<backup-dir>/audit-ui-20261123-reviewed/`，回滚标签 `deploy-admin:before-audit-ui-20261123`、`deploy-web:before-audit-ui-20261123`。详见 [审计日志页面交付记录](../frontend/AUDIT_LOGS_UI_2026-11-23.md)。
> 2026-11-22 23:55（Asia/Shanghai）：后端发布 `16b26c88`，交付 `408-teacher-v7-complete-action-body`，拒绝仅摘要或明确未完整结束的老师响应，并修正老师抽屉短内容高度。app／worker／scheduler 镜像分别为 `sha256:b1ad64dcff43`、`sha256:04fbcc314be0`、`sha256:6953608a8684`；三容器 running、restart=0，容器内源码哈希与本地一致，app live／ready 与公网 health 均为 200 且 ready 未降级，数据库保持 `v26_user_client_boundary`，未迁移、未推送、未调用真实 AI 模型。证据 `<backup-dir>/backend-ai-teacher-16b26c88-20261122-235408/`；微信小程序未发布、真机未验收。
> 2026-11-22 21:49（Asia/Shanghai）：后端发布 `e124bd1f`，交付 `408-teacher-v5-option-json-shapes` 逐项讲解完整 JSON／顶层数组兼容修复。app／worker／scheduler 镜像分别为 `sha256:40a614d68942`、`sha256:3ff9cdafbe88`、`sha256:59d960fba353`，三容器 running、restart=0；容器内 Prompt 版本确认，源码哈希一致，内部 readiness 与公网 health 200，三角色近段日志无错误。未迁移、未推送、未调用真实 AI 模型。证据 `<backup-dir>/backend-ai-teacher-e124bd1f-20261122-214831/`。
> 2026-11-23 20:03（Asia/Shanghai）：仅更新 `admin`，发布 `6e49c773`，修复 `/ai-settings?tab=ocr`／`completion` 的中下部留白及普通用户 AI 额度草稿字段、409 恢复和刷新失败草稿保留。镜像 `sha256:22c222ae89c1f607bcb95530a9ac6f1ca3741cd7c951e43b04105381f9f9de7a`；`deploy-admin-1` running、`restart=0`，容器内页面正常，公网 OCR／补全／`app-users` 200（根路径 307 到登录属预期），`/app-users` 默认额度、用户覆盖、不限、恢复默认入口已浏览器验收，桌面与移动端两页布局通过。生产 `.env` 与 Compose 哈希未变，未重建 Nginx 配置、未更新后端、未迁移、未推送、未调用真实 AI 模型。回滚标签 `deploy-admin:before-ai-settings-6e49c773`；证据 `<backup-dir>/admin-ai-settings-6e49c773-20261123-195855`。
> 2026-11-22 22:31（Asia/Shanghai）：后端发布 `e8af1e12`，交付 `408-teacher-v6-single-lesson-envelope`，兼容完整单讲解对象数组并禁止降级复用原题解析。app／worker／scheduler 镜像分别为 `sha256:7087beabdf94`、`sha256:9383e60ce94f`、`sha256:c7e96bcddbfe`；三容器 running、restart=0，app live／ready 与公网 health 最终均为 200，生产已保存讲解响应重放恢复 3 组内容，数据库保持 `v26_user_client_boundary`，未迁移。证据 `<backup-dir>/backend-ai-teacher-e8af1e12-20261122-223051/`；未推送、未调用真实 AI 模型、未做小程序发布或真机验收。
> 2026-11-22 21:18（Asia/Shanghai）：后端发布 `0e2c90ba`，交付 `408-teacher-v4-option-grounding` 逐项讲解校验与服务端投影；app／worker／scheduler 镜像分别为 `sha256:d070e5be326e`、`sha256:cb33bab15388`、`sha256:55cd56e2d261`。三容器 running、restart=0，内部 readiness 正常且未降级，公网 health 200，数据库保持 `v26_user_client_boundary`，未迁移。部署后按授权清理 135 个历史服务镜像标签、悬空镜像和 20 个旧发布备份，根盘由 35G／87% 降至 23G／56%；Docker Build Cache 6.827GB、运行镜像／容器／卷、常规备份及最新完整数据库／前端快照均保留。证据 `<backup-dir>/backend-ai-teacher-0e2c90ba-20261122-211727/`；未推送、未调用真实 AI 模型、未做实机验收。
> 2026-11-22 21:08（Asia/Shanghai）：按本轮授权仅更新 `admin/web`，发布 `f83623be` 修复生产前端内联 localhost API 地址及跨身份域 refresh 探测。镜像 `sha256:8182b4136c089c384ccc7c782d52a34da7ff16153bef17dc2b5f97a57f187b03`，BUILD_ID `RB42UjZDQ54by1P_1-zN1`；当前 92 个 JS 文件无开发 API 地址。真实生产浏览器分别只请求自身 refresh（无会话预期 401），CSP 错误、页面异常、localhost 请求均为零；当前登录页 JS 分别检查 18/13 个。18 项域名边界、两域共 360 项静态 HTTP/哈希校验通过；后端 readiness 200，app/worker/scheduler/PostgreSQL/Redis/Nginx 容器与生产配置哈希未变，仅 graceful reload Nginx。未迁移、未推送、未使用真实账号完成登录。证据 `<backup-dir>/auth-origin-f83623be-20261122-210257/`，回滚镜像 `deploy-admin:before-auth-origin-f83623be`、`deploy-web:before-auth-origin-f83623be`。此记录更新本轮发布事实，不覆盖历史记录。
> 2026-11-21 最新范围纠正：用户明确要求小程序认证只保留微信一键登录，全部身份管理在 Web；微信 Web 绑定方式待定。旧确认页/挑战方案与 `web-frontend/` 已在本地源码删除，纠正尚未发布；生产 `web` 服务仍从 `admin-frontend/` 构建，不能删除该服务。历史 `invalid page` 不再转成“小程序发布确认页”待办。
>
> 2026-11-21 生产事实：21:40:47 完成统一 Web、后端三角色与 Nginx 发布，21:56:24 完成跨域登录入口补充发布；app/worker/scheduler 对应 `b4394006`，admin/web 对应 `f101d59d`。用户域和 Admin 域均使用 `admin-frontend/`，五条共享 GET 白名单与独立身份域已生效。18 项域名、12 项额外公网边界、201 项旧静态资源和 12 个浏览器状态通过，542 个业务静态文件保持；数据库保持 v25，无迁移。真实账号授权/收件仍待验收。备份和回滚入口见 [统一工程生产记录](../auth/UNIFIED_WEB_PRODUCTION_2026-11-21.md)。下文 2026-11-20 发布说明为历史记录。
> 2026-11-20 补充：Admin-only 镜像 `sha256:3a0f624462d1e2e0f4babd3529c53e9cabe889ab3969c06af4ad96cdd3e6df95` 移除个人信息侧栏入口的选中与悬停蓝色背景；Admin 2202 项测试、最终生产构建、实际公网 CSS 和旧静态路径保留校验通过。回退标签为 `deploy-admin:before-sidebar-nohover-20261120`。
> 2026-11-20 变更：已发布 Admin 个人信息与玻璃登录稳定提交 `c951c178`；无需迁移，四域 11/11、Admin 旧静态 216/216 通过。生产服务器 `backend/.env` 是配置事实源；SMTP AUTH／NOOP、GitHub 凭据、OAuth callback／PKCE 探针通过。回退入口为 `<backup-dir>/profile-20261120-c951c178/release/rollback-runtime.py`，默认仅预检。
> 2026-11-20 变更：北京时间 15:48:18 已完成四域 Nginx、用户 Web、真实 GitHub/SMTP 配置与生产 v24 迁移；四域 11/11、历史静态资源 196/196 通过。真实 GitHub 用户授权、收件箱和微信平台／真机仍待验收。详见 [生产发布与供应商验收](../auth/AUTH_DOMAIN_PRODUCTION_2026-11-20.md)。
> 2026-11-08 变更：发布记录与问题史拆分——生产发布记录（原 §0.1–0.3、§6–§8）移至 [[docs/project/DEPLOY_CHANGELOG.md|DEPLOY_CHANGELOG]]，部署问题与修复记录（原 §9.x）移至 [[docs/project/DEPLOY_BUGS_HISTORY.md|DEPLOY_BUGS_HISTORY]]；章节编号沿用原文件，对应关系见下文「拆分内容索引」。本文件保留现行部署架构、流程、环境变量与操作约束。
> 旧 Compose 回退入口：`deploy/docker-compose.prod.yml` + `deploy/scripts/deploy.sh`（受 `deploy/k3s/.generated/ACTIVE` 标记拦截）

> 2026-11-04 变更：登记内部 readiness 探针必须带生产域名 Host 头。生产 `ALLOWED_HOSTS` 生效后，
> 不带 Host 的探针会触发可信主机校验失败；公网 `/health/ready` 仍由 nginx 保护，不能替代内部探针。
> 首次检查返回非 200 时，先用同一探针核验旧镜像，避免把探针配置错误误判为新版本回滚触发条件。
>
> ✅ **Pomodoro V2 迁移已完成（2026-08-08）**：历史 Pomodoro 数据已规范化到 V2 canonical 模型，
> legacy compatibility 已删除，生产运行新 runtime（alembic `f6e7a8b9c0d1`）。执行记录见
> **[POMODORO_V2_MIGRATION.md](./POMODORO_V2_MIGRATION.md)** §8。

---

## 0. 服务器迁移状态

生产已迁移至 `<production-host>`，该服务器是当前唯一生产入口。旧服务器已停用，不再作为生产、冷备或回滚目标；本文不保留其连接信息。

> 2026-12-27：同一主机已从 Docker Compose 切换为单节点 K3s；下文 Compose 架构、脚本和流程保留作回退资料。

迁移期间完成的事项：应用代码与镜像、PostgreSQL 数据、Redis 数据、Nginx 配置与 SSL 证书、服务器环境配置迁移，以及生产自检和核心链路验证（SSE / 导入 / OCR / 刷题）。

### 0.1 当前 K3s 生产快照（2027-01-02）

| 项目 | 当前事实 |
|------|----------|
| 运行版本 | `v5.6.7` / `1560a2167336a568d938bca1754e973a76f874eb` |
| 生产 release | `53244973429-1`；Deploy `53244973429` 使用 `offline` 传输完成 |
| 生产工作负载 | 单节点 K3s，共 8 个 Deployment，均 1/1，Pod 0 重启 |
| 数据库 | Alembic `v41_review_schedule_mastered_at`；2027-01-01 由 v38 经 v39/v40 维护迁移升级，停机约 44 秒 |
| 发布入口 | `.github/workflows/deploy.yml` 手动选择 main 与语义化 tag；按完整 commit SHA 固定源码和镜像 |
| 镜像发布 | Deploy `53244973429` 提升 `v5.6.7` 镜像：backend `ghcr.io/ly9098-prog/postgraduate-exam-ai-backend@sha256:63a0c93362582f2118644283313f14f4345ee973b524a4c8e60d9760e830a599`、frontend `ghcr.io/ly9098-prog/postgraduate-exam-ai-admin@sha256:452f6abc12b05e9ac463366aa942eb252ae302fcdc893e5e1d1bcb50f477ebb9` |
| 服务器工具 | `release.py`（`2e5feebf…`）与 `deploy_gateway.py`（`810fc992…`）未改；2027-01-02 维护窗口将 `render.py`、`hardening.py` 与 nginx 模板更新为含 `#85` 的版本，并在私密 `security.json` 固定 `forwarded_allow_ips` |
| 发布门禁 | 目标 revision `1560a2167` 的 CI `53243461055`、Reliability Gate `53243461022`、CodeQL `53243460599` 均成功 |

---

## 1. 旧 Compose 回退架构（当前生产使用 K3s）

> 本节描述旧 Compose 回退形态；当前 K3s 服务、资源与网络边界见[迁移运行手册](../operations/k3s-single-node-migration.md)。

### 服务组成

| 服务 | 容器名 | 说明 |
|------|--------|------|
| `app` | deploy-app-1 | FastAPI + Gunicorn，源码构建 |
| `worker` | deploy-worker-1 | 后台任务消费者，与 app 共用镜像但无 HTTP |
| `scheduler` | deploy-scheduler-1 | 后台调度器（定时任务 + export processor），与 app 共用镜像但无 HTTP |
| `nginx` | deploy-nginx-1 | nginx:1.25-alpine，HTTPS 反代 |
| `postgres` | deploy-postgres-1 | PostgreSQL 15，持久卷 pgdata_prod |
| `redis` | deploy-redis-1 | Redis 7，持久卷 redisdata_prod，AOF everysec + noeviction |
| `admin` | deploy-admin-1 | Next.js 管理前端（仅内网 3000） |
| `web` | deploy-web-1 | 与 Admin 同一工程/镜像的用户 Web（仅内网 3000；身份域独立） |

### 网络拓扑

```
用户／小程序 → nginx:443 (HTTPS) → web:3000 / admin:3000 / app:8000
                                  → postgres:5432（仅后端角色可访问）
                                  → redis:6379（仅后端角色可访问）
worker + scheduler（无 HTTP）→ postgres + redis（后台任务、导出与调度）
```

### 关键路径

| 路径 | 说明 |
|------|------|
| `deploy/docker-compose.prod.yml` | **旧 Compose 回退编排入口**（含 app + worker + scheduler + admin + web + nginx） |
| `deploy/scripts/deploy.sh` | **旧 Compose 回退脚本**（受 ACTIVE 标记拦截） |
| `deploy/nginx/nginx.conf.template` | Nginx 配置模板（`${PRODUCTION_DOMAIN}` 等变量由容器启动时 envsubst 渲染） |
| `deploy/scripts/backup.sh` | 备份脚本 |
| `backend/docker/Dockerfile` | app / worker / scheduler 共用镜像 Dockerfile（生产以 `INSTALL_OCR=false` 构建，不含本地 PaddleOCR，见 §2.7） |
| `backend/.env` | 服务器侧环境变量（独立维护） |

### 目标域名边界

| 主机 | 页面 | 同源 API / 行为 |
|------|------|-----------------|
| `xzshub.top` | 用户 Web | `/api/v1`；`/api/admin/v1` 仅代理五条题库/图谱 GET，其余 Admin 路径/方法拒绝 |
| `admin.xzshub.top` | Admin Web | `/api/admin/v1`；阻断 `/api/v1/` |
| `api.xzshub.top` | 不返回前端页面 | 小程序 REST、上传、下载、静态资源与 WebSocket |
| `www.xzshub.top` | 无页面 | 301 到 apex，保留 path/query |

四域共用同一证书文件名配置，证书 SAN 必须同时覆盖 apex、`www`、`admin`、`api`。浏览器 refresh Cookie 为各主机 host-only，不设置 `.xzshub.top` 跨子域 Cookie。GitHub 回调固定为用户站点同源的 `https://xzshub.top/api/v1/auth/github/callback`，以便接收 apex host-only state 与 refresh Cookie；小程序 request/upload/download/WebSocket 白名单也统一使用 `api.xzshub.top`。

2026-11-20 15:48:18（Asia/Shanghai）生产切换完成：新四域 SAN 生效，Nginx 已 force-recreate 渲染独立主机，`deploy-web-1` 已运行，生产 Alembic 为 `v24_multi_identity_auth`。`python3 deploy/scripts/check-auth-domains.py xzshub.top --timeout 5` 严格 HTTPS 检查 **11/11 通过**，包含 www 保留 path/query 的 301 和三个身份域隔离 404。用户／Admin 根入口浏览器回读正确；早期仅 2/11、证书不匹配和无 web 容器的结果为发布前历史，保留于[第三轮记录](../auth/AUTH_DOMAIN_ROUND3_2026-11-20.md)。

准备备份已在生产同版 PostgreSQL 15.18／pgvector 0.8.6 隔离恢复并升级；实际生产停写后另做最终备份，用新镜像显式执行 v24，80 张既有业务表按原列集合指纹完全一致，5 个微信身份保持原用户／AppID／openid。542 个既有静态文件保持，187 个旧 Admin 静态资源及三个业务静态样本跨三个主机共 196 项 HTTP／哈希通过。完整镜像、归档 SHA256、回退入口及验收边界见[生产发布记录](../auth/AUTH_DOMAIN_PRODUCTION_2026-11-20.md)。

### 当前生产服务器

| 项目 | 当前生产服务器 |
|------|----------------|
| 公网 IP | `<production-host>` |
| 内网 IP | `<internal-host>` |
| 部署目录 | `<deploy-root>` |
| 本地连接密钥 | `<ssh-key-file>` |
| 域名 | `xzshub.top` |
| 证书目录 | `<deploy-root>/cert` → 容器内 `/etc/nginx/ssl` |
| 证书文件 | `<deploy-root>/cert/www.xzshub.top.pem` + `.key` |

服务器规格：4 核 / 3.6 GiB 内存 / 40 GB 磁盘，OpenCloudOS 9.6（RPM 系）。构建前先 `df -h` 检查磁盘空间；主机级操作（包管理、firewalld、certbot）使用 RPM 系对应命令。

---

## 2. 旧 Compose 回退流程

> 以下流程只用于旧 Compose 回退；当前镜像发布与回退由 GitHub Actions 和 K3s 运行手册管理。

### 2.1 工具同步边界（禁止整仓库同步）

`.deployignore` 当前是白名单，只允许人工同步经过审查的 `deploy/` 与 `scripts/postgres_backup.py`；正常业务发布只走 GitHub Actions 的受限网关，上传 `request.json`、`backend.oci.tar`、`frontend.oci.tar` 三个数据文件。

- 禁止从仓库根执行 `rsync ./ <production-host>:<deploy-root>/`，也不要使用 `--delete`。白名单不会复制 `backend/`、`admin-frontend/` 等源码，整树同步无法恢复旧 Compose 运行环境，还可能破坏服务器侧配置和发布状态。
- 服务器侧 `backend/.env`、证书、`deploy/k3s/.generated/`、日志与备份必须按各自维护流程更新，不得由工作树覆盖。
- 若确需启用旧 Compose 回退，须先在维护窗口单独审查并列出需要恢复的精确文件清单、来源提交、数据快照与验收步骤；不能以本节早期示例作为回退命令。当前生产发布、数据备份和回退以 [K3s 迁移运行手册](../operations/k3s-single-node-migration.md)为准。

### 2.2 日常更新（app + admin + web）

构建并替换服务，不重启 postgres/redis/nginx。

**前端生产构建约束（2026-11-22）：** `NEXT_PUBLIC_*` 在 Next.js 构建时内联，容器运行时赋值不能修正旧产物。本机构建也会读取 `.env.local`，因此 `next.config.ts` 在 production 构建中固定 Admin API 为 `/api/admin/v1`、用户 API 为 `/api/v1`、资源 API base 为空字符串，统一走同源 Nginx；不得放宽 CSP 或身份域隔离来兼容误带的 localhost 地址。两个站点共用工程/产物，构建时仍须显式提供 `NEXT_PUBLIC_ADMIN_WEB_BASE_URL=https://admin.xzshub.top` 和 `NEXT_PUBLIC_USER_WEB_BASE_URL=https://xzshub.top`，用于跨站入口及按主机选择身份刷新接口。发布前检查新 `.next/static/chunks` 和 `.next/required-server-files.json`，确认 API 配置同源、无开发 API 地址；分别验收两个域只请求自身 refresh，未登录的 401 为正常结果，不应跨身份域探测出 404。本条为发布门禁，不代表修复已部署。

**更新 app 后端：**
```bash
cd <deploy-root>
HEALTH_HOST=xzshub.top bash deploy/scripts/deploy.sh update
```

**更新 admin 前端：**
```bash
cd <deploy-root>
bash deploy/scripts/deploy.sh update-admin
```

**更新用户 Web：**
```bash
cd <deploy-root>
bash deploy/scripts/deploy.sh update-web
```

**更新 app + admin + web + scheduler：**
```bash
cd <deploy-root>
bash deploy/scripts/deploy.sh update-all
```

内部执行：
1. `docker compose build <service>`（保留 Docker layer cache）
2. `docker compose up -d --no-deps <service>`（只替换目标服务）
3. 健康检查：app 容器内 `/health` + nginx HTTPS `/health`

> **⚠️ app/scheduler 容器重建后必须 reload nginx（2026-08-07 实测踩坑）。**
> `upstream backend { server app:8000; }` 在 nginx 启动时把 `app` 解析成当时的容器 IP；`up -d --no-deps app` 重建容器后 IP 变化，nginx 仍连旧 IP → `www.xzshub.top/api/*` 全部 502（`/` 走 admin 不受影响，因 admin 容器常未重建、IP 未变）。
>
> 诊断：`docker exec deploy-nginx-1 wget -qO- http://app:8000/health` 能通（新 IP）但 nginx 反代 502。
>
> **修复：**
> ```bash
> docker exec deploy-nginx-1 nginx -s reload   # graceful，重新解析 upstream，无连接中断
> ```
>
> 每次 `deploy.sh update`（或任何重建 app/scheduler 容器的操作）后都建议执行一次 reload；若更新后 `curl https://www.xzshub.top/api/v1/health` 非 200，先 reload nginx 再排查其它。

> **X-Forwarded-For 信任边界（2026-10-31 安全审计修复）：** `deploy/nginx/nginx.conf.template` 所有反代 location 一律 `proxy_set_header X-Forwarded-For $remote_addr;`（覆盖而非追加客户端自带的 XFF），否则攻击者可伪造 XFF 绕过按 IP 的登录限流。后端 Dockerfile 自 2027-01-02 起不再使用 `--forwarded-allow-ips=*`，默认只信任具体跳数而非整个 RFC1918：`127.0.0.1/32,172.16.0.0/12,10.42.0.0/16,10.43.0.0/16`（loopback + Compose 桥接池 + k3s pod/service 网段；可用 `FORWARDED_ALLOW_IPS` 覆盖）。`10.0.0.0/8` 与 `192.168.0.0/16` 故意不在列表内：前者覆盖企业 VPN 客户端，后者覆盖普通局域网，信任它们等于任何同网主机都能改写 XFF。K3s 渲染使用同一集合，并由 `migrate_data.py inventory` 记录节点地址、`render.py` **自动**并入 `--forwarded-allow-ips`（安全配置中的 `forwarded_allow_ips` 优先级最高）。这一步是必须的：边缘 Nginx 以 hostNetwork 访问 app 的 ClusterIP，app 看到的对端是节点地址；节点地址若为公网而不在名单内，XFF 链被丢弃，所有客户端塌缩到同一个按 IP 的限流桶。app 端口仍仅绑定 `127.0.0.1:8000`，不要把 8000 暴露到公网。若日后在 nginx 前加 CDN/LB，必须同时配置 `set_real_ip_from <LB CIDR>` + `real_ip_header`，并把这些 CIDR 加入 `FORWARDED_ALLOW_IPS`/`forwarded_allow_ips`，否则所有客户端共用同一限流桶。`nginx.conf.template` 以文件级 bind mount 挂到 nginx 容器的 `/etc/nginx/templates/default.conf.template`，容器启动时由镜像的 envsubst 入口渲染为 `/etc/nginx/conf.d/default.conf`；因此改模板后需重建 nginx 容器（`up -d --no-deps --force-recreate nginx`），`nginx -s reload` 只重载已渲染的配置、不会重新渲染模板（见上文）。2026-11-20 已随四域 Nginx force-recreate 上线，启动语法与公网身份边界验证通过。

> **部署后必测：XFF 未被塌缩（2027-01-02 安全复审）：** 从**两个不同公网客户端**各请求一次 `https://$(PRODUCTION_DOMAIN)/health`，然后比对 app 访问日志中两次请求的 `client_addr`：
>
> ```bash
> docker compose -p deploy -f deploy/docker-compose.prod.yml --env-file backend/.env logs --tail=200 app | grep '/health'
> # K3s：k3s kubectl -n memograd logs deployment/app --tail=200 | grep '/health'
> ```
>
> 两行必须是**不同**的客户端地址。若都是同一个节点/网关地址，说明对端不在 `--forwarded-allow-ips` 内：
> K3s 先核对 `inventory.json` 的 `node_addresses` 是否为空（为空时 `render.py` 会向 stderr 告警，并在 app Deployment 上打 `memograd.io/node-addresses-missing: "true"` 标记，此时只能回退到默认集合，属**部署前必须实测**项），
> 再把实际对端地址写入安全配置 `forwarded_allow_ips` 后重新渲染。未做这一步可导致所有管理员共用同一个登录限流桶（5 次失败即全体 429）。

### 2.3 查看状态

```bash
cd <deploy-root>
bash deploy/scripts/deploy.sh status
```

输出各容器状态、健康检查和接口可达性。

### 2.4 显式迁移

仅在 schema 变更确认后执行：

```bash
cd <deploy-root>
bash deploy/scripts/deploy.sh migrate
```

> **注意**：生产环境 PostgreSQL 与本地 SQLite 有差异。部分旧 migration 包含 SQLite 专用代码（`sqlite_master` 查询、`DROP INDEX` 无 `IF EXISTS`、未捕获的约束已存在异常）。遇到此类失败时，使用 `docker compose exec -T app alembic upgrade <target>` 逐条迁移，对 SQLite-only 操作可 `alembic stamp` 跳过（已验证：`c07a8112c2f2`、`d1e2f3a4b5c6`、`f2e3a4b5c6d7` 均已修复）。

### 2.5 回滚

若新 app 启动失败：
1. 查看日志 `docker compose logs --tail=80 app`
2. 不执行 `down` 或删除 volume
3. 回滚代码到上一版本 → 重新 `bash deploy/scripts/deploy.sh update`

### 2.6 Admin 前端构建注意事项（内存）

生产服务器规格为 4 核 / 3.6 GB 内存。Admin 前端 Next.js 构建是内存敏感操作：

| 措施 | 说明 |
|------|------|
| `NODE_OPTIONS=--max-old-space-size=2048` | Dockerfile 中限制 Node.js 堆上限，防止 OOM（3.6G 环境使用 2048） |
| `output: "standalone"` | 产物仅包含必要文件，减少磁盘占用 |
| 构建超时 | 首次构建约 1-3 分钟，峰值 RSS 约 800–1200 MB |
| 构建产物 | `.next/standalone` + `.next/static`，总计约 50–80 MB |
| layer cache | Docker layer cache 保留 `/app/.next/cache`（Next.js 缓存约 200 MB） |

**构建失败处理：**
- `compose build admin` 失败不影响当前运行的 admin 容器
- `compose up -d --no-deps admin` 仅在构建成功后执行
- 若构建耗时过长或 OOM，可临时增加 swap 或先在本机构建后推送镜像

**推荐流程（服务器外构建）：**
1. 在 CI 或本机执行 `docker build -t admin-frontend admin-frontend/`
2. `docker save admin-frontend | ssh ... docker load`
3. 服务器只执行启动，不执行构建

同步到服务器后：
```bash
# 仅构建 admin
bash deploy/scripts/deploy.sh build-admin

# 构建 + 替换
bash deploy/scripts/deploy.sh update-admin

# 全量（app + admin）
bash deploy/scripts/deploy.sh update-all
```

#### 保留上一版静态资源（2026-11-19实测）

Next.js16.4.6生产服务器在启动时扫描`.next/static`并建立文件列表；启动后才`docker cp`进去的旧JS／CSS／BUILD_ID manifest可能仍返回404。保留旧资源时，应在镜像构建阶段或服务启动前准备好：先合入上一版静态目录，再以本次构建目录覆盖同名路径，保证当前文件优先；从该完整镜像启动Admin后检查当前和旧资源，再reload Nginx。不要把“文件在容器里存在”当作已可通过HTTP访问。

本次生产以`deploy-admin:release-469223ce-static-retained`验证122个旧文件全部可读取且内容一致，并确认当前六页面／34资源正常。构建和操作证据见`<backup-dir>/main-20261119-8b5ba254`的`Dockerfile.admin-static-retained`、`admin-static-preflight.json`和`static-retention.json`；已运行镜像保留原源码revision和BUILD_ID。

实现依据：[Next.js v16.4.6生产静态文件索引](https://github.com/vercel/next.js/blob/v16.4.6/packages/next/src/server/lib/router-utils/filesystem.ts#L334-L342)。

### 2.7 生产后端镜像不安装本地 OCR 依赖

生产使用 PaddleOCR-VL 外部 HTTP API，`app`、`scheduler` 和 `worker` 不在容器内运行本地 PaddleOCR。生产 compose 为后端 Dockerfile 传入 `INSTALL_OCR=false`，因此构建会跳过 `paddlepaddle`、`paddleocr` 及其 OCR 专用依赖安装，显著减少构建时间、镜像体积和内存占用。

`python-docx`、Pillow 和 NumPy 虽被 OCR 流程复用，但也是导出、图片处理和公式渲染的运行时依赖，已放入 `requirements.txt`，不能随 OCR 依赖一起跳过。

`backend/docker/Dockerfile` 的默认值仍为 `INSTALL_OCR=true`，供本地 OCR 开发环境使用；不要把本地 OCR 依赖重新加入生产构建参数。生产 OCR 相关环境变量保持：

```yaml
OCR_USE_GPU: "false"
OCR_EXECUTION_BACKEND: "disabled"  # worker；web 使用外部 OCR 配置
```

生产更新 app、scheduler 或 worker 时，确认构建日志包含 `Skipping optional OCR dependencies`，并检查 app 启动日志无 `ModuleNotFoundError`。若服务器上已有旧 OCR 镜像，重建服务后旧镜像仍可能保留，按常规镜像清理流程处理，禁止影响运行中容器和数据卷。

### 2.8 admin-frontend 构建上下文污染防护（2026-08-07）

> 迁移到新服务器后实测：该问题曾 **4 次** 导致 admin 构建出损坏产物、全部业务路由丢失（只生成 /404）。

**问题现象：** `admin/` 前端构建异常，任一路由返回 500/404，`docker run --rm deploy-admin sh -c "wc -c < /app/.next/server/app-paths-manifest.json"` 只有 ~104B（正常 ~1546B）。

**根因：** 仓库根目录（含 FastAPI 后端包 `app/`、`backend/`、`alembic/`、`node_modules/`、几十个 `*.db` 等）被误 rsync 进 `<deploy-root>/admin-frontend/`。Next.js 16 Turbopack 将根级 `app/`（Python 后端包，无有效页面）误判为 App Router 目录并**优先于 `src/app/`** → 只生成默认 /404，全部业务路由缺失。污染文件还会占满 40G 磁盘。

**防护（已生效）：** `admin-frontend/.dockerignore` 增加根级锚定排除：

```dockerignore
/app/
/alembic/
/backend/
/docs/
/miniprogram/
/prompts/
/deploy/
/tools/
/utils/
/reports/
/fix/
/ocr_test/
/artifacts/
/rag/
/var/
```

> ⚠️ **必须带前导 `/`（锚定根级）**。若写成 `app/`（未锚定）会同时排除 `src/app/`，报 `Couldn't find any pages or app directory`，构建同样失败。

**预防与排查：**
- 该问题发生在旧 Compose/源码构建阶段。当前生产不把仓库根目录同步到服务器；排查旧回退环境时仍禁止把仓库根目录 rsync 进 `<deploy-root>/admin-frontend/`。
- admin 构建异常（"no app directory" / 只生成 /404 / ChunkLoadError）→ **先检查** `<deploy-root>/admin-frontend/` 是否被仓库根目录污染，再考虑其他原因。
- 服务器 40G 磁盘易被 Docker 镜像/构建缓存占满。构建前 `df -h /` 检查；缓存过大时 `docker builder prune -af` 清理（曾一次释放 12.6G，安全，不影响运行中容器/镜像）。
- 新机 admin `NODE_OPTIONS` 已按 3.6G 内存由 1536 调整为 2048（`admin-frontend/Dockerfile`），在干净上下文下构建正常。

---

## 3. 环境变量管理

### 服务器 `.env`（`backend/.env`）

由服务器侧独立维护，**不能**从本地同步覆盖。关键变量：

```bash
APP_ENV=production
APP_SECRET=...
DATABASE_URL=postgresql+asyncpg://user:<db-password>@postgres:5432/postgraduate
REDIS_URL=redis://app:<redis-password>@redis:6379/0       # 必填；app 为受限 ACL 用户
REDIS_PASSWORD=<redis-password>                          # 必填；Compose 启动时生成 ACL 文件（默认用户关闭）
REDIS_MAINTENANCE_PASSWORD=<redis-maintenance-password>   # 必填；备份/恢复脚本用的全权 maintenance 用户，成对注入 REDISCLI_AUTH，必须与 REDIS_PASSWORD 不同
AI_CONFIG_ENCRYPT_KEY=...                      # AI 模型凭据加密密钥（凭据存 DB admin_ai_model_configs）
WECHAT_APP_ID=...
WECHAT_APP_SECRET=...
WECHAT_SUBSCRIBE_POMODORO_TEMPLATE_ID=...   # 番茄钟订阅消息模板 ID（未配置则跳过推送）
POMODORO_NOTIFY_ENABLED=true                # 后端调度器总开关
POMODORO_NOTIFY_PAGE=pages/pomodoro/pomodoro
POMODORO_SCHEDULER_INTERVAL_SEC=60
OCR_ENABLED=true
GUNICORN_WORKERS=4
POSTGRES_USER=postgraduate
POSTGRES_PASSWORD=...
POSTGRES_DB=postgraduate
CODE_DETECTOR_ENABLED=true   # 灰度开启
SQL_ECHO=false               # 默认关闭 SQL 全量日志
SQL_LOG_LEVEL=WARNING        # sqlalchemy.engine 日志级别
SLOW_QUERY_MS=500            # 慢查询阈值（毫秒）
```

> 生产 web 默认 `GUNICORN_WORKERS=4`。该默认不与服务器 CPU/内存资源绑定：OCR 功能只在本地使用，生产仅通过轻量外部 HTTPS API 调用，生产镜像不安装本地 PaddleOCR。示例值见 `deploy/.env.example`。

> compose 以 `${VAR:?}` 强制校验以下变量，缺失会让 `docker compose` 直接报错退出：`PRODUCTION_DOMAIN`（nginx 模板域名与证书文件名）、`CORS_ORIGINS`、`ALLOWED_HOSTS`、`PUBLIC_BASE_URL`、`USER_WEB_BASE_URL`、`ADMIN_WEB_BASE_URL`、`APP_SECRET`、`DATABASE_URL`、`WECHAT_APP_ID`、`WECHAT_APP_SECRET`、`AI_CONFIG_ENCRYPT_KEY`、`REDIS_PASSWORD`、`REDIS_MAINTENANCE_PASSWORD`、`REDIS_URL`。CI 的 `docker-build` 用 `deploy/scripts/check_compose_env_keys.py` 比对同一份必填键集合与 `backend/.env.ci`，新增必填项而未补 CI 时会直接报出缺失名单。`HEALTH_HOST` 由 `deploy/scripts/deploy.sh` 强制要求（`${HEALTH_HOST:?}`）并用于 app 容器的 `/health/live` healthcheck Host 头。

> 普通用户只读浏览复用原 Admin 题库/图谱 API：普通用户继续使用用户 token 与 `/api/v1/auth/web/refresh`，后端按方法/路径白名单和安全投影限制读取，不需要 `ADMIN_READONLY_*` 配置、独立只读 JWT 或跨域交接构建变量。2026-11-21 已授权切换：生产 `web` 与 `admin` 均从 `admin-frontend/` 构建；旧 Web 源码目录随后按用户授权在本地删除，不删除生产服务、域名或已有账号数据。现行发布事实见 [统一工程生产记录](../auth/UNIFIED_WEB_PRODUCTION_2026-11-21.md)。

> 两个前端容器均注入 `ADMIN_WEB_HOST=admin.${PRODUCTION_DOMAIN}`，使 `/` 在 Admin 域进入工作台、在用户域进入题库。用户域 Nginx 使用方法与路径 map 限定五条 GET；其它 Admin 路径与写方法返回 404。构建时须同时传入 `NEXT_PUBLIC_USER_WEB_BASE_URL=https://${PRODUCTION_DOMAIN}`、`NEXT_PUBLIC_ADMIN_WEB_BASE_URL=https://admin.${PRODUCTION_DOMAIN}`，确保登录页切换身份链接跨到正确主机；这些变量在 Next 构建期内联，不能仅在运行时注入。

> 生产启用 `AUTH_EMAIL_ENABLED=true` 时，启动校验要求 SMTP 主机、端口、发件邮箱、账号/密码成对配置及唯一 TLS 模式；GitHub 凭据也必须成对配置，并使用固定回调 URL。真实凭据、SPF/DKIM 和投递配额不属于本仓库配置。

2026-11-20 第二轮本地历史验收（不表示发布后生产状态）：私有 PostgreSQL 15.20 的 v23→v24、`current/heads/check`、合成数据备份恢复后再升级，以及并发解绑通过；本地 SMTP socket 的 plain/SSL/STARTTLS、拒收/超时及真实 Redis 额度并发检查通过。Nginx 1.24.0 的语法与 15 项四域路由、Compose 2.40.3 config 通过。没有执行生产迁移、供应商收件箱投递或 Docker 容器运行；本地无 pgvector，Nginx 版本也与生产镜像不同，不能替代生产验收。完整证据与待办见 [第二轮认证验收记录](../auth/AUTH_DOMAIN_ROUND2_2026-11-20.md)。

第三轮本地 SMTP SSL/STARTTLS 与模拟 GitHub HTTP 协议等合计 154 项通过；当时生产缺少配置的观察为发布前历史。当前真实 GitHub／SMTP 与 Web 入口配置已注入，`AUTH_EMAIL_ENABLED=true`；真实 SMTP TLS/AUTH 235 和实际生产邮箱发码 200 通过，GitHub 最终现网 token 无效 code 探针返回预期 `bad_verification_code`，authorize 返回 302 到 GitHub 登录页。SPF/MX/DMARC DNS 存在，真实授权、收件头 DKIM／SPF／DMARC、供应商配额及微信平台仍待完成。不能把无效 code／发码 200 计为真实用户成功登录或收件箱到达。

> 番茄钟通知调度器在 `lifespan` 中通过 `AsyncIOScheduler` 启动，Redis 锁 `pomodoro:scheduler:tick` 防多实例重叠。详见 `docs/architecture/POMODORO_NOTIFICATION.md`。

### 生产 OCR Profile

由 `backend/app/core/ocr_profile.py` 定义，自动根据 `APP_ENV` 加载：

| 参数 | 值 | 说明 |
|------|----|------|
| `use_gpu` | `false` | 生产不加载本地 PaddleOCR；OCR 通过轻量外部 HTTPS API 完成 |
| `max_workers` | `1` | OCR 外部 API 并发线程数，不等于 Gunicorn workers 数 |
| `max_pdf_pages` | `30` | 单次 PDF 最大页数 |
| `timeout_seconds` | `300` | 单次 OCR 超时 |
| `min_image_width` | `1200` | 图像最小宽度 |
| `allowed_source_types` | `pdf, image, txt` | 允许的上传类型 |
| `max_upload_bytes` | `5 MB` | 单文件大小限制 |

### pip 镜像源与构建参数

2026-12-30 更新：`backend/docker/Dockerfile` 的 builder 阶段通过构建参数选择 PyPI 索引，默认仍使用阿里云镜像加速：

```dockerfile
ARG PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/
ARG PIP_TIMEOUT=120
ARG PIP_RETRIES=5
```

`requirements.lock`（`--require-hashes --no-deps`）与可选的 `requirements-ocr.txt`/`paddleocr` 安装均使用 `-i "${PIP_INDEX_URL}"`、`--timeout="${PIP_TIMEOUT}"`、`--retries="${PIP_RETRIES}"`。`deploy/docker-compose.prod.yml` 的 `app`/`scheduler`/`worker` 通过 `${PIP_INDEX_URL:-https://mirrors.aliyun.com/pypi/simple/}` 传入该参数，本地默认行为不变；GitHub Actions 的 CI `docker-build`（写入 `backend/.env.ci`）与 Publish/Deploy 复用的 `publish-images.yml` 后端 `build_args` 改用官方 `https://pypi.org/simple/`，避免 GitHub-hosted runner 访问阿里云镜像时发生 `ReadTimeoutError`，`--require-hashes`、锁定版本与 TLS 校验保持不变。

2026-10-31 安全审计修复：已移除 `--trusted-host mirrors.aliyun.com`。该参数会让 pip 对该主机跳过 TLS 证书校验（即使地址是 `https://`），镜像源本身证书有效，无需该参数；`backend/tests/test_deploy_dockerfile_pip_tls.py` 防止回退。后端镜像（`backend/docker/Dockerfile`）现从 `backend/requirements.lock` 以 `pip install --require-hashes --no-deps` 安装，锁文件由 `uv pip compile requirements.txt -c <生产 pip freeze> --python-version 3.11 --python-platform linux --generate-hashes --index-url https://mirrors.aliyun.com/pypi/simple/ -o requirements.lock` 生成（以生产镜像版本为约束，针对构建实际使用的阿里云镜像解析；直接按 pypi.org 解析会选到镜像尚未同步的版本而构建失败）；修改 `requirements.txt` 后必须重新生成，`backend/tests/test_deploy_requirements_lock.py` 检查覆盖。可选的 `requirements-ocr.txt`（仅 `INSTALL_OCR=true` 的本地镜像）和 `deploy/Dockerfile.prod`、`backend/Dockerfile`（开发用）仍未锁定。

本地/服务器带宽有限（~20KB/s），不使用国内源时依赖下载可能需要较长时间，阿里云源可缩短本地后端镜像构建时间；GitHub-hosted runner 使用官方 PyPI（见上）。

2026-11-19 数据库依赖批次将 aiosqlite 更新至 `0.22.1`、Alembic 更新至 `1.20.1`，并同步生产哈希锁；其余 87 个锁条目保持不变。独立 Python3.11/3.12 环境完成按锁安装，SQLite/PostgreSQL15 的 11 个迁移检查点回环通过。aiosqlite 0.22 的连接不再继承 Thread，业务代码应保持连接/会话上下文与引擎 dispose，不应依赖 Thread 私有接口。生产锁门禁已增加直接精确版本一致性检查。此次本地验证不表示已部署，详情与既有重复索引问题见 `docs/engineering/records/dependency-second-batch_2026-11-19.md`。

如阿里云不可用，备选：
- 清华：`https://pypi.tuna.tsinghua.edu.cn/simple/`
- 中科大：`https://pypi.mirrors.ustc.edu.cn/simple/`

### Redis 持久化、容量与备份

生产 Redis 显式配置（`deploy/docker-compose.prod.yml`）：

```yaml
command:
  - redis-server
  - --appendonly
  - "yes"
  - --appendfsync
  - everysec
  - --maxmemory
  - 192mb
  - --maxmemory-policy
  - noeviction
```

设计要点：

- **AOF everysec**：任务队列、JWT 黑名单/nbf、fencing 计数、暂存引用计数都是不可丢失状态；崩溃最多丢约 1 秒写入。
- **noeviction**：禁止因内存压力淘汰队列/锁/黑名单键。达到 `maxmemory` 时写入失败，由上层 fail-closed 并告警，而不是静默丢数据。
- **容器上限 256m / maxmemory 192mb**：差值留给 AOF 重写缓冲、分配器碎片。生产实测数据仅约 2.3MB，192MB 有充足余量。

备份与还原：

```bash
cd <deploy-root>

# 备份 PostgreSQL + Redis（推荐）
bash deploy/scripts/deploy.sh backup

# 仅备份 Redis
bash deploy/scripts/deploy.sh backup-redis
bash deploy/scripts/redis_backup.sh list

# 从 RDB 安全恢复（脚本会停止 Redis、快照旧数据、重建 AOF 后再启动）
bash deploy/scripts/deploy.sh redis-restore <deploy-root>/redis_backups/<backup>.rdb

# 也可通过 Makefile 调用
cd deploy && make redis-restore BACKUP=<deploy-root>/redis_backups/<backup>.rdb
```

> Redis 备份通过 `BGSAVE` 生成原生 RDB 快照；默认归档到宿主机 `<deploy-root>/redis_backups`，脚本校验文件头并以时间戳归档，默认保留 14 天（`REDIS_BACKUP_RETENTION_DAYS`）。备份文件不会写入 Redis 命名卷；如需改目录，可设置宿主机路径 `REDIS_BACKUP_DIR`。请将 Redis 备份纳入与 PostgreSQL 相同的异地/离线保留策略。
>
> **为什么需要专用恢复脚本**：生产已开启 AOF，直接替换 `/data/dump.rdb` 后 `docker restart` 会优先加载 `appendonlydir`，可能表现为恢复后 `DBSIZE=0`。`redis_restore.sh` 会先保留旧数据目录快照，清空旧 AOF/RDB，使用临时 Redis 从 RDB 加载并校验 `DBSIZE>0`，再触发 AOF 重写，最后恢复生产容器并校验 `PING`、`DBSIZE`、`INFO persistence`。
>
> 详细键空间、失败降级矩阵与遗留风险见 **[docs/architecture/REDIS_USAGE.md](../architecture/REDIS_USAGE.md)**。

### Docker layer cache 保留

- `requirements.txt` → `pip install` 在 builder 前一阶段
- 生产构建传入 `INSTALL_OCR=false`，不会安装 `requirements-ocr.txt` 或 `paddleocr`
- 本地 OCR 开发构建可保留默认 `INSTALL_OCR=true`，不作为生产镜像来源
- 日常 `update` 不使用 `--no-cache` 或默认 `--pull`
- 修改 `requirements.txt` 会破坏运行时依赖 layer cache，触发重新下载

---

## 4. 禁止操作

以下动作**禁止**作为日常部署默认操作：

- ❌ `docker compose down` — 会停止 postgres/redis/nginx
- ❌ `docker compose build --no-cache` — 破坏 layer cache
- ❌ `docker compose pull` — 不需要每日检查基础镜像更新
- ❌ `docker system prune -a` — 清除所有未使用镜像
- ❌ 删除 Docker volumes — 会导致 PostgreSQL 数据丢失
- ❌ 从本地覆盖服务器 `backend/.env`、`cert/`、密钥
- ❌ 默认执行数据库迁移（迁移应为显式操作）

---

## 5. 历史入口说明

以下路径已降级为历史/备用，**不**作为当前生产推荐入口：

| 路径 | 状态 | 说明 |
|------|------|------|
| `deploy/docker-compose.prod.yml` | 旧 Compose 回退 | 2026-12-27 起由单节点 K3s 替代 |
| `deploy/scripts/deploy.sh` | 旧 Compose 回退脚本 | 正常发布被 ACTIVE 标记拦截，仅维护窗口回退使用 |
| `deploy/docker-compose.yml` | 历史生产 | 已不推荐使用 |
| `deploy/docker-compose.dev.yml` | 开发入口 | 仅开发场景 |
| `deploy/deploy.sh` | 兼容转发 | 转发到 `deploy/scripts/deploy.sh` |
| `deploy/backup.sh` | 兼容转发 | 转发到 `deploy/scripts/backup.sh` |
| `deploy/scripts/init-db.sh` | 历史 | 使用 `deploy.sh migrate` 替代 |
| `backend/docker/docker-compose.yml` | 历史 | 已从服务器清理 |

---

## 拆分内容索引（2026-11-08）

| 原章节 | 内容 | 现位置 |
|--------|------|--------|
| §0.1–0.3 | 2026-11-06 三次生产发布（科目目录匿名读取、共享 AI 健康与预热重试、AI 审查收敛） | `docs/project/DEPLOY_CHANGELOG.md` §0 |
| §6 | 数据库迁移审计（2026-06-28） | `docs/project/DEPLOY_CHANGELOG.md` §6 |
| §7 | 生产强化部署说明（2026-07-25，含 PROCESS_ROLE、连接预算与启动自检清单） | `docs/project/DEPLOY_CHANGELOG.md` §7 |
| §8 | 生产强化 Batch 8–11（2026-07-26；§8.8 含 readiness Host 头探针验证清单） | `docs/project/DEPLOY_CHANGELOG.md` §8 |
| §9.1–9.5 | 部署问题与修复（worker 缺失、worker 校验、函数图渲染慢、model_name bug、容器时区） | `docs/project/DEPLOY_BUGS_HISTORY.md` §9 |

> 外部活跃文档按 § 编号的引用已同步改指新文件；`prompts/` 历史任务记录中的 § 引用按本索引对照，不改写原文。

---

## 相关链接

- [[docs/operations/README.md|operations/README]] — 当前部署与运维入口
- [[docs/operations/k3s-single-node-migration.md|k3s-single-node-migration]] — 当前 K3s 运行手册
- [[docs/project/DEPLOY_CHANGELOG.md|DEPLOY_CHANGELOG]] — 生产发布与部署变更记录
- [[docs/project/DEPLOY_BUGS_HISTORY.md|DEPLOY_BUGS_HISTORY]] — 部署问题与修复记录
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/project/ROADMAP.md|ROADMAP]] — 现行范围
- [[docs/project/CHANGELOG.md|CHANGELOG]] — 项目变更记录
- [[docs/project/BUGS_HISTORY.md|BUGS_HISTORY]] — 缺陷历史归档
- [[docs/architecture/PRODUCTION_ARCH.md|PRODUCTION_ARCH]] — 生产架构
- [[docs/architecture/REDIS_USAGE.md|REDIS_USAGE]] — Redis 使用与备份恢复
