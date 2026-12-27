# PostgreSQL 生产数据库备份与恢复

> 当前生产说明（2026-12-28）：生产已迁移到单节点 K3s。当前自动备份由 `memograd-backup.timer` 触发，依次执行数据库/Redis 备份、主机快照和 age 加密；完整运行与恢复边界见[单节点 K3s 迁移运行手册](operations/k3s-single-node-migration.md)。
> 本文使用 `<production-host>`、`<deploy-root>`、`<backup-dir>`、`<backup-file>` 表示环境相关值，均不是可直接执行的示例值。第 1 节描述当前 K3s 生产流程；第 2 节起为 `scripts/postgres_backup.py` 和旧 Compose/宿主机回退资料，不代表当前生产。

## 1. 当前 K3s 生产自动备份

当前生产运行单节点 K3s：K3s 控制面使用 SQLite，业务 PostgreSQL 15 与 Redis 7 运行在 `memograd` 命名空间中。

| 组件 | 当前职责 |
|---|---|
| `deploy/k3s/backup.sh` | 备份 PostgreSQL 业务库、PostgreSQL 全局角色与 Redis，校验格式并发布 `COMPLETE`；不恢复、不加密、不清理旧备份。 |
| `memograd-backup.service` | 依次执行 `backup.sh`、`snapshot_host.py` 与 `seal_backup.py --remove-plaintext`。 |
| `memograd-backup.timer` | 每日本机时间 03:30 触发，随机延迟最多 5 分钟，`Persistent=true`。 |
| `deploy/k3s/snapshot_host.py` | 需以 root 运行；生成主机快照及 SHA-256 manifest，并清理过期的完整备份集。 |
| `deploy/k3s/seal_backup.py` | 使用服务器外保存私钥对应的 age 公钥加密每个完整备份集，校验后发布 `sealed-*`；日常任务成功后删除本次明文。 |
| `deploy/k3s/sync_backups.py`、`memograd-backup-offsite.service/timer` | 已提供固定 SSH 主机身份的加密备份异机同步工具与每日 04:30 定时单元；生产目标尚未配置，验证成功后再启用 timer。 |

### 自动备份内容

- `backup.sh memograd <backup-dir>` 要求 `<backup-dir>` 为绝对路径并创建 UTC 时间戳命名的私有目录；`snapshot_host.py` 还要求 `<backup-dir>` 本身为仅 root 可访问的 `0700` 目录：
  - 数据库集：`<backup-dir>/<YYYYmmddTHHMMSSZ>-XXXXXX/`，包含 `postgres.dump`、`postgres-globals.sql`、`redis.rdb` 与 `COMPLETE`。
  - PostgreSQL 使用 `pg_dump -Fc`，随后在 PostgreSQL Pod 内以 `pg_restore --file=/dev/null` 做格式校验；全局角色使用 `pg_dumpall --globals-only` 导出。Redis 使用现有 ACL 用户执行 `redis-cli --rdb`，并以 `redis-check-rdb` 校验。
  - 任一步失败都不会发布 `COMPLETE`。单独执行 `backup.sh` 不会清理旧备份。
- `memograd-backup.service` 随后调用 `snapshot_host.py`，生成 `<backup-dir>/host-<YYYYmmddTHHMMSSZ>-XXXXXX/` 主机集，包含在线 SQLite 快照 `state.db`、`files.tar.gz`、`manifest.json`、`COMPLETE` 及配置副本。
  - 主机数据覆盖 K3s SQLite、K3s 配置/server token/Secret 加密配置、后端环境文件、旧 Compose 与 Nginx 模板、证书；`files.tar.gz` 覆盖六个媒体卷。
  - SQLite 在线快照执行 `quick_check` 并固化为独立 DELETE journal 文件；`manifest.json` 记录各文件 SHA-256。
- 最后一个 `ExecStartPost` 调用 `seal_backup.py`：把每个完整原生备份集打包为 `sealed-<原目录名>/backup.tar.age`，附带加密归档的 `manifest.json` 与 `COMPLETE`，校验成功后删除本次明文。任一步失败时不会把不完整目录当作成功加密集。
- 原生集与 `sealed-*` 集均按类别清理超过 14 天的旧备份，并至少保留最近 3 份完整集；含额外文件、符号链接或缺少 `COMPLETE` 的目录不会被清理。

### 一致性、保留与恢复边界

- PostgreSQL、Redis 与主机文件是各自独立时间点，不是跨系统原子快照；文件卷需严格一致时，应在维护停写状态单独备份。
- `deploy/k3s/` 未实现自动恢复、自动卸载或集群资源 prune。当前 `memograd-backup.timer` 只负责服务器本地的原生备份、主机快照和加密；异机同步工具已提供，但生产尚未配置目标，因此不能视为已启用自动异机灾备。仍需配置磁盘告警和定期恢复演练。
- 恢复必须按[单节点 K3s 迁移运行手册](operations/k3s-single-node-migration.md)审核，并在维护停写窗口执行；不得把普通 `pg_restore` 示例直接视为 K3s 自动恢复方案。
- 解密后应先按 `manifest.json` 核对内容，再恢复 PostgreSQL 全局角色、业务库、Redis 与主机文件。私钥保存在服务器外，恢复暂存明文仅允许位于受保护环境并在完成后清理。

### 常用只读检查与手工备份命令

```bash
# 在 K3s 主机以 root 执行
systemctl status memograd-backup.timer
systemctl list-timers --all 'memograd-backup*.timer'
journalctl -u memograd-backup.service -n 100 --no-pager

# 经授权后只生成未加密的原生备份；不会生成主机快照、自动加密、清理或上传异机
bash <deploy-root>/deploy/k3s/backup.sh memograd <backup-dir>
```

---

## 2. 旧 Compose/宿主机备份脚本（回退参考）

### 设计原则

以下流程仅适用于旧 Compose 或宿主机回退模式下的 `scripts/postgres_backup.py`，不用于当前 K3s 生产。脚本只备份 PostgreSQL，通过服务器级
定时任务（systemd timer / crontab）执行，**不放入 FastAPI 应用进程内部**。

### 为什么备份不能放入 FastAPI 进程内部？

| 问题 | 说明 |
|------|------|
| 多 worker 重复执行 | FastAPI 通常启动多个 worker/进程，每个都会执行备份，浪费资源甚至冲撞 |
| 多实例冲突 | 横向扩展到多台服务器后，每台都跑备份会导致重复 |
| 应用重启中断 | 部署重启时备份可能被中断，产生不完整备份文件 |
| 内存竞争 | `pg_dump` 消耗较多内存，与业务请求争抢资源 |
| 进程内定时不可靠 | Gunicorn 的 preload、worker 回收、信号处理都可能干扰定时器 |
| 职责分离 | 备份是运维职责，不应与应用代码耦合 |

正确的做法：操作系统级定时任务 → 独立进程 → 备份脚本 → 数据库。

---

## 3. 旧脚本说明

### 文件位置

```text
scripts/postgres_backup.py
```

### 环境变量

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `DATABASE_URL` | PostgreSQL 连接串（必填） | — |
| `BACKUP_DIR` | 备份文件输出目录 | 项目根目录下的相对 `backups/` 目录（示例统一用 `<backup-dir>`） |
| `BACKUP_RETENTION_DAYS` | 备份保留天数 | `14` |
| `BACKUP_PREFIX` | 备份文件名前缀 | `postgraduate` |
| `BACKUP_LOG_FILE` | 日志文件路径 | `logs/postgres_backup.log` |
| `BACKUP_LOCK_FILE` | 文件锁路径（防并发） | `/tmp/postgraduate_postgres_backup.lock` |
| `BACKUP_COMMAND_TIMEOUT_SEC` | pg_dump 超时秒数 | `3600` |
| `BACKUP_COMPRESSION_LEVEL` | pg_dump 压缩级别 0-9 | `6` |
| `BACKUP_VERIFY_RESTORE_ENABLED` | 是否启用自动恢复验证 | `false` |
| `APP_ENV` | 环境标识，仅用于日志 | — |

### 支持的 DATABASE_URL 格式

```text
postgresql://user:<db-password>@<production-host>:5432/dbname
postgresql+asyncpg://user:<db-password>@<production-host>:5432/dbname
postgres://user:<db-password>@<production-host>:5432/dbname
```

如果 `DATABASE_URL` 指向 SQLite，脚本会直接报错退出。

### 手动执行（测试用）

```bash
# 宿主机直接执行（旧脚本）
cd <deploy-root>
source .venv/bin/activate
python scripts/postgres_backup.py

# Docker 模式执行（旧 Compose）
cd <deploy-root>
docker compose -f deploy/docker-compose.prod.yml --env-file backend/.env run --rm backup
```

### 验证备份恢复（安全测试）

使用临时数据库验证备份文件的完整性：

```bash
# 恢复到临时库并检查关键表
python scripts/postgres_backup.py verify-restore <backup-dir>/<backup-file>.dump

# Docker 模式
docker compose -f deploy/docker-compose.prod.yml --env-file backend/.env run --rm backup \
  verify-restore <backup-dir>/<backup-file>.dump
```

### 备份流程（原子写入）

每次备份执行以下步骤：

1. **写入临时文件** — pg_dump 输出到 `.partial` 后缀的临时文件
2. **校验** — pg_restore --list 检查 TOC 条目数
3. **原子重命名** — os.replace() 将临时文件改为最终 `.dump` 文件
4. **SHA-256** — 计算备份文件哈希值
5. **Manifest** — 将备份元数据追加到 `manifest.json`
6. **清理** — 删除过期备份和残留的 `.partial` 文件

如果任何步骤失败，`.partial` 文件会被自动清理，不会产生伪成功文件。

### 备份文件

命名格式：

```text
{prefix}_postgres_YYYYMMDD_HHMMSS.dump
```

示例：

```text
postgraduate_postgres_20260704_030000.dump
```

备份格式为 `pg_dump --format=custom`，可使用 `pg_restore` 灵活恢复。

---

## 4. 旧 Compose 生产定时任务配置（回退参考）

### 方案 A：旧 Compose systemd timer

#### 1. 复制服务文件

```bash
sudo cp deploy/systemd/postgres-backup.service /etc/systemd/system/
sudo cp deploy/systemd/postgres-backup.timer  /etc/systemd/system/
```

#### 2. 根据实际部署路径修改 EnvironmentFile 和 ExecStart

编辑 `/etc/systemd/system/postgres-backup.service`，把模板中的部署路径替换为 `<deploy-root>` 对应的绝对路径：

```bash
sudo systemctl edit postgres-backup.service
```

也可直接编辑该 service 文件，并确认 `EnvironmentFile`、`ExecStart` 与 `ReadWritePaths` 均使用同一 `<deploy-root>` / `<backup-dir>`。

> **宿主机关联**：systemd service 默认使用宿主机 Python 环境 + pg_dump。
> 如果宿主机未安装 PostgreSQL 客户端，改用 Docker 模式（见下方注释）。

#### 3. 启动定时器

```bash
sudo systemctl daemon-reload
sudo systemctl enable postgres-backup.timer
sudo systemctl start  postgres-backup.timer
```

#### 4. 验证启用状态

```bash
sudo systemctl status postgres-backup.timer
sudo systemctl list-timers --all | grep -i backup
```

#### 5. 查看备份日志

```bash
sudo journalctl -u postgres-backup.service -n 100 --no-pager
```

#### 6. 查看下次执行时间

```bash
systemctl list-timers --all | grep postgres-backup
systemctl show postgres-backup.timer | grep NextElapse
```

---

### 旧 Compose 备选方案 B：Docker Compose backup 服务

旧 Compose 生产配置中已定义仅用于回退的 `backup` 服务（带 `profiles: [manual]`，不随 `compose up` 自动启动）。

#### Docker 模式前置条件

- `deploy/Dockerfile.backup` 必须存在并纳入版本控制。`.gitignore` 中的 `*.backup` 规则会误伤该文件，仓库已用 `!deploy/Dockerfile.backup` 显式放行。
- 根目录 `.dockerignore` 将备份镜像构建上下文限制为 `scripts/postgres_backup.py`，避免把本地数据库、`node_modules` 和构建产物发送给 Docker daemon。
- systemd 单元设置 `DOCKER_CONFIG=<deploy-root>/.docker`，并把它与 `<backup-dir>` 写入 `ReadWritePaths`。这两个目录必须提前存在，否则服务会以 `226/NAMESPACE` 失败。

#### 通过 systemd timer 执行 Docker 备份

修改 `deploy/systemd/postgres-backup.service`，将 ExecStart 替换为：

```ini
ExecStart=/usr/bin/docker compose -f <deploy-root>/deploy/docker-compose.prod.yml --env-file <deploy-root>/backend/.env run --rm backup
```

#### 手动执行

```bash
# 旧 Compose 回退：通过 deploy.sh
bash deploy/scripts/deploy.sh backup

# 旧 Compose 回退：直接调用 Docker Compose
docker compose -f deploy/docker-compose.prod.yml --env-file backend/.env run --rm backup
```

#### Docker 备份模式的优点

- 不需要宿主机安装 PostgreSQL 客户端
- 备份容器与 postgres 在同一 Docker 网络
- 资源隔离（不占用 app 容器资源）
- 备份数据卷 `backup_data` 持久化存储

---

### 备选方案 C：crontab

**注意：不要同时启用 systemd timer 和 crontab，避免重复备份。**

```bash
# 编辑 crontab
crontab -e

# 旧 Compose 回退：添加以下行（每天凌晨 3:00 执行）
0 3 * * * cd <deploy-root> && <deploy-root>/.venv/bin/python scripts/postgres_backup.py >> logs/postgres_backup.log 2>&1
```

---

### 安全考虑

- 数据库密码通过环境变量 `DATABASE_URL` 传入，不在脚本中硬编码
- 日志中密码被脱敏（显示为 `****`）
- `pg_dump` 使用 `PGPASSWORD` 环境变量传递密码，不在进程命令行中暴露
- 备份目录建议权限：`chmod 700 <backup-dir>`
- 备份文件建议权限：`chmod 600 <backup-dir>/*.dump`
- 备份文件不应提交到 Git（已在 `.gitignore` 中排除）

---

## 5. 手动恢复说明（通用）

### 重要：恢复前必读

> 本节是手工恢复流程，不表示 `deploy/k3s/` 提供自动恢复。当前 K3s `backup.sh` 的 dump 位于 `<backup-dir>/<YYYYmmddTHHMMSSZ>-XXXXXX/postgres.dump`，旧脚本文件为 `<backup-dir>/postgraduate_postgres_YYYYMMDD_HHMMSS.dump`；以下命令统一用 `<backup-dir>/<backup-file>.dump` 表示实际文件。生产恢复前必须先按[单节点 K3s 迁移运行手册](operations/k3s-single-node-migration.md)审核并在维护停写窗口执行。

1. **确认目标数据库** — 检查 `DATABASE_URL` 指向的是哪个数据库
2. **先停止应用服务** — 防止恢复过程中业务写入产生数据不一致
3. **恢复会覆盖现有数据** — `--clean` 参数会删除已有对象再重建
4. **建议先恢复到临时库验证** — 确认备份内容符合预期
5. **不要在未验证的生产库上盲目恢复**

### 1. 查看备份内容

```bash
pg_restore --list <backup-dir>/<backup-file>.dump
```

输出为 TOC（Table of Contents），包含所有表、索引、函数等对象列表。
以 `;` 开头的行为注释，非注释行即为备份中包含的对象。

### 2. 恢复到临时库验证

> **密码处理**：以下命令中的密码直接写在 URL 里会被 `ps aux` 看到。
> 建议通过 `PGPASSWORD` 环境变量或 `~/.pgpass` 文件传递密码：
> ```bash
> export PGPASSWORD='your_password'
> createdb -h <production-host> -p 5432 -U postgres postgraduate_restore_test
> pg_restore --no-owner --no-acl --dbname "postgresql://postgres@<production-host>:5432/postgraduate_restore_test" <backup-dir>/<backup-file>.dump
> unset PGPASSWORD
> ```

```bash
# 创建临时数据库
createdb -h <production-host> -p 5432 -U postgres postgraduate_restore_test

# 恢复备份到临时库
pg_restore \
  --no-owner \
  --no-acl \
  --dbname postgresql://postgres:password@<production-host>:5432/postgraduate_restore_test \
  <backup-dir>/<backup-file>.dump

# 验证数据
psql -h <production-host> -p 5432 -U postgres -d postgraduate_restore_test -c "\dt"
psql -h <production-host> -p 5432 -U postgres -d postgraduate_restore_test -c "SELECT count(*) FROM questions;"

# 验证完成后删除临时库
dropdb -h <production-host> -p 5432 -U postgres postgraduate_restore_test
```

### 3. 恢复到正式库

> **密码处理**：使用 `"$DATABASE_URL"` 引用环境变量是安全的（密码不暴露在命令行参数中）。
> 如果手动指定 URL，请使用 `PGPASSWORD` 环境变量方式：
> ```bash
> export PGPASSWORD='your_password'
> pg_restore --clean --if-exists --no-owner --no-acl \
>   --dbname postgresql://postgres@<production-host>:5432/postgraduate \
>   <backup-dir>/<backup-file>.dump
> unset PGPASSWORD
> ```

```bash
pg_restore \
  --clean \
  --if-exists \
  --no-owner \
  --no-acl \
  --dbname "$DATABASE_URL" \
  <backup-dir>/<backup-file>.dump
```

参数说明：

| 参数 | 作用 |
|------|------|
| `--clean` | 恢复前删除已存在的数据库对象 |
| `--if-exists` | 配合 `--clean`，删除时使用 `IF EXISTS`，避免不存在时报错 |
| `--no-owner` | 不恢复对象所有权（适用于不同用户间迁移） |
| `--no-acl` | 不恢复权限信息 |

### 4. 恢复到完全不同的数据库名

```bash
# 注意：custom format 的 dump 文件内部记录了原始数据库名。
# pg_restore 默认恢复到同名数据库，但可以通过 --dbname 指定任意目标。
export PGPASSWORD='your_password'
createdb -h <production-host> -p 5432 -U postgres new_database_name

pg_restore \
  --no-owner \
  --no-acl \
  --dbname postgresql://postgres@<production-host>:5432/new_database_name \
  <backup-dir>/<backup-file>.dump
unset PGPASSWORD
```

---

## 6. 旧 Compose 生产服务器命令参考

### 检查现有备份任务

```bash
# crontab
crontab -l

# cron 目录
sudo ls -lah /etc/cron.d/

# systemd timer
sudo systemctl list-timers --all | grep -i postgres-backup
sudo systemctl status postgres-backup.timer

# systemd 服务日志
sudo journalctl -u postgres-backup.service -n 100 --no-pager

# 检查最近一次 systemd timer 运行记录
sudo systemctl show postgres-backup.timer | grep LastTrigger
```

### 备份文件管理

```bash
# 查看备份目录
ls -lah <backup-dir>/

# 统计备份文件大小总和
du -sh <backup-dir>/

# 手动查看某次备份内容
pg_restore --list <backup-dir>/<backup-file>.dump
```

### Docker 部署环境

如果回退环境使用旧 Docker Compose 部署，需要确保 PostgreSQL 端口暴露给宿主机，
或者修改备份脚本通过 Docker 网络执行：

```bash
# 验证容器状态
docker ps
docker compose -f deploy/docker-compose.prod.yml ps

# 查看日志
docker compose -f deploy/docker-compose.prod.yml logs postgres
```

如果 PostgreSQL 不暴露端口到宿主机，可以通过 `docker exec` 运行 `pg_dump`：

```bash
docker compose -f deploy/docker-compose.prod.yml exec -T postgres \
  pg_dump --format=custom --no-owner --no-acl \
  --file=/tmp/backup.dump -U postgraduate postgraduate

docker compose cp postgres:/tmp/backup.dump <backup-dir>/
```

---

## 7. 排错指南

### pg_dump 未找到

```bash
# 安装 PostgreSQL 客户端工具
sudo apt-get install postgresql-client  # Debian/Ubuntu
sudo yum install postgresql             # CentOS/RHEL
```

### 连接拒绝

```bash
# 检查 PostgreSQL 是否在监听
pg_isready -h <production-host> -p 5432

# 测试连接
psql -h <production-host> -p 5432 -U postgres -d dbname -c "SELECT 1"
```

### 备份目录磁盘空间不足

```bash
# 检查磁盘
df -h <backup-dir>/

# 旧脚本：手动执行备份并清理过期备份（调整保留天数）
BACKUP_RETENTION_DAYS=7 python scripts/postgres_backup.py
```

---

## 相关链接

- [[docs/operations/README.md|operations/README]] — 当前部署与运维入口
- [[docs/operations/k3s-single-node-migration.md|k3s-single-node-migration]] — 当前 K3s 备份与运行手册
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/project/CHANGELOG.md|CHANGELOG]] — 项目变更记录
- [[docs/INDEX.md|INDEX]] — 文档总索引
- [[docs/COMMIT_RULES.md|COMMIT_RULES]] — 提交规范
- [[docs/backend/DB_SCHEMA.md|DB_SCHEMA]] — App 数据模型
