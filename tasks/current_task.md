# 普通练习逐题时间与顺序采集任务计划

日期：2026-11-27。原功能分支：`codex/practice-answer-trace`；共享工作区当前分支：`codex/user-web-pages`。状态：已提交ce45f9db并完成后端生产部署；小程序未发布。

## 目标与边界

仅为登录用户的随机、顺序、智能、相似练习补采集；不覆盖今日复习、考试或游客体验。
不增加页面、按钮、弹窗、操作步骤或逐题请求；沿用整组交卷。
保留 `answered_at` 的服务器交卷时间与 `used_time` 口径，不回填历史，不实施算法。
初始范围不包含线上业务库迁移、部署、服务重启或小程序发布。2026-11-27用户先追加授权生产环境隔离验收，再明确要求“提交并更新部署”：本轮允许按备份、验证、新镜像迁移及服务替换流程发布后端；小程序按现有发布渠道核对，不将后端上线等同于小程序发布。保留其他用户改动。

## 采集与接口契约

- 每次实际答案变化递增会话序号；同值事件不递增。记录首次非空答案和最后一次答案变化的时间/序号。
- 清空再重答保留首次记录；多空题首次填写任一空即首次作答，不代表整题完成。
- 客户端 UTC 时间不等于服务端认证时刻。检测时钟倒退或墙上时间与单调时钟增量偏差超过5秒，将该批标记为 `clock_anomaly`。
- 每个 answer 可选 `answer_timing`：`version=1`、`first_answered_at`、`last_answered_at`、`first_answer_seq`、`last_answer_seq`、`clock_status`（`client_reported/clock_anomaly`）。
- 后端校验格式、正整数及首次序号不大于最后；异常时钟不用于鉴权/判题或时刻修正。采集失败在客户端省略采集，继续原有交卷；显式非法请求按参数错误拒绝。
- PracticeRecord 新增可空 `practice_session_id` 外键及版本化 JSON `answer_timing`，由后端关联当前会话，同事务写入。旧数据保持NULL，不复制到行为投影。

## 恢复、幂等与兼容

- 冷恢复保存采集状态和计数器；旧草稿没有采集状态时整批不补造首次记录。
- 交卷时深拷贝并冻结采集信息；网络重试/结果恢复沿用相同快照，不重新计时。
- 无采集请求保持现有v3指纹；有采集请求使用v4并包含规范化采集信息。同request_id改变采集数据产生既有409冲突。
- 旧客户端可省略字段；token、题目版本、身份及投影链路保持原有边界。客户端序号只表达会话内顺序。

## 任务清单

- [x] 核对规范、代码索引及现有实现，创建功能分支，保存计划。
- [x] 后端schema、可空字段、迁移、提交指纹、同事务持久化。
- [x] 小程序采集模块、答案入口、冷恢复、冻结提交快照。
- [x] 单元/API/幂等/事务回滚回归；隔离SQLite全链升级及v28往返／关联保留验证。
- [x] 隔离PostgreSQL迁移验证：在生产服务器PostgreSQL 15.18独立临时库验证，v27→v28→v27→v28、旧记录保留、入向关联、FK及SET NULL全部通过；库/角色/容器已清理。
- [x] Node交互、计时、恢复、提交和架构/渲染不变性回归。
- [x] 后端compileall、严格Ruff、相关pytest及OpenAPI合约检查。
- [x] 同步API/schema/兼容文档，核对隐私说明。
- [x] 记录实际验证结果与环境限制，git diff --check。

## 验收与发布

验收包括正常首次作答、返回修改、清空重答、多空题、同毫秒操作、切后台、时钟异常、冷恢复、旧草稿、断网重交、提交篡改及全事务回滚。
新记录能保存采集与会话关联，历史/旧客户端仍可使用，页面及判题计时统计保持兼容。
微信开发者工具/真机不可用时必须标记未验证。
生产发布另行授权，顺序为备份验证、后端迁移/镜像、小程序、只读核验；停止采集可省略字段，不删历史/列。


## 实施与实际验收记录

- 新增 `backend/app/schemas/answer_timing.py` 与 `v28_practice_answer_timing`，序号严格为正整数；带时区的时间归一化UTC且保留微秒精度。无采集仍使用原v3指纹；有采集采用v4，规范化等价请求可重放，修改采集产生409。服务器交卷时间与used_time保持原口径。
- 小程序独立采集模块接入既有答案地图更新与整组交卷。保存首次/最后变化与序号，不保存历史答案；同值事件不递增。多空题首次填任一空就计首次交互，最终未完成题仍跳过。UTC设备时间独立于api.now；异常时钟sticky标记整批。采集异常省略metadata，不阻断交卷。
- 冷恢复重置单调基线，保留首次记录和计数；旧草稿/损坏采集状态整批禁用。提交时深拷贝并freeze答案及采集、session；断网重交与pending恢复复用快照。没有新增WXML/WXSS、按钮、弹窗或逐题网络请求，未触及复习/考试/游客业务。
- 后端扩大回归：1350项中1348通过、1跳过、1既有失败。失败为 `test_v14_to_head_preserves_existing_schema_data`，旧fixture在v23触发foreign_key_check；另在临时数据库将目标停在上一版v27独立复现同样失败，尚未进入v28，不归入本次修复。
- 最后一轮针对最终后端实现的82项检查全部通过：新schema、v3兼容、v4等价/篡改重放、真实签名提交落库、session关联、outbox后故障整事务回滚、UTC精度、SQLite迁移往返、保留旧行/入向关联、外键SET NULL、SQLite完整空库升级至head、单一Alembic head、架构边界及OpenAPI。
- 最终Node回归592项：591通过、1跳过（缺少原生WXML编译产物）；包括真实Page交互/冷恢复、整组提交与断网重试、损坏草稿、时钟阈值、架构预算、render-invariant。359个学习模块通过300行／函数50行预算。
- 冷恢复状态与已填写答案一致性加固后，末次57项定向Node回归全部通过。
- 额外渲染fixture回归31/31通过；compileall、14个变更Python文件严格Ruff、两份CI YAML解析、git diff --check通过。OpenAPI导出384 paths/512 schemas；按既有脚本生成TypeScript并通过管理端合约tsc。生成产物保留在临时目录，不加入源码。
- 新增测试已登记至现有CI固定清单。`docs/backend/API_SPEC.md`、`docs/backend/DB_SCHEMA.md`、`docs/architecture/PRACTICE_SUBMISSION_COMPATIBILITY.md`已更新；docs依仓库规则被Git忽略，不会随分支自动提交／推送，需另行备份和评审。
- 隐私文案核对已记录在提交兼容文档：保留学习记录范围，不新增外传，不保存完整点击/答案历史；后续论文、研究导出或第三方共享的告知授权尚待单独核对，本次没有执行。
- 初轮未验证的PostgreSQL迁移已通过本轮生产服务器隔离验收；仍未验证微信开发者工具编译与真机；单调时钟回退Date.now时无法可靠识别向前跳钟，跨进程离线期间的向前调时也无法确认。客户端记录不是可信服务器时刻；首次交互并非首次判题标签，后续研究仍须处理修改答案导致的标签泄漏。
- 用户原有 `prompts/tasks/current_task.md` 空白改动与 `clean-wsl-memory.sh` 保留。本次未提交／推送Git，未访问生产库，未执行生产迁移、服务重启、训练或小程序发布。


## 追加授权与修复验收（2026-11-27）

- 用户追加要求：允许生产环境验收，修复此前1项既有迁移测试失败。当前共享工作区已由其他任务切至 `codex/user-web-pages`，未擅自切分支，保留并行管理端页面等改动。
- 根因通过测试临时SQLite库只读PRAGMA确认：旧fixture存在5个悬空外键，涉及users/knowledge_points/questions/formula_cards。补齐所需用户、科目、知识点、题目、公式分类与公式卡，fixture插入阶段启用foreign_keys，并在迁移前后断言foreign_key_check为空，同时校验原业务内容与关联ID保留。未修改v23或降低迁移校验。
- 修复后完整本地回归1351项：1350通过、1跳过、0失败。相关迁移专项13通过、4因本地缺少PostgreSQL配置跳过；这部分PostgreSQL场景随后在服务器临时库完成。Ruff、compileall、git diff --check及两份CI YAML解析通过。
- 生产服务器使用运行中后端同一镜像另起容器，读取本次源码；独立随机命名数据库及非超级用户角色，合成测试数据，不拷贝真实业务数据；限制0.75CPU、512MiB、128PIDs，不连接生产Redis或数据卷。
- PostgreSQL15.18：完整升级至v27，v27→v28→v27→v28通过；另在独立测试schema验证旧行、入向关联、FK拒绝孤儿及SET NULL。
- 5项PostgreSQL提交集成全部通过：采集/session关联持久化、canonical重放与改动冲突、同请求并发winner、并发不同payload冲突、outbox失败全事务回滚、旧outbox恢复边界。既有集成payload加入timing以覆盖新旧事务协议兼容。
- 服务器同镜像Python3.11另运行API/schema/会话统计/SQLite与PostgreSQL迁移等142项回归，全部通过。测试环境最初的配置与打包／只读工作目录问题已调整后通过，未修改业务实现绕过检查。仍有现有Starlette弃用与asyncpg取消协程警告，不计为无警告运行。
- 验收后只读核验：业务库仍v27、无新增两列；临时数据库与角色均0、无临时测试容器；app/PostgreSQL/Redis healthy，worker/scheduler running。公网GET /health/live=200，未鉴权GET /api/v1/practice/records=401。未部署／迁移线上业务库，未重启线上容器，未发布小程序，未训练模型。
- CI增加修复后的迁移smoke回归及PostgreSQL提交集成专用步骤。详细范围与证据见 `docs/audit/PRACTICE_ANSWER_TIMING_ACCEPTANCE_2026-11-27.md`（docs被Git忽略，需另行备份）。


## 提交与生产部署（2026-11-27，后端已完成）

- 用户明确授权“提交并更新部署”。当前后端/部署源码与生产基线ac769c84之间没有其他已提交差异；仅同步本任务后端运行文件，不发布并行Web页面改动。
- 发布步骤：定向Git提交；保留旧镜像与源码；业务库备份并在临时库恢复校验；构建app/worker/scheduler；新镜像执行v28；替换三角色并reload nginx；只读核验schema、服务和公网接口。
- 小程序现有文档采用微信开发者工具人工发布；仓库未发现miniprogram-ci发布通道。未取得平台上传/审核结果前，不宣称新采集已在已发布小程序中生效。

- 功能提交：`ce45f9db feat(practice): 采集逐题作答时间与顺序并修复迁移测试`，32个文件；未推送。保留prompts任务文件与clean-wsl-memory.sh用户改动。
- 生产1108个后端基线文件与ac769c84一致；定向同步7个运行文件。保留旧三角色镜像、源码与保护配置哈希；缓存构建app/worker/scheduler，未替换admin/web/nginx/PostgreSQL/Redis容器，仅reload nginx。
- 业务库备份23,663,931字节，SHA256 `91862e9e9f99250119a7fc0524af13eb1cfe6f6d8137f67623bf9452b01cbf34`；临时库完整恢复成功，1327条答题记录、177个练习会话，所有FK已验证，恢复库已删除。此恢复演练使用业务备份，仅核验数量/结构，未运行测试或输出逐行数据。
- 新镜像one-off执行v27→v28成功。线上只读核验两列均可空，session外键有效且SET NULL；1327条历史记录不回填，timing/session新列非空数均0。
- API healthy，Worker/Scheduler running，三角色restart=0、OOM=false；7个源文件在三镜像内哈希一致；新容器启动以来日志ERROR/CRITICAL/FATAL/traceback行数均0。公网www/api health=200，未登录records=401，两站dashboard=200；readiness=ok且degraded=false。
- 首次容器内readiness脚本省略Host触发400，补正确Host:xzshub.top后通过；这是验收请求修正，未修改服务鉴权或ALLOWED_HOSTS。
- 生产标记ce45f9db，组件标记区分backend=ce45f9db、admin/web=ac769c8、小程序未发布。证据及回退说明：`/data/backups/practice-timing-ce45f9db-20261127/`。回退可恢复旧镜像并保留v28可空列，禁止自动覆盖业务库。
- 小程序需微信开发者工具编译/真机及上传审核发布；现有渠道为人工发布，未获得上传发布结果。后端已可接受新字段，但现有已发布小程序不会自动开始采集；本次没有使用真实用户写入答题做验收。
