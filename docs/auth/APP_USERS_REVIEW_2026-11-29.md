# 双端用户与默认昵称代码审查

日期：2026-11-29，Asia/Shanghai。范围为 5f77a921 的变更及相邻的管理端用户写入、身份锁。审查包含 BUG、内聚性、耦合性、复用性与有证据的死代码清理。

## 已修复问题

| 优先级 | 触发与影响 | 修复 |
| --- | --- | --- |
| P1 | 管理端已加载用户时，普通用户在另一事务完成合并/注销，旧管理请求仍能修改、封禁、解封旧 ID，或修改旧账号的管理员映射；列表隐藏不能代替写入保护。 | 五个管理写入入口共享锁定后刷新的生命周期检查。只允许 active 且未删除的用户继续操作，封禁账号仍可正常解封。历史详情继续可读，不把旧 ID 的操作自动转移给主账号。 |
| P2 | SQLite 忽略 FOR UPDATE；昵称补齐读完候选并保存备份后，用户可能已编辑昵称或改变生命周期，原 ORM UPDATE 仍会覆盖。 | 补齐与回退共用条件更新，同时核对生命周期、删除状态、原昵称和原修改时间。返回实际写入行数，保留事务与持久备份。SQLite CURRENT_TIMESTAMP 无小数与驱动绑定的 .000000 形式做精确等价兼容，不截断微秒。 |
| P2 | 身份锁通过 no-op UPDATE 获取行锁，但 ORM onupdate 仍修改 updated_at；单纯加锁被错误记录为资料修改。 | 共用底层 user_row_lock_service，显式保持 updated_at 自身值；同一实现支持 PostgreSQL 与 SQLite。 |
| P3 / 死分支 | 默认昵称生效后，注册 challenge 仍写入并强制校验 username_display；create_password_account 的 display_name 已没有参数消费者。 | 删除冗余 challenge 字段及校验、无使用者的参数和对应 import/赋值，账号密码注册直接复用 ORM 默认昵称。旧 challenge 的额外字段继续兼容。 |

## 结构审查

- 管理端可写生命周期策略保留在 admin_app_user_service；认证可用性策略保留在 identity_service。两者只共享持久层用户锁，管理服务不调用认证私有方法。
- 两个真实调用方共用用户锁，消除 SQLite 与 PostgreSQL 锁实现漂移；身份层原 _lock_user 继续保留其既有校验/错误契约。
- 默认昵称仍只有 core/user_nickname 的一个生成规则，账号密码注册由 ORM 承接，不重复注册策略。
- 补齐和回退复用同一字段条件更新，避免两个方向的资格检查不一致。
- 仅清理上述已验证的无用路径。补齐、字段回退、旧账号审计详情均有实际运维或历史用途，保留。

## 证据与限制

先使用 codebase-memory Verify 查找 list_app_users、get_user_type、create_password_account 及封禁双向调用，检查精确路径覆盖。图谱为 2026-11-23 的主工作区快照；新脚本被排除，新/修改文件均已读取当前工作树。参数/字段调用者另以 backend/app、tests、scripts 的当前源码核实。这是上述有限范围的审查，不构成全仓库无 BUG 或无死代码证明。

修复前 29 个针对性用例复现生命周期检查与补齐并发问题。修复后相关 163 个独立用例通过（注册/管理列表/普通用户关联/多身份/兼容等 122 个，管理服务 30 个，昵称 11 个），含 32 个新增用例；Ruff 与 diff 检查通过。新增测试覆盖旧/新注册 challenge 兼容、SQLite 独立连接在写入前修改昵称/生命周期/删除时间/修改时间（仅差一微秒），以及五个写入口面对五种不可写状态的矩阵。

隔离 PostgreSQL app_users_verify_20261129 用 pg_blocking_pids 确认真实锁等待，验证「合并先提交→拒绝旧管理写入」与「封禁先提交→拒绝合并」两种顺序，以及加锁不改变资料时间。完整服务账号统一、列表双端分类/分页、补齐幂等、并发昵称保留及字段回退再次验证通过；模拟的是微信身份证明和审计输出，不代真实用户操作。

复核依据：

- [SQLAlchemy SQLite 方言与事务说明](https://docs.sqlalchemy.org/en/20/dialects/sqlite.html)
- [PostgreSQL 显式锁与行锁](https://www.postgresql.org/docs/current/explicit-locking.html)

候选镜像基于实际生产镜像加六个增量源码文件构建，保留独立功能与构建缓存。代码 4ab5077d 已发布到生产 app/worker/scheduler，镜像 sha256:b0994fd7a2913aba34aea2bd6b3abb3b73f3e6a586aca15d88d22fcf6e3a52f0。8 个业务容器运行、重启次数均为 0，API/PostgreSQL/Redis 健康。核对 1,803 个源码/配置路径、983 个旧运行文件与六个增量文件，保留原运行配置与独立审计/学情功能，前端容器不变，schema 仍为 v32。

生产数据库只读复核列表、筛选、序列化与此前补齐的 10 行昵称；未再次执行补齐，未代真实用户执行合并。公开健康检查、/app-users 与用户个人中心均 200，匿名关联 API 401 为预期。服务器私有备份 /data/backups/app-users-review-20261129/（整库备份 23,712,646 字节，另含旧源码、镜像和回退守卫）。rollback-production.sh 已检查语法，未在生产执行回退。

证据：[生产验证](evidence/app-users-review-2026-11-29/production-verification.json)、[独立 PostgreSQL 验证](evidence/app-users-review-2026-11-29/isolated-postgres-verification.json)。
