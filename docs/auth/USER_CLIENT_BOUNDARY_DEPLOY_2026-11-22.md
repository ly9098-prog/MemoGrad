# 普通用户端边界生产发布（2026-11-22）

> 发布提交：`327d72c9b499b9e5028e74e46cd304d6ba5bc73b`
> 生产入口：`<production-host>:<deploy-root>`
> 完成时间：2026-11-22 07:12 CST
> GitHub：未推送，远端 CI 尚未运行本提交

## 1. 发布范围

- `/app-users` 管理全部普通用户，按当前身份集合区分 `web`、`miniprogram`、`both`；无身份为 `unknown` 且只出现在“全部”。
- 列表提供互斥类型筛选、类型徽标、首次注册来源、最近活跃端/时间、脱敏身份详情和 CSV 导出。
- `users` 新增可空 `registration_source`、`last_active_client`、`last_active_at`，并由三个 CHECK 约束限制合法值和活跃端/时间成对关系。
- 登录、Web/小程序 refresh 和绑定后重新签发会记录活跃端；同端 5 分钟节流，旧时间戳拒写，活动写入失败不阻断主会话且记录非敏感 warning。
- 条件更新只允许 `lifecycle_status=active`、未注销、未封禁账号写入，避免清理完成后的迟到登录恢复活动元数据。
- 小程序邮箱 OTP 收紧为 `client=web`；小程序只保留微信一键登录。微信 Web 绑定方式仍待定，旧绑定路由保持 404。

## 2. 审查与本地门禁

- `review-agent` 首轮发现 11 项，修复后复审。
- 交付前复审发现 6 项：OpenAPI 滑块票据必填、注销/匿名化元数据清理、CSV 活跃时间、RBAC 旧文案、活动失败告警、DB 文档过期；全部修复。
- 最终复审发现迟到活动写入的并发 P2；条件 UPDATE 增加账号状态限制并补真实 SQLite 状态回归后，复核为 `No findings.`。
- 后端最终定向：70 passed。前端：typecheck、Lint（0 error/73 既有 warning）、193 files/2259 tests、生产构建通过。
- SQLite：`v25 → v26 → v25` 通过；严格 Ruff、compileall、`git diff --check` 通过。

## 3. 备份与发布顺序

1. 只读盘点：生产为 `v25_user_password_auth`，八容器健康，磁盘剩余约 7.8G。
2. 备份 PostgreSQL 与 Redis；生成源码/环境/证书快照并为旧 app/worker/scheduler/admin/web 镜像打回滚标签。
3. rsync 同步源码，`backend/.env`、`backend/sql_backups` 与既有备份保留；关键文件 SHA-256 与本地一致。
4. 先构建包含 v26 的新后端镜像，再用新镜像执行 `alembic upgrade head`。
5. 执行 `deploy.sh update-all`，替换后端三角色、Admin、Web 和 Nginx。
6. 服务器 `.deploy-revision` 更新为 `327d72c9`。

备份目录：`<backup-dir>/user-boundary-20261122-327d72c9`，权限 700/600。

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `postgres.dump` | 22.4 MB | `c2e36937fb65207a7c4b77263633a0a2e822ecd009163a00f4477db361d85689` |
| `redis.rdb` | 31 KB | `4d442abcc4e23cd91220a3129eacfcaacaf5db035d5799ca1b855e443e40d82f` |
| `source-snapshot.tar.gz` | 3.2 MB | `5f3fd3ce50ad7375044ad8fed14015083117cf5c46069c4fb3027e1464052143` |

旧镜像回滚标签：`deploy-{app,worker,scheduler,admin,web}:rollback-user-boundary-327d72c9`。

## 4. 生产验收

| 项目 | 结果 |
| --- | --- |
| 容器 | app、worker、scheduler、admin、web、nginx、postgres、redis 全部 running；应用相关容器重启数 0 |
| 后端镜像 | app/worker/scheduler 创建于 2026-11-22 07:10 CST |
| 前端镜像 | admin/web 创建于 2026-11-22 07:11 CST |
| Alembic | `current/heads = v26_user_client_boundary`；`alembic check` 为 `No new upgrade operations detected` |
| users schema | 3 个新字段与 3 个 CHECK 约束存在；活跃端/时间成对违规 0 |
| 历史数据 | 7 个既有用户来源均为 `NULL`，未伪造首次注册端 |
| 权限文案 | `app-user:read/write/ban` 已为“普通用户”，数据库现有行同步更新 |
| OpenAPI | `/api/admin/v1/app-users` 与详情路由存在；`user_type` 参数存在；`EmailOtpStartRequest` 必填 `captcha_ticket` |
| 认证边界 | 未认证 `/api/admin/v1/app-users` 返回 401；旧 `/api/v1/auth/wechat/bind/confirm` 返回 404 |
| 前端产物 | Admin 构建产物包含 `/app-users`，页面 chunk 含“普通用户”标题与类型筛选 |
| 健康 | app readiness `{"status":"ok","degraded":false}`；live 公网 200；ready 内部 200、公网保持 403 保护 |
| 域名 | `check-auth-domains.py xzshub.top --timeout 5` 18/18 通过 |

## 5. 未验收

- 未持真实 Admin 凭据登录生产 `/app-users`，因此未做真实列表、筛选、详情、CSV、封禁/解封验收。
- 未执行真实微信、GitHub、SMTP 登录或绑定链路。
- 未做生产 PostgreSQL 上“注销与迟到活动写入”的破坏性并发演练；当前由数据库条件更新、约束和隔离 SQLite 回归覆盖。
- 未在真实浏览器复核窄屏、长身份摘要、错误恢复与弹窗交互。
- 未推送 GitHub，不能把本地门禁代替远端 CI。

## 6. 本地数据库迁移

2026-11-22 本地 `backend/postgraduate.db` 已从 `v22_merge_import_owner` 顺序升级至 `v26_user_client_boundary`。

- 迁移前备份：`<backup-dir>/postgraduate-before-v26.db`
- 备份 SHA-256：`47c43491d269eae63a6b01c1a20cca822d1521f4d1f66dc27883a6360b83df2e`
- 迁移前/后 `quick_check` 与 `integrity_check`：`ok`
- 迁移后 `PRAGMA foreign_key_check`：0 行
- v26 三字段及三个 CHECK 约束存在，活跃端/时间成对违规 0
- 核心表行数保持不变：users 701、questions 3403、question_imports 494、practice_records 86、wrong_questions 58、review_schedules 58、task_outbox 302、refresh_tokens 628、exam_papers 5
- 本地 `alembic check` 仍报告开发库既有的索引名、BigInt/DateTime 等历史漂移；未发现 v26 字段或约束缺失，本轮未擅自修复这些无关历史漂移。
